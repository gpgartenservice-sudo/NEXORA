-- Lunaxora: in mehreren Teams sein (Profil → Firmen → „Einem Team beitreten“, 9.12.2026)
--
-- Einmalig im Supabase-Dashboard (App-Projekt) ausführen: SQL Editor -> New query ->
-- diesen kompletten Inhalt einfügen -> Run. Darf mehrfach laufen.
-- Voraussetzung: alle bisherigen Skripte, vor allem 20261127090000_mehrere_firmen.sql,
-- 20261128090000_teams.sql und 20261204090000_sicherheit.sql.
--
-- Die Datenbank konnte schon mehrere Teams je Person (team_members: Schlüssel member_id + company_id),
-- die App bot das Beitreten aber nur ohne Team an. Mit dem neuen Knopf unter Profil → Firmen kann man
-- weiteren Teams beitreten. Damit dabei nichts in der falschen Firma landet:
--   1. Eigene erste Firma bleibt sichtbar, wenn sie genutzt wird – eigenes Team, weitere Firmen, eigene
--      Einträge (Kunden, Aufträge, Belege, Ausgaben, Termine, Aufgaben, Ziele, Lager, Social-Ideen,
--      Hashtags, Kunden-Einladungen) oder ein bezahltes Abo (Stripe, App Store, Google Play; Tester-Codes,
--      Gutscheine und Testphase zählen nicht) – Tom, 9.12.2026: „Eigene Firma bleibt“. Ohne all das
--      (z. B. bei der Anmeldung direkt mit Code beigetreten) bleibt sie wie bisher verborgen, solange man
--      in einem Team ist (nexora_own_company_shown, genutzt von my_companies()) – außer die App hat sie
--      gerade ausdrücklich offen. my_companies() meldet dazu own_kept – die App warnt vor dem Beitreten, wenn die eigene
--      Firma dann ausgeblendet würde.
--   2. Standard-Firma (ohne Auswahl, z. B. neues Gerät oder ältere App ohne Kopfzeile) bleibt für fast
--      alle, wie sie war: in keinem Team -> eigene Firma, sonst das zuerst beigetretene Team. Neu: Wer
--      selbst ein Team oder weitere Firmen hat, bleibt auch nach dem Beitritt zu einem fremden Team in
--      der eigenen Firma (vorher landete er ohne Auswahl im fremden Team). Das Skript meldet, für wie
--      viele sich die Standard-Firma dadurch ändert. Die Standard-Firma hängt bewusst NICHT an eigenen
--      Daten oder am Abo – sonst würden Teammitglieder beim nächsten Öffnen still in ihrer eigenen
--      Firma statt im Team landen.
--   3. nexora_workspace(): Nennt die App (Header x-lunaxora-company) eine Firma, zu der man nicht (mehr)
--      gehört – z. B. gerade aus dem Team entfernt –, gilt die eigene erste Firma. Vorher die
--      Standard-Firma: bei zwei Teams also still das ANDERE Team (Einträge wären dort gelandet).
--   4. team_join: Schon in diesem Team → Fehler already_member (auch beim schon benutzten eigenen Code),
--      ein neuer Code bleibt unbenutzt. Ältere App-Versionen zeigen dazu „Technische Details: already_member“.
--   5. Kosten-Übersicht (kosten.inhaber): zählt eine Person zur Firma ihrer Standard-Firma (Punkt 2) –
--      vorher immer zum ersten Team.
-- Die App schickt die offene Firma ab jetzt immer mit (auch die Standard-Firma) – ältere Builds ohne
-- Header laufen über die Standard-Firma (Punkt 2).

begin;

-- Voraussetzungen
do $$
begin
  if to_regprocedure('public.nexora_can_access(uuid)') is null or to_regclass('public.companies') is null then
    raise exception 'Zuerst 20261127090000_mehrere_firmen.sql ausführen';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'team_invites' and column_name = 'expires_at')
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'team_members' and column_name = 'role') then
    raise exception 'Zuerst 20261128090000_teams.sql und 20261204090000_sicherheit.sql ausführen';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Wird die eigene erste Firma gezeigt?
