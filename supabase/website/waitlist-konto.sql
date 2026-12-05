-- Lunaxora: Warteliste mit LUNAXORA-Konto (lunaxora.de, ab 5. Dezember 2026)
--
-- Läuft im WARTELISTEN-Projekt der Website (foqjsghohiykixqtruwq), NICHT im Projekt der App.
-- Einmalig im Supabase-Dashboard dieses Projekts: SQL Editor -> New query -> diesen kompletten
-- Inhalt einfügen -> Run. Vorher muss supabase/website/waitlist.sql gelaufen sein (Tabellen und die
-- Funktionen waitlist_confirm/waitlist_leave, die hier wiederverwendet werden). Zweimal ausführen
-- schadet nicht.
--
-- So funktioniert es:
-- * Auf lunaxora.de trägt man sich jetzt mit seinem LUNAXORA-Konto ein (dasselbe Konto wie in der
--   App). Die Server-Funktion "waitlist" prüft das Zugangstoken beim Auth-Server der App und gibt
--   hier nur die E-Mail-Adresse des Kontos weiter. Die ist über den Code bei der Registrierung schon
--   bestätigt – deshalb steht man sofort auf der Warteliste (kein Double-Opt-in per E-Mail mehr).
-- * waitlist_account_status(email): Steht die Adresse auf der Liste? 'none' | 'pending' | 'confirmed',
--   Platz, Pro-Platz, freie Pro-Plätze. Abgelaufene Anmeldungen (über 30 Tage unbestätigt) = 'none'.
-- * waitlist_account_join(email, token, consent): eintragen und sofort bestätigen. Die Platzvergabe
--   macht waitlist_confirm – also dieselbe Sperre auf waitlist_counter und dieselbe Zählung der
--   Pro-Plätze wie beim Link "Platz bestätigen". Ein alter, unbestätigter Eintrag (Anmeldung ohne
--   Konto) wird dabei bestätigt und behält seinen Schlüssel (alte Austragen-Links gehen weiter); ein
--   bestätigter bleibt, wie er ist. o_mail = Willkommens-E-Mail schicken: nur bei neuem Platz und
--   unter der Bremse für alle (höchstens 120 E-Mails pro Stunde, wie in waitlist.sql).
-- * waitlist_account_leave(email): austragen wie der Link "Austragen" (waitlist_leave): Eintrag weg,
--   Pro-Platz wieder frei; war es der zuletzt vergebene Platz, wird auch die Nummer wieder frei.
-- * Eintragen ohne Konto (waitlist_join, waitlist_mail_failed) nutzt die Server-Funktion nicht mehr;
--   die Funktionen bleiben trotzdem stehen. Links aus älteren E-Mails (Bestätigen, Austragen) gehen
--   weiter.
-- * Nur die Server-Funktion (service_role) darf die Funktionen aufrufen, Besucher und App-Nutzer nicht.
--
-- Nützliche Abfragen (SQL Editor des Wartelisten-Projekts):
--   Ist alles da?
--     select proname from pg_proc where proname like 'waitlist_account_%' order by 1;
--   Wer hat sich mit Konto eingetragen?
--     select place, email, bonus, confirmed_at from public.waitlist where consent like 'konto-%' order by place;
--   Wie viele stehen drauf (mit Konto / insgesamt)?
--     select count(*) filter (where consent like 'konto-%') as mit_konto, count(*) as alle
--     from public.waitlist where status = 'confirmed';

-- waitlist.sql muss vorher gelaufen sein
do $$
begin
  if to_regclass('public.waitlist') is null
     or to_regclass('public.waitlist_counter') is null
     or to_regprocedure('public.waitlist_confirm(text)') is null
     or to_regprocedure('public.waitlist_leave(text)') is null
     or to_regprocedure('public.waitlist_cleanup()') is null then
    raise exception 'Zuerst supabase/website/waitlist.sql in diesem Projekt ausführen (Tabellen und Funktionen der Warteliste fehlen).';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Funktionen (nur für die Server-Funktion "waitlist")
-- ---------------------------------------------------------------------------

