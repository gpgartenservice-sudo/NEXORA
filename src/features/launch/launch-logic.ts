/**
 * Vorab-Zugang bis zum Start (Skript 20261213090000_vorab_zugang.sql) – reine Logik, ohne App-Abhängigkeiten.
 * Wer sich vor dem Start anmeldet, macht das Onboarding und sieht dann die Warte-Seite mit Countdown.
 */

export type LaunchStatus = {
  /** App offen (gestartet, Admin, Tester, altes Konto oder Team eines solchen) */
  open: boolean;
  /** Startzeitpunkt (ms seit 1970) oder null, wenn der Server keinen kennt */
  launchAt: number | null;
  /** Serverzeit minus Gerätezeit (ms) – damit der Countdown auch bei falsch gestellter Uhr stimmt */
  offset: number;
};

export const OPEN_LAUNCH: LaunchStatus = { open: true, launchAt: null, offset: 0 };

/** Antwort von launch_status lesen; alles Unklare zählt als offen (niemanden aussperren) */
export function parseLaunchStatus(raw: unknown, clientNow: number): LaunchStatus {
  if (!raw || typeof raw !== 'object') return OPEN_LAUNCH;
  const r = raw as Record<string, unknown>;
  const launchAt = typeof r.launch_at === 'string' ? Date.parse(r.launch_at) : NaN;
  const serverNow = typeof r.now === 'string' ? Date.parse(r.now) : NaN;
  const offset = Number.isFinite(serverNow) ? serverNow - clientNow : 0;
  if (r.open !== false || !Number.isFinite(launchAt)) {
    return { open: true, launchAt: Number.isFinite(launchAt) ? launchAt : null, offset };
  }
  return { open: false, launchAt, offset };
}

export type Countdown = { days: number; hours: number; minutes: number; seconds: number; done: boolean };

/** Restzeit bis zum Start, auf volle Sekunden */
export function countdown(launchAt: number, now: number): Countdown {
  const left = Math.max(0, Math.ceil((launchAt - now) / 1000));
  return {
    days: Math.floor(left / 86_400),
    hours: Math.floor((left % 86_400) / 3600),
    minutes: Math.floor((left % 3600) / 60),
    seconds: left % 60,
    done: left === 0,
  };
}

/** „1. Februar 2027“ (deutsche Zeit) */
export function launchDateLabel(launchAt: number): string {
  try {
    return new Date(launchAt).toLocaleDateString('de-DE', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Berlin',
    });
  } catch {
    return new Date(launchAt).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  }
}

/** Zweistellig für die Uhr: 7 → „07“ */
export const two = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

/** Was Luna auf der Warte-Seite sagt – sie kennt die Firma aus dem Onboarding schon */
export function lobbyLine(p: { firstName?: string | null; business?: string | null; days: number; dateLabel: string }): string {
  const name = p.firstName?.trim();
  const firm = p.business?.trim();
  const hey = name ? `Hey ${name}! ` : 'Hey! ';
  const forWhom = firm ? `für ${firm}` : 'für dich';
  if (p.days <= 0) return `${hey}Heute ist es so weit – gleich leg ich ${forWhom} los.`;
  if (p.days === 1) return `${hey}Morgen geht's los. Dann leg ich ${forWhom} los.`;
  return `${hey}Am ${p.dateLabel} leg ich ${forWhom} los. Deine Angaben hab ich mir schon gemerkt.`;
}

/** Was am Starttag auf die Leute wartet (keine Versprechen, die die App nicht hält) */
export const LOBBY_FEATURES: { emoji: string; text: string }[] = [
  { emoji: '🧾', text: 'Angebote und Rechnungen in wenigen Minuten – Luna schreibt mit' },
  { emoji: '📇', text: 'Kunden, Aufträge und Termine an einem Ort' },
  { emoji: '🌙', text: 'Luna kennt deine Firma und sagt dir, was heute wichtig ist' },
  { emoji: '🎁', text: 'Ab dem Start 14 Tage alles testen – danach gratis weiter oder mit Abo' },
];

/** Diese Seiten gehen auch in der Wartezeit: Onboarding (Angaben ändern) und Konto löschen */
export function allowedWhileWaiting(segments: readonly string[]): boolean {
  const last = segments.at(-1);
  return last === 'onboarding' || last === 'konto-loeschen';
}
