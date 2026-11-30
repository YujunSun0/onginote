import { Webhook } from "@portone/server-sdk";
import { BillingError, confirmReportPayment } from "@/lib/billing";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * 포트원 웹훅 (콘솔 > 결제 연동 > 웹훅에 https://onginote.vercel.app/api/portone/webhook 등록).
 * 결제창을 닫거나 화면이 끊겨서 리포트 확인 요청이 안 왔을 때를 위한 보조 경로다.
 * 서명을 확인한 뒤, 알림 내용을 믿지 않고 포트원에 다시 조회해서 처리한다 (confirmReportPayment).
 * 온기 패스 결제는 서버가 직접 결제하고 바로 결과를 기록하므로 여기서는 리포트 결제와 취소만 다룬다.
 */
export async function POST(req: Request) {
  const secret = process.env.PORTONE_WEBHOOK_SECRET;
  if (!secret) return new Response("not configured", { status: 503 });
  const payload = await req.text();
  let hook: Awaited<ReturnType<typeof Webhook.verify>>;
  try {
    hook = await Webhook.verify(secret, payload, Object.fromEntries(req.headers));
  } catch {
    return new Response("invalid signature", { status: 400 });
  }
  if (hook.type !== "Transaction.Paid" && hook.type !== "Transaction.Cancelled") return new Response("ok");
  const paymentId = (hook.data as { paymentId?: string }).paymentId;
  if (!paymentId) return new Response("ok");

  if (hook.type === "Transaction.Paid" && paymentId.startsWith("P-")) {
    try {
      await confirmReportPayment(null, paymentId);
    } catch (err) {
      // 우리 주문이 아니거나 이미 끝난 주문: 다시 보내도 같으니 200 으로 끝낸다
      if (err instanceof BillingError && err.status < 500) return new Response("ok");
      console.error("webhook confirm failed", paymentId, err);
      return new Response("retry", { status: 500 }); // 포트원이 다시 보낸다
    }
  }
  if (hook.type === "Transaction.Cancelled") {
    // 포트원 콘솔에서 직접 취소한 경우도 기록에 남긴다
    await createAdminClient()
      .from("payments")
      .update({ status: "refunded", refunded_at: new Date().toISOString() })
      .eq("order_id", paymentId)
      .eq("status", "paid");
  }
  return new Response("ok");
}
