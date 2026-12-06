/**
 * Tester-Chat – reine Logik (ohne App/Netz, mit Unit-Tests in tests/unit/tester-chat.test.mjs).
 * Ein Gruppen-Chat für alle Tester und das LUNAXORA-Team (Skript 20261220090000_tester_chat.sql):
 * bis zum Start schreiben alle, danach 30 Tage nur lesen, dann ist er weg.
 */
import { layoutMessages, quoteText, type MessageLayout } from '../team/staff-logic';

export type TesterMessage = {
  id: string;
  sender_id: string;
  body: string;
  reply_to: string | null;
  created_at: string;
};

export const MESSAGE_FIELDS = 'id, sender_id, body, reply_to, created_at';
/** So viele Nachrichten lädt der Chat (die neuesten) */
export const MESSAGE_LIMIT = 300;
/** Längste Nachricht (wie in der Datenbank) */
export const MAX_BODY = 2000;

/** Stand aus rpc tester_chat_state */
export type TesterChatState = {
  member: boolean;
  admin: boolean;
  canWrite: boolean;
  mutedUntil: string | null;
  banned: boolean;
  /** Ungelesene Nachrichten anderer (höchstens 99) */
  unread: number;
  lastAt: string | null;
  writeUntil: string | null;
  readUntil: string | null;
};

export const NO_CHAT: TesterChatState = {
  member: false,
  admin: false,
  canWrite: false,
  mutedUntil: null,
  banned: false,
  unread: 0,
  lastAt: null,
  writeUntil: null,
  readUntil: null,
};

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** Antwort von tester_chat_state lesen – alles Unklare heißt: kein Mitglied */
export function parseChatState(raw: unknown): TesterChatState {
  const r = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null | undefined;
  if (!r || typeof r !== 'object' || r.member !== true) {
    return { ...NO_CHAT, banned: !!r && typeof r === 'object' && r.banned === true, readUntil: r ? str(r.read_until) : null };
  }
  const unread = Math.floor(Number(r.unread));
  return {
    member: true,
    admin: r.admin === true,
    canWrite: r.can_write === true,
    mutedUntil: str(r.muted_until),
    banned: r.banned === true,
    unread: Number.isFinite(unread) ? Math.min(99, Math.max(0, unread)) : 0,
    lastAt: str(r.last_at),
    writeUntil: str(r.write_until),
    readUntil: str(r.read_until),
  };
}

export const sameState = (a: TesterChatState, b: TesterChatState) => JSON.stringify(a) === JSON.stringify(b);

/** Fehlt das Skript noch? Dann gibt es den Chat einfach nicht (keine Fehlermeldung) */
export function isMissing(error: { code?: string } | null | undefined): boolean {
  return !!error && ['PGRST202', '42883', 'PGRST205', '42P01'].includes(String(error.code));
}

/**
 * Name, den andere sehen: Vorname + erster Buchstabe des Nachnamens („Jonas Müller“ → „Jonas M.“).
 * Gleiche Regel wie tester_chat_people in der Datenbank – nie E-Mail oder Firmenname.
 */
export function testerName(displayName: string | null | undefined): string {
  // wie nexora_tester_chat_name: Wörter mit „@“ (E-Mail) fallen weg, Satzzeichen vor dem Nachnamen auch
  const words = (displayName ?? '').split(/\s+/).filter((w) => w && !w.includes('@'));
  if (!words.length) return 'Tester';
  const chars = (w: string) => Array.from(w);
  const initial = (chars(words[words.length - 1].replace(/^\p{P}+/u, ''))[0] ?? '').toUpperCase();
  if (words.length < 2 || !initial) return chars(words[0]).slice(0, 30).join('');
  return `${chars(words[0]).slice(0, 26).join('')} ${initial}.`;
}

export type TesterPerson = { id: string; name: string; admin: boolean };

/** Antwort von tester_chat_people lesen */
export function parsePeople(raw: unknown): TesterPerson[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r) => r && typeof r.id === 'string')
    .map((r) => ({ id: r.id as string, name: String(r.name ?? '').trim() || 'Tester', admin: r.admin === true }));
}

/** Nachrichten aus der Datenbank prüfen (unvollständige weglassen) */
export function parseMessages(raw: unknown): TesterMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r) => r && typeof r.id === 'string' && typeof r.sender_id === 'string' && typeof r.created_at === 'string')
    .map((r) => ({
      id: r.id as string,
      sender_id: r.sender_id as string,
      body: String(r.body ?? ''),
      reply_to: typeof r.reply_to === 'string' ? r.reply_to : null,
      created_at: r.created_at as string,
    }));
}

