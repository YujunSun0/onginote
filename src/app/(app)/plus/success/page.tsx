"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { isUserCancel } from "@/lib/portone-client";

export default function PlusSuccessPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <Suspense fallback={<p className="text-sm text-muted">결제하는 중…</p>}>
        <Finish />
      </Suspense>
    </main>
  );
}

/** 카드 등록이 끝난 화면 (PC 는 창이 닫힌 뒤, 모바일은 리디렉션): 서버가 빌링키를 확인하고 첫 달을 결제한다 */
function Finish() {
  const params = useSearchParams();
  const router = useRouter();
  const billingKey = params.get("billingKey");
  const code = params.get("code");
  const message = params.get("message");
  const [state, setState] = useState<{ kind: "busy" } | { kind: "error"; message: string }>(() =>
    billingKey && !code
      ? { kind: "busy" }
      : { kind: "error", message: isUserCancel(code, message) ? "카드 등록을 취소했어요. 결제는 되지 않았어요." : `${message ?? "카드를 등록하지 못했어요."} 결제는 되지 않았어요.` },
  );
  const sent = useRef(false); // 개발 모드에서 effect 가 두 번 돌아도 한 번만 보낸다

  useEffect(() => {
    if (sent.current || !billingKey || code) return;
    sent.current = true;
    fetch("/api/billing/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ billingKey }),
    })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "결제하지 못했어요.");
        // 결제가 끝나면 영수증 화면으로 (뒤로 가기로 이 화면에 돌아오지 않게 replace)
        router.replace(`/plus/receipt/${encodeURIComponent(j.orderId)}?new=1`);
      })
      .catch((e) => setState({ kind: "error", message: e instanceof Error ? e.message : "결제하지 못했어요." }));
    // 주소창에서 빌링키를 지운다 (새로고침해도 다시 보내지 않게)
    window.history.replaceState(null, "", "/plus/success");
  }, [billingKey, code, router]);

  if (state.kind === "busy") return <p className="text-sm text-muted">결제하는 중이에요. 창을 닫지 말아 주세요…</p>;
  if (state.kind === "error") {
    return (
      <>
        <p className="font-display text-xl">결제하지 못했어요</p>
        <p className="mt-2 max-w-sm text-sm text-ink-soft">{state.message}</p>
        <Link href="/plus" replace className="mt-6 flex h-12 items-center rounded-full bg-accent px-6 font-bold text-white">
          다시 시도하기
        </Link>
      </>
    );
  }
  return null;
}
