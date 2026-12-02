/**
 * Wichtige Nummern der Firma (Dokumente -> Nummern): Steuernummer, USt-IdNr., Kundennummern
 * bei Lieferanten, Versicherungs- und Vertragsnummern … – reine Logik ohne App/Netz, mit
 * Unit-Tests. Die Regeln prüft die Datenbank (Skript 20261211090000_nummern.sql): nur Inhaber
 * und Mitgründer, höchstens 500 Nummern je Firma.
 */

/** Höchstens so viele Nummern je Firma */
export const MAX_NUMBERS = 500;
export const MAX_NUMBER_TITLE = 80;
export const MAX_NUMBER_VALUE = 120;
export const MAX_NUMBER_NOTE = 1000;

/** Vorschläge für die Bezeichnung (ein Klick füllt das Feld) */
export const NUMBER_SUGGESTIONS = [
  'Steuernummer',
  'USt-IdNr.',
  'Wirtschafts-IdNr.',
  'Betriebsnummer',
  'Handelsregisternummer',
  'Kundennummer',
  'Versicherungsnummer',
  'Vertragsnummer',
] as const;

export type BusinessNumber = {
  id: string;
  user_id: string;
  title: string;
  value: string;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

/** Was der Nutzer einträgt */
export type NumberMeta = { title: string; value: string; note: string | null };

export const emptyNumber = (): NumberMeta => ({ title: '', value: '', note: null });

/** Eingaben prüfen und für die Datenbank aufbereiten */
export function cleanNumber(meta: NumberMeta): { meta?: NumberMeta; error?: string } {
  const title = meta.title.replace(/\s+/g, ' ').trim();
  if (!title) return { error: 'Bitte gib eine Bezeichnung ein, z. B. „Steuernummer“.' };
  if (title.length > MAX_NUMBER_TITLE) return { error: `Die Bezeichnung ist zu lang (höchstens ${MAX_NUMBER_TITLE} Zeichen).` };
  // Zeilenumbrüche aus dem Einfügen weg, Leerzeichen in der Nummer bleiben (z. B. „DE12 3456 …“)
  const value = meta.value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (!value) return { error: 'Bitte gib die Nummer ein.' };
  if (value.length > MAX_NUMBER_VALUE) return { error: `Die Nummer ist zu lang (höchstens ${MAX_NUMBER_VALUE} Zeichen).` };
  const note = meta.note?.trim() || null;
  if (note && note.length > MAX_NUMBER_NOTE) return { error: 'Die Notiz ist zu lang (höchstens 1.000 Zeichen).' };
  return { meta: { title, value, note } };
}

/** Zeile aus der Datenbank -> Nummer */
export function parseNumber(row: Record<string, unknown>): BusinessNumber {
  return {
    ...(row as unknown as BusinessNumber),
    title: typeof row.title === 'string' ? row.title : '',
    value: typeof row.value === 'string' ? row.value : '',
    note: typeof row.note === 'string' && row.note ? row.note : null,
  };
}

/** Alphabetisch nach Bezeichnung (deutsch, Groß/klein egal), gleiche Bezeichnung: Neueste zuerst */
export function sortNumbers(list: BusinessNumber[]): BusinessNumber[] {
  return [...list].sort(
    (a, b) =>
      a.title.localeCompare(b.title, 'de', { sensitivity: 'base', numeric: true }) || b.created_at.localeCompare(a.created_at),
  );
}

/** Suche in Bezeichnung, Nummer und Notiz (Nummer auch ohne Leerzeichen, Punkte, Striche) */
export function filterNumbers(list: BusinessNumber[], query: string): BusinessNumber[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const compact = (s: string) => s.toLowerCase().replace(/[\s./-]+/g, '');
  const qc = compact(q);
  return list.filter(
    (n) =>
      [n.title, n.value, n.note ?? ''].some((s) => s.toLowerCase().includes(q)) || (!!qc && compact(n.value).includes(qc)),
  );
}

const SETUP =
  'Nummern können noch nicht gespeichert werden: Das Datenbank-Skript dafür fehlt (20261211090000_nummern.sql, siehe supabase/README.md).';

/** Fehler der Datenbank -> Text für die Anzeige */
export function numberErrorText(e: unknown): string {
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (['PGRST205', '42P01', 'PGRST106'].includes(err.code ?? '')) return SETUP;
  if (/numbers_limit/.test(msg)) return `Ihr habt schon ${MAX_NUMBERS} Nummern gespeichert. Lösch alte, um Platz zu machen.`;
  if (/row-level security|permission denied|unauthorized|\b403\b/i.test(msg))
    return 'Nummern sehen und speichern können nur Inhaber und Mitgründer.';
  if (/title_check/.test(msg)) return `Bitte gib eine Bezeichnung ein (höchstens ${MAX_NUMBER_TITLE} Zeichen).`;
  if (/value_check/.test(msg)) return `Bitte gib die Nummer ein (höchstens ${MAX_NUMBER_VALUE} Zeichen).`;
  if (/note_check/.test(msg)) return 'Die Notiz ist zu lang (höchstens 1.000 Zeichen).';
  return `Das hat nicht geklappt. Bitte versuch es noch einmal.\n\nTechnische Details: ${msg || 'unbekannt'}`;
}
