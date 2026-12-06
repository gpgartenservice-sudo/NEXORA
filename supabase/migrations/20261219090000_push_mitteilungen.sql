-- Echte Push-Mitteilungen aufs iPhone und Android – auch wenn Lunaxora zu ist
-- Voraussetzung: alle bisherigen Skripte (mindestens 20261125090000_push_angebote.sql, 20261128090000_teams.sql,
-- 20261203090000_widerruf_online.sql). Danach die Edge Function „push“ deployen (Verify JWT AUS) und die
-- Schlüssel für Apple (APNS_*) und Google (FCM_SERVICE_ACCOUNT) eintragen (supabase/README.md, Abschnitt 31).
-- Darf mehrfach laufen. Läuft als eine Transaktion: Klappt etwas nicht, bleibt alles wie vorher.
--
-- Warum: Bisher kamen Mitteilungen zum Team-Chat nur, solange die App lief, und der Push für Angebote ging
-- über den Expo-Push-Dienst (dafür hätte es ein Expo-Konto gebraucht – es kam nie eine Mitteilung an).
-- Jetzt geht alles direkt an Apple (APNs) und Google (FCM), ohne Expo:
--   1. Die App meldet das Geräte-Kennzeichen (push_register_device): iPhone = 'apns', Android = 'fcm',
--      dazu die Schalter aus den Einstellungen (Team-Chat, Tester-Chat, Angebote, Nachrichtentext zeigen).
--   2. Neue Chat-Nachricht oder Antwort auf ein Angebot → Trigger legt je Empfänger eine Zeile in
--      push_outbox an (nexora_push_enqueue) und weckt die Funktion „push“ über pg_net (nexora_push_kick).
--   3. Die Funktion „push“ holt die Zeilen (push_claim), schickt sie an Apple/Google und hakt sie ab
--      (push_done). Zusätzlich weckt pg_cron sie jede Minute, falls noch etwas wartet (Job „lunaxora-push“),
--      und räumt alte Zeilen weg (verschickt: nach 1 Tag, sonst nach 2 Tagen).
--   4. Kam eine Mitteilung an, merkt die Funktion das am Gerät (push_tokens.last_ok_at). Erst dann meldet
--      push_register_device der App { verified: true } – vorher zeigt die App weiter eigene (lokale)
--      Mitteilungen, damit nichts verloren geht, solange Apple/Google noch nicht eingerichtet sind.
--   5. Das Apple-Anmeldetoken teilen sich alle Instanzen der Funktion (push_provider_cache): Apple erlaubt
--      ein neues höchstens alle 20 Minuten.
--
-- Geräte abmelden: Jedes Gerät meldet seine Kennung (p_device = deviceId() der App). Wird sein Platz frei
-- (device_release, „anderes Gerät abmelden“ device_sign_out_other), verschwindet auch sein Push-Kennzeichen –
-- auch wenn das Gerät gerade aus ist.
-- Gelöschte Chat-Nachricht → ihre Mitteilungen verschwinden aus der Warteschlange; aus dem Tester-Chat
-- entfernt → noch nicht verschickte Mitteilungen zu seinen Nachrichten auch. Schreibt jemand mehr als 20
-- Team-Nachrichten in einer Minute, gehen für weitere keine Mitteilungen raus (die Nachrichten schon).
--
-- Datenschutz:
--   - Nie an den Absender selbst. Team: nur wer den Chat sehen darf (Alle im Team: Inhaber + Team,
--     Leitung: Inhaber + Mitgründer, direkt: nur die andere Person).
--   - Jede Zeile hat zwei Fassungen: mit Text (Name + Nachricht) und neutral („LUNAXORA“ / „Neue Nachricht
--     im Team-Chat“). Ist am Gerät „Nachrichtentext in Mitteilungen zeigen“ aus, geht nur die neutrale raus.
--   - Angebote wie bisher ohne Namen und Beträge (nur die Angebotsnummer).
--   - Text höchstens 200 Zeichen, Titel höchstens 120. Die Warteschlange ist für die App unsichtbar
--     (keine Rechte für anon/authenticated) und leert sich nach spätestens 2 Tagen.
--   - Konto gelöscht → Geräte und Warteschlange gehen mit (on delete cascade).
--
-- pg_cron:            Steht beim Ausführen die Meldung „pg_cron fehlt …“: im Dashboard Database → Extensions →
--                     pg_cron einschalten, dann dieses Skript nochmal ausführen. Ohne pg_cron klappt Push
--                     trotzdem (der Trigger weckt die Funktion sofort) – nur ohne zweiten Versuch.
--                     Prüfen: select jobname, schedule, command, active from cron.job;
-- Geräte ansehen:     select u.email, t.provider, t.platform, t.apns_env, t.notify_team, t.notify_tester,
--                            t.notify_offers, t.preview, t.last_ok_at, t.updated_at, left(t.token, 8) as token
--                       from public.push_tokens t join auth.users u on u.id = t.user_id order by t.updated_at desc;
-- Warteschlange:      select kind, count(*) filter (where sent_at is null) as offen,
--                            count(*) filter (where sent_at is not null) as verschickt,
--                            count(*) filter (where sent_at is null and attempts >= 5) as aufgegeben
--                       from public.push_outbox group by kind;
-- Von Hand anstoßen:  select public.nexora_push_kick();

