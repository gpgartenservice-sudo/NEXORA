-- Lunaxora: Schutz gegen Missbrauch von /kuendigen/ und der Tester-Anfragen (Sicherheitsprüfung 6.12.2026)
--
-- Einmalig im Supabase-Dashboard (App-Projekt) ausführen: SQL Editor -> New query ->
-- diesen kompletten Inhalt einfügen -> Run. Darf mehrfach laufen.
-- Voraussetzung: 20261205090000_kuendigung.sql und 20261218090000_tester_mac.sql.
-- Danach die Funktion "mail" neu einspielen (supabase/README.md, Abschnitt „Missbrauch-Schutz“).
-- Die Seite lunaxora.de/kuendigen/ bleibt, wie sie ist.
--
-- 1. Kündigungen (contract_cancel, ohne Anmeldung, § 312k BGB):
--    - pro E-Mail-Adresse höchstens 3 je Stunde und 5 je Tag (sonst { error: too_many }, wie bisher)
--    - die Grenze für alle (60 je Stunde) zählt nur noch Adressen OHNE LUNAXORA-Konto. Darüber wird die
--      Kündigung trotzdem gespeichert (suppressed = true), es geht aber keine Mail raus; die Seite bekommt
--      dieselbe Antwort wie sonst. So kann niemand mehr mit Müll-Kündigungen echte Kunden aussperren,
--      und die Antwort verrät nicht, ob es zu einer Adresse ein Konto gibt.
--    - contract_cancel_mail meldet zusätzlich account (gibt es zur Adresse ein Konto?). Ohne Konto
--      schreibt die Funktion "mail" keinen Text aus dem Formular in die Bestätigung (kein Phishing an
--      fremde Adressen über unser echtes Postfach). Unterdrückte Kündigungen: { error: suppressed }.
-- 2. Tester-Anfragen (tester_request_create): die Grenze von 40 je Stunde zählt nur noch Anfragen ohne
--    IP (mit IP gilt: 3 je IP in 24 Stunden). Dazu eine Notbremse von 200 je Stunde für alle.
--
-- Prüfen:
--   select count(*) filter (where suppressed) as unterdrueckt, count(*) as alle
--     from public.contract_cancellations where received_at > now() - interval '1 day';
--   select pg_get_functiondef('public.contract_cancel_mail(text)'::regprocedure) like '%''account''%';  -- true

-- ---------------------------------------------------------------------------
-- 1. Kündigungen
-- ---------------------------------------------------------------------------
alter table public.contract_cancellations add column if not exists suppressed boolean not null default false;

