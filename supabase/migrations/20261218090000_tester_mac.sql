-- Tester-Anfragen: Mac statt Browser
-- Voraussetzung: 20261216090000_tester_anfragen.sql (tester_requests, tester_request_create,
-- nexora_tester_cleanup_at). Danach die Funktion „mail“ neu deployen (Mac-App in der Annahme-Mail,
-- Gerät „mac“ bei neuen Anfragen) und die neue Tester-Seite hochladen (supabase/README.md, Abschnitt 30).
-- Darf mehrfach laufen.
--
-- Seit dem 5. Dezember 2026 gibt es die Browser-Version unter lunaxora.de/Web/ nicht mehr. Wer auf
-- lunaxora.de/Tester/ anfragt, wählt jetzt iPhone, Android oder Mac (Mac-App als .dmg unter
-- lunaxora.de/Tester/lunaxora-mac.dmg, für Macs mit Apple-Chip).
--   - tester_requests.device: erlaubt jetzt 'iphone', 'android', 'browser', 'mac' –
--     'browser' nur noch, damit ältere Anfragen bleiben dürfen.
--   - tester_request_create: neue Anfragen nur noch mit 'iphone', 'android' oder 'mac'
--     ('browser' → { error: invalid }). Sonst genau wie in 20261216090000_tester_anfragen.sql.
-- Wird 20261216090000_tester_anfragen.sql später nochmal ausgeführt, nimmt tester_request_create wieder
-- 'browser' statt 'mac' an – dann dieses Skript danach auch nochmal ausführen.
--
-- Prüfen:             select pg_get_constraintdef(oid) from pg_constraint
--                      where conrelid = 'public.tester_requests'::regclass and conname = 'tester_requests_device_check';
--                     -- CHECK ((device = ANY (ARRAY['iphone'::text, 'android'::text, 'browser'::text, 'mac'::text])))
-- Geräte zählen:      select device, status, count(*) from public.tester_requests group by 1, 2 order by 1, 2;
-- Alte Browser-Anfragen (bekommen bei Annahme dieselbe Mail wie alle – mit iPhone, Android und Mac):
--                     select created_at, status, name, email from public.tester_requests
--                      where device = 'browser' order by created_at;

-- Ohne Tester-Anfragen geht es nicht
do $check$
begin
  if to_regclass('public.tester_requests') is null then
    raise exception 'Bitte zuerst 20261216090000_tester_anfragen.sql ausführen (Tabelle tester_requests fehlt).';
  end if;
end
$check$;

-- Gerät: jede bisherige Prüfung NUR der Spalte device weg (Name egal), dann die neue dazu.
-- In einem Schritt, damit es nie einen Moment ohne Prüfung gibt; alte Zeilen ('browser') bleiben gültig.
do $device$
declare
  v_att int2;
  v_con record;
begin
  select a.attnum into v_att from pg_attribute a
   where a.attrelid = 'public.tester_requests'::regclass and a.attname = 'device' and not a.attisdropped;
  for v_con in
    select c.conname from pg_constraint c
     where c.conrelid = 'public.tester_requests'::regclass and c.contype = 'c' and c.conkey = array[v_att]
  loop
    execute format('alter table public.tester_requests drop constraint %I', v_con.conname);
  end loop;
  alter table public.tester_requests add constraint tester_requests_device_check
    check (device in ('iphone', 'android', 'browser', 'mac'));
end
$device$;

-- Anfrage anlegen (nur Funktion „mail“, kind tester_request). Neu: Gerät 'mac' statt 'browser'.
-- Antwort: { ok, id, new } | { error: invalid | too_many }. Gibt es die E-Mail schon (egal welcher Status): new = false.
create or replace function public.tester_request_create(p_name text, p_email text, p_business text, p_device text, p_ip_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'), '[[:cntrl:]]', '', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_business text := btrim(regexp_replace(regexp_replace(coalesce(p_business, ''), '\r\n?', E'\n', 'g'),
                                          '[\x01-\x08\x0B-\x1F\x7F]', '', 'g'), E' \t\n');
  v_device text := lower(btrim(coalesce(p_device, '')));
  v_ip text := left(nullif(btrim(coalesce(p_ip_hash, '')), ''), 64);
  v_id uuid;
begin
  if char_length(v_name) not between 1 and 100
     or char_length(v_email) not between 3 and 254 or v_email !~ '^[^@\s]+@[^@\s]+$'
     or char_length(v_business) not between 3 and 500
     or v_device not in ('iphone', 'android', 'mac') then
    return jsonb_build_object('error', 'invalid');
  end if;

  -- eine Anfrage nach der anderen, damit Obergrenzen und doppelte E-Mails sicher gezählt werden
  perform pg_advisory_xact_lock(hashtext('tester_requests:create'));
  perform public.nexora_tester_cleanup_at(now());

  -- zuerst die Obergrenzen: so verrät die Antwort nicht, ob es eine E-Mail schon gibt
  if (v_ip is not null and (select count(*) from public.tester_requests t
                             where t.ip_hash = v_ip and t.created_at > now() - interval '24 hours') >= 3)
     or (select count(*) from public.tester_requests t where t.created_at > now() - interval '1 hour') >= 40 then
    return jsonb_build_object('error', 'too_many');
  end if;

  select t.id into v_id from public.tester_requests t where lower(t.email) = v_email;
  if found then
    return jsonb_build_object('ok', true, 'id', v_id, 'new', false);
  end if;
  insert into public.tester_requests (name, email, business, device, ip_hash)
  values (v_name, v_email, v_business, v_device, v_ip)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'new', true);
end;
$$;
revoke all on function public.tester_request_create(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.tester_request_create(text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
