-- Tester-Code (Vorab-Tester über TestFlight, Android-APK oder Browser)
-- Voraussetzung: 20261213090000_vorab_zugang.sql (launch_early_access), 20261208090000_store_abos.sql
-- (subscriptions.store_*), 20261128090000_teams.sql (subscriptions.tier, nexora_plan),
-- 20261204090000_sicherheit.sql (nexora_attempts).
--
-- Wer auf der Warte-Seite „Ich bin Tester“ tippt und den Code eingibt, ist sofort freigeschaltet
-- (Eintrag in launch_early_access) und bekommt Pro bis pro_until – außer er hat schon ein bezahltes
-- Abo, Admin oder mehr als Pro. Groß-/Kleinschreibung, Leerzeichen und Bindestriche sind egal.
--
-- Code ändern:        update public.tester_codes set code = 'NEUER-CODE' where code = 'LUNA-BETA';
-- Obergrenze ändern:  update public.tester_codes set max_uses = 100 where code = 'LUNA-BETA';
-- Pro länger:         update public.tester_codes set pro_until = '2027-03-31 23:59:59+02' where code = 'LUNA-BETA';
--                     (gilt für neue Einlösungen; bestehende Tester behalten ihr Datum)
-- Abschalten:         update public.tester_codes set active = false where code = 'LUNA-BETA';
-- Wer hat eingelöst:  select r.redeemed_at, u.email from public.tester_redemptions r
--                       join auth.users u on u.id = r.user_id order by r.redeemed_at;

create table if not exists public.tester_codes (
  code text primary key check (code = upper(code) and char_length(code) between 4 and 40),
  max_uses integer not null default 50 check (max_uses >= 0),
  pro_until timestamptz not null,
  active boolean not null default true,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
alter table public.tester_codes enable row level security;
revoke all on public.tester_codes from anon, authenticated;

create table if not exists public.tester_redemptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code text not null references public.tester_codes (code) on update cascade,
  redeemed_at timestamptz not null default now()
);
create index if not exists tester_redemptions_code_idx on public.tester_redemptions (code);
alter table public.tester_redemptions enable row level security;
revoke all on public.tester_redemptions from anon, authenticated;

-- Erster Code: 50 Tester, Pro bis Ende Februar 2027 (beim erneuten Ausführen bleibt alles, wie es ist)
insert into public.tester_codes (code, max_uses, pro_until, note)
values ('LUNA-BETA', 50, '2027-02-28 23:59:59+01', 'Tester vor dem Start (Website /Tester/)')
on conflict (code) do nothing;

-- Code einlösen. Antwort: { ok, pro, pro_until, already } oder { error: tester_invalid | tester_full | too_many_attempts }
create or replace function public.redeem_tester_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  clean text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  c public.tester_codes;
  s public.subscriptions;
  done public.tester_redemptions;
  plan text;
  give_pro boolean;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  if (select count(*) from public.nexora_attempts a
       where a.user_id = uid and a.kind = 'tester' and a.at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'too_many_attempts');
  end if;

  -- schon Tester? Dann nur bestätigen (Code egal, z. B. nach Neuinstallation)
  select * into done from public.tester_redemptions where user_id = uid;
  if found then
    insert into public.launch_early_access (user_id, note) values (uid, 'Tester-Code') on conflict (user_id) do nothing;
    select * into c from public.tester_codes where code = done.code;
    return jsonb_build_object('ok', true, 'already', true, 'pro_until', c.pro_until);
  end if;

  select * into c from public.tester_codes
   where active and regexp_replace(code, '[^A-Z0-9]', '', 'g') = clean
   for update;
  if not found or char_length(clean) < 4 then
    insert into public.nexora_attempts (user_id, kind) values (uid, 'tester');
    delete from public.nexora_attempts where at < now() - interval '7 days';
    return jsonb_build_object('error', 'tester_invalid');
  end if;
  if (select count(*) from public.tester_redemptions r where r.code = c.code) >= c.max_uses then
    return jsonb_build_object('error', 'tester_full');
  end if;

  insert into public.tester_redemptions (user_id, code) values (uid, c.code);
  insert into public.launch_early_access (user_id, note) values (uid, 'Tester-Code') on conflict (user_id) do nothing;

  -- Pro nur, wenn es nicht schon mehr gibt (bezahlt, Admin, Business/Teams, längerer Gutschein)
  perform public.nexora_ensure_subscription(uid);
  select * into s from public.subscriptions where user_id = uid for update;
  plan := public.nexora_plan(uid);
  give_pro := s.source <> 'admin' and (
    plan in ('free', 'trial')
    or (plan = 'pro' and s.source = 'voucher' and s.current_period_end is not null and s.current_period_end < c.pro_until));
  if give_pro then
    update public.subscriptions
       set status = 'active', tier = 'pro', source = 'voucher', current_period_end = c.pro_until,
           store_original_id = null, store_product_id = null, store_environment = null, updated_at = now()
     where user_id = uid;
  end if;
  return jsonb_build_object('ok', true, 'pro', give_pro, 'pro_until', c.pro_until);
end;
$$;
revoke all on function public.redeem_tester_code(text) from public, anon;
grant execute on function public.redeem_tester_code(text) to authenticated;

notify pgrst, 'reload schema';