-- Stand für das eigene Konto: o_status 'none' | 'pending' | 'confirmed', Platz und Pro-Platz,
-- dazu Pro-Plätze insgesamt und noch frei (wie waitlist_stats). Liest nur, ändert nichts.
drop function if exists public.waitlist_account_status(text);
create or replace function public.waitlist_account_status(p_email text)
returns table (o_status text, o_place integer, o_bonus boolean, o_slots integer, o_bonus_left integer)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(w.status, 'none'),
         w.place,
         coalesce(w.bonus, false),
         c.bonus_slots,
         greatest(c.bonus_slots - (select count(*) from public.waitlist x where x.status = 'confirmed')::integer, 0)
  from public.waitlist_counter c
  left join public.waitlist w
    on w.email = lower(trim(p_email))
   -- abgelaufene Anmeldungen (über 30 Tage unbestätigt) zählen nicht mehr, auch wenn noch nicht aufgeräumt
   and (w.status = 'confirmed' or coalesce(w.mail_sent_at, w.created_at) >= now() - interval '30 days')
  where c.id;
$$;

-- Eintragen mit Konto: legt die Adresse an (oder findet sie) und bestätigt sofort.
-- Keine Zeile = ging nicht (sollte nicht vorkommen). o_new = false, wenn schon vorher bestätigt.
-- o_token: Schlüssel des Eintrags (für den Austragen-Link in der Willkommens-E-Mail).
drop function if exists public.waitlist_account_join(text, text, text);
create or replace function public.waitlist_account_join(p_email text, p_token text, p_consent text)
returns table (o_place integer, o_bonus boolean, o_new boolean, o_slots integer, o_token text, o_mail boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(p_email));
  v_token text;
  v_status text;
  c record;
  v_mail boolean := false;
begin
  -- zuerst aufräumen: eine abgelaufene Anmeldung (über 30 Tage unbestätigt) würde sonst erst in
  -- waitlist_confirm gelöscht – dann fände die Bestätigung keinen Eintrag mehr
  perform public.waitlist_cleanup();

  insert into public.waitlist (email, token, consent)
  values (v_email, p_token, p_consent)
  on conflict (email) do nothing;

  -- Eintrag sperren – gleiche Reihenfolge wie in waitlist_confirm und waitlist_leave (erst der
  -- Eintrag, dann der Zähler), so können sich gleichzeitige Aufrufe nicht gegenseitig blockieren
  select w.token, w.status into v_token, v_status
  from public.waitlist w where w.email = v_email
  for update;
  if not found then
    return;
  end if;

  -- unbestätigte Anmeldung (ohne Konto): Nachweis ist ab jetzt das Konto
  if v_status = 'pending' then
    update public.waitlist w set consent = p_consent where w.email = v_email;
  end if;

  -- Platz vergeben wie beim Link "Platz bestätigen": Sperre auf dem Zähler, nächste Nummer,
  -- Pro-Platz, wenn weniger als bonus_slots Bestätigte davor. Schon bestätigt = unverändert.
  select * into c from public.waitlist_confirm(v_token);
  if not found then
    return;
  end if;

  -- Willkommens-E-Mail nur bei neuem Platz und unter der Bremse für alle (120 E-Mails pro Stunde);
  -- die E-Mail zählt dann selbst bei der Bremse mit
  if c.o_new and (select count(*) from public.waitlist w where w.mail_sent_at > now() - interval '1 hour') < 120 then
    update public.waitlist w
    set mail_sent_at = now(), mails_sent = w.mails_sent + 1
    where w.email = v_email;
    v_mail := true;
  end if;

  return query select c.o_place, c.o_bonus, c.o_new, c.o_slots, v_token, v_mail;
end;
$$;

-- Austragen mit Konto: wie der Link "Austragen" (waitlist_leave). true = es gab den Eintrag.
drop function if exists public.waitlist_account_leave(text);
create or replace function public.waitlist_account_leave(p_email text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
begin
  select w.token into v_token from public.waitlist w where w.email = lower(trim(p_email));
  if v_token is null then
    return false;
  end if;
  -- Eintrag löschen; war es der zuletzt vergebene Platz (und noch nichts freigeschaltet), wird die
  -- Nummer wieder frei – genau wie beim Link in der E-Mail
  return public.waitlist_leave(v_token);
end;
$$;

revoke all on function public.waitlist_account_status(text) from public, anon, authenticated;
revoke all on function public.waitlist_account_join(text, text, text) from public, anon, authenticated;
revoke all on function public.waitlist_account_leave(text) from public, anon, authenticated;
grant execute on function public.waitlist_account_status(text) to service_role;
grant execute on function public.waitlist_account_join(text, text, text) to service_role;
grant execute on function public.waitlist_account_leave(text) to service_role;

-- Schnittstelle (PostgREST) sofort neu laden, damit die Server-Funktion die neuen Funktionen findet
notify pgrst, 'reload schema';
