"use client";

/**
 * 브라우저에서 포트원 결제창을 연다.
 * PC 에서는 창이 닫히면 결과를 돌려받고, 모바일에서는 redirectUrl 로 넘어간다.
 * 어느 쪽이든 결과 화면(/plus/success, /report/success)이 같은 쿼리(billingKey·paymentId·code·message)로 마무리한다.
 */

export const EASY_PAYS = [
  { id: "KAKAOPAY", label: "카카오페이" },
  { id: "NAVERPAY", label: "네이버페이" },
  { id: "TOSSPAY", label: "토스페이" },
] as const;
export type PayMethod = "CARD" | (typeof EASY_PAYS)[number]["id"];

/** 이니시스에서 계약이 끝난 간편결제만 보인다. 예: NEXT_PUBLIC_PORTONE_EASY_PAYS=KAKAOPAY,NAVERPAY (비면 카드만) */
const enabledEasyPays = (process.env.NEXT_PUBLIC_PORTONE_EASY_PAYS ?? "").split(",").map((v) => v.trim().toUpperCase());
export const ACTIVE_EASY_PAYS = EASY_PAYS.filter((e) => enabledEasyPays.includes(e.id));

interface Customer {
  customerId: string;
  fullName: string;
  phoneNumber: string;
  email?: string | null;
}

const customerOf = (c: Customer) => ({
  customerId: c.customerId,
  fullName: c.fullName,
  phoneNumber: c.phoneNumber,
  ...(c.email ? { email: c.email } : {}),
});

/** 결제창 결과를 결과 화면 주소로 바꾼다 (모바일 리디렉션과 같은 모양) */
function resultUrl(path: string, params: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  return `${path}?${q.toString()}`;
}

/** 온기 패스 카드 등록 (빌링키 발급). 돌아갈 주소를 준다. 모바일이면 페이지가 넘어가서 돌아오지 않는다 */
export async function openBillingKeyWindow(p: {
  storeId: string;
  channelKey: string;
  issueId: string;
  issueName: string;
  amount: number;
  customer: Customer;
}): Promise<string | null> {
  const PortOne = await import("@portone/browser-sdk/v2");
  const res = await PortOne.requestIssueBillingKey({
    storeId: p.storeId,
    channelKey: p.channelKey,
    billingKeyMethod: "CARD",
    issueId: p.issueId,
    issueName: p.issueName,
    displayAmount: p.amount,
    currency: "KRW",
    customer: customerOf(p.customer),
    offerPeriod: { interval: "1m" }, // 이니시스 모바일 필수: 매달 결제
    redirectUrl: `${window.location.origin}/plus/success`,
  });
  if (!res) return null;
  return resultUrl("/plus/success", { billingKey: res.code ? undefined : res.billingKey, code: res.code, message: res.message });
}

/** 리포트 단건 결제 (카드 또는 간편결제) */
export async function openPaymentWindow(p: {
  storeId: string;
  channelKey: string;
  paymentId: string;
  orderName: string;
  amount: number;
  method: PayMethod;
  customer: Customer;
}): Promise<string | null> {
  const PortOne = await import("@portone/browser-sdk/v2");
  const res = await PortOne.requestPayment({
    storeId: p.storeId,
    channelKey: p.channelKey,
    paymentId: p.paymentId,
    orderName: p.orderName,
    totalAmount: p.amount,
    currency: "KRW",
    ...(p.method === "CARD" ? { payMethod: "CARD" as const } : { payMethod: "EASY_PAY" as const, easyPay: { easyPayProvider: p.method } }),
    customer: customerOf(p.customer),
    redirectUrl: `${window.location.origin}/report/success`,
  });
  if (!res) return null;
  return resultUrl("/report/success", { paymentId: p.paymentId, code: res.code, message: res.message });
}

/** 사용자가 창을 닫은 경우 (오류로 보여 주지 않는다) */
export const isUserCancel = (code: string | null, message: string | null) =>
  !!code && (/CANCEL/i.test(code) || /취소/.test(message ?? ""));
