"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { isUserCancel } from "@/lib/portone-client";
import { reportBackHref } from "@/lib/report-back";

export default function ReportSuccessPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <Suspense fallback={<p className="text-sm text-muted">결제를 확인하는 중…</p>}>
        <Finish />
      </Suspense>
    </main>
  );
}

/** 결제창이 끝난 화면 (PC 는 창이 닫힌 뒤, 모바일은 리디렉션): 서버가 포트원에 결제를 조회해서 확인한 뒤 리포트로 보낸다 */
function Finish() {
  const params = useSearchParams();
  const router = useRouter();
  const paymentId = params.get("paymentId");
  const code = params.get("code");
  const message = params.get("message");
  const [error, setError] = useState<string | null>(() => {
    if (code) return isUserCancel(code, message) ? "결제를 취소했어요." : (message ?? "결제하지 못했어요.");
    return paymentId ? null : "결제 정보가 없어요.";
  });
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current || !paymentId || code) return;
    sent.current = true;
    fetch("/api/reports/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId }),
    })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "결제를 확인하지 못했어요.");
        router.replace(typeof j.href === "string" && j.href.startsWith("/") && !j.href.startsWith("//") ? j.href : "/report");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "결제를 확인하지 못했어요."));
    window.history.replaceState(null, "", "/report/success");
  }, [paymentId, code, router]);

  if (!error) return <p className="text-sm text-muted">결제를 확인하는 중이에요. 창을 닫지 말아 주세요…</p>;
  return (
    <>
      <p className="font-display text-xl">결제를 마치지 못했어요</p>
      <p className="mt-2 max-w-sm text-sm text-ink-soft">{error}</p>
      <Link href={reportBackHref()} replace className="mt-6 flex h-12 items-center rounded-full bg-accent px-6 font-bold text-white">
        리포트로 돌아가기
      </Link>
    </>
  );
}
