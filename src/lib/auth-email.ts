/** 이메일 가입·로그인에서 화면과 서버가 같이 쓰는 것 */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72; // Supabase(bcrypt)가 받는 최대 길이

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 비밀번호 확인. 문제가 없으면 null */
export function passwordProblem(pw: string): string | null {
  if (pw.length < PASSWORD_MIN) return `비밀번호는 ${PASSWORD_MIN}자 이상으로 정해 주세요.`;
  if (pw.length > PASSWORD_MAX) return `비밀번호는 ${PASSWORD_MAX}자까지 쓸 수 있어요.`;
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "비밀번호에 영문과 숫자를 함께 넣어 주세요.";
  return null;
}

/** 로그인 뒤 돌아갈 곳. 외부 주소로 보내는 오픈 리다이렉트를 막는다 */
export function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

/** Supabase 인증 오류를 사용자에게 보여줄 말로 */
export function authErrorMessage(err: { message?: string; code?: string } | null | undefined): string {
  const code = err?.code ?? "";
  const msg = err?.message ?? "";
  if (code === "invalid_credentials" || /Invalid login credentials/i.test(msg)) return "이메일 또는 비밀번호가 맞지 않아요.";
  if (code === "email_not_confirmed" || /Email not confirmed/i.test(msg)) return "메일 인증이 아직 안 됐어요. 받은 메일의 링크를 눌러 주세요.";
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || /rate limit/i.test(msg))
    return "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
  if (code === "email_address_invalid") return "이 이메일 주소로는 가입할 수 없어요. 다른 주소를 써 주세요.";
  if (code === "email_address_not_authorized") return "지금은 인증 메일을 보낼 수 없어요. 카카오나 구글로 시작해 주세요.";
  if (code === "weak_password") return "더 안전한 비밀번호로 정해 주세요.";
  if (code === "same_password") return "지금 쓰는 비밀번호와 다르게 정해 주세요.";
  return "처리하지 못했어요. 잠시 후 다시 시도해 주세요.";
}