/** Nachrichten zusammenführen: nach Zeit sortiert, ohne doppelte (spätere Version gewinnt) */
export function mergeTester<T extends Pick<TesterMessage, 'id' | 'created_at'>>(list: T[], more: T[]): T[] {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of more) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
}

/** Blöcke wie im Team-Chat: gleiche Person kurz hintereinander, Trennlinie je Tag */
export const layoutTester = (list: Pick<TesterMessage, 'sender_id' | 'created_at'>[]): MessageLayout[] => layoutMessages(list);

/** Erste ungelesene Nachricht (von anderen), als der Chat geöffnet wurde – darüber „Neue Nachrichten“ */
export function firstUnreadId(list: Pick<TesterMessage, 'id' | 'sender_id'>[], unread: number, me: string): string | null {
  if (unread <= 0) return null;
  let left = unread;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].sender_id === me) continue;
    if (--left === 0) return list[i].id;
  }
  return null;
}

/** Zahl am Menüpunkt: leer, „1“ … „98“, „99+“ (die Datenbank zählt nur bis 99) */
export function unreadBadge(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '';
  return n >= 99 ? '99+' : String(Math.floor(n));
}

/** Neue Nachricht seit dem letzten Abruf? (erster Abruf: nichts nachträglich melden) */
export function isFresh(seenAt: string | null | undefined, state: TesterChatState): boolean {
  if (seenAt === undefined || !state.member || state.unread <= 0 || !state.lastAt) return false;
  return !seenAt || state.lastAt > seenAt;
}

/** Text der Mitteilung auf dem Gerät – wie die Push-Mitteilung vom Server */
export function notifyText(p: { name: string; body: string; unread: number; preview: boolean }): { title: string; body: string } {
  const more = p.unread > 1 ? ` · ${p.unread >= 99 ? '99+' : p.unread} neue Nachrichten` : '';
  // wie body_private/title_private beim Server (und PRIVATE_NOTE in notifications/push-logic.ts)
  if (!p.preview) return { title: 'LUNAXORA', body: 'Neue Nachricht im Tester-Chat' };
  return { title: `Tester-Chat${more}`, body: `${p.name}: ${quoteText(p.body, 200)}` };
}

// ---------------------------------------------------------------------------
// Datum und Uhrzeit – immer deutsche Zeit (Europe/Berlin), wie launchDateLabel() in der Warte-Seite:
// Start und Ende des Chats sind Mitternacht in Deutschland, auch für ein Gerät in London oder New York.
// ---------------------------------------------------------------------------

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const BERLIN = 'Europe/Berlin';
const pad = (n: number) => String(n).padStart(2, '0');
const parse = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? null : new Date(t);
};

/** Uhrzeit in Deutschland: Jahr, Monat (0–11), Tag, Stunde, Minute */
export type BerlinTime = { y: number; mo: number; d: number; h: number; mi: number };

/**
 * Deutsche Zeit ohne Intl: MEZ (UTC+1), Sommerzeit (UTC+2) vom letzten Sonntag im März bis zum letzten
 * Sonntag im Oktober, jeweils 1 Uhr UTC (EU-Regel). Nur falls das Gerät die Zeitzone nicht kennt.
 */
export function berlinTimeByRule(ms: number): BerlinTime {
  const y = new Date(ms).getUTCFullYear();
  const lastSunday = (month: number) => {
    const end = Date.UTC(y, month + 1, 0, 1); // letzter Tag des Monats, 1 Uhr UTC
    return end - new Date(end).getUTCDay() * 86_400_000;
  };
  const summer = ms >= lastSunday(2) && ms < lastSunday(9);
  const x = new Date(ms + (summer ? 2 : 1) * 3_600_000);
  return { y: x.getUTCFullYear(), mo: x.getUTCMonth(), d: x.getUTCDate(), h: x.getUTCHours(), mi: x.getUTCMinutes() };
}

let berlinFormat: Intl.DateTimeFormat | null | undefined;

