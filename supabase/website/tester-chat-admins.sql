-- Lunaxora Tester-Chat: Admins eintragen (LUNAXORA-Team, 6. Dezember 2026)
--
-- Admins sind immer im Tester-Chat, haben das Abzeichen „LUNAXORA-Team“, löschen jede Nachricht und
-- können Tester stummschalten oder aus dem Chat entfernen. Sie selbst lassen sich nicht stummschalten.
--
-- Ausführen: Supabase-Dashboard des APP-Projekts (txifgiuxecaphmaucmdf) -> SQL Editor -> New query ->
-- diesen kompletten Inhalt einfügen -> die beiden E-Mails ersetzen -> Run. Voraussetzung:
-- supabase/migrations/20261220090000_tester_chat.sql ist gelaufen. Zweimal ausführen schadet nicht.
-- Die E-Mails eurer EIGENEN App-Konten einsetzen (so wie ihr euch in der App anmeldet) –
-- NICHT kontakt@lunaxora.de: das ist das Demo-Konto für die Apple-Prüfung. Die Datenbank lässt es ohnehin
-- nie in den Tester-Chat (weder als Admin noch als Tester), damit die Prüfer keine echten Tester sehen.
-- Das Konto muss es schon geben; eine E-Mail ohne Konto wird still übersprungen (dann zeigt die Liste
-- unten nur den anderen).

insert into public.tester_chat_admins (user_id)
select id from auth.users
 where lower(email) in (lower('HIER-TOMS-EMAIL'), lower('HIER-PASCALS-EMAIL'))
   and lower(email) <> 'kontakt@lunaxora.de'
on conflict do nothing;

-- Wer ist jetzt Admin:
select u.email, a.added_at
  from public.tester_chat_admins a
  join auth.users u on u.id = a.user_id
 order by a.added_at;

-- Admin wieder entfernen (nur bei Bedarf, Zeile ohne „--“ ausführen):
-- delete from public.tester_chat_admins where user_id = (select id from auth.users where lower(email) = lower('name@beispiel.de'));
