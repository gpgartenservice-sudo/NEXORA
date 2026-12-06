-- Tester-Chat: ein gemeinsamer Gruppen-Chat für alle Tester und das LUNAXORA-Team
-- Voraussetzung: 20261219090000_push_mitteilungen.sql (Push-Warteschlange), 20261213090000_vorab_zugang.sql
-- (app_launch, launch_early_access), 20261215090000_tester_code.sql (tester_redemptions),
-- 20261216090000_tester_anfragen.sql (tester_requests). Danach Admins eintragen (siehe ganz unten oder
-- supabase/website/tester-chat-admins.sql) – Anleitung: supabase/README.md, Abschnitt 32.
-- Darf mehrfach laufen. Läuft als eine Transaktion: Klappt etwas nicht, bleibt alles wie vorher.
--
-- Wer ist drin (automatisch, ohne Einladung):
--   - Tester: Tester-Code eingelöst (tester_redemptions) ODER von Hand vorab freigeschaltet
--     (launch_early_access) ODER angenommene Tester-Anfrage mit derselben, bestätigten E-Mail.
--   - Admins (Tom, Pascal): Tabelle tester_chat_admins. Admins sind immer drin und können nicht
--     stummgeschaltet oder entfernt werden.
--   - Nie: das Demo-Konto für die Apple-Prüfung (kontakt@lunaxora.de) – auch wenn es vorab freigeschaltet ist.
-- Was geht:
--   - Alle schreiben und antworten (Zitat). Keine Direktnachrichten zwischen Testern.
--   - Eigene Nachrichten löschen. Admins löschen jede Nachricht, schalten Tester stumm (1 Minute bis
--     30 Tage) oder entfernen sie aus dem Chat (banned – dann sehen sie ihn nicht mehr).
--   - Höchstens 8 Nachrichten je Minute und Person (sonst Fehler too_fast). Gezählt wird beim Senden
--     (tester_chat_state.send_window_at/send_count) – Löschen eigener Nachrichten setzt das nicht zurück.
-- Wann:
--   - Bis zum Start (app_launch.launch_at, 1.2.2027 0 Uhr) schreiben, danach nur noch lesen.
--   - 30 Tage nach dem Start ist der Chat weg: niemand sieht ihn mehr, und der Job „lunaxora-tester-chat“
--     (täglich 3:30 Uhr UTC per pg_cron) löscht alle Nachrichten und Stände.
-- Datenschutz:
--   - Andere sehen nur Vorname + ersten Buchstaben des Nachnamens („Jonas M.“) aus profiles.display_name –
--     nie E-Mail, Firmen- oder Geschäftsname. Wörter mit „@“ fallen weg; ohne Namen steht „Tester“ da.
--   - Namen nur von Leuten, die geschrieben haben, oder von Admins (tester_chat_people) – keine Suche
--     nach beliebigen Konten. Die Liste aller Mitglieder kommt nie in die App.
--   - Konto gelöscht → eigene Nachrichten und Stand sofort weg (on delete cascade); Antworten darauf
--     bleiben, nur ohne Zitat.
--   - Luna liest und schreibt hier nicht.
-- Push: neue Nachricht → alle Mitglieder außer dem Absender (Schalter „Tester-Chat“ am Gerät),
-- Titel „Tester-Chat“, Text „Jonas M.: …“ (bzw. neutral, wenn „Nachrichtentext zeigen“ aus ist).
-- Nachricht gelöscht → ihre Mitteilungen aus der Warteschlange; Absender entfernt (ban) → seine noch nicht
-- verschickten Mitteilungen auch.
--
-- pg_cron:            Steht beim Ausführen die Meldung „pg_cron fehlt …“: im Dashboard Database → Extensions →
--                     pg_cron einschalten, dann dieses Skript nochmal ausführen.
--                     Prüfen: select jobname, schedule, command, active from cron.job;
-- Zeitfenster:        select * from public.nexora_tester_chat_window();
-- Wie viele drin:     select count(*) from public.nexora_tester_chat_members();
-- Letzte Nachrichten: select m.created_at, public.nexora_tester_chat_name(m.sender_id) as name, m.body
--                       from public.tester_messages m order by m.created_at desc limit 50;
-- Stummgeschaltet / entfernt:
--                     select u.email, s.muted_until, s.banned from public.tester_chat_state s
--                       join auth.users u on u.id = s.user_id where s.banned or s.muted_until > now();
-- Von Hand aufräumen: select public.nexora_tester_chat_cleanup();   -- löscht erst nach dem Ende des Fensters