/** Deutsche Zeit eines Zeitpunkts – über Intl (timeZone Europe/Berlin), sonst nach der EU-Regel */
export function berlinTime(ms: number): BerlinTime {
  if (berlinFormat === undefined) {
    try {
      const f = new Intl.DateTimeFormat('de-DE', {
        timeZone: BERLIN,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        hourCycle: 'h23',
      });
      berlinFormat = typeof f.formatToParts === 'function' ? f : null;
    } catch {
      berlinFormat = null;
    }
  }
  if (berlinFormat) {
    try {
      const parts = berlinFormat.formatToParts(new Date(ms));
      const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
      const t = { y: get('year'), mo: get('month') - 1, d: get('day'), h: get('hour') % 24, mi: get('minute') };
      if (Object.values(t).every(Number.isInteger) && t.mo >= 0 && t.mo < 12 && t.d >= 1 && t.d <= 31) return t;
    } catch {
      // weiter mit der Regel
    }
  }
  return berlinTimeByRule(ms);
}

const sameDay = (a: BerlinTime, b: BerlinTime) => a.y === b.y && a.mo === b.mo && a.d === b.d;

/** „1. Februar“ (deutsche Zeit) */
export function dayMonth(iso: string | null | undefined): string {
  const d = parse(iso);
  if (!d) return '';
  const t = berlinTime(d.getTime());
  return `${t.d}. ${MONTHS[t.mo]}`;
}

/** „14:30 Uhr“ heute, „morgen, 14:30 Uhr“, sonst „7. Dezember, 14:30 Uhr“ (deutsche Zeit) */
export function untilLabel(iso: string | null | undefined, now: Date): string {
  const d = parse(iso);
  if (!d) return '';
  const t = berlinTime(d.getTime());
  const n = berlinTime(now.getTime());
  const time = `${pad(t.h)}:${pad(t.mi)} Uhr`;
  if (sameDay(t, n)) return time;
  const next = new Date(Date.UTC(n.y, n.mo, n.d + 1));
  if (sameDay(t, { y: next.getUTCFullYear(), mo: next.getUTCMonth(), d: next.getUTCDate(), h: 0, mi: 0 })) return `morgen, ${time}`;
  return `${t.d}. ${MONTHS[t.mo]}, ${time}`;
}

// ---------------------------------------------------------------------------
// Wie oft die App nachfragt (tester_chat_state)
// ---------------------------------------------------------------------------

/** Mitglieder: alle 30 Sekunden (dazu live über Realtime) */
export const POLL_MEMBER_MS = 30_000;
/** Alle anderen: alle 15 Minuten – vielleicht ist man inzwischen freigeschaltet */
export const POLL_OTHER_MS = 15 * 60_000;
/** Zurück in der App: Nicht-Mitglieder höchstens einmal pro Minute */
export const ACTIVE_GAP_MS = 60_000;
/** Erster Abruf klappt nicht (kein Netz): nach 5 Sekunden wieder, dann immer länger (höchstens 1 Minute) */
export const RETRY_FIRST_MS = 5_000;
export const RETRY_MAX_MS = 60_000;

/** Chat vorbei (30 Tage nach dem Start gelöscht)? Dann fragt die App nicht mehr nach */
export function chatOver(s: Pick<TesterChatState, 'readUntil'>, now: number): boolean {
  const gone = parse(s.readUntil);
  return !!gone && now >= gone.getTime();
}

/**
 * Wann wieder nachfragen (ms) – null = gar nicht mehr. known = schon einmal eine Antwort bekommen
 * (sonst: neuer Versuch nach failures Fehlschlägen, mit wachsender Pause).
 */
export function pollDelay(s: TesterChatState, p: { known: boolean; failures: number; now: number }): number | null {
  if (!p.known) return Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** Math.max(0, p.failures - 1));
  if (chatOver(s, p.now)) return null;
  return s.member ? POLL_MEMBER_MS : POLL_OTHER_MS;
}

/** Zurück in der App (bzw. Fenster wieder vorn): jetzt nachfragen? lastAt = letzter Abruf (ms) */
export function refreshOnActive(s: TesterChatState, p: { known: boolean; lastAt: number; now: number }): boolean {
  if (!p.known) return true;
  if (chatOver(s, p.now)) return false;
  return s.member || p.now - p.lastAt >= ACTIVE_GAP_MS;
}

// ---------------------------------------------------------------------------
// Schreiben erlaubt? Hinweise statt Eingabefeld
// ---------------------------------------------------------------------------

export type WriteBlock = 'banned' | 'closed' | 'muted' | 'other' | null;

/** Warum gerade nicht geschrieben werden kann (null = Schreiben geht) */
export function writeBlock(s: TesterChatState, now: Date): WriteBlock {
  if (s.canWrite) return null;
  if (s.banned) return 'banned';
  const until = parse(s.writeUntil);
  if (until && now >= until) return 'closed';
  const muted = parse(s.mutedUntil);
  if (muted && muted > now) return 'muted';
  return 'other';
}

