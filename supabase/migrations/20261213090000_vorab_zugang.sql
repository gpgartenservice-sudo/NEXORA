-- Vorab-Zugang bis zum Start (Warteliste → Konto schon anlegen)
-- Voraussetzung: 20261127090000_mehrere_firmen.sql (companies, team_members), 20261116090000_plans.sql.
--
-- Wer sich vor dem Start ein Konto anlegt, macht das Onboarding (Firma, Branche, Ziele) und sieht dann
-- eine Warte-Seite mit Countdown. Am Start (app_launch.launch_at) ist die App für alle offen.
-- Schon vorher offen bleiben:
--   - alle Konten, die es beim Ausführen dieses Skripts schon gibt (cutoff_at = jetzt),
--   - Admin-Abos (subscriptions.source = 'admin'),
--   - Konten in launch_early_access (Tester, z. B. TestFlight),
--   - Mitglieder eines Teams, dessen Inhaber offen ist.
-- Die Testphase (14 Tage) beginnt für neue Konten erst am Start, nicht schon in der Wartezeit.
--
-- Startzeit ändern:  update public.app_launch set launch_at = '2027-02-01 00:00:00+01';
-- Tester freischalten: insert into public.launch_early_access (user_id, note)
--                      select id, 'TestFlight' from auth.users where email = 'name@beispiel.de';

create table if not exists public.app_launch (
  id boolean primary key default true check (id),
  launch_at timestamptz not null,
  cutoff_at timestamptz not null default now()
);
alter table public.app_launch enable row level security;
revoke all on public.app_launch from anon, authenticated;
-- 1. Februar 2027, 0 Uhr deutscher Zeit; beim erneuten Ausführen bleiben Start und Stichtag, wie sie sind
insert into public.app_launch (id, launch_at, cutoff_at)
values (true, '2027-02-01 00:00:00+01', now())
on conflict (id) do nothing;

create table if not exists public.launch_early_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
alter table public.launch_early_access enable row level security;
revoke all on public.launch_early_access from anon, authenticated;

-- Darf dieses Konto schon vor dem Start in die App?
create or replace function public.nexora_launch_early(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null and (
    exists (select 1 from auth.users u join public.app_launch l on l.id
             where u.id = p_user and u.created_at < l.cutoff_at)
    or exists (select 1 from public.subscriptions s where s.user_id = p_user and s.source = 'admin')
    or exists (select 1 from public.launch_early_access e where e.user_id = p_user));
$$;
revoke all on function public.nexora_launch_early(uuid) from public, anon, authenticated;

-- Ist die App für dieses Konto offen? Antwort: { open, launch_at, now } – now = Serverzeit für den Countdown
create or replace function public.launch_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  l public.app_launch;
  is_open boolean;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  select * into l from public.app_launch where id;
  if not found then
    return jsonb_build_object('open', true, 'now', now());
  end if;
  is_open := now() >= l.launch_at
    or public.nexora_launch_early(uid)
    -- Mitglied im Team eines offenen Kontos (erste Firma: Firmen-ID = Konto des Inhabers)
    or exists (
      select 1 from public.team_members m
      left join public.companies c on c.id = m.company_id
      where m.member_id = uid and public.nexora_launch_early(coalesce(c.owner_id, m.company_id)));
  return jsonb_build_object('open', is_open, 'launch_at', l.launch_at, 'now', now());
end;
$$;
revoke all on function public.launch_status() from public, anon;
grant execute on function public.launch_status() to authenticated;

-- Testphase anlegen, falls es noch keinen Eintrag gibt – vor dem Start: 14 Tage ab dem Start
create or replace function public.nexora_ensure_subscription(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.subscriptions (user_id, status, trial_ends_at, source)
  values (p_user, 'trial',
          greatest(now(), coalesce((select l.launch_at from public.app_launch l where l.id), now())) + interval '14 days',
          'trial')
  on conflict (user_id) do nothing;
end;
$$;
revoke all on function public.nexora_ensure_subscription(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
