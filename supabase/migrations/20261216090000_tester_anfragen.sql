-- Tester-Anfragen (statt offenem Tester-Code)
-- Voraussetzung: 20261215090000_tester_code.sql (tester_codes, tester_redemptions, redeem_tester_code),
-- 20261213090000_vorab_zugang.sql (launch_early_access, nexora_launch_early, nexora_ensure_subscription),
-- 20261128090000_teams.sql (nexora_plan), 20261204090000_sicherheit.sql (nexora_attempts).
-- Danach die Funktion „mail“ neu deployen (kinds tester_request und tester_decision).
--
-- Wer testen will, schickt auf lunaxora.de/Tester/ eine Anfrage (Name, E-Mail, was er selbstständig macht, Gerät).
-- Tom oder Pascal nehmen auf lunaxora.de/Plan/ an oder lehnen ab; die Mail geht über die Funktion „mail“.
-- Bei Annahme gibt es einen persönlichen Einmal-Code (LX-XXXX-XXXX) mit Pro bis zum 28. Februar 2027.
-- Gibt es schon ein Konto mit der E-Mail und ist die E-Mail bestätigt, ist es sofort freigeschaltet;
-- wer sich später mit der E-Mail registriert, wird freigeschaltet, sobald die E-Mail bestätigt ist
-- (Apple/Google-Login: gleich beim Anlegen). Mit einer anderen E-Mail hilft der Code
-- („Ich bin Tester“ auf der Warte-Seite). Der öffentliche Code LUNA-BETA ist ab jetzt aus –
-- wer ihn schon eingelöst hat, bleibt Tester.
--
-- Aufräumen (automatisch): abgelehnte Anfragen 30 Tage nach der Entscheidung weg (dann darf die Person
-- neu anfragen), IP-Hash nach 25 Stunden weg, ab 1. August 2027 (0 Uhr) alle Anfragen weg. Läuft bei jeder
-- neuen Anfrage, jeder Entscheidung, beim Öffnen von lunaxora.de/Plan/ und täglich um 3:17 Uhr (UTC) per pg_cron.
-- pg_cron:            Steht beim Ausführen die Meldung „pg_cron fehlt …“: im Dashboard Database → Extensions →
--                     pg_cron einschalten, dann dieses Skript nochmal ausführen.
--                     Prüfen: select jobname, schedule, command, active from cron.job;
-- Von Hand aufräumen: select public.tester_requests_cleanup();   -- Antwort: Anzahl gelöschter Anfragen
--
-- Anfragen ansehen:   select created_at, status, name, email, device, business, decided_by, mailed_at
--                       from public.tester_requests order by created_at desc;
-- Nur offene:         select created_at, name, email, device, business from public.tester_requests
--                      where status = 'pending' order by created_at;
-- Entscheiden:        am besten auf lunaxora.de/Plan/ (schickt die Mail). Per SQL geht es auch, dann ohne Mail:
--                     select public.tester_request_decide('<id>', true, 'Tom');   -- false = ablehnen
-- Spam löschen:       am besten auf lunaxora.de/Plan/ („Spam – ohne Mail löschen“), per SQL:
--                     select public.tester_request_delete('<id>');   -- nur offene/abgelehnte, keine Mail
-- Wer ist schon drin: select t.email, r.redeemed_at, u.email as konto from public.tester_requests t
--                       left join public.tester_redemptions r on r.code = t.code
--                       left join auth.users u on u.id = r.user_id
--                      where t.status = 'approved' order by t.decided_at;
-- Pro länger:         update public.tester_codes set pro_until = '2027-03-31 23:59:59+02' where note like 'Anfrage %';
--                     (gilt für neue Einlösungen; für neue Annahmen das Datum in tester_request_decide ändern)
-- LUNA-BETA wieder an: update public.tester_codes set active = true where code = 'LUNA-BETA';
--                     (erneutes Ausführen dieses Skripts schaltet ihn wieder ab)

