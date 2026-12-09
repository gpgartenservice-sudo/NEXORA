-- Lunaxora: TikTok/Instagram und Google Ads je Firma (Konten pro Firma, 8.12.2026)
--
-- Einmalig im Supabase-Dashboard (App-Projekt) ausführen: SQL Editor -> New query ->
-- diesen kompletten Inhalt einfügen -> Run. Darf mehrfach laufen.
-- Voraussetzung: alle bisherigen Skripte (bis 20261221090000_missbrauch.sql), vor allem
-- 20261108090000_social_accounts.sql, 20261127090000_mehrere_firmen.sql, 20261128090000_teams.sql und
-- 20261215090000_werbung_google_ads.sql.
-- Reihenfolge (supabase/README.md): ZUERST die Funktionen "social", "ads" und "account" neu einspielen,
-- DANN dieses Skript. Die neuen Funktionen laufen auch noch mit der alten Datenbank.
--
-- Bisher gehörten verbundene TikTok-/Instagram-Konten und das Google-Ads-Konto der Person
-- (user_id = Konto). Jetzt hat jede Firma (public.companies) ihre eigenen Verbindungen:
--   * user_id heißt weiter so, bedeutet ab jetzt aber die Firma (companies.id) – wie bei social_posts.
--     Neue Zeilen gehören der gerade offenen Firma (Default nexora_workspace(), Header x-lunaxora-company).
--   * Je Firma ein TikTok-, ein Instagram- und ein Google-Ads-Konto (unique (user_id, platform) bzw.
--     (user_id, provider) bleiben – sie gelten jetzt je Firma).
--   * Bisherige Verbindungen bleiben, wo sie sind: die erste Firma hat dieselbe ID wie das Konto,
--     nichts wird verschoben. Reine Teammitglieder (nur in fremden Teams, ohne eigenes Team und ohne
--     weitere Firma) behalten ihre alten Verbindungen in ihrer verborgenen ersten Firma – so entschieden;
--     das Skript meldet nur, wie viele das sind.
--   * Team: Recht „Social Media“ (Bereich social). „ansehen“ = Zahlen sehen; „bearbeiten“ = verbinden,
--     neu verbinden, aktualisieren, Videos Ideen zuordnen, trennen, Werbekonto wählen. Inhaber und
--     Mitgründer dürfen immer. Werbung (Google Ads) folgt demselben Recht.
--     Lesen prüfen die Regeln (RLS), Schreiben der Trigger nexora_guard_write('social')
--     (Fehler role_forbidden:social, Code PT403) – auch für die Server-Funktionen, die mit dem
--     Zugang der Person arbeiten.
--   * Videos lassen sich nur Ideen (social_posts) DERSELBEN Firma zuordnen – auch in weiteren Firmen.
--   * Konto löschen löscht weiterhin alles mit (Konto -> Firmen -> Verbindungen); eine weitere Firma
--     löschen löscht ihre Verbindungen.
--   * social_account_shared(id) / ads_account_shared(id): Ist dasselbe TikTok-/Instagram-Konto bzw.
--     dasselbe Google-Ads-Werbekonto noch in einer anderen Firma verbunden? Dann darf die Funktion beim
--     Trennen den Zugang beim Anbieter NICHT widerrufen (sonst wäre die andere Firma auch getrennt).
--     Antwortet nur für Verbindungen der gerade offenen Firma und nur mit Recht „bearbeiten“, sonst false.
--   * Die Zugangsdaten (token_data) bleiben von den Server-Funktionen verschlüsselt.
--
-- Prüfen:
--   select conrelid::regclass, conname from pg_constraint
--    where conname in ('social_accounts_company_fkey', 'social_account_stats_company_fkey',
--                      'social_videos_company_fkey', 'ads_accounts_company_fkey',
--                      'ads_campaigns_company_fkey', 'ads_campaign_stats_company_fkey');      -- 6 Zeilen
--   select tablename, policyname, qual, with_check from pg_policies
--    where schemaname = 'public' and tablename in ('social_accounts', 'social_account_stats', 'social_videos',
--                                                   'ads_accounts', 'ads_campaigns', 'ads_campaign_stats')
--    order by 1, 2;                                    -- 24 Zeilen, alle „…_company“, kein auth.uid() mehr
--   select tgrelid::regclass from pg_trigger where tgname = 'nexora_guard_write'
--    and tgrelid::regclass::text in ('social_accounts', 'social_account_stats', 'social_videos',
--                                    'ads_accounts', 'ads_campaigns', 'ads_campaign_stats');   -- 6 Zeilen
--
-- Läuft als eine Transaktion: Klappt etwas nicht, bleibt alles wie vorher.

