"use client";

import { useEffect, useState } from "react";
import { formatPhone, phoneDigits, type Buyer } from "@/lib/buyer";

/**
 * 결제할 때 받는 구매자 이름·휴대폰 번호 (KG이니시스가 결제 확인과 영수증에 쓴다).
 * 지난번에 쓴 값이 있으면 미리 채운다.
 */
export function useBuyer() {
  const [buyer, setBuyer] = useState<Buyer>({ name: "", phone: "" });
  useEffect(() => {
    let alive = true;
    fetch("/api/billing/buyer", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j?.buyer) setBuyer((b) => (b.name || b.phone ? b : { name: j.buyer.name, phone: formatPhone(j.buyer.phone) }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return [buyer, setBuyer] as const;
}

export function BuyerFields({ buyer, onChange }: { buyer: Buyer; onChange: (b: Buyer) => void }) {
  const input = "h-11 w-full rounded-xl border border-line-strong bg-white px-3 text-[15px] outline-none focus:border-accent";
  return (
    <fieldset className="grid grid-cols-[1fr_1.4fr] gap-2">
      <legend className="pb-1.5 text-xs font-bold text-ink-soft">구매자 정보</legend>
      <input
        aria-label="구매자 이름"
        autoComplete="name"
        placeholder="이름"
        maxLength={20}
        value={buyer.name}
        onChange={(e) => onChange({ ...buyer, name: e.target.value })}
        className={input}
      />
      <input
        aria-label="휴대폰 번호"
        type="tel"
        inputMode="numeric"
        autoComplete="tel"
        placeholder="휴대폰 번호"
        maxLength={13}
        value={buyer.phone}
        onChange={(e) => onChange({ ...buyer, phone: formatPhone(phoneDigits(e.target.value).slice(0, 11)) })}
        className={input}
      />
    </fieldset>
  );
}
