-- Konto auf der Website (lunaxora.de): Sprache, Adventskalender, Stand der Tester-Anfrage
-- Voraussetzung: 20261216090000_tester_anfragen.sql (tester_requests).
-- Danach: Warteliste-SQL + Funktion im Wartelisten-Projekt, „mail“ und „account“ neu deployen,
-- Website hochladen (supabase/README.md, Abschnitt 28). Darf mehrfach laufen.
--
-- Auf lunaxora.de braucht man für jede Aktion (Warteliste, Tester-Anfrage, Türchen rubbeln) ein Konto –
-- dasselbe wie in der App. Der Stand hängt am Konto, nicht am Gerät:
--   - website_profile: Sprache der Website (de/en), eine Zeile je Konto.
--   - website_advent:  freigerubbelte Türchen (1–24) je Jahr. Nur im Dezember 2026 (deutsche Zeit) und
--                      nur bis zum heutigen Tag (am 5.12. also höchstens Türchen 1–5). Ungültige Türchen
--                      werden still ignoriert. Ab dem 1. Februar des Folgejahres (0 Uhr deutscher Zeit)
--                      löschen wir sie automatisch: 2026er Türchen ab 1.2.2027 – täglich um 3:27 Uhr (UTC)
--                      per pg_cron.
--   - Stand der Tester-Anfrage: steht in tester_requests (über die E-Mail). Die Website sieht nur Status und
--     Datum, und nur, wenn die E-Mail des Kontos bestätigt ist – nie Name, Tätigkeit, Code oder IP-Hash.
-- Die Website liest und schreibt nur über die Funktionen website_state, website_set_lang und
-- website_advent_add (nur angemeldet); an die Tabellen selbst kommt sie nicht.
-- Konto gelöscht: Sprache und Türchen gehen mit (on delete cascade), die Tester-Anfrage mit derselben
-- (bestätigten) E-Mail löscht der Trigger unten. Den Wartelisten-Platz trägt die Funktion „account“ aus.
--
-- pg_cron:            Steht beim Ausführen die Meldung „pg_cron fehlt …“: im Dashboard Database → Extensions →
--                     pg_cron einschalten, dann dieses Skript nochmal ausführen.
--                     Prüfen: select jobname, schedule, command, active from cron.job;
-- Von Hand aufräumen: select public.website_cleanup();   -- Antwort: Anzahl gelöschter Türchen
--
-- Wie viele rubbeln:  select count(distinct user_id) as konten, count(*) as tuerchen
--                       from public.website_advent where year = 2026;
-- Türchen je Tag:     select door, count(*) from public.website_advent where year = 2026 group by door order by door;
-- Sprachen:           select coalesce(lang, 'nicht gewählt') as sprache, count(*) from public.website_profile group by 1;
-- Ein Konto ansehen:  select u.email, p.lang,
--                            (select array_agg(a.door order by a.door) from public.website_advent a
--                              where a.user_id = u.id and a.year = 2026) as tuerchen
--                       from auth.users u left join public.website_profile p on p.user_id = u.id
--                      where lower(u.email) = lower('name@beispiel.de');
-- So sieht es die Website (im SQL Editor, beides zusammen ausführen):
--                     select set_config('request.jwt.claims', '{"sub":"<Konto-ID>"}', true);
--                     select public.website_state();
-- Türchen zurücksetzen (z. B. Test-Konto):
--                     delete from public.website_advent
--                      where user_id = (select id from auth.users where lower(email) = lower('name@beispiel.de'));
-- Türchen nachtragen (nur im Dezember; Regeln wie auf der Website):
--                     select public.website_advent_add_at('<Konto-ID>', array[1, 2, 3], now());

-- Ohne Tester-Anfragen geht es nicht (website_state liest den Stand dort)
do $check$
begin
  if to_regclass('public.tester_requests') is null then
    raise exception 'Bitte zuerst 20261216090000_tester_anfragen.sql ausführen (Tabelle tester_requests fehlt).';
  end if;
end
$check$;

