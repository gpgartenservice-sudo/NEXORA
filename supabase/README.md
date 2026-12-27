# Supabase einrichten (einmalig)

Projekt: `txifgiuxecaphmaucmdf` · Region Frankfurt · [Dashboard öffnen](https://supabase.com/dashboard/project/txifgiuxecaphmaucmdf)

Die App bestätigt E-Mail-Adressen und setzt Passwörter **per Code** zurück (statt per Link). Das funktioniert auf Mac, iPhone und Android gleich, ohne dass ein Link die richtige App öffnen muss. Dafür müssen die E-Mail-Vorlagen den Code enthalten.

## 1. E-Mail-Vorlagen (Pflicht)

Im Dashboard: **Authentication → Emails → Templates**

| Vorlage | Betreff | Inhalt (Message body) |
|---|---|---|
| **Confirm signup** | `Dein Bestätigungscode für Lunaxora` | kompletten Inhalt von [`templates/confirm-signup.html`](templates/confirm-signup.html) einfügen |
| **Reset password** | `Dein Code für ein neues Passwort` | kompletten Inhalt von [`templates/reset-password.html`](templates/reset-password.html) einfügen |

Jeweils **Save changes** klicken.

> **Neu seit 5. Dezember 2026 (optional, empfohlen):** Beide Vorlagen sagen jetzt „Gib diesen Code **in der App oder auf lunaxora.de** ein“ – seit Abschnitt 28 kommen dieselben Mails auch bei Registrierung und „Passwort vergessen“ auf der Website. Die neue Fassung kommt nicht von selbst ins Dashboard: einmal von Hand einfügen (**Authentication → Emails → Templates**, beide Vorlagen wie oben ersetzen → **Save changes**). Bis dahin kommt der alte Text („in der App“), alles andere funktioniert trotzdem.

## 2. Passwort-Regeln (empfohlen)

**Authentication → Sign In / Providers → Email**

- **Confirm email:** an (Standard)
- **Minimum password length:** `8` (die App verlangt ebenfalls mindestens 8 Zeichen)

## 3. Datenbank-Tabellen (Pflicht, bei jedem neuen Skript)

Die Skripte im Ordner [`migrations/`](migrations) legen die Tabellen der App an. Jedes Skript einmal ausführen, in der Reihenfolge der Dateinamen:

1. Im Dashboard links **SQL Editor** öffnen → **New query**
2. Den kompletten Inhalt der Datei einfügen → **Run**
3. Unten erscheint „Success. No rows returned“ – fertig.

| Skript | Inhalt |
|---|---|
| `20261102120000_profiles.sql` | Profil & Onboarding-Antworten (jeder sieht nur sein eigenes) |
| `20261103090000_roadmap_progress.sql` | Fortschritt im Gründer-Fahrplan (erledigte Schritte) |
| `20261103120000_customers_orders.sql` | Kunden und Aufträge (Aufträge nur mit eigenen Kunden verknüpfbar) |
| `20261104090000_business_documents.sql` | Firmendaten, Angebote & Rechnungen mit fortlaufenden Nummern (ändern und löschen: `20261227090000_dokumente_aendern.sql`) |
| `20261105090000_business_logo.sql` | Firmenlogo für Angebote und Rechnungen (jede Version bleibt erhalten, damit alte Rechnungen ihr Logo behalten) |
| `20261106090000_finances.sql` | Finanzen: Ausgaben (einmalig, monatlich, jährlich) und automatisches Abschlussdatum bei Aufträgen |
| `20261107090000_social.sql` | Social Media: Posts (Board, Wochenplan, Zahlen) und Hashtag-Sets |
| `20261108090000_social_accounts.sql` | TikTok & Instagram verbinden: Konten (Zugangsdaten verschlüsselt), Follower-Verlauf, Videos/Beiträge mit Zahlen |
| `20261109090000_appointments.sql` | Termine: eigene Termine und geheimer Link fürs Kalender-Abo |
| `20261110090000_invoice_followups.sql` | Mahnwesen: verschickte Zahlungserinnerungen, Mahnungen und Bewertungsbitten; Link für Bewertungen in den Firmendaten |
| `20261111090000_todos_goals.sql` | To-dos (mit Fälligkeit, optional zu Kunde/Auftrag) und Ziele (Umsatz, neue Kunden, Aufträge, Posts oder eigene) |
| `20261112090000_receipts.sql` | Belege zu Ausgaben: privater Speicher „receipts“ (jeder Nutzer nur sein eigener Ordner) und Verknüpfung zur Ausgabe |
| `20261113090000_offer_links_mail.sql` | Angebote online annehmen (geheimer Link, Annehmen/Ablehnen ohne Anmeldung) und Versandprotokoll für E-Mails aus der App |
| `20261114090000_tax.sql` | Steuern: Prozentsatz für den Steuer-Topf (Firmendaten) und enthaltene Umsatzsteuer bei Ausgaben (Vorsteuer) |
| `20261115090000_tutorials.sql` | Einführungen: welche Bereiche schon erklärt wurden und ob sie automatisch erscheinen sollen (im Profil, damit es auf Mac und Handy gleich ist) |
| `20261116090000_plans.sql` | Abo: 14 Tage Pro-Test, danach Gratis; Pro-Funktionen (Online-Angebote, Mahnungen, Kalender-Abo) werden in der Datenbank geprüft |
| `20261117090000_plan_tiers.sql` | Abo-Stufen Gratis / Pro / Business: neue Grenzen je Monat (Luna-Nachrichten, Belege, Vorlesen) und Spalte `tier` für Business |
| `20261118090000_billing.sql` | Bezahlen mit Stripe: Spalten `stripe_customer_id` und `stripe_subscription_id` im Abo (Abschnitt 14) |
| `20261119090000_customer_invites.sql` | Neue Kunden per Datenschutz-Link: Einladungen (E-Mail + geheimer Link), Kundenseite ohne Anmeldung, Nachweis der bestätigten Datenschutzerklärung am Kunden (Abschnitt 15) |
| `20261120090000_feinschliff.sql` | Feinschliff: eigene Branche, Rechtsform + Pflichtangaben, Gutscheine (20 Codes für die Warteliste: `select code from public.vouchers where note = 'Warteliste'`), ein Gerät gleichzeitig, Business-Team (bis 5 Personen, gemeinsame Daten), Inventar, Termine „draußen“ |
| `20261121090000_kosten.sql` | Kosten pro Konto: jede Luna-Nachricht, jeder Beleg, jedes Vorlesen und jede Spracheingabe mit Verbrauch; Übersicht `kosten.pro_konto` (Abschnitt 16) |
| `20261122090000_einnahmen.sql` | Einnahmen pro Konto neben den Kosten: Zahlungen (`kosten.zahlungen`), Abo-Wert pro Monat und Gewinn in `kosten.pro_konto` / `kosten.pro_kunde` (Abschnitt 16) |
| `20261123090000_lagerbestand.sql` | Lagerbestand (vorher Inventar): Art Gerät/Produkt, Einheit, Menge mit Komma, Mindestbestand („Wird knapp“), Verkaufspreis, `inventory_adjust()` für +/− |
| `20261215090000_werbung_google_ads.sql` | Bereich Werbung – Google Ads verbinden: Werbekonto (Zugang verschlüsselt), Kampagnen und ihre Zahlen pro Tag (Abschnitt 27) |
| `20261217090000_website_konto.sql` | Konto auf der Website: Sprache, Türchen des Adventskalenders, Stand der Tester-Anfrage; Konto gelöscht → Tester-Anfrage weg (Abschnitt 28) |
| `20261218090000_tester_mac.sql` | Tester-Anfragen: Gerät **Mac** statt Browser (neue Anfragen nur iPhone, Android, Mac; alte Browser-Anfragen bleiben); danach `mail` neu deployen (Abschnitt 30) |
| `20261219090000_push_mitteilungen.sql` | Echte Push-Mitteilungen direkt an Apple (APNs) und Google (FCM), ohne Expo: Geräte mit Schaltern, Warteschlange `push_outbox`, Push für Team-Chat und Angebote (löst den Expo-Push für Angebote aus `20261125090000_push_angebote.sql` ab, alte Expo-Kennzeichen werden ignoriert); danach Funktion `push` deployen (Abschnitt 31) |
| `20261220090000_tester_chat.sql` | Tester-Chat für alle Tester + LUNAXORA-Team: Nachrichten, Moderation, Push, nach dem Start nur lesen, 30 Tage danach gelöscht; braucht das Skript davor, danach Admins eintragen (Abschnitt 32) |
| `20261222090000_konten_pro_firma.sql` | Verbindungen je Firma: TikTok, Instagram und Google Ads gehören der Firma statt der Person (`user_id` = Firmen-ID), Team-Recht **Social Media** (Ansehen / Bearbeiten) gilt auch für Werbung; bestehende Verbindungen bleiben in der ersten Firma. **Erst** die Funktionen `social`, `ads` und `account` neu einspielen, **dann** das Skript (Abschnitt 5, „Verbindungen je Firma“) |
| `20261223090000_mehrere_teams.sql` | In mehreren Teams sein (Abschnitt 33) |
| `20261224090000_rechtsformen_wachstum.sql` | Alle Rechtsformen (e.K., OHG, KG, GmbH & Co. KG, PartG, AG, eG, e.V. …) und der Wachstums-Fahrplan von Luna (Tabelle `growth_plans`); dazu die Funktion `assistant` neu einspielen (Abschnitt 34) |
| `20261225090000_windows_geraet.sql` | Windows-PC als eigenes Gerät (Abschnitt 35) – **entfällt**, wenn du gleich das nächste Skript ausführst |
| `20261226090000_fuenf_geraete.sql` | Fünf Geräte je Konto: Handy, iPad, Android-Tablet, Mac, Windows-PC (Abschnitt 37); enthält das Skript davor |
| `20261227090000_dokumente_aendern.sql` | Angebote und Rechnungen ändern und löschen (auch durch Luna), jede bisherige Fassung bleibt in `document_history`; danach die Funktion `assistant` neu einspielen (Abschnitt 38) |

Ein Skript versehentlich zweimal auszuführen schadet nicht.

## 4. Luna (KI-Assistentin) einrichten

Luna schickt deine Nachricht – zusammen mit dem bisherigen Gespräch und einer kurzen Übersicht deiner Kunden (nur Namen), Aufträge, offenen Rechnungen und Zahlen – an **Claude** (Anthropic). Zurück kommen eine Antwort, ggf. eine Rückfrage und Vorschläge: Kunden und Aufträge (anlegen, löschen – beim Kunden erst seine Aufträge; Angebote/Rechnungen bleiben), Ausgaben, Post-Ideen, Angebote/Rechnungen als PDF, ändern und löschen (Abschnitt 38), Dokumente und Nummern der Firma, Einkommensnachweis, Rechnung als bezahlt markieren, Termine (eigene anlegen, in Aufträge eintragen, verschieben, ändern, absagen), Preise in Aufträgen, To-dos (anlegen, ändern, abhaken) und Ziele, außerdem Ändern und Löschen von allem, was die App kann (Kundendaten, Aufträge mit Status und Storno, Ausgaben, Posts, Ziele, Firmendaten, Rechnung wieder auf offen) und das Öffnen jeder Seite. Damit Luna Ausgaben, Posts und Ziele findet, bekommt sie davon die neuesten bzw. wichtigsten mit Kurzzeichen (E1, P1, Z1 …). Das passiert in einer kleinen **Server-Funktion** bei Supabase, damit der API-Schlüssel nie in der App steht. Die Funktion speichert nichts; gespeichert wird in der App – und zwar sofort, ohne Rückfrage: Luna öffnet die Formulare, tippt alles sichtbar ein und speichert (mit Esc überspringst du die Vorführung). Nur wenn noch etwas fehlt (z. B. Anschrift für eine Rechnung), wartet der Vorschlag – sobald es geklärt ist, legt Luna los. Im Sprachmodus macht Luna es genauso vor und hört danach weiter zu.

**1. API-Schlüssel holen**

1. Auf [console.anthropic.com](https://console.anthropic.com) anmelden bzw. registrieren.
2. Unter **Billing** etwas Guthaben aufladen (z. B. 5 €).
3. Unter **API Keys** → **Create Key** einen Schlüssel erstellen (Name z. B. `Lunaxora`) und kopieren – er beginnt mit `sk-ant-`.

> Den Schlüssel **niemals** in die App, ins Repository oder in einen Chat schreiben – nur in Supabase als Geheimnis (Schritt 3).

**2. Server-Funktion anlegen**

1. Im Supabase-Dashboard links **Edge Functions** öffnen → **Deploy a new function** → **Via Editor**.
2. Als Namen genau `assistant` eintragen.
3. Den Beispiel-Code im Editor komplett löschen und den kompletten Inhalt von [`functions/assistant/index.ts`](functions/assistant/index.ts) einfügen.
4. **Deploy** klicken und warten, bis die Funktion als aktiv angezeigt wird.

**3. Schlüssel als Geheimnis speichern**

1. In **Edge Functions** den Bereich **Secrets** öffnen.
2. Neues Geheimnis: Name `ANTHROPIC_API_KEY`, Wert = dein Schlüssel → **Save**.

Fertig – in der App links **Luna** öffnen und losschreiben.

**Neue Version der Funktion einspielen** (wenn sich `functions/assistant/index.ts` geändert hat): **Edge Functions → assistant → Code** öffnen, den Inhalt komplett durch die neue Datei ersetzen → **Deploy**. Die Geheimnisse bleiben erhalten.

> Gut zu wissen (für Entwickler): Claude übersetzt Lunas Antwortformat in eine Grammatik mit Größengrenze („The compiled grammar is too large“). Deshalb hat das Format nur `reply`, `quick_replies` und `actions` (je `type` + `data` als JSON-Text); neue Vorschlagsarten kommen in `ACTION_FIELDS` und den Systemtext, nicht ins Format. Die Übersicht, die mitgeschickt wird, ist gedeckelt (App: 26.000 Zeichen, Funktion: 30.000).

**Falls es nicht klappt**

- Meldung „Server-Funktion „assistant“ fehlt“: Name in Schritt 2 genau `assistant` (klein geschrieben)?
- Meldung „Anmeldung abgelaufen“ bzw. in den Logs `Invalid JWT`: In den Einstellungen der Funktion **Verify JWT** (bzw. „Enforce JWT Verification“) ausschalten. Die Funktion prüft selbst, ob ein angemeldeter Lunaxora-Nutzer anfragt.
- Fehler ansehen: **Edge Functions → assistant → Logs**.

**Kosten:** Standardmäßig nutzt Luna **Claude Sonnet 5.5** – grob 2–3 Cent pro Nachricht, Folgenachrichten innerhalb von 5 Minuten sind dank Cache günstiger. Die Abo-Preise sind darauf gerechnet. Ein Geheimnis `ASSISTANT_MODEL` überschreibt das Modell (z. B. `claude-opus-5-5`: gründlicher, etwa doppelt so teuer – dann passen die Abo-Preise nicht mehr; `claude-haiku-5-5`: ein Bruchteil eines Cents, bei kniffligen Fragen weniger genau). Den Verbrauch jeder Anfrage siehst du unter Edge Functions → assistant → Logs (Zeilen `usage`). Gründlicher (langsamer, teurer) antwortet Luna mit `ASSISTANT_EFFORT` = `medium`.

**Datenschutz:** Nachricht, Gesprächsverlauf und die Übersicht (Kundennamen ohne Telefon/E-Mail/Anschrift, Aufträge, Rechnungsnummern und Beträge, Positionen der neuesten bzw. genannten Angebote/Rechnungen, Finanzzahlen, Termine der nächsten Wochen mit Ort, offene To-dos, Ziele mit Stand, bei Inhabern und Mitgründern Namen und Ablaufdaten der abgelegten Dokumente und Bezeichnungen der Nummern – nie die Dateien oder Nummern selbst) werden zur Auswertung an Anthropic übertragen. Das gehört später in die Datenschutzerklärung.

### Sprachmodus (mit Luna sprechen)

Im Eingabefeld von Luna gibt es einen **Mikrofon-Knopf**. Dann hört Luna zu, merkt an der Pause, wann du fertig bist, antwortet **laut** und hört danach wieder zu. Vorschläge führt Luna sofort aus und sagt danach, was erledigt ist. Fehlte noch etwas, bestätigst du später mit „Ja“ (oder verwirfst mit „Nein“). „Stopp“ bzw. „Tschüss“ beendet den Sprachmodus.

Claude versteht keine Sprachaufnahmen. Die Umwandlung von Sprache in Text übernimmt deshalb **Groq** (Spracherkennung „Whisper“) – in derselben Server-Funktion `assistant`. Gesprochen wird mit Lunas Stimme von **ElevenLabs** (Abschnitt „Lunas Stimme“ unten).

**1. Groq-Schlüssel holen**

1. Auf [console.groq.com](https://console.groq.com) registrieren bzw. anmelden.
2. Links **API Keys** → **Create API Key** (Name z. B. `Lunaxora`) und den Schlüssel kopieren – er beginnt mit `gsk_`.

> Auch diesen Schlüssel **niemals** in die App, ins Repository oder in einen Chat schreiben – nur in Supabase als Geheimnis.

**2. Als Geheimnis speichern:** **Edge Functions → Secrets** → Name `GROQ_API_KEY`, Wert = dein Schlüssel → **Save**.

**3. Neue Version der Funktion einspielen:** **Edge Functions → assistant → Code** → Inhalt komplett durch [`functions/assistant/index.ts`](functions/assistant/index.ts) ersetzen → **Deploy** (der Sprachmodus ist erst in der neuen Version drin).

**Mac-App:** Beim ersten Start des Sprachmodus fragt macOS, ob Lunaxora das Mikrofon benutzen darf → **Erlauben**. Falls versehentlich abgelehnt: **Systemeinstellungen → Datenschutz & Sicherheit → Mikrofon** → Lunaxora einschalten (beim Start über `npm run mac` heißt der Eintrag „Terminal“ bzw. „Electron“) und die App neu starten.

**Falls es nicht klappt:** Die App zeigt einen Hinweis, was fehlt („GROQ_API_KEY fehlt“, „alte Version der Server-Funktion“, „Mikrofon blockiert“). Details stehen unter **Edge Functions → assistant → Logs**. Optional: Geheimnis `TRANSCRIBE_MODEL` = `whisper-large-v3` (etwas genauer, etwas langsamer als der Standard `whisper-large-v3-turbo`).

**Kosten:** Groq hat einen kostenlosen Einstieg mit Tageslimits; danach kostet die Spracherkennung nach Audio-Dauer nur einen Bruchteil eines Cents pro Nachricht (aktuelle Preise: groq.com/pricing). Dazu kommt wie beim Schreiben die Antwort von Claude.

**Datenschutz:** Die Sprachaufnahme wird nur zur Umwandlung in Text an Groq (USA) übertragen; Lunaxora speichert sie nicht. Auch das gehört in die Datenschutzerklärung.

### Lunas Stimme (ElevenLabs)

Luna spricht mit einer Stimme von **ElevenLabs** – beim Vorlesen, im Sprachmodus und wenn man Luna anstupst – über dieselbe Server-Funktion `assistant` (Modus „speak“). Eine andere Stimme gibt es nicht: Ist ElevenLabs nicht eingerichtet oder gerade nicht erreichbar, bleibt Luna stumm und zeigt im Luna-Bereich den Grund. Gesprochen wird nur im Mac-Fenster und im Browser.

**1. Konto und Stimme:** Auf [elevenlabs.io](https://elevenlabs.io) registrieren – für deutsche Stimmen aus der Bibliothek und die Nutzung in der App mindestens **Starter** (der Gratis-Tarif darf Bibliotheks-Stimmen nicht über die Schnittstelle nutzen und hat keine kommerzielle Lizenz). **Voices → Explore** → Filter **Language: German** → Stimme mit **+** speichern → unter **My Voices** bei der Stimme **⋯ → Copy voice ID**.

**2. API-Schlüssel:** Bei ElevenLabs unter **API Keys** einen Schlüssel anlegen, nur **Text to Speech** erlauben und ein **Credit-Limit** setzen (zum Testen z. B. 20.000).

> Den Schlüssel **niemals** in die App, ins Repository oder in einen Chat schreiben – nur in Supabase als Geheimnis.

**3. Als Geheimnisse speichern:** **Edge Functions → Secrets** → `ELEVENLABS_API_KEY` = Schlüssel, `ELEVENLABS_VOICE_ID` = kopierte Stimmen-ID → **Save**. Optional `ELEVENLABS_MODEL` (Standard `eleven_v4_turbo`; z. B. `eleven_flash_v2_5` = günstiger, `eleven_v4` = noch ausdrucksstärker, aber langsamer).

**4. Neue Version der Funktion einspielen:** **Edge Functions → assistant → Code** → Inhalt komplett durch [`functions/assistant/index.ts`](functions/assistant/index.ts) ersetzen → **Deploy**.

**Prüfen:** In der App bei Luna **Vorlesen** einschalten und etwas fragen. Klappt etwas nicht, zeigt Luna über dem Eingabefeld den Grund („ELEVENLABS_API_KEY fehlt“, „alte Version der Server-Funktion“, „Credits aufgebraucht“ …). Details: **Edge Functions → assistant → Logs**.

**Kosten:** ElevenLabs rechnet nach Zeichen ab; eine vorgelesene Antwort (meist 300–500 Zeichen) kostet grob 1–3 Cent. Vorlesen zählt nicht als Luna-Nachricht – Grenze sind die Credits des Schlüssels bzw. Tarifs (aktuelle Preise: elevenlabs.io/pricing). Die kurzen Ausrufe beim Anstupsen holt die App nur einmal pro Start.

**Datenschutz:** Die vorzulesenden Antworten von Luna (können Kundennamen und Beträge enthalten) gehen zur Umwandlung an ElevenLabs (USA). Auch das gehört in die Datenschutzerklärung.

## 5. TikTok & Instagram verbinden

Im Bereich **Social Media → Konten** verbindest du die TikTok- und Instagram-Konten der **gerade offenen Firma** – jede Firma hat ihre eigenen (siehe unten „Verbindungen je Firma“). Danach holt Lunaxora Follower, Likes und die Zahlen jedes Videos bzw. Beitrags (beim Öffnen automatisch, wenn der Stand älter als 6 Stunden ist), ordnet neue Videos der passenden Idee im Content-Board zu und überträgt Aufrufe, Likes, Kommentare, Geteilt und Gespeichert in den Post. Lunaxora bekommt **nur Lese-Rechte** und postet nichts.

Dafür brauchst du je Plattform eine (kostenlose) **Entwickler-App** – das ist der offizielle Weg, über den sich Nutzer bei TikTok bzw. Instagram anmelden. Die Zugangsdaten (Tokens) speichert die Server-Funktion **verschlüsselt** in der Datenbank.

**1. Datenbank-Skript** `20261108090000_social_accounts.sql` ausführen (siehe Abschnitt 3). Dazu gehört `20261222090000_konten_pro_firma.sql` (Verbindungen je Firma) – das aber erst, **nachdem** die Funktion aus Schritt 2 eingespielt ist (Reihenfolge unten bei „Verbindungen je Firma“).

**2. Server-Funktion anlegen**

1. **Edge Functions → Deploy a new function → Via Editor**, Name genau `social`.
2. Den Beispiel-Code komplett durch den Inhalt von [`functions/social/index.ts`](functions/social/index.ts) ersetzen → **Deploy**.
3. In den Einstellungen der Funktion **Verify JWT** (bzw. „Enforce JWT Verification“) **ausschalten**. Das ist hier Pflicht: Nach der Anmeldung leitet TikTok/Instagram den Browser zur Funktion zurück – ohne Lunaxora-Anmeldung. Die Funktion prüft bei allen anderen Anfragen selbst, ob ein angemeldeter Nutzer fragt.

Deine **Rückleitungs-Adresse** (brauchst du gleich bei TikTok und Instagram):

```
https://DEIN-PROJEKT.supabase.co/functions/v1/social/callback
```

`DEIN-PROJEKT` ist der Teil aus deiner Supabase-Adresse (`EXPO_PUBLIC_SUPABASE_URL` in `.env`).

**3. TikTok**

1. Auf [developers.tiktok.com](https://developers.tiktok.com) anmelden → **Manage apps** → vorhandene App öffnen oder **Connect an app** (neue App, z. B. „Lunaxora“).
2. Produkt **Login Kit** hinzufügen, dazu die Berechtigungen (Scopes) `user.info.basic`, `user.info.profile`, `user.info.stats` und `video.list` (die letzten drei gehören zur **Display API**).
3. Bei Login Kit als Plattform **Web** wählen und als **Redirect URI** die Rückleitungs-Adresse von oben eintragen.
4. Solange die App nicht von TikTok geprüft ist, läuft sie im **Sandbox**-Modus: Dort unter **Target users** dein eigenes TikTok-Konto hinzufügen – dann kannst du dich schon verbinden. Für andere Nutzer muss die App später zur Prüfung (**Submit for review**).
5. **Client key** und **Client secret** kopieren und in Supabase unter **Edge Functions → Secrets** speichern: `TIKTOK_CLIENT_KEY` und `TIKTOK_CLIENT_SECRET`.

Falls TikTok einzelne Berechtigungen (noch) nicht freigibt: Geheimnis `TIKTOK_SCOPES` = `user.info.basic,video.list` – dann fehlen nur die Follower-Zahlen.

**4. Instagram** (geht nur mit **Business- oder Creator-Konto** – umstellen in der Instagram-App unter *Einstellungen → Kontotyp und Tools → Zu professionellem Konto wechseln*, kostenlos)

1. Auf [developers.facebook.com](https://developers.facebook.com) → **Meine Apps → App erstellen**. Als Anwendungsfall den für **Instagram** wählen (Nachrichten und Inhalte auf Instagram verwalten).
2. Im Anwendungsfall die **API-Einrichtung mit Instagram-Login** öffnen (Instagram API with Instagram Login).
3. Bei **Business-Login einrichten** die Rückleitungs-Adresse von oben als **Weiterleitungs-URL** (OAuth redirect URI) eintragen.
4. Unter **App-Rollen → Rollen → Instagram-Tester** dein Instagram-Konto hinzufügen und die Einladung in der Instagram-App annehmen (*Einstellungen → Apps und Websites → Tester-Einladungen*). Bis Meta die App geprüft hat, können sich nur Tester verbinden.
5. **Instagram-App-ID** und **Instagram-App-Geheimcode** kopieren (Achtung: die von *Instagram*, nicht die Facebook-App-ID) und in Supabase speichern: `INSTAGRAM_APP_ID` und `INSTAGRAM_APP_SECRET`.

Die Bezeichnungen in den Entwicklerportalen ändern sich ab und zu – sinngemäß sind es immer: App anlegen, Rückleitungs-Adresse eintragen, dich selbst als Test-Nutzer freischalten, Schlüssel kopieren.

> Client secret und App-Geheimcode **niemals** in die App, ins Repository oder in einen Chat schreiben – nur als Supabase-Geheimnis.

**Verbinden:** In der App **Social Media → Konten → Mit TikTok verbinden**. In der Mac-App öffnet sich ein eigenes Anmeldefenster, im Browser wechselt die Seite zur Anmeldung und kommt danach zurück. Für die **Web-Version** auf einer eigenen Adresse diese als Geheimnis `SOCIAL_APP_ORIGINS` eintragen (z. B. `https://app.deine-domain.de`; `localhost` ist immer erlaubt).

**Konto selbst aussuchen** (seit 9. Dezember 2026): Jede Firma verbindet ihr eigenes Konto – TikTok und Instagram dürfen deshalb nicht still das Konto nehmen, das zuletzt angemeldet war. Dafür sorgen:
- **Funktion `social`** (wirkt sofort für alle Geräte, auch alte Builds): TikTok bekommt `disable_auto_auth=1` (die Anmeldeseite erscheint immer), Instagram `force_reauth=true` (Anmeldung mit Zugangsdaten, auch wenn man bei Instagram schon angemeldet ist; ersetzt das veraltete `force_authentication`) und `enable_fb_login=false`.
- **iPhone** (ab dem nächsten Build): privates Anmeldefenster (`preferEphemeralSession`) – ohne die Safari-Anmeldung, man meldet sich dort jedes Mal mit dem gewünschten Konto an.
- **Mac-App** (ab dem nächsten Build): Das Anmeldefenster merkt sich nichts mehr (Speicher nur im Arbeitsspeicher, vor jeder Anmeldung geleert); die früher gespeicherte Anmeldung wird beim Start gelöscht. Ältere Mac-Builds merken sich die Anmeldung noch – dort auf der TikTok-Seite das Konto wechseln bzw. sich abmelden.
- **Android:** Das Anmeldefenster (Custom Tab) läuft im Standard-Browser des Handys und teilt dessen Anmeldung (eine private Variante bietet `expo-web-browser` nicht) – hier wirken nur die Parameter der Funktion. TikTok zeigt damit zwar immer die Anmeldeseite, ob man dort das Konto wechseln kann, sichert TikTok aber nicht zu. Deshalb steht in der App unter „Mit TikTok verbinden“ ein Hinweis: im Browser des Handys (z. B. Chrome oder Samsung Internet) bei TikTok abmelden und noch einmal verbinden.

Zum Testen mit einem zweiten Konto: Solange die TikTok-App im Sandbox-Modus ist bzw. die Meta-App keine Prüfung hat, muss auch das zweite Konto als **Target user** (TikTok) bzw. **Instagram-Tester** (Meta) eingetragen sein.

**Falls es nicht klappt:** Die App zeigt, was fehlt („Server-Funktion fehlt“, „In Supabase fehlen die Geheimnisse …“, „Datenbank-Skript fehlt“) oder was TikTok/Instagram gemeldet hat. Häufig: Rückleitungs-Adresse nicht exakt gleich eingetragen, eigenes Konto nicht als Test-Nutzer freigeschaltet, Instagram-Konto ist privat statt Business/Creator. Im Team ohne *Bearbeiten* bei Social Media antwortet die Funktion mit `role_forbidden` (die App sagt, dass das Recht fehlt); gehört man nicht mehr zu der Firma, die die App offen hat, mit `company_forbidden` („keinen Zugriff mehr auf diese Firma“ – Firma wechseln). Details: **Edge Functions → social → Logs**.

**Datenschutz:** Gespeichert werden Profilname, Profilbild, Follower-Zahlen, Beschreibungen, Links und Zahlen deiner Videos/Beiträge. Beim **Trennen** werden Zugang, Verlauf und Videoliste gelöscht (bei TikTok wird der Zugang auch dort zurückgezogen – außer dasselbe TikTok-Konto ist noch in einer anderen Firma verbunden); deine Posts im Content-Board und ihre Zahlen bleiben.

**Verbindungen je Firma** (Skript [`migrations/20261222090000_konten_pro_firma.sql`](migrations/20261222090000_konten_pro_firma.sql), seit 8. Dezember 2026)

- Jede Firma im Konto hat ihre **eigenen** Verbindungen: ein TikTok-, ein Instagram- und (Bereich Werbung, Abschnitt 27) ein Google-Ads-Konto. Wer die Firma wechselt, sieht deren Verbindungen. In `social_accounts`, `social_account_stats`, `social_videos`, `ads_accounts`, `ads_campaigns` und `ads_campaign_stats` heißt die Spalte weiter `user_id`, meint jetzt aber die **Firmen-ID** (wie bei `social_posts`); wird eine Firma gelöscht, gehen ihre Verbindungen mit. Die Funktionen `social` und `ads` arbeiten immer mit der Firma aus dem Header `x-lunaxora-company`.
- **Team:** Es gilt das Recht **Social Media** in den Team-Rechten. *Ansehen* = Konten und Zahlen sehen. *Bearbeiten* = verbinden, neu verbinden, aktualisieren, Videos Ideen zuordnen, trennen und das Google-Ads-Werbekonto auswählen. Inhaber und Mitgründer dürfen immer. **Werbung folgt jetzt demselben Recht** – vorher sahen den Bereich nur Inhaber und Mitgründer. Das prüft die Datenbank (Regeln + Trigger `nexora_guard_write('social')`) und die Funktionen (Fehler `role_forbidden`); die App blendet Knöpfe ohne *Bearbeiten* aus.
- **Bestehende Verbindungen bleiben, wo sie sind:** in der ersten Firma des Kontos (deren ID ist die Konto-ID). Nichts wird verschoben. **Reine Teammitglieder** (nur in fremden Teams, ohne eigenes Team und ohne weitere Firma), die früher selbst etwas verbunden hatten, behalten das in ihrer verborgenen ersten Firma – so entschieden. Das Skript meldet nur, wie viele Verbindungen das sind (Hinweis „Konten pro Firma: …“ unter dem Ergebnis); zu tun ist nichts.
- Ist dasselbe TikTok-Konto in zwei Firmen verbunden, zieht **Trennen** den Zugang bei TikTok erst bei der letzten Verbindung zurück (`social_account_shared`) – sonst wäre die andere Firma mit getrennt. Bei **Google Ads** zählt dieselbe **Google-Anmeldung**, nicht nur dasselbe Werbekonto: Google nimmt beim Zurückziehen den ganzen Zugang dieser Anmeldung weg – auch in einer anderen Firma, die mit derselben Anmeldung ein anderes Werbekonto verbunden hat. `ads_account_shared` sieht deshalb jede andere Verbindung als „geteilt“, deren erreichbare Werbekonten (Auswahlliste nach der Anmeldung, gewähltes Konto, Verwaltungskonto) sich mit dieser überschneiden – auch solange noch kein Werbekonto gewählt ist. Im Zweifel bleibt der Zugang bei Google stehen (in Lunaxora ist er trotzdem gelöscht). Klappt beim Verbinden die Abfrage der Werbekonten nicht, zieht die Funktion den neuen Zugang ebenfalls **nicht** zurück (nur wenn Google klar meldet, dass es zu der Anmeldung kein Google Ads gibt).
- Die Zugänge (Tokens) bleiben **verschlüsselt** in `token_data` (AES-GCM, Schlüssel nur in den Funktionen). Sie sind an die Firma gebunden; für bestehende Verbindungen ändert sich nichts (erste Firma = Konto-ID), niemand muss neu verbinden.

**Einspielen – genau in dieser Reihenfolge:**
1. Funktion `social` neu einspielen: Edge Functions → social → Code → Inhalt von [`functions/social/index.ts`](functions/social/index.ts) komplett ersetzen → Deploy. **Verify JWT bleibt aus** (wie bisher).
2. Funktion `ads` genauso mit [`functions/ads/index.ts`](functions/ads/index.ts). **Verify JWT bleibt aus** (wie bisher, Abschnitt 27).
3. Funktion `account` genauso mit [`functions/account/index.ts`](functions/account/index.ts). **Verify JWT bleibt aus** (wie bisher, Abschnitt 18). Sie trennt beim Konto-Löschen jetzt je eigener Firma.
4. **Dann** [`migrations/20261222090000_konten_pro_firma.sql`](migrations/20261222090000_konten_pro_firma.sql) im SQL Editor des **App-Projekts** ausführen (darf mehrfach laufen). Die neuen Funktionen laufen auch noch mit der alten Datenbank (bis dahin klappt Verbinden nur in der eigenen ersten Firma, in weiteren Firmen kann ein Fehler kommen); die alten Funktionen mit der neuen Datenbank nicht – deshalb Funktionen zuerst.
5. **Neue App-Builds** für die Oberfläche (nur ansehen ohne *Bearbeiten*, Werbung fürs Team, Hinweise). Alte Builds laufen weiter: Sie schicken die offene Firma schon mit (Header `x-lunaxora-company`).

Prüfen nach dem Skript:
```sql
select conrelid::regclass, conname from pg_constraint where conname like '%_company_fkey'
   and conrelid::regclass::text in ('social_accounts', 'social_account_stats', 'social_videos',
                                    'ads_accounts', 'ads_campaigns', 'ads_campaign_stats');   -- 6 Zeilen
select tgrelid::regclass from pg_trigger where tgname = 'nexora_guard_write'
   and tgrelid::regclass::text in ('social_accounts', 'social_account_stats', 'social_videos',
                                   'ads_accounts', 'ads_campaigns', 'ads_campaign_stats');   -- 6 Zeilen
select proname from pg_proc where proname in ('social_account_shared', 'ads_account_shared');  -- 2 Zeilen
```

## 6. Termine & Kalender-Abo

Der Bereich **Termine** zeigt Erstgespräche und Ausführungen aus deinen Aufträgen und eigene Termine (z. B. Steuerberatung) – als Woche oder Liste, mit offenen Punkten, Tagesroute (Google Maps ab deiner Firmenadresse) und „In Kalender übernehmen“. Dafür reicht das Datenbank-Skript `20261109090000_appointments.sql` (Abschnitt 3).

**Kalender-Abo (optional):** Damit erscheinen alle Termine automatisch in Apple Kalender, Google Kalender oder Outlook – auch auf dem Handy – und bleiben aktuell.

1. **Edge Functions → Deploy a new function → Via Editor**, Name genau `calendar`.
2. Den Beispiel-Code komplett durch den Inhalt von [`functions/calendar/index.ts`](functions/calendar/index.ts) ersetzen → **Deploy**.
3. In den Einstellungen der Funktion **Verify JWT** ausschalten – Kalender-Apps melden sich nicht an. Geschützt sind die Termine durch den langen, geheimen Link.
4. In der App: **Termine → Kalender-Abo → Abo-Link erstellen → Abo testen**. Dann **In Apple Kalender öffnen** (Mac/iPhone) bzw. **Zu Google Kalender**.

Gut zu wissen:

- Apple Kalender fragt je nach Einstellung alle 5 Minuten bis 1× pro Woche nach neuen Terminen (*Kalender → Einstellungen → Accounts → Abonnements*), Google Kalender meist alle paar Stunden – das lässt sich bei Google nicht beschleunigen.
- Das Abo ist zum Lesen: Termine änderst du in Lunaxora.
- Wer den Link kennt, sieht deine Termine (mit Kunden und Adressen). Bei Bedarf in der App **Neuen Link erzeugen** – der alte funktioniert dann sofort nicht mehr.
- Falls **Abo testen** „Schlüssel ungültig“ meldet: Geheimnis `NEXORA_PUBLISHABLE_KEY` = der Publishable Key aus der `.env` der App (der ist öffentlich und darf dort hin).

## 7. Zahlungserinnerungen, Mahnungen & Bewertungen

Dafür reicht das Datenbank-Skript `20261110090000_invoice_followups.sql` (Abschnitt 3) – keine Server-Funktion nötig.

- **Mahnen:** Ist eine Rechnung überfällig, erscheint **Mahnen** in Finanzen (offene Rechnungen), unter Termine → *Zu erledigen* und an der Rechnung im Auftrag. Die Stufen: **Zahlungserinnerung** (freundlich, ohne Gebühr) → **1. Mahnung** → **Letzte Mahnung**, jeweils mit neuer Frist (Vorschlag: 7 Tage) und bei den Mahnungen optional einer Mahngebühr. Das Schreiben gibt es als PDF im Briefkopf der Rechnung, per E-Mail oder WhatsApp mit fertigem Text. Lunaxora merkt sich Stufe, Datum und Frist; die nächste Stufe ist erst nach Ablauf der Frist dran. Ein versehentlicher Vermerk lässt sich mit **Rückgängig** zurücknehmen.
- **Nach der letzten Mahnung** zeigt Lunaxora den Weg zum gerichtlichen Mahnverfahren ([online-mahnantrag.de](https://www.online-mahnantrag.de)).
- **Bewertung:** Bei bezahlten Rechnungen gibt es **Bewertung** – eine kurze Bitte per E-Mail oder WhatsApp mit deinem Link. Den Link trägst du unter **Firma → Bewertungen** ein (z. B. bei Google: im Google-Unternehmensprofil die Funktion zum Anfordern von Rezensionen öffnen und den Link kopieren).
- Gebühren: Für eine Zahlungserinnerung keine, für Mahnungen nur die tatsächlichen Kosten (z. B. Porto – meist wenige Euro). Das ist kein Rechtsrat – bei größeren Beträgen lohnt eine kurze Beratung.

## 8. Belege

**Finanzen → Beleg erfassen**: Foto oder PDF wählen (am Handy-Browser auch direkt die Kamera) – Luna liest Betrag, Datum, Händler, Kategorie und ausgewiesene Umsatzsteuer aus und füllt die Ausgabe vor. Du prüfst und speicherst; der Beleg liegt dann im privaten Speicher. An jeder Ausgabe kann man einen Beleg ansehen, ersetzen, entfernen oder nachträglich anhängen.

Einrichtung:

1. Datenbank-Skript `20261112090000_receipts.sql` ausführen (Abschnitt 3) – es legt auch den Speicher „receipts“ an.
2. Die Server-Funktion `assistant` neu einspielen (Abschnitt 4, „Neue Version der Funktion einspielen“) – sie liest die Belege. Es gilt derselbe Schlüssel `ANTHROPIC_API_KEY`; ein Beleg kostet etwa 1–2 Cent.

Gut zu wissen: Fotos werden vor dem Hochladen verkleinert (längste Seite 2000 px), PDFs bis 6 MB. iPhone-Fotos im HEIC-Format bitte als JPG speichern (*Einstellungen → Kamera → Formate → Maximale Kompatibilität*). Löschst du einen Nutzer im Dashboard, bleiben seine Belege unter **Storage → receipts → <Nutzer-ID>** liegen – dort bei Bedarf mit löschen.

## 9. Angebote online annehmen

Dein Kunde bekommt einen Link, sieht das Angebot im Browser (mit deinem Logo; das PDF hat er im Anhang der E-Mail) und klickt **Angebot annehmen** (mit Name und Bestätigung) – oder lehnt mit einer Nachricht ab. Der Auftrag springt bei Annahme automatisch auf „Angebot angenommen“; im Auftrag steht „Online angenommen am … von …“.

Einrichtung:

1. Datenbank-Skript `20261113090000_offer_links_mail.sql` ausführen (Abschnitt 3).
2. **Angebotsseite ins Internet stellen** – nur eine einzige Datei, nicht die App, in einem **Unterordner** deiner Domain (im Hauptordner liegt die Lunaxora-Homepage). Wer die Adresse ohne Link aufruft, sieht nur „Bitte öffnen Sie den Link aus Ihrer E-Mail“:
   1. Beim Hoster die Domain (z. B. `lunaxora.de`) mit einem eigenen Ordner verbinden, z. B. `/home/www/lunaxora.de`, und **SSL/HTTPS einschalten** („Let’s Encrypt“).
   2. Im Projektordner `bash scripts/web-hochladen.sh` ausführen. Das Skript baut `dist-angebot/index.html` aus [`web-angebot/index.html`](../web-angebot/index.html) (setzt Supabase-Adresse und Publishable Key aus der `.env` ein) und lädt sie per SFTP in den Unterordner `Angebot` (aus `EXPO_PUBLIC_WEB_URL`, legt ihn bei Bedarf an). Beim ersten Mal fragt es Server, Benutzer und den Ordner der Domain ab, das Passwort jedes Mal. In den Hauptordner lädt es nie.
      Ohne Skript: im Ordner der Domain einen Ordner `Angebot` anlegen (Groß-/Kleinschreibung wie in `EXPO_PUBLIC_WEB_URL`) und `dist-angebot/index.html` per Dateimanager des Hosters dort hinein hochladen.
   3. Test: `https://lunaxora.de/Angebot/` öffnen – „Angebot ansehen“ erscheint.
3. Die Adresse in die `.env` der App eintragen (steht schon drin):
   ```
   EXPO_PUBLIC_WEB_URL=https://lunaxora.de/Angebot
   ```
   Danach die Mac-App neu starten (`npm run mac`). Ändert sich etwas an der Angebotsseite (`web-angebot/index.html`, Texte wie in `src/features/documents/offer-public-screen.tsx`), Schritt 2 wiederholen.

Danach: im Auftrag beim Angebot **Senden → E-Mail** (bzw. WhatsApp oder Teilen …) – der Link zum Annehmen steht automatisch im Text, das PDF hängt an.

Gut zu wissen: Wer den Link kennt, sieht nur dieses eine Angebot – nicht deine anderen Daten. Abgelaufene Angebote lassen sich nicht mehr annehmen. Die Online-Annahme ist eine verbindliche Zusage deines Kunden, ersetzt aber bei großen Aufträgen nicht unbedingt einen schriftlichen Vertrag.

## 10. E-Mails direkt verschicken

Mahnungen gehen mit **Direkt senden** ohne Mail-Programm an den Kunden – mit PDF im Anhang. Absender ist dein Firmenname, Antworten landen bei der E-Mail-Adresse aus deinen Firmendaten. Ohne diese Einrichtung funktioniert alles andere trotzdem (PDF, eigenes Mail-Programm, WhatsApp, Link zum Annehmen).

Es gibt zwei Wege – **Weg A ist der einfachste, wenn du schon ein Postfach bei deinem Webhoster hast** (z. B. webgo, IONOS, Strato, All-Inkl).

### Weg A: über dein eigenes Postfach (SMTP)

1. Beim Webhoster ein Postfach nehmen oder neu anlegen, z. B. `angebote@deine-domain.de` (eigenes Postfach mit eigenem Passwort ist sicherer als dein Hauptpostfach).
2. In den E-Mail-Einstellungen des Hosters nachsehen: **Postausgangsserver (SMTP)**, **Benutzername** und ob **Port 465 (SSL/TLS)** geht. Bei webgo: im Kundenbereich (WebCP) beim Postfach unter den Einstellungen für Mailprogramme.
3. Supabase: **Edge Functions → Deploy a new function → Via Editor**, Name genau `mail`, Inhalt von [`functions/mail/index.ts`](functions/mail/index.ts) → **Deploy**. Falls „Invalid JWT“ kommt: **Verify JWT** ausschalten (die Funktion prüft die Anmeldung selbst).
4. **Edge Functions → Secrets**:
   - `SMTP_HOST` = Postausgangsserver, **genau so geschrieben wie beim Hoster** (sonst passt das Sicherheitszertifikat nicht)
   - `SMTP_PORT` = `465`
   - `SMTP_USER` = Benutzername des Postfachs
   - `SMTP_PASS` = Passwort des Postfachs
   - `MAIL_FROM` = die E-Mail-Adresse des Postfachs (nur nötig, wenn der Benutzername keine E-Mail-Adresse ist)
   > Das Passwort **niemals** in die App, ins Repository oder in einen Chat schreiben – nur in Supabase als Geheimnis.
5. In der App unter **Firma** deine E-Mail-Adresse eintragen – dorthin gehen die Antworten deiner Kunden.

Gut zu wissen: Supabase erlaubt keine Verbindungen über die Ports 25 und 587 – deshalb Port 465. Die verschickten E-Mails stehen nicht im „Gesendet“-Ordner deines Webmailers, sondern im Versandprotokoll in Lunaxora (am Dokument: „Direkt verschickt am … an …“).

### Weg B: über Resend

1. Auf [resend.com](https://resend.com) ein Konto anlegen.
2. **Domains → Add Domain**: deine Domain eintragen (Region am besten Ireland/eu-west-1) und die angezeigten DNS-Einträge bei deinem Domain-Anbieter setzen → **Verify**.
3. **API Keys → Create API Key** (Zugriff „Sending“) und kopieren – er beginnt mit `re_`.
   > Den Schlüssel **niemals** in die App, ins Repository oder in einen Chat schreiben – nur in Supabase als Geheimnis.
4. Funktion `mail` einspielen wie in Weg A, Schritt 3.
5. **Edge Functions → Secrets**: `RESEND_API_KEY` = dein Schlüssel, `MAIL_FROM` = Absender-Adresse auf deiner Domain (z. B. `angebote@deine-domain.de`).
6. In der App unter **Firma** deine E-Mail-Adresse eintragen.

Ist `SMTP_HOST` gesetzt, nimmt Lunaxora Weg A.

Zum Schutz: höchstens 3 Empfänger pro E-Mail, nur PDFs als Anhang, höchstens 20 E-Mails pro Stunde und 100 pro Tag. Jede verschickte E-Mail steht im Versandprotokoll.

### Tester-Anfragen (lunaxora.de/Tester/ → annehmen oder ablehnen auf lunaxora.de/Plan/)

Dieselbe Funktion `mail` verschickt auch die Mails rund um die Tester vor dem Start (Skript `20261216090000_tester_anfragen.sql` muss gelaufen sein, sonst antwortet sie mit `missing_tester_function`):

- **kind `tester_request`** (Formular auf lunaxora.de/Tester/, **nur angemeldet** mit dem LUNAXORA-Konto, seit Abschnitt 28): Die Seite schickt `apikey` und `Authorization: Bearer <Zugangstoken>`, die Funktion fragt beim Auth-Server nach, wer das ist (ohne Anmeldung oder Sitzung abgelaufen 401 `not_signed_in`; Auth-Server nicht erreichbar, nach 8 Sekunden ohne Antwort, gestört, überlastet (429) oder `apikey` abgelehnt (401 vom Gateway) 502 `auth_error` mit Zeile `tester_request auth …` im Log; E-Mail nicht bestätigt oder anonymes Konto 403 `email_not_confirmed` – jeweils ohne Datenbank). Die **E-Mail-Adresse kommt aus dem Konto**, ein Feld `email` in der Anfrage zählt nicht. Reihenfolge: Bot-Falle → Felder → Einstellungen → Anmeldung → Datenbank. Antwort `{"ok":true,"new":true}` bzw. `"new":false`, wenn es die Anfrage schon gibt. Speichert die Anfrage (Name, E-Mail des Kontos, „Was machst du selbstständig?“, Gerät `iphone`, `android` oder `mac` – `browser` nimmt die Funktion seit dem 5. Dezember 2026 nicht mehr an: 400 `invalid_device`, Abschnitt 30) und schickt bei einer **neuen** Anfrage eine Mail an `TESTER_NOTIFY_TO` – Antwort-an ist die Person; der Link zur Plan-Seite steht oben, der Freitext der Person nur als Zitat („> …“) darunter (er kann keine eigenen Links als unsere Zeilen tarnen). Zu lange Eingaben weist die Funktion ab, bevor sie sie säubert (Name > 400, Text > 2000, Gerät > 20 Zeichen); Namen mit Link oder E-Mail-Adresse (`@`, `/`, `<`, `www.`, `name.de` …, auch mit Vollbreiten-Zeichen wie `．` `＠` oder unsichtbaren Zeichen vor dem Punkt) → `invalid_name`. Bremse in der Datenbank (3 je IP in 24 Stunden, 40 insgesamt pro Stunde). Gespeichert wird nur ein HMAC-Hash der IP (IP aus `cf-connecting-ip`, sonst erster Eintrag von `x-forwarded-for`, nur wenn sie wie eine IP aussieht) – die IP selbst nie, auch nicht im Log. **Klappt die Mail an `TESTER_NOTIFY_TO` nicht, antwortet die Funktion trotzdem mit 200** – die Anfrage ist gespeichert und steht auf lunaxora.de/Plan/; im Log steht nur der Fehler, ohne Angaben zur Person.
- **kind `tester_decision`** (Block „Tester-Anfragen“ auf lunaxora.de/Plan/): nur angemeldet als `TESTER_ADMIN_EMAIL`. Annehmen → Mail mit Anleitung (iPhone/TestFlight, Android-APK, Mac-App `https://lunaxora.de/Tester/lunaxora-mac.dmg` „für Macs mit Apple-Chip (M1 oder neuer)“ mit den Schritten für die Warnung von macOS – Abschnitt 30; kein Browser-Link mehr) und – nur wenn es noch kein bestätigtes Konto mit der Adresse gibt (ältere Anfragen) – persönlichem Code, Pro bis 28. Februar 2027; ablehnen → freundliche Absage mit Link zur Warteliste (grüßt nur mit „Hallo,“ – ohne den Namen aus dem Formular). Klappt die Mail nicht, bleibt die Entscheidung gespeichert – dieselbe Entscheidung nochmal schickt die Mail erneut.
- **Spam** (Knopf „Spam – ohne Mail löschen“ auf lunaxora.de/Plan/): `tester_decision` mit `spam: true` (genau `true`, `approve` zählt dann nicht) löscht eine offene oder abgelehnte Anfrage über `tester_request_delete` – **ohne Mail**. Antwort 200 `{"ok":true,"status":"deleted"}`, 404 `not_found`, 409 `already_decided` (schon angenommen – bleibt). Gleiche Anmelde-Prüfung wie beim Entscheiden.
- Secrets (alle optional): `TESTER_NOTIFY_TO` (wer neue Anfragen bekommt, Standard `kontakt@lunaxora.de`, mehrere mit Komma), `TESTER_ADMIN_EMAIL` (wer entscheiden darf, Standard `kontakt@lunaxora.de`), `TESTER_TESTFLIGHT_URL` (öffentlicher TestFlight-Link `https://testflight.apple.com/join/…` – ohne steht in der Mail nur, dass der Link nachkommt; der frühere Zusatz „bis dahin geht alles im Browser“ ist seit dem 5. Dezember 2026 weg), `TESTER_IP_SALT` (geheimer Schlüssel für den Hash der IP, z. B. `openssl rand -hex 32`; ohne nimmt die Funktion den Server-Schlüssel `SUPABASE_SERVICE_ROLE_KEY`. Wer ihn wechselt, setzt die Bremse je IP für 24 Stunden zurück).

## 11. Steuern

**Finanzen → Steuer-Topf** (bzw. `/finanzen/steuern`): wie viel du ungefähr zurücklegen solltest (Prozent vom Gewinn, wählbar 15–35 %), wo du bei der Kleinunternehmer-Grenze stehst (25.000 € Vorjahr / 100.000 € laufendes Jahr) bzw. – ohne Kleinunternehmerregelung – die geschätzte Umsatzsteuer. Für die Steuerberatung gibt es alles als ZIP: Jahresübersicht (PDF), Rechnungen und Ausgaben als Excel-taugliche CSV-Listen und alle Belege.

Einrichtung: Datenbank-Skript `20261114090000_tax.sql` ausführen (Abschnitt 3). Ohne das Skript funktioniert die Seite trotzdem – nur der gewählte Prozentsatz und die Umsatzsteuer bei Ausgaben werden nicht gespeichert.

Gut zu wissen: Alle Zahlen sind eine grobe Orientierung aus deinen Aufträgen und Ausgaben, keine Steuerberatung. Einnahmen zählen ab „Abgeschlossen“ (wie in Finanzen), nicht ab Zahlungseingang.

## 12. Abo (Gratis / Pro / Business)

Nach dem Skript `20261116090000_plans.sql` bekommt jeder Nutzer beim nächsten Öffnen **14 Tage Pro gratis** (auch bestehende Nutzer). Danach gilt **Gratis** – außer es gibt ein bezahltes Abo. Übersicht in der App: **Profil → Abo**.

| Abo | Preis | Luna-Nachrichten | Belege auslesen | Vorlesen* |
|---|---|---|---|---|
| Gratis | 0 € | 15 | 3 | 30 |
| Testphase (14 Tage) | – | 50 | 20 | 70 |
| Pro | 23,99 €/Monat oder 239,90 €/Jahr | 100 | 50 | 120 |
| Business | 60 €/Monat oder 600 €/Jahr | 500 | 250 | 600 (ganzes Team) |
| Teams | 250 €/Monat oder 2.500 €/Jahr | 2.000 | 1.000 | 2.400 (ganzes Team) |

\* je Monat; einmal Vorlesen = ein Abschnitt bis 400 Zeichen (etwa eine kurze Antwort).

Pro, Business und die Testphase haben alle Pro-Funktionen: E-Mails direkt aus Lunaxora, Angebote online annehmen lassen, 1. und letzte Mahnung, Steuer-Export als ZIP, TikTok verbinden, Kalender-Abo, PDFs ohne „Erstellt mit Lunaxora“. Die Grenzen stehen in `nexora_limit()` (Skript `20261117090000_plan_tiers.sql`) und in `LIMITS` in `src/features/plan/plan-logic.ts` – ein Test prüft, dass beide gleich sind.

Einrichtung:

1. Datenbank-Skripte `20261116090000_plans.sql` und `20261117090000_plan_tiers.sql` ausführen (Abschnitt 3).
2. Die Server-Funktionen `assistant` und `mail` neu einspielen (Abschnitt 4 bzw. 10) – sie zählen bzw. prüfen das Abo. Ohne neue Version gilt dort einfach keine Grenze.

**Dich selbst (oder Tester) dauerhaft auf Pro stellen** – im SQL Editor, E-Mail-Adresse anpassen (für Business `'pro'` durch `'business'` ersetzen):

```sql
insert into public.subscriptions (user_id, status, source, tier)
select id, 'active', 'manual', 'pro' from auth.users where email = 'deine@mail.de'
on conflict (user_id) do update set status = 'active', source = 'manual', tier = excluded.tier, current_period_end = null;
```

Zurück auf Gratis: `update public.subscriptions set status = 'expired' where user_id = (select id from auth.users where email = 'deine@mail.de');`

Bezahlt wird über **Stripe** (Abschnitt 14) – Stripe meldet jede Änderung an die Server-Funktion `billing`, die diese Einträge dann automatisch setzt. In den Handy-Apps (iPhone/Android) sind die Bezahl-Knöpfe ausgeblendet: Apple und Google verlangen dort ihre eigenen In-App-Käufe – das kommt mit der Veröffentlichung in den Stores.

## 13. Wichtig zum Testen: E-Mail-Versand

Ohne eigenen E-Mail-Server verschickt Supabase nur **sehr wenige E-Mails pro Stunde** und **nur an Adressen von Mitgliedern eures Supabase-Teams**. Zum Testen also mit der E-Mail-Adresse registrieren, mit der ihr bei Supabase angemeldet seid.

Vor dem Start mit echten Nutzern braucht ihr einen eigenen Versand (**Authentication → Emails → SMTP Settings**), z. B. über einen Anbieter wie Resend oder das Postfach eurer Domain.

## 14. Bezahlen mit Stripe

Auf **Profil → Abo** (Mac-App; die Browser-Version gibt es seit dem 5. Dezember 2026 nicht mehr) wählt man Monatlich/Jährlich und tippt **Pro holen** bzw. **Business holen**. Die Bezahlseite von Stripe öffnet sich im Browser (Karte, SEPA-Lastschrift, Apple Pay, Google Pay, PayPal – je nachdem, was du in Stripe einschaltest). Nach der Zahlung meldet Stripe das Abo an die Server-Funktion `billing`, die es in die Tabelle `subscriptions` einträgt; die App lädt es neu, sobald man zurückkommt. Mit **Abo verwalten oder kündigen** öffnet sich das Stripe-Kundenportal (kündigen, Pro ↔ Business wechseln, Zahlungsart ändern, Rechnungen herunterladen). Rechnungen und Belege verschickt Stripe selbst per E-Mail.

> Erst alles im **Testmodus** (Sandbox) von Stripe einrichten und testen – dort fließt kein echtes Geld. Für echte Zahlungen dieselben Schritte danach im **Live-Modus** wiederholen (Schritt 7).

**1. Stripe-Konto**

1. Auf [stripe.com](https://stripe.com) ein Konto anlegen und die Geschäftsdaten ausfüllen (Name, Anschrift, Bankkonto für Auszahlungen).
2. **Settings → Business → Public details:** Name „Lunaxora“, Support-E-Mail, Webseite `https://lunaxora.de` – das sehen Kunden auf der Bezahlseite und der Rechnung.
3. **Kleinunternehmer:** **Stripe Tax nicht einschalten** und keine Steuersätze anlegen. Unter **Settings → Billing → Invoices** in die Fußzeile (Default footer) schreiben: `Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.` – dann steht der Satz auf jeder Rechnung.
4. **Settings → Payment methods:** die Zahlarten einschalten, die du anbieten willst (Karte ist immer dabei; SEPA-Lastschrift, PayPal, Apple Pay, Google Pay empfohlen).

**2. Produkte und Preise**

**Product catalog → Add product** – drei Produkte mit je zwei Preisen (wiederkehrend, Währung EUR). Den **Lookup key** findest du beim Preis unter den erweiterten Optionen („More options“ / „Advanced“) – er muss genau so heißen, daran findet die App den Preis:

| Produkt | Preis | Abrechnung | Lookup key |
|---|---|---|---|
| Lunaxora Pro | 23,99 € | monatlich | `pro_month` |
| Lunaxora Pro | 239,90 € | jährlich | `pro_year` |
| Lunaxora Business | 60,00 € | monatlich | `business_month` |
| Lunaxora Business | 600,00 € | jährlich | `business_year` |
| Lunaxora Teams | 250,00 € | monatlich | `teams_month` |
| Lunaxora Teams | 2.500,00 € | jährlich | `teams_year` |

Die Beträge müssen zu `PRICES` in `src/features/plan/plan-logic.ts` passen (Stand 2.12.2026: Business und Teams gesenkt). **Preis ändern:** Stripe-Preise lassen sich nicht bearbeiten – beim Produkt einen neuen Preis anlegen, unter „Lookup key“ denselben Schlüssel eintragen und **„Transfer lookup key“** anhaken, dann den alten Preis archivieren. Laufende Abos behalten ihren alten Preis. „Weitere Firma“ (9,99 €) hat noch keinen Stripe-Preis.

Preis ändern: in Stripe einen neuen Preis anlegen und den Lookup key mit „Transfer lookup key“ übernehmen – bestehende Abos behalten ihren alten Preis. Dann auch `PRICES` in `src/features/plan/plan-logic.ts` anpassen (Anzeige in der App).

**3. Kundenportal**

**Settings → Billing → Customer portal** → aktivieren und einstellen:

- **Cancel subscriptions:** an, „At end of billing period“ (Pro bleibt bis zum Ende der bezahlten Zeit).
- **Switch plans:** an – alle drei Produkte mit allen sechs Preisen hinzufügen (so geht der Wechsel Pro ↔ Business ↔ Teams und Monat ↔ Jahr).
- **Update payment methods** und **Invoice history:** an.
- Unten Datenschutz- und AGB-Link eintragen → **Save**.

Unter **Settings → Billing → Subscriptions and emails** einschalten, dass Kunden Rechnungen und Zahlungsbelege per E-Mail bekommen (und eine Erinnerung vor der Verlängerung von Jahresabos).

**4. Datenbank und Server-Funktion**

1. Datenbank-Skript `20261118090000_billing.sql` ausführen (Abschnitt 3).
2. **Edge Functions → Deploy a new function → Via Editor**, Name genau `billing`, Inhalt von [`functions/billing/index.ts`](functions/billing/index.ts) einfügen → **Deploy**.
3. In den Einstellungen der Funktion **Verify JWT** (bzw. „Enforce JWT Verification“) **ausschalten** – Pflicht, denn Stripe meldet sich nicht bei Lunaxora an. Die Funktion prüft Stripes Meldungen über die Signatur und bei allem anderen selbst, ob ein angemeldeter Nutzer fragt.

**5. Webhook (Stripe meldet Zahlungen an Lunaxora)**

1. In Stripe **Developers → Webhooks** (bzw. **Workbench → Webhooks**) → **Add destination / Add endpoint**.
2. Adresse:

   ```
   https://DEIN-PROJEKT.supabase.co/functions/v1/billing/webhook
   ```

3. Ereignisse auswählen: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` (Einnahmen je Kunde, Abschnitt 16) → speichern.
4. Das **Signing secret** des Endpunkts kopieren (beginnt mit `whsec_`).

**6. Schlüssel als Geheimnisse in Supabase** (**Edge Functions → Secrets**)

| Name | Wert |
|---|---|
| `STRIPE_SECRET_KEY` | **Developers → API keys → Secret key** (`sk_test_…` im Testmodus, später `sk_live_…`). Noch sicherer: ein *Restricted key* mit Schreibrecht für Customers, Checkout Sessions und Customer portal sowie Leserecht für Prices und Subscriptions. |
| `STRIPE_WEBHOOK_SECRET` | das Signing secret aus Schritt 5 (`whsec_…`) |

> Beide Schlüssel **niemals** in die App, ins Repository oder in einen Chat – nur als Supabase-Geheimnis.

**Testen:** In der Web-App (`npm run web`) oder Mac-App **Profil → Abo → Pro holen** → auf der Stripe-Seite die Testkarte `4242 4242 4242 4242`, ein beliebiges Datum in der Zukunft und eine beliebige Prüfnummer eingeben → **Abonnieren**. Zurück in Lunaxora steht oben „Pro“ mit Laufzeitende. Danach **Abo verwalten oder kündigen** → kündigen → in der App steht „Gekündigt – läuft noch bis …“. Klappt etwas nicht: in Stripe beim Webhook unter **Event deliveries** nachsehen und in Supabase die Logs der Funktion `billing` öffnen.

**7. Live schalten (echtes Geld)**

1. In Stripe oben vom Test- in den **Live-Modus** wechseln. Produkte/Preise (mit denselben Lookup keys), Kundenportal und Webhook dort noch einmal anlegen – der Live-Webhook hat ein eigenes `whsec_…`.
2. In Supabase `STRIPE_SECRET_KEY` und `STRIPE_WEBHOOK_SECRET` durch die Live-Werte ersetzen.
3. Vorher die rechtlichen Seiten fertig haben (AGB, Widerrufsbelehrung mit Zustimmung zum sofortigen Start, Kündigungsbutton, Datenschutz mit Stripe als Zahlungsdienstleister).

Tester, die in der Testphase von Hand auf Pro gestellt wurden (Abschnitt 12), sind von Stripe unberührt – die Funktion ändert nur Einträge, die zu einem Stripe-Abo gehören bzw. von Stripe gemeldet werden.

## 15. Neue Kunden per Datenschutz-Link

Neue Kunden entstehen in Lunaxora nur noch über den Kunden selbst: Unter **Kunden → Neuen Kunden einladen** gibt der Nutzer nur die E-Mail-Adresse ein und tippt **Datenschutzerklärung schicken**. Der Kunde bekommt eine E-Mail mit einem Link auf `https://lunaxora.de/Kunde/?einladung=…`, trägt dort Name, Anschrift und (optional) Firma und Telefon ein und bestätigt die Datenschutzerklärung. Erst beim Abschicken entsteht der Kunde – mit Zeitpunkt der Bestätigung und welcher Datenschutzerklärung (eigener Link oder Muster). Bis dahin speichert Lunaxora nur die E-Mail-Adresse; offene Links stehen in der Kundenliste unter „Wartet auf Daten“ (erneut senden oder löschen). Ein Link gilt 30 Tage.

Die Datenschutzerklärung auf der Kundenseite ist entweder der eigene Link aus **Firma → Datenschutz** oder – ohne Link – die Standard-Datenschutzerklärung von Lunaxora ([`web-kunde/datenschutz.html`](../web-kunde/datenschutz.html), liegt als `https://lunaxora.de/Kunde/datenschutz.html` neben dem Formular). Sie trägt Name, Anschrift und E-Mail aus den Firmendaten als Verantwortlichen ein (die müssen dann ausgefüllt sein) und nennt Lunaxora und die Dienstleister (Supabase, webgo, Anthropic, Groq, ElevenLabs) als Auftragsverarbeiter. Ändert sich an den Dienstleistern etwas, den Text dort anpassen. Muster, keine Rechtsberatung.

Der Datenschutz-Link geht in **jedem Abo** (auch Gratis) – er läuft über dieselbe Funktion `mail` wie Abschnitt 10, die Grenzen (20 pro Stunde, 100 pro Tag) gelten mit. Empfänger und Text legt die Funktion selbst fest, die App kann darüber also keine beliebigen E-Mails verschicken.

Einrichtung:

1. Datenbank-Skript `20261119090000_customer_invites.sql` ausführen (Abschnitt 3).
2. Funktion `mail` neu einspielen: **Edge Functions → mail → Code** → Inhalt von [`functions/mail/index.ts`](functions/mail/index.ts) komplett ersetzen → **Deploy**. Die Secrets aus Abschnitt 10 bleiben. Optional: Secret `INVITE_URL`, falls die Kundenseite woanders liegt (Standard `https://lunaxora.de/Kunde`).
3. Funktion `assistant` genauso neu einspielen ([`functions/assistant/index.ts`](functions/assistant/index.ts)) – damit Luna nach der E-Mail-Adresse fragt, statt Kunden direkt anzulegen.
4. **Kundenseite ins Internet stellen** (nur eine einzige Datei, wie die Angebotsseite in Abschnitt 9):
   Am einfachsten: `bash scripts/web-hochladen.sh kunde` – baut beide Dateien und lädt sie per SFTP in den Ordner `Kunde` (wie bei der Angebotsseite, fragt das Passwort ab). Ohne Skript:
   1. Im Projektordner `bash scripts/web-kunde-bauen.sh` ausführen. Das Skript baut `dist-kunde/index.html` (Formular) und `dist-kunde/datenschutz.html` (Standard-Datenschutzerklärung) aus dem Ordner [`web-kunde/`](../web-kunde) (setzt Supabase-Adresse und Publishable Key aus der `.env` ein).
   2. Beim Hoster im Ordner der Domain `lunaxora.de` einen Ordner `Kunde` anlegen (großes K, wie in der E-Mail) und beide Dateien dort hineinladen – in den Hauptordner nie, dort liegt die Homepage.
   3. Test: `https://lunaxora.de/Kunde/` öffnen – „Bitte öffnen Sie den Link aus Ihrer E-Mail“ erscheint (ohne Link aus einer E-Mail ist das richtig).
5. In der App unter **Firma** Name, Anschrift und E-Mail eintragen oder den Link zur eigenen Datenschutzerklärung.

Testen: **Kunden → Neuen Kunden einladen** → eigene zweite E-Mail-Adresse eintragen → **Datenschutzerklärung schicken** → in der E-Mail auf den Link → Daten eintragen, Haken setzen, **Daten absenden** → in der App unter **Kunden** erscheint der neue Kunde (Liste neu öffnen).

Ändert sich etwas an der Kundenseite oder der Datenschutzerklärung (`web-kunde/`), Schritt 4 wiederholen.

## 16. Kosten und Einnahmen pro Konto

Die Funktion `assistant` speichert bei jeder bezahlten Anfrage, was sie verbraucht hat – Luna-Nachrichten und Belege (Claude: Tokens), Vorlesen (ElevenLabs: Zeichen) und Sprache → Text (Groq: Sekunden) – zusammen mit dem Konto. Die Preise rechnet die Datenbank beim Ansehen aus der Preisliste aus.

Einrichtung:

1. Datenbank-Skripte `20261121090000_kosten.sql` und danach `20261122090000_einnahmen.sql` ausführen (Abschnitt 3).
2. Funktion `assistant` neu einspielen: **Edge Functions → assistant → Code** → Inhalt von [`functions/assistant/index.ts`](functions/assistant/index.ts) komplett ersetzen → **Deploy**. Neue Secrets braucht es nicht (`SUPABASE_SERVICE_ROLE_KEY` stellt Supabase selbst bereit). Gezählt wird ab dann – frühere Anfragen fehlen.
3. **ElevenLabs-Preis anpassen** (der eingetragene ist nur geschätzt): **SQL Editor** →
   `update kosten.preise set usd_1000_zeichen = 0.11 where modell = 'eleven_v4_turbo';`
   mit deinem Wert = Tarifpreis in $ ÷ Credits im Tarif × Credits pro Zeichen × 1000. Den Dollarkurs genauso: `update kosten.einstellungen set eur_pro_usd = 0.86;`

Ansehen: **Table Editor** → oben links Schema **kosten** wählen, oder im **SQL Editor**:

| Abfrage | Zeigt |
|---|---|
| `select * from kosten.pro_konto;` | jedes Konto: Abo, Einnahmen, Kosten und Gewinn (Monat / Vormonat / gesamt in €), Abo-Wert pro Monat, Luna-Nachrichten, Belege, Vorlese-Zeichen und Sprach-Minuten diesen Monat |
| `select * from kosten.pro_kunde;` | wie oben, Business-Teams (Inhaber + Mitglieder) zusammengerechnet |
| `select * from kosten.zahlungen order by bezahlt_am desc;` | jede eingegangene Zahlung |
| `select * from kosten.pro_monat;` | je Monat, Konto und Art |
| `select * from kosten.einzeln;` | jede einzelne Anfrage mit Preis |

**Einnahmen:** `einnahmen_…` = was wirklich eingegangen ist. Stripe trägt jede bezahlte Rechnung selbst ein – dafür muss der Webhook (Abschnitt 14) auch `invoice.paid` melden und `billing` neu eingespielt sein. Zahlungen von Hand (z. B. Überweisung):
`insert into kosten.zahlungen (user_id, betrag_eur, intervall, stufe, beschreibung) values ((select id from auth.users where email = 'kunde@beispiel.de'), 23.99, 'month', 'pro', 'Überweisung');`
`abo_wert_monat_eur` = was ein laufendes, bezahltes Abo pro Monat bringt (Jahresabo ÷ 12; Testphase und Gutscheine 0 €), Preise in `kosten.abo_preise`. `gewinn_monat_eur` = Abo-Wert − Kosten diesen Monat, `gewinn_gesamt_eur` = alle Einnahmen − alle Kosten. Stripe-Gebühren sind nicht abgezogen.

Ändert ein Anbieter seine Preise, die Zeile in `kosten.preise` anpassen – alle Übersichten rechnen sofort mit dem neuen Preis. Ein neues Modell (z. B. über das Secret `ASSISTANT_MODEL`) braucht eine eigene Zeile; bis dahin zählt `anfragen_ohne_preis` in `kosten.pro_konto` mit.

Das Schema `kosten` ist über die App-API nicht erreichbar – Nutzer sehen weder eigene noch fremde Kosten und Einnahmen, nur im Dashboard sind sie sichtbar. Wird ein Konto gelöscht, verschwinden seine Einträge mit.

## 17. Rechtstexte und Kündigungsbutton („Verträge hier kündigen“)

Vor dem Start Pflicht: Datenschutzerklärung der App, AGB, AV-Vertrag und der Kündigungsbutton nach § 312k BGB.

- **Texte:** `web-recht/datenschutz.html`, `web-recht/agb.html`, `web-recht/avv.html` → auf lunaxora.de in den Ordner `App/`
  (`bash scripts/web-hochladen.sh recht` oder von Hand). Vor dem Start von einer Anwältin / einem Anwalt prüfen lassen.
- **Registrierung:** Ohne Häkchen bei „Ich stimme den AGB und dem AV-Vertrag zu“ kein Konto. Fassung und Zeitpunkt
  stehen am Konto (Authentication → Users → User Metadata: `terms_version`, `terms_accepted_at`).
  Neue Fassung der Texte → `TERMS_VERSION` in `src/features/legal/legal-logic.ts` **und** in `js/konto.js` der Website
  (Registrierung auf lunaxora.de, Abschnitt 28) hochsetzen. Stand 6. Dezember 2026: `2026-12-05` (AGB vom 5. Dezember 2026).
  Die AVV vom 6. Dezember 2026 ändert nur Anlage 2 (Apple und Google statt Expo für Push, Abschnitt 31); für den Wechsel
  von Unterauftragsverarbeitern gilt AVV § 9.
- **App:** Profil → Rechtliches (Verträge hier kündigen, AGB, Datenschutz, AV-Vertrag, Impressum) und Profil → Abo
  („Verträge hier kündigen“).
- **Widerrufsfunktion** (§ 356a BGB, seit 19.06.2026 Pflicht): dieselbe Seite mit `?widerrufen`
  (lunaxora.de/kuendigen/?widerrufen, „Vertrag widerrufen“ → „Widerruf bestätigen“), in der App unter Profil → Rechtliches
  und Profil → Abo. Nach einem Widerruf (effect `withdrawal`): prüfen, ob die 14 Tage noch liefen, dann Abo beenden und
  Geld zurück (Stripe → Zahlung → Erstatten), abzüglich Wertersatz, falls der Kunde den sofortigen Beginn verlangt hat.
- **Kündigungsseite** lunaxora.de/kuendigen/ (Quelle `web-kuendigen/`), ohne Anmeldung:
  1. Skript `20261205090000_kuendigung.sql` im SQL Editor ausführen.
  2. Funktion `mail` neu einspielen (kind `cancellation`). Optional Secret `CANCEL_COPY_TO`
     (Kopie jeder Kündigung, Standard `kontakt@lunaxora.de`).
  3. Seite hochladen: `bash scripts/web-hochladen.sh kuendigen` (setzt Supabase-Adresse und Publishable Key ein,
     lädt `index.html` und `.htaccess` hoch).
- **Was nach einer Kündigung zu tun ist** (vorerst von Hand): Die Kopie kommt an kontakt@lunaxora.de.
  Stripe-Abo: Stripe-Dashboard → Kunde → Abo → „Abo kündigen“ → „Am Ende des aktuellen Zeitraums“.
  Danach in Supabase markieren:
  ```sql
  update public.contract_cancellations set done_at = now() where email = 'kunde@example.com' and done_at is null;
  ```
  Offene Kündigungen ansehen:
  ```sql
  select received_at, name, email, contract, kind, effect, ends_on, mailed_at from public.contract_cancellations
   where done_at is null order by received_at;
  ```
  Abos aus App Store / Google Play kündigt der Kunde selbst im Store; die Bestätigung sagt ihm, wo.
  „Ganzes Konto“: erst löschen, wenn der Kunde das per Antwort auf die Bestätigung bestätigt hat
  (am einfachsten löscht er es selbst in der App, Abschnitt 18; sonst „Von Hand löschen“ dort).

## 18. Konto in der App löschen (App Store 5.1.1(v))

Apple verlangt: Wer in der App ein Konto anlegen kann, muss es dort auch löschen können. In der App:
**Profil → Konto → „Konto löschen“** (`src/features/account/`). Die Seite zeigt, was gelöscht wird, erinnert an den
Export (Finanzen → Steuern → „Alles als ZIP“), warnt bei laufendem Abo und bei Teams und verlangt zur Bestätigung die
E-Mail-Adresse des Kontos. Danach meldet sie ab und zeigt „Konto gelöscht“.

**Einrichten (einmalig):**
1. Skript [`migrations/20261206090000_konto_loeschen.sql`](migrations/20261206090000_konto_loeschen.sql) im SQL Editor
   ausführen (Voraussetzung: alle Skripte bis `20261205090000_kuendigung.sql`).
2. **Edge Functions → Deploy a new function → Via Editor**, Name genau `account`, Inhalt von
   [`functions/account/index.ts`](functions/account/index.ts) → **Deploy**. In den Einstellungen der Funktion
   **Verify JWT** ausschalten (die Funktion prüft die Anmeldung selbst). Keine eigenen Secrets nötig.
3. Funktion `billing` neu einspielen (Stripe-Meldungen zu gelöschten Konten werden jetzt bestätigt statt
   tagelang wiederholt).
4. Seit Abschnitt 28: Funktion `account` neu einspielen – sie trägt beim Löschen auch von der Warteliste der Website aus.
   Keine neuen Secrets. Optional `WAITLIST_FUNCTION_URL` (Standard: Funktion `waitlist` im Wartelisten-Projekt,
   `https://foqjsghohiykixqtruwq.supabase.co/functions/v1/waitlist`; `aus` = nicht austragen).
5. Seit „Verbindungen je Firma“ (Abschnitt 5): Funktion `account` neu einspielen – **nach** `social` und `ads`, **vor**
   dem Skript `20261222090000_konten_pro_firma.sql`. Verify JWT bleibt aus, keine neuen Secrets.

**Was beim Löschen passiert** (Funktion `account`, `mode: "delete"`):
1. Prüfen: angemeldet, E-Mail richtig abgetippt, **kein laufendes Stripe-Abo**. Läuft eins (nicht gekündigt), bricht
   sie mit `subscription_active` ab – sonst würde Stripe weiter abbuchen. Die App bietet dann das Stripe-Kundenportal
   („Im Kundenportal kündigen“, wirkt sofort) und „Verträge hier kündigen“ an. Ein gekündigtes Abo, das noch bis zum
   Zeitraumende läuft, hält nicht auf (es endet dann sofort, ohne Erstattung – AGB § 13).
   Abos aus App Store / Google Play halten auch nicht auf; die App sagt, dass man sie im Store kündigen muss.
2. `account_delete_prepare`: Abo noch einmal prüfen, Kündigung „Mein ganzes LUNAXORA-Konto“ als erledigt markieren,
   Einträge zum Missbrauchsschutz löschen, Kalender-Links der Teams, in denen die Person Mitglied war, ungültig machen
   (wie beim Entfernen aus dem Team), Besitz an Dateien im Speicher lösen.
3. TikTok-Zugang bei TikTok zurückziehen (über die Funktion `social`) und Google-Ads-Zugang bei Google (über die
   Funktion `ads`) – Verbindungen gehören der Firma (Abschnitt 5, „Verbindungen je Firma“). Deshalb erst mit dem
   Service-Schlüssel nachsehen, welche **eigenen** Firmen (erste und weitere) TikTok bzw. Google Ads verbunden haben
   (`user_id=in.(…)`), dann je solcher Firma **einmal** trennen – mit der Anmeldung des Nutzers und dem Header
   `x-lunaxora-company` = diese Firma, nacheinander (steckt dasselbe Konto bzw. dieselbe Google-Anmeldung in zwei
   eigenen Firmen, wird es beim Anbieter erst beim letzten Trennen zurückgezogen). **Nie ohne Header und nie für Firmen, in denen die Person nur Teammitglied
   ist** – sonst wäre die Verbindung des Arbeitgebers weg. Was ein Teammitglied in der Firma des Teams verbunden hat,
   bleibt deshalb dort; die Löschen-Seite sagt das im Hinweis „Du verlässt das Team …“ (trennen kann die Firma, den
   Zugriff auf das eigene TikTok-/Google-Konto kann die Person selbst entziehen). Instagram wird wie bisher nicht zurückgezogen (die Zeile geht
   mit der Firma). Fehler halten nicht auf; im Log stehen nur Anzahlen (`"tiktok"`, `"google_ads"`, bei Fehlern
   `"tiktok_failed"` / `"google_ads_failed"`), keine Firmen-IDs.
4. Alle Belege im Speicher `receipts` und alle Dokumente im Speicher `business-files` der eigenen Firmen löschen
   (Ordner = Firmen-ID; erste Firma und weitere).
5. Von der **Warteliste der Website** austragen (Abschnitt 29): Funktion `waitlist` im Wartelisten-Projekt,
   `{"action":"account_leave"}`, mit der Anmeldung des Nutzers aus der Lösch-Anfrage – die Warteliste prüft sie selbst
   beim Auth-Server der App. Deshalb direkt vor dem Konto (danach gilt die Anmeldung nicht mehr). Nur „best effort“:
   klappt es nicht (8 Sekunden Zeitlimit), wird das Konto trotzdem gelöscht. Im Log der Funktion `account` steht
   `"waitlist"`: `removed` (ausgetragen), `not_listed` (stand nicht drauf), `failed` (nicht geklappt – dann von Hand,
   siehe unten „Austragen hat nicht geklappt“) oder `skipped` (Konto ohne E-Mail bzw. abgeschaltet) – ohne E-Mail-Adresse.
   Bei `failed` steht zusätzlich `"waitlist_ref"` im Log: die ersten 16 Zeichen des SHA-256-Hashs der Adresse (klein
   geschrieben) – nie die Adresse selbst; das Konto ist da schon gelöscht.
6. Konto über die Auth-Admin-API löschen. Den Rest löscht die Datenbank selbst (`on delete cascade`): Profil,
   Abo-Eintrag, Kontingent, Geräte, Push-Tokens, alle eigenen Firmen mit Kunden, Aufträgen, Rechnungen, Finanzen,
   Terminen, Kalender-Link, Logo, To-dos, Lager, Social, ihren TikTok-/Instagram-/Google-Ads-Verbindungen und deren
   Teams – und von der Website
   (Skript `20261217090000_website_konto.sql`) Sprache, Türchen und die Tester-Anfrage mit derselben E-Mail –
   seit Abschnitt 31/32 außerdem die Push-Warteschlange und die eigenen Nachrichten im Tester-Chat samt Lesestand und
   Stummschaltung (Antworten anderer darauf bleiben, nur ohne Zitat).

**Was bleibt:**
- **Unsere Rechnungen an den Kunden** liegen bei Stripe und bleiben dort (Aufbewahrungspflicht). Der Stripe-Kunde
  wird nicht gelöscht.
- **Einnahmen und Kosten** (`kosten.zahlungen`, `kosten.nutzung`) bleiben für unsere Buchhaltung, nur ohne Konto-ID.
- **Kündigungen** (`contract_cancellations`) bleiben als Nachweis, ohne Konto-ID.
- **Löscht ein Teammitglied sein Konto**, bleiben seine Stunden, Abwesenheiten, Einsätze und Chat-Nachrichten bei der
  Firma (die Firma ist dafür verantwortlich, z. B. für die Lohnabrechnung) – die App zeigt „Ehemaliges Mitglied“.
  Belege, die es in der Firma hochgeladen hat, bleiben ebenfalls bei der Firma – genauso TikTok, Instagram und
  Google Ads der Firma, auch wenn das Mitglied sie verbunden hat.
- **Löscht der Inhaber**, verlieren alle Teammitglieder den Zugang; ihre eigenen Konten bleiben.

**Von Hand löschen** (Kunde hat per E-Mail oder Kündigungsseite gebeten und bestätigt):
1. Läuft ein Stripe-Abo: erst in Stripe kündigen.
2. SQL Editor (aufräumen, gibt die Firmen-IDs zurück):
   ```sql
   select public.account_delete_prepare(id) from auth.users where email = 'kunde@example.com';
   ```
3. Storage → `receipts` und `business-files` → die Ordner mit diesen Firmen-IDs löschen.
4. Authentication → Users → Nutzer → **Delete user**.
5. **Warteliste – Pflicht, nicht vergessen:** Beim Löschen von Hand (Bitte per E-Mail oder über lunaxora.de/kuendigen/)
   läuft die Funktion `account` nicht, also trägt auch niemand von der Warteliste aus. Deshalb im SQL Editor **des
   Wartelisten-Projekts** (Abschnitt 29) `select public.waitlist_account_leave('kunde@example.com');` ausführen
   (`true` = ausgetragen, `false` = stand nicht drauf; gibt einen frei gewordenen Pro-Platz richtig zurück).

**Austragen hat nicht geklappt** (`"waitlist":"failed"` unter **Edge Functions → account → Logs**): Den Wert von
`"waitlist_ref"` aus derselben Log-Zeile nehmen (16 Zeichen, z. B. `3f2a…`) und im SQL Editor **des
Wartelisten-Projekts** erst nachsehen, dann austragen:
```sql
select email, place from public.waitlist
where left(encode(sha256(convert_to(email, 'UTF8')), 'hex'), 16) = '<waitlist_ref>';

select public.waitlist_account_leave(email) from public.waitlist
where left(encode(sha256(convert_to(email, 'UTF8')), 'hex'), 16) = '<waitlist_ref>';
```
Keine Zeile = die Adresse stand nicht (mehr) auf der Liste – nichts zu tun.

**Prüfen nach dem Einrichten** (ohne etwas zu löschen):
```sql
select proname from pg_proc where proname in ('account_deletion_info', 'account_delete_prepare');   -- 2 Zeilen
select public.account_deletion_info(id) from auth.users where email = 'du@example.com';           -- was passieren würde
```

## 19. Dokumente (Gewerbe, ELSTER-Zertifikat, Versicherungen, Verträge)

Menüpunkt **Dokumente** (`src/features/vault/`): Gewerbeanmeldung, ELSTER-Zertifikat (.pfx) und Aktivierungsbrief,
Steuernummer-Brief, Versicherungen, Verträge, Nachweise – als PDF, Foto, .pfx/.p12, Word oder Excel (höchstens 20 MB,
500 Dateien je Firma). Mit „Gültig bis“ zeigt die Seite, was bald abläuft. **Nur Inhaber und Mitgründer** sehen den
Bereich – Mitarbeiter nie, auch nicht mit Rechten (das prüft die Datenbank, nicht nur die App).

**Einrichten (einmalig):**
1. Skript [`migrations/20261207090000_dokumente.sql`](migrations/20261207090000_dokumente.sql) im SQL Editor ausführen
   (Voraussetzung: alle Skripte bis `20261206090000_konto_loeschen.sql`). Es legt die Tabelle `business_files` und den
   privaten Speicher `business-files` an (Ordner = Firmen-ID).
2. Funktion `account` neu einspielen (löscht beim Konto-Löschen auch diese Dateien).
3. Funktion `assistant` neu einspielen (Luna kann die Seite „Dokumente“ öffnen).

**Prüfen nach dem Einrichten:**
```sql
select id, public, file_size_limit from storage.buckets where id = 'business-files';       -- false, 20971520
select count(*) from pg_policies where policyname like 'business_files_%';                  -- 8
```

Passwörter gehören nicht in die Dokumente – die App warnt, wenn in Name oder Notiz „Passwort“ oder „PIN“ steht.

## 20. Bezahlen in den Handy-Apps (App Store, Google Play)

In der **iPhone- und Android-App** kauft man das Abo als **Kauf in der App** (expo-iap: StoreKit 2 bzw. Google Play Billing) – Apple und Google verlangen das für digitale Abos. In der Mac-App bleibt es bei Stripe (Abschnitt 14). Ablauf: **Profil → Abo → Pro holen** → der Store zeigt Preis und Zeitraum → nach dem Kauf schickt die App die Kauf-Kennung an die Server-Funktion `store` → die fragt **direkt bei Apple bzw. Google** nach, ob der Kauf echt ist und zu diesem Lunaxora-Konto gehört, und trägt das Abo in `subscriptions` ein (`source = 'apple'` bzw. `'google'`) → erst dann schließt die App den Kauf ab. Verlängerungen, Kündigungen und Erstattungen melden Apple und Google selbst an `store`; die Funktion holt dann jedes Mal den aktuellen Stand bei Apple bzw. Google.

- **Nie zwei Abos:** Läuft ein Stripe-Abo, ein Gutschein, ein Admin-Zugang oder ein Abo im anderen Store, zeigt die App keinen Kaufknopf, sondern einen Hinweis. Der Server prüft es noch einmal (409); Stripe lehnt einen Kauf ab, solange ein Store-Abo läuft (`store_plan`). Ein doppelter Kauf bei Google Play wird nicht bestätigt – Google erstattet ihn nach 3 Tagen von selbst.
- **Käufe wiederherstellen:** Knopf auf der Abo-Seite (Pflicht bei Apple) – fragt den Store nach allen Käufen und lässt sie neu prüfen.
- **Konto im Kauf:** Jeder Kauf trägt die Lunaxora-Konto-ID (Apple `appAccountToken`, Google `obfuscatedAccountId`). Ein Kauf schaltet nie ein anderes Konto frei.
- **Preise:** Die App zeigt die Preise aus dem Store. Sie enthalten die Umsatzsteuer, die Apple bzw. Google abführen – ausgezahlt wird der Betrag nach Steuer und Provision. Kaufknöpfe erscheinen erst, wenn der Store das Produkt kennt; vorher steht „Bezahlen in der App kommt bald“.

> Erst alles mit **Testkäufen** einrichten (Apple: Sandbox/TestFlight, Google: Lizenztester) – dort fließt kein echtes Geld. Die Funktion merkt sich Testkäufe (`store_environment` = `sandbox` bzw. `test`).

**1. Datenbank und Server-Funktionen**

1. Skript [`migrations/20261208090000_store_abos.sql`](migrations/20261208090000_store_abos.sql) im SQL Editor ausführen (Voraussetzung: alle Skripte bis `20261207090000_dokumente.sql`). Es legt die Spalten `store_original_id`, `store_product_id`, `store_environment` an und sperrt Gutscheine, solange ein Store-Abo läuft.
2. **Edge Functions → Deploy a new function → Via Editor**, Name genau `store`, Inhalt von [`functions/store/index.ts`](functions/store/index.ts) → **Deploy**. **Verify JWT ausschalten** (Apple und Google melden sich nicht an; Käufe aus der App prüft die Funktion selbst).
3. Funktion `billing` neu einspielen (lehnt Stripe-Käufe bei laufendem Store-Abo ab).

**2. Produkte – in beiden Stores dieselben IDs wie die Stripe-Lookup-Keys**

| Produkt-ID | Tarif | Zeitraum |
|---|---|---|
| `pro_month` / `pro_year` | Pro | 1 Monat / 1 Jahr |
| `business_month` / `business_year` | Business | 1 Monat / 1 Jahr |
| `teams_month` / `teams_year` | Teams | 1 Monat / 1 Jahr |

„Weitere Firma“ (9,99 €) gibt es noch nicht als Kauf in der App (auch noch nicht in Stripe).

**3. Apple (App Store Connect)**

1. Vorher: **Paid Apps Agreement** unterschreiben und Bank- und Steuerdaten eintragen (**Business**), außerdem am **App Store Small Business Program** teilnehmen (beim Kauf in der App 15 % statt 26 % Provision nach den EU-Bedingungen).
2. **App → Monetization → Subscriptions → Subscription Group** „Lunaxora“ anlegen, darin die sechs Abos aus der Tabelle (Product ID genau so, Dauer, Preis für Deutschland, deutscher Anzeigename und Beschreibung, Screenshot für die Prüfung). **Family Sharing** ausgeschaltet lassen.
3. **Stufen in der Gruppe** (oben = höchste): Teams (Monat und Jahr), dann Business, dann Pro. Ein Wechsel nach oben gilt sofort, nach unten zum nächsten Verlängerungstermin – das regelt Apple.
4. **Users and Access → Integrations → In-App Purchase** → Schlüssel erzeugen → die `.p8`-Datei herunterladen (geht nur einmal!). Notieren: **Key ID** und **Issuer ID** (steht oben auf der Seite).
5. **App → App Information → App Store Server Notifications:** bei **Production** und **Sandbox** Version 2 und diese Adresse eintragen:

   ```
   https://DEIN-PROJEKT.supabase.co/functions/v1/store/apple
   ```

6. In der App-Beschreibung bzw. im Feld **License Agreement** auf die AGB verlinken (`https://lunaxora.de/App/agb.html`), Datenschutz-Link wie bisher. Die Abo-Seite der App zeigt AGB, Datenschutz und den Hinweis zur automatischen Verlängerung schon an.

**4. Google (Play Console und Google Cloud)**

1. Vorher: **Zahlungsprofil** (Händlerkonto) in der Play Console einrichten. Google verlangt meist erst einen hochgeladenen App-Build (mit expo-iap), bevor sich Abos anlegen lassen – z. B. im Track „Interner Test“.
2. **Monetarisieren → Produkte → Abos:** je Produkt-ID aus der Tabelle ein Abo mit **einem Basis-Abo** (automatisch verlängernd, 1 Monat bzw. 1 Jahr, Preis), dann **aktivieren**.
3. **Google Cloud Console** (Projekt anlegen oder vorhandenes nehmen): **Google Play Android Developer API** aktivieren → **IAM → Dienstkonten → Dienstkonto erstellen** → **Schlüssel → JSON** herunterladen.
4. **Play Console → Nutzer und Berechtigungen → Neue Nutzer einladen:** die E-Mail des Dienstkontos, für die App die Rechte **„Finanzdaten, Bestellungen und Antworten auf Kündigungsumfragen ansehen“** und **„Bestellungen und Abos verwalten“**.
5. **Echtzeit-Benachrichtigungen:** In Google Cloud **Pub/Sub → Thema** anlegen (z. B. `lunaxora-play`), dem Konto `google-play-developer-notifications@system.gserviceaccount.com` beim Thema die Rolle **Pub/Sub-Publisher** geben. Dazu ein **Abo vom Typ Push** mit dieser Adresse (hinten dein `GOOGLE_RTDN_SECRET` aus Schritt 5):

   ```
   https://DEIN-PROJEKT.supabase.co/functions/v1/store/google?key=DEIN_GOOGLE_RTDN_SECRET
   ```

   Dann in der Play Console **Monetarisierung einrichten → Echtzeit-Entwicklerbenachrichtigungen:** Thema `projects/DEIN-CLOUD-PROJEKT/topics/lunaxora-play` eintragen → **Testbenachrichtigung senden** (in den Logs der Funktion `store` steht dann nichts Rotes).
6. **Einstellungen → Lizenztests:** die Google-Konten der Tester eintragen (Testkäufe ohne echtes Geld).

**5. Schlüssel als Geheimnisse in Supabase** (**Edge Functions → Secrets**)

| Name | Wert |
|---|---|
| `APPLE_IAP_KEY_ID` | Key ID aus Apple-Schritt 4 |
| `APPLE_IAP_ISSUER_ID` | Issuer ID aus Apple-Schritt 4 |
| `APPLE_IAP_PRIVATE_KEY` | der ganze Inhalt der `.p8`-Datei, mit den Zeilen `-----BEGIN PRIVATE KEY-----` und `-----END PRIVATE KEY-----` |
| `APPLE_BUNDLE_ID` | optional, Standard `de.lunaxora.ios` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | der ganze Inhalt der JSON-Datei des Dienstkontos |
| `GOOGLE_PACKAGE_NAME` | optional, Standard `de.lunaxora.app` |
| `GOOGLE_RTDN_SECRET` | ein langes Zufallswort (z. B. aus `openssl rand -hex 24`), dasselbe wie hinten in der Push-Adresse |

> `.p8`-Datei und Dienstkonto-JSON **niemals** in die App, ins Repository oder in einen Chat – nur als Supabase-Geheimnis. Die Dateien danach sicher aufbewahren oder löschen.

**6. App neu bauen**

`expo-iap` steckt in `package.json` und als Plugin in `app.json`. Kauf in der App braucht einen **neuen nativen Build** (iPhone/Android) – in Expo Go geht es nicht. Testen nur auf einem echten Gerät.

**Testen:**
- **iPhone:** In App Store Connect unter **Users and Access → Sandbox** einen Testnutzer anlegen, auf dem iPhone unter **Einstellungen → Developer → Sandbox Apple Account** anmelden (oder einen TestFlight-Build nehmen) → in Lunaxora **Profil → Abo → Pro holen** → kaufen. Oben steht „Pro“, in `subscriptions` steht `source = 'apple'`, `store_environment = 'sandbox'`. In der Sandbox verlängern sich Abos im Minutentakt – so sieht man auch Verlängerung und Ablauf.
- **Android:** mit einem Lizenztester-Konto die App aus dem internen Test installieren → kaufen → `source = 'google'`, `store_environment = 'test'`.
- **Doppelt-Sperre:** mit laufendem Store-Abo in der Mac-App **Pro holen** → Hinweis „läuft über den App Store bzw. Google Play“.
- Klappt etwas nicht: Logs der Funktion `store` (z. B. `apple_auth` = Schlüssel falsch, `google_auth` = Dienstkonto fehlen Rechte).

**Noch offen:** Store-Zahlungen landen noch nicht in `kosten.zahlungen` (Einnahmen je Kunde, Abschnitt 16) – die Beträge stehen in den Berichten von App Store Connect und Play Console.

## 21. Termine im Arbeitsplan an Leute geben

Im Arbeitsplan (Team → Arbeitsplan → „Eintragen“) wählt die Leitung jetzt **Einsatz** (Arbeitszeit) oder **Termin** (z. B. Besichtigung, Kundengespräch, Steuerberater) und gibt ihn einer oder mehreren Personen – Mitarbeitern, Mitgründern oder sich selbst. Es ist ein normaler Termin: Er steht auch unter **Termine** („Übernimmt: …“), im fertigen Plan, im Plan-Bild und im PDF und auf der Startseite bei „Dein Tag im Team“.

1. Skript [`migrations/20261209090000_termine_zuweisen.sql`](migrations/20261209090000_termine_zuweisen.sql) im SQL Editor ausführen (Voraussetzung: alle Skripte bis `20261202090000_teamleiter_einsatz.sql`). Es legt die Spalte `appointments.assignees` an und den Trigger `nexora_appointment_assignees`.
2. Regeln (prüft die Datenbank): Wem ein Termin gegeben wird, bestimmt nur, wer **Personal** verwaltet – nur Leute aus derselben Firma, nur mit Business oder Teams. Den Termin selbst anlegen oder ändern braucht wie bisher **Termine bearbeiten**. Termine ohne Zuweisung bleiben, wie sie sind.

## 22. Das andere Gerät abmelden (Profil → Geräte)

Mit Abo läuft ein Konto auf einem iPhone und einem Mac gleichzeitig (seit Abschnitt 37 auf fünf Geräten: Handy, iPad, Android-Tablet, Mac und Windows-PC – jedes kann die anderen abmelden). Unter **Profil → Geräte** steht jetzt neben dem jeweils anderen Gerät **„Abmelden“** – z. B. meldet man vom Mac aus das iPhone ab (oder umgekehrt). Das abgemeldete Gerät merkt es bei der nächsten Prüfung (beim Öffnen, zurück in die App, spätestens nach einer Minute), meldet sich selbst ab und zeigt auf der Anmeldeseite „Du wurdest von einem anderen Gerät abgemeldet“. Danach ist der Platz frei für ein neues Gerät.

1. Skript [`migrations/20261210090000_geraet_abmelden.sql`](migrations/20261210090000_geraet_abmelden.sql) im SQL Editor ausführen (Voraussetzung: `20261124090000_zwei_geraete.sql`). Es legt die Spalte `account_devices.session_id`, die Tabelle `account_device_signouts` (RLS an, kein direkter Zugriff) und die Funktion `device_sign_out_other` an und ersetzt `device_claim`, `device_status` und `device_release`.
2. Regeln (prüft die Datenbank): Abmelden darf nur ein Gerät, das selbst einen Platz hat – ein gesperrtes drittes Gerät kann niemanden abmelden. Die eigene Sitzung wird nie beendet. Die Sitzung des abgemeldeten Geräts wird zusätzlich beim Server beendet (`auth.sessions`); klappt das nicht, reicht die Prüfung in der App. Eine neue Anmeldung auf dem abgemeldeten Gerät (neue Sitzung) klappt ganz normal.
3. Seit Abschnitt 31 (Skript `20261219090000_push_mitteilungen.sql`) löscht das Abmelden auch die **Push-Anmeldung** des abgemeldeten Geräts – es bekommt sofort keine Chat- und Angebots-Mitteilungen mehr, auch wenn es Lunaxora nicht mehr öffnet.

## 23. Wichtige Nummern (Dokumente → Nummern)

Unter **Dokumente** gibt es oben den Umschalter **Dateien | Nummern** (`src/features/vault/numbers-*.ts(x)`, Route `/dokumente?ansicht=nummern`). Unter **Nummern** speichert man, was man sich sonst merken muss: Steuernummer, USt-IdNr., Wirtschafts-IdNr., Betriebsnummer, Kundennummern bei Lieferanten, Versicherungs- und Vertragsnummern. Jeder Eintrag hat eine **Bezeichnung** (Pflicht, höchstens 80 Zeichen), die **Nummer** (Pflicht, höchstens 120 Zeichen) und eine **Notiz** (optional, höchstens 1.000 Zeichen). Anlegen, bearbeiten, löschen und mit **Kopieren** in die Zwischenablage – höchstens 500 Nummern je Firma. Wie bei den Dateien gilt: **Nur Inhaber und Mitgründer** sehen den Bereich, Mitarbeiter nie (prüft die Datenbank).

1. Skript [`migrations/20261211090000_nummern.sql`](migrations/20261211090000_nummern.sql) im SQL Editor ausführen (Voraussetzung: alle Skripte bis `20261207090000_dokumente.sql`). Es legt die Tabelle `business_numbers` mit Row Level Security an (Firma = `user_id`, wird mit der Firma bzw. dem Konto gelöscht). Server-Funktionen müssen nicht neu eingespielt werden.

**Prüfen nach dem Einrichten:**
```sql
select relrowsecurity from pg_class where relname = 'business_numbers';                 -- true
select count(*) from pg_policies where policyname like 'business_numbers_%';             -- 4
```

Passwörter und PINs gehören auch hier nicht hin – die App warnt, wenn in Bezeichnung oder Notiz „Passwort“ oder „PIN“ steht.

## 24. Kundenverlauf und Briefing (Kunden → Kundenakte)

In der Kundenakte stehen jetzt oben ein **Briefing** und darunter der **Verlauf**:

- **Briefing** (`src/features/crm/notes-logic.ts`, ohne KI): seit wann Kunde, Aufträge und Umsatz, nächster Termin, letzter Kontakt, offene Angebote (ab 7 Tagen ohne Antwort rot), offene/überfällige Rechnungen mit Mahnstand, Zahlverhalten – plus **Gesprächstipps**. Ganz oben „Wichtig zu wissen“ (das bisherige Feld `customers.notes`, im Formular umbenannt). Ohne Recht „Finanzen“ keine Beträge und Rechnungen. **Mit Luna vorbereiten** fragt Luna nach einer Gesprächsvorbereitung.
- **Verlauf** (`customer-history.tsx`, `notes-api.ts`): Einträge als **Notiz**, **Anruf** oder **Gespräch**, neueste oben, im Team mit Namen. Ändern und löschen darf, wer den Eintrag geschrieben hat – oder Inhaber/Mitgründer.
- Auf der Startseite (Heute & morgen) hat jeder Termin mit Kunde den Knopf **Briefing**, im Termin selbst **Briefing ansehen**.
- **Luna** bekommt für Kunden aus der Nachricht und mit Terminen in den nächsten 2 Tagen die Kundenakte (Briefing, „Wichtig zu wissen“, letzte 5 Einträge) und kann mit der neuen Aktion `customer_note` selbst Einträge schreiben („war gerade bei Frau Berg, sie will …“).

1. Skript [`migrations/20261212090000_kunden_verlauf.sql`](migrations/20261212090000_kunden_verlauf.sql) im SQL Editor ausführen (Voraussetzung: alle Skripte bis `20261211090000_nummern.sql`). Es legt die Tabelle `customer_notes` mit Row Level Security an (Firma = `user_id`; Kunde gelöscht → Verlauf weg; Termin gelöscht → Eintrag bleibt), Schreiben nur mit Recht „Kunden bearbeiten“, höchstens 20.000 Einträge je Firma.
2. Server-Funktion **assistant** neu einspielen (neue Aktion `customer_note`, Regeln zur Gesprächsvorbereitung). Ohne neue Funktion funktionieren Briefing und Verlauf trotzdem – nur Luna schreibt dann keine Einträge.

**Prüfen nach dem Einrichten:**
```sql
select relrowsecurity from pg_class where relname = 'customer_notes';                   -- true
select count(*) from pg_policies where policyname like 'customer_notes_%';               -- 4
```

## 25. Vorab-Zugang bis zum Start (Warteliste → Konto schon anlegen)

Wer sich vor dem Start (1. Februar 2027, 0 Uhr) ein Konto anlegt, macht das Onboarding (Name, Firma, Phase, Branche, Rechtsform, Ziele – ohne Abo-Auswahl) und sieht danach eine **Warte-Seite**: Countdown, Luna begrüßt mit Name und Firma, „Was dich am Starttag erwartet“, Angaben ändern, Abmelden, Konto löschen. Am Start zeigt die Seite einmal „Lunaxora ist da!“ und öffnet die ganze App. Die 14 Tage Testphase beginnen für diese Konten erst am Starttag.

1. Skript [`migrations/20261213090000_vorab_zugang.sql`](migrations/20261213090000_vorab_zugang.sql) im SQL Editor ausführen. Es legt `app_launch` (Startzeit + Stichtag), `launch_early_access` (Tester) und die Funktion `launch_status()` an und ändert `nexora_ensure_subscription` (Testphase ab dem Start). Beide Tabellen: RLS an, kein direkter Zugriff.
2. **Schon vor dem Start offen** (prüft die Datenbank): alle Konten, die es beim Ausführen des Skripts schon gibt, Admin-Abos, Konten in `launch_early_access` und Mitglieder eines Teams, dessen Inhaber offen ist. Alle anderen neuen Konten warten.
3. Tester freischalten (z. B. für TestFlight):
   `insert into public.launch_early_access (user_id, note) select id, 'TestFlight' from auth.users where email = 'name@beispiel.de';`
4. Startzeit verschieben: `update public.app_launch set launch_at = '2027-02-01 00:00:00+01';` (die App fragt beim Öffnen, beim Zurückkommen und alle 5 Minuten nach).
5. ~~Browser-Version unter `https://lunaxora.de/Web/`~~ – **eingestellt am 5. Dezember 2026** (vom Server gelöscht, `/Web/` leitet auf die Startseite um, Abschnitt 30). `bash scripts/web-hochladen.sh web` bricht seitdem mit einer Meldung ab. Tester auf dem Mac bekommen die Mac-App (Abschnitt 30).
6. ~~Link für die Bestätigungsmail der Warteliste: `https://lunaxora.de/Web/register`~~ – entfällt; alte Links landen über die Weiterleitung auf der Startseite (Konto anlegen geht dort, Abschnitt 28).

Fehlt das Skript oder ist das Netz weg, lässt die App niemanden draußen (offen bzw. letzter bekannter Stand).

## 26. Tester vor dem Start (Tester-Code und Tester-Anfragen)

Skripte im SQL Editor, **in dieser Reihenfolge** (Voraussetzung: Abschnitt 25 sowie `20261128090000_teams.sql`, `20261204090000_sicherheit.sql`, `20261208090000_store_abos.sql`):

1. [`migrations/20261215090000_tester_code.sql`](migrations/20261215090000_tester_code.sql): Tabellen `tester_codes` und `tester_redemptions`, Funktion `redeem_tester_code` („Ich bin Tester“ auf der Warte-Seite: Code eingeben → sofort frei + Pro bis 28. Februar 2027).
2. [`migrations/20261216090000_tester_anfragen.sql`](migrations/20261216090000_tester_anfragen.sql): Anfragen über lunaxora.de/Tester/, annehmen/ablehnen auf lunaxora.de/Plan/ (persönlicher Einmal-Code), Spam ohne Mail löschen. Lesen darf nur `kontakt@lunaxora.de`, und nur die Spalten der Plan-Seite (nicht Code, nicht IP-Hash). Freigeschaltet wird nur ein Konto mit **bestätigter** E-Mail (Apple/Google gleich beim Anlegen, sonst beim Bestätigen). Schaltet den öffentlichen Code `LUNA-BETA` ab. Danach die Funktion `mail` neu deployen (Abschnitt 10, „Tester-Anfragen“).
3. **pg_cron** für das tägliche Aufräumen (3:17 Uhr UTC: abgelehnte Anfragen 30 Tage nach der Entscheidung, IP-Hash nach 25 Stunden, ab 1. August 2027 alle Anfragen): Skript 2 schaltet pg_cron selbst ein und legt den Job `lunaxora-tester-aufraeumen` an. Steht beim Ausführen die Meldung „pg_cron fehlt …“: **Database → Extensions → pg_cron** einschalten und Skript 2 nochmal ausführen. Prüfen: `select jobname, schedule, command, active from cron.job;` – ohne pg_cron räumen nur neue Anfragen, Entscheidungen und die Plan-Seite auf.

4. [`migrations/20261218090000_tester_mac.sql`](migrations/20261218090000_tester_mac.sql) (seit 5. Dezember 2026, Abschnitt 30): Gerät **Mac** statt Browser – neue Anfragen nur noch `iphone`, `android` oder `mac`, alte Anfragen mit `browser` bleiben. Danach die Funktion `mail` neu deployen.

Alle Skripte dürfen mehrfach laufen (Skript 2 schaltet `LUNA-BETA` dabei wieder ab). **Läuft Skript 2 später nochmal, danach auch Skript 4 nochmal ausführen** – sonst nimmt die Datenbank bei neuen Anfragen wieder „browser“ statt „mac“ an. Befehle zum Nachsehen, Entscheiden und Löschen per SQL stehen oben in Skript 2.

**Seit Abschnitt 28** gehen Tester-Anfragen nur noch mit einem LUNAXORA-Konto: angemeldet auf lunaxora.de/Tester/, mit der bestätigten E-Mail-Adresse des Kontos. Die Seite zeigt den Stand (offen, angenommen, abgelehnt); wird das Konto gelöscht, ist auch die Anfrage weg. Anfragen von vorher (ohne Konto) bleiben, wie sie sind.

**Seit Abschnitt 32** sind alle Tester automatisch im **Tester-Chat** der App (nur das Apple-Demo-Konto `kontakt@lunaxora.de` nie).

## 27. Google Ads verbinden (Bereich Werbung)

Im Bereich **Werbung** verbindet man sein Google-Ads-Konto. Danach zeigt Lunaxora Ausgaben, Klicks, Impressionen, Conversions, Klickrate, Kosten pro Klick und pro Conversion – für 7, 30 oder 90 Tage, als Verlauf pro Tag und für jede Kampagne. Lunaxora **liest nur** und ändert nichts an Kampagnen oder Anzeigen. Verbinden ist eine Pro-Funktion.

**Je Firma, mit Team-Recht** (seit Skript `20261222090000_konten_pro_firma.sql`, Details und Reihenfolge beim Einspielen: Abschnitt 5, „Verbindungen je Firma“): Jede Firma im Konto hat ihr **eigenes** Google-Ads-Konto – verbunden wird für die gerade offene Firma. Den Bereich sehen Inhaber, Mitgründer und alle mit dem Team-Recht **Social Media** (vorher nur Inhaber und Mitgründer): *Ansehen* = Zahlen sehen, *Bearbeiten* = verbinden, aktualisieren, Werbekonto wechseln und trennen. Bestehende Verbindungen bleiben in der ersten Firma des Kontos.

- **Kontoauswahl:** Die Funktion schickt `prompt=select_account consent` – Google zeigt jedes Mal die Kontoauswahl (mit „Anderes Konto verwenden“), damit jede Firma ihr eigenes Google-Konto wählen kann; `consent` bleibt, sonst gibt Google keinen neuen Refresh-Token. Nie `login_hint`/`hd` mitschicken (unterdrückt die Auswahl). Die Anmeldefenster bleiben normal (kein privates Fenster), damit nicht jedes Mal eine volle Google-Anmeldung mit Passkey nötig ist.
- **Handy:** Anmeldefenster des Systems (wie bei TikTok).
- **Als Webseite** (nur noch beim Entwickeln – die Browser-Version unter lunaxora.de/Web/ gibt es seit dem 5. Dezember 2026 nicht mehr, Abschnitt 30): Die Seite wechselt zu Google und kommt auf `…/werbung` zurück.
- **Mac-App** (ab 0.1.4): Google erlaubt die Anmeldung nicht in eingebetteten Fenstern – deshalb öffnet die Mac-App die Google-Anmeldung im **Standard-Browser des Mac** ([`desktop/browser-login.js`](../desktop/browser-login.js)). Die Funktion `ads` leitet danach zu einem kleinen Empfänger der Mac-App auf `127.0.0.1` zurück, der Browser zeigt „Fertig – zurück zu LUNAXORA“, und es geht in der App weiter. Die Firma steckt im Anmelde-Vorgang (state) – für die Mac-App ändert sich mit „Verbindungen je Firma“ nichts. Ältere Mac-Builds ohne diese Funktion zeigen statt des Knopfs einen Hinweis, am Handy zu verbinden.
- Zahlen werden beim Öffnen aufgefrischt, wenn sie älter als 3 Stunden sind (letzte 90 Tage, jedes Mal neu – Google korrigiert Conversions oft noch Tage später).

**Neu seit 9.9.2026:** Die Google Ads API braucht **keinen Developer Token und kein Verwaltungskonto (MCC)** mehr. Der Zugang hängt am **Google-Cloud-Projekt**, zu dem der OAuth-Client gehört. Stufen: *Test* (nur Testkonten) → *Explorer* (echte Konten, 2.880 Abrufe/Tag) → *Basic* (15.000/Tag) → *Standard* (unbegrenzt, manuelle Prüfung ~10 Werktage). Ein Abgleich braucht 2–3 Abrufe.

**1. Datenbank-Skript** `20261215090000_werbung_google_ads.sql` ausführen (siehe Abschnitt 3). Später kommt `20261222090000_konten_pro_firma.sql` dazu – erst **nach** dem Einspielen der Funktionen `social`, `ads` und `account` (Abschnitt 5, „Verbindungen je Firma“).

**2. Server-Funktion anlegen**

1. **Edge Functions → Deploy a new function → Via Editor**, Name genau `ads`, Inhalt von [`functions/ads/index.ts`](functions/ads/index.ts) → **Deploy**.
2. **Verify JWT ausschalten** (Pflicht: Google leitet nach der Anmeldung ohne Lunaxora-Anmeldung zur Funktion zurück; alle anderen Anfragen prüft die Funktion selbst).
3. Die Funktion `account` neu einspielen ([`functions/account/index.ts`](functions/account/index.ts)) – sie zieht beim Konto-Löschen jetzt auch den Google-Zugang zurück.

Rückleitungs-Adresse (brauchst du gleich bei Google):

```
https://DEIN-PROJEKT.supabase.co/functions/v1/ads/callback
```

**3. Google Cloud (einmalig, ca. 1–2 Stunden)**

1. [console.cloud.google.com](https://console.cloud.google.com) → Projekt anlegen (z. B. „Lunaxora“) oder das vorhandene nehmen. Achtung: Projekte im **kostenlosen Testzeitraum** (Free Trial) lehnt Google beim Zugang manchmal ab – dann das Rechnungskonto auf „bezahlt“ umstellen (die Ads API selbst kostet nichts) oder die Abrechnung im Projekt entfernen.
2. **Google Ads API aktivieren** (APIs & Dienste → Bibliothek → „Google Ads API“ → Aktivieren). Damit hat das Projekt die Stufe *Test*.
3. **Explorer-Zugang beantragen:** in der Cloud Console die Übersichtsseite der Google Ads API öffnen → *Upgrade access level* → Explorer. Wird meist sofort automatisch freigegeben. Erst damit gehen echte Werbekonten (sonst meldet die App „nur für Testkonten freigegeben“).
4. **Google Auth Platform → Branding:** App-Name **Lunaxora**, Logo, Support-E-Mail, Startseite `https://lunaxora.de`, Datenschutzerklärung `https://lunaxora.de/App/datenschutz.html` (aus `web-recht/datenschutz.html` – vorher die neue Fassung hochladen, Abschnitt 12 nennt Google Ads), Nutzungsbedingungen, autorisierte Domain `lunaxora.de`. Die Domain vorher in der [Google Search Console](https://search.google.com/search-console) bestätigen.
5. **Zielgruppe:** Nutzertyp **Extern**. Zum Testen erst im Status *Testing* lassen und dein Google-Konto als **Testnutzer** eintragen (Achtung: im Testing-Status läuft die Zustimmung nach 7 Tagen ab – dann in der App „Neu verbinden“).
6. **Datenzugriff:** Scope `https://www.googleapis.com/auth/adwords` hinzufügen.
7. **Clients → Client erstellen → Webanwendung**, Name z. B. „Lunaxora Web“. Autorisierte Weiterleitungs-URI: die Rückleitungs-Adresse von oben. Client-ID und Clientschlüssel kopieren.
8. Wenn alles klappt: Status auf **In Produktion** stellen → **Markenprüfung** (dauert laut Google meist Minuten) → **Basic-Zugang** beantragen (setzt die Markenprüfung voraus, automatisch in Minuten).
9. **App-Prüfung (OAuth-Verifizierung)** einreichen: Begründung für den Scope („Lunaxora zeigt Werbetreibenden die Zahlen ihrer eigenen Google-Ads-Kampagnen an, nur lesend“) und ein **Demo-Video** (z. B. nicht gelistet auf YouTube), das den ganzen Ablauf zeigt: Bereich Werbung → „Mit Google verbinden“ → Google-Zustimmung mit sichtbarer Client-ID in der Adresszeile → Zahlen in Lunaxora. Eine feste Frist nennt Google nicht. **Bis zur Freigabe** sehen Nutzer eine Warnseite, und es können sich insgesamt nur **100 neue Nutzer** verbinden – diese Grenze gilt für immer. Deshalb vorher `GOOGLE_ADS_TESTERS` setzen (siehe unten).

**4. Geheimnisse in Supabase** (Edge Functions → Secrets)

| Name | Inhalt |
| --- | --- |
| `GOOGLE_ADS_CLIENT_ID` | Client-ID (`….apps.googleusercontent.com`) |
| `GOOGLE_ADS_CLIENT_SECRET` | Clientschlüssel – daraus wird auch der Schlüssel für die gespeicherten Zugänge abgeleitet (wird er geändert, muss jeder neu verbinden) |
| `GOOGLE_ADS_TESTERS` | optional, aber bis zur App-Prüfung empfohlen: E-Mail-Adressen von Lunaxora-Konten, mit Komma getrennt. Nur diese können verbinden, alle anderen sehen „Kommt bald“. Nach der Freigabe durch Google löschen – dann können alle verbinden, ohne App-Update. |
| `GOOGLE_ADS_API_VERSION` | optional, Standard `v26` (läuft laut Google bis November 2027; etwa einmal im Jahr auf die nächste Version heben und testen) |
| `ADS_APP_ORIGINS` | optional: weitere Web-Adressen für die Rückleitung (sonst `SOCIAL_APP_ORIGINS`; `https://lunaxora.de` und `localhost` sind immer erlaubt) |

**5. Testen:** In der App **Werbung → Mit Google verbinden** (am Handy oder in der Mac-App über den Standard-Browser, siehe oben). Hat das Google-Konto mehrere Werbekonten (z. B. über eine Agentur), wählt man danach eins aus; wechseln geht über **Konto wechseln**. Typische Meldungen: „nur für Testkonten freigegeben“ = Explorer/Basic fehlt; „kein Google-Ads-Konto“ = mit dem falschen Google-Konto angemeldet; „abgelaufen oder entzogen“ = neu verbinden; „nicht das Recht, „Social Media“ zu bearbeiten“ = Team-Recht fehlt (`role_forbidden`); „keinen Zugriff mehr auf diese Firma“ = man gehört nicht mehr zu der Firma, für die die Anmeldung gestartet wurde (`company_forbidden`) – Firma wechseln und neu verbinden. Details: **Edge Functions → ads → Logs**.

**Datenschutz:** Gespeichert werden Name, Kunden-ID, Währung und Zeitzone des Werbekontos, die Kampagnen (Name, Status, Typ, Tagesbudget) und ihre Zahlen pro Tag (90 Tage) – je Firma. Luna bekommt eine Zusammenfassung der letzten 30 Tage (nur wer in der Firma Social Media ansehen darf). Beim **Trennen** wird der Zugang bei Google zurückgezogen (außer dieselbe Google-Anmeldung steckt womöglich noch in einer anderen Firma – Google nähme sonst auch dort den Zugang weg, siehe Abschnitt 5 „Verbindungen je Firma“) und alles dieser Firma gelöscht.

## 28. Konto auf der Website (lunaxora.de)

Auf lunaxora.de braucht man jetzt für **jede Aktion ein Konto**: Warteliste, Tester-Anfrage und Adventskalender (Rubbeln). Lesen und Stöbern geht weiter ohne Konto. Das Website-Konto **ist** das LUNAXORA-Konto der App (Supabase Auth im App-Projekt): dieselbe E-Mail-Adresse und dasselbe Passwort auf der Website und in der App. (Die Browser-Version unter lunaxora.de/Web/, die die Anmeldung mit der Website geteilt hat, gibt es seit dem 5. Dezember 2026 nicht mehr – Abschnitt 30.) Der Fortschritt hängt am Konto, nicht am Gerät – Platz auf der Warteliste, Tester-Anfrage mit Stand, freigerubbelte Türchen und Sprache (DE/EN). Nur die Cookie-Einwilligung und die Anmeldung selbst gelten pro Gerät.

- **Anmelden / Konto anlegen** im eigenen Fenster der Website (`js/konto.js`; supabase-js 2.118.0 liegt selbst gehostet unter `js/supabase-2.118.0.js`, kein CDN). E-Mail bestätigen und Passwort zurücksetzen per **Code** wie in der App (Abschnitt 1). **Abmelden** auf der Website meldet nur diesen Browser ab, nie das Handy.
- **Warteliste – nur auf bewussten Klick:** Auf die Warteliste kommt nur, wer **„Auf die Warteliste“** wählt (Knopf auf der Startseite, Leiste, `#warteliste`, Knopf im Warteliste-Fenster) und sich dann anmeldet oder ein Konto anlegt – dann steht er sofort bestätigt drauf und bekommt die Willkommens-Mail. **Ein Konto anlegen allein trägt nicht ein**: weder über „Anmelden“ (Kopf, Menü, Fuß, `#anmelden`) noch über den Adventskalender oder die Tester-Seite. Nach einer frischen Registrierung über „Anmelden“ auf der Startseite **bietet** die Seite die Warteliste nur an (ein Klick auf „Auf die Warteliste“); bei einer normalen Anmeldung und bei Registrierungen über Adventskalender oder Tester-Seite nicht. Der Hinweis zur Warteliste im Anmelde-Fenster (Zweck, jederzeit austragen, Link zu `datenschutz.html#warteliste`) erscheint nur, wenn man über „Auf die Warteliste“ kommt. Eintragen nur mit E-Mail (Double-Opt-in) ist abgeschaltet; Bestätigen und Austragen über die Links in alten Mails gehen weiter. Alte Plätze bleiben – wer sich mit derselben Adresse einträgt, behält seinen Platz. **Bremse:** höchstens eine Willkommens-Mail je Adresse und Stunde (auch nach Austragen und erneutem Eintragen) und 120 pro Stunde insgesamt; der Platz wird trotzdem vergeben. Details: Abschnitt 29.
- **Tester-Anfrage:** nur angemeldet, mit der E-Mail-Adresse des Kontos (Funktion `mail`, Abschnitt 10); die Seite zeigt den Stand.
- **Adventskalender:** Die Türchen hängen am Konto und sind auf jedem Gerät gleich. Die Türchen von 2026 löscht die Datenbank ab dem 1. Februar 2027 von selbst.
- **Konto löschen** (Abschnitt 18) löscht auch Tester-Anfrage, Türchen und Sprache und trägt von der Warteliste aus.
- `www.lunaxora.de` leitet auf `lunaxora.de` um (sonst bräuchte man dort eine eigene Anmeldung).

**Keine neuen Secrets:** Die Warteliste prüft die Anmeldung beim Auth-Server der App mit dem öffentlichen Publishable Key; die Funktion `account` reicht beim Löschen die Anmeldung des Nutzers weiter.

**Einrichten – Schritt für Schritt.** Die Schritte 2 bis 4 direkt nacheinander machen: Ab Schritt 2 nimmt die Warteliste nur noch Einträge mit Konto an, ab Schritt 3 auch die Tester-Anfrage – die alte Startseite und die alte Tester-Seite funktionieren erst mit Schritt 4 wieder.

1. **SQL im App-Projekt** (`txifgiuxecaphmaucmdf`): Skript [`migrations/20261217090000_website_konto.sql`](migrations/20261217090000_website_konto.sql) im SQL Editor ausführen (Voraussetzung: alle Skripte bis `20261216090000_tester_anfragen.sql`). Es legt die Tabellen `website_profile` (Sprache) und `website_advent` (Türchen) an – RLS an, Zugriff nur über die Funktionen `website_state`, `website_set_lang` und `website_advent_add` –, dazu das tägliche Aufräumen (pg_cron-Job `lunaxora-website-aufraeumen`, 3:27 Uhr UTC) und einen Trigger: Wird ein Konto gelöscht, wird auch seine Tester-Anfrage gelöscht. Darf mehrfach laufen. Prüfen:
   ```sql
   select proname from pg_proc where proname in ('website_state', 'website_set_lang', 'website_advent_add');   -- 3 Zeilen
   select jobname, schedule from cron.job where jobname = 'lunaxora-website-aufraeumen';                     -- 27 3 * * *
   ```
   Fehlt die Zeile mit dem Job: **Database → Extensions → pg_cron** einschalten und das Skript nochmal ausführen.
2. **Wartelisten-Projekt** (`foqjsghohiykixqtruwq`, anderes Supabase-Konto, Abschnitt 29): im SQL Editor **dieses** Projekts den kompletten Inhalt von [`website/waitlist-konto.sql`](website/waitlist-konto.sql) einfügen → **Run** (darf mehrfach laufen). Dann **Edge Functions → waitlist** → Inhalt durch [`functions/waitlist/index.ts`](functions/waitlist/index.ts) ersetzen → **Deploy**. **Verify JWT bleibt aus** (die Funktion prüft die Anmeldung selbst). Prüfen:
   ```sql
   select proname from pg_proc where proname like 'waitlist_account_%';                     -- 3 Zeilen
   select jobname, schedule from cron.job where jobname = 'lunaxora-waitlist-welcome';      -- */5 * * * *
   ```
   Fehlt die Zeile mit dem Job, ist pg_cron in diesem Projekt aus (**Database → Extensions → pg_cron** einschalten, Skript nochmal ausführen). Ohne den Job geht trotzdem alles; die Merker der Willkommens-Mails (Abschnitt 29) werden dann nur beim nächsten Eintragen bzw. beim stündlichen Aufräumen gelöscht.
   Im Browser `https://foqjsghohiykixqtruwq.supabase.co/functions/v1/waitlist` öffnen → wie bisher `{"bonus_left":…,"bonus_slots":20}`.
3. **Funktionen `mail` und `account` im App-Projekt neu deployen:** **Edge Functions → mail** → Inhalt von [`functions/mail/index.ts`](functions/mail/index.ts) → **Deploy**; genauso **account** mit [`functions/account/index.ts`](functions/account/index.ts). Die Einstellungen bleiben, wie sie sind (Verify JWT aus).
4. **Dateien hochladen** aus `~/Downloads/lunaxora-upload-konten/` per SFTP (z. B. FileZilla) in den Hauptordner von lunaxora.de, mit diesen Ordnern:
   - `index.html`
   - `datenschutz.html`
   - `weihnachten.js`
   - `js/supabase-2.118.0.js` (Ordner `js` anlegen, falls es ihn noch nicht gibt)
   - `js/konto.js`
   - `Tester/index.html`
   - `App/datenschutz.html` – kommt aus `web-recht/datenschutz.html` im Repository: `bash scripts/web-hochladen.sh recht` (lädt AGB und AV-Vertrag unverändert mit hoch)

   Danach jede Seite einmal mit **Cmd + Shift + R** neu laden (Browser-Cache).
   Optional: die zwei E-Mail-Vorlagen neu einfügen (Abschnitt 1, Hinweis „Neu seit 5. Dezember 2026“) – sie nennen dann auch lunaxora.de als Ort für den Code.
5. **Testen** – am besten in einem privaten Fenster und mit einer Test-Adresse wie `deinname+web1@…`:
   1. lunaxora.de → **Auf die Warteliste** → Konto erstellen (Häkchen bei AGB und AV-Vertrag) → Code aus der Mail eingeben → das Fenster zeigt deinen Platz, die Willkommens-Mail kommt. Kommt kein Code: Spam-Ordner, sonst Abschnitt 13 (eigener Mailversand).
   2. Wartelisten-Projekt, SQL Editor: `select place, status, consent from public.waitlist where email = 'deinname+web1@…';` → `confirmed`, `konto-2026-12-05`.
   2a. Zweite Test-Adresse (`deinname+web2@…`) über **Anmelden** (oben bzw. im Menü) → **Konto erstellen** → Code eingeben → die Seite bietet „Auf die Warteliste“ an, die Adresse steht aber **noch nicht** drauf (Abfrage aus Schritt 2 → keine Zeile). Erst der Klick auf „Auf die Warteliste“ trägt ein. Austragen und gleich wieder eintragen → Platz ja, aber keine zweite Willkommens-Mail innerhalb einer Stunde.
   3. Oben auf **EN** umschalten → in einem anderen Browser (oder am Handy) mit demselben Konto anmelden → die Seite ist englisch.
   4. Adventskalender: ein Türchen rubbeln → im anderen Browser ist es auch offen. Abgemeldet zeigt ein Türchen „Anmelden & rubbeln“.
   5. lunaxora.de/Tester/ → angemeldet: Formular ohne E-Mail-Feld → absenden → „Deine Anfrage ist bei uns“. An kontakt@lunaxora.de kommt „Neue Tester-Anfrage“ mit Antwort-an deiner Test-Adresse; auf lunaxora.de/Plan/ steht sie.
   6. Auf der Startseite **Abmelden** → die Website ist abgemeldet, die App (Handy, Mac) nicht. `lunaxora.de/Web/` öffnen → landet auf der Startseite (Browser-Version eingestellt, Abschnitt 30).
   7. `https://www.lunaxora.de/Tester/` öffnen → landet auf `https://lunaxora.de/Tester/`.
   8. Test-Konto wieder löschen: in der **Mac-App** (oder der iPhone-/Android-App) mit dem Test-Konto anmelden → (ein neues Konto muss erst das kurze Onboarding durchklicken) → Warte-Seite → **Konto löschen**. Auf der Website selbst gibt es kein „Konto löschen“, und die Browser-Version gibt es seit dem 5. Dezember 2026 nicht mehr. Danach im Wartelisten-Projekt `select count(*) from public.waitlist where email = 'deinname+web1@…';` → 0, im App-Projekt `select count(*) from public.tester_requests where email = 'deinname+web1@…';` → 0. Unter **Edge Functions → account → Logs** steht `"waitlist":"removed"` (bei `"failed"` von Hand austragen, Abschnitt 18 „Austragen hat nicht geklappt“).

**Gut zu wissen:** Tester-Anfragen von vorher (ohne Konto) bleiben; die Annahme-Mail nennt dann wie bisher den persönlichen Code. Der Stand einer Anfrage ist auf der Website nur für ein Konto mit **bestätigter** E-Mail-Adresse sichtbar und nur als Status (offen, angenommen, abgelehnt) – nie Name, Text oder Code.

## 29. Warteliste auf der Website (lunaxora.de)

> **Eigenes Projekt:** Die Warteliste läuft in einem eigenen Supabase-Projekt nur für die Website – `foqjsghohiykixqtruwq` (anderes Supabase-Konto als die App, Frankfurt) –, **nicht** im Projekt der App (`txifgiuxecaphmaucmdf`). Alle Schritte in diesem Abschnitt also in diesem Projekt machen (außer „Pro freischalten“ unten).

Auf lunaxora.de gibt es den Knopf **Auf die Warteliste**. **Seit Abschnitt 28 nur mit Konto:** anmelden oder ein LUNAXORA-Konto anlegen (E-Mail per Code bestätigt) – dann trägt die Website die E-Mail-Adresse des Kontos ein, der Platz ist sofort bestätigt und die Willkommens-E-Mail von `emails@lunaxora.de` kommt. Die **ersten 20 bestätigten Plätze bekommen 3 Monate Pro kostenlos**, die Website zeigt „Noch X Plätze frei“. Ein Konto anlegen allein trägt **nicht** ein – nur der bewusste Klick auf „Auf die Warteliste“ (Abschnitt 28). Austragen geht angemeldet auf der Website, über den Link in jeder E-Mail oder von selbst beim Löschen des Kontos (in der App; beim Löschen von Hand: Abschnitt 18, „Von Hand löschen“, Schritt 5).

**Bremse für die Willkommens-Mail** (in `waitlist-konto.sql`, Funktion `waitlist_account_join`): höchstens **eine je Adresse und Stunde** und **120 pro Stunde insgesamt** (Willkommens-Mails mit Konto plus Mails der alten Anmeldung ohne Konto). Dafür hinterlässt jede Willkommens-Mail in `waitlist_hits` einen Merker `welcome:` + MD5-Hash der Adresse – der bleibt auch, wenn sich jemand austrägt (der Eintrag in `waitlist` ist dann weg). Ohne ihn könnte ein Konto mit Eintragen/Austragen im Kreis beliebig viele Mails über `emails@lunaxora.de` auslösen und das Postfach sperren lassen. Der Merker wird nach einer Stunde gelöscht: bei jedem Eintragen und alle 5 Minuten per pg_cron-Job `lunaxora-waitlist-welcome`. Greift die Bremse, wird der Platz trotzdem vergeben; im Log steht dann `waitlist welcome mail throttled`. Bis Dezember 2026 lief es ohne Konto per Double-Opt-in (E-Mail eingeben, „Platz bestätigen“ in der Mail). Dieses Eintragen ohne Konto ist abgeschaltet; die Links in alten Mails (Bestätigen, Austragen) gehen weiter. Unbestätigte Adressen werden nach 30 Tagen gelöscht.

Anfragen an die Funktion `waitlist` (die Aktionen mit Konto schicken `Authorization: Bearer <Zugangstoken der App>`, die Funktion prüft es beim Auth-Server der App):

| Anfrage | Antwort |
|---|---|
| `GET` | `{ bonus_left, bonus_slots }` (Anzeige „Noch X Plätze frei“) |
| `POST { action: 'me' }` | Stand des Kontos: `{ ok, status, place, bonus, slots, bonus_left }` |
| `POST { action: 'account_join' }` | eintragen und bestätigen: `{ ok, place, bonus, slots, new }` |
| `POST { action: 'account_leave' }` | austragen: `{ ok, removed }` (auch beim Löschen des Kontos, Abschnitt 18) |
| `POST { action: 'confirm', token }` / `{ action: 'leave', token }` | Links aus alten Mails |
| `POST { action: 'join', … }` | abgeschaltet: 410 `account_required` |

**Einrichten** (einmalig; die Konto-Fassung kommt danach mit Abschnitt 28, Schritt 2):

1. **Datenbank:** Im SQL Editor des Wartelisten-Projekts den kompletten Inhalt von [`website/waitlist.sql`](website/waitlist.sql) einfügen → **Run** (nicht im App-Projekt, deshalb liegt es auch nicht bei den App-Skripten in `migrations/`). Es richtet auch das stündliche Aufräumen ein (Erweiterung pg_cron). Prüfen in einer neuen Abfrage: `select jobname, schedule from cron.job where jobname = 'lunaxora-waitlist-cleanup';` – es muss eine Zeile mit `17 * * * *` erscheinen. Kommt ein Fehler oder keine Zeile, fehlt pg_cron (**Database → Extensions → pg_cron** einschalten und das Skript noch einmal ausführen); ohne pg_cron wird nur bei jeder Anmeldung und Bestätigung aufgeräumt. Eine ältere Datenbank (vor dem 3. Dezember 2026) bekommt die Korrektur der freien Pro-Plätze mit [`website/waitlist-fix-pro-plaetze.sql`](website/waitlist-fix-pro-plaetze.sql) (steht schon in `waitlist.sql`).
2. **Postfach:** Im webgo-Kundenbereich (WebCP) das Postfach `emails@lunaxora.de` anlegen, mit eigenem Passwort. Beim Postfach unter den Einstellungen für Mailprogramme nachsehen: **Postausgangsserver (SMTP)** (bei webgo z. B. `s179.goserver.host`) und **Benutzername** (bei webgo entweder die E-Mail-Adresse oder ein Postfachname wie `web123p1`).
3. **Funktion:** **Edge Functions → Deploy a new function → Via Editor**, Name genau `waitlist`, Inhalt von [`functions/waitlist/index.ts`](functions/waitlist/index.ts) → **Deploy**. Danach in den Einstellungen der Funktion **Verify JWT** (bzw. „Enforce JWT Verification“) **ausschalten**: Die Funktion prüft Anmeldungen selbst (beim Auth-Server der App), Zähler und Links aus den E-Mails gehen ohne Anmeldung. Geschützt ist alles durch die Anmeldung, die geheimen Links in den E-Mails und die Bremsen in der Datenbank.
4. **Edge Functions → Secrets**:
   - `WAITLIST_SMTP_HOST` = Postausgangsserver, **genau so geschrieben wie bei webgo**
   - `WAITLIST_SMTP_USER` = Benutzername aus Schritt 2
   - `WAITLIST_SMTP_PASS` = Passwort dieses Postfachs
   - `WAITLIST_FROM` = `emails@lunaxora.de` (nur nötig, wenn der Benutzername keine E-Mail-Adresse ist, z. B. `web123p1`)
   - `WAITLIST_IMPRINT` = eure Anbieter-Angaben für den Fuß jeder E-Mail, z. B. `Lunaxora · Vorname Nachname · Straße 1 · 12345 Ort` (gehört in geschäftliche E-Mails; dieselben Angaben wie im Impressum)
   - optional `WAITLIST_PAGE_URL`, falls die Website nicht unter `https://lunaxora.de/` liegt; dorthin führen die Links in den E-Mails
   - optional `APP_SUPABASE_URL` und `APP_SUPABASE_KEY` – nur, wenn die App einmal ein anderes Projekt nimmt (Standard: App-Projekt `txifgiuxecaphmaucmdf` und sein öffentlicher Publishable Key)
   > Das Passwort **niemals** in die App, ins Repository oder in einen Chat schreiben – nur in Supabase als Geheimnis.
5. **Verbindung testen:** Im Browser `https://foqjsghohiykixqtruwq.supabase.co/functions/v1/waitlist` öffnen. Erscheint `{"bonus_left":…,"bonus_slots":20}`, ist alles verbunden. Erscheint stattdessen eine Meldung wie `{"error":"…"}` oder `Missing authorization header`, steht die Lösung in der Tabelle unten.
6. **Konto-Fassung, Website und Testen:** Abschnitt 28 (Schritte 2, 4 und 5).

Eine Test-Adresse wieder austragen (wie ein Nutzer – ein frei gewordener Pro-Platz zählt dann richtig): `select public.waitlist_account_leave('deine@adresse.de');`

Meldet die Website einen Fehler, steht der Grund meist unter **Edge Functions → waitlist → Logs** (Ausnahme: erste Zeile):

| Meldung | Lösung |
|---|---|
| `Missing authorization header` / `Invalid JWT` (die Funktion schreibt dann nichts in die Logs) | **Verify JWT** der Funktion ausschalten (Schritt 3) |
| `missing_sql` | Skript aus Schritt 1 fehlt (bzw. `waitlist-konto.sql` aus Abschnitt 28) |
| `not_signed_in` (401) | Anmeldung fehlt oder ist abgelaufen – auf der Website ab- und wieder anmelden |
| `email_not_confirmed` (403) | E-Mail-Adresse des Kontos ist nicht bestätigt (oder anonymes Konto) |
| `auth_error` (502) | Auth-Server der App nicht erreichbar oder überlastet – oder `APP_SUPABASE_URL` / `APP_SUPABASE_KEY` falsch gesetzt (am besten löschen). Im Log `waitlist auth 401` = der Schlüssel wird abgelehnt (falscher `APP_SUPABASE_KEY`, oder der Publishable Key des App-Projekts wurde erneuert: dann den neuen als `APP_SUPABASE_KEY` setzen) |
| `waitlist welcome mail throttled` (nur Hinweis) | Bremse: Diese Adresse hat in der letzten Stunde schon eine Willkommens-Mail bekommen, oder es gingen schon 120 in der Stunde raus. Der Platz steht trotzdem |
| `account_required` (410) | Alte Startseite: `index.html` aus Abschnitt 28 hochladen, Browser-Cache leeren |
| `missing_mail_login` | `WAITLIST_SMTP_HOST`, `WAITLIST_SMTP_USER` oder `WAITLIST_SMTP_PASS` (bzw. `RESEND_API_KEY`) fehlen oder sind falsch geschrieben |
| `missing_mail_from` | Benutzername ist keine E-Mail-Adresse: `WAITLIST_FROM` = `emails@lunaxora.de` setzen |
| `smtp_auth_failed` | Benutzername oder Passwort des Postfachs falsch |
| `smtp_connect_failed` / `smtp_timeout` | `WAITLIST_SMTP_HOST` falsch geschrieben oder Port 465 nicht freigeschaltet |
| `smtp_rejected` | Kommt es bei jeder Adresse, lehnt der Mailserver den Absender ab: `WAITLIST_FROM` muss genau die Adresse dieses Postfachs sein (`emails@lunaxora.de`). Nur bei einzelnen Adressen: die Adresse gibt es nicht |
| `page_url` | `WAITLIST_PAGE_URL` muss eine vollständige Adresse mit `https://` sein (z. B. `https://lunaxora.de/`) – oder das Secret löschen |
| `db_key` | Unter **Project Settings → API Keys** einen **Secret Key** anlegen und als Secret `WAITLIST_SECRET_KEY` speichern (nur nötig, wenn der Standard-Schlüssel der Funktion nicht passt) |

Statt des webgo-Postfachs geht auch Resend (Abschnitt 10, Weg B): dann nur `RESEND_API_KEY` und `WAITLIST_FROM` = `emails@lunaxora.de` setzen, ohne `WAITLIST_SMTP_…`. Die E-Mails gehen dann über Resend (USA) – das gehört dann in die Datenschutzerklärung.

**E-Mails landen im Spam-Ordner?** Stand 08.11.2026 ist die Technik in Ordnung: mail-tester.com gibt 10/10. SPF, DKIM (webgo signiert mit `d=lunaxora.de`, Selektor `dkim`, auch die `List-Unsubscribe`-Kopfzeilen) und DMARC stehen auf `pass`, und der webgo-Server `185.30.32.179` steht auf keiner Sperrliste. Der Grund ist die junge Domain: Gmail, GMX und Outlook kennen lunaxora.de noch nicht. Das bessert sich mit der Zeit, wenn regelmäßig Mails rausgehen, niemand sie als Spam meldet und Empfänger sie aus dem Spam holen („Kein Spam“) bzw. `emails@lunaxora.de` in ihre Kontakte speichern. Website und Willkommens-E-Mail bitten darum.
- Optional, für Rückmeldungen der großen Anbieter: den DMARC-Eintrag bei webgo (DNS von lunaxora.de, Name `_dmarc`) auf `v=DMARC1; p=quarantine; rua=mailto:emails@lunaxora.de` ändern. Dann schicken Google & Co. tägliche Berichte an dieses Postfach.
- Bleibt es nach einigen Wochen beim Spam-Ordner, lohnt ein eigener Versanddienst statt des geteilten webgo-Servers (z. B. Resend, siehe oben, oder Brevo).

**Die ersten 20 ansehen** (SQL Editor des Wartelisten-Projekts):

```sql
select place, email, confirmed_at, bonus_granted_at
from public.waitlist where status = 'confirmed' and bonus order by place;
```

Alle bestätigten Plätze: dieselbe Abfrage ohne `and bonus`.

**Zum Start: 3 Monate Pro von Hand freischalten.** Sobald sich jemand aus der Liste mit derselben E-Mail-Adresse in der App registriert hat (mit Konto-Eintrag ist das immer so), im SQL Editor **des App-Projekts** (`txifgiuxecaphmaucmdf`, Abschnitt 12) ausführen – E-Mail-Adresse anpassen:

```sql
insert into public.subscriptions (user_id, status, source, current_period_end)
select id, 'active', 'manual', now() + interval '3 months' from auth.users where email = 'person@beispiel.de'
on conflict (user_id) do update set status = 'active', source = 'manual', current_period_end = now() + interval '3 months';
```

Danach im Wartelisten-Projekt festhalten, dass es erledigt ist:

```sql
update public.waitlist set bonus_granted_at = now() where email = 'person@beispiel.de';
```

Die Anzahl der Bonus-Plätze steht in `public.waitlist_counter.bonus_slots` (Standard 20). Freie Pro-Plätze = Bonus-Plätze minus bestätigte Einträge, gezählt direkt in `public.waitlist` (unbestätigte zählen nicht). Pro bekommt, wer beim Bestätigen weniger als 20 Bestätigte vor sich hat. Wer sich austrägt oder gelöscht wird, zählt nicht mehr mit. Platznummern werden nicht neu vergeben, wenn sich jemand austrägt – außer es war der zuletzt vergebene Platz und noch niemand hat danach bestätigt. `waitlist_counter.last_place` bestimmt nur die nächste Platznummer.

**Datenschutz** (Stoff für die Datenschutzerklärung; die Fassung mit Konto steht in `datenschutz.html` der Website): Gespeichert werden E-Mail-Adresse (seit Abschnitt 28 die des Kontos), Platz auf der Warteliste und ob er zu den ersten 20 gehört, Zeitpunkt der Anmeldung, der Bestätigung und der Pro-Freischaltung, die Fassung des Hinweises (bei Einträgen mit Konto `konto-2026-12-05`) und die Zahl der verschickten E-Mails. Bei den alten Einträgen ohne Konto wurde gegen Missbrauch je Anmeldung ein verschlüsselter, nicht umkehrbarer Fingerabdruck der IP-Adresse gespeichert und nach einer Stunde gelöscht. Bei Einträgen mit Konto wird je verschickter Willkommens-Mail ein MD5-Hash der Adresse (Merker der Bremse) gespeichert und nach einer Stunde gelöscht (Aufräumen alle 5 Minuten) – auch wenn man sich vorher austrägt. Zum Start werden die Adressen der Bonus-Plätze mit den App-Konten abgeglichen, um 3 Monate Pro freizuschalten. Die Website fragt beim Laden die Zahl der freien Plätze bei Supabase (Frankfurt) ab, dabei sieht Supabase die IP-Adresse des Besuchers. Die E-Mails gehen über euer webgo-Postfach (bzw. Resend, falls ihr den Weg nehmt). Unbestätigte Adressen werden nach 30 Tagen gelöscht, „Austragen“ und das Löschen des Kontos löschen sofort.

## 30. Browser-Version eingestellt – Tester bekommen die Mac-App (seit 5. Dezember 2026)

Die Browser-Version der App unter `https://lunaxora.de/Web/` ist seit dem **5. Dezember 2026 eingestellt**: Sie wird vom Server gelöscht, und jede Adresse unter `/Web/` (auch alte Links wie `/Web/register` oder `/Web/werbung`) leitet über `Web/.htaccess` dauerhaft (301) auf die Startseite `https://lunaxora.de/` um. Wer auf lunaxora.de/Tester/ anfragt, wählt jetzt **iPhone, Android oder Mac** – statt „Browser“ gibt es die **Mac-App** als .dmg. Die App selbst kann weiter Web: Die Mac-App ist intern der Web-Export in Electron (`npm run mac`, `npm run mac:dmg`); weg sind nur die gehostete Browser-Version und jeder Link darauf. `bash scripts/web-hochladen.sh web` bricht mit einer Meldung ab (die anderen Ziele gehen wie bisher).

**1. Datenbank** (App-Projekt `txifgiuxecaphmaucmdf`, SQL Editor): [`migrations/20261218090000_tester_mac.sql`](migrations/20261218090000_tester_mac.sql) ausführen (Voraussetzung: `20261216090000_tester_anfragen.sql`; darf mehrfach laufen). Die Prüfung der Spalte `device` erlaubt danach `iphone`, `android`, `browser`, `mac` – `browser` nur noch für alte Anfragen, die bleiben, wie sie sind, und sich weiter annehmen, ablehnen oder löschen lassen. `tester_request_create` nimmt für **neue** Anfragen nur noch `iphone`, `android` oder `mac` an (sonst `{"error":"invalid"}`), sonst unverändert. Prüfen:
   ```sql
   select pg_get_constraintdef(oid) from pg_constraint
    where conrelid = 'public.tester_requests'::regclass and conname = 'tester_requests_device_check';   -- … 'browser'::text, 'mac'::text …
   select device, count(*) from public.tester_requests group by 1;                                       -- alte browser-Zeilen sind noch da
   ```

**2. Funktion `mail` neu deployen:** **Edge Functions → mail** → Inhalt von [`functions/mail/index.ts`](functions/mail/index.ts) → **Deploy** (Einstellungen bleiben, Verify JWT aus). Danach: Gerät „Mac“ bei neuen Anfragen (`browser` → 400 `invalid_device`); die Annahme-Mail nennt statt des Browser-Links die Mac-App mit Warnhinweis, und beim iPhone ohne TestFlight-Link steht nicht mehr „bis dahin geht alles im Browser“. Alte Anfragen mit „browser“ bekommen bei Annahme dieselbe Mail wie alle (iPhone, Android, Mac); auf der Plan-Seite steht bei ihnen weiter „Browser“. Wer nur einen Windows-PC oder einen Mac mit Intel-Chip hat, kann vor dem Start nicht mehr testen.

**3. Website hochladen:** die neue Tester-Seite (Gerät „Mac“, Download-Link zur .dmg), die Weiterleitung `Web/.htaccess` und die Rechtstexte der App (AGB ohne Browser-Version, Stand 5. Dezember 2026: `bash scripts/web-hochladen.sh recht`). Im Ordner `Web` auf dem Server alles andere löschen (`index.html`, `favicon.ico`, `_expo/`, `assets/`), nur `.htaccess` bleibt.

Schritte 1 bis 3 direkt nacheinander und in dieser Reihenfolge: Zwischen 1 und 3 bekommt, wer auf der alten Tester-Seite „Browser“ wählt, eine Fehlermeldung. Die neue Tester-Seite erst nach Schritt 2 hochladen – die alte Funktion `mail` weist „Mac“ ab.

**Mac-App für Tester bauen und hochladen:**
1. Im Projektordner `npm run mac:dmg` → `release/Lunaxora-<Version>-arm64.dmg` (Version aus `package.json`).
2. Die Datei per SFTP als **`Tester/lunaxora-mac.dmg`** hochladen (gleicher Ordner wie `lunaxora-beta.apk`) → `https://lunaxora.de/Tester/lunaxora-mac.dmg`. Neue Version: einfach überschreiben, der Link bleibt gleich.
3. Läuft nur auf **Macs mit Apple-Chip (M1 oder neuer)** – gebaut wird nur `arm64`, Intel-Macs gehen nicht.
4. Die App ist nur **ad hoc signiert und nicht notarisiert** – macOS blockiert deshalb das erste Öffnen. So geht es (steht genauso in der Annahme-Mail und auf der Tester-Seite): .dmg öffnen → Lunaxora in „Programme“ ziehen → öffnen → Meldung schließen (nicht „In den Papierkorb legen“) → **Systemeinstellungen → Datenschutz & Sicherheit** → ganz nach unten → bei Lunaxora **„Trotzdem öffnen“** → mit Mac-Passwort oder Touch ID bestätigen. Rechtsklick → „Öffnen“ reicht seit macOS 15 nicht mehr.
5. **Später:** mit dem Apple-Developer-Konto der GbR (Team `6K2MJVWZ7A`) ein **Developer-ID-Application**-Zertifikat anlegen, in `electron-builder.config.js` damit signieren (statt `identity: '-'`, mit `hardenedRuntime: true`) und **notarisieren** (`notarize`) – dann kommt keine Warnung mehr, und der Warnhinweis in Mail und Tester-Seite kann raus.

**Testen:**
1. `https://lunaxora.de/Web/` und `https://lunaxora.de/Web/register` → landen auf `https://lunaxora.de/`.
2. `https://lunaxora.de/Tester/lunaxora-mac.dmg` lädt die .dmg; auf einem anderen Mac (oder nach dem Herunterladen) wie oben öffnen.
3. Tester-Anfrage mit Gerät **Mac** → an kontakt@lunaxora.de kommt „Neue Tester-Anfrage“ mit `Gerät: Mac`; auf lunaxora.de/Plan/ steht „Mac“.
4. Annehmen → die Mail an die Test-Adresse enthält die Zeile `Mac – für Macs mit Apple-Chip (M1 oder neuer): https://lunaxora.de/Tester/lunaxora-mac.dmg` mit dem Warnhinweis, aber nichts mehr zu `/Web/` oder „im Browser“.
5. Test-Konto und Test-Anfrage wieder löschen: wie in Abschnitt 28, Schritt 8 (in der Mac-App → Warte-Seite → **Konto löschen**; die Tester-Anfrage geht mit).

## 31. Push-Mitteilungen (iPhone + Android, auch bei geschlossener App)

Bisher kamen Mitteilungen zum Team-Chat nur, solange Lunaxora offen war, und der Push für Antworten auf Angebote lief über den Expo-Push-Dienst (ohne Expo-Konto kam dort nie etwas an). Jetzt schickt der Server die Mitteilungen **direkt an Apple (APNs) und Google (FCM)** – ohne Expo, ohne Expo-Konto. Push gibt es **nur** für den **Team-Chat** (Alle im Team, Leitung, direkt), den **Tester-Chat** (Abschnitt 32) und **Antworten auf Angebote** (angenommen, abgelehnt, widerrufen). Urlaubsanträge, Krankmeldungen, Arbeitsplan und To-dos von der Leitung kommen weiter nur als Mitteilung der App selbst, solange sie läuft – dafür gibt es keinen Push vom Server.

**Reihenfolge beim Einrichten:** erst das **SQL** (Schritt 1) → dann die **Funktion `push` und die Secrets** von Apple und Google (Schritte 2–4) → **erst danach neue App-Builds** verteilen (Schritt 5). Andersherum geht nichts kaputt (siehe „Sicherheitsnetz“), aber Push kommt erst an, wenn alles steht.

So läuft es:
1. Die App meldet das Gerät an – nach der Anmeldung, beim Zurückkommen in die App und bei jeder Änderung unter **Profil → Benachrichtigungen** (`push_register_device`): iPhone mit dem Apple-Kennzeichen (`apns`), Android mit dem Firebase-Kennzeichen (`fcm`), dazu die Gerätekennung der App (dieselbe wie unter Profil → Geräte) und die Schalter **Team-Chat**, **Tester-Chat**, **Angebote** und **„Nachrichtentext in Mitteilungen zeigen“**. Abmelden oder alle drei Schalter aus (der Schalter Tester-Chat zählt nur für Tester; alle anderen sehen ihn nicht) → das Gerät wird ausgetragen. **Wird ein Gerät unter Profil → Geräte von einem anderen Gerät aus abgemeldet** (Abschnitt 22), fliegt seine Push-Anmeldung ebenfalls raus – auch wenn das abgemeldete Handy Lunaxora nie wieder öffnet. Höchstens 10 Geräte je Konto (das älteste fliegt raus).
2. Neue Chat-Nachricht oder Antwort auf ein Angebot → ein Trigger legt je Empfänger eine Zeile in `push_outbox` an und weckt die Funktion `push` (pg_net). Nie an den Absender selbst; im Team nur, wer den Chat sehen darf (Alle im Team: Inhaber + Team, Leitung: Inhaber + Mitgründer, direkt: nur die andere Person). Schreibt Luna für jemanden, zählt die Nachricht als seine.
3. Die Funktion `push` schickt an Apple bzw. Google, hakt die Zeile ab und trägt beim Gerät ein, wann es zuletzt geklappt hat (`push_tokens.last_ok_at`). Zusätzlich weckt pg_cron sie jede Minute, falls noch etwas wartet (Job `lunaxora-push`), und räumt auf (verschickt: nach 1 Tag weg, sonst nach 2 Tagen).

- **Texte:** Team-Chat oben „Alle im Team“ bzw. „Leitung“, darunter „Anna Berg: …“, direkt oben die Person; Tester-Chat „Tester-Chat“ / „Jonas M.: …“; Angebote „Angebot 2026-014 angenommen“ ohne Namen und Beträge. Nachrichten höchstens 200 Zeichen. Ist am Gerät „Nachrichtentext zeigen“ aus, kommt nur „LUNAXORA – Neue Nachricht im Team-Chat“ (bzw. „… im Tester-Chat“, „Neue Antwort auf ein Angebot“).
- **Sicherheitsnetz – keine verlorenen Mitteilungen:** Ein Handy schaltet seine eigenen Mitteilungen zu Chats und Angeboten (die die App selbst zeigt, solange sie läuft) **erst ab, wenn der Server diesem Gerät mindestens einmal wirklich eine Push-Mitteilung zugestellt hat** – `push_register_device` antwortet dann mit `verified: true` (= `last_ok_at` dieses Geräts nicht älter als 30 Tage). Solange Apple-Schlüssel oder Firebase noch fehlen oder falsch sind, bleiben die Mitteilungen der App also an. **Apple und Firebase später einzurichten ist deshalb harmlos.** Einziger Nebeneffekt: Die allererste Push-Mitteilung auf einem Gerät kann doppelt kommen (Push + Mitteilung der App); ab dem nächsten Start der App (oder spätestens 30 Minuten später beim Zurückkommen in die App) gibt es nur noch den Push. Fällt Apple bzw. Google später aus (Schlüssel gelöscht oder abgelehnt, Firebase-API aus), setzt die Funktion `last_ok_at` dieser Geräte wieder zurück – dann zeigt die App ihre eigenen Mitteilungen wieder, bis Push erneut klappt.
- **Kein Banner im offenen Chat:** Ist der Chat gerade offen, zeigt die App kein Banner. Antippen öffnet den Chat bzw. den Auftrag zum Angebot – gehört er zu einer anderen Firma, wechselt die App vorher dorthin (auch bei Angeboten).
- **Erlaubnis:** Die App fragt beim ersten Öffnen eines Chats (Team oder Tester), sonst unter **Profil → Benachrichtigungen → Erlauben**. iOS zeigt die Frage nur einmal – danach nur noch in den iPhone-Einstellungen → Lunaxora → Mitteilungen.
- **Mac-App:** kein Push. Mitteilungen wie bisher nur, solange die App läuft. Dasselbe gilt für Android-Builds ohne Firebase (Schritt 4).

**1. Datenbank:** Skript [`migrations/20261219090000_push_mitteilungen.sql`](migrations/20261219090000_push_mitteilungen.sql) im SQL Editor ausführen (Voraussetzung: alle Skripte bis `20261218090000_tester_mac.sql`, vor allem `20261125090000_push_angebote.sql`, `20261128090000_teams.sql` und `20261203090000_widerruf_online.sql`). Darf mehrfach laufen. Es erweitert `push_tokens` (Spalten `provider`, `apns_env`, `notify_team`, `notify_tester`, `notify_offers`, `preview`, `device_id`, `last_ok_at`), legt die Warteschlange `push_outbox` an (RLS an, aus der App kein Zugriff; je Zeile auch, zu welcher Nachricht sie gehört und von wem sie ist – `source_id`, `sender_id`), dazu `push_register_device` (meldet `{"verified": …}` zurück), `nexora_push_enqueue`, `nexora_push_kick`, `push_claim`, `push_done`, den geteilten Speicher fürs Apple-Anmeldetoken (`push_provider_cache`, nur für die Funktion) und die Trigger für den Team-Chat. Wird eine Chat-Nachricht gelöscht, verschwinden ihre noch nicht verschickten Mitteilungen aus der Warteschlange (beim Tester-Chat auch, wenn jemand entfernt wird). Schreibt jemand mehr als 20 Team-Nachrichten in einer Minute, gehen für weitere keine Mitteilungen raus (die Nachrichten selbst schon).
   **Damit ist der alte Expo-Weg abgelöst:** Das Skript ersetzt den Angebots-Push aus `20261125090000_push_angebote.sql` (dort ging es per `exp.host` an den Expo-Push-Dienst) – Antworten auf Angebote laufen jetzt auch über die Warteschlange und die Funktion `push`, mit der Firma im Push, damit Antippen in die richtige Firma wechselt. Alte Expo-Kennzeichen (`provider = 'expo'`) bleiben liegen und werden ignoriert. Prüfen:
   ```sql
   select proname from pg_proc where proname in ('push_register_device', 'nexora_push_enqueue', 'nexora_push_kick', 'push_claim', 'push_done');   -- 5 Zeilen
   select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'push_tokens' and column_name in ('device_id', 'last_ok_at');                                -- 2 Zeilen
   select jobname, schedule from cron.job where jobname = 'lunaxora-push';                                                                     -- * * * * *
   ```
   Fehlt die Zeile mit dem Job: **Database → Extensions → pg_cron** einschalten und das Skript nochmal ausführen. Ohne den Job klappt Push trotzdem (der Trigger weckt die Funktion sofort) – nur ohne zweiten Versuch und ohne Aufräumen.

**2. Funktion `push`:** Der Name muss **genau `push`** sein (klein; die Datenbank ruft `…/functions/v1/push` auf). Die Funktion hat **zwei Dateien**, `index.ts` und `logic.ts` – `index.ts` holt sich alles aus `./logic.ts`.
- **Im Dashboard:** **Edge Functions → Deploy a new function → Via Editor** → Name `push`. Der Editor zeigt eine Datei `index.ts`: ihren Inhalt komplett durch [`functions/push/index.ts`](functions/push/index.ts) ersetzen. Dann im Editor eine **zweite Datei anlegen** (**Add file** bzw. **+** neben der Dateiliste) und sie **genau `logic.ts`** nennen – klein geschrieben, ohne Ordner, nicht `Logic.ts` oder `logic.tsx` – und den Inhalt von [`functions/push/logic.ts`](functions/push/logic.ts) hineinkopieren → **Deploy**. Fehlt die zweite Datei oder heißt sie anders, scheitert das Deploy mit einer Meldung wie „Module not found … logic.ts“. Bei späteren Änderungen immer **beide** Dateien ersetzen.
- **Oder mit der Supabase-CLI** (lädt beide Dateien aus `supabase/functions/push/` und schaltet Verify JWT gleich aus): `npx supabase functions deploy push --no-verify-jwt --project-ref txifgiuxecaphmaucmdf`.
- In den Einstellungen der Funktion **Verify JWT ausschalten** (Pflicht: die Datenbank weckt sie ohne Anmeldung; die Funktion verschickt nur, was schon in der Warteschlange steht).
- **Prüfen** im Terminal: `curl -X POST https://txifgiuxecaphmaucmdf.supabase.co/functions/v1/push` → `{"ok":true}` (die Zahlen stehen unter **Edge Functions → push → Logs**). Im Browser öffnen zeigt `method_not_allowed` (GET) – das ist richtig so.

**3. Apple (iPhone)** – braucht die Rolle Account Holder oder Admin im Apple-Developer-Team der GbR (`6K2MJVWZ7A`), also **Pascal**:
1. [developer.apple.com/account](https://developer.apple.com/account) → **Certificates, Identifiers & Profiles → Identifiers** → `de.lunaxora.ios` → Haken bei **Push Notifications** → **Save**. Ein Zertifikat braucht es nicht – wir nehmen einen Schlüssel.
2. **Keys → +** → Name z. B. „Lunaxora Push“ → Haken bei **Apple Push Notifications service (APNs)** → falls Apple nach der Umgebung fragt: **Sandbox & Production** (Team Scoped) → **Continue → Register → Download**. Die .p8-Datei gibt es **nur einmal** – sicher aufbewahren (Passwort-Manager), nie ins Repository oder in einen Chat. Die **Key ID** (10 Zeichen) notieren.
3. **Edge Functions → Secrets:**

| Name | Inhalt |
| --- | --- |
| `APNS_KEY_ID` | Key ID aus Schritt 2 |
| `APNS_PRIVATE_KEY` | kompletter Inhalt der .p8-Datei, mit den Zeilen `-----BEGIN PRIVATE KEY-----` und `-----END PRIVATE KEY-----` (Zeilenumbrüche dürfen auch als `\n` geschrieben sein) |
| `APNS_TEAM_ID` | optional, Standard `6K2MJVWZ7A` |
| `APNS_BUNDLE_ID` | optional, Standard `de.lunaxora.ios` |

4. **Profil:** Mit eingeschaltetem Push braucht der iPhone-Build ein Profil, das Push enthält. Mit automatischer Signierung in Xcode passiert das beim nächsten Build von selbst; ein von Hand angelegtes Profil unter **Profiles** neu erzeugen und laden.

Umgebung: TestFlight und App Store schicken über **production**, ein Build direkt aus Xcode aufs iPhone über **sandbox**. Die Funktion versucht erst production, bei `BadDeviceToken` sandbox, und merkt sich je Gerät, was geklappt hat (`push_tokens.apns_env`). Das Anmelde-Token für Apple (aus dem .p8-Schlüssel) speichert die Funktion **geteilt in der Datenbank** und erneuert es nur selten – Apple erlaubt höchstens eine Erneuerung alle 20 Minuten.

**4. Android (Firebase)** – jeder mit Google-Konto:
1. [console.firebase.google.com](https://console.firebase.google.com) → **Projekt hinzufügen** (z. B. „Lunaxora“; Google Analytics ist nicht nötig) – oder dort das vorhandene Google-Cloud-Projekt wählen.
2. **Projektübersicht → App hinzufügen → Android** → Paketname genau **`de.lunaxora.app`** (Android behält diese ID) → **App registrieren** → **`google-services.json` herunterladen** → in den Projektordner legen (neben `app.json`). `app.config.js` nimmt sie automatisch in den Android-Build, sobald sie da liegt; ohne Datei baut Android wie bisher, nur ohne Push. Die Datei ist kein Geheimnis (sie steckt in jeder APK), gehört aber trotzdem nicht an öffentliche Orte. Die übrigen Schritte des Firebase-Assistenten (SDK einbauen) überspringen – das erledigt `expo-notifications`.
3. **Projekteinstellungen → Cloud Messaging:** **Firebase Cloud Messaging API (V1)** muss aktiviert sein (bei neuen Projekten Standard). Steht dort „deaktiviert“: in der [Google-Cloud-Konsole](https://console.cloud.google.com/apis/library/fcm.googleapis.com) dasselbe Projekt wählen → **Firebase Cloud Messaging API → Aktivieren**.
4. **Projekteinstellungen → Dienstkonten → Neuen privaten Schlüssel generieren** → JSON-Datei. Den **ganzen Inhalt** als Secret **`FCM_SERVICE_ACCOUNT`** speichern. Diese Datei **ist** geheim: nie in die App, ins Repository oder in einen Chat – nach dem Eintragen am besten löschen.

Fehlen die Apple- oder Google-Secrets, überspringt die Funktion diese Geräte still (eine Warnung im Log) – es staut sich nichts, und dank Sicherheitsnetz zeigen die Handys ihre eigenen Mitteilungen weiter.

**5. Neue App-Builds** – **erst nach den Schritten 1–4** (Push braucht einen neuen nativen Build; Expo Go kann es nicht):
- In `app.json` steckt jetzt das Plugin `expo-notifications` (iPhone: Fähigkeit Push Notifications / `aps-environment`; Android: Symbol, Farbe und Kanal für Mitteilungen). Die Ordner `ios/` und `android/` werden daraus erzeugt – vor dem Bauen neu erzeugen: `npx expo prebuild --clean` (dort nie von Hand etwas ändern).
- **iPhone:** neuer Build → TestFlight. Erst dieser Build meldet sich bei Apple an.
- **Android:** neue APK mit `google-services.json` im Projektordner bauen und als `Tester/lunaxora-beta.apk` hochladen.
- **Mac-App:** für Push nichts zu tun. Für den Tester-Chat (Abschnitt 32) braucht sie trotzdem eine neue Version.
- **Rechtstexte** (Stand 6. Dezember 2026) → `bash scripts/web-hochladen.sh recht`: `web-recht/datenschutz.html` beschreibt Push jetzt direkt über Apple und Google (statt Expo) in Abschnitt 10 und den Tester-Chat als Teil von Abschnitt 6 (Anker `#tester-chat`). Die Nummern der Abschnitte sind gleich geblieben – Links wie `datenschutz.html#s4` oder `#s19` von der Website stimmen weiter. `web-recht/avv.html` nennt in Anlage 2 Apple und Google statt Expo. Neue Unterauftragsverarbeiter kündigt der AV-Vertrag (§ 9) vier Wochen vorher per E-Mail oder in der App an – vor dem Start betrifft das nur Tester.

**6. Testen** – zwei Konten im selben Team, z. B. du auf dem iPhone, ein Test-Konto in der Mac-App:
1. Neuen Build auf dem iPhone öffnen, anmelden, den Team-Chat öffnen → „Lunaxora möchte dir Mitteilungen senden“ → **Erlauben**.
2. Ist das Gerät angekommen? Im SQL Editor:
   ```sql
   select u.email, t.provider, t.platform, t.apns_env, t.device_id, t.last_ok_at,
          t.notify_team, t.notify_tester, t.notify_offers, t.preview, t.updated_at
     from public.push_tokens t join auth.users u on u.id = t.user_id
    where t.provider in ('apns', 'fcm') order by t.updated_at desc;     -- apns / ios (Android: fcm / android), last_ok_at noch leer
   ```
3. Lunaxora auf dem iPhone **ganz schließen** (App-Umschalter, Lunaxora nach oben wegwischen) und das iPhone sperren.
4. In der Mac-App im Chat „Alle im Team“ etwas schreiben → nach wenigen Sekunden kommt auf dem iPhone „Alle im Team – <Name>: …“. Antippen → der Chat öffnet sich. `apns_env` steht danach auf `production` (TestFlight) bzw. `sandbox` (Xcode), `last_ok_at` auf jetzt – ab der nächsten Anmeldung des Geräts zeigt das iPhone keine eigenen Chat-Mitteilungen mehr (Sicherheitsnetz).
5. Profil → Benachrichtigungen → „Nachrichtentext in Mitteilungen zeigen“ aus → die nächste Nachricht kommt als „LUNAXORA – Neue Nachricht im Team-Chat“.
6. Genauso: Tester-Chat (Abschnitt 32) und ein Angebot, das ein Kunde online annimmt.
7. Abmelden testen: in der Mac-App **Profil → Geräte → iPhone abmelden** → die Zeile des iPhones in `push_tokens` ist weg, die nächste Chat-Nachricht kommt dort nicht mehr an.
8. Kommt nichts: **Edge Functions → push → Logs** und die Warteschlange ansehen:
   ```sql
   select kind, count(*) filter (where sent_at is null) as offen,
          count(*) filter (where sent_at is not null) as verschickt,
          count(*) filter (where sent_at is null and attempts >= 5) as aufgegeben
     from public.push_outbox group by kind;
   select public.nexora_push_kick();   -- Funktion von Hand anstoßen
   ```

**Probleme** (Meldungen unter **Edge Functions → push → Logs**; Kennzeichen stehen dort nur mit den ersten 8 Zeichen, Nachrichtentexte nie):

| Meldung | Lösung |
|---|---|
| `Missing authorization header` / `Invalid JWT` (401, nichts im Log) | **Verify JWT** der Funktion ausschalten (Schritt 2) |
| Deploy scheitert mit `Module not found … logic.ts` | zweite Datei fehlt oder heißt anders: im Editor genau `logic.ts` anlegen (Schritt 2) |
| `setup_missing` (500) | Skript aus Schritt 1 fehlt |
| `APNS_KEY_ID / APNS_PRIVATE_KEY fehlen – iPhones übersprungen` | Apple-Secrets aus Schritt 3 fehlen oder sind falsch geschrieben |
| `APNS_PRIVATE_KEY lässt sich nicht lesen` | den kompletten Inhalt der .p8-Datei eintragen, mit BEGIN- und END-Zeile |
| Apple lehnt ab (InvalidProviderToken) | APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID und den Schlüssel prüfen: `APNS_KEY_ID` = Key ID genau dieses Schlüssels, `APNS_TEAM_ID` = `6K2MJVWZ7A`, `APNS_BUNDLE_ID` = `de.lunaxora.ios`. Hilft das nicht: Schlüssel widerrufen → neuen anlegen (Schritt 3) |
| TooManyProviderTokenUpdates | kommt nicht mehr vor (Schlüssel wird geteilt gespeichert); falls doch: 20 Minuten warten |
| `Apple lehnt ab (… TopicDisallowed)` / `BadTopic` | `APNS_BUNDLE_ID` muss `de.lunaxora.ios` sein, und am Identifier muss Push Notifications an sein |
| `Apple-Sandbox lehnt ab … – ist der Schlüssel auch für Sandbox freigegeben?` | Schlüssel nur für Production angelegt. TestFlight geht trotzdem; für Builds direkt aus Xcode einen Schlüssel mit „Sandbox & Production“ anlegen |
| `Gerät abcd1234… entfernt (Apple production 400 BadDeviceToken)` bzw. `… 410 Unregistered` | normal: Kennzeichen ungültig (App gelöscht, neu installiert, andere Umgebung). Das Gerät meldet sich beim nächsten Öffnen der App neu an |
| `Apple (production) nicht erreichbar (HTTP/2?)` | Apple spricht nur HTTP/2. Einzeln: Netz, die Mitteilung wird bis zu 5-mal wiederholt. Dauerhaft: Supabase-Status prüfen und uns Bescheid geben |
| `FCM_SERVICE_ACCOUNT fehlt – Android-Geräte übersprungen` | Secret aus Schritt 4 fehlt |
| `FCM_SERVICE_ACCOUNT ist kein gültiges Dienstkonto-JSON` | die ganze JSON-Datei eintragen (beginnt mit `{"type": "service_account"`) |
| Google lehnt ab (403) | in der Google-Cloud-Konsole die Firebase Cloud Messaging API einschalten (Schritt 4.3); das Dienstkonto muss aus demselben Firebase-Projekt sein wie `google-services.json` |
| `Google-Anmeldung gescheitert` | `FCM_SERVICE_ACCOUNT` neu eintragen (ganze JSON-Datei, Schritt 4.4) |
| `SENDER_ID_MISMATCH` | `google-services.json` (im Build) und `FCM_SERVICE_ACCOUNT` gehören zu verschiedenen Firebase-Projekten |
| Android: keine Zeile `fcm` in `push_tokens` | Build ohne `google-services.json` (Firebase fehlt): Datei in den Projektordner, `npx expo prebuild --clean`, neu bauen. Bis dahin kommen Mitteilungen nur, solange Lunaxora offen ist |
| iPhone: keine Zeile `apns` | Mitteilungen in den iPhone-Einstellungen → Lunaxora erlaubt? Alter Build ohne Push (Schritt 5)? Alle drei Schalter aus? |
| Mitteilungen kommen doppelt | am Anfang normal (Sicherheitsnetz): bis Apple/Google dem Gerät einmal zugestellt haben und die App das erfährt (beim nächsten Start, spätestens 30 Minuten später beim Zurückkommen). Bleibt `last_ok_at` leer, kommt der Push nicht an – Logs prüfen |

**Datenschutz:** Gespeichert werden je Gerät das Kennzeichen von Apple bzw. Google, iPhone oder Android, die Gerätekennung der App, die Apple-Umgebung, die Schalter, wann es sich zuletzt gemeldet hat und wann zuletzt eine Mitteilung zugestellt wurde – bis zum Abmelden (auch vom anderen Gerät aus), bis alle Schalter aus sind, bis zum Löschen des Kontos oder bis Apple/Google es für ungültig erklärt. Die Warteschlange (mit Empfänger und Text) leert sich nach spätestens 2 Tagen und ist für die App unsichtbar. Apple bzw. Google bekommen das Kennzeichen, Titel, Text und zufällige IDs (Firma, Chat, Angebot, Auftrag) – den Nachrichtentext nur, wenn „Nachrichtentext zeigen“ an ist. Steht in `web-recht/datenschutz.html`, Abschnitt 10.

## 32. Tester-Chat (alle Tester und das LUNAXORA-Team)

Ein gemeinsamer Gruppen-Chat in der App für **alle Tester und euch beide**: Menüpunkt **Tester-Chat** (nur für Mitglieder sichtbar, mit Zähler für ungelesene Nachrichten). Alle schreiben und antworten (mit Zitat), **Direktnachrichten zwischen Testern gibt es nicht**. Andere sehen nur **Vorname + ersten Buchstaben des Nachnamens** aus dem Namen im Profil („Jonas M.“) – nie E-Mail, Firmen- oder Geschäftsname; ohne Namen steht „Tester“ da. Eine Liste aller Mitglieder zeigt die App nicht. Admins haben das Abzeichen **„LUNAXORA-Team“**. Luna liest und schreibt dort nicht. Neue Nachrichten kommen als Push (Abschnitt 31, Schalter **Tester-Chat** unter Profil → Benachrichtigungen). Höchstens 8 Nachrichten pro Minute und Person, bis 2.000 Zeichen.

**Wer drin ist** (automatisch, prüft die Datenbank):
- wer einen **Tester-Code** eingelöst hat (`tester_redemptions`, Abschnitt 26),
- wer **von Hand vorab freigeschaltet** ist (`launch_early_access`, Abschnitt 25),
- wer eine **angenommene Tester-Anfrage** hat (`tester_requests`, Status `approved`) und mit derselben, **bestätigten** E-Mail-Adresse ein Konto hat,
- die **Admins** aus `tester_chat_admins` – immer drin, lassen sich nicht stummschalten oder entfernen.

**Nie drin:** das Demo-Konto für die Apple-Prüfung, **`kontakt@lunaxora.de`** – auch nicht, wenn es von Hand vorab freigeschaltet ist (`launch_early_access`). Es sieht den Menüpunkt nicht und bekommt keine Tester-Chat-Mitteilungen. Wer aus dem Chat entfernt wurde, sieht ihn ebenfalls nicht mehr.

**Zeitplan** (hängt an `app_launch.launch_at`, Abschnitt 25):
- **bis zum Start** (1. Februar 2027, 0 Uhr): alle schreiben;
- **ab dem Start:** nur noch lesen – die App sagt das über dem Eingabefeld;
- **30 Tage nach dem Start** (3. März 2027, 0 Uhr): Der Chat ist weg. Der pg_cron-Job `lunaxora-tester-chat` (täglich 3:30 Uhr UTC) löscht danach alle Nachrichten, Lesestände und Stummschaltungen. Wird der Start verschoben, wandern beide Termine mit.

**Einrichten:**
1. **Datenbank:** Skript [`migrations/20261220090000_tester_chat.sql`](migrations/20261220090000_tester_chat.sql) im SQL Editor ausführen – **nach** Abschnitt 31 (braucht die Push-Warteschlange) und den Skripten aus Abschnitt 25 und 26. Darf mehrfach laufen. Es legt `tester_messages`, `tester_chat_state` und `tester_chat_admins` an (RLS an; Nachrichten lesen und schreiben nur Mitglieder, alles andere nur über Funktionen), die Funktionen für die App (`tester_chat_state`, `tester_chat_people`, `tester_chat_read`, `tester_chat_delete`, `tester_chat_moderate`), den Push-Trigger, Realtime und den Löschjob. Prüfen:
   ```sql
   select proname from pg_proc where proname in ('tester_chat_state', 'tester_chat_people', 'tester_chat_read', 'tester_chat_delete', 'tester_chat_moderate');   -- 5 Zeilen
   select jobname, schedule from cron.job where jobname = 'lunaxora-tester-chat';                                                                       -- 30 3 * * *
   select * from public.nexora_tester_chat_window();      -- 2027-01-31 23:00:00+00 und 2027-03-02 23:00:00+00 (= 1.2. und 3.3., 0 Uhr deutscher Zeit)
   select count(*) from public.nexora_tester_chat_members();   -- so viele sind drin (Admins + Tester)
   select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'tester_messages';   -- 1
   ```
   Fehlt der Job: **Database → Extensions → pg_cron** einschalten und das Skript nochmal ausführen. Ohne Job sieht 30 Tage nach dem Start trotzdem niemand mehr etwas – gelöscht wird dann erst mit `select public.nexora_tester_chat_cleanup();` von Hand.
2. **Admins eintragen:** [`website/tester-chat-admins.sql`](website/tester-chat-admins.sql) öffnen, `HIER-TOMS-EMAIL` und `HIER-PASCALS-EMAIL` durch die E-Mail-Adressen **eurer eigenen App-Konten** ersetzen (so, wie ihr euch in der App anmeldet) → im SQL Editor des App-Projekts ausführen. Die Abfrage darunter zeigt, wer Admin ist. **Nicht `kontakt@lunaxora.de`** – das ist das Demo-Konto für die Apple-Prüfung (das Skript überspringt es). Das Konto muss es schon geben.
3. **App:** keine neue Server-Funktion. Den Menüpunkt bringen die neuen Builds aus Abschnitt 31 (iPhone, Android) und eine neue Mac-App (`npm run mac:dmg`, als `Tester/lunaxora-mac.dmg` hochladen, Abschnitt 30).
4. **Datenschutz:** steht in `web-recht/datenschutz.html` als Teil von Abschnitt 6 („Tester-Chat in der Testphase“, Anker `#tester-chat`), Löschfristen in Abschnitt 19 – hochladen mit `bash scripts/web-hochladen.sh recht` (wie in Abschnitt 31).

**Moderation in der App** (nur Admins): am Handy die Nachricht gedrückt halten, in der Mac-App mit der Maus darauf zeigen → **Nachricht löschen**, **24 h stummschalten**, **Stummschaltung aufheben**, **Aus dem Chat entfernen**. Eigene Nachrichten löschen darf jeder. Stummgeschaltete sehen über dem Eingabefeld, bis wann; Entfernte sehen den Chat gar nicht mehr (ihre alten Nachrichten bleiben, bis ein Admin sie löscht).

**Im SQL Editor:**
```sql
-- letzte Nachrichten mit dem Namen, den alle sehen
select m.created_at, public.nexora_tester_chat_name(m.sender_id) as name, m.body
  from public.tester_messages m order by m.created_at desc limit 50;

-- wer ist stummgeschaltet oder entfernt
select u.email, s.muted_until, s.banned from public.tester_chat_state s
  join auth.users u on u.id = s.user_id where s.banned or s.muted_until > now();

-- jemanden wieder in den Chat holen (Entfernen rückgängig)
update public.tester_chat_state set banned = false, updated_at = now()
 where user_id = (select id from auth.users where lower(email) = lower('name@beispiel.de'));
```

**Testen:** mit einem Tester-Konto (z. B. Tester-Code eingelöst) und deinem Admin-Konto: beide sehen **Tester-Chat** im Menü; der Tester sieht dich als „Tom G.“ mit „LUNAXORA-Team“. Schreiben, antworten, eigene Nachricht löschen; als Admin den Tester 24 h stummschalten → er sieht den Hinweis und kann nicht schreiben → Stummschaltung aufheben. Ein Konto ohne Tester-Status sieht den Menüpunkt nicht. Push wie in Abschnitt 31, Schritt 6.

**Konto löschen** (Abschnitt 18): eigene Nachrichten und Stand sind sofort weg; Antworten anderer darauf bleiben, nur ohne Zitat. Nichts am Chat hält das Löschen auf.

## 33. In mehreren Teams sein (Profil → Firmen → „Einem Team beitreten“)

Jeder kann unter **Profil → Firmen** einem (weiteren) Team beitreten – mit dem Einladungscode der Firma (dort Profil → Team → Einladen). Die Firmen wechselt man wie bisher unter Profil → Firmen. Kein Abo nötig, die Plätze zählt weiter das Team, das einlädt.

**Einmal ausführen:** Skript `20261223090000_mehrere_teams.sql` (SQL Editor → New query → Run; darf mehrfach laufen, keine Funktion neu einspielen). Danach gilt:

- **Eigene Firma bleibt sichtbar**, wenn sie genutzt wird: eigenes Team, weitere Firmen, bezahltes Abo (Stripe, App Store, Google Play – Tester-Codes, Gutscheine und Testphase zählen nicht) oder eigene Einträge (Kunden, Aufträge, Belege, Ausgaben, Termine, Aufgaben, Ziele, Lager, Social-Ideen, Hashtags, Kunden-Einladungen). Eine ungenutzte eigene Firma (z. B. direkt mit Code angemeldet) bleibt verborgen, solange man in einem Team ist – außer sie ist gerade offen (sie verschwindet nie mitten in der Arbeit). Beide Beitrittswege (Profil → Firmen und Profil → Team) warnen vorher davor. Die Firma-Seite schlägt Name und Rechtsform aus dem Profil nur noch für die eigene erste Firma vor – nicht, wenn das die Daten einer Firma sind, der man mit Code beigetreten ist. Das Skript meldet, wie viele Teammitglieder ihre Firma dadurch sehen.
- **Standard-Firma** (ohne Auswahl, z. B. neues Gerät oder ältere App): bleibt wie bisher – in keinem Team die eigene, sonst das zuerst beigetretene Team. Neu nur: Wer selbst ein Team oder weitere Firmen hat, bleibt auch nach dem Beitritt zu einem fremden Team in der eigenen Firma. Das Skript meldet, für wie viele sich das ändert.
- **Nie still ins falsche Team:** Nennt die App eine Firma, zu der man nicht mehr gehört (z. B. gerade entfernt), gilt die eigene erste Firma. Die App schickt die offene Firma ab jetzt immer mit, lädt die Firmenliste jede Minute neu (nur die neueste Antwort zählt) und wechselt so spätestens nach einer Minute in eine Firma, zu der man gehört. Ältere Builds laufen weiter über die Standard-Firma.
- **Schon im Team:** ein (neuer oder schon benutzter) Code einer Firma, in deren Team man ist → „Du bist schon in diesem Team.“; ein neuer Code bleibt unbenutzt. Ältere App-Versionen zeigen hier „Technische Details: already_member“.
- **Kosten-Übersicht** (`kosten.pro_konto` Spalte `team_von` und `kosten.pro_kunde`): Eine Person zählt zur Firma ihrer Standard-Firma (vorher immer zum ersten Team).
- **Nur die offene Firma:** Erinnerungen an Termine und Aufgaben (iPhone/Android) plant die App für die Firma, die gerade offen ist; der Mac zeigt Team-Chats ohne Mitteilung nur für die offene Firma. Chat-Mitteilungen aufs Handy kommen für alle Teams (Tippen wechselt die Firma). Gilt genauso für weitere eigene Firmen.
- **Geräte-Grenze:** gilt nach dem Abo der offenen Firma. Ist dieses Gerät dort gesperrt, bietet die Sperrseite „Zu … wechseln“ für die anderen Firmen an.

**Testen:** Konto 1 lädt ein, Konto 2 (mit eigenen Kunden) tritt unter Profil → Firmen bei → die App öffnet das Team, Firmen zeigt beide (das Team als „Gerade offen“, die eigene als „Deine Firma“). Einen neuen Code derselben Firma eingeben → „Du bist schon in diesem Team.“ (der Code bleibt offen). Ein Konto ganz ohne Einträge sieht auf der Beitrittsseite die Warnung, dass seine Firma ausgeblendet wird. Konto 1 entfernt Konto 2, während Konto 2 das Team offen hat → spätestens nach einer Minute wechselt Konto 2 in eine Firma, zu der es gehört (nie in ein anderes Team).

## 34. Alle Rechtsformen und der Wachstums-Fahrplan (seit 14. Dezember 2026)

**Rechtsform:** Im Onboarding und unter **Firma** ist die Rechtsform jetzt ein Eingabefeld – beim Tippen klappt eine Liste mit allen Rechtsformen in Deutschland auf (Einzelunternehmen, Freiberufler, e.K., GbR, eGbR, OHG, KG, GmbH & Co. KG, UG & Co. KG, PartG, PartG mbB, UG, GmbH, gGmbH, AG, KGaA, SE, eG, e.V., Stiftung, ausländische Rechtsform). Je nach Rechtsform fragt die Firma-Seite nach Gesellschaftern, Vertretung (Geschäftsführung, Vorstand, Komplementärin) und Register; Pflichtangaben stehen in der Fußzeile der PDFs, der Steuer-Hinweis passt sich an.

**Wachstums-Fahrplan:** Wer den Gründer-Fahrplan komplett abhakt, sieht „Du bist bereit, jetzt richtig durchzuziehen“. Mit **Starten** verschwindet der alte Fahrplan, Luna analysiert die Firma (Kunden, Aufträge, Einnahmen/Ausgaben der letzten 6 Monate, Social Media – nur zusammengezählte Zahlen und Leistungs-Titel, keine Kundennamen oder Kontaktdaten) und erstellt einen eigenen Fahrplan mit 4 Phasen. Das zählt wie **eine** Luna-Nachricht. Gespeichert in `growth_plans` (einer pro Person, wie der Gründer-Fahrplan).

**Einspielen (Reihenfolge egal):**
1. Skript `20261224090000_rechtsformen_wachstum.sql` im SQL Editor des **App-Projekts** ausführen (darf mehrfach laufen). Ohne Skript lassen sich die neuen Rechtsformen nicht speichern und der Wachstums-Fahrplan nicht sichern.
2. Funktion `assistant` neu einspielen (Modus `growth`), keine neuen Secrets. Eine alte Funktion antwortet mit `empty_text` – die App sagt dann, dass die Funktion neu eingespielt werden muss.

**Testen:** Firma → Rechtsform „ohg“ tippen → „Offene Handelsgesellschaft (OHG)“ wählen → Gesellschafter, Registergericht und Handelsregister-Nr. erscheinen, speichern klappt. Fahrplan: letzten offenen Schritt abhaken → Animation → Starten → Luna analysiert → neuer Fahrplan mit Analyse, Stärken und Hebeln; Schritte abhaken, App neu öffnen → Haken sind noch da.

## 35. Windows-PC als drittes Gerät (Profil → Geräte)

Mit Abo läuft ein Konto jetzt auf **drei** Geräten gleichzeitig: einem iPhone (Handy), einem **Mac** und einem **Windows-PC** (Windows-App, `npm run win:exe`, siehe README im Hauptordner). Unter **Profil → Geräte** stehen alle drei Plätze; jedes angemeldete Gerät kann die anderen abmelden. Ein zweiter Windows-PC zeigt wie bisher „Melde dich zuerst auf dem anderen Windows-PC ab“. Gratis bleibt ohne Grenze.

1. Skript [`migrations/20261225090000_windows_geraet.sql`](migrations/20261225090000_windows_geraet.sql) im SQL Editor ausführen (Voraussetzung: `20261210090000_geraet_abmelden.sql`, darf mehrfach laufen). Es erlaubt die Art `windows` in `account_devices` und ersetzt `nexora_device_kind` und `device_sign_out_other`. `device_claim`, `device_status` und `device_release` bleiben, keine Server-Funktion muss neu eingespielt werden.
2. **Vor der ersten Anmeldung in der Windows-App ausführen.** Ohne das Skript kennt der Server die Art `windows` nicht und behandelt den Windows-PC wie ein Handy: Ist schon ein iPhone angemeldet, sperrt die Windows-App („… auf einem anderen iPhone angemeldet“), sonst belegt sie den Handy-Platz. Nach dem Skript zieht der Windows-PC bei der nächsten Prüfung (spätestens nach einer Minute) von selbst auf seinen eigenen Platz um.
3. Die Art `computer` heißt weiter so und ist der **Mac**-Platz – schon eingetragene Macs und ältere App-Versionen laufen unverändert. Die App erkennt die Art am User-Agent (`kindFromUserAgent` in `src/lib/device-logic.ts`): Windows-App und Browser unter Windows → `windows`, Mac-App und andere Browser am Computer → `computer`.

**Testen:** Skript ausführen → mit einem Pro-Konto auf dem iPhone, in der Mac-App und in der Windows-App anmelden → alle drei laufen, Profil → Geräte zeigt iPhone, Mac und Windows-PC. Am Mac beim Windows-PC „Abmelden“ → die Windows-App meldet sich spätestens nach einer Minute ab.

## 36. Unternehmens-Analyse als Mindmap (seit 20. Dezember 2026)

**Was neu ist:** Der Knopf **Unternehmen analysieren** bei Luna liefert nicht mehr nur Text. Luna bewertet jeden wichtigen Bereich mit **1–10 Punkten** (Kunden, Aufträge, Rechnungen, Umsatz & Gewinn, Termine, To-dos & Ziele, Social Media, Werbung; 0 = keine Daten). Die Mindmap steht schon da, während Luna rechnet: in der Mitte die Firma, daran die Bereiche mit je einer Skala. Mit der Antwort füllen sich die Skalen. Antippen zeigt, was hakt und was man tun kann, dazu „… öffnen“ und „Mit Luna besprechen“. Unter Lunas Antwort im Chat öffnet „Analyse ansehen“ die Mindmap erneut. Mitarbeiter bekommen nur Bereiche bewertet, für die sie Rechte haben. Das zählt wie **eine** Luna-Nachricht.

**Einspielen:** Funktion `assistant` neu einspielen (neuer Modus `analysis`), kein Skript, keine neuen Secrets. Solange die alte Funktion läuft, beantwortet sie die Analyse wie im Chat – die App zeigt dann wie bisher nur Lunas Text (keine Fehlermeldung).

**Testen:** Luna → Unternehmen analysieren → Mindmap ohne Punkte, „Läuft seit …“ → Punkte erscheinen → einen Bereich antippen → „Was hakt“ und „Was du tun kannst“ → schließen → „Analyse ansehen“ im Chat öffnet sie wieder.

## 37. Fünf Geräte je Konto (Profil → Geräte, seit 26. Dezember 2026)

Mit Abo (Pro, Business, Teams, Testphase) läuft ein Konto jetzt auf **fünf Geräten gleichzeitig: je ein Handy, iPad, Android-Tablet, Mac und Windows-PC**. Vorher belegten iPad und Android-Tablet den Handy-Platz. Ein zweites Gerät der gleichen Art (z. B. ein zweites Handy) zeigt weiter „Dein Konto ist schon auf einem anderen Handy angemeldet“. Gratis hat auf dem Server weiter keine Grenze.

1. Skript [`migrations/20261226090000_fuenf_geraete.sql`](migrations/20261226090000_fuenf_geraete.sql) im SQL Editor ausführen (Voraussetzung: `20261210090000_geraet_abmelden.sql`, darf mehrfach laufen). Es erlaubt die Arten `ipad` und `tablet` in `account_devices` und ersetzt `nexora_device_kind` und `device_sign_out_other`. **Es enthält das Windows-Skript aus Abschnitt 35** – das ältere danach nicht mehr ausführen. Keine Server-Funktion, keine neuen Secrets.
2. Neue App-Versionen für iPad und Android: Erst sie melden sich als `ipad` bzw. `tablet`. Ältere Versionen belegen weiter den Handy-Platz. Die Reihenfolge ist egal; sobald beides da ist, zieht das Gerät bei der nächsten Prüfung (spätestens nach einer Minute) von selbst um.
3. So erkennt die App die Art (`src/lib/device-logic.ts`): iPad über `Platform.isPad`; Android-Tablet ab 600 dp kürzerer Bildschirmseite (Falt-Handys zählen aufgeklappt gestartet deshalb als Tablet); im Browser am User-Agent, das iPad zusätzlich am Touchscreen, weil Safari sich dort als Mac ausgibt.

**Testen:** Skript ausführen → mit einem Pro-Konto auf Handy, iPad und Mac anmelden → alle laufen gleichzeitig, Profil → Geräte zeigt fünf Zeilen. Am Mac beim iPad „Abmelden“ → das iPad meldet sich spätestens nach einer Minute ab.

## 38. Angebote und Rechnungen ändern und löschen (seit 27. Dezember 2026)

**Was neu ist:** „Luna, mach bei Rechnung 4 aus 40 € pro Stunde 45 €“ oder „Lösch das Angebot AN-2026-0002“. Luna zeigt vorher eine Karte mit den Änderungen und dem Betrag bisher → neu, erst nach deiner Bestätigung passiert etwas. Danach speichert die App ein neues PDF. Dazu ändert und löscht Luna abgelegte Dokumente und Nummern der Firma (Bereich **Dokumente**, nur Inhaber und Mitgründer).

- Die **Nummer** bleibt beim Ändern gleich und wird nach dem Löschen nie neu vergeben. Das Rechnungsdatum bleibt im selben Jahr.
- Jede bisherige Fassung steht in `document_history` (nur lesbar) – auch gelöschte Dokumente. So lässt sich eine Lücke in den Nummern erklären.
- Ein geändertes **Angebot** muss neu verschickt werden: Der alte Kunden-Link gilt nicht mehr. **Online angenommene** Angebote lassen sich weder ändern noch löschen (Vertrag).
- Im Team braucht es das Recht „Angebote & Rechnungen“ (bearbeiten).
- **Rechnung schon beim Kunden?** Dann reicht Löschen nicht, er braucht eine Stornorechnung bzw. die berichtigte Fassung. Luna weist darauf hin; im Zweifel die Steuerberatung fragen.

**Einspielen** (in dieser Reihenfolge – ältere Apps ignorieren die neuen Vorschläge von Luna):

1. Skript [`migrations/20261227090000_dokumente_aendern.sql`](migrations/20261227090000_dokumente_aendern.sql) im SQL Editor ausführen (darf mehrfach laufen). Ohne das Skript sagt die App, dass es fehlt.
2. Neue App-Version bauen und installieren (Windows: `npm run win:exe`).
3. Funktion `assistant` neu einspielen (Inhalt von [`functions/assistant/index.ts`](functions/assistant/index.ts) komplett ersetzen → Deploy). Keine neuen Secrets.
4. Datenschutzerklärung neu hochladen (`bash scripts/web-hochladen.sh recht`).

**Gelöschtes oder geändertes Dokument nachsehen** (SQL Editor):
```sql
select created_at, action, number, document ->> 'total' as betrag, document -> 'data' as inhalt
  from public.document_history order by created_at desc limit 20;
```

**Testen:** Test-Rechnung erstellen → Luna: „Gib auf die letzte Rechnung 10 % Rabatt“ → Karte prüfen → bestätigen → neues PDF, Betrag in der App neu → „Lösch sie wieder“ → bestätigen → weg, die nächste Rechnung bekommt die folgende Nummer.

## Sicherheit

- In der App steht nur der **Publishable Key** (`.env`). Der ist öffentlich und darf in die App.
- **Niemals** in die App oder ins Repository: Datenbank-Passwort, `secret`- bzw. `service_role`-Key, Anthropic-API-Schlüssel (`sk-ant-…`), Groq-Schlüssel (`gsk_…`), Stripe-Secret-Key (`sk_live_…`/`sk_test_…`/`rk_…`) und Webhook-Secret (`whsec_…`), TikTok-Client-Secret, Instagram-App-Geheimcode, Google-Ads-Clientschlüssel (`GOOGLE_ADS_CLIENT_SECRET`), der APNs-Schlüssel von Apple (`.p8`, `APNS_PRIVATE_KEY`) und das Firebase-Dienstkonto (`FCM_SERVICE_ACCOUNT`) – diese Schlüssel nur als Supabase-Geheimnis. `google-services.json` ist kein Geheimnis (steckt in jeder Android-App), gehört aber nicht an öffentliche Orte.

## Missbrauch-Schutz (Sicherheitsprüfung vom 6. Dezember 2026)

Die Prüfung hat keine echte XSS- oder SQL-Lücke gefunden, aber Wege, unsere echte Absender-Adresse und Luna zu missbrauchen. Das ist jetzt zu:

**1. Skript ausführen:** [`migrations/20261221090000_missbrauch.sql`](migrations/20261221090000_missbrauch.sql) im SQL Editor des App-Projekts (darf mehrfach laufen).
- `/kuendigen/` (ohne Anmeldung, § 312k BGB): pro E-Mail-Adresse höchstens 3 je Stunde und 5 je Tag. Die Grenze für alle (60 je Stunde) zählt nur noch Adressen **ohne** LUNAXORA-Konto. Darüber wird die Kündigung gespeichert (`suppressed = true`), aber ohne Mail; die Seite sieht dieselbe Antwort. Echte Kunden lassen sich so nicht mehr aussperren.
- Tester-Anfragen: die 40 je Stunde zählen nur noch Anfragen ohne IP, dazu eine Notbremse von 200 je Stunde.

**2. Funktion `mail` neu einspielen** (Edge Functions → mail → Code → Inhalt von [`functions/mail/index.ts`](functions/mail/index.ts) komplett ersetzen → Deploy):
- Absendername kommt nur noch aus den **Firmendaten** (Firmenname, sonst Inhaber) mit „über LUNAXORA“, z. B. „GP Gartenservice über LUNAXORA“. Ohne Namen: Fehler `missing_company_name`. Namen mit „LUNAXORA“ nur für Konten mit @lunaxora.de (`company_name_reserved`).
- Antwort-an: E-Mail aus den Firmendaten, sonst die des Kontos. `from_name` und `reply_to` aus der App zählen nicht mehr.
- Unter jeder Mail eines Nutzers steht „Diese E-Mail hat … über LUNAXORA verschickt.“ Der Datenschutz-Link hat einen festen Betreff ohne Namen und den Hinweis „Sie kennen … nicht? Dann ignorieren Sie diese E-Mail.“
- Nur mit **bestätigter E-Mail-Adresse** (`email_not_confirmed`) und nur, wenn die App für das Konto offen ist (**Startsperre**, `not_launched`).
- Bremse: bezahlte Abos 20 je Stunde / 100 je Tag; Testphase und Datenschutz-Link im Gratis-Abo 3 / 10.
- Kündigungsbestätigung: Name und Firma einzeilig, Links und E-Mail-Adressen werden zu „[Link entfernt]“, der Grund steht als Zitat („> “) unter den festen Zeilen. Gibt es zur Adresse **kein Konto**, steht kein Text aus dem Formular in der Mail.

**3. Funktion `assistant` neu einspielen** (genauso mit [`functions/assistant/index.ts`](functions/assistant/index.ts)):
- Startsperre auch für Luna (`not_launched`).
- `</daten>` in Namen oder Titeln schließt die Daten-Klammer nicht mehr.

**4. App (kommt mit dem nächsten Build):** CSV-Exporte ohne Excel-Formeln (`src/lib/csv.ts`), Luna markiert Namen von Kollegen als fremd und fragt bei „Ausführung erledigt“ und „Angebot angenommen“ nach, verständliche Fehlertexte für die neuen Fehler der Funktion `mail`.

**5. Website:** `/Plan/` hält die Admin-Sitzung nur noch im Tab (sessionStorage) und füllt die E-Mail nicht mehr vor (neu gebaut mit `build_plan.py`); `js/konto.js` ohne die Zugangsdaten des lokalen Test-Mocks; Schutz-Header im Hauptordner (`.htaccess`). Dateien: `~/Downloads/lunaxora-upload-missbrauch/`.

Prüfen nach dem Einspielen:
```sql
select count(*) filter (where suppressed) as unterdrueckt, count(*) as alle
  from public.contract_cancellations where received_at > now() - interval '1 day';
```
