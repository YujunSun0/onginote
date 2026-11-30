/** 결제할 때 받는 구매자 정보 (KG이니시스 필수). 화면과 서버가 같이 쓴다 */

export interface Buyer {
  name: string;
  phone: string; // 숫자만, 010xxxxxxxx
}

/** 숫자만 남긴다 */
export const phoneDigits = (s: string) => s.replace(/[^0-9]/g, "");

/** 화면 표시용: 010-1234-5678 */
export function formatPhone(digits: string): string {
  const d = phoneDigits(digits);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
}

/** 문제가 없으면 정리한 값, 있으면 안내 문구 */
export function checkBuyer(input: { name?: unknown; phone?: unknown }): { ok: true; buyer: Buyer } | { ok: false; error: string } {
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  const phone = typeof input.phone === "string" ? phoneDigits(input.phone) : "";
  if (name.length < 2 || name.length > 20) return { ok: false, error: "구매자 이름을 2~20자로 적어 주세요." };
  if (!/^01[016789][0-9]{7,8}$/.test(phone)) return { ok: false, error: "휴대폰 번호를 확인해 주세요. (예: 010-1234-5678)" };
  return { ok: true, buyer: { name, phone } };
}
