-- Anderes Gerät abmelden (Profil → Geräte)
-- Voraussetzung: 20261124090000_zwei_geraete.sql (account_devices mit einem Platz je Art).
--
-- Ein angemeldetes Gerät kann das andere Gerät des Kontos abmelden – z. B. vom Mac aus das iPhone.
-- Das abgemeldete Gerät erfährt es bei seiner nächsten Prüfung (device_status: beim Öffnen, zurück
-- in die App, jede Minute) und meldet sich dann selbst ab. Seine Sitzung beim Server wird zusätzlich
-- beendet (falls die Datenbank das erlaubt), damit auch ältere App-Versionen abgemeldet werden.
-- Ein gesperrtes drittes Gerät hat keinen Platz und kann deshalb niemanden abmelden.
--
-- Eine neue Anmeldung auf dem abgemeldeten Gerät ist eine neue Sitzung und klappt ganz normal.

-- Sitzung, mit der das Gerät zuletzt gesehen wurde (JWT-Feld session_id)
alter table public.account_devices add column if not exists session_id text;

-- Abgemeldete Geräte: gilt für die Sitzung, die beim Abmelden lief
create table if not exists public.account_device_signouts (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null check (char_length(device_id) between 8 and 80),
  session_id text,
  by_name text check (char_length(by_name) <= 80),
  created_at timestamptz not null default now(),
  primary key (user_id, device_id)
);
alter table public.account_device_signouts enable row level security;
revoke all on public.account_device_signouts from anon, authenticated;

-- Sitzung der laufenden Anfrage (leer, wenn das JWT keine hat)
create or replace function public.nexora_session_id()
returns text
language sql
stable
set search_path = public
as $$
  select nullif(coalesce(auth.jwt() ->> 'session_id', ''), '');
$$;
revoke all on function public.nexora_session_id() from public, anon, authenticated;

