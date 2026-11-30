import { randomUUID } from "node:crypto";
import type { Payment as PortOnePayment } from "@portone/server-sdk";
import type { Buyer } from "./buyer";
import {
  BILLING_MAX_RETRIES,
  PLUS_ORDER_NAME,
  PLUS_PRICE_KRW,
  REFUND_DAYS,
  RELATIONSHIP_REPORT_ORDER_NAME,
  RELATIONSHIP_REPORT_PRICE_KRW,
  REPORT_ORDER_NAME,
  REPORT_PRICE_KRW,
} from "./plans";
import { isMerchantError, portone, portoneConfig, portoneErrorData } from "./portone";
import { createAdminClient } from "./supabase/server";

/**
 * 포트원(KG이니시스)으로 온기 패스 월 구독과 리포트 단건 결제를 다룬다. 서버 전용 (API 시크릿과 빌링키를 쓴다).
 *
 * 온기 패스 (정기결제 채널)
 * 1) /plus 에서 구매자 정보와 정기결제 동의를 받고 카드 등록 창(빌링키 발급)을 연다. 고객 아이디는 서버가 만든 무작위 값
 * 2) 빌링키가 오면 우리 상점·우리 고객의 빌링키인지 포트원에 확인하고, 바로 첫 달을 결제한다 → startSubscription
 * 3) 결제일이 되면 runRenewals 가 다음 달을 결제한다. 하루 한 번 부른다.
 *    실패하면 하루 한 번씩 BILLING_MAX_RETRIES 번 더 시도하고, 그동안은 온기 패스를 유지한다 (grace_until).
 * 4) 해지하면 다음 결제만 하지 않는다. 기간이 끝나면 빌링키를 지운다.
 *
 * payments.order_id 를 포트원 결제 아이디(paymentId)로 쓴다. 유일해서, 결제 전에 행을 먼저 넣는 것이 같은 결제를 두 번 하지 않는 잠금이 된다.
 * 포트원도 같은 paymentId 로는 한 번만 결제한다.
 *
 * 리포트 단건 결제(일반결제 채널)는 맨 아래: 결제창이 끝나면 서버가 포트원에 결제를 조회해서 금액·상태를 확인한다 (웹훅도 같은 확인을 한다).
 */

const DAY = 24 * 60 * 60 * 1000;

export class BillingError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}

function config() {
  const cfg = portoneConfig();
  if (!cfg) throw new BillingError("결제 설정이 아직 안 됐어요. 잠시 후 다시 시도해 주세요.", 503);
  return cfg;
}

const EASY_PAY_NAMES: Record<string, string> = {
  KAKAOPAY: "카카오페이",
  NAVERPAY: "네이버페이",
  TOSSPAY: "토스페이",
  SAMSUNGPAY: "삼성페이",
  APPLEPAY: "애플페이",
  PAYCO: "페이코",
  SSGPAY: "SSG페이",
  LPAY: "L페이",
};

type MethodLike = { type?: string; card?: { name?: string; number?: string }; provider?: string } | null | undefined;

/** 결제 수단 표시용: "BC카드 9410-****", "카카오페이" */
export function cardLabel(method: MethodLike): string | null {
  if (!method) return null;
  if (method.type === "PaymentMethodEasyPay") return (method.provider && EASY_PAY_NAMES[method.provider]) || "간편결제";
  if (method.type !== "PaymentMethodCard") return null;
  const name = method.card?.name?.trim() || "카드";
  // 카드 번호는 가려져서 온다. 앞 4자리만 보여 준다
  const head = method.card?.number ? method.card.number.replace(/[^0-9]/g, "").slice(0, 4) : "";
  return [name.endsWith("카드") ? name : `${name}카드`, head.length === 4 ? `${head}-****` : ""].filter(Boolean).join(" ");
}

type Payment = PortOnePayment.Payment;
type PaidPayment = PortOnePayment.PaidPayment;

/** 포트원에서 결제 한 건 조회 (없거나 실패하면 null) */
async function fetchPayment(paymentId: string): Promise<Payment | null> {
  try {
    return await portone().payment.getPayment({ paymentId });
  } catch (err) {
    console.error("portone getPayment failed", paymentId, portoneErrorData(err) ?? err);
    return null;
  }
}

