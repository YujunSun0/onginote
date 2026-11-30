import { requireUser } from "@/lib/auth";
import { savedBuyer } from "@/lib/billing";

/**
 * 결제 화면에 미리 채울 구매자 정보 (본인 것만).
 * 지난번 결제 때 적은 이름·번호가 있으면 그것, 없으면 구글·카카오 로그인 이름만 기본값으로 준다.
 * (휴대폰 번호는 로그인으로 받지 않는다. 여기서는 저장하지 않고 결제할 때 저장한다)
 */
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const saved = await savedBuyer(auth.ctx.userId);
  if (saved) return Response.json({ buyer: saved });

  const { data } = await auth.ctx.sb.auth.getUser();
  const meta = data.user?.user_metadata ?? {};
  const raw = [meta.full_name, meta.name].find((v): v is string => typeof v === "string" && v.trim().length > 0);
  const name = raw?.trim().slice(0, 20) ?? "";
  return Response.json({ buyer: name ? { name, phone: "" } : null });
}
