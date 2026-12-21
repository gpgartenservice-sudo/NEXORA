/**
 * Reine Logik zu „heute“ (ohne App-Abhängigkeiten, daher testbar).
 * Der Hook dazu steht in use-today.ts.
 */

/** Tag als „JJJJ-MM-TT“ in Ortszeit (gleiches Format wie todayIso) */
export function dayIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Liegen beide Zeitpunkte auf demselben Kalendertag (Ortszeit)? */
export function sameDay(a: Date, b: Date): boolean {
  return dayIso(a) === dayIso(b);
}

/**
 * Millisekunden bis kurz nach der nächsten Mitternacht (Ortszeit).
 * Etwas Puffer, damit der Zeitgeber sicher schon im neuen Tag auslöst.
 * Über den echten Kalender gerechnet – stimmt also auch bei der Zeitumstellung.
 */
export function msUntilNextDay(now: Date, bufferMs = 1000): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return Math.max(0, next.getTime() - now.getTime()) + bufferMs;
}