/** 우리 상점의, 이 주문 금액으로 완료된 결제인지 */
function paidAsExpected(payment: Payment | null, paymentId: string, amount: number): payment is PaidPayment {
  if (!payment || payment.status !== "PAID") return false;
  const p = payment as PaidPayment;
  return p.id === paymentId && p.storeId === config().storeId && p.amount.total === amount && p.currency === "KRW";
}

/** 한국 날짜 기준으로 한 달 뒤 같은 날 (31일 → 다음 달 말일) */
export function addMonth(d: Date): Date {
  const kst = new Date(d.getTime() + 9 * 3600e3);
  const y = kst.getUTCFullYear();
  const m = kst.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 2, 0)).getUTCDate();
  const next = new Date(kst);
  next.setUTCFullYear(y, m + 1, Math.min(kst.getUTCDate(), last));
  return new Date(next.getTime() - 9 * 3600e3);
}

function kstDate(d: Date): string {
  return new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, "");
}

const shortId = (userId: string) => userId.replace(/-/g, "").slice(0, 12);

/**
 * 갱신 결제 주문번호: 구독 + 결제 기간(한국 날짜) + 시도 횟수로 정해진다.
 * 같은 기간·같은 시도는 늘 같은 번호라서, 스케줄러가 두 번 돌아도 payments.order_id 유일 제약에 막혀 한 번만 결제된다.
 */
export function renewalOrderId(userId: string, periodStart: Date, retryCount: number): string {
  return `R-${shortId(userId)}-${kstDate(periodStart)}-${retryCount}`;
}

// ─────────────────────────────────────────────
// 구매자 정보와 빌링키
// ─────────────────────────────────────────────

/** 고객 아이디(처음 한 번 만든다)와 구매자 정보를 저장한다. agreedBilling 이면 정기결제 동의 시각도 남긴다 */
async function saveCustomer(userId: string, buyer: Buyer, agreedBilling: boolean): Promise<string> {
  const admin = createAdminClient();
  const { data } = await admin.from("billing_customers").select("customer_key").eq("user_id", userId).maybeSingle();
  const customerKey = data?.customer_key ?? `ongi_${randomUUID()}`;
  const now = new Date().toISOString();
  const { error } = await admin.from("billing_customers").upsert({
    user_id: userId,
    customer_key: customerKey,
    buyer_name: buyer.name,
    buyer_phone: buyer.phone,
    updated_at: now,
    ...(agreedBilling ? { agreed_at: now } : {}),
  });
  if (error) throw error;
  return customerKey;
}

/** 지난번에 쓴 구매자 정보 (결제 화면에 미리 채운다) */
export async function savedBuyer(userId: string): Promise<Buyer | null> {
  const { data } = await createAdminClient().from("billing_customers").select("buyer_name, buyer_phone").eq("user_id", userId).maybeSingle();
  return data?.buyer_name && data.buyer_phone ? { name: data.buyer_name, phone: data.buyer_phone } : null;
}

/** 카드 등록 창을 열기 전에 부른다: 구매자 정보와 정기결제 동의를 저장하고 창에 넘길 값을 준다 */
export async function prepareBilling(userId: string, buyer: Buyer) {
  const cfg = config();
  const customerKey = await saveCustomer(userId, buyer, true);
  return {
    storeId: cfg.storeId,
    channelKey: cfg.billingChannelKey,
    customerKey,
    issueId: `B-${shortId(userId)}-${Date.now().toString(36)}`,
    issueName: PLUS_ORDER_NAME,
    amount: PLUS_PRICE_KRW,
  };
}

/** 빌링키를 포트원과 DB 에서 지운다 (해지 후 기간 만료, 환불, 탈퇴). 실패해도 넘어간다. */
export async function deleteBillingKey(userId: string): Promise<void> {
  const admin = createAdminClient();
  const { data } = await admin.from("billing_customers").select("billing_key").eq("user_id", userId).maybeSingle();
  if (!data?.billing_key) return;
  try {
    await portone().payment.billingKey.deleteBillingKey({ billingKey: data.billing_key });
  } catch (err) {
    console.error("billing key delete failed", portoneErrorData(err) ?? err);
  }
  await admin.from("billing_customers").update({ billing_key: null, updated_at: new Date().toISOString() }).eq("user_id", userId);
}

