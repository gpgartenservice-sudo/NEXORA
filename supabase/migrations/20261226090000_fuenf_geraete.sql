-- Fünf Geräte je Konto: Handy, iPad, Android-Tablet, Mac und Windows-PC (Profil → Geräte)
-- Voraussetzung: 20261210090000_geraet_abmelden.sql (account_devices mit einem Platz je Art,
-- device_sign_out_other). Darf mehrfach laufen.
--
-- Enthält alles aus 20261225090000_windows_geraet.sql: Wer jenes Skript noch nicht ausgeführt hat,
-- braucht nur dieses hier. Nicht danach noch einmal das ältere ausführen (es kennt iPad und Tablet nicht).
--
-- Mit Abo (Pro, Business, Teams, Testphase) darf ein Konto gleichzeitig angemeldet sein auf je einem:
--   'phone'    – Handy (iPhone/Android),
--   'ipad'     – NEU: iPad,
--   'tablet'   – NEU: Android-Tablet,
--   'computer' – Mac (heißt aus Kompatibilität weiter so: so sind die Macs schon eingetragen),
--   'windows'  – Windows-PC.
-- Sonst bleibt alles gleich: ein Platz je Art, ein weiteres Gerät der gleichen Art zeigt „Melde dich
-- zuerst auf dem anderen Gerät ab“, jedes angemeldete Gerät kann die anderen abmelden. Gratis hat
-- weiter keine Grenze.
--
-- Reihenfolge egal: Ohne dieses Skript behandelt der Server iPad und Tablet wie bisher als Handy. Ältere
-- App-Versionen auf dem iPad schicken weiter 'phone' und belegen den Handy-Platz. Sobald Skript und neue
-- App da sind, zieht das Gerät bei der nächsten Prüfung von selbst auf seinen eigenen Platz um
-- (device_claim löscht den alten Platz desselben Geräts).
--
-- device_claim, device_status und device_release müssen nicht ersetzt werden: Sie fragen die Art über
-- nexora_device_kind ab und arbeiten sonst mit jeder Art gleich.

-- ---------------------------------------------------------------------------
-- 1. Neue Arten 'ipad' und 'tablet' zulassen
-- ---------------------------------------------------------------------------
alter table public.account_devices drop constraint if exists account_devices_kind_check;
alter table public.account_devices add constraint account_devices_kind_check
  check (kind in ('phone', 'ipad', 'tablet', 'computer', 'windows'));

-- Art des Geräts: was die App schickt; ältere App-Versionen schicken nichts – dann die Art,
-- unter der dieses Gerät schon eingetragen ist (sonst Handy)
create or replace function public.nexora_device_kind(p_user uuid, p_device text, p_kind text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_kind in ('phone', 'ipad', 'tablet', 'computer', 'windows') then p_kind
    else coalesce((select d.kind from public.account_devices d where d.user_id = p_user and d.device_id = p_device limit 1), 'phone')
  end;
$$;
revoke all on function public.nexora_device_kind(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Ein anderes Gerät abmelden – jetzt auch iPad und Tablet (sonst wie in 20261210090000_geraet_abmelden.sql)
--    Antwort: true = abgemeldet, false = dort war kein anderes Gerät angemeldet.
-- ---------------------------------------------------------------------------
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
  if p_kind is null or p_kind not in ('phone', 'ipad', 'tablet', 'computer', 'windows') then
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

revoke all on function public.device_sign_out_other(text, text) from public, anon;
grant execute on function public.device_sign_out_other(text, text) to authenticated;

notify pgrst, 'reload schema';

-- Prüfen nach dem Einrichten:
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'account_devices_kind_check';
--     -- … ARRAY['phone'::text, 'ipad'::text, 'tablet'::text, 'computer'::text, 'windows'::text] …
--   select kind, count(*) from public.account_devices group by kind;
