import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { safeNext } from "@/lib/auth-email";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { rejoinBlockedUntil } from "@/lib/withdrawal";

const TYPES: EmailOtpType[] = ["signup", "email", "recovery", "email_change", "invite", "magiclink"];

/**
 * 메일 링크(가입 인증, 비밀번호 재설정)가 오는 곳. token_hash 로 확인해서 다른 기기·브라우저에서 열어도 된다.
 * Supabase 메일 템플릿의 링크를 이 주소로 바꿔 둔다 (docs/DEVELOPMENT.md).
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const forwardedHost = request.headers.get("x-forwarded-host");
  const base = process.env.NODE_ENV !== "development" && forwardedHost ? `https://${forwardedHost}` : origin;

  if (tokenHash && type && TYPES.includes(type)) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error && data.user) {
      if (type === "recovery") return NextResponse.redirect(`${base}/reset-password`);
      // 가입 신청과 인증 사이에 탈퇴 기록이 생겼을 수도 있어서 한 번 더 본다.
      // 탈퇴하면 예전 계정은 이미 지워졌으므로, 여기서 걸리는 계정은 방금 가입 신청한 계정이다.
      if (type === "signup" || type === "email") {
        const until = data.user.email ? await rejoinBlockedUntil(data.user.email) : null;
        if (until) {
          await supabase.auth.signOut();
          await createAdminClient().auth.admin.deleteUser(data.user.id);
          return NextResponse.redirect(`${base}/login?error=rejoin&until=${until}`);
        }
      }
      return NextResponse.redirect(`${base}${safeNext(searchParams.get("next"))}`);
    }
    console.error("auth confirm failed", error?.code, error?.message);
  }
  return NextResponse.redirect(`${base}/login?error=confirm`);
}
