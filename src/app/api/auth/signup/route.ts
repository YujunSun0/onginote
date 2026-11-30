import { EMAIL_RE, authErrorMessage, passwordProblem, safeNext } from "@/lib/auth-email";
import { createClient } from "@/lib/supabase/server";
import { REJOIN_BLOCK_DAYS, rejoinBlockedUntil } from "@/lib/withdrawal";

/**
 * 이메일 회원가입. 재가입 제한을 Supabase 에 계정을 만들기 전에 확인하려고 서버에서 한다.
 * 메일 인증을 켜 두면 세션 없이 끝나고(인증 메일 → /auth/confirm), 끄면 바로 로그인된다.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown; next?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!EMAIL_RE.test(email) || email.length > 254) return Response.json({ error: "이메일 주소를 확인해 주세요." }, { status: 400 });
  const pwProblem = passwordProblem(password);
  if (pwProblem) return Response.json({ error: pwProblem }, { status: 400 });

  const until = await rejoinBlockedUntil(email);
  if (until) {
    const [, m, d] = until.split("-").map(Number);
    return Response.json({ error: `탈퇴한 뒤 ${REJOIN_BLOCK_DAYS}일 동안은 같은 이메일로 다시 가입할 수 없어요. ${m}월 ${d}일부터 가입할 수 있어요.` }, { status: 403 });
  }

  const origin = new URL(request.url).origin;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(safeNext(body?.next))}` },
  });
  if (error) {
    if (error.code === "user_already_exists" || /already registered/i.test(error.message)) return alreadyExists();
    console.error("signup failed", error.code, error.message);
    return Response.json({ error: authErrorMessage(error) }, { status: error.status && error.status < 500 ? error.status : 502 });
  }
  // 이미 있는 이메일이면 Supabase 는 오류 대신 로그인 수단이 없는 가짜 사용자를 돌려준다
  if (data.user && (data.user.identities ?? []).length === 0) return alreadyExists();
  return Response.json({ needsConfirm: !data.session });
}

function alreadyExists() {
  return Response.json(
    { error: "이미 가입된 이메일이에요. 로그인해 주세요. 카카오·구글로 가입했다면 그 방법으로 로그인하면 돼요." },
    { status: 409 },
  );
}