begin;

-- Ohne Firmen, Rechte und die sechs Tabellen geht es nicht
do $check$
begin
  if to_regclass('public.companies') is null or to_regprocedure('public.nexora_workspace()') is null then
    raise exception 'Bitte zuerst 20261127090000_mehrere_firmen.sql ausführen (companies / nexora_workspace fehlt).';
  end if;
  if to_regprocedure('public.nexora_may(text, text)') is null or to_regprocedure('public.nexora_guard_write()') is null then
    raise exception 'Bitte zuerst 20261128090000_teams.sql ausführen (nexora_may / nexora_guard_write fehlt).';
  end if;
  if to_regclass('public.social_accounts') is null or to_regclass('public.social_account_stats') is null
     or to_regclass('public.social_videos') is null then
    raise exception 'Bitte zuerst 20261108090000_social_accounts.sql ausführen (social_accounts fehlt).';
  end if;
  if to_regclass('public.ads_accounts') is null or to_regclass('public.ads_campaigns') is null
     or to_regclass('public.ads_campaign_stats') is null then
    raise exception 'Bitte zuerst 20261215090000_werbung_google_ads.sql ausführen (ads_accounts fehlt).';
  end if;
end
$check$;

-- ---------------------------------------------------------------------------
-- 1. Sicherheitsnetz: zu jeder user_id gibt es eine Firma (erste Firma = Konto-ID).
--    Normalerweise gibt es nichts zu tun (jedes Konto hat seit mehrere_firmen seine erste Firma).
-- ---------------------------------------------------------------------------
insert into public.companies (id, owner_id)
select u.id, u.id from auth.users u
 where exists (select 1 from public.social_accounts t where t.user_id = u.id)
    or exists (select 1 from public.social_account_stats t where t.user_id = u.id)
    or exists (select 1 from public.social_videos t where t.user_id = u.id)
    or exists (select 1 from public.ads_accounts t where t.user_id = u.id)
    or exists (select 1 from public.ads_campaigns t where t.user_id = u.id)
    or exists (select 1 from public.ads_campaign_stats t where t.user_id = u.id)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Verbindungen gehören zur Firma, nicht mehr direkt zum Konto
--    (Fremdschlüssel user_id -> companies; Konto löschen löscht weiterhin alles mit,
--    neue Zeilen gehören der gerade offenen Firma)
-- ---------------------------------------------------------------------------
do $$
declare
  tabs text[] := array[
    'social_accounts', 'social_account_stats', 'social_videos',
    'ads_accounts', 'ads_campaigns', 'ads_campaign_stats'];
  t text;
  r record;