begin;

-- Ohne Push-Geräte und Team-Chats geht es nicht
do $check$
begin
  if to_regclass('public.push_tokens') is null then
    raise exception 'Bitte zuerst 20261125090000_push_angebote.sql ausführen (Tabelle push_tokens fehlt).';
  end if;
  if to_regclass('public.team_messages') is null then
    raise exception 'Bitte zuerst 20261128090000_teams.sql ausführen (Tabelle team_messages fehlt).';
  end if;
  if to_regclass('public.account_devices') is null then
    raise exception 'Bitte zuerst 20261120090000_feinschliff.sql ausführen (Tabelle account_devices fehlt).';
  end if;
end
$check$;

create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Geräte: Anbieter (apns/fcm), Apple-Umgebung, Schalter je Gerät
-- ---------------------------------------------------------------------------
-- alte Zeilen (Expo-Kennzeichen) bleiben 'expo' und werden nicht mehr benutzt
alter table public.push_tokens add column if not exists provider text not null default 'expo';
-- 'production' (TestFlight/App Store) oder 'sandbox' (Entwickler-Build) – lernt die Funktion „push“ selbst
alter table public.push_tokens add column if not exists apns_env text;
alter table public.push_tokens add column if not exists notify_team boolean not null default true;
alter table public.push_tokens add column if not exists notify_tester boolean not null default true;
alter table public.push_tokens add column if not exists notify_offers boolean not null default true;
-- Nachrichtentext in der Mitteilung zeigen (aus: nur „Neue Nachricht im …“)
alter table public.push_tokens add column if not exists preview boolean not null default true;

alter table public.push_tokens drop constraint if exists push_tokens_provider_check;
alter table public.push_tokens add constraint push_tokens_provider_check check (provider in ('expo', 'apns', 'fcm'));
alter table public.push_tokens drop constraint if exists push_tokens_apns_env_check;
alter table public.push_tokens add constraint push_tokens_apns_env_check check (apns_env in ('production', 'sandbox'));

-- Geräte-Kennung der App (deviceId() in src/lib/device.ts, dieselbe wie in account_devices) – damit
-- „Gerät abmelden“ auch das Push-Kennzeichen dieses Geräts entfernt (Abschnitt 7)
alter table public.push_tokens add column if not exists device_id text;
-- zuletzt erfolgreich zugestellt (setzt die Funktion „push“); leer = noch nie / anderes Konto
alter table public.push_tokens add column if not exists last_ok_at timestamptz;
alter table public.push_tokens drop constraint if exists push_tokens_device_id_check;
alter table public.push_tokens add constraint push_tokens_device_id_check
  check (device_id is null or char_length(device_id) between 8 and 80);
