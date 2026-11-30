import Link from "next/link";
import { Suspense } from "react";
import { BackIcon } from "@/components/Icons";
import { CharacterFace } from "@/components/CharacterFace";
import type { CharacterId } from "@/lib/types";
import { EmailForm, type EmailMode } from "./EmailForm";

/** 이메일 로그인·회원가입·비밀번호 찾기 화면의 공통 틀 */
export function AuthShell({
  mode,
  title,
  subtitle,
  character,
  back,
  searchParams,
}: {
  mode: EmailMode;
  title: string;
  subtitle: string;
  character: CharacterId;
  back: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center px-6 pb-12 pt-4">
      <div className="w-full max-w-sm">
        <Link href={back} aria-label="뒤로" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-peach">
          <BackIcon size={22} />
        </Link>
        <div className="flex flex-col items-center pt-4 text-center">
          <CharacterFace id={character} size={80} />
          <h1 className="pt-4 font-display text-[26px] text-accent-text">{title}</h1>
          <p className="break-keep pt-1.5 text-[15px] leading-relaxed text-ink-soft">{subtitle}</p>
        </div>
        <Suspense fallback={<div className="min-h-[260px]" />}>
          <Form mode={mode} searchParams={searchParams} />
        </Suspense>
        <nav className="flex justify-center gap-3 pt-10 text-xs text-muted">
          <Link href="/terms" className="underline underline-offset-2">
            이용약관
          </Link>
          <Link href="/privacy" className="font-bold underline underline-offset-2">
            개인정보 처리방침
          </Link>
        </nav>
      </div>
    </main>
  );
}

async function Form({ mode, searchParams }: { mode: EmailMode; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/";
  return <EmailForm mode={mode} next={next} />;
}
