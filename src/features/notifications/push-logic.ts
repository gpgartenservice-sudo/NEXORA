/**
 * Push-Mitteilungen – reine Logik (ohne App/Netz, mit Unit-Tests): Anmelden des Geräts (samt der
 * gemerkten letzten Anmeldung), Daten einer Mitteilung lesen, offenen Chat erkennen (dann kein Banner)
 * und wohin ein Antippen führt.
 * Server: Skript 20261219090000_push_mitteilungen.sql + Funktion supabase/functions/push.
 */
import { isChatKey } from '../team/staff-logic';

import { PUSH_KINDS, type NotifyPrefs } from './notify-logic';

type Data = Record<string, unknown>;

const record = (v: unknown): Data | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Data) : null);

/**
 * Zusatzangaben einer Mitteilung. Lokale (und Android-Push) haben sie in content.data. Ein Push direkt
 * über Apple kommt bei expo-notifications ohne content.data an – dann stehen sie im APNs-Inhalt
 * (trigger.payload, ohne „aps“); Android notfalls in trigger.remoteMessage.data.
 */
export function notificationData(contentData: unknown, trigger: unknown): Data {
  const direct = record(contentData);
  if (direct && Object.keys(direct).length) return direct;
  const t = record(trigger);
  const payload = record(t?.payload);
  if (payload) {
    // Format des Expo-Push-Dienstes: Daten unter „body“
    const nested = record(payload.body);
    if (nested) return nested;
    const { aps: _aps, ...rest } = payload;
    return rest;
  }
  return record(record(t?.remoteMessage)?.data) ?? direct ?? {};
}

/** Kennung eines Team-Chats für den Tracker „welcher Chat ist offen“ (open-chat.ts) */
export const teamChatId = (company: string, chat: string) => `team:${company}:${chat}`;
export const TESTER_CHAT_ID = 'tester';

/** Zu welchem Chat gehört die Mitteilung? null = zu keinem (Angebot, Urlaub, To-do …) */
export function chatIdOf(data: Data): string | null {
  if (data.kind === 'tester') return TESTER_CHAT_ID;
  if (data.kind === 'team' && typeof data.company === 'string' && data.company && isChatKey(data.chat))
    return teamChatId(data.company, data.chat);
  return null;
}

/** Mitteilung für den Chat, der gerade offen ist → kein Banner (die Nachricht steht ja schon da) */
export function isOpenChat(data: Data, open: string | null): boolean {
  return !!open && chatIdOf(data) === open;
}

/** Chat-Nachrichten mit Ton (wie ein Messenger), alles andere leise */
export const isChatNote = (data: Data) => data.kind === 'team' || data.kind === 'tester';

/** Lohnt sich Push überhaupt? Nur wenn Team-Chat, Tester-Chat oder Angebote an sind (wirksame Schalter) */
export const wantsPush = (prefs: NotifyPrefs) => PUSH_KINDS.some((k) => prefs[k]);

/**
 * Die Schalter, die wirklich gelten: „Tester-Chat“ zählt nur für Mitglieder des Tester-Chats. Alle
 * anderen sehen den Schalter nicht – er steht aber standardmäßig auf an und darf weder Push am Leben
 * halten noch beim Server landen.
 */
export function effectivePrefs(prefs: NotifyPrefs, testerMember: boolean): NotifyPrefs {
  const tester = prefs.tester && testerMember;
  return tester === prefs.tester ? prefs : { ...prefs, tester };
}

export type PushProvider = 'apns' | 'fcm';

/**
 * Argumente für push_register_device – die (wirksamen) Schalter landen beim Server, dazu die Kennung
 * dieses Geräts (lib/device.ts deviceId(); null, wenn sie gerade nicht zu haben ist).
 */
export function registerArgs(token: string, platform: 'ios' | 'android', prefs: NotifyPrefs, device: string | null) {
  return {
    p_token: token,
    p_provider: (platform === 'android' ? 'fcm' : 'apns') as PushProvider,
    p_platform: platform,
    p_team: prefs.team,
    p_tester: prefs.tester,
    p_offers: prefs.offers,
    p_preview: prefs.preview,
    p_device: device,
  };
}

