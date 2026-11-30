"use client";

import Link from "next/link";
import { useState } from "react";
import { BackIcon } from "@/components/Icons";
import { PASSWORD_MIN, authErrorMessage, passwordProblem } from "@/lib/auth-email";
import { createClient } from "@/lib/supabase/client";

/**
 * 새 비밀번호 정하기. 비밀번호 찾기 메일의 링크(/auth/confirm)로 로그인된 상태로 오거나,
 * 이메일로 가입한 사람이 마이페이지에서 온다.
 */
export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const p = passwordProblem(password);
    if (p) return setError(p);
    if (password !== password2) return setError("비밀번호가 서로 달라요.");
    setBusy(true);
    const { error } = await createClient().auth.updateUser({ password });
    setBusy(false);
    if (error) return setError(authErrorMessage(error));
    setDone(true);
  }

  const input = "h-12 w-full rounded-2xl border border-line-strong bg-white px-4 text-[15px] outline-none focus:border-accent";
  return (
    <main className="px-5 pb-16 pt-4 lg:mx-auto lg:max-w-md lg:pt-10">
      <div className="flex items-center gap-1">
        <Link href="/me" aria-label="마이페이지로" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-peach">
          <BackIcon size={22} />
        </Link>
        <h1 className="font-display text-[22px]">새 비밀번호 정하기</h1>
      </div>

      {done ? (
        <section className="mt-6 rounded-3xl bg-white p-6 text-center">
          <p className="font-bold">비밀번호를 바꿨어요</p>
          <p className="pt-1 text-sm text-ink-soft">다음 로그인부터 새 비밀번호를 쓰면 돼요.</p>
          <Link href="/" className="mt-4 flex h-12 items-center justify-center rounded-2xl bg-accent font-bold text-white">
            홈으로
          </Link>
        </section>
      ) : (
        <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-2.5">
          <input
            type="password"
            aria-label="새 비밀번호"
            autoComplete="new-password"
            placeholder={`새 비밀번호 (영문·숫자 ${PASSWORD_MIN}자 이상)`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={input}
          />
          <input
            type="password"
            aria-label="새 비밀번호 확인"
            autoComplete="new-password"
            placeholder="새 비밀번호 확인"
            value={password2}
            onChange={(e) => setPassword2(e.target.value)}
            className={input}
          />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className="mt-1 h-13 rounded-2xl bg-accent text-[15px] font-bold text-white disabled:opacity-60">
            {busy ? "바꾸는 중…" : "비밀번호 바꾸기"}
          </button>
        </form>
      )}
    </main>
  );
}