create table if not exists public.tester_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 100 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  email text not null check (char_length(email) between 3 and 254 and email = lower(email) and email ~ '^[^@\s]+@[^@\s]+$'),
  business text not null check (char_length(business) between 3 and 500),
  device text not null check (device in ('iphone', 'android', 'browser')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_at timestamptz,
  decided_by text check (decided_by in ('Tom', 'Pascal')),
  mailed_at timestamptz,
  code text check (char_length(code) between 4 and 40),
  ip_hash text check (char_length(ip_hash) <= 64),
  constraint tester_requests_decided_check check ((status = 'pending') = (decided_at is null)),
  constraint tester_requests_code_approved_check check (code is null or status = 'approved')
);
create unique index if not exists tester_requests_email_key on public.tester_requests (lower(email));
create index if not exists tester_requests_created_idx on public.tester_requests (created_at);
create index if not exists tester_requests_ip_idx on public.tester_requests (ip_hash, created_at) where ip_hash is not null;
alter table public.tester_requests enable row level security;
-- „revoke all“ nimmt auch frühere Spaltenrechte weg (erneutes Ausführen bleibt sauber)
revoke all on public.tester_requests from anon, authenticated;
-- Lesen nur für das Admin-Konto (Plan-Seite) und nur diese Spalten (nicht code, nicht ip_hash);
-- Schreiben nur über die Funktionen unten
grant select (id, created_at, name, email, business, device, status, decided_at, decided_by, mailed_at)
  on public.tester_requests to authenticated;
drop policy if exists "tester_requests_admin_select" on public.tester_requests;
create policy "tester_requests_admin_select" on public.tester_requests
  for select to authenticated
  using ((select auth.jwt() ->> 'email') = 'kontakt@lunaxora.de');

-- Öffentlicher Code aus: ab jetzt nur noch mit Anfrage
update public.tester_codes set active = false where code = 'LUNA-BETA';