/** Nur die Schalter, die beim Server landen */
export const prefsKey = (prefs: NotifyPrefs) => [prefs.team, prefs.tester, prefs.offers, prefs.preview].join('|');

/** Schon genau so angemeldet? (Gerät, Konto und Schalter gleich) */
export const registerKey = (userId: string, token: string, prefs: NotifyPrefs) => [userId, token, prefsKey(prefs)].join('|');

/**
 * Antwort von push_register_device: {"verified": true} = an dieses Gerät ist in den letzten 30 Tagen
 * ein Push wirklich angekommen. Alles andere (alte Funktion ohne Antwort, false, Unsinn) heißt: Push
 * ist (noch) nicht bestätigt – dann meldet die App weiter selbst.
 */
export function parseVerified(raw: unknown): boolean {
  let r = raw;
  if (typeof r === 'string') {
    try {
      r = JSON.parse(r);
    } catch {
      return false;
    }
  }
  if (Array.isArray(r)) r = r[0];
  return record(r)?.verified === true;
}

/** Letzte Anmeldung dieses Geräts (auch über einen Neustart gemerkt): Konto, Kennzeichen, Schalter, Ergebnis */
export type PushRegistration = { user: string; token: string; prefs: string; verified: boolean; at: number };

export const registrationOf = (userId: string, token: string, prefs: NotifyPrefs, verified: boolean, at: number): PushRegistration => ({
  user: userId,
  token,
  prefs: prefsKey(prefs),
  verified,
  at,
});

/** Gemerkte Anmeldung lesen (AsyncStorage) – kaputt oder unvollständig = keine */
export function parseRegistration(raw: string | null | undefined): PushRegistration | null {
  if (!raw) return null;
  try {
    const r = record(JSON.parse(raw));
    if (!r) return null;
    const { user, token, prefs, verified, at } = r;
    if (typeof user !== 'string' || !user || typeof token !== 'string' || !token || typeof prefs !== 'string') return null;
    if (typeof verified !== 'boolean' || typeof at !== 'number' || !Number.isFinite(at)) return null;
    return { user, token, prefs, verified, at };
  } catch {
    return null;
  }
}

/** Bestätigte Anmeldung: höchstens alle 6 Stunden neu (beim Start der App immer) */
export const REGISTER_FRESH_MS = 6 * 60 * 60_000;
/** Noch nicht bestätigt: öfter nachfragen – der erste Push kann inzwischen angekommen sein */
export const REGISTER_RECHECK_MS = 30 * 60_000;
/** So lange gilt eine bestätigte Anmeldung weiter, wenn gerade kein Netz/kein Kennzeichen da ist */
export const REGISTER_FALLBACK_MS = 7 * 24 * 60 * 60_000;

/** Genau diese Anmeldung (Konto, Kennzeichen, Schalter) ist noch frisch – kein neuer Aufruf nötig */
export function registrationFresh(last: PushRegistration | null, userId: string, token: string, prefs: NotifyPrefs, now: number): boolean {
  if (!last || last.user !== userId || last.token !== token || last.prefs !== prefsKey(prefs)) return false;
  return now - last.at < (last.verified ? REGISTER_FRESH_MS : REGISTER_RECHECK_MS);
}

/**
 * Anmelden klappt gerade nicht (kein Netz, Server kurz weg, Kennzeichen kam nicht): gilt die letzte
 * bestätigte Anmeldung weiter? Nur für dasselbe Konto mit denselben Schaltern – und, wenn das
 * Kennzeichen bekannt ist (token ≠ null), mit demselben Kennzeichen. Sonst false: die App meldet selbst.
 */