begin
  foreach t in array tabs loop
    for r in
      select c.conname
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
       where c.conrelid = ('public.' || t)::regclass and c.contype = 'f'
         and c.confrelid = 'auth.users'::regclass and a.attname = 'user_id'
    loop
      execute format('alter table public.%I drop constraint %I', t, r.conname);
    end loop;
    if not exists (select 1 from pg_constraint where conrelid = ('public.' || t)::regclass and conname = t || '_company_fkey') then
      execute format('alter table public.%I add constraint %I foreign key (user_id) references public.companies (id) on delete cascade',
                     t, t || '_company_fkey');
    end if;
    execute format('alter table public.%I alter column user_id set default public.nexora_workspace()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Zugriff: nur die gerade offene Firma. Lesen zusätzlich mit Recht „Social Media“ (ansehen);
--    Schreiben prüft der Trigger in Abschnitt 4 (bearbeiten). user_id = Firma steht in JEDER Regel,
--    denn nexora_may_in sagt für Personen ohne Rolle in der Firma immer ja.
-- ---------------------------------------------------------------------------

-- alte Regeln (je Person über auth.uid())
drop policy if exists "social_accounts_select_own" on public.social_accounts;
drop policy if exists "social_accounts_insert_own" on public.social_accounts;
drop policy if exists "social_accounts_update_own" on public.social_accounts;
drop policy if exists "social_accounts_delete_own" on public.social_accounts;
drop policy if exists "social_account_stats_select_own" on public.social_account_stats;
drop policy if exists "social_account_stats_insert_own" on public.social_account_stats;
drop policy if exists "social_account_stats_update_own" on public.social_account_stats;
drop policy if exists "social_account_stats_delete_own" on public.social_account_stats;
drop policy if exists "social_videos_select_own" on public.social_videos;
drop policy if exists "social_videos_insert_own" on public.social_videos;
drop policy if exists "social_videos_update_own" on public.social_videos;
drop policy if exists "social_videos_delete_own" on public.social_videos;
drop policy if exists "ads_accounts_select_own" on public.ads_accounts;
drop policy if exists "ads_accounts_insert_own" on public.ads_accounts;
drop policy if exists "ads_accounts_update_own" on public.ads_accounts;
drop policy if exists "ads_accounts_delete_own" on public.ads_accounts;
drop policy if exists "ads_campaigns_select_own" on public.ads_campaigns;
drop policy if exists "ads_campaigns_insert_own" on public.ads_campaigns;
drop policy if exists "ads_campaigns_update_own" on public.ads_campaigns;
drop policy if exists "ads_campaigns_delete_own" on public.ads_campaigns;
drop policy if exists "ads_campaign_stats_select_own" on public.ads_campaign_stats;
drop policy if exists "ads_campaign_stats_insert_own" on public.ads_campaign_stats;
drop policy if exists "ads_campaign_stats_update_own" on public.ads_campaign_stats;
drop policy if exists "ads_campaign_stats_delete_own" on public.ads_campaign_stats;

-- Sicherheitsnetz: Gäbe es auf diesen Tabellen noch weitere Regeln (z. B. früher von Hand angelegt),
-- würden sie mit den neuen ODER-verknüpft und ließen den alten Zugriff offen. Deshalb alle übrigen
-- entfernen (mit Meldung); die neuen „…_company“-Regeln entstehen gleich danach.
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
     where schemaname = 'public'
       and tablename in ('social_accounts', 'social_account_stats', 'social_videos',
                         'ads_accounts', 'ads_campaigns', 'ads_campaign_stats')
       and policyname not like '%\_company'
  loop
    raise notice 'Zusätzliche Regel % auf % entfernt (Konten pro Firma)', r.policyname, r.tablename;
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Verbundene TikTok-/Instagram-Konten
drop policy if exists "social_accounts_select_company" on public.social_accounts;
create policy "social_accounts_select_company" on public.social_accounts
  for select to authenticated
  using (user_id = (select public.nexora_workspace()) and (select public.nexora_may('social', 'read')));
drop policy if exists "social_accounts_insert_company" on public.social_accounts;
create policy "social_accounts_insert_company" on public.social_accounts
  for insert to authenticated
  with check (user_id = (select public.nexora_workspace()));
drop policy if exists "social_accounts_update_company" on public.social_accounts;
create policy "social_accounts_update_company" on public.social_accounts
  for update to authenticated
  using (user_id = (select public.nexora_workspace()))
  with check (user_id = (select public.nexora_workspace()));
drop policy if exists "social_accounts_delete_company" on public.social_accounts;
create policy "social_accounts_delete_company" on public.social_accounts
  for delete to authenticated
  using (user_id = (select public.nexora_workspace()));

-- Follower-Verlauf: nur zu Konten derselben Firma
drop policy if exists "social_account_stats_select_company" on public.social_account_stats;
create policy "social_account_stats_select_company" on public.social_account_stats
  for select to authenticated
  using (user_id = (select public.nexora_workspace()) and (select public.nexora_may('social', 'read')));
drop policy if exists "social_account_stats_insert_company" on public.social_account_stats;
create policy "social_account_stats_insert_company" on public.social_account_stats
  for insert to authenticated
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.social_accounts a where a.id = account_id and a.user_id = (select public.nexora_workspace()))
  );
