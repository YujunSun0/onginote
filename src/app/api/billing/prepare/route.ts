import { requireUser } from "@/lib/auth";
import { BillingError, prepareBilling } from "@/lib/billing";
import { checkBuyer } from "@/lib/buyer";
import { checkoutBlocked } from "@/lib/portone";

/** 카드 등록 창을 열기 직전: 정기결제 동의와 구매자 정보를 받고, 창에 넘길 값을 준다 */
export async function POST(req: Request) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { agreed?: unknown; name?: unknown; phone?: unknown };
  if (body.agreed !== true) return Response.json({ error: "자동 결제에 동의해 주세요." }, { status: 400 });
  const buyer = checkBuyer(body);
  if (!buyer.ok) return Response.json({ error: buyer.error }, { status: 400 });
  const blocked = checkoutBlocked();
  if (blocked) return Response.json({ error: blocked.error }, { status: blocked.status });
  try {
    const prepared = await prepareBilling(auth.ctx.userId, buyer.buyer);
    const { data } = await auth.ctx.sb.auth.getUser();
    return Response.json({ ...prepared, email: data.user?.email ?? null });
  } catch (err) {
    console.error(err);
    const status = err instanceof BillingError ? err.status : 500;
    return Response.json({ error: err instanceof BillingError ? err.message : "준비하지 못했어요." }, { status });
  }
}