-- ---------------------------------------------------------------------------------------------
-- Tabellen (Zugriff nur über die Funktionen unten)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.website_profile (
  user_id uuid primary key references auth.users (id) on delete cascade,
  lang text check (lang in ('de', 'en')),
  updated_at timestamptz not null default now()
);
alter table public.website_profile enable row level security;
revoke all on public.website_profile from public, anon, authenticated;

create table if not exists public.website_advent (
  user_id uuid not null references auth.users (id) on delete cascade,
  year integer not null check (year between 2026 and 2100),
  door integer not null check (door between 1 and 24),
  scratched_at timestamptz not null default now(),
  primary key (user_id, year, door)
);
alter table public.website_advent enable row level security;
revoke all on public.website_advent from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Stand für die Website (nach der Anmeldung und bei jeder Änderung).
-- Antwort: { lang: 'de'|'en'|null, advent: [Türchen 2026, sortiert],
--            tester: { status: 'none'|'pending'|'approved'|'rejected', created_at, decided_at } }
-- (created_at/decided_at fehlen, wenn es sie nicht gibt; ohne Anfrage nur { status: 'none' })
-- ---------------------------------------------------------------------------------------------
create or replace function public.website_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_year constant integer := 2026;   -- Jahr des Adventskalenders (auch in website_advent_add_at)
  uid uuid := auth.uid();
  v_lang text;
  v_advent jsonb;
  v_tester jsonb;
begin
  if uid is null or not exists (select 1 from auth.users u where u.id = uid) then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;

  select p.lang into v_lang from public.website_profile p where p.user_id = uid;

  select coalesce(jsonb_agg(a.door order by a.door), '[]'::jsonb) into v_advent
    from public.website_advent a
   where a.user_id = uid and a.year = v_year;

  -- Tester-Anfrage nur über die BESTÄTIGTE E-Mail des Kontos (sonst könnte jemand mit einer fremden,
  -- unbestätigten Adresse den Stand eines anderen sehen) und nur Status + Datum
  select jsonb_strip_nulls(jsonb_build_object('status', t.status, 'created_at', t.created_at, 'decided_at', t.decided_at))
    into v_tester
    from auth.users u
    join public.tester_requests t on lower(t.email) = lower(u.email)
   where u.id = uid and u.email_confirmed_at is not null and coalesce(u.email, '') <> ''
   limit 1;

  return jsonb_build_object('lang', v_lang, 'advent', v_advent,
                            'tester', coalesce(v_tester, jsonb_build_object('status', 'none')));
end;
$$;
revoke all on function public.website_state() from public, anon;
grant execute on function public.website_state() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Sprache der Website am Konto speichern. Antwort: { ok, lang } | { error: 'invalid' }
-- ---------------------------------------------------------------------------------------------
create or replace function public.website_set_lang(p_lang text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from auth.users u where u.id = uid) then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  if p_lang is null or p_lang not in ('de', 'en') then
    return jsonb_build_object('error', 'invalid');
  end if;
  insert into public.website_profile (user_id, lang, updated_at)
  values (uid, p_lang, now())
  on conflict (user_id) do update set lang = excluded.lang, updated_at = excluded.updated_at;
  return jsonb_build_object('ok', true, 'lang', p_lang);
