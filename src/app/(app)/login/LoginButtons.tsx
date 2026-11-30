"use client";

import { useState } from "react";
import { EMAIL_RE, PASSWORD_MIN, authErrorMessage, passwordProblem } from "@/lib/auth-email";
import { createClient } from "@/lib/supabase/client";

type Provider = "kakao" | "google";

export function LoginButtons({ next }: { next: string }) {
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signIn(provider: Provider) {
    setPending(provider);
    setError(null);
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
    const { error } = await createClient().auth.signInWithOAuth({
      provider,
      // 카카오: Supabase 가 이메일·닉네임·프로필 사진 동의를 기본으로 요청한다.
      // 카카오 개발자 콘솔의 동의항목에서 셋 다 켜 둬야 한다 (docs/DEVELOPMENT.md 의 설정 안내 참고).
      options: { redirectTo },
    });
    if (error) {
      setError("로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.");
      setPending(null);
    }
    // 성공하면 카카오/구글 화면으로 이동한다
  }

  return (
    <div className="flex flex-col gap-3 pt-8">
      <button
        type="button"
        onClick={() => signIn("kakao")}
        disabled={pending !== null}
        className="flex h-13 items-center justify-center gap-2 rounded-2xl bg-[#FEE500] text-[15px] font-bold text-black/85 disabled:opacity-60"
      >
        <KakaoMark />
        {pending === "kakao" ? "카카오로 이동하는 중…" : "카카오로 시작하기"}
      </button>
      <button
        type="button"
        onClick={() => signIn("google")}
        disabled={pending !== null}
        className="flex h-13 items-center justify-center gap-2 rounded-2xl border border-line-strong bg-white text-[15px] font-bold text-ink disabled:opacity-60"
      >
        <GoogleMark />
        {pending === "google" ? "구글로 이동하는 중…" : "구글로 시작하기"}
      </button>
      {error && (
        <p role="alert" className="text-center text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3 pt-2 text-xs text-muted" aria-hidden>
        <span className="h-px flex-1 bg-line" />
        또는 이메일로
        <span className="h-px flex-1 bg-line" />
      </div>
      <EmailForm next={next} />
    </div>
  );
}

type Mode = "login" | "signup" | "forgot";

const TITLES: Record<Mode, string> = { login: "이메일로 로그인", signup: "이메일로 회원가입", forgot: "비밀번호 찾기" };
const SUBMITS: Record<Mode, string> = { login: "로그인", signup: "가입하기", forgot: "재설정 메일 받기" };

/** 이메일 로그인·회원가입·비밀번호 찾기 */
function EmailForm({ next }: { next: string }) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    setDone(null);
    setUnconfirmed(false);
    setPassword("");
    setPassword2("");
  }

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
        setDone(`${addr}로 인증 메일을 보냈어요. 메일의 링크를 누르면 가입이 끝나요. 메일이 안 보이면 스팸함도 확인해 주세요.`);
      } else {
        const { error } = await createClient().auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) return setError(authErrorMessage(error));
        // 가입 여부를 알려 주지 않으려고 항상 같은 안내를 한다
        setDone(`${addr}로 가입되어 있다면 비밀번호를 다시 정하는 메일을 보냈어요. 메일의 링크를 눌러 주세요.`);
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
    setDone("인증 메일을 다시 보냈어요.");
  }

  const input = "h-12 w-full rounded-2xl border border-line-strong bg-white px-4 text-[15px] outline-none focus:border-accent";
  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5" noValidate aria-label={TITLES[mode]}>
      {mode !== "login" && <p className="text-center text-sm font-bold">{TITLES[mode]}</p>}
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
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
          {unconfirmed && (
            <button type="button" onClick={resend} disabled={busy} className="ml-1 font-bold underline underline-offset-2">
              인증 메일 다시 받기
            </button>
          )}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-2xl bg-white px-4 py-3 text-sm leading-relaxed text-ink-soft">
          {done}
        </p>
      )}
      <button type="submit" disabled={busy} className="h-13 rounded-2xl bg-accent text-[15px] font-bold text-white disabled:opacity-60">
        {busy ? "잠시만요…" : SUBMITS[mode]}
      </button>
      <p className="flex justify-center gap-3 pt-1 text-sm text-ink-soft">
        {mode === "login" ? (
          <>
            <button type="button" onClick={() => switchMode("signup")} className="font-bold text-accent-text underline-offset-2 hover:underline">
              이메일로 회원가입
            </button>
            <span aria-hidden className="text-line-strong">
              |
            </span>
            <button type="button" onClick={() => switchMode("forgot")} className="underline-offset-2 hover:underline">
              비밀번호 찾기
            </button>
          </>
        ) : (
          <button type="button" onClick={() => switchMode("login")} className="underline-offset-2 hover:underline">
            {mode === "signup" ? "이미 가입했어요 · 로그인" : "로그인으로 돌아가기"}
          </button>
        )}
      </p>
    </form>
  );
}

function KakaoMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3C6.48 3 2 6.48 2 10.78c0 2.78 1.86 5.22 4.66 6.6l-.95 3.48c-.08.3.26.54.52.37l4.15-2.74c.53.06 1.07.09 1.62.09 5.52 0 10-3.48 10-7.8S17.52 3 12 3z"
      />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.81z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.29 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.28a12 12 0 0 0 0 10.78l4.01-3.1z" />
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.97 11.97 0 0 0 12 0 12 12 0 0 0 1.28 6.61l4.01 3.1C6.23 6.87 8.88 4.76 12 4.76z" />
    </svg>
  );
}
