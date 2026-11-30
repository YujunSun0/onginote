import { PortOneClient, PortOneError } from "@portone/server-sdk";
import { businessReady } from "./legal";

/**
 * 포트원(KG이니시스) 설정. 서버 전용.
 * - 일반결제(리포트, 카드·간편결제)와 정기결제(온기 패스 빌링키)는 채널이 다르다.
 * - PORTONE_LIVE=1 이면 실제 결제 채널: 사업자 정보를 다 표시하기 전에는 결제를 열지 않는다 (전자상거래법 제10조).
 */
export interface PortOneConfig {
  storeId: string;
  payChannelKey: string;
  billingChannelKey: string;
  live: boolean;
}

export function portoneConfig(): PortOneConfig | null {
  const storeId = process.env.NEXT_PUBLIC_PORTONE_STORE_ID;
  const payChannelKey = process.env.NEXT_PUBLIC_PORTONE_CHANNEL_KEY;
  const billingChannelKey = process.env.NEXT_PUBLIC_PORTONE_BILLING_CHANNEL_KEY;
  if (!storeId || !payChannelKey || !billingChannelKey || !process.env.PORTONE_API_SECRET) return null;
  return { storeId, payChannelKey, billingChannelKey, live: process.env.PORTONE_LIVE === "1" };
}

/** 결제창을 열어도 되는지. 안 되면 사용자에게 보여 줄 말 */
export function checkoutBlocked(): { error: string; status: number } | null {
  const cfg = portoneConfig();
  if (!cfg) return { error: "결제 설정이 아직 안 됐어요. 잠시 후 다시 시도해 주세요.", status: 503 };
  if (cfg.live && !businessReady()) {
    console.error("PORTONE_LIVE=1 이지만 사업자 정보(src/lib/legal.ts BUSINESS)가 다 채워지지 않았어요.");
    return { error: "결제 준비 중이에요. 조금만 기다려 주세요.", status: 503 };
  }
  return null;
}

let _client: ReturnType<typeof PortOneClient> | null = null;
export function portone() {
  const secret = process.env.PORTONE_API_SECRET;
  if (!secret) throw new Error("PORTONE_API_SECRET 이 없어요");
  if (!_client) _client = PortOneClient({ secret });
  return _client;
}

/** 포트원 API 오류의 종류와 문구 (네트워크 오류 등은 null) */
export function portoneErrorData(err: unknown): { type: string; message: string } | null {
  if (!(err instanceof PortOneError)) return null;
  const data = (err as unknown as { data?: { type?: string; message?: string; pgMessage?: string } }).data;
  return { type: data?.type ?? "UNKNOWN", message: data?.pgMessage || data?.message || err.message || "결제 요청이 실패했어요." };
}

/** 키·채널 설정 오류처럼 우리 쪽 문제 (고객의 결제 실패로 세지 않는다) */
const MERCHANT_ERRORS = new Set(["UNAUTHORIZED", "FORBIDDEN", "CHANNEL_NOT_FOUND", "INVALID_REQUEST"]);
export const isMerchantError = (type: string) => MERCHANT_ERRORS.has(type);
