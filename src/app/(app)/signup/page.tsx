import { AuthShell } from "../login/AuthShell";

export const metadata = { title: "회원가입 · 온기노트" };

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <AuthShell
      mode="signup"
      title="이메일로 회원가입"
      subtitle="이메일 인증만 하면 바로 시작할 수 있어요."
      character="mongle"
      back="/login/email"
      searchParams={searchParams}
    />
  );
}
