/**
 * Text sicher kürzen und reparieren.
 *
 * JavaScript zählt Text in UTF-16-Hälften: `'🔥'.length === 2`. Wer mit `slice(0, n)` kürzt,
 * kann ein Emoji halbieren. So eine einzelne Hälfte („einsames Surrogat“) schickt
 * `JSON.stringify` als `\ud83d` – und Postgres lehnt das ganze Speichern ab
 * („invalid input syntax for type json“; so geschehen beim Übernehmen der TikTok-Videos).
 */

/** Anzahl ganzer Zeichen (ein Emoji = 1) */
export function charCount(text: string): number {
  return Array.from(text).length;
}

/** Erstes ganzes Zeichen (für Anfangsbuchstaben; ein Emoji bleibt ganz) */
export function firstChar(text: string): string {
  return Array.from(text)[0] ?? '';
}

/**
 * Höchstens `max` ganze Zeichen – nie ein halbes Emoji. Ein am Ende hängender
 * Emoji-Verbinder (ZWJ) fällt weg. Kürzer ist der Text unverändert.
 */
export function clipChars(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return chars
    .slice(0, Math.max(0, max))
    .join('')
    .replace(/\u200D+$/, '');
}

/**
 * Höchstens `max` UTF-16-Einheiten – für Grenzen, die mit `.length` zählen (Eingabefelder,
 * Server-Prüfungen). Nie länger als `slice(0, max)`, aber ohne halbes Emoji am Ende.
 */
export function clipUnits(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, Math.max(0, max));
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** Gekürzt mit „…“, insgesamt höchstens `max` ganze Zeichen */
export function clipWithEllipsis(text: string, max: number, ellipsis = '…'): string {
  if (charCount(text) <= max) return text;
  const room = max - charCount(ellipsis);
  if (room <= 0) return clipChars(text, Math.max(0, max));
  return `${clipChars(text, room).trimEnd()}${ellipsis}`;
}

// ganzes Paar zuerst, sonst eine einzelne Hälfte (ohne u-Flag: zählt UTF-16-Hälften, auch in Hermes)
const SURROGATES = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g;
const ANY_SURROGATE = /[\uD800-\uDFFF]/;

/** Einzelne Emoji-Hälften durch „�“ ersetzen – alles andere bleibt, wie es ist */
export function wellFormed(text: string): string {
  return ANY_SURROGATE.test(text) ? text.replace(SURROGATES, (m) => (m.length === 2 ? m : '\uFFFD')) : text;
}

// JSON.stringify schreibt nur EINZELNE Hälften als \uD800–\uDFFF aus (ganze Emojis bleiben Zeichen)
const LONE_ESCAPE = /\\u[dD][89a-fA-F][0-9a-fA-F]{2}/;

/**
 * Anfrage-Text (JSON) reparieren, bevor er an Supabase geht: einzelne Emoji-Hälften → „�“,
 * in Werten und in Schlüsseln, ausgeschrieben (`\ud83d`) oder roh. Ohne solche Hälften (der
 * Normalfall) kommt genau derselbe Text zurück; kein JSON → nur rohe Hälften ersetzt.
 */
export function repairJsonBody(body: string): string {
  // rohe Hälften direkt im Text (sind in JSON gewöhnliche Zeichen)
  const raw = wellFormed(body);
  if (!LONE_ESCAPE.test(raw)) return raw;
  try {
    let changed = false;
    const fix = (s: string) => {
      const w = wellFormed(s);
      if (w !== s) changed = true;
      return w;
    };
    const walk = (v: unknown): unknown => {
      if (typeof v === 'string') return fix(v);
      if (Array.isArray(v)) return v.map(walk);
      // fromEntries legt eigene Felder an (auch „__proto__“ bleibt ein normales Feld)
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [fix(k), walk(x)]));
      return v;
    };
    const value = walk(JSON.parse(raw));
    // nur neu schreiben, wenn wirklich etwas repariert wurde (sonst bleibt der Text Byte für Byte)
    if (!changed) return raw;
    const fixed = JSON.stringify(value);
    return typeof fixed === 'string' ? fixed : raw;
  } catch {
    return raw;
  }
}