interface Customer {
  customerKey: string;
  buyerName: string;
  buyerPhone: string;
  email?: string | null;
}

async function customerOf(userId: string, email?: string | null): Promise<(Customer & { billingKey: string | null }) | null> {
  const { data } = await createAdminClient()
    .from("billing_customers")
    .select("customer_key, billing_key, buyer_name, buyer_phone")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data?.buyer_name || !data.buyer_phone) return null;
  return { customerKey: data.customer_key, billingKey: data.billing_key, buyerName: data.buyer_name, buyerPhone: data.buyer_phone, email };
}

// ─────────────────────────────────────────────
// 빌링키로 결제 한 번
// ─────────────────────────────────────────────
type ChargeResult =
  | { ok: true; cardLabel: string | null }
  | { ok: false; message: string; code?: string }
  | { ok: false; skipped: true; message: string };

async function charge(opts: {
  userId: string;
  billingKey: string;
  customer: Customer;
  orderId: string;
  kind: "first" | "renewal";
  periodStart: Date;
  periodEnd: Date;
}): Promise<ChargeResult> {
  // 설정이 없으면 우리 쪽 문제: 기록을 남기기 전에 멈춘다 (고객의 결제 실패로 세지 않는다)
  const { billingChannelKey } = config();
  const admin = createAdminClient();
  // 결제 전에 행부터 넣는다. 같은 주문번호가 이미 있으면 다른 요청이 처리 중이거나 끝난 것.
  const { error: lockErr } = await admin.from("payments").insert({
    user_id: opts.userId,
    order_id: opts.orderId,
    kind: opts.kind,
    status: "pending",
    amount: PLUS_PRICE_KRW,
    order_name: PLUS_ORDER_NAME,
    period_start: opts.periodStart.toISOString(),
    period_end: opts.periodEnd.toISOString(),
  });
  if (lockErr) {
    if (lockErr.code === "23505") return { ok: false, skipped: true, message: "이미 처리한 결제예요." };
    throw lockErr;
  }

  let failure: { message: string; code?: string } | null = null;
  try {
    await portone().payment.payWithBillingKey({
      paymentId: opts.orderId,
      billingKey: opts.billingKey,
      channelKey: billingChannelKey,
      orderName: PLUS_ORDER_NAME,
      amount: { total: PLUS_PRICE_KRW },
      currency: "KRW",
      customer: {
        id: opts.customer.customerKey,
        name: { full: opts.customer.buyerName },
        phoneNumber: opts.customer.buyerPhone,
        ...(opts.customer.email ? { email: opts.customer.email } : {}),
      },
    });
  } catch (err) {
    const e = portoneErrorData(err);
    if (e && isMerchantError(e.type)) {
      // 우리 쪽 설정 문제(키 오류 등)는 고객의 결제 실패가 아니다: 기록을 지우고(같은 주문번호로 다시 시도할 수 있게) 멈춘다
      await admin.from("payments").delete().eq("order_id", opts.orderId);
      console.error("portone merchant error", e.type, e.message);
      throw new BillingError("결제 설정에 문제가 있어요. 잠시 후 다시 시도해 주세요.", 503, e.type);
    }
    // ALREADY_PAID 나 응답을 못 받은 경우(시간 초과 등)는 실제로 결제됐을 수 있으니 아래에서 조회로 확인한다
    if (e && e.type !== "ALREADY_PAID") failure = { message: e.message, code: e.type };
  }

  if (!failure) {
    const payment = await fetchPayment(opts.orderId);
    if (paidAsExpected(payment, opts.orderId, PLUS_PRICE_KRW)) {
      const label = cardLabel(payment.method as MethodLike);
      await admin
        .from("payments")
        .update({
          status: "paid",
          payment_key: payment.transactionId,
          approved_at: payment.paidAt,
          receipt_url: payment.receiptUrl ?? null,
          card_label: label,
        })
        .eq("order_id", opts.orderId);
      return { ok: true, cardLabel: label };
    }
    failure = { message: `결제가 완료되지 않았어요 (${payment ? String(payment.status) : "결과 확인 실패"}).` };
  }
  await admin
    .from("payments")
    .update({ status: "failed", failure: [failure.code, failure.message].filter(Boolean).join(": ") })
    .eq("order_id", opts.orderId);
  return { ok: false, ...failure };
}

