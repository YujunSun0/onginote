// 이메일 회원가입: 입력 확인, 재가입 제한, 중복 가입, 메일 링크(/auth/confirm) 인증·비밀번호 재설정, 비밀번호 로그인.
// 실제 메일은 보내지 않는다: 가입은 API 로 신청하고, 메일 속 링크는 관리자 API(generateLink)로 만들어 연다.
import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { B, admin, check, skip } from "./_lib.mjs";

const EMAIL = "onginote-test-signup@example.com";
const BLOCKED = "onginote-test-signup-blocked@example.com";
const PASSWORD = "testpass1234";

const post = (body) =>
  fetch(`${B}/api/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({
    status: r.status,
    body: await r.json().catch(() => ({})),
  }));

async function removeByEmail(email) {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const u of data.users.filter((u) => u.email === email)) {
    await admin.from("usage").delete().eq("user_id", u.id);
    await admin.from("usage_daily").delete().eq("user_id", u.id);
    await admin.auth.admin.deleteUser(u.id);
  }
}

/** 메일 링크를 열어 본다: 어디로 보내는지, 로그인 쿠키를 주는지 */
async function openLink(tokenHash, type) {
  const r = await fetch(`${B}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=${type}&next=/people`, { redirect: "manual" });
  const cookies = r.headers.getSetCookie().filter((c) => c.startsWith("sb-") && !/Max-Age=0/i.test(c));
  return { status: r.status, location: r.headers.get("location") ?? "", signedIn: cookies.length > 0 };
}

export default async function testSignup() {
  await removeByEmail(EMAIL);
  await removeByEmail(BLOCKED);
  const blockedHash = createHmac("sha256", process.env.ONGI_EMAIL_HASH_KEY).update(BLOCKED).digest("hex");

  try {
    // ── 입력 확인
    check("이메일 형식 틀림 400", (await post({ email: "nope", password: PASSWORD })).status === 400);
    check("비밀번호 짧음 400", (await post({ email: EMAIL, password: "ab12" })).status === 400);
    check("비밀번호 숫자 없음 400", (await post({ email: EMAIL, password: "abcdefghij" })).status === 400);

    // ── 재가입 제한: 계정을 만들기 전에 막는다
    await admin.from("withdrawn_emails").upsert({ email_hash: blockedHash, withdrawn_at: new Date().toISOString() });
    const blocked = await post({ email: BLOCKED, password: PASSWORD });
    check("탈퇴 30일 안 이메일 403", blocked.status === 403 && /다시 가입할 수 없어요/.test(blocked.body.error ?? ""), blocked.body.error);
    const { data: list0 } = await admin.auth.admin.listUsers({ perPage: 1000 });
    check("막힌 이메일로는 계정이 안 생김", !list0.users.some((u) => u.email === BLOCKED));

    // ── 가입 신청: Supabase 는 example.com 주소를 받지 않아서 안내 문구만 본다
    const made = await post({ email: EMAIL.toUpperCase(), password: PASSWORD, next: "/people" });
    // 짧은 시간에 여러 번 돌리면 Supabase 가입 횟수 제한(429)에 걸린다. 그때도 안내 문구가 나가야 한다
    if (made.status === 429) check("가입 횟수 제한은 429 와 안내", /요청이 너무 많아요/.test(made.body.error ?? ""), made.body.error);
    else check("받지 않는 주소는 400 과 안내", made.status === 400 && /가입할 수 없어요/.test(made.body.error ?? ""), `${made.status} ${made.body.error}`);

    // 가입 신청과 같은 상태(인증 전 계정 + 인증 링크)를 메일 없이 만든다
    const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "signup", email: EMAIL, password: PASSWORD });
    if (linkErr) throw linkErr;
    check("인증 전: 메일 확인 안 됨", !link.user?.email_confirmed_at);
    const sb0 = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
    const early = await sb0.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    if (early.error) check("인증 전 로그인 막힘", early.error.code === "email_not_confirmed", early.error.code);
    else skip("인증 전 로그인 막힘 (Supabase 에서 Confirm email 이 꺼져 있음)");
    const opened = await openLink(link.properties.hashed_token, "signup");
    check("인증 링크: 로그인되고 next 로 이동", opened.status === 307 && opened.location.endsWith("/people") && opened.signedIn, `${opened.status} ${opened.location}`);
    const again = await openLink(link.properties.hashed_token, "signup");
    check("같은 링크 두 번째는 실패 안내", again.location.includes("/login?error=confirm"), again.location);

    // ── 중복 가입
    const dup = await post({ email: EMAIL, password: PASSWORD });
    check("이미 가입된 이메일 409", dup.status === 409, `${dup.status} ${dup.body.error}`);

    // ── 비밀번호 로그인
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
    const wrong = await sb.auth.signInWithPassword({ email: EMAIL, password: "wrongpass99" });
    check("틀린 비밀번호 거절", wrong.error?.code === "invalid_credentials", wrong.error?.code);
    const ok = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    check("인증된 계정 로그인", !!ok.data.session && ok.data.user?.app_metadata?.provider === "email", ok.error?.message);

    // ── 비밀번호 재설정 메일 링크
    const { data: rec, error: recErr } = await admin.auth.admin.generateLink({ type: "recovery", email: EMAIL });
    if (recErr) throw recErr;
    const reset = await openLink(rec.properties.hashed_token, "recovery");
    check("재설정 링크: 로그인되고 새 비밀번호 화면으로", reset.location.endsWith("/reset-password") && reset.signedIn, reset.location);

    // ── 잘못된 링크
    const bad = await openLink("not-a-real-token", "signup");
    check("잘못된 링크는 로그인 화면 안내", bad.location.includes("/login?error=confirm") && !bad.signedIn);
    const badType = await fetch(`${B}/auth/confirm?token_hash=x&type=admin`, { redirect: "manual" });
    check("모르는 type 거절", (badType.headers.get("location") ?? "").includes("error=confirm"));

    // ── 로그인 화면이 로그인 없이 열린다
    const page = await fetch(`${B}/login`);
    check("로그인 화면 200", page.status === 200);

  } finally {
    await admin.from("withdrawn_emails").delete().eq("email_hash", blockedHash);
    await removeByEmail(EMAIL);
    await removeByEmail(BLOCKED);
  }
}
