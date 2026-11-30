-- 결제를 토스페이먼츠에서 포트원(KG이니시스)으로 옮긴다 (2026-11-30).
--
-- KG이니시스는 결제할 때 구매자 이름·휴대폰 번호·이메일이 꼭 필요하다.
-- 매달 서버가 빌링키로 결제할 때도 보내야 해서, 결제 정보(billing_customers)에 같이 둔다. 서버만 읽는다 (RLS, 권한 없음 그대로).
-- customer_key 는 포트원 고객 아이디(customer.id)로 그대로 쓴다.

alter table public.billing_customers add column if not exists buyer_name text;
alter table public.billing_customers add column if not exists buyer_phone text;

-- 예전 토스 빌링키(테스트 키로 만든 것)는 포트원에서 쓸 수 없다. 남은 테스트 구독은 다음 갱신 때 만료된다.
update public.billing_customers set billing_key = null where billing_key is not null;
