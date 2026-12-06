import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

import type { NotifyPrefs } from './notify-logic';
import { ensureChannels } from './notify-platform';
import { loadNotifyPrefs } from './notify-prefs';
import {
  fallbackActive,
  parseRegistration,
  REGISTER_FALLBACK_MS,
  parseVerified,
  registerArgs,
  registrationFresh,
  registrationOf,
  wantsPush,
  type PushRegistration,
} from './push-logic';

/**
 * iPhone und Android: echte Push-Mitteilungen vom Server – auch wenn Lunaxora geschlossen ist
 * (Team-Chat, Tester-Chat, Antworten auf Angebote). Das Gerät meldet sein Kennzeichen von Apple (APNs)
 * bzw. Google (FCM) samt den Schaltern aus Profil → Benachrichtigungen und seiner Geräte-Kennung an
 * (push_register_device, Tabelle push_tokens). Verschickt wird direkt beim Server – ohne
 * Expo-Push-Dienst: Skript 20261219090000_push_mitteilungen.sql + Funktion supabase/functions/push.
 *
 * „Push läuft“ (pushActive() = true) erst, wenn der Server bestätigt, dass an dieses Gerät schon ein
 * Push wirklich angekommen ist (Antwort {"verified": true}). Bis dahin meldet die App Chats und Angebote
 * weiter selbst – beim allerersten Push kann eine Mitteilung dann doppelt kommen.
 * Kein Kennzeichen (keine Erlaubnis, Android ohne Firebase, ältere App ohne Push-Berechtigung) oder
 * Skript fehlt: false – dann meldet die App selbst, solange sie offen ist. Kurz kein Netz: die zuletzt
 * bestätigte Anmeldung (auch von vor einem Neustart) gilt weiter.
 */
type Mod = typeof import('expo-notifications');
let N: Mod | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  N = require('expo-notifications') as Mod;
} catch {
  N = null;
}

const MISSING = ['PGRST202', '42883', 'PGRST205', '42P01'];
const TOKEN_TIMEOUT = 15_000;
const PLATFORM = Platform.OS === 'android' ? 'android' : 'ios';
/** Letzte Anmeldung samt Ergebnis – überlebt einen Neustart (für kurze Aussetzer, s. fallbackActive) */
const STORE_KEY = 'nexora.push-registration';

let token: string | null = null;
/** Ergebnis der letzten Anmeldung; vor der ersten Anmeldung dieser Sitzung: startupGuess() */
let ready: Promise<boolean> | null = null;
let leaving: Promise<void> = Promise.resolve();
/** Letzte erfolgreiche Anmeldung in dieser Sitzung (leer nach dem Start → beim Start immer neu anmelden) */
let last: PushRegistration | null = null;
/** Letzte erfolgreiche Anmeldung überhaupt (gespeichert) */
let stored: Promise<PushRegistration | null> | null = null;
let warned = false;
const listeners = new Set<(active: boolean) => void>();
const tell = (active: boolean) => listeners.forEach((l) => l(active));

function loadStored(): Promise<PushRegistration | null> {
  stored ??= AsyncStorage.getItem(STORE_KEY)
    .then(parseRegistration)
    .catch(() => null);
  return stored;
}

function remember(r: PushRegistration | null): void {
  last = r;
  stored = Promise.resolve(r);
  void (r ? AsyncStorage.setItem(STORE_KEY, JSON.stringify(r)) : AsyncStorage.removeItem(STORE_KEY)).catch(() => {});
}

/**
 * Vor der ersten Anmeldung dieser Sitzung (die wartet z. B. noch auf den Tester-Chat-Stand): die zuletzt
 * gespeicherte, vom Server bestätigte Anmeldung desselben Kontos gilt (höchstens 7 Tage alt). Sonst würden
 * Angebots-Antworten, die kamen, während die App zu war, beim Start zusätzlich zum Push noch lokal gemeldet.
 */
async function startupGuess(): Promise<boolean> {
  try {
    const s = await loadStored();
    if (!s?.verified) return false;
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId || s.user !== userId) return false;
    const age = Date.now() - s.at;
    return age >= 0 && age < REGISTER_FALLBACK_MS;
  } catch {
    return false;
  }
}

/** Geräte-Kennung (lib/device.ts) – erst beim Aufruf geladen: device.ts importiert diese Datei (unregisterPush) */
async function thisDevice(): Promise<string | null> {
  try {
    const { deviceId } = await import('@/lib/device');
    return await deviceId();
  } catch {
    return null;
  }
}

function timeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Push-Kennzeichen kam nicht')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function deviceToken(): Promise<string | null> {
  if (!N) return null;
  const permission = await N.getPermissionsAsync().catch(() => null);
  if (!permission?.granted) return null;
  await ensureChannels();
  // Android ohne Firebase / iPhone ohne Push-Berechtigung (aps-environment): wirft → catch beim Aufrufer
  const t = await timeout(N.getDevicePushTokenAsync(), TOKEN_TIMEOUT);
  return typeof t.data === 'string' && t.data.length >= 10 ? t.data : null;
}

/**
 * Dieses Gerät für Push-Mitteilungen des angemeldeten Kontos eintragen (bzw. die Schalter
 * aktualisieren). prefs = die wirksamen Schalter (effectivePrefs: „Tester-Chat“ nur für Mitglieder).
 * true = der Server hat Push für dieses Gerät bestätigt – die App meldet Chats und Angebote dann nicht
 * noch einmal selbst. Gleiche Anmeldung (Konto, Kennzeichen, Schalter) wird höchstens alle 6 Stunden
 * wiederholt, unbestätigte alle 30 Minuten; nach einem Neustart immer.
 */
export function registerPush(prefs?: NotifyPrefs): Promise<boolean> {
  const run = (async () => {
    // Wer mit welchen Schaltern (für den Fall, dass gleich etwas schiefgeht); token = Kennzeichen, falls bekannt
    let current: { user: string; token: string | null; prefs: NotifyPrefs } | null = null;
    /** Kurzer Aussetzer: die letzte bestätigte Anmeldung (auch von vor einem Neustart) gilt weiter */
    const fallback = async () => (current ? fallbackActive(last ?? (await loadStored()), current, Date.now()) : false);
    try {
      await leaving;
      const p = prefs ?? (await loadNotifyPrefs());
      if (!wantsPush(p)) return false;
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id;
      if (!userId) return false;
      current = { user: userId, token, prefs: p };

      let t: string | null;
      try {
        t = await deviceToken();
      } catch (e) {
        if (!warned) {
          warned = true;
          console.warn('[Push] Kein Push-Kennzeichen – Mitteilungen kommen nur, solange Lunaxora offen ist.', e instanceof Error ? e.message : e);
        }
        // Kennzeichen kam nicht (z. B. Zeitüberschreitung)
        return await fallback();
      }
      // keine Erlaubnis (mehr) bzw. kein Push auf diesem Gerät
      if (!t) return false;
      token = t;
      current = { user: userId, token: t, prefs: p };
      if (last && registrationFresh(last, userId, t, p, Date.now())) return last.verified;

      const { data: result, error } = await supabase.rpc('push_register_device', registerArgs(t, PLATFORM, p, await thisDevice()));
      if (error) {
        if (MISSING.includes(String(error.code))) {
          remember(null);
          return false;
        }
        // z. B. kurz ohne Netz oder Server kurz weg
        console.warn('[Push]', error.message);
        return await fallback();
      }
      const verified = parseVerified(result);
      remember(registrationOf(userId, t, p, verified, Date.now()));
      return verified;
    } catch (e) {
      console.warn('[Push]', e instanceof Error ? e.message : e);
      return await fallback();
    }
  })();
  ready = run;
  void run.then((active) => {
    if (ready === run) tell(active);
  });
  return run;
}

/** Abmelden oder alle Push-Schalter aus: dieses Gerät nicht mehr benachrichtigen */
export function unregisterPush(): Promise<void> {
  const pending = ready ?? Promise.resolve(false);
  ready = Promise.resolve(false);
  tell(false);
  leaving = (async () => {
    // eine Anmeldung, die gerade noch läuft, erst fertig werden lassen – sonst trägt sie sich danach wieder ein
    await pending.catch(() => false);
    remember(null);
    try {
      const t = token ?? (await deviceToken());
      token = null;
      if (t) await supabase.rpc('push_unregister', { p_token: t });
    } catch {
      // ohne Verbindung: bleibt eingetragen, bis sich hier jemand anderes anmeldet
    }
  })();
  return leaving;
}

/**
 * Läuft Push auf diesem Gerät (vom Server bestätigt)? Dann meldet die App Chats und Angebote nicht noch
 * einmal selbst.
 */
export function pushActive(): Promise<boolean> {
  ready ??= startupGuess();
  return ready;
}

/** Push an/aus hat sich geändert (z. B. für den Hinweis unter Profil → Benachrichtigungen) */
export function onPushChange(fn: (active: boolean) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Apple/Google haben dem Gerät ein neues Kennzeichen gegeben → neu anmelden */
export function onPushTokenChange(fn: () => void): () => void {
  if (!N) return () => {};
  const sub = N.addPushTokenListener((t) => {
    if (typeof t.data === 'string' && token && t.data !== token) fn();
  });
  return () => sub.remove();
}