drop policy if exists "social_account_stats_update_company" on public.social_account_stats;
create policy "social_account_stats_update_company" on public.social_account_stats
  for update to authenticated
  using (user_id = (select public.nexora_workspace()))
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.social_accounts a where a.id = account_id and a.user_id = (select public.nexora_workspace()))
  );
drop policy if exists "social_account_stats_delete_company" on public.social_account_stats;
create policy "social_account_stats_delete_company" on public.social_account_stats
  for delete to authenticated
  using (user_id = (select public.nexora_workspace()));

-- Videos/Posts: nur zu Konten und Ideen (social_posts) derselben Firma
drop policy if exists "social_videos_select_company" on public.social_videos;
create policy "social_videos_select_company" on public.social_videos
  for select to authenticated
  using (user_id = (select public.nexora_workspace()) and (select public.nexora_may('social', 'read')));
drop policy if exists "social_videos_insert_company" on public.social_videos;
create policy "social_videos_insert_company" on public.social_videos
  for insert to authenticated
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.social_accounts a where a.id = account_id and a.user_id = (select public.nexora_workspace()))
    and (post_id is null or exists (select 1 from public.social_posts p where p.id = post_id and p.user_id = (select public.nexora_workspace())))
  );
drop policy if exists "social_videos_update_company" on public.social_videos;
create policy "social_videos_update_company" on public.social_videos
  for update to authenticated
  using (user_id = (select public.nexora_workspace()))
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.social_accounts a where a.id = account_id and a.user_id = (select public.nexora_workspace()))
    and (post_id is null or exists (select 1 from public.social_posts p where p.id = post_id and p.user_id = (select public.nexora_workspace())))
  );
drop policy if exists "social_videos_delete_company" on public.social_videos;
create policy "social_videos_delete_company" on public.social_videos
  for delete to authenticated
  using (user_id = (select public.nexora_workspace()));

-- Google-Ads-Werbekonto
drop policy if exists "ads_accounts_select_company" on public.ads_accounts;
create policy "ads_accounts_select_company" on public.ads_accounts
  for select to authenticated
  using (user_id = (select public.nexora_workspace()) and (select public.nexora_may('social', 'read')));
drop policy if exists "ads_accounts_insert_company" on public.ads_accounts;
create policy "ads_accounts_insert_company" on public.ads_accounts
  for insert to authenticated
  with check (user_id = (select public.nexora_workspace()));
drop policy if exists "ads_accounts_update_company" on public.ads_accounts;
create policy "ads_accounts_update_company" on public.ads_accounts
  for update to authenticated
  using (user_id = (select public.nexora_workspace()))
  with check (user_id = (select public.nexora_workspace()));
drop policy if exists "ads_accounts_delete_company" on public.ads_accounts;
create policy "ads_accounts_delete_company" on public.ads_accounts
  for delete to authenticated
  using (user_id = (select public.nexora_workspace()));

