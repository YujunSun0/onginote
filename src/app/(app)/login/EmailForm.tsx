"use client";

import Link from "next/link";
import { useState } from "react";
import { EMAIL_RE, PASSWORD_MIN, authErrorMessage, passwordProblem } from "@/lib/auth-email";
import { createClient } from "@/lib/supabase/client";

export type EmailMode = "login" | "signup" | "forgot";

const SUBMITS: Record<EmailMode, string> = { login: "로그인", signup: "가입하기", forgot: "재설정 메일 받기" };

/** 이메일 로그인(/login/email)·회원가입(/signup)·비밀번호 찾기(/login/forgot) 폼 */
export function EmailForm({ mode, next }: { mode: EmailMode; next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const q = next === "/" ? "" : `?next=${encodeURIComponent(next)}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    setUnconfirmed(false);
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return setError("이메일 주소를 확인해 주세요.");
    if (mode === "login" && !password) return setError("비밀번호를 입력해 주세요.");
    if (mode === "signup") {
      const p = passwordProblem(password);
      if (p) return setError(p);
      if (password !== password2) return setError("비밀번호가 서로 달라요.");
    }
    setBusy(true);
    try {
      if (mode === "login") {
        const { error } = await createClient().auth.signInWithPassword({ email: addr, password });
        if (error) {
          setUnconfirmed(error.code === "email_not_confirmed");
          return setError(authErrorMessage(error));
        }
        // 서버가 새 로그인 쿠키를 읽도록 새로 연다 (동의 전이면 proxy 가 동의 화면으로 보낸다)
        window.location.assign(next);
      } else if (mode === "signup") {
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: addr, password, next }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) return setError(j.error || "가입하지 못했어요. 잠시 후 다시 시도해 주세요.");
        if (!j.needsConfirm) return window.location.assign(next);
        setPassword("");
        setPassword2("");
        setDone(addr);
      } else {
        const { error } = await createClient().auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) return setError(authErrorMessage(error));
        setDone(addr);
      }
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    const { error } = await createClient().auth.resend({ type: "signup", email: email.trim().toLowerCase() });
    setBusy(false);
    if (error) return setError(authErrorMessage(error));
    setUnconfirmed(false);
    setError(null);
    setDone(email.trim().toLowerCase());
  }

  // 메일을 보낸 뒤에는 폼 대신 안내만 보여 준다
  if (done && mode !== "login") {
    return (
      <section role="status" className="mt-8 rounded-3xl bg-white p-6 text-center">
        <p className="text-3xl" aria-hidden>
          ✉️
        </p>
        <p className="pt-3 font-bold">{mode === "signup" ? "인증 메일을 보냈어요" : "메일을 보냈어요"}</p>
        <p className="break-keep pt-2 text-sm leading-relaxed text-ink-soft">
          <b className="break-all text-ink">{done}</b>
          {mode === "signup"
            ? "로 보낸 메일의 버튼을 누르면 가입이 끝나요."
            : "로 가입되어 있다면 비밀번호를 다시 정하는 메일이 도착해요."}
          <br />
          메일이 안 보이면 스팸함도 확인해 주세요.
        </p>
        <Link href={`/login/email${q}`} className="mt-5 flex h-12 items-center justify-center rounded-2xl bg-accent font-bold text-white">
          로그인 화면으로
        </Link>
      </section>
    );
  }

  const input = "h-12 w-full rounded-2xl border border-line-strong bg-white px-4 text-[15px] outline-none focus:border-accent";
  return (
    <form onSubmit={submit} className="mt-8 flex flex-col gap-2.5" noValidate>
      <input
        type="email"
        aria-label="이메일"
        autoComplete="email"
        inputMode="email"
        placeholder="이메일"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={input}
      />
      {mode !== "forgot" && (
        <input
          type="password"
          aria-label="비밀번호"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          placeholder={mode === "signup" ? `비밀번호 (영문·숫자 ${PASSWORD_MIN}자 이상)` : "비밀번호"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={input}
        />
      )}
      {mode === "signup" && (
        <input
          type="password"
          aria-label="비밀번호 확인"
          autoComplete="new-password"
          placeholder="비밀번호 확인"
          value={password2}
          onChange={(e) => setPassword2(e.target.value)}
          className={input}
        />
      )}
      {mode === "forgot" && <p className="break-keep px-1 text-sm text-ink-soft">가입한 이메일을 입력하면 새 비밀번호를 정하는 링크를 보내 드려요.</p>}
      {error && (
        <p role="alert" className="break-keep px-1 text-sm text-danger">
          {error}
          {unconfirmed && (
            <button type="button" onClick={resend} disabled={busy} className="ml-1 font-bold underline underline-offset-2">
              인증 메일 다시 받기
            </button>
          )}
        </p>
      )}
      {done && mode === "login" && (
        <p role="status" className="px-1 text-sm text-ink-soft">
          인증 메일을 다시 보냈어요.
        </p>
      )}
      <button type="submit" disabled={busy} className="mt-1 h-13 rounded-2xl bg-accent text-[15px] font-bold text-white disabled:opacity-60">
        {busy ? "잠시만요…" : SUBMITS[mode]}
      </button>
      <p className="flex justify-center gap-3 pt-3 text-sm text-ink-soft">
        {mode === "login" && (
          <>
            <Link href={`/signup${q}`} className="font-bold text-accent-text underline-offset-2 hover:underline">
              회원가입
            </Link>
            <span aria-hidden className="text-line-strong">
              |
            </span>
            <Link href="/login/forgot" className="underline-offset-2 hover:underline">
              비밀번호 찾기
            </Link>
          </>
        )}
        {mode === "signup" && (
          <Link href={`/login/email${q}`} className="underline-offset-2 hover:underline">
            이미 가입했어요 · <b className="text-accent-text">로그인</b>
          </Link>
        )}
        {mode === "forgot" && (
          <Link href="/login/email" className="underline-offset-2 hover:underline">
            로그인으로 돌아가기
          </Link>
        )}
      </p>
    </form>
  );
}