/** Hinweis über dem (gesperrten) Eingabefeld */
export function writeHint(s: TesterChatState, now: Date): string | null {
  switch (writeBlock(s, now)) {
    case null:
      return null;
    case 'banned':
      return 'Das LUNAXORA-Team hat dich aus dem Tester-Chat genommen – schreiben kannst du hier nicht mehr.';
    case 'closed': {
      const start = dayMonth(s.writeUntil);
      const gone = dayMonth(s.readUntil);
      return `Seit dem Start${start ? ` am ${start}` : ''} ist der Tester-Chat nur noch lesbar.${gone ? ` Er verschwindet am ${gone}.` : ''}`;
    }
    case 'muted':
      return `Du bist bis ${untilLabel(s.mutedUntil, now)} stummgeschaltet. Lesen kannst du weiter.`;
    default:
      return 'Schreiben geht gerade nicht. Versuch es gleich noch mal.';
  }
}

/** Untertitel oben im Chat */
export function chatSubtitle(s: TesterChatState, now: Date): string {
  if (writeBlock(s, now) === 'closed') {
    const gone = dayMonth(s.readUntil);
    return gone ? `Nur noch lesbar · verschwindet am ${gone}` : 'Nur noch lesbar';
  }
  const start = dayMonth(s.writeUntil);
  return start ? `Alle Tester und das LUNAXORA-Team · bis zum Start am ${start}` : 'Alle Tester und das LUNAXORA-Team';
}

/** Seite ohne Zugang (Link aus einer Mitteilung, ausgeschlossen, Chat vorbei) */
export function gateText(s: TesterChatState, now: Date): { title: string; text: string } {
  if (s.banned)
    return { title: 'Du bist nicht mehr im Tester-Chat', text: 'Das LUNAXORA-Team hat dich aus dem Tester-Chat genommen.' };
  const gone = parse(s.readUntil);
  if (gone && now >= gone)
    return { title: 'Der Tester-Chat ist vorbei', text: 'Danke fürs Testen! 30 Tage nach dem Start wurde der Chat mit allen Nachrichten gelöscht.' };
  return {
    title: 'Den Tester-Chat gibt es nur für Tester',
    text: 'Hier tauschen sich die Tester von LUNAXORA bis zum Start aus. Sobald du als Tester freigeschaltet bist, erscheint er im Menü.',
  };
}

// ---------------------------------------------------------------------------
// Fehler und Moderation
// ---------------------------------------------------------------------------

export type ModAction = 'mute' | 'unmute' | 'ban' | 'unban';

/** Kurze Meldung nach dem Moderieren */
export function moderationText(action: ModAction, name: string): string {
  switch (action) {
    case 'mute':
      return `${name} ist jetzt 24 Stunden stummgeschaltet.`;
    case 'unmute':
      return `${name} kann wieder schreiben.`;
    case 'ban':
      return `${name} ist nicht mehr im Tester-Chat.`;
    case 'unban':
      return `${name} ist wieder im Tester-Chat.`;
  }
}

/** Zu schnell geschrieben (Datenbank: mehr als 8 Nachrichten pro Minute)? */
export const isTooFast = (error: { message?: string } | null | undefined) => /too_fast/.test(error?.message ?? '');

/** Fehler der Datenbank → verständlicher Text */
export function testerErrorText(error: { code?: string; message?: string } | null | undefined, fallback: string): string {
  const msg = error?.message ?? '';
  if (isTooFast(error)) return 'Langsam 🙂 Du schreibst gerade sehr schnell – warte kurz und schick es dann noch mal.';
  if (isMissing(error)) return 'Die Datenbank ist für den Tester-Chat noch nicht eingerichtet (Skript 20261220090000_tester_chat.sql fehlt).';
  if (/admin_protected/.test(msg)) return 'Das LUNAXORA-Team kann man nicht stummschalten oder entfernen.';
  if (/not_chat_admin/.test(msg)) return 'Das darf nur das LUNAXORA-Team.';
  if (/user_not_found/.test(msg)) return 'Dieses Konto gibt es nicht mehr.';
  if (/row-level security|violates row-level|42501/i.test(`${msg} ${error?.code ?? ''}`))
    return `${fallback} Vielleicht bist du gerade stummgeschaltet oder der Chat ist nur noch lesbar.`;
  if (/network|fetch|Failed to fetch/i.test(msg)) return `${fallback} Keine Verbindung – versuch es gleich noch mal.`;
  return `${fallback}${msg ? `\n\nTechnische Details: ${msg}` : ''}`;
}