create index if not exists push_tokens_device_idx on public.push_tokens (user_id, device_id) where device_id is not null;

-- Die Funktion „push“ (service_role) liest Geräte, merkt Umgebung und Zustellung und löscht ungültige
-- Kennzeichen – ausdrücklich erlaubt statt nur über Supabase-Standardrechte. Die App kommt nicht heran.
revoke all on public.push_tokens from public, anon, authenticated;
grant select, update, delete on public.push_tokens to service_role;

-- Gerät eintragen (gehört immer dem gerade angemeldeten Konto; ein Gerät kann das Konto wechseln).
-- Schalter leer (null) = an. p_device = Geräte-Kennung der App (leer bei älteren App-Versionen).
-- Höchstens 10 Geräte je Konto – das älteste fliegt raus.
-- Antwort: { verified } – true, wenn an genau dieses Kennzeichen (für dieses Konto) in den letzten 30 Tagen
-- schon eine Mitteilung zugestellt wurde. Nur dann verlässt sich die App auf Push und lässt ihre eigenen
-- (lokalen) Mitteilungen weg.
-- Alte Fassung (ohne p_device, ohne Antwort) zuerst weg – sonst gäbe es zwei Fassungen nebeneinander
drop function if exists public.push_register_device(text, text, text, boolean, boolean, boolean, boolean);
create or replace function public.push_register_device(
  p_token text,
  p_provider text,
  p_platform text,
  p_team boolean default true,
  p_tester boolean default true,
  p_offers boolean default true,
  p_preview boolean default true,
  p_device text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_device text := nullif(btrim(coalesce(p_device, '')), '');
  v_ok timestamptz;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  if p_token is null or char_length(p_token) not between 10 and 300 then
    raise exception 'bad_token' using errcode = '22023';
  end if;
  if p_provider is null or p_platform is null
     or not ((p_provider = 'apns' and p_platform = 'ios') or (p_provider = 'fcm' and p_platform = 'android')) then
    raise exception 'bad_device' using errcode = '22023';
  end if;
  -- gleiche Grenzen wie account_devices.device_id
  if v_device is not null and char_length(v_device) not between 8 and 80 then
    raise exception 'bad_device' using errcode = '22023';
  end if;

  insert into public.push_tokens as t (token, user_id, platform, provider, device_id, notify_team, notify_tester,
                                       notify_offers, preview, updated_at)
  values (p_token, uid, p_platform, p_provider, v_device, coalesce(p_team, true), coalesce(p_tester, true),
          coalesce(p_offers, true), coalesce(p_preview, true), now())
  on conflict (token) do update
     set user_id = excluded.user_id,
         platform = excluded.platform,
         provider = excluded.provider,
         -- gleiches Kennzeichen = gleiche Apple-Umgebung; nur bei anderem Anbieter neu lernen
         apns_env = case when t.provider = excluded.provider then t.apns_env end,
         -- ohne Kennung (ältere App) die bisherige behalten – aber nie über einen Kontowechsel hinweg
         device_id = coalesce(excluded.device_id, case when t.user_id = excluded.user_id then t.device_id end),
         -- „zugestellt“ gilt nur fürs selbe Konto: Kontowechsel → wieder unbestätigt
         last_ok_at = case when t.user_id = excluded.user_id and t.provider = excluded.provider then t.last_ok_at end,
         notify_team = excluded.notify_team,
         notify_tester = excluded.notify_tester,
         notify_offers = excluded.notify_offers,
         preview = excluded.preview,
         updated_at = now()
  returning t.last_ok_at into v_ok;

  -- Alte Kennzeichen desselben Geräts werden hier bewusst NICHT gelöscht: Die Geräte-Kennung kann
  -- per Backup auf ein zweites Handy wandern, dann würden sich beide gegenseitig abmelden. Tote
  -- Kennzeichen räumt die Funktion „push“ ab (Apple 410/BadDeviceToken, Google UNREGISTERED),
  -- dazu die Grenze von 10 Geräten je Konto unten.

  delete from public.push_tokens d
   where d.user_id = uid
     and d.token not in (select k.token from public.push_tokens k where k.user_id = uid
                          order by k.updated_at desc, k.token limit 10);

  return jsonb_build_object('verified', coalesce(v_ok > now() - interval '30 days', false));
end;
$$;
revoke all on function public.push_register_device(text, text, text, boolean, boolean, boolean, boolean, text) from public, anon;
grant execute on function public.push_register_device(text, text, text, boolean, boolean, boolean, boolean, text) to authenticated;
-- push_register / push_unregister (20261125090000_push_angebote.sql) bleiben unverändert

-- ---------------------------------------------------------------------------
-- 2. Warteschlange (nur Datenbank und Funktion „push“ – die App kommt nicht heran)
-- ---------------------------------------------------------------------------
create table if not exists public.push_outbox (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('team', 'tester', 'offer')),
  title text not null check (char_length(title) <= 120),
  body text not null check (char_length(body) <= 240),
  title_private text not null check (char_length(title_private) <= 120),
  body_private text not null check (char_length(body_private) <= 240),
  -- nur Text-Werte (Google verlangt Strings): kind, chat, company, order_id …
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  -- Gruppierung: APNs thread-id (Android: tag nur bei Angeboten), z. B. 'team:<Firma>:alle' oder 'tester'
  thread text check (char_length(thread) <= 200),
  -- Chat-Nachricht, zu der die Mitteilung gehört (team_messages.id / tester_messages.id), und ihr Absender:
  -- Nachricht gelöscht oder Absender aus dem Tester-Chat entfernt → Mitteilung weg
  source_id uuid,
  sender_id uuid,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts integer not null default 0,
  sent_at timestamptz
);
alter table public.push_outbox add column if not exists source_id uuid;
alter table public.push_outbox add column if not exists sender_id uuid;
create index if not exists push_outbox_pending_idx on public.push_outbox (created_at, id) where sent_at is null;
create index if not exists push_outbox_user_idx on public.push_outbox (user_id);
create index if not exists push_outbox_source_idx on public.push_outbox (source_id) where source_id is not null;
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from public, anon, authenticated;
revoke all on sequence public.push_outbox_id_seq from public, anon, authenticated;
grant select, insert, update, delete on public.push_outbox to service_role;

