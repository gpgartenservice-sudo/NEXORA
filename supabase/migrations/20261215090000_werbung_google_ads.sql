-- NEXORA: Bereich „Werbung“ – Google Ads verbinden (nur lesen)
--
-- Einmalig im Supabase-Dashboard ausführen: SQL Editor -> New query ->
-- diesen kompletten Inhalt einfügen -> Run. Danach die Server-Funktion "ads"
-- einspielen (siehe supabase/README.md, Abschnitt „Google Ads verbinden“).
--
-- Lunaxora liest nur: Werbekonto, Kampagnen und ihre Zahlen pro Tag
-- (Impressionen, Klicks, Kosten, Conversions). Es wird nichts bei Google geändert.

-- ---------------------------------------------------------------------------
-- Verbundenes Werbekonto (eins pro Nutzer). token_data ist von der
-- Server-Funktion "ads" verschlüsselt – die App kann es nicht entschlüsseln.
-- status 'choose' = nach der Anmeldung noch kein Werbekonto ausgewählt
-- (choices = Konten, auf die das Google-Konto Zugriff hat).
-- ---------------------------------------------------------------------------
create table if not exists public.ads_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null default 'google_ads' check (provider in ('google_ads')),
  customer_id text check (customer_id ~ '^[0-9]{1,20}$'),
  -- Verwaltungskonto (MCC), über das zugegriffen wird; sonst gleich customer_id
  login_customer_id text check (login_customer_id ~ '^[0-9]{1,20}$'),
  name text check (char_length(name) <= 200),
  currency_code text check (char_length(currency_code) <= 10),
  time_zone text check (char_length(time_zone) <= 100),
  test_account boolean not null default false,
  choices jsonb not null default '[]'::jsonb
    check (jsonb_typeof(choices) = 'array' and pg_column_size(choices) <= 65536),
  token_data text check (char_length(token_data) <= 8000),
  status text not null default 'ok' check (status in ('ok', 'choose', 'reconnect')),
  last_error text check (char_length(last_error) <= 500),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

-- ---------------------------------------------------------------------------
-- Kampagnen des gewählten Werbekontos (aktueller Stand)
-- ---------------------------------------------------------------------------
create table if not exists public.ads_campaigns (
  account_id uuid not null references public.ads_accounts (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  campaign_id text not null check (campaign_id ~ '^[0-9]{1,20}$'),
  name text check (char_length(name) <= 300),
  status text check (char_length(status) <= 30),
  channel text check (char_length(channel) <= 40),
  budget_micros bigint check (budget_micros >= 0),
  synced_at timestamptz not null default now(),
  primary key (account_id, campaign_id)
);

create index if not exists ads_campaigns_user_idx on public.ads_campaigns (user_id);

-- ---------------------------------------------------------------------------
-- Zahlen pro Kampagne und Tag (die letzten 90 Tage werden bei jedem Abgleich
-- neu geschrieben – Google korrigiert Conversions oft noch Tage später)
-- ---------------------------------------------------------------------------
create table if not exists public.ads_campaign_stats (
  account_id uuid not null references public.ads_accounts (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  campaign_id text not null check (campaign_id ~ '^[0-9]{1,20}$'),
  day date not null,
  impressions bigint not null default 0 check (impressions >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  conversions numeric(16, 2) not null default 0 check (conversions >= 0),
  conversions_value numeric(18, 2) not null default 0 check (conversions_value >= 0),
  primary key (account_id, campaign_id, day)
);

create index if not exists ads_campaign_stats_user_idx on public.ads_campaign_stats (user_id, day desc);

-- ---------------------------------------------------------------------------
-- Zugriff: jeder sieht und ändert nur seine eigenen Einträge
-- ---------------------------------------------------------------------------
alter table public.ads_accounts enable row level security;
alter table public.ads_campaigns enable row level security;
alter table public.ads_campaign_stats enable row level security;

drop policy if exists "ads_accounts_select_own" on public.ads_accounts;
create policy "ads_accounts_select_own" on public.ads_accounts
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "ads_accounts_insert_own" on public.ads_accounts;
create policy "ads_accounts_insert_own" on public.ads_accounts
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "ads_accounts_update_own" on public.ads_accounts;
create policy "ads_accounts_update_own" on public.ads_accounts
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "ads_accounts_delete_own" on public.ads_accounts;
create policy "ads_accounts_delete_own" on public.ads_accounts
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Kampagnen und Zahlen nur zu eigenen Werbekonten
drop policy if exists "ads_campaigns_select_own" on public.ads_campaigns;
create policy "ads_campaigns_select_own" on public.ads_campaigns
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "ads_campaigns_insert_own" on public.ads_campaigns;
create policy "ads_campaigns_insert_own" on public.ads_campaigns
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.ads_accounts a where a.id = account_id and a.user_id = (select auth.uid()))
  );
drop policy if exists "ads_campaigns_update_own" on public.ads_campaigns;
create policy "ads_campaigns_update_own" on public.ads_campaigns
  for update to authenticated using ((select auth.uid()) = user_id) with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.ads_accounts a where a.id = account_id and a.user_id = (select auth.uid()))
  );
drop policy if exists "ads_campaigns_delete_own" on public.ads_campaigns;
create policy "ads_campaigns_delete_own" on public.ads_campaigns
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "ads_campaign_stats_select_own" on public.ads_campaign_stats;
create policy "ads_campaign_stats_select_own" on public.ads_campaign_stats
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "ads_campaign_stats_insert_own" on public.ads_campaign_stats;
create policy "ads_campaign_stats_insert_own" on public.ads_campaign_stats
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.ads_accounts a where a.id = account_id and a.user_id = (select auth.uid()))
  );
drop policy if exists "ads_campaign_stats_update_own" on public.ads_campaign_stats;
create policy "ads_campaign_stats_update_own" on public.ads_campaign_stats
  for update to authenticated using ((select auth.uid()) = user_id) with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.ads_accounts a where a.id = account_id and a.user_id = (select auth.uid()))
  );
drop policy if exists "ads_campaign_stats_delete_own" on public.ads_campaign_stats;
create policy "ads_campaign_stats_delete_own" on public.ads_campaign_stats
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.ads_accounts to authenticated;
grant select, insert, update, delete on public.ads_campaigns to authenticated;
grant select, insert, update, delete on public.ads_campaign_stats to authenticated;

drop trigger if exists ads_accounts_set_updated_at on public.ads_accounts;
create trigger ads_accounts_set_updated_at
  before update on public.ads_accounts
  for each row execute function public.set_updated_at();
