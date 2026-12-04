-- USDC migration PR-02: hourly XLM/USD prices for historic XLM rows (DESIGN §1.4, PR-13).
--
-- After the switch, an XLM row in Activity shows "≈ $1.23" at the time of the transaction, never at today's
-- price. When Salapi has no receipt quote for that transaction, PR-13 reads the price from this table:
-- one row per UTC hour, filled from CoinGecko coins/stellar/market_chart/range by a daily cron and a lazy
-- fill. A row missing here means the Activity row shows XLM only. Prices are kept as numeric and converted
-- with scaled bigint math, never float.
--
-- bucket_start must be a whole UTC hour. The check names UTC explicitly so it does not depend on the
-- session TimeZone setting (date_trunc on a timestamptz truncates in the session zone).
--
-- Additive only: one new table, service-role only, closed to anon and authenticated clients. Nothing reads
-- or writes it until PR-13 ships, so the app is unchanged.
--
-- Rollback (down). Only before PR-13 is deployed, or while the table is empty:
--   select count(*) from public.market_price_history;
--   drop table if exists public.market_price_history;
-- After PR-13 the rows are a refillable cache of public CoinGecko prices, but once CoinGecko is removed
-- (addendum PR-19) they are the only source of historic XLM values, so do not drop the table after that.

begin;

create table if not exists public.market_price_history (
  asset text not null check (asset = 'XLM'),
  bucket_start timestamptz not null
    check (date_trunc('hour', bucket_start at time zone 'UTC') = bucket_start at time zone 'UTC'),
  usd numeric(20, 10) not null check (usd > 0),
  source text not null default 'coingecko' check (source = 'coingecko'),
  fetched_at timestamptz not null default now(),
  constraint market_price_history_pkey primary key (asset, bucket_start)
);

alter table public.market_price_history enable row level security;
revoke all on public.market_price_history from public, anon, authenticated, service_role;
grant select, insert, update on public.market_price_history to service_role;
drop policy if exists "market_price_history_no_client_access" on public.market_price_history;
create policy "market_price_history_no_client_access" on public.market_price_history as restrictive
for all to anon, authenticated using (false) with check (false);

commit;
