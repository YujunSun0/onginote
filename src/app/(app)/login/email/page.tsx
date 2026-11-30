import { AuthShell } from "../AuthShell";

export const metadata = { title: "이메일로 로그인 · 온기노트" };

export default function EmailLoginPage({ searchParams }: PageProps<"/login/email">) {
  return <AuthShell mode="login" title="이메일로 로그인" subtitle="가입한 이메일과 비밀번호를 입력해 주세요." character="mongle" back="/login" searchParams={searchParams} />;
}