create or replace function public.contract_cancel(
  p_name text,
  p_email text,
  p_contract text,
  p_kind text,
  p_reason text default null,
  p_wished_on date default null,
  p_company text default null,
  p_source text default 'web'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '[[:cntrl:]]+', ' ', 'g');
  v_email text := lower(trim(coalesce(p_email, '')));
  v_company text := nullif(regexp_replace(trim(coalesce(p_company, '')), '[[:cntrl:]]+', ' ', 'g'), '');
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_kind text := coalesce(p_kind, '');
  v_at timestamptz := now();
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  v_user uuid;
  v_quiet boolean := false;
  s public.subscriptions;
  v_eff jsonb;
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if char_length(v_name) < 2 or char_length(v_name) > 100 then return jsonb_build_object('error', 'invalid_name'); end if;
  if char_length(v_email) > 254 or v_email !~ '^[^[:space:]@<>(),;:"]+@[^[:space:]@<>(),;:"]+\.[^[:space:]@<>(),;:"]{2,}$' then
    return jsonb_build_object('error', 'invalid_email');
  end if;
  if v_company is not null and char_length(v_company) > 120 then return jsonb_build_object('error', 'invalid_company'); end if;
  if coalesce(p_contract, '') not in ('abo', 'zusatzfirma', 'konto') then return jsonb_build_object('error', 'invalid_contract'); end if;
  if v_kind not in ('ordentlich', 'ausserordentlich', 'widerruf') then return jsonb_build_object('error', 'invalid_kind'); end if;
  if v_kind = 'ausserordentlich' and char_length(coalesce(v_reason, '')) < 3 then return jsonb_build_object('error', 'missing_reason'); end if;
  if v_reason is not null and char_length(v_reason) > 1000 then return jsonb_build_object('error', 'invalid_reason'); end if;
  if p_wished_on is not null and (p_wished_on < v_today or p_wished_on > v_today + 730) then
    return jsonb_build_object('error', 'invalid_date');
  end if;
  if coalesce(p_source, 'web') not in ('web', 'app') then return jsonb_build_object('error', 'invalid_source'); end if;

  -- pro Adresse: höchstens 3 je Stunde und 5 je Tag (gleiche Antwort mit und ohne Konto)
  if (select count(*) from public.contract_cancellations
       where lower(email) = v_email and received_at > v_at - interval '1 hour') >= 3
     or (select count(*) from public.contract_cancellations
          where lower(email) = v_email and received_at > v_at - interval '24 hours') >= 5 then
    return jsonb_build_object('error', 'too_many');
  end if;

  select u.id into v_user from auth.users u where lower(u.email) = v_email order by u.created_at limit 1;
  if v_user is not null then
    select * into s from public.subscriptions where user_id = v_user;
  else
    -- ohne Konto: höchstens 60 Bestätigungen je Stunde für alle; darüber still speichern, ohne Mail
    v_quiet := (select count(*) from public.contract_cancellations
                 where user_id is null and not suppressed and received_at > v_at - interval '1 hour') >= 60;
  end if;
  v_eff := public.nexora_cancel_effect(p_contract, v_kind, case when v_kind = 'ordentlich' then p_wished_on end, v_at, s);

  insert into public.contract_cancellations (
    token, received_at, name, email, company, contract, kind, reason, wished_on, source,
    user_id, plan, plan_source, period_end, trial_ends_at, extra_companies, effect, ends_on, suppressed
  ) values (
    v_token, v_at, v_name, trim(p_email), v_company, p_contract, v_kind, v_reason,
    case when v_kind = 'ordentlich' then p_wished_on end, coalesce(p_source, 'web'),
    v_user,
    case when s.user_id is null then null when s.status = 'active' then coalesce(s.tier, 'pro') else s.status end,
    s.source, s.current_period_end, s.trial_ends_at, s.extra_companies,
    v_eff ->> 'effect', (v_eff ->> 'ends_on')::date, v_quiet
  );

  -- Nur das, was der Kunde selbst abgeschickt hat, plus Eingang und Schlüssel –
  -- nichts darüber, ob es ein Konto gibt (auch nicht, ob die Mail unterdrückt wird).
  return jsonb_build_object('ok', true, 'token', v_token, 'received_at', v_at);
end;
$$;

create or replace function public.contract_cancel_mail(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.contract_cancellations;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,64}$' then
    return jsonb_build_object('error', 'not_found');
  end if;
  select * into c from public.contract_cancellations where token = p_token for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if c.suppressed then return jsonb_build_object('error', 'suppressed'); end if;
  if c.mailed_at is not null then return jsonb_build_object('error', 'already_sent'); end if;
  if c.mails >= 3 then return jsonb_build_object('error', 'too_many'); end if;
  update public.contract_cancellations set mails = mails + 1 where id = c.id;
  return jsonb_build_object(
    'received_at', c.received_at,
    'name', c.name,
    'email', c.email,
    'company', c.company,
    'contract', c.contract,
    'kind', c.kind,
    'reason', c.reason,
    'wished_on', c.wished_on,
    'plan', c.plan,
    'period_end', c.period_end,
    'trial_ends_at', c.trial_ends_at,
    'extra_companies', c.extra_companies,
    'effect', c.effect,
    'ends_on', c.ends_on,
    'account', c.user_id is not null
  );
end;
$$;

revoke all on function public.contract_cancel(text, text, text, text, text, date, text, text) from public;
revoke all on function public.contract_cancel_mail(text) from public, anon, authenticated;
grant execute on function public.contract_cancel(text, text, text, text, text, date, text, text) to anon, authenticated;
grant execute on function public.contract_cancel_mail(text) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Tester-Anfragen: Grenze für alle nur noch für Anfragen ohne IP, Notbremse 200 je Stunde
--    (sonst genau wie in 20261218090000_tester_mac.sql)
-- ---------------------------------------------------------------------------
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

  -- zuerst die Obergrenzen: so verrät die Antwort nicht, ob es eine E-Mail schon gibt.
  -- Mit IP: 3 je IP in 24 Stunden. Ohne IP: 40 je Stunde für alle ohne IP. Notbremse: 200 je Stunde.
  if (v_ip is not null and (select count(*) from public.tester_requests t
                             where t.ip_hash = v_ip and t.created_at > now() - interval '24 hours') >= 3)
     or (v_ip is null and (select count(*) from public.tester_requests t
                            where t.ip_hash is null and t.created_at > now() - interval '1 hour') >= 40)
     or (select count(*) from public.tester_requests t where t.created_at > now() - interval '1 hour') >= 200 then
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