-- Kampagnen und Zahlen: nur zu Werbekonten derselben Firma
drop policy if exists "ads_campaigns_select_company" on public.ads_campaigns;
create policy "ads_campaigns_select_company" on public.ads_campaigns
  for select to authenticated
  using (user_id = (select public.nexora_workspace()) and (select public.nexora_may('social', 'read')));
drop policy if exists "ads_campaigns_insert_company" on public.ads_campaigns;
create policy "ads_campaigns_insert_company" on public.ads_campaigns
  for insert to authenticated
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.ads_accounts a where a.id = account_id and a.user_id = (select public.nexora_workspace()))
  );
drop policy if exists "ads_campaigns_update_company" on public.ads_campaigns;
create policy "ads_campaigns_update_company" on public.ads_campaigns
  for update to authenticated
  using (user_id = (select public.nexora_workspace()))
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.ads_accounts a where a.id = account_id and a.user_id = (select public.nexora_workspace()))
  );
drop policy if exists "ads_campaigns_delete_company" on public.ads_campaigns;
create policy "ads_campaigns_delete_company" on public.ads_campaigns
  for delete to authenticated
  using (user_id = (select public.nexora_workspace()));

drop policy if exists "ads_campaign_stats_select_company" on public.ads_campaign_stats;
create policy "ads_campaign_stats_select_company" on public.ads_campaign_stats
  for select to authenticated
  using (user_id = (select public.nexora_workspace()) and (select public.nexora_may('social', 'read')));
drop policy if exists "ads_campaign_stats_insert_company" on public.ads_campaign_stats;
create policy "ads_campaign_stats_insert_company" on public.ads_campaign_stats
  for insert to authenticated
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.ads_accounts a where a.id = account_id and a.user_id = (select public.nexora_workspace()))
  );
drop policy if exists "ads_campaign_stats_update_company" on public.ads_campaign_stats;
create policy "ads_campaign_stats_update_company" on public.ads_campaign_stats
  for update to authenticated
  using (user_id = (select public.nexora_workspace()))
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.ads_accounts a where a.id = account_id and a.user_id = (select public.nexora_workspace()))
  );
drop policy if exists "ads_campaign_stats_delete_company" on public.ads_campaign_stats;
create policy "ads_campaign_stats_delete_company" on public.ads_campaign_stats
  for delete to authenticated
  using (user_id = (select public.nexora_workspace()));

-- ---------------------------------------------------------------------------
-- 4. Schreiben nur mit Recht „Social Media: bearbeiten“ (klare Fehlermeldung role_forbidden:social,
--    PT403, statt stillem „nichts gespeichert“). Maßgeblich ist die Firma der Zeile.
-- ---------------------------------------------------------------------------
do $$
declare
  tabs text[] := array[
    'social_accounts', 'social_account_stats', 'social_videos',
    'ads_accounts', 'ads_campaigns', 'ads_campaign_stats'];
  t text;