-- Wurde dieses Gerät (in dieser Sitzung) von einem anderen Gerät abgemeldet?
-- Hat sich das Gerät seitdem neu angemeldet (andere Sitzung), gilt der alte Eintrag nicht mehr.
create or replace function public.nexora_signed_out(p_user uuid, p_device text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.account_device_signouts;
  me text := public.nexora_session_id();
begin
  select * into s from public.account_device_signouts where user_id = p_user and device_id = p_device;
  if not found then return false; end if;
  if s.session_id is null or me is null or s.session_id = me then return true; end if;
  delete from public.account_device_signouts where user_id = p_user and device_id = p_device;
  return false;
end;
$$;
revoke all on function public.nexora_signed_out(uuid, text) from public, anon, authenticated;

-- Dieses Gerät eintragen – wie bisher, dazu: ein abgemeldetes Gerät bekommt keinen Platz mehr,
-- und die Sitzung wird mitgespeichert (damit das andere Gerät genau diese abmelden kann).
create or replace function public.device_claim(p_device text, p_name text, p_kind text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  k text := public.nexora_device_kind(auth.uid(), p_device, p_kind);
  sid text := public.nexora_session_id();
  d public.account_devices;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  if p_device is null or char_length(p_device) not between 8 and 80 then
    raise exception 'bad_device' using errcode = '22023';
  end if;
  if public.nexora_signed_out(uid, p_device) then return false; end if;
  select * into d from public.account_devices where user_id = uid and kind = k;
  if found and d.device_id <> p_device and public.nexora_plan(public.nexora_workspace()) <> 'free' then
    return false;
  end if;
  -- ein Gerät belegt immer nur einen Platz
  delete from public.account_devices where user_id = uid and device_id = p_device and kind <> k;
  insert into public.account_devices (user_id, kind, device_id, device_name, claimed_at, seen_at, session_id)
  values (uid, k, p_device, left(p_name, 80), now(), now(), sid)
  on conflict (user_id, kind) do update
    set device_name = case when account_devices.device_id = excluded.device_id
                           then coalesce(excluded.device_name, account_devices.device_name)
                           else excluded.device_name end,
        claimed_at = case when account_devices.device_id = excluded.device_id
                          then account_devices.claimed_at else now() end,
        device_id = excluded.device_id,
        seen_at = now(),
        session_id = coalesce(excluded.session_id, account_devices.session_id);
  return true;
end;
$$;

-- Darf dieses Gerät gerade? Neu: 'signed_out' = von einem anderen Gerät abgemeldet ('by' = dessen Name).
create or replace function public.device_status(p_device text, p_kind text default null, p_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  k text := public.nexora_device_kind(auth.uid(), p_device, p_kind);
  limited boolean;
  d public.account_devices;
  s public.account_device_signouts;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  if public.nexora_signed_out(uid, p_device) then
    select * into s from public.account_device_signouts where user_id = uid and device_id = p_device;
    return jsonb_build_object('active', false, 'limited', true, 'signed_out', true, 'by', s.by_name,
                              'devices', '[]'::jsonb);
  end if;
  limited := public.nexora_plan(public.nexora_workspace()) <> 'free';
  select * into d from public.account_devices where user_id = uid and kind = k;
  if found and d.device_id <> p_device then
    if limited then
      return jsonb_build_object('active', false, 'limited', true, 'other', d.device_name, 'other_kind', k,
                                'since', d.claimed_at, 'devices', public.nexora_devices(uid, p_device));
    end if;
    -- Gratis: beliebig viele Geräte, der Platz bleibt beim ersten
    return jsonb_build_object('active', true, 'limited', false, 'devices', public.nexora_devices(uid, p_device));
  end if;
  perform public.device_claim(p_device, p_name, k);
  return jsonb_build_object('active', true, 'limited', limited, 'devices', public.nexora_devices(uid, p_device));
end;
$$;

-- Abmelden auf diesem Gerät: Platz freigeben und einen Abmelde-Eintrag für dieses Gerät erledigen
create or replace function public.device_release(p_device text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then return; end if;
  delete from public.account_devices where user_id = uid and device_id = p_device;
  delete from public.account_device_signouts where user_id = uid and device_id = p_device;
end;
$$;

-- Das andere Gerät abmelden (p_kind = Art des anderen Geräts). Nur ein Gerät mit eigenem Platz darf das.
-- Antwort: true = abgemeldet, false = dort war kein anderes Gerät angemeldet.
create or replace function public.device_sign_out_other(p_device text, p_kind text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  sid text := public.nexora_session_id();
  me public.account_devices;
  d public.account_devices;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  if p_kind is null or p_kind not in ('phone', 'computer') then
    raise exception 'bad_kind' using errcode = '22023';
  end if;
  select * into me from public.account_devices where user_id = uid and device_id = p_device;
  if not found or public.nexora_signed_out(uid, p_device) then
    raise exception 'device_not_signed_in' using errcode = '42501';
  end if;
  select * into d from public.account_devices where user_id = uid and kind = p_kind and device_id <> p_device;
  if not found then return false; end if;

  insert into public.account_device_signouts (user_id, device_id, session_id, by_name, created_at)
  values (uid, d.device_id, d.session_id, me.device_name, now())
  on conflict (user_id, device_id) do update
    set session_id = excluded.session_id, by_name = excluded.by_name, created_at = now();
  delete from public.account_devices where user_id = uid and device_id = d.device_id;

  -- Sitzung des anderen Geräts beim Server beenden (nie die eigene). Klappt das nicht (fehlende
  -- Rechte auf auth.sessions), reicht die Prüfung in der App.
  if d.session_id is not null and d.session_id is distinct from sid then
    begin
      delete from auth.sessions where id = d.session_id::uuid and user_id = uid;
    exception when others then
      null;
    end;
  end if;
  return true;
end;
$$;

revoke all on function public.device_claim(text, text, text) from public, anon;
revoke all on function public.device_status(text, text, text) from public, anon;
revoke all on function public.device_release(text) from public, anon;
revoke all on function public.device_sign_out_other(text, text) from public, anon;
grant execute on function public.device_claim(text, text, text) to authenticated;
grant execute on function public.device_status(text, text, text) to authenticated;
grant execute on function public.device_release(text) to authenticated;
grant execute on function public.device_sign_out_other(text, text) to authenticated;

notify pgrst, 'reload schema';
