/**
 * Server-Funktion "push": echte Push-Mitteilungen aufs iPhone (Apple APNs) und aufs Android-Handy
 * (Google FCM) – auch wenn Lunaxora geschlossen ist. Direkt an Apple und Google, ohne Expo-Dienst.
 *
 *   POST (Inhalt egal)  -> arbeitet die Warteschlange public.push_outbox ab
 *        -> 200 { ok: true }   (wie viele verschickt wurden, steht nur im Log)
 *   alles andere        -> 405
 *
 * Wer schreibt in die Warteschlange? Nur die Datenbank (Trigger für Team-Chat, Tester-Chat und
 * Antworten auf Angebote, Skript 20261219090000_push_mitteilungen.sql). Danach stößt sie diese
 * Funktion über pg_net an, zusätzlich jede Minute per pg_cron. Jeder darf sie aufrufen – sie
 * verschickt nur, was schon in der Warteschlange steht, und verrät dem Aufrufer nichts.
 *
 * Ablauf (logic.ts): push_claim (bis 200 Zeilen) -> Geräte des Empfängers aus push_tokens
 * (nur apns/fcm, Schalter für die Art an) -> Text mit oder ohne Vorschau (push_tokens.preview)
 * -> verschicken (max. 10 gleichzeitig) -> push_done. Ungültige Geräte werden gelöscht, die
 * Apple-Umgebung (Produktion/Sandbox) lernt die Funktion selbst und merkt sie in apns_env;
 * nach einer Zustellung setzt sie push_tokens.last_ok_at (erst dann verlässt sich die App auf Push).
 * Das Apple-Anmeldetoken teilen sich alle Instanzen über die Tabelle push_provider_cache (Apple
 * erlaubt ein neues höchstens alle 20 Minuten).
 *
 * Einrichtung: supabase/README.md, Abschnitt 31. Name genau `push`, „Verify JWT“ AUS
 * (pg_net meldet sich nicht an). Beide Dateien gehören dazu: index.ts und logic.ts.
 * Geheimnisse (Supabase -> Edge Functions -> Secrets):
 *   APNS_KEY_ID          Key ID des APNs-Schlüssels (Apple Developer -> Keys)
 *   APNS_PRIVATE_KEY     kompletter Inhalt der .p8-Datei (Zeilenumbrüche auch als „\n“)
 *   APNS_TEAM_ID         (optional, Standard 6K2MJVWZ7A)
 *   APNS_BUNDLE_ID       (optional, Standard de.lunaxora.ios)
 *   FCM_SERVICE_ACCOUNT  komplette JSON-Datei des Firebase-Dienstkontos
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY stellt Supabase selbst bereit.
 * Fehlen die Apple- bzw. Google-Geheimnisse, werden diese Geräte still übersprungen.
 */

import { handleRequest } from './logic.ts';

declare const Deno:
  | { serve?: (h: (req: Request) => Promise<Response>) => void; env: { get(key: string): string | undefined } }
  | undefined;

if (typeof Deno !== 'undefined' && Deno?.serve) {
  Deno.serve((req) => handleRequest(req, { env: (k) => Deno!.env.get(k), fetch }));
}
