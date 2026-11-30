import { requireUser } from "@/lib/auth";
import { BillingError, prepareReportPayment } from "@/lib/billing";
import { checkBuyer } from "@/lib/buyer";
import { checkoutBlocked } from "@/lib/portone";

/** 리포트 결제창을 열기 직전: 주문을 만들고 결제창에 넘길 값을 준다 */
export async function POST(req: Request, ctx: RouteContext<"/api/reports/[id]/checkout">) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { agreed?: unknown; name?: unknown; phone?: unknown };
  // 디지털 콘텐츠: 결제하면 바로 열려서 청약철회가 제한된다는 것에 동의를 받는다 (전자상거래법 제17조 제2항·제6항)
  if (body.agreed !== true) return Response.json({ error: "결제 안내에 동의해 주세요." }, { status: 400 });
  const buyer = checkBuyer(body);
  if (!buyer.ok) return Response.json({ error: buyer.error }, { status: 400 });
  const blocked = checkoutBlocked();
  if (blocked) return Response.json({ error: blocked.error }, { status: blocked.status });
  const { id } = await ctx.params;
  try {
    const order = await prepareReportPayment(auth.ctx.userId, id, buyer.buyer);
    const { data } = await auth.ctx.sb.auth.getUser();
    return Response.json({ ...order, email: data.user?.email ?? null });
  } catch (err) {
    if (err instanceof BillingError) return Response.json({ error: err.message, code: err.code }, { status: err.status });
    console.error(err);
    return Response.json({ error: "결제를 준비하지 못했어요." }, { status: 500 });
  }
}
