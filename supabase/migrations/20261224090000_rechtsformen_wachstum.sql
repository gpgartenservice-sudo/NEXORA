-- Lunaxora: alle Rechtsformen + Wachstums-Fahrplan von Luna
--
-- Einmalig im Supabase-Dashboard ausführen (App-Projekt): SQL Editor -> New query ->
-- diesen kompletten Inhalt einfügen -> Run. Mehrfaches Ausführen schadet nicht.
--
-- 1. Rechtsform: statt 6 jetzt alle Rechtsformen in Deutschland (src/features/onboarding/options.ts).
--    Ohne dieses Skript lässt sich z. B. „e.K.“ oder „OHG“ nicht speichern.
-- 2. growth_plans: der zweite Fahrplan, den Luna nach dem ersten erstellt (src/features/roadmap/growth-logic.ts).

-- ---------------------------------------------------------------------------
-- 1. Rechtsformen
-- ---------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_legal_form_check;
alter table public.profiles add constraint profiles_legal_form_check
  check (legal_form is null or legal_form in (
    'none', 'sole', 'freelance', 'ek', 'gbr', 'egbr', 'ohg', 'kg', 'gmbh_co_kg', 'ug_co_kg',
    'partg', 'partg_mbb', 'ug', 'gmbh', 'ggmbh', 'ag', 'kgaa', 'se', 'eg', 'ev', 'stiftung', 'foreign'
  ));

alter table public.business_settings drop constraint if exists business_settings_legal_form_check;
alter table public.business_settings add constraint business_settings_legal_form_check
  check (legal_form is null or legal_form in (
    'none', 'sole', 'freelance', 'ek', 'gbr', 'egbr', 'ohg', 'kg', 'gmbh_co_kg', 'ug_co_kg',
    'partg', 'partg_mbb', 'ug', 'gmbh', 'ggmbh', 'ag', 'kgaa', 'se', 'eg', 'ev', 'stiftung', 'foreign'
  ));

-- AG/eG/GmbH & Co. KG: Vorstand + Aufsichtsratsvorsitz bzw. Komplementärin passen in 200 Zeichen oft nicht
alter table public.business_settings drop constraint if exists business_settings_managing_director_check;
alter table public.business_settings add constraint business_settings_managing_director_check
  check (char_length(managing_director) <= 300);

-- ---------------------------------------------------------------------------
-- 2. Wachstums-Fahrplan (einer pro Nutzer, wie roadmap_progress)
-- ---------------------------------------------------------------------------
create table if not exists public.growth_plans (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- Analyse, Stärken, Hebel und Phasen mit Schritten (normalizeGrowthPlan)
  plan jsonb not null check (jsonb_typeof(plan) = 'object' and pg_column_size(plan) <= 60000),
  -- erledigte Schritte (Schlüssel p1s1, p2s3 …)
  done text[] not null default '{}' check (cardinality(done) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.growth_plans is 'Zweiter Fahrplan, den Luna nach dem Gründer-Fahrplan auf die Firma zugeschnitten erstellt';

alter table public.growth_plans enable row level security;

drop policy if exists "growth_select_own" on public.growth_plans;
create policy "growth_select_own" on public.growth_plans
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "growth_insert_own" on public.growth_plans;
create policy "growth_insert_own" on public.growth_plans
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "growth_update_own" on public.growth_plans;
create policy "growth_update_own" on public.growth_plans
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "growth_delete_own" on public.growth_plans;
create policy "growth_delete_own" on public.growth_plans
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.growth_plans to authenticated;