-- Text kürzen: länger als p_max Zeichen → die ersten p_max Zeichen + „…“
-- (Nachricht: 200 → höchstens 201 Zeichen, Titel: 119 → höchstens 120)
create or replace function public.nexora_push_cut(p_text text, p_max integer)
returns text
language sql
immutable
set search_path = public
as $$
  select case when char_length(t) <= p_max then t else left(t, p_max) || '…' end
    from (select btrim(coalesce(p_text, ''), E' \t\r\n') as t) x;
$$;
revoke all on function public.nexora_push_cut(text, integer) from public, anon, authenticated;

-- Funktion „push“ wecken. Fehler (z. B. pg_net aus) dürfen nie eine Nachricht aufhalten –
-- dann holt der Job „lunaxora-push“ das nach.
create or replace function public.nexora_push_kick()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform net.http_post(
    url := 'https://txifgiuxecaphmaucmdf.supabase.co/functions/v1/push',
    body := '{}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb
  );
exception when others then
  raise warning 'push kick failed: %', sqlerrm;
end;
$$;
revoke all on function public.nexora_push_kick() from public, anon, authenticated;
grant execute on function public.nexora_push_kick() to service_role;

-- Mitteilung einreihen: eine Zeile je Person (doppelte und leere ignoriert), aber nur, wenn sie mindestens
-- ein iPhone/Android-Gerät mit passendem Schalter hat. p_source/p_sender = Chat-Nachricht und Absender
-- (leer bei Angeboten). Antwort: Anzahl der Zeilen.
-- Nur für Trigger und die Funktion „push“ (service_role) – nie für die App.
-- Alte Fassung (ohne p_source/p_sender) zuerst weg – sonst wären Aufrufe mit 8 Werten mehrdeutig
drop function if exists public.nexora_push_enqueue(uuid[], text, text, text, text, text, jsonb, text);
create or replace function public.nexora_push_enqueue(
  p_users uuid[],
  p_kind text,
  p_title text,
  p_body text,
  p_title_private text,
  p_body_private text,
  p_data jsonb default '{}'::jsonb,
  p_thread text default null,
  p_source uuid default null,
  p_sender uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_data jsonb;
  v_count integer;
begin
  if p_kind is null or p_kind not in ('team', 'tester', 'offer') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_users is null or cardinality(p_users) = 0 then return 0; end if;

  -- alle Werte als Text, leere (null) weg
  select coalesce(jsonb_object_agg(e.key, e.value #>> '{}'), '{}'::jsonb) into v_data
    from jsonb_each(case when jsonb_typeof(p_data) = 'object' then p_data else '{}'::jsonb end) e
   where jsonb_typeof(e.value) <> 'null';

  insert into public.push_outbox (user_id, kind, title, body, title_private, body_private, data, thread, source_id, sender_id)
  select r.user_id, p_kind,
         coalesce(nullif(public.nexora_push_cut(p_title, 119), ''), 'LUNAXORA'),
         public.nexora_push_cut(p_body, 200),
         coalesce(nullif(public.nexora_push_cut(p_title_private, 119), ''), 'LUNAXORA'),
         public.nexora_push_cut(p_body_private, 200),
         v_data,
         nullif(left(btrim(coalesce(p_thread, '')), 200), ''),
         p_source,
         p_sender
    from (select distinct t.user_id
            from public.push_tokens t
           where t.user_id = any (p_users)
             and t.provider in ('apns', 'fcm')
             and case p_kind when 'team' then t.notify_team
                             when 'tester' then t.notify_tester
                             else t.notify_offers end) r;
  get diagnostics v_count = row_count;

  if v_count > 0 then perform public.nexora_push_kick(); end if;
  return v_count;
end;
$$;
revoke all on function public.nexora_push_enqueue(uuid[], text, text, text, text, text, jsonb, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.nexora_push_enqueue(uuid[], text, text, text, text, text, jsonb, text, uuid, uuid) to service_role;

-- Chat-Nachricht gelöscht (auch über das Löschen des Kontos): ihre Mitteilungen aus der Warteschlange
-- nehmen – noch nicht verschickte gehen nicht mehr raus, und der Text liegt nirgends mehr.
-- Für team_messages (Abschnitt 4) und tester_messages (20261220090000_tester_chat.sql), je Befehl einmal.
create or replace function public.nexora_push_forget_source()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.push_outbox o using gone g where o.source_id = g.id;
  return null;
end;
$$;
revoke all on function public.nexora_push_forget_source() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Für die Funktion „push“: Zeilen holen und abhaken (nur service_role)
-- ---------------------------------------------------------------------------
-- Holt offene Zeilen (älteste zuerst) und merkt sie als „in Arbeit“. Bleibt eine Zeile hängen (Funktion
-- abgestürzt), ist sie nach 2 Minuten wieder dran; nach 5 Versuchen gibt die Datenbank auf.
-- Zwei Funktionen gleichzeitig bekommen nie dieselbe Zeile (for update skip locked).
create or replace function public.push_claim(p_limit integer default 200)
returns setof public.push_outbox
language sql
volatile
security definer
set search_path = public
as $$
  with c as (
    select o.id
      from public.push_outbox o
     where o.sent_at is null
       and o.attempts < 5
       and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes')
     order by o.created_at, o.id
     limit greatest(1, least(coalesce(p_limit, 200), 500))
     for update skip locked
  ), u as (
    update public.push_outbox o
       set claimed_at = now(), attempts = o.attempts + 1
      from c
     where o.id = c.id
    returning o.*
  )
  select * from u order by created_at, id;
$$;

-- Erledigt (verschickt oder bewusst übersprungen). Antwort: Anzahl der abgehakten Zeilen.
create or replace function public.push_done(p_ids bigint[])
returns integer
language sql
volatile
security definer
set search_path = public
as $$
  with d as (
    update public.push_outbox set sent_at = now()
     where id = any (coalesce(p_ids, '{}'::bigint[])) and sent_at is null
    returning 1
  )
  select count(*)::integer from d;
$$;
revoke all on function public.push_claim(integer) from public, anon, authenticated;
revoke all on function public.push_done(bigint[]) from public, anon, authenticated;
grant execute on function public.push_claim(integer) to service_role;
grant execute on function public.push_done(bigint[]) to service_role;

-- Anmeldung bei Apple (Provider-Token, JWT) für alle Instanzen der Funktion „push“ gemeinsam.
-- Apple nimmt ein neues Token höchstens alle 20 Minuten an (sonst 429 TooManyProviderTokenUpdates) –
-- jede frisch gestartete Instanz würde aber ein eigenes signieren. Darum liegt es hier und gilt 50 Minuten.
-- provider = 'apns:<Team-ID>:<Key-ID>'. Nur für die Funktion „push“ (service_role).
create table if not exists public.push_provider_cache (
  provider text primary key check (char_length(provider) between 1 and 120),
  token text not null check (char_length(token) between 1 and 4000),
  issued_at timestamptz not null
);
alter table public.push_provider_cache enable row level security;
revoke all on public.push_provider_cache from public, anon, authenticated;
grant select, insert, update, delete on public.push_provider_cache to service_role;

-- Neues Token ablegen – aber nur, wenn das gespeicherte älter als 50 Minuten ist (oder fehlt). Antwort: das
-- Token, das jetzt gilt. Haben zwei Instanzen gleichzeitig eins signiert, nehmen so beide dasselbe.
create or replace function public.push_provider_token_put(p_provider text, p_token text, p_issued_at timestamptz default null)
returns table (token text, issued_at timestamptz)
language plpgsql
volatile
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if p_provider is null or p_token is null then raise exception 'invalid_token' using errcode = '22023'; end if;
  insert into public.push_provider_cache (provider, token, issued_at)
  values (p_provider, p_token, least(coalesce(p_issued_at, now()), now()))
  on conflict (provider) do update
     set token = excluded.token, issued_at = excluded.issued_at
   where push_provider_cache.issued_at < now() - interval '50 minutes';
  return query select c.token, c.issued_at from public.push_provider_cache c where c.provider = p_provider;
end;
$$;
revoke all on function public.push_provider_token_put(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.push_provider_token_put(text, text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Team-Chat: neue Nachricht → alle, die den Chat sehen dürfen (außer dem Absender)
--    Texte wie die Mitteilungen in der App (src/features/team/team-hub-provider.tsx):
--    Gruppe: oben „Alle im Team“ / „Leitung“, darunter „Anna Berg: …“ – direkt: oben die Person.
--    Schreibt Luna für jemanden, zählt die Nachricht als seine (sender_id).
--    Bremse: Mehr als 20 Nachrichten derselben Person in 60 Sekunden → für weitere keine Mitteilungen
--    (gespeichert werden sie trotzdem).
-- ---------------------------------------------------------------------------
-- für die Bremse (Nachrichten je Absender in der letzten Minute)
create index if not exists team_messages_sender_idx on public.team_messages (sender_id, created_at desc);

-- Zeit einer Nachricht aus der App = jetzt (sonst ließe sich die Bremse mit einer alten Zeit umgehen;
-- die App setzt created_at nie selbst). Server-Importe ohne Anmeldung behalten ihre Zeit.
create or replace function public.nexora_team_message_time()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is not null then new.created_at := now(); end if;
  return new;
end;
$$;
revoke all on function public.nexora_team_message_time() from public, anon, authenticated;

drop trigger if exists team_messages_time on public.team_messages;
create trigger team_messages_time
  before insert on public.team_messages
  for each row execute function public.nexora_team_message_time();

create or replace function public.nexora_team_message_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender text;
  v_users uuid[];
  v_text text := btrim(new.body, E' \t\r\n');
begin
  -- Fehler beim Einreihen dürfen die Nachricht nie aufhalten
  begin
    -- Bremse (diese Nachricht zählt mit; höchstens 21 Zeilen lesen)
    if (select count(*) from (select 1 from public.team_messages m
                               where m.sender_id = new.sender_id and m.created_at > now() - interval '60 seconds'
                               limit 21) x) > 20 then
      return null;
    end if;

    v_sender := coalesce(nullif(btrim((select p.display_name from public.profiles p where p.id = new.sender_id)), ''), 'Jemand');

    if new.channel = 'direkt' then
      if new.recipient_id is not null and new.recipient_id <> new.sender_id then
        -- Chat-Schlüssel aus Sicht des Empfängers: direkt:<Absender>
        perform public.nexora_push_enqueue(
          array[new.recipient_id], 'team', v_sender, v_text,
          'LUNAXORA', 'Neue Nachricht im Team-Chat',
          jsonb_build_object('kind', 'team', 'chat', 'direkt:' || new.sender_id::text, 'company', new.company_id::text),
          'team:' || new.company_id::text || ':direkt:' || new.sender_id::text,
          new.id, new.sender_id);
      end if;
    elsif new.channel in ('alle', 'leitung') then
      select array_agg(distinct x.u) into v_users
        from (select c.owner_id as u from public.companies c where c.id = new.company_id
              union all
              select m.member_id from public.team_members m
               where m.company_id = new.company_id
                 and (new.channel = 'alle' or m.role = 'mitgruender')) x
       where x.u is not null and x.u <> new.sender_id;
      perform public.nexora_push_enqueue(
        v_users, 'team',
        case new.channel when 'alle' then 'Alle im Team' else 'Leitung' end,
        v_sender || ': ' || v_text,
        'LUNAXORA', 'Neue Nachricht im Team-Chat',
        jsonb_build_object('kind', 'team', 'chat', new.channel, 'company', new.company_id::text),
        'team:' || new.company_id::text || ':' || new.channel,
        new.id, new.sender_id);
    end if;
  exception when others then
    raise warning 'team push failed: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.nexora_team_message_push() from public, anon, authenticated;

drop trigger if exists team_messages_push on public.team_messages;
create trigger team_messages_push
  after insert on public.team_messages
  for each row execute function public.nexora_team_message_push();

-- Nachricht gelöscht → ihre Mitteilungen aus der Warteschlange (nexora_push_forget_source, Abschnitt 2)
drop trigger if exists team_messages_push_forget on public.team_messages;
create trigger team_messages_push_forget
  after delete on public.team_messages
  referencing old table as gone
  for each statement execute function public.nexora_push_forget_source();

-- ---------------------------------------------------------------------------
-- 5. Antwort auf ein Angebot (wie 20261203090000_widerruf_online.sql, nur ohne Expo):
--    Mitteilung an Inhaber und Team – über die Warteschlange statt exp.host
-- ---------------------------------------------------------------------------
create or replace function public.nexora_offer_reply_push()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_accepted boolean := new.accepted_at is not null and old.accepted_at is null;
  v_declined boolean := new.declined_at is not null and old.declined_at is null;
  v_withdrawn boolean := new.withdrawn_at is not null and old.withdrawn_at is null;
  v_users uuid[];
begin
  if new.kind <> 'offer' or not (v_accepted or v_declined or v_withdrawn) then return new; end if;

  select array_agg(distinct x.u) into v_users
    from (select c.owner_id as u from public.companies c where c.id = new.user_id
          union all
          select m.member_id from public.team_members m where m.company_id = new.user_id) x
   where x.u is not null;
  if v_users is null then return new; end if;

  -- Fehler beim Verschicken dürfen die Antwort des Kunden nie aufhalten
  begin
    perform public.nexora_push_enqueue(
      v_users, 'offer',
      'Angebot ' || new.number || case when v_withdrawn then ' widerrufen'
                                       when v_accepted then ' angenommen'
                                       else ' abgelehnt' end,
      case when v_withdrawn
           then 'Dein Kunde hat den Vertrag online widerrufen. Der Auftrag ist storniert.'
           when v_accepted
           then 'Dein Kunde hat das Angebot online angenommen. Tippe, um es anzusehen.'
           else 'Dein Kunde hat das Angebot abgelehnt. Mehr dazu in Lunaxora.' end,
      -- „Nachrichtentext zeigen“ aus: auch keine Angebotsnummer auf dem Sperrbildschirm
      'LUNAXORA', 'Neue Antwort auf ein Angebot',
      -- company = Firma des Angebots (documents.user_id): ein Tipp wechselt dorthin, wie bei Team-Mitteilungen
      jsonb_build_object('kind', 'offer', 'document_id', new.id::text, 'order_id', new.order_id::text,
                         'company', new.user_id::text),
      'offer:' || new.id::text);
  exception when others then
    raise warning 'push failed: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.nexora_offer_reply_push() from public, anon, authenticated;

drop trigger if exists offer_reply_push on public.documents;
create trigger offer_reply_push
  after update of accepted_at, declined_at, withdrawn_at on public.documents
  for each row execute function public.nexora_offer_reply_push();

-- ---------------------------------------------------------------------------
-- 6. Jede Minute (pg_cron): Funktion „push“ wecken, falls etwas wartet; alte Zeilen löschen
-- ---------------------------------------------------------------------------
create or replace function public.nexora_push_cron()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.push_outbox
   where sent_at < now() - interval '1 day'
      or created_at < now() - interval '2 days';
  get diagnostics v_deleted = row_count;
  if exists (select 1 from public.push_outbox o
              where o.sent_at is null and o.attempts < 5
                and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes')) then
    perform public.nexora_push_kick();
  end if;
  return v_deleted;
end;
$$;
revoke all on function public.nexora_push_cron() from public, anon, authenticated;
grant execute on function public.nexora_push_cron() to service_role;

-- Fehlt pg_cron (oder klappt es sonst nicht), läuft das Skript trotzdem durch
do $cron$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('lunaxora-push', '* * * * *', 'select public.nexora_push_cron()');
exception when others then
  raise notice 'pg_cron fehlt (%) – der zweite Versuch und das Aufräumen der Push-Warteschlange sind NICHT eingerichtet. '
               'Bitte im Supabase-Dashboard Database → Extensions → pg_cron einschalten und dieses Skript nochmal ausführen.',
               sqlerrm;
end
$cron$;

-- ---------------------------------------------------------------------------
-- 7. Gerät abgemeldet → sein Push-Kennzeichen weg
--    Platz in account_devices frei (device_release = hier abmelden, device_sign_out_other = vom anderen
--    Gerät aus abmelden, z. B. das iPhone vom Mac aus): Das abgemeldete Gerät bekommt sofort keine
--    Mitteilungen mehr für dieses Konto – auch wenn es aus ist und sich selbst nicht mehr abmelden kann.
--    Geprüft erst am Ende der Transaktion: device_claim löscht und schreibt dasselbe Gerät neu, wenn es nur
--    die Art wechselt (Handy/Computer) – dann bleibt das Kennzeichen.
-- ---------------------------------------------------------------------------
create or replace function public.nexora_push_device_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.account_devices d where d.user_id = old.user_id and d.device_id = old.device_id) then
    return null;
  end if;
  delete from public.push_tokens t where t.user_id = old.user_id and t.device_id = old.device_id;
  return null;
end;
$$;
revoke all on function public.nexora_push_device_gone() from public, anon, authenticated;

drop trigger if exists account_devices_push_gone on public.account_devices;
create constraint trigger account_devices_push_gone
  after delete on public.account_devices
  deferrable initially deferred
  for each row execute function public.nexora_push_device_gone();

commit;

notify pgrst, 'reload schema';