// ─────────────────────────────────────────────
// 구독 시작, 갱신, 해지, 환불
// ─────────────────────────────────────────────
interface SubRow {
  user_id: string;
  status: "active" | "canceled" | "past_due" | "expired";
  current_period_start: string;
  current_period_end: string;
  grace_until: string | null;
  retry_count: number;
}

async function getSub(userId: string): Promise<SubRow | null> {
  const { data } = await createAdminClient()
    .from("subscriptions")
    .select("user_id,status,current_period_start,current_period_end,grace_until,retry_count")
    .eq("user_id", userId)
    .maybeSingle();
  return (data as SubRow | null) ?? null;
}

function isLive(sub: SubRow | null, now = Date.now()): boolean {
  if (!sub || sub.status === "expired") return false;
  const until = Math.max(new Date(sub.current_period_end).getTime(), sub.grace_until ? new Date(sub.grace_until).getTime() : 0);
  return until > now;
}

/** 카드 등록 후: 받은 빌링키를 확인하고 첫 달을 결제한다. 결제 실패 중(past_due)에 카드를 바꿔 다시 결제할 때도 쓴다. */
export async function startSubscription(userId: string, billingKey: string, email?: string | null) {
  const admin = createAdminClient();
  const cust = await customerOf(userId, email);
  if (!cust) throw new BillingError("구매자 정보가 없어요. 처음부터 다시 시도해 주세요.");

  const sub = await getSub(userId);
  if (isLive(sub) && sub!.status !== "past_due") {
    throw new BillingError(sub!.status === "canceled" ? "이미 온기 패스를 쓰고 있어요. 해지 취소로 이어서 쓸 수 있어요." : "이미 온기 패스를 쓰고 있어요.", 409, "ALREADY_PLUS");
  }

  // 화면에서 받은 빌링키를 믿지 않는다: 우리 상점에서, 이 사용자의 고객 아이디로 발급된 것이어야 한다
  let info: Awaited<ReturnType<ReturnType<typeof portone>["payment"]["billingKey"]["getBillingKeyInfo"]>>;
  try {
    info = await portone().payment.billingKey.getBillingKeyInfo({ billingKey });
  } catch (err) {
    const e = portoneErrorData(err);
    throw new BillingError(`카드 등록 정보를 확인하지 못했어요. ${e?.message ?? ""}`.trim(), 400, e?.type);
  }
  const issued = info.status === "ISSUED" ? (info as Extract<typeof info, { status: "ISSUED" }>) : null;
  if (!issued || issued.storeId !== config().storeId || issued.customer?.id !== cust.customerKey) {
    throw new BillingError("카드 등록 정보가 맞지 않아요. 처음부터 다시 시도해 주세요.", 400, "BILLING_KEY_MISMATCH");
  }

  // 예전 빌링키가 있으면 지우고 새 것으로 바꾼다
  if (cust.billingKey && cust.billingKey !== billingKey) await deleteBillingKey(userId);
  await admin.from("billing_customers").update({ billing_key: billingKey, updated_at: new Date().toISOString() }).eq("user_id", userId);

  const start = new Date();
  const end = addMonth(start);
  const orderId = `F-${shortId(userId)}-${Date.now().toString(36)}`;
  const result = await charge({ userId, billingKey, customer: cust, orderId, kind: "first", periodStart: start, periodEnd: end });
  if (!result.ok) {
    await deleteBillingKey(userId);
    throw new BillingError(`결제하지 못했어요. ${result.message}`, 402, "code" in result ? result.code : undefined);
  }
  const { error } = await admin.from("subscriptions").upsert({
    user_id: userId,
    plan: "plus",
    status: "active",
    current_period_start: start.toISOString(),
    current_period_end: end.toISOString(),
    card_label: result.cardLabel,
    retry_count: 0,
    next_retry_at: null,
    grace_until: null,
    canceled_at: null,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  return { until: end.toISOString(), orderId };
}

export interface RenewalSummary {
  renewed: number;
  failed: number;
  expired: number;
  skipped: number;
}

/** 결제일이 된 구독을 결제한다. 하루 한 번 부른다 (여러 번 불러도 같은 결제를 두 번 하지 않는다). */
export async function runRenewals(now = new Date()): Promise<RenewalSummary> {
  const admin = createAdminClient();
  const summary: RenewalSummary = { renewed: 0, failed: 0, expired: 0, skipped: 0 };
  const nowIso = now.toISOString();

  // 해지했고 기간이 끝난 구독: 정리
  const { data: ended } = await admin.from("subscriptions").select("user_id").eq("status", "canceled").lte("current_period_end", nowIso);
  for (const s of ended ?? []) {
    await admin.from("subscriptions").update({ status: "expired", updated_at: nowIso }).eq("user_id", s.user_id);
    await deleteBillingKey(s.user_id);
    summary.expired++;
  }

  // 결제할 구독
  const { data: due } = await admin
    .from("subscriptions")
    .select("user_id,status,current_period_start,current_period_end,grace_until,retry_count,next_retry_at")
    .in("status", ["active", "past_due"])
    .lte("current_period_end", nowIso)
    .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`);

  for (const sub of (due ?? []) as (SubRow & { next_retry_at: string | null })[]) {
    const { data: user } = await admin.auth.admin.getUserById(sub.user_id);
    const cust = await customerOf(sub.user_id, user?.user?.email ?? null);
    const expire = async () => {
      await admin.from("subscriptions").update({ status: "expired", grace_until: null, next_retry_at: null, updated_at: nowIso }).eq("user_id", sub.user_id);
      await deleteBillingKey(sub.user_id);
      summary.expired++;
    };
    if (!cust?.billingKey) {
      await expire();
      continue;
    }
    const periodStart = new Date(sub.current_period_end);
    const periodEnd = addMonth(periodStart);
    const result = await charge({
      userId: sub.user_id,
      billingKey: cust.billingKey,
      customer: cust,
      orderId: renewalOrderId(sub.user_id, periodStart, sub.retry_count),
      kind: "renewal",
      periodStart,
      periodEnd,
    });
    if ("skipped" in result) {
      summary.skipped++;
      continue;
    }
    if (result.ok) {
      await admin
        .from("subscriptions")
        .update({
          status: "active",
          current_period_start: periodStart.toISOString(),
          current_period_end: periodEnd.toISOString(),
          card_label: result.cardLabel,
          retry_count: 0,
          next_retry_at: null,
          grace_until: null,
          updated_at: nowIso,
        })
        .eq("user_id", sub.user_id);
      summary.renewed++;
      continue;
    }
    const retries = sub.retry_count + 1;
    if (retries > BILLING_MAX_RETRIES) {
      await expire();
      continue;
    }
    await admin
      .from("subscriptions")
      .update({
        status: "past_due",
        retry_count: retries,
        next_retry_at: new Date(now.getTime() + DAY).toISOString(),
        // 마지막 재시도까지 온기 패스 유지
        grace_until: new Date(periodStart.getTime() + (BILLING_MAX_RETRIES + 1) * DAY).toISOString(),
        updated_at: nowIso,
      })
      .eq("user_id", sub.user_id);
    summary.failed++;
  }
  return summary;
}

/** 해지: 다음 결제를 하지 않는다. 남은 기간은 온기 패스로 쓴다. 결제 실패 중이면 바로 끝낸다. */
export async function cancelSubscription(userId: string) {
  const sub = await getSub(userId);
  if (!isLive(sub) || sub!.status === "canceled") throw new BillingError("해지할 구독이 없어요.");
  const admin = createAdminClient();
  const now = new Date().toISOString();
  if (sub!.status === "past_due") {
    await admin.from("subscriptions").update({ status: "expired", grace_until: null, next_retry_at: null, canceled_at: now, updated_at: now }).eq("user_id", userId);
    await deleteBillingKey(userId);
    return { status: "expired" as const };
  }
  await admin.from("subscriptions").update({ status: "canceled", canceled_at: now, updated_at: now }).eq("user_id", userId);
  return { status: "canceled" as const, until: sub!.current_period_end };
}

/** 해지 취소: 기간이 남아 있으면 다음 결제일에 다시 결제한다 */
export async function resumeSubscription(userId: string) {
  const sub = await getSub(userId);
  if (!sub || sub.status !== "canceled" || new Date(sub.current_period_end).getTime() <= Date.now()) {
    throw new BillingError("다시 이어갈 구독이 없어요.");
  }
  const { data: cust } = await createAdminClient().from("billing_customers").select("billing_key").eq("user_id", userId).maybeSingle();
  if (!cust?.billing_key) throw new BillingError("등록된 카드가 없어요. 기간이 끝난 뒤 다시 가입해 주세요.");
  const now = new Date().toISOString();
  await createAdminClient().from("subscriptions").update({ status: "active", canceled_at: null, updated_at: now }).eq("user_id", userId);
  return { status: "active" as const };
}

export interface RefundCheck {
  ok: boolean;
  reason?: string;
  orderId?: string;
}

/** 마지막 결제 후 REFUND_DAYS 일 안이고, 그 뒤로 상담을 한 번도 하지 않았으면 전액 환불할 수 있다 */
export async function checkRefund(userId: string): Promise<RefundCheck> {
  const admin = createAdminClient();
  const sub = await getSub(userId);
  if (!isLive(sub)) return { ok: false, reason: "이용 중인 온기 패스가 없어요." };
  const { data: pay } = await admin
    .from("payments")
    .select("order_id,approved_at,status")
    .eq("user_id", userId)
    .eq("status", "paid")
    .in("kind", ["first", "renewal"]) // 리포트 단건 결제는 구독 환불 대상이 아니다
    .order("approved_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!pay?.approved_at) return { ok: false, reason: "환불할 결제가 없어요." };
  if (Date.now() - new Date(pay.approved_at).getTime() > REFUND_DAYS * DAY) {
    return { ok: false, reason: `결제 후 ${REFUND_DAYS}일이 지났어요.` };
  }
  // 결제 뒤로 캐릭터 답변을 한 번이라도 받았으면 이용을 시작한 것 (디지털 콘텐츠 청약철회 예외)
  const { count } = await admin
    .from("usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("kind", "chat")
    .gte("at", pay.approved_at);
  if ((count ?? 0) > 0) return { ok: false, reason: "결제 후 상담을 한 적이 있어요." };
  return { ok: true, orderId: pay.order_id };
}

/** 전액 환불하고 바로 무료로 돌아간다 */
export async function refundLatest(userId: string) {
  const check = await checkRefund(userId);
  if (!check.ok || !check.orderId) throw new BillingError(check.reason ?? "환불할 수 없어요.");
  const admin = createAdminClient();
  try {
    await portone().payment.cancelPayment({ paymentId: check.orderId, reason: `결제 후 ${REFUND_DAYS}일 안 미사용 환불` });
  } catch (err) {
    const e = portoneErrorData(err);
    if (e?.type !== "PAYMENT_ALREADY_CANCELLED") throw new BillingError(`환불하지 못했어요. ${e?.message ?? ""}`.trim(), 502, e?.type);
  }
  const now = new Date().toISOString();
  await admin.from("payments").update({ status: "refunded", refunded_at: now }).eq("order_id", check.orderId);
  await admin
    .from("subscriptions")
    .update({ status: "expired", current_period_end: now, grace_until: null, next_retry_at: null, canceled_at: now, updated_at: now })
    .eq("user_id", userId);
  await deleteBillingKey(userId);
}

// ─────────────────────────────────────────────
// 리포트 단건 결제 (일반결제: 카드·간편결제)
// ─────────────────────────────────────────────

/** 리포트 종류별 가격과 상품 이름 (서버만 정한다) */
export function reportProduct(kind: string): { amount: number; orderName: string } {
  return kind === "relationship"
    ? { amount: RELATIONSHIP_REPORT_PRICE_KRW, orderName: RELATIONSHIP_REPORT_ORDER_NAME }
    : { amount: REPORT_PRICE_KRW, orderName: REPORT_ORDER_NAME };
}

/** 결제창을 열기 전: 주문을 만든다 (금액은 서버가 정하고, 결제 뒤 포트원 조회로 다시 확인한다) */
export async function prepareReportPayment(userId: string, reportId: string, buyer: Buyer) {
  const cfg = config();
  const admin = createAdminClient();
  const { data: report } = await admin.from("reports").select("id, user_id, kind, paid_at").eq("id", reportId).maybeSingle();
  if (!report || report.user_id !== userId) throw new BillingError("리포트를 찾을 수 없어요.", 404);
  if (report.paid_at) throw new BillingError("이미 결제한 리포트예요.", 409, "ALREADY_PAID");
  const { amount, orderName } = reportProduct(report.kind as string);
  const customerKey = await saveCustomer(userId, buyer, false);
  const orderId = `P-${shortId(userId)}-${Date.now().toString(36)}`;
  const { error } = await admin.from("payments").insert({
    user_id: userId,
    order_id: orderId,
    kind: "report",
    status: "pending",
    amount,
    order_name: orderName,
    report_id: reportId,
  });
  if (error) throw error;
  return { paymentId: orderId, amount, orderName, customerKey, storeId: cfg.storeId, channelKey: cfg.payChannelKey };
}

/**
 * 결제창이 끝난 뒤(또는 웹훅): 포트원에 결제를 조회해서 우리 주문·금액과 맞으면 리포트를 연다.
 * 여러 번 불려도 한 번만 처리된다 (이미 paid 면 그대로 돌려준다). userId 가 null 이면 웹훅에서 부른 것.
 */
export async function confirmReportPayment(userId: string | null, paymentId: string) {
  const admin = createAdminClient();
  const { data: pay } = await admin
    .from("payments")
    .select("order_id, user_id, kind, status, amount, report_id")
    .eq("order_id", paymentId)
    .maybeSingle();
  if (!pay || (userId && pay.user_id !== userId) || pay.kind !== "report" || !pay.report_id) throw new BillingError("주문을 찾을 수 없어요.", 404);
  if (pay.status === "paid") return { reportId: pay.report_id as string, userId: pay.user_id as string };
  if (pay.status !== "pending" && pay.status !== "failed") throw new BillingError("이미 끝난 주문이에요. 처음부터 다시 결제해 주세요.");

  const payment = await fetchPayment(paymentId);
  if (!payment) throw new BillingError("결제 결과를 확인하지 못했어요. 잠시 후 다시 확인해 주세요.", 502);
  // 결제창에서 넘어온 값을 믿지 않는다: 포트원에 기록된 상점·금액·상태가 우리 주문과 같아야 한다
  if (!paidAsExpected(payment, paymentId, pay.amount)) {
    const status = String((payment as { status: unknown }).status);
    if (status === "PAID") {
      console.error("report payment mismatch", paymentId);
      throw new BillingError("결제 금액이 주문과 달라요. 고객센터로 문의해 주세요.", 400, "AMOUNT_MISMATCH");
    }
    if (status === "FAILED" || status === "CANCELLED") {
      await admin.from("payments").update({ status: "failed", failure: `상태 ${status}` }).eq("order_id", paymentId);
    }
    throw new BillingError("결제가 완료되지 않았어요.", 402, status);
  }
  await admin
    .from("payments")
    .update({
      status: "paid",
      payment_key: payment.transactionId,
      approved_at: payment.paidAt,
      receipt_url: payment.receiptUrl ?? null,
      card_label: cardLabel(payment.method as MethodLike),
      failure: null,
    })
    .eq("order_id", paymentId);
  await admin.from("reports").update({ paid_at: payment.paidAt, order_id: paymentId }).eq("id", pay.report_id);
  return { reportId: pay.report_id as string, userId: pay.user_id as string };
}
