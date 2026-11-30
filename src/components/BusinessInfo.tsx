import { BUSINESS, BUSINESS_LABELS, BUSINESS_PENDING, OPERATOR } from "@/lib/legal";

/** 사업자 정보 (랜딩, 약관 문서, 결제 화면 아래). 채운 칸과 진행 중인 칸만 보여 준다. */
export function BusinessInfo({ className = "" }: { className?: string }) {
  const rows = (Object.keys(BUSINESS) as (keyof typeof BUSINESS)[])
    .map((k) => [BUSINESS_LABELS[k], BUSINESS[k] ?? BUSINESS_PENDING[k] ?? null] as const)
    .filter(([, v]) => v);
  return (
    <div className={`break-keep text-[11px] leading-relaxed text-muted ${className}`}>
      <p className="font-bold">사업자 정보</p>
      <p>
        {rows.map(([label, value], i) => (
          <span key={label}>
            {i > 0 && " · "}
            {label} {value}
          </span>
        ))}
        {rows.length > 0 && " · "}이메일 {OPERATOR.email}
      </p>
    </div>
  );
}
