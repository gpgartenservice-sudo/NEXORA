import { stripMarkers } from './safety-logic';

/**
 * Unternehmens-Analyse als Mindmap: Luna bewertet jeden wichtigen Bereich mit 1–10 Punkten,
 * nennt die Probleme und einen kurzen Lösungsweg (Server-Funktion „assistant“, Modus „analysis“).
 * Hier: die Bereiche, das Prüfen/Bereinigen der Antwort und die Gesamtnote – ohne React,
 * damit es sich testen lässt (tests/unit/luna-analyse.test.mjs).
 */

/** Rechte-Bereiche (wie in nexy-team.ts / Profil → Team) */
type AccessArea = 'kunden' | 'auftraege' | 'dokumente' | 'finanzen' | 'termine' | 'aufgaben' | 'social';

export type AnalysisAreaKey =
  | 'kunden'
  | 'auftraege'
  | 'rechnungen'
  | 'finanzen'
  | 'termine'
  | 'aufgaben'
  | 'social'
  | 'werbung';

export type AnalysisAreaInfo = {
  key: AnalysisAreaKey;
  label: string;
  /** Seite der App, auf der man das Problem angeht */
  href: '/kunden' | '/auftraege' | '/finanzen' | '/termine' | '/aufgaben' | '/social' | '/werbung';
  /** Welche Rechte man für diesen Bereich braucht (Daten und Zielseite) – Mitarbeiter ohne Recht sehen ihn nicht */
  access: AccessArea[];
};

/** Alle Bereiche, die Luna bewertet – in dieser Reihenfolge rund um die Mitte (oben beginnend) */
export const ANALYSIS_AREAS: readonly AnalysisAreaInfo[] = [
  { key: 'kunden', label: 'Kunden', href: '/kunden', access: ['kunden'] },
  { key: 'auftraege', label: 'Aufträge', href: '/auftraege', access: ['auftraege'] },
  // Rechnungen: Daten brauchen „Dokumente“, die Seite (Finanzen) braucht „Finanzen“
  { key: 'rechnungen', label: 'Rechnungen', href: '/finanzen', access: ['dokumente', 'finanzen'] },
  { key: 'finanzen', label: 'Umsatz & Gewinn', href: '/finanzen', access: ['finanzen'] },
  { key: 'termine', label: 'Termine', href: '/termine', access: ['termine'] },
  { key: 'aufgaben', label: 'To-dos & Ziele', href: '/aufgaben', access: ['aufgaben'] },
  { key: 'social', label: 'Social Media', href: '/social', access: ['social'] },
  { key: 'werbung', label: 'Werbung', href: '/werbung', access: ['social'] },
];

export const analysisArea = (key: AnalysisAreaKey) => ANALYSIS_AREAS.find((a) => a.key === key)!;

/** Bereiche, die dieser Nutzer bewerten lassen darf (Rechte im Team) */
export function allowedAnalysisAreas(can: (area: AccessArea) => boolean): AnalysisAreaKey[] {
  return ANALYSIS_AREAS.filter((a) => a.access.every(can)).map((a) => a.key);
}

export type AnalysisArea = {
  key: AnalysisAreaKey;
  /** 1–10 Punkte; null = keine Daten (Bereich wird noch nicht genutzt) */
  score: number | null;
  /** Kurzes Urteil, höchstens ein paar Wörter */
  headline: string;
  /** Ein bis zwei Sätze: was Luna in den Zahlen sieht */
  summary: string;
  problems: string[];
  /** Lösungsweg: kurze Schritte in Reihenfolge */
  steps: string[];
};

export type BusinessAnalysis = {
  areas: AnalysisArea[];
  /** Durchschnitt der bewerteten Bereiche (eine Nachkommastelle); null = nichts bewertet */
  overall: number | null;
};

const KEYS = new Set<string>(ANALYSIS_AREAS.map((a) => a.key));

