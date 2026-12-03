-- Lunaxora Warteliste: Korrektur „Noch X Plätze frei“ (3. Dezember 2026)
--
-- Vorher: Die freien Pro-Plätze wurden aus dem Zähler waitlist_counter.last_place berechnet
-- (20 − last_place). Wird ein bestätigter Eintrag direkt in der Tabelle gelöscht (z. B. ein Test),
-- bleibt der Zähler stehen und der Platz gilt weiter als vergeben.
-- Jetzt: freie Pro-Plätze = 20 − bestätigte Einträge, gezählt direkt in public.waitlist.
-- Pro bekommt, wer beim Bestätigen weniger als 20 Bestätigte vor sich hat. So gibt es nie mehr
-- als 20 Pro-Plätze, und keine Platznummer kommt doppelt vor.
--
-- Ausführen: Supabase-Dashboard des Wartelisten-Projekts (foqjsghohiykixqtruwq) -> SQL Editor ->
-- New query -> diesen kompletten Inhalt einfügen -> Run. Löscht keine Einträge. Zweimal ausführen
-- schadet nicht. Dieselben Änderungen stehen in waitlist.sql. Die Server-Funktion „waitlist“
-- muss nicht neu hochgeladen werden.
--
-- Vorher ansehen (ändert nichts):
--   select (select last_place from public.waitlist_counter) as zaehler,
--          (select max(place) from public.waitlist) as hoechster_platz,
--          (select count(*) from public.waitlist where status = 'confirmed') as bestaetigt,
--          (select count(*) from public.waitlist where status = 'pending') as unbestaetigt;

begin;

-- Zähler auf die höchste vergebene Platznummer setzen. Er liegt zu hoch, wenn ein bestätigter
-- Eintrag direkt in der Tabelle gelöscht wurde (z. B. ein Test); dann bekäme der Nächste eine
-- Nummer mit Lücke. Doppelt vergeben wird dabei nichts: es geht nie unter die höchste Nummer.
update public.waitlist_counter c
set last_place = coalesce((select max(w.place) from public.waitlist w), 0)
where c.id and c.last_place is distinct from coalesce((select max(w.place) from public.waitlist w), 0);

-- Eintragen: legt die Adresse an (oder findet sie) und sagt, welche E-Mail raus soll.
-- o_action: 'confirm' (Bestätigungs-E-Mail schicken), 'already' (ist schon bestätigt –
-- Erinnerung mit Platz schicken), 'throttled' (vor Kurzem schon gemailt – nichts tun),
-- 'ip_limit' (zu viele Anmeldungen von diesem Anschluss), 'busy' (zu viele insgesamt).
-- o_bonus_left / o_slots: freie Pro-Plätze / Pro-Plätze insgesamt (für den Text der E-Mail).
create or replace function public.waitlist_join(p_email text, p_token text, p_consent text, p_ip_hash text default null)
returns table (o_action text, o_token text, o_place integer, o_bonus boolean, o_bonus_left integer, o_slots integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(p_email));
  r public.waitlist%rowtype;
  v_left integer;
  v_slots integer;
