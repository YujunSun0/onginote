import { requireUser } from "@/lib/auth";
import { BillingError, confirmReportPayment } from "@/lib/billing";
import { reportHref, reportKindOf } from "@/lib/reports";

export const maxDuration = 60;

/** 결제창이 끝난 뒤: 포트원에 결제를 조회해서 확인하고 리포트를 연다 */
export async function POST(req: Request) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { paymentId?: unknown };
  if (typeof body.paymentId !== "string" || !/^P-[0-9a-z-]{1,60}$/.test(body.paymentId)) {
    return Response.json({ error: "결제 정보가 올바르지 않아요." }, { status: 400 });
  }
  try {
    const result = await confirmReportPayment(auth.ctx.userId, body.paymentId);
    const kind = await reportKindOf(auth.ctx.userId, result.reportId);
    // 결제가 끝나면 그 리포트 화면으로 돌아간다
    return Response.json({ reportId: result.reportId, href: kind ? reportHref(kind.kind, kind.personId) : "/report" });
  } catch (err) {
    if (err instanceof BillingError) return Response.json({ error: err.message, code: err.code }, { status: err.status });
    console.error("report confirm failed", err);
    return Response.json({ error: "결제를 확인하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}