-- Konto freischalten (aus redeem_tester_code ausgelagert, nur intern).
-- Antwort: { ok, pro, pro_until } | { ok, already, pro_until } | { error: tester_invalid | tester_full }
create or replace function public.nexora_tester_grant(p_user uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  clean text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  c public.tester_codes;
  s public.subscriptions;
  done public.tester_redemptions;
  plan text;
  give_pro boolean;
begin
  if p_user is null then raise exception 'no_user'; end if;

  -- schon Tester? Dann nur bestätigen (Code egal, z. B. nach Neuinstallation)
  select * into done from public.tester_redemptions where user_id = p_user;
  if found then
    insert into public.launch_early_access (user_id, note) values (p_user, 'Tester-Code') on conflict (user_id) do nothing;
    select * into c from public.tester_codes where code = done.code;
    return jsonb_build_object('ok', true, 'already', true, 'pro_until', c.pro_until);
  end if;

  select * into c from public.tester_codes
   where active and regexp_replace(code, '[^A-Z0-9]', '', 'g') = clean
   for update;
  if not found or char_length(clean) < 4 then
    return jsonb_build_object('error', 'tester_invalid');
  end if;
  if (select count(*) from public.tester_redemptions r where r.code = c.code) >= c.max_uses then
    return jsonb_build_object('error', 'tester_full');
  end if;

  insert into public.tester_redemptions (user_id, code) values (p_user, c.code);
  insert into public.launch_early_access (user_id, note) values (p_user, 'Tester-Code') on conflict (user_id) do nothing;

  -- Pro nur, wenn es nicht schon mehr gibt (bezahlt, Admin, Business/Teams, längerer Gutschein,
  -- längere Testphase) und pro_until noch nicht vorbei ist – sonst würde nach dem Start eine laufende
  -- Testphase durch ein kürzeres oder schon abgelaufenes Pro ersetzt
  perform public.nexora_ensure_subscription(p_user);
  select * into s from public.subscriptions where user_id = p_user for update;
  plan := public.nexora_plan(p_user);
  give_pro := c.pro_until > now() and s.source <> 'admin' and (
    plan = 'free'
    or (plan = 'trial' and s.trial_ends_at < c.pro_until)
    or (plan = 'pro' and s.source = 'voucher' and s.current_period_end is not null and s.current_period_end < c.pro_until));
  if give_pro then
    update public.subscriptions
       set status = 'active', tier = 'pro', source = 'voucher', current_period_end = c.pro_until,
           store_original_id = null, store_product_id = null, store_environment = null, updated_at = now()
     where user_id = p_user;
  end if;
  return jsonb_build_object('ok', true, 'pro', give_pro, 'pro_until', c.pro_until);
end;
$$;
revoke all on function public.nexora_tester_grant(uuid, text) from public, anon, authenticated;

-- Code einlösen (App, „Ich bin Tester“) – Verhalten wie bisher, Freischalten jetzt über nexora_tester_grant.
-- Antwort: { ok, pro, pro_until, already } oder { error: tester_invalid | tester_full | too_many_attempts }
create or replace function public.redeem_tester_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  res jsonb;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  if (select count(*) from public.nexora_attempts a
       where a.user_id = uid and a.kind = 'tester' and a.at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'too_many_attempts');
  end if;
  res := public.nexora_tester_grant(uid, p_code);
  if res ->> 'error' = 'tester_invalid' then
    insert into public.nexora_attempts (user_id, kind) values (uid, 'tester');
    delete from public.nexora_attempts where at < now() - interval '7 days';
  end if;
  return res;
end;
$$;
revoke all on function public.redeem_tester_code(text) from public, anon;
grant execute on function public.redeem_tester_code(text) to authenticated;

-- Zufälliger Code LX-XXXX-XXXX (ohne I, L, O, 0, 1). Zufall aus gen_random_uuid() – geht ohne pgcrypto.
create or replace function public.nexora_tester_random_code()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  b bytea;
  v integer;
  res text := '';
begin
  while char_length(res) < 8 loop
    b := uuid_send(gen_random_uuid());
    for i in 0..15 loop
      continue when i in (6, 8);      -- Version und Variante der UUID sind fest
      v := get_byte(b, i);
      continue when v >= 248;         -- 248 = 8 × 31: sonst kämen die ersten Zeichen öfter vor
      res := res || substr(alphabet, v % 31 + 1, 1);
      exit when char_length(res) = 8;
    end loop;
  end loop;
  return 'LX-' || substr(res, 1, 4) || '-' || substr(res, 5, 4);
end;
$$;
revoke all on function public.nexora_tester_random_code() from public, anon, authenticated;

-- Aufräumen zum Zeitpunkt p_now (intern; p_now nur zum Testen anders als now()):
-- abgelehnte Anfragen 30 Tage nach der Entscheidung löschen, ab 1. August 2027 (0 Uhr deutscher Zeit) alle;
-- IP-Hash nach 25 Stunden leeren (die Bremse zählt nur 24 Stunden). Antwort: Anzahl gelöschter Anfragen.
create or replace function public.nexora_tester_cleanup_at(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_end constant timestamptz := '2027-08-01 00:00:00+02';
  v_deleted integer;
begin
  -- derselbe Riegel wie beim Anlegen: Aufräumen, Anlegen und Entscheiden laufen nacheinander
  perform pg_advisory_xact_lock(hashtext('tester_requests:create'));
  delete from public.tester_requests t
   where p_now >= v_end
      or (t.status = 'rejected' and t.decided_at < p_now - interval '30 days');
  get diagnostics v_deleted = row_count;
  update public.tester_requests t set ip_hash = null
   where t.ip_hash is not null and t.created_at < p_now - interval '25 hours';
  return v_deleted;
end;
$$;
revoke all on function public.nexora_tester_cleanup_at(timestamptz) from public, anon, authenticated;
grant execute on function public.nexora_tester_cleanup_at(timestamptz) to service_role;

-- Aufräumen jetzt (Plan-Seite, täglicher pg_cron-Job, von Hand). Harmlos: setzt nur die Löschregeln oben durch.
create or replace function public.tester_requests_cleanup()
returns integer
language sql
volatile
security definer
set search_path = public
as $$
  select public.nexora_tester_cleanup_at(now());
$$;
revoke all on function public.tester_requests_cleanup() from public, anon;
grant execute on function public.tester_requests_cleanup() to authenticated, service_role;

-- Anfrage anlegen (nur Funktion „mail“, kind tester_request).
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
     or v_device not in ('iphone', 'android', 'browser') then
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

-- Annehmen oder ablehnen (nur Funktion „mail“, kind tester_decision).
-- Antwort: { ok, id, name, email, status, code (nur approved), pro_until, account, mailed_at }
--        | { error: invalid | not_found | already_decided (+ status) }
-- Dieselbe Entscheidung nochmal (Mail nochmal senden): Anfrage bleibt, wie sie ist; ein inzwischen angelegtes
-- Konto mit der E-Mail wird dabei freigeschaltet, falls das noch nicht passiert ist.
-- account = true nur bei einem Konto mit bestätigter E-Mail (sonst könnte jemand die E-Mail eines anderen besetzen).
create or replace function public.tester_request_decide(p_id uuid, p_approve boolean, p_by text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pro_until constant timestamptz := '2027-02-28 23:59:59+01';
  by_name text := initcap(btrim(coalesce(p_by, '')));
  want text;
  r public.tester_requests;
  c public.tester_codes;
  v_code text;
  v_user uuid;
  v_account boolean := false;
begin
  if p_id is null or p_approve is null or by_name not in ('Tom', 'Pascal') then
    return jsonb_build_object('error', 'invalid');
  end if;
  want := case when p_approve then 'approved' else 'rejected' end;
  perform public.nexora_tester_cleanup_at(now());

  select * into r from public.tester_requests where id = p_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if r.status <> 'pending' and r.status <> want then
    return jsonb_build_object('error', 'already_decided', 'status', r.status);
  end if;

  -- Annahme und Registrierung mit derselben E-Mail laufen nacheinander (siehe nexora_tester_on_signup)
  perform pg_advisory_xact_lock(hashtext('tester_requests:' || r.email));

  if r.status = 'pending' then
    if p_approve then
      -- persönlicher Einmal-Code; auch ohne Bindestriche eindeutig, weil redeem_tester_code sie ignoriert
      loop
        v_code := public.nexora_tester_random_code();
        continue when exists (select 1 from public.tester_codes t
                               where regexp_replace(t.code, '[^A-Z0-9]', '', 'g') = regexp_replace(v_code, '[^A-Z0-9]', '', 'g'));
        insert into public.tester_codes (code, max_uses, pro_until, note)
        values (v_code, 1, v_pro_until, 'Anfrage ' || r.id)
        on conflict (code) do nothing;
        exit when found;
      end loop;
    end if;
    update public.tester_requests
       set status = want, decided_at = now(), decided_by = by_name, code = v_code
     where id = r.id
    returning * into r;
  end if;

  if r.status = 'rejected' then
    return jsonb_build_object('ok', true, 'id', r.id, 'name', r.name, 'email', r.email, 'status', r.status,
                              'pro_until', null, 'account', false, 'mailed_at', r.mailed_at);
  end if;

  -- Konto mit dieser (bestätigten) E-Mail? Dann sofort freischalten (wie redeem_tester_code)
  select u.id into v_user from auth.users u
   where lower(u.email) = r.email and u.email_confirmed_at is not null
   order by u.created_at limit 1;
  if v_user is not null then
    if r.code is not null then
      begin
        perform public.nexora_tester_grant(v_user, r.code);
      exception when others then
        -- Entscheidung trotzdem speichern: das Konto ist über die E-Mail freigeschaltet (nexora_launch_early)
        raise warning 'tester_request_decide %: %', r.id, sqlerrm;
      end;
    end if;
    v_account := public.nexora_launch_early(v_user);
  end if;

  select * into c from public.tester_codes where code = r.code;
  return jsonb_build_object('ok', true, 'id', r.id, 'name', r.name, 'email', r.email, 'status', r.status,
                            'code', r.code, 'pro_until', coalesce(c.pro_until, v_pro_until),
                            'account', v_account, 'mailed_at', r.mailed_at);
end;
$$;
revoke all on function public.tester_request_decide(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.tester_request_decide(uuid, boolean, text) to service_role;

-- Mail ist raus (nur Funktion „mail“)
create or replace function public.tester_request_mailed(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.tester_requests set mailed_at = now() where id = p_id;
end;
$$;
revoke all on function public.tester_request_mailed(uuid) from public, anon, authenticated;
grant execute on function public.tester_request_mailed(uuid) to service_role;

-- Spam löschen, ohne Mail (nur Funktion „mail“, kind tester_decision mit spam: true, oder von Hand).
-- Nur offene und abgelehnte Anfragen; angenommene bleiben (da hängen Code und Freischaltung dran).
-- Antwort: { ok } | { error: not_found } | { error: already_decided, status: approved }
create or replace function public.tester_request_delete(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.tester_requests;
begin
  select * into r from public.tester_requests where id = p_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if r.status = 'approved' then
    return jsonb_build_object('error', 'already_decided', 'status', r.status);
  end if;
  delete from public.tester_requests where id = r.id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.tester_request_delete(uuid) from public, anon, authenticated;
grant execute on function public.tester_request_delete(uuid) to service_role;

-- Konto mit angenommener E-Mail freischalten – aber erst, wenn die E-Mail bestätigt ist: beim Anlegen
-- (Apple/Google-Login, schon bestätigt) oder beim Bestätigen. Darf Registrierung und Bestätigung nie scheitern lassen.
create or replace function public.nexora_tester_on_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  begin
    if new.email_confirmed_at is null or coalesce(new.email, '') = '' then return new; end if;
    perform pg_advisory_xact_lock(hashtext('tester_requests:' || lower(new.email)));
    select t.code into v_code from public.tester_requests t
     where lower(t.email) = lower(new.email) and t.status = 'approved';
    if v_code is not null then
      perform public.nexora_tester_grant(new.id, v_code);
    end if;
  exception when others then
    raise warning 'nexora_tester_on_signup %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.nexora_tester_on_signup() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_tester on auth.users;
create trigger on_auth_user_created_tester
  after insert on auth.users
  for each row when (new.email_confirmed_at is not null)
  execute function public.nexora_tester_on_signup();

drop trigger if exists on_auth_user_confirmed_tester on auth.users;
create trigger on_auth_user_confirmed_tester
  after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.nexora_tester_on_signup();

-- Darf dieses Konto schon vor dem Start in die App? Neu: auch mit angenommener Tester-Anfrage
-- (gleiche E-Mail, nur wenn sie bestätigt ist)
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
    or exists (select 1 from public.launch_early_access e where e.user_id = p_user)
    or exists (select 1 from auth.users u join public.tester_requests t on lower(t.email) = lower(u.email)
                where u.id = p_user and u.email_confirmed_at is not null and t.status = 'approved'));
$$;
revoke all on function public.nexora_launch_early(uuid) from public, anon, authenticated;

-- Täglich aufräumen (pg_cron). Fehlt pg_cron (oder klappt es sonst nicht), läuft das Skript trotzdem durch –
-- dann räumen nur neue Anfragen, Entscheidungen und die Plan-Seite auf.
do $cron$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('lunaxora-tester-aufraeumen', '17 3 * * *', 'select public.tester_requests_cleanup()');
exception when others then
  raise notice 'pg_cron fehlt (%) – das tägliche Aufräumen der Tester-Anfragen ist NICHT eingerichtet. '
               'Bitte im Supabase-Dashboard Database → Extensions → pg_cron einschalten und dieses Skript nochmal ausführen.',
               sqlerrm;
end
$cron$;

notify pgrst, 'reload schema';