end;
$$;
revoke all on function public.website_set_lang(text) from public, anon;
grant execute on function public.website_set_lang(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Türchen speichern zum Zeitpunkt p_now (intern; p_now nur zum Testen anders als now()).
-- Regeln (deutsche Zeit): nur vom 1.12.2026 0:00 bis 31.12.2026 23:59:59, je Türchen 1–24 und höchstens
-- der heutige Tag im Dezember (ab dem 24. alle). Ungültige Türchen werden still ignoriert, höchstens die
-- ersten 24 Werte zählen. Schon gespeicherte bleiben, wie sie sind (Vereinigung über alle Geräte).
-- Antwort: { ok: true, advent: [alle Türchen des Kontos 2026, sortiert] }
-- ---------------------------------------------------------------------------------------------
create or replace function public.website_advent_add_at(p_user uuid, p_doors integer[], p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year constant integer := 2026;   -- Jahr des Adventskalenders (auch in website_state)
  v_local timestamp := p_now at time zone 'Europe/Berlin';
  v_max integer;
  v_advent jsonb;
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;

  if p_now is not null
     and v_local >= make_timestamp(v_year, 12, 1, 0, 0, 0)
     and v_local < make_timestamp(v_year + 1, 1, 1, 0, 0, 0) then
    v_max := least(24, extract(day from v_local)::integer);
    insert into public.website_advent (user_id, year, door, scratched_at)
    select distinct p_user, v_year, d.door, p_now
      from unnest(p_doors) with ordinality as d(door, n)
     where d.n <= 24 and d.door between 1 and v_max
    on conflict do nothing;
  end if;

  select coalesce(jsonb_agg(a.door order by a.door), '[]'::jsonb) into v_advent
    from public.website_advent a
   where a.user_id = p_user and a.year = v_year;
  return jsonb_build_object('ok', true, 'advent', v_advent);
end;
$$;
revoke all on function public.website_advent_add_at(uuid, integer[], timestamptz) from public, anon, authenticated;

-- Türchen speichern (Website, nur angemeldet)
create or replace function public.website_advent_add(p_doors integer[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  return public.website_advent_add_at(uid, p_doors, now());
end;
$$;
revoke all on function public.website_advent_add(integer[]) from public, anon;
grant execute on function public.website_advent_add(integer[]) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Aufräumen zum Zeitpunkt p_now (intern; p_now nur zum Testen anders als now()):
-- Türchen eines Jahres ab dem 1. Februar des Folgejahres (0 Uhr deutscher Zeit) löschen.
-- Antwort: Anzahl gelöschter Türchen.
-- ---------------------------------------------------------------------------------------------
create or replace function public.website_cleanup_at(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.website_advent a
   where (p_now at time zone 'Europe/Berlin') >= make_timestamp(a.year + 1, 2, 1, 0, 0, 0);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.website_cleanup_at(timestamptz) from public, anon, authenticated;
grant execute on function public.website_cleanup_at(timestamptz) to service_role;

-- Aufräumen jetzt (täglicher pg_cron-Job, von Hand)
create or replace function public.website_cleanup()
returns integer
language sql
volatile
security definer
set search_path = public
as $$
  select public.website_cleanup_at(now());
$$;
revoke all on function public.website_cleanup() from public, anon, authenticated;
grant execute on function public.website_cleanup() to service_role;

-- ---------------------------------------------------------------------------------------------
-- Konto gelöscht → Tester-Anfrage mit derselben E-Mail löschen (website_* gehen per cascade mit).
-- Nur bei bestätigter E-Mail: ein unbestätigtes Konto gehört vielleicht gar nicht der Person, die die
-- Anfrage gestellt hat. Darf das Löschen eines Kontos nie scheitern lassen.
-- ---------------------------------------------------------------------------------------------
create or replace function public.website_on_auth_user_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    if old.email_confirmed_at is not null and coalesce(old.email, '') <> '' then
      delete from public.tester_requests t where lower(t.email) = lower(old.email);
    end if;
  exception when others then
    raise warning 'website_on_auth_user_deleted %: %', old.id, sqlerrm;
  end;
  return old;
end;
$$;
revoke all on function public.website_on_auth_user_deleted() from public, anon, authenticated;

drop trigger if exists on_auth_user_deleted_website on auth.users;
create trigger on_auth_user_deleted_website
  after delete on auth.users
  for each row
  execute function public.website_on_auth_user_deleted();

-- Täglich aufräumen (pg_cron). Fehlt pg_cron (oder klappt es sonst nicht), läuft das Skript trotzdem durch –
-- dann bleiben die Türchen liegen, bis jemand website_cleanup() aufruft.
do $cron$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('lunaxora-website-aufraeumen', '27 3 * * *', 'select public.website_cleanup()');
exception when others then
  raise notice 'pg_cron fehlt (%) – das tägliche Aufräumen der Adventskalender-Türchen ist NICHT eingerichtet. '
               'Bitte im Supabase-Dashboard Database → Extensions → pg_cron einschalten und dieses Skript nochmal ausführen.',
               sqlerrm;
end
$cron$;

notify pgrst, 'reload schema';