begin;

-- Ohne Push-Warteschlange und Tester-Tabellen geht es nicht
do $check$
begin
  if to_regprocedure('public.nexora_push_enqueue(uuid[], text, text, text, text, text, jsonb, text, uuid, uuid)') is null
     or to_regprocedure('public.nexora_push_forget_source()') is null then
    raise exception 'Bitte zuerst 20261219090000_push_mitteilungen.sql (neueste Fassung) ausführen (nexora_push_enqueue fehlt).';
  end if;
  if to_regclass('public.app_launch') is null or to_regclass('public.launch_early_access') is null then
    raise exception 'Bitte zuerst 20261213090000_vorab_zugang.sql ausführen (app_launch fehlt).';
  end if;
  if to_regclass('public.tester_redemptions') is null then
    raise exception 'Bitte zuerst 20261215090000_tester_code.sql ausführen (tester_redemptions fehlt).';
  end if;
  if to_regclass('public.tester_requests') is null then
    raise exception 'Bitte zuerst 20261216090000_tester_anfragen.sql ausführen (tester_requests fehlt).';
  end if;
end
$check$;

-- ---------------------------------------------------------------------------
-- 1. Tabellen
-- ---------------------------------------------------------------------------
-- Admins (LUNAXORA-Team). Nur von Hand im SQL Editor – nie das Apple-Demo-Konto kontakt@lunaxora.de.
create table if not exists public.tester_chat_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.tester_chat_admins enable row level security;
revoke all on public.tester_chat_admins from public, anon, authenticated;