begin
  perform public.waitlist_cleanup();

  -- freie Pro-Plätze: Pro-Plätze minus bestätigte Einträge (nie unter 0)
  select greatest(c.bonus_slots - (select count(*) from public.waitlist w where w.status = 'confirmed')::integer, 0),
         c.bonus_slots
  into v_left, v_slots
  from public.waitlist_counter c where c.id;

  -- Bremse für alle zusammen: höchstens 120 E-Mails pro Stunde
  if (select count(*) from public.waitlist w where w.mail_sent_at > now() - interval '1 hour') >= 120 then
    return query select 'busy'::text, null::text, null::integer, null::boolean, v_left, v_slots;
    return;
  end if;

  -- Bremse je Anschluss: höchstens 5 E-Mails pro Stunde
  if p_ip_hash is not null
     and (select count(*) from public.waitlist_hits h
          where h.ip_hash = p_ip_hash and h.at > now() - interval '1 hour') >= 5 then
    return query select 'ip_limit'::text, null::text, null::integer, null::boolean, v_left, v_slots;
    return;
  end if;

  insert into public.waitlist (email, token, consent)
  values (v_email, p_token, p_consent)
  on conflict (email) do nothing;

  select * into r from public.waitlist w where w.email = v_email for update;

  -- Bremse je Adresse: höchstens alle 10 Minuten eine E-Mail, insgesamt höchstens 6
  if r.mail_sent_at is not null and (r.mail_sent_at > now() - interval '10 minutes' or r.mails_sent >= 6) then
    return query select 'throttled'::text, null::text, null::integer, null::boolean, v_left, v_slots;
    return;
  end if;

  update public.waitlist w
  set mail_sent_at = now(),
      mails_sent = w.mails_sent + 1,
      consent = case when w.status = 'pending' then p_consent else w.consent end
  where w.id = r.id;

  if p_ip_hash is not null then
    insert into public.waitlist_hits (ip_hash) values (p_ip_hash);
  end if;

  return query select
    case when r.status = 'confirmed' then 'already' else 'confirm' end,
    r.token, r.place, r.bonus, v_left, v_slots;
end;
$$;

-- Bestätigen: vergibt den nächsten Platz.
-- Keine Zeile = Link ungültig/abgelaufen. o_new = false, wenn schon vorher bestätigt.
-- o_slots: Pro-Plätze insgesamt (für den Text der E-Mail).
create or replace function public.waitlist_confirm(p_token text)
returns table (o_email text, o_place integer, o_bonus boolean, o_new boolean, o_slots integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.waitlist%rowtype;
  v_place integer;
  v_slots integer;
  v_bonus boolean;
begin
  -- abgelaufene Links (über 30 Tage unbestätigt) gelten nicht mehr
  perform public.waitlist_cleanup();

  select * into r from public.waitlist w where w.token = p_token for update;
  if not found then
    return;
  end if;
  if r.status = 'confirmed' then
    return query select r.email, r.place, r.bonus, false, (select c.bonus_slots from public.waitlist_counter c where c.id);
    return;
  end if;

  -- nächster Platz. Die Zeile des Zählers sperrt, damit zwei Bestätigungen nie denselben Platz
  -- bekommen und nacheinander gezählt werden. Nie unter der höchsten vergebenen Nummer.
  update public.waitlist_counter c
  set last_place = greatest(c.last_place, coalesce((select max(w.place) from public.waitlist w), 0)) + 1
  where c.id
  returning c.last_place, c.bonus_slots into v_place, v_slots;

  -- Pro bekommt, wer weniger als bonus_slots Bestätigte vor sich hat (eigene Abfrage nach der
  -- Sperre, damit sie die gerade abgeschlossenen Bestätigungen mitzählt)
  select count(*) < v_slots into v_bonus from public.waitlist w where w.status = 'confirmed';

  update public.waitlist w
  set status = 'confirmed', confirmed_at = now(), place = v_place, bonus = v_bonus
  where w.id = r.id;

  return query select r.email, v_place, v_bonus, true, v_slots;
end;
$$;

-- Für die Anzeige auf der Website: wie viele Pro-Plätze sind noch frei?
-- Pro-Plätze minus bestätigte Einträge (nie unter 0); unbestätigte zählen nicht.
create or replace function public.waitlist_stats()
returns table (o_bonus_left integer, o_bonus_slots integer)
language sql
stable
security definer
set search_path = public
as $$
  select greatest(c.bonus_slots - (select count(*) from public.waitlist w where w.status = 'confirmed')::integer, 0),
         c.bonus_slots
  from public.waitlist_counter c
  where c.id;
$$;

revoke all on function public.waitlist_join(text, text, text, text) from public, anon, authenticated;
revoke all on function public.waitlist_confirm(text) from public, anon, authenticated;
revoke all on function public.waitlist_stats() from public, anon, authenticated;
grant execute on function public.waitlist_join(text, text, text, text) to service_role;
grant execute on function public.waitlist_confirm(text) to service_role;
grant execute on function public.waitlist_stats() to service_role;

commit;

-- Prüfen: bei 5 Bestätigten steht hier 15 | 20
select * from public.waitlist_stats();