// ohne Markierungen fremder Texte (<<<KUNDENDATEN>>> …), wie im Chat
const clip = (v: unknown, max: number) => {
  const text = typeof v === 'string' ? stripMarkers(v).replace(/\s+/g, ' ').trim() : '';
  if (text.length <= max) return text;
  // zu lang: am letzten ganzen Wort enden, nicht mitten darin
  const cut = text.slice(0, max - 1);
  const space = text[max - 1] === ' ' ? cut.length : cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, '')}…`;
};
const texts = (v: unknown, max: number, count: number) =>
  Array.isArray(v) ? v.map((x) => clip(x, max)).filter(Boolean).slice(0, count) : [];

/** Punkte auf 1–10 (ganze Zahlen); 0, Unsinn oder fehlend = keine Daten */
export function cleanScore(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.')) : NaN;
  if (!Number.isFinite(n) || n < 0.5) return null;
  return Math.min(10, Math.max(1, Math.round(n)));
}

/** Gesamtnote: Durchschnitt der bewerteten Bereiche, eine Nachkommastelle */
export function overallScore(areas: Pick<AnalysisArea, 'score'>[]): number | null {
  const scored = areas.map((a) => a.score).filter((s): s is number => s !== null);
  if (!scored.length) return null;
  return Math.round((scored.reduce((s, x) => s + x, 0) / scored.length) * 10) / 10;
}

/**
 * Antwort der Server-Funktion prüfen und bereinigen: nur bekannte (und erlaubte) Bereiche,
 * jeder höchstens einmal, in fester Reihenfolge; Texte gekürzt. null = nichts Brauchbares dabei
 * (dann bleibt es bei Lunas Text im Chat).
 */
export function normalizeAnalysis(raw: unknown, allowed?: readonly AnalysisAreaKey[]): BusinessAnalysis | null {
  if (!raw || typeof raw !== 'object') return null;
  const list = (raw as Record<string, unknown>).areas;
  if (!Array.isArray(list)) return null;
  const ok = allowed ? new Set<string>(allowed) : KEYS;
  const byKey = new Map<AnalysisAreaKey, AnalysisArea>();
  for (const item of list.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const key = typeof r.key === 'string' ? r.key.trim().toLowerCase() : '';
    if (!KEYS.has(key) || !ok.has(key) || byKey.has(key as AnalysisAreaKey)) continue;
    const score = cleanScore(r.score);
    const headline = clip(r.headline, 60);
    const summary = clip(r.summary, 320);
    const problems = texts(r.problems, 180, 3);
    const steps = texts(r.steps, 180, 4);
    if (!headline && !summary && !steps.length) continue;
    byKey.set(key as AnalysisAreaKey, {
      key: key as AnalysisAreaKey,
      score,
      headline: headline || (score === null ? 'Noch keine Daten' : analysisArea(key as AnalysisAreaKey).label),
      summary,
      problems,
      steps,
    });
  }
  const areas = ANALYSIS_AREAS.map((a) => byKey.get(a.key)).filter((a): a is AnalysisArea => !!a);
  // Eine Mindmap mit einem einzigen Punkt lohnt sich nicht
  if (areas.length < 2) return null;
  return { areas, overall: overallScore(areas) };
}

export type ScoreTone = 'bad' | 'mid' | 'good' | 'none';

/** Ampel: 1–4 Problem, 5–6 okay mit Luft, 7–10 gut. Die Gesamtnote (6,4) zählt gerundet. */
export function scoreTone(score: number | null): ScoreTone {
  if (score === null) return 'none';
  const s = Math.round(score);
  if (s <= 4) return 'bad';
  if (s <= 6) return 'mid';
  return 'good';
}

/** Feste Ampelfarben – unabhängig von der Akzentfarbe, sonst hieße Rosa plötzlich „gut“ */
export const SCORE_COLORS = { bad: '#FF6B6B', mid: '#FFD43B', good: '#2FE39A' } as const;

/** „6,4“ – deutsche Schreibweise, ganze Zahlen ohne Komma */
export function formatScore(score: number | null): string {
  if (score === null) return '–';
  return Number.isInteger(score) ? String(score) : score.toFixed(1).replace('.', ',');
}

/** Bereiche, um die man sich zuerst kümmern sollte: schlechteste Note zuerst (ohne „keine Daten“) */
export function weakestAreas(analysis: BusinessAnalysis, count = 2): AnalysisArea[] {
  return analysis.areas
    .filter((a) => a.score !== null)
    .sort((a, b) => (a.score as number) - (b.score as number))
    .slice(0, count);
}

/**
 * Bitte an Luna, wenn man einen Bereich aus der Mindmap mit ihr angehen will. Bewusst nur fester Text
 * mit Bereich und Punkten: Lunas Sätze können Kundentexte zitieren – als „Nachricht des Nutzers“
 * dürfen die nie zurück zu Luna. Die Bewertung selbst kennt Luna aus dem Verlauf (analysisHistoryText).
 */
export function askAboutArea(area: AnalysisArea): string {
  const label = analysisArea(area.key).label;
  if (area.score === null)
    return `Ich nutze den Bereich „${label}“ in Lunaxora noch nicht. Wie fange ich am besten damit an, und was bringt mir das?`;
  return `Hilf mir, den Bereich „${label}“ zu verbessern – du hast ihn in der Analyse mit ${area.score} von 10 Punkten bewertet. Wie gehe ich das am besten an?`;
}

/** Kurzfassung der Bewertung für den Gesprächsverlauf (damit Luna später weiß, was in der Mindmap stand) */
export function analysisHistoryText(analysis: BusinessAnalysis): string {
  return analysis.areas
    .map((a) => `${analysisArea(a.key).label} ${a.score === null ? 'keine Daten' : `${a.score}/10`} – ${a.headline}`)
    .join('; ');
}