create table if not exists public.tester_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  reply_to uuid references public.tester_messages (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists tester_messages_created_idx on public.tester_messages (created_at desc);
create index if not exists tester_messages_sender_idx on public.tester_messages (sender_id, created_at desc);
create index if not exists tester_messages_reply_idx on public.tester_messages (reply_to) where reply_to is not null;
alter table public.tester_messages enable row level security;
revoke all on public.tester_messages from public, anon, authenticated;
grant select, insert on public.tester_messages to authenticated;

-- Je Person: bis wann gelesen, stummgeschaltet bis, entfernt, Tempo (nur über die Funktionen unten)
create table if not exists public.tester_chat_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  read_at timestamptz,
  muted_until timestamptz,
  banned boolean not null default false,
  -- Tempo: Beginn der laufenden Minute und Nachrichten darin (zählt beim Senden, Löschen ändert nichts)
  send_window_at timestamptz,
  send_count integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.tester_chat_state add column if not exists send_window_at timestamptz;
alter table public.tester_chat_state add column if not exists send_count integer not null default 0;
alter table public.tester_chat_state enable row level security;
revoke all on public.tester_chat_state from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Wer ist drin, wann ist offen
-- ---------------------------------------------------------------------------
-- Tester: Code eingelöst, vorab freigeschaltet oder angenommene Anfrage (bestätigte E-Mail).
-- Nie das Demo-Konto kontakt@lunaxora.de: Es ist für die Apple-Prüfung vorab freigeschaltet
-- (launch_early_access) – die Prüfer sollen weder Namen und Nachrichten echter Tester sehen noch allen
-- Testern eine Mitteilung schicken können. Gilt genauso für Admins und die Liste für Push (unten).
create or replace function public.nexora_is_tester(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null
     and not exists (select 1 from auth.users d where d.id = p_user and lower(d.email) = 'kontakt@lunaxora.de')
     and (
    exists (select 1 from public.tester_redemptions r where r.user_id = p_user)
    or exists (select 1 from public.launch_early_access e where e.user_id = p_user)
    or exists (select 1 from auth.users u join public.tester_requests t on lower(t.email) = lower(u.email)
                where u.id = p_user and u.email_confirmed_at is not null and t.status = 'approved'));
$$;

create or replace function public.nexora_tester_chat_admin(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null and exists (select 1 from public.tester_chat_admins a where a.user_id = p_user)
     -- Demo-Konto für die Apple-Prüfung nie (siehe nexora_is_tester), selbst wenn es versehentlich eingetragen ist
     and not exists (select 1 from auth.users d where d.id = p_user and lower(d.email) = 'kontakt@lunaxora.de');
$$;

-- Schreiben bis zum Start, lesen bis 30 Tage danach
create or replace function public.nexora_tester_chat_window()
returns table (write_until timestamptz, read_until timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select w.t, w.t + interval '30 days'
    from (select coalesce((select l.launch_at from public.app_launch l limit 1),
                          '2027-02-01 00:00:00+01'::timestamptz) as t) w;
$$;

-- Ist diese Person im Chat? Aus der App (Regeln unten) nur für sich selbst: fragt ein angemeldetes Konto
-- nach jemand anderem, heißt die Antwort immer false (so lässt sich nicht herausfinden, wer Tester ist).
create or replace function public.nexora_tester_chat_member(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null
     and (auth.uid() is null or auth.uid() = p_user)
     and now() < (select w.read_until from public.nexora_tester_chat_window() w)
     and (public.nexora_tester_chat_admin(p_user)
          or (public.nexora_is_tester(p_user)
              and not exists (select 1 from public.tester_chat_state s where s.user_id = p_user and s.banned)));
$$;

-- Darf diese Person gerade schreiben? Drin, vor dem Start, nicht stummgeschaltet (Admins immer)
create or replace function public.nexora_tester_chat_can_write(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.nexora_tester_chat_member(p_user)
     and now() < (select w.write_until from public.nexora_tester_chat_window() w)
     and (public.nexora_tester_chat_admin(p_user)
          or not exists (select 1 from public.tester_chat_state s
                          where s.user_id = p_user and (s.banned or s.muted_until > now())));
$$;

-- Alle Mitglieder (Admins + Tester, die nicht entfernt sind) – nur für Push und den SQL Editor.
-- Ohne das Demo-Konto für die Apple-Prüfung (siehe nexora_is_tester).
create or replace function public.nexora_tester_chat_members()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select x.u
    from (select a.user_id as u from public.tester_chat_admins a
          union
          select t.u
            from (select r.user_id as u from public.tester_redemptions r
                  union
                  select e.user_id from public.launch_early_access e
                  union
                  select u.id from auth.users u join public.tester_requests q on lower(q.email) = lower(u.email)
                   where u.email_confirmed_at is not null and q.status = 'approved') t
           where not exists (select 1 from public.tester_chat_state s where s.user_id = t.u and s.banned)) x
   where not exists (select 1 from auth.users d where d.id = x.u and lower(d.email) = 'kontakt@lunaxora.de');
$$;

-- Name im Chat: „Jonas M.“ (erstes Wort + erster Buchstabe des letzten Worts), ein Wort: nur das,
-- nichts (oder nur E-Mail): „Tester“. Höchstens 30 Zeichen.
create or replace function public.nexora_tester_chat_name(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_words text[];
  v_initial text;
  n integer;
begin
  select array(select w from unnest(regexp_split_to_array(coalesce(p.display_name, ''), '\s+')) w
                where w <> '' and strpos(w, '@') = 0)
    into v_words
    from (select (select x.display_name from public.profiles x where x.id = p_user) as display_name) p;
  n := coalesce(cardinality(v_words), 0);
  if n = 0 then return 'Tester'; end if;
  -- Satzzeichen vorne weg: „(Gartenbau)“ → „G.“
  v_initial := upper(left(regexp_replace(v_words[n], '^[[:punct:]]+', ''), 1));
  if n = 1 or v_initial = '' then return left(v_words[1], 30); end if;
  return left(v_words[1], 26) || ' ' || v_initial || '.';
end;
$$;

revoke all on function public.nexora_is_tester(uuid) from public, anon, authenticated;
revoke all on function public.nexora_tester_chat_admin(uuid) from public, anon, authenticated;
revoke all on function public.nexora_tester_chat_members() from public, anon, authenticated;
revoke all on function public.nexora_tester_chat_name(uuid) from public, anon, authenticated;
revoke all on function public.nexora_tester_chat_window() from public, anon;
revoke all on function public.nexora_tester_chat_member(uuid) from public, anon;
revoke all on function public.nexora_tester_chat_can_write(uuid) from public, anon;
-- für die Regeln (RLS) unten nötig
grant execute on function public.nexora_tester_chat_window() to authenticated;
grant execute on function public.nexora_tester_chat_member(uuid) to authenticated;
grant execute on function public.nexora_tester_chat_can_write(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Regeln: lesen nur Mitglieder, schreiben nur wer darf; ändern/löschen nur über Funktionen
-- ---------------------------------------------------------------------------
drop policy if exists "tester_messages_select" on public.tester_messages;
create policy "tester_messages_select" on public.tester_messages
  for select to authenticated
  using ((select public.nexora_tester_chat_member((select auth.uid()))));
drop policy if exists "tester_messages_insert" on public.tester_messages;
create policy "tester_messages_insert" on public.tester_messages
  for insert to authenticated
  with check (sender_id = (select auth.uid()) and (select public.nexora_tester_chat_can_write((select auth.uid()))));

-- Vor dem Speichern: Absender = angemeldetes Konto, Zeit = jetzt, Text ohne Leerraum am Rand,
-- Zitat nur auf eine vorhandene Nachricht (sonst ohne Zitat), höchstens 8 Nachrichten je Minute.
-- Tempo: feste Minute ab der ersten Nachricht, gezählt in tester_chat_state – nicht an den gespeicherten
-- Nachrichten (sonst ließe sich die Grenze durch Löschen eigener Nachrichten umgehen). Die Zeile des
-- Absenders wird dabei gesperrt, gleichzeitiges Senden derselben Person zählt also nacheinander.
-- Bei too_fast wird auch das Hochzählen zurückgerollt: gesperrt bleibt man bis zum Ende der Minute.
create or replace function public.nexora_tester_message_before()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  n integer;
begin
  if uid is not null then new.sender_id := uid; end if;
  new.created_at := now();
  new.body := regexp_replace(coalesce(new.body, ''), '^\s+|\s+$', '', 'g');
  if new.reply_to is not null and not exists (select 1 from public.tester_messages t where t.id = new.reply_to) then
    new.reply_to := null;
  end if;
  if new.sender_id is not null then
    insert into public.tester_chat_state as s (user_id, send_window_at, send_count)
    values (new.sender_id, now(), 1)
    on conflict (user_id) do update
       set send_count = case when s.send_window_at > now() - interval '60 seconds' then s.send_count + 1 else 1 end,
           send_window_at = case when s.send_window_at > now() - interval '60 seconds' then s.send_window_at else now() end
    returning s.send_count into n;
    if n > 8 then
      raise exception 'too_fast' using errcode = 'PT429';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.nexora_tester_message_before() from public, anon, authenticated;

drop trigger if exists tester_messages_before on public.tester_messages;
create trigger tester_messages_before
  before insert on public.tester_messages
  for each row execute function public.nexora_tester_message_before();

-- Nach dem Speichern: Push an alle Mitglieder außer dem Absender (höchstens 2000, Admins zuerst)
create or replace function public.nexora_tester_message_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_users uuid[];
begin
  -- Fehler beim Einreihen dürfen die Nachricht nie aufhalten
  begin
    select array_agg(m.u) into v_users
      from (select x.u
              from public.nexora_tester_chat_members() x (u)
             where x.u <> new.sender_id
               and exists (select 1 from public.push_tokens t
                            where t.user_id = x.u and t.provider in ('apns', 'fcm') and t.notify_tester)
             order by exists (select 1 from public.tester_chat_admins a where a.user_id = x.u) desc, x.u
             limit 2000) m;
    perform public.nexora_push_enqueue(
      v_users, 'tester', 'Tester-Chat',
      public.nexora_tester_chat_name(new.sender_id) || ': ' || new.body,
      'LUNAXORA', 'Neue Nachricht im Tester-Chat',
      jsonb_build_object('kind', 'tester', 'chat', 'tester'),
      'tester',
      new.id, new.sender_id);
  exception when others then
    raise warning 'tester chat push failed: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.nexora_tester_message_push() from public, anon, authenticated;

drop trigger if exists tester_messages_push on public.tester_messages;
create trigger tester_messages_push
  after insert on public.tester_messages
  for each row execute function public.nexora_tester_message_push();

-- Nachricht gelöscht (selbst, von einem Admin oder mit dem Konto) → ihre Mitteilungen aus der Warteschlange
-- (nexora_push_forget_source aus 20261219090000_push_mitteilungen.sql)
drop trigger if exists tester_messages_push_forget on public.tester_messages;
create trigger tester_messages_push_forget
  after delete on public.tester_messages
  referencing old table as gone
  for each statement execute function public.nexora_push_forget_source();

-- ---------------------------------------------------------------------------
-- 4. Funktionen für die App
-- ---------------------------------------------------------------------------
-- Stand für die App. Antwort: { member, admin, can_write, muted_until, banned, unread (höchstens 99),
-- last_at, write_until, read_until }. Wer nicht drin ist, bekommt member: false (kein Fehler);
-- banned: true nur, wenn die Person selbst entfernt wurde.
create or replace function public.tester_chat_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  w record;
  s public.tester_chat_state;
  v_member boolean;
  v_admin boolean;
begin
  select * into w from public.nexora_tester_chat_window();
  v_member := public.nexora_tester_chat_member(uid);
  if uid is not null then select * into s from public.tester_chat_state x where x.user_id = uid; end if;
  if not v_member then
    return jsonb_build_object('member', false, 'admin', false, 'can_write', false, 'muted_until', null,
      'banned', coalesce(s.banned, false) and public.nexora_is_tester(uid) and not public.nexora_tester_chat_admin(uid),
      'unread', 0, 'last_at', null, 'write_until', w.write_until, 'read_until', w.read_until);
  end if;
  v_admin := public.nexora_tester_chat_admin(uid);
  return jsonb_build_object(
    'member', true,
    'admin', v_admin,
    'can_write', public.nexora_tester_chat_can_write(uid),
    'muted_until', case when not v_admin and s.muted_until > now() then s.muted_until end,
    'banned', false,
    'unread', (select count(*) from (select 1 from public.tester_messages m
                                      where m.sender_id <> uid and m.created_at > coalesce(s.read_at, '-infinity'::timestamptz)
                                      limit 99) x),
    'last_at', (select max(m.created_at) from public.tester_messages m),
    'write_until', w.write_until,
    'read_until', w.read_until);
end;
$$;

-- Namen und Admin-Abzeichen zu Absender-IDs (nur für Mitglieder; nur Absender und Admins, höchstens 300)
create or replace function public.tester_chat_people(p_ids uuid[])
returns table (id uuid, name text, admin boolean)
language sql
stable
security definer
set search_path = public
as $$
  select i.id, public.nexora_tester_chat_name(i.id), public.nexora_tester_chat_admin(i.id)
    from (select distinct x.id from unnest(coalesce(p_ids, '{}'::uuid[])) x (id) where x.id is not null limit 300) i
   where public.nexora_tester_chat_member(auth.uid())
     and (exists (select 1 from public.tester_messages m where m.sender_id = i.id)
          -- Admins über die Funktion (nie das Demo-Konto für die Apple-Prüfung, auch wenn es eingetragen ist)
          or public.nexora_tester_chat_admin(i.id));
$$;

-- Chat gelesen (bis jetzt)
create or replace function public.tester_chat_read()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.nexora_tester_chat_member(uid) then return; end if;
  insert into public.tester_chat_state as s (user_id, read_at, updated_at) values (uid, now(), now())
  on conflict (user_id) do update set read_at = now(), updated_at = now();
end;
$$;

-- Nachricht löschen: eigene immer, Admins jede. Antwort: true = gelöscht
create or replace function public.tester_chat_delete(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  if public.nexora_tester_chat_admin(uid) then
    delete from public.tester_messages m where m.id = p_id;
  else
    delete from public.tester_messages m where m.id = p_id and m.sender_id = uid;
  end if;
  return found;
end;
$$;

-- Nur Admins: 'mute' (p_minutes 1 bis 43200 = 30 Tage, Standard 24 h), 'unmute', 'ban' (aus dem Chat
-- entfernen), 'unban'. Admins lassen sich nicht stummschalten oder entfernen.
-- Antwort: { ok, user_id, muted_until, banned }
create or replace function public.tester_chat_moderate(p_user uuid, p_action text, p_minutes integer default 1440)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  s public.tester_chat_state;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  if not public.nexora_tester_chat_admin(uid) then raise exception 'not_chat_admin' using errcode = 'PT403'; end if;
  if p_action is null or p_action not in ('mute', 'unmute', 'ban', 'unban') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'user_not_found' using errcode = 'PT404';
  end if;
  if p_action in ('mute', 'ban') and public.nexora_tester_chat_admin(p_user) then
    raise exception 'admin_protected' using errcode = 'PT409';
  end if;
  if p_action = 'mute' and (p_minutes is null or p_minutes not between 1 and 43200) then
    raise exception 'invalid_minutes' using errcode = '22023';
  end if;

  insert into public.tester_chat_state as t (user_id, muted_until, banned, updated_at)
  values (p_user,
          case when p_action = 'mute' then now() + make_interval(mins => p_minutes) end,
          p_action = 'ban',
          now())
  on conflict (user_id) do update
     set muted_until = case p_action when 'mute' then excluded.muted_until
                                     when 'unmute' then null
                                     else t.muted_until end,
         banned = case p_action when 'ban' then true when 'unban' then false else t.banned end,
         updated_at = now()
  returning * into s;
  -- Entfernt: noch nicht verschickte Mitteilungen zu seinen Nachrichten gehen nicht mehr raus
  if p_action = 'ban' then
    delete from public.push_outbox o where o.kind = 'tester' and o.sender_id = p_user and o.sent_at is null;
  end if;
  return jsonb_build_object('ok', true, 'user_id', p_user,
    'muted_until', case when s.muted_until > now() then s.muted_until end, 'banned', s.banned);
end;
$$;

revoke all on function public.tester_chat_state() from public, anon;
revoke all on function public.tester_chat_people(uuid[]) from public, anon;
revoke all on function public.tester_chat_read() from public, anon;
revoke all on function public.tester_chat_delete(uuid) from public, anon;
revoke all on function public.tester_chat_moderate(uuid, text, integer) from public, anon;
grant execute on function public.tester_chat_state() to authenticated;
grant execute on function public.tester_chat_people(uuid[]) to authenticated;
grant execute on function public.tester_chat_read() to authenticated;
grant execute on function public.tester_chat_delete(uuid) to authenticated;
grant execute on function public.tester_chat_moderate(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Live-Chat (Supabase Realtime), sofern vorhanden – nur Nachrichten, kein „schreibt gerade“
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tester_messages') then
    alter publication supabase_realtime add table public.tester_messages;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. 30 Tage nach dem Start: alles löschen (täglich 3:30 Uhr UTC per pg_cron)
-- ---------------------------------------------------------------------------
-- Antwort: Anzahl gelöschter Nachrichten (vor dem Ende des Fensters: 0, nichts passiert)
create or replace function public.nexora_tester_chat_cleanup()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
begin
  if now() < (select w.read_until from public.nexora_tester_chat_window() w) then return 0; end if;
  delete from public.tester_messages where true;
  get diagnostics v_deleted = row_count;
  delete from public.tester_chat_state where true;
  delete from public.push_outbox where kind = 'tester';
  return v_deleted;
end;
$$;
revoke all on function public.nexora_tester_chat_cleanup() from public, anon, authenticated;
grant execute on function public.nexora_tester_chat_cleanup() to service_role;

-- Fehlt pg_cron (oder klappt es sonst nicht), läuft das Skript trotzdem durch – dann sieht 30 Tage nach
-- dem Start trotzdem niemand mehr etwas, gelöscht wird aber erst mit nexora_tester_chat_cleanup() von Hand.
do $cron$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('lunaxora-tester-chat', '30 3 * * *', 'select public.nexora_tester_chat_cleanup()');
exception when others then
  raise notice 'pg_cron fehlt (%) – das Löschen des Tester-Chats 30 Tage nach dem Start ist NICHT eingerichtet. '
               'Bitte im Supabase-Dashboard Database → Extensions → pg_cron einschalten und dieses Skript nochmal ausführen.',
               sqlerrm;
end
$cron$;

commit;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- Admins eintragen (danach von Hand im SQL Editor; dieselben Zeilen stehen in
-- supabase/website/tester-chat-admins.sql). Die E-Mails eurer eigenen App-Konten einsetzen –
-- NICHT kontakt@lunaxora.de (Demo-Konto für die Apple-Prüfung):
--
-- insert into public.tester_chat_admins (user_id)
-- select id from auth.users
--  where lower(email) in (lower('HIER-TOMS-EMAIL'), lower('HIER-PASCALS-EMAIL'))
--    and lower(email) <> 'kontakt@lunaxora.de'
-- on conflict do nothing;
--
-- Wer ist Admin:
-- select u.email, a.added_at from public.tester_chat_admins a join auth.users u on u.id = a.user_id order by a.added_at;
--
-- Admin entfernen:
-- delete from public.tester_chat_admins where user_id = (select id from auth.users where lower(email) = lower('name@beispiel.de'));
-- ---------------------------------------------------------------------------