export function fallbackActive(
  last: PushRegistration | null,
  current: { user: string; token: string | null; prefs: NotifyPrefs },
  now: number,
): boolean {
  if (!last?.verified) return false;
  if (last.user !== current.user || last.prefs !== prefsKey(current.prefs)) return false;
  if (current.token !== null && last.token !== current.token) return false;
  return now - last.at >= 0 && now - last.at < REGISTER_FALLBACK_MS;
}

/** Neutraler Text, wenn „Nachrichtentext zeigen“ aus ist – wie beim Server (title_private/body_private) */
export const PRIVATE_NOTE = {
  team: { title: 'LUNAXORA', body: 'Neue Nachricht im Team-Chat' },
  tester: { title: 'LUNAXORA', body: 'Neue Nachricht im Tester-Chat' },
  offer: { title: 'LUNAXORA', body: 'Neue Antwort auf ein Angebot' },
} as const;

export function chatNote(preview: boolean, kind: 'team' | 'tester', title: string, body: string): { title: string; body: string } {
  return preview ? { title, body } : { ...PRIVATE_NOTE[kind] };
}

/** Antwort auf ein Angebot (lokal gemeldet): ohne „Nachrichtentext zeigen“ ohne Nummer und Namen – wie der Push */
export function offerNote(preview: boolean, note: { title: string; body: string }): { title: string; body: string } {
  return preview ? { title: note.title, body: note.body } : { ...PRIVATE_NOTE.offer };
}

/** Wohin ein Antippen führt (ohne Firmenwechsel) */
export type TapRoute =
  | { to: 'team-chat'; key: string }
  | { to: 'team'; tab?: 'urlaub' | 'plan' | 'stunden' }
  | { to: 'todo'; id: string }
  | { to: 'tester-chat' }
  | { to: 'order'; id: string | null };

export type TapAction = { route: TapRoute; switchTo: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABS = ['urlaub', 'plan', 'stunden'] as const;

/**
 * Antippen einer Mitteilung: Team → Chat bzw. Bereich, Angebot → Auftrag (gehört sie zu einer anderen
 * Firma des Kontos, erst dorthin wechseln; kennt die App die Firma nicht, nur die Team-Seite bzw. die
 * Auftragsliste), Tester-Chat. null = nichts tun.
 */
export function resolveTap(data: Data, ctx: { company: string; companies: readonly string[] }): TapAction | null {
  if (data.kind === 'tester') return { route: { to: 'tester-chat' }, switchTo: null };
  const company = typeof data.company === 'string' && data.company ? data.company : null;
  const elsewhere = !!company && company !== ctx.company;
  // „offers“: ältere Push-Nachrichten (vor 20261219090000_push_mitteilungen.sql, ohne Firma)
  if (data.kind === 'offer' || data.kind === 'offers') {
    const id = typeof data.order_id === 'string' && UUID.test(data.order_id) ? data.order_id : null;
    if (!elsewhere) return { route: { to: 'order', id }, switchTo: null };
    if (ctx.companies.includes(company)) return { route: { to: 'order', id }, switchTo: company };
    // andere Firma, die dieses Konto (hier) nicht öffnen kann: den Auftrag gibt es hier nicht
    return { route: { to: 'order', id: null }, switchTo: null };
  }
  if (data.kind !== 'team') return null;

  let route: TapRoute = { to: 'team' };
  const todo = typeof data.path === 'string' ? /^\/aufgaben\/(.+)$/.exec(data.path)?.[1] : undefined;
  if (todo && UUID.test(todo)) route = { to: 'todo', id: todo };
  else if (isChatKey(data.chat)) route = { to: 'team-chat', key: data.chat };
  else if (TABS.includes(data.tab as (typeof TABS)[number])) route = { to: 'team', tab: data.tab as (typeof TABS)[number] };

  if (!elsewhere) return { route, switchTo: null };
  if (ctx.companies.includes(company)) return { route, switchTo: company };
  // andere Firma, die dieses Konto (hier) nicht öffnen kann: nur die Team-Seite
  return { route: { to: 'team' }, switchTo: null };
}