begin
  foreach t in array tabs loop
    execute format('drop trigger if exists nexora_guard_write on public.%I', t);
    execute format('create trigger nexora_guard_write before insert or update or delete on public.%I
                      for each row execute function public.nexora_guard_write(%L)', t, 'social');
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Ist dieselbe Verbindung noch in einer anderen Firma? (für die Funktionen "social" und "ads"
--    vor dem Widerrufen beim Anbieter). Nur für Verbindungen der gerade offenen Firma und nur mit
--    Recht „bearbeiten“ – sonst immer false (verrät nichts über fremde Firmen).
-- ---------------------------------------------------------------------------
create or replace function public.social_account_shared(p_account uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  a public.social_accounts;
begin
  select * into a from public.social_accounts where id = p_account;
  if not found or a.user_id is distinct from public.nexora_workspace()
     or not coalesce(public.nexora_may('social', 'write'), false) then
    return false;
  end if;
  return exists (select 1 from public.social_accounts o
                  where o.id <> a.id and o.platform = a.platform and o.external_id = a.external_id);
end;
$$;

-- Google zieht beim Widerrufen den ganzen Zugang der Google-Anmeldung zurück (alle Tokens dieser
-- Anmeldung für Lunaxora) – nicht nur den einen Token. Deshalb zählt nicht nur dasselbe Werbekonto
-- (customer_id), sondern jede Verbindung, hinter der dieselbe Google-Anmeldung stecken kann: Die Liste
-- choices (alle Werbekonten, die die Anmeldung erreicht; bleibt nach der Auswahl stehen) überschneidet
-- sich oder ein Verwaltungskonto (login) ist gleich. Gilt auch, solange noch kein Werbekonto gewählt
-- ist (status 'choose'). Lieber einmal zu oft „geteilt“ (dann bleibt nur ein ungenutzter Zugang bei
-- Google stehen – der Token ist in Lunaxora trotzdem gelöscht) als die andere Firma mit zu trennen.
create or replace function public.ads_account_shared(p_account uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  a public.ads_accounts;
  ids text[];
begin
  select * into a from public.ads_accounts where id = p_account;
  if not found or a.user_id is distinct from public.nexora_workspace()
     or not coalesce(public.nexora_may('social', 'write'), false) then
    return false;
  end if;
  -- alle Kunden-IDs dieser Verbindung: gewähltes Konto, Verwaltungskonto, Auswahl (id und login)
  select coalesce(array_agg(distinct s.x), '{}') into ids
    from (select a.customer_id as x
          union all select a.login_customer_id
          union all select e->>'id' from jsonb_array_elements(coalesce(a.choices, '[]'::jsonb)) e
          union all select e->>'login' from jsonb_array_elements(coalesce(a.choices, '[]'::jsonb)) e) s
   where s.x is not null;
  if cardinality(ids) = 0 then
    return false;
  end if;
  return exists (
    select 1 from public.ads_accounts o
     where o.id <> a.id and o.provider = a.provider
       and (o.customer_id = any (ids) or o.login_customer_id = any (ids)
            or exists (select 1 from jsonb_array_elements(coalesce(o.choices, '[]'::jsonb)) e
                        where e->>'id' = any (ids) or e->>'login' = any (ids))));
end;
$$;

revoke all on function public.social_account_shared(uuid) from public, anon;
revoke all on function public.ads_account_shared(uuid) from public, anon;
grant execute on function public.social_account_shared(uuid) to authenticated;
grant execute on function public.ads_account_shared(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Nur zur Info: alte Verbindungen reiner Teammitglieder (Mitglied in einem fremden Team, kein
--    eigenes Team, keine weitere Firma). Sie bleiben in deren verborgener erster Firma (so entschieden)
--    und sind in der Firma des Teams nicht zu sehen. Gleiche Regel wie my_companies().
-- ---------------------------------------------------------------------------
do $info$
declare
  n_social integer;
  n_ads integer;
begin
  select count(*) into n_social
    from public.social_accounts s
   where exists (select 1 from public.team_members m where m.member_id = s.user_id)
     and not exists (select 1 from public.team_members m where m.company_id = s.user_id)
     and not exists (select 1 from public.companies x where x.owner_id = s.user_id and x.id <> s.user_id);
  select count(*) into n_ads
    from public.ads_accounts s
   where exists (select 1 from public.team_members m where m.member_id = s.user_id)
     and not exists (select 1 from public.team_members m where m.company_id = s.user_id)
     and not exists (select 1 from public.companies x where x.owner_id = s.user_id and x.id <> s.user_id);
  raise notice 'Konten pro Firma: % TikTok-/Instagram-Verbindung(en) und % Google-Ads-Verbindung(en) reiner Teammitglieder bleiben in deren verborgener erster Firma (nur zur Info).',
               n_social, n_ads;
end
$info$;

commit;

notify pgrst, 'reload schema';