-- ---------------------------------------------------------------------------
-- Eigene Firma ist die Standard-Firma: in keinem Team, selbst ein Team oder weitere eigene Firmen
-- (bisherige Regel von my_companies() für das Zeigen der eigenen Firma).
create or replace function public.nexora_own_company_first(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (select 1 from public.team_members m where m.member_id = p_user)
      or exists (select 1 from public.team_members m where m.company_id = p_user)
      or exists (select 1 from public.companies x where x.owner_id = p_user and x.id <> p_user);
$$;
revoke all on function public.nexora_own_company_first(uuid) from public, anon, authenticated;

-- Wird die eigene erste Firma genutzt? Eigenes Team, weitere Firmen, ein bezahltes Abo
-- (Stripe/App Store/Google Play – Tester-Codes und Gutscheine laufen als source 'voucher', Admin-Konten
-- als 'admin', beides zählt nicht) oder eigene Einträge, die man selbst anlegt (alle mit Index auf user_id).
create or replace function public.nexora_own_company_used(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.team_members m where m.company_id = p_user)
      or exists (select 1 from public.companies x where x.owner_id = p_user and x.id <> p_user)
      or (exists (select 1 from public.subscriptions s where s.user_id = p_user and s.source in ('stripe', 'apple', 'google'))
          and public.nexora_plan(p_user) in ('pro', 'business', 'teams'))
      or exists (select 1 from public.customers t where t.user_id = p_user)
      or exists (select 1 from public.orders t where t.user_id = p_user)
      or exists (select 1 from public.documents t where t.user_id = p_user)
      or exists (select 1 from public.expenses t where t.user_id = p_user)
      or exists (select 1 from public.appointments t where t.user_id = p_user)
      or exists (select 1 from public.todos t where t.user_id = p_user)
      or exists (select 1 from public.goals t where t.user_id = p_user)
      or exists (select 1 from public.inventory_items t where t.user_id = p_user)
      or exists (select 1 from public.social_posts t where t.user_id = p_user)
      or exists (select 1 from public.hashtag_sets t where t.user_id = p_user)
      or exists (select 1 from public.customer_invites t where t.user_id = p_user);
$$;
revoke all on function public.nexora_own_company_used(uuid) from public, anon, authenticated;

-- Gezeigt wird die eigene Firma, wenn man in keinem Team ist oder sie genutzt wird.
-- Nein nur für den ungenutzten Platzhalter von Teammitgliedern.
create or replace function public.nexora_own_company_shown(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (select 1 from public.team_members m where m.member_id = p_user)
      or public.nexora_own_company_used(p_user);
$$;
revoke all on function public.nexora_own_company_shown(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Standard-Firma: eigene (in keinem Team / eigenes Team / weitere Firmen), sonst erstes Team
-- ---------------------------------------------------------------------------
create or replace function public.nexora_default_company(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.nexora_own_company_first(p_user) then p_user
    else coalesce(
      (select m.company_id from public.team_members m where m.member_id = p_user order by m.joined_at, m.company_id limit 1),
      p_user)
  end;
$$;
revoke all on function public.nexora_default_company(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Offene Firma: genannte Firma ohne Zugriff → eigene erste Firma (nie ein anderes Team)
-- ---------------------------------------------------------------------------
create or replace function public.nexora_workspace()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  h text;
begin
  if uid is null then return null; end if;
  begin
    h := nullif(current_setting('request.headers', true), '')::json ->> 'x-lunaxora-company';
  exception when others then
    h := null;
  end;
  if h ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if public.nexora_can_access(h::uuid) then
      return h::uuid;
    end if;
    -- Die App meint eine Firma, zu der man nicht (mehr) gehört: lieber die eigene erste Firma
    -- (gehört immer einem selbst) als still ein anderes Team. Die App lädt ihre Firmen spätestens
    -- nach einer Minute neu und wechselt; die Funktionen social/ads antworten company_forbidden.
    return uid;
  end if;
  return public.nexora_default_company(uid);
end;
$$;
revoke all on function public.nexora_workspace() from public, anon;
grant execute on function public.nexora_workspace() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Firmenliste: eigene erste Firma nach derselben Regel – und immer, solange die App sie ausdrücklich
--    geöffnet hat (Kopfzeile = eigene ID; sonst verschwände sie mitten in der Arbeit, z. B. wenn man den
--    letzten eigenen Eintrag löscht; die App lädt die Liste jede Minute neu und schickt die gemerkte
--    Firma schon beim Start mit). Eine Kopfzeile ohne Zugriff zählt dafür nicht. Die Liste wird über Indizes gesucht (companies.owner_id,
--    team_members member_id) statt über alle Firmen – die App fragt sie jede Minute ab.
-- ---------------------------------------------------------------------------
create or replace function public.my_companies()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  h text;
  v_used boolean;
  v_own boolean;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  begin
    h := nullif(current_setting('request.headers', true), '')::json ->> 'x-lunaxora-company';
  exception when others then
    h := null;
  end;
  v_used := public.nexora_own_company_used(uid);
  v_own := public.nexora_own_company_shown(uid) or lower(trim(coalesce(h, ''))) = uid::text;
  return jsonb_build_object(
    'default_id', public.nexora_default_company(uid),
    'extra_allowed', public.nexora_extra_allowed(uid),
    'extra_used', (select count(*) from public.companies where owner_id = uid and id <> uid),
    -- bleibt die eigene erste Firma sichtbar, auch wenn man (weiteren) Teams beitritt?
    'own_kept', v_used,
    'companies', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id,
               'name', public.nexora_company_name(c.id),
               'primary', c.id = c.owner_id,
               'role', case when c.owner_id = uid then 'owner' else 'member' end)
             order by (c.owner_id = uid) desc, (c.id = c.owner_id) desc, c.created_at)
        from public.companies c
       where c.id in (select x.id from public.companies x where x.owner_id = uid and (x.id <> uid or v_own)
                      union
                      select m.company_id from public.team_members m where m.member_id = uid)), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.my_companies() from public, anon;
grant execute on function public.my_companies() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Beitreten: schon im Team → already_member (ein neuer Code bleibt unbenutzt; auch der schon
--    benutzte eigene Code meldet already_member statt „unbekannt“)
-- ---------------------------------------------------------------------------
create or replace function public.team_join(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  inv public.team_invites;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = 'PT401'; end if;
  select * into inv from public.team_invites where code = upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')) for update;
  if not found then raise exception 'invite_invalid' using errcode = 'PT404'; end if;
  if exists (select 1 from public.team_members m where m.member_id = uid and m.company_id = inv.company_id) then
    raise exception 'already_member' using errcode = 'PT409';
  end if;
  if inv.accepted_by is not null or (inv.expires_at is not null and inv.expires_at < now()) then
    raise exception 'invite_invalid' using errcode = 'PT404';
  end if;
  if inv.owner_id = uid then raise exception 'invite_own' using errcode = 'PT409'; end if;
  insert into public.team_members (member_id, owner_id, company_id, role) values (uid, inv.owner_id, inv.company_id, inv.role)
  on conflict (member_id, company_id) do nothing;
  update public.team_invites set accepted_by = uid, accepted_at = now() where code = inv.code;
  return jsonb_build_object('owner_id', inv.company_id, 'company_id', inv.company_id,
                            'owner_name', public.nexora_company_name(inv.company_id), 'role', inv.role);
end;
$$;
revoke all on function public.team_join(text) from public, anon;
grant execute on function public.team_join(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Kosten-Übersicht: Person zählt zur Firma ihrer Standard-Firma (wie die App ohne Auswahl)
-- ---------------------------------------------------------------------------
create or replace function kosten.inhaber(p_user uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  return coalesce(
    (select c.owner_id from public.companies c where c.id = public.nexora_default_company(p_user)),
    p_user);
exception when undefined_table or undefined_function then
  return p_user;
end;
$$;
revoke all on function kosten.inhaber(uuid) from public, anon, authenticated;

-- Hinweise (Stand jetzt – bei einem zweiten Lauf zählen auch Leute, die inzwischen dazukamen)
do $$
declare
  n_shown integer;
  n_default integer;
begin
  select count(distinct m.member_id) into n_shown
    from public.team_members m
   where not public.nexora_own_company_first(m.member_id)
     and public.nexora_own_company_shown(m.member_id);
  -- bisher: wer in einem Team ist, hatte immer das erste Team als Standard-Firma
  select count(distinct m.member_id) into n_default
    from public.team_members m
   where public.nexora_own_company_first(m.member_id);
  raise notice 'Mehrere Teams: derzeit % Teammitglied(er) mit genutzter eigener Firma (eigene Einträge oder bezahltes Abo) – sie sehen sie unter Firmen; Standard-Firma bleibt das Team.', n_shown;
  raise notice 'Mehrere Teams: derzeit % Person(en) mit eigenem Team oder weiteren Firmen auch in einem fremden Team – ohne Auswahl öffnet die eigene Firma (vor diesem Skript: das fremde Team).', n_default;
end $$;

commit;

notify pgrst, 'reload schema';
