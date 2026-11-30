import { AuthShell } from "../AuthShell";

export const metadata = { title: "비밀번호 찾기 · 온기노트" };

export default function ForgotPage({ searchParams }: PageProps<"/login/forgot">) {
  return <AuthShell mode="forgot" title="비밀번호 찾기" subtitle="걱정 마요, 금방 다시 정할 수 있어요." character="yeoul" back="/login/email" searchParams={searchParams} />;
}
