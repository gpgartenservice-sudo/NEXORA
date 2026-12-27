import type { AnalysisArea, AnalysisAreaKey } from './analysis-logic';

/**
 * Zeichnung der Unternehmens-Analyse: Maße, Linien und die Texte der Wartezeit – ohne React,
 * damit es sich testen lässt (tests/unit/analyse-zeichnung.test.mjs).
 */

/** Ab dieser Breite zweigen die Bereiche nach links und rechts ab, darunter hängen sie an einem Stamm */
export const SIDES_FROM = 760;
/** Mac-App: Der obere Rand gehört dem Fenster (Ziehen, rote/gelbe/grüne Knöpfe) */
export const WINDOW_BAR = 28;
/** Abstand Oberkante eines Bereichs → Linie (darüber stehen Name und Punkte) */
export const LINE_AT = 34;

const ROOT_W = 208;
const TREE_ROOT_H = 116;
const TREE_ROW_H = 96;
const TREE_INDENT = 20;
const CORNER = 10;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export type Block = { x: number; y: number; w: number; h: number };
export type MapLayout = {
  mode: 'sides' | 'tree';
  width: number;
  height: number;
  root: Block;
  /** Bereiche in der Reihenfolge der Eingabe */
  areas: (Block & { side: 'left' | 'right'; path: string })[];
};

/** Rechtwinklige Verbindung mit runden Ecken; liegt auf halben Pixeln, damit 1-px-Linien scharf bleiben */
function elbow(x0: number, y0: number, bus: number, x1: number, y1: number): string {
  const dy = y1 - y0;
  if (Math.abs(dy) < 1) return `M${x0} ${y0}H${x1}`;
  const dir = Math.sign(x1 - x0);
  const down = Math.sign(dy);
  const r = Math.min(CORNER, Math.abs(dy) / 2);
  return `M${x0} ${y0}H${bus - dir * r}Q${bus} ${y0} ${bus} ${y0 + down * r}V${y1 - down * r}Q${bus} ${y1} ${bus + dir * r} ${y1}H${x1}`;
}

/** Zeichnung für `count` Bereiche in `width`; `height` ist nur der freie Platz, mehr wird gescrollt */
export function mapLayout(count: number, width: number, height: number): MapLayout {
  if (width < SIDES_FROM - 64) {
    const lineY = LINE_AT + 0.5;
    return {
      mode: 'tree',
      width,
      height: TREE_ROOT_H + count * TREE_ROW_H,
      root: { x: 0, y: 0, w: width, h: TREE_ROOT_H },
      areas: Array.from({ length: count }, (_, i) => {
        const y = TREE_ROOT_H + i * TREE_ROW_H;
        const to = y + LINE_AT + 0.5;
        return {
          x: TREE_INDENT,
          y,
          w: width - TREE_INDENT,
          h: TREE_ROW_H,
          side: 'right' as const,
          path: `M0.5 ${lineY}V${to - CORNER}Q0.5 ${to} ${0.5 + CORNER} ${to}H${TREE_INDENT}`,
        };
      }),
    };
  }

  // rechts zuerst; bei ungerader Zahl hat die rechte Seite einen Bereich mehr
  const right = Math.ceil(count / 2);
  const rows = Math.max(1, right);
  const rowH = Math.round(clamp(height / rows, 104, 148));
  const gap = Math.round(clamp((width - ROOT_W) * 0.1, 44, 88));
  const w = Math.floor((width - ROOT_W - 2 * gap) / 2);
  const mapH = rowH * rows;
  const rootX = w + gap;
  const rootLine = Math.round(((rows - 1) / 2) * rowH) + LINE_AT;
  return {
    mode: 'sides',
    width,
    height: mapH,
    root: { x: rootX, y: rootLine - LINE_AT, w: ROOT_W, h: 112 },
    areas: Array.from({ length: count }, (_, i) => {
      const onRight = i < right;
      const row = onRight ? i : i - right;
      const onSide = onRight ? right : count - right;
      const y = Math.round(((rows - onSide) / 2 + row) * rowH);
      const lineY = y + LINE_AT + 0.5;
      const x = onRight ? rootX + ROOT_W + gap : 0;
      const from = onRight ? rootX + ROOT_W : rootX;
      const to = onRight ? x : w;
      return {
        x,
        y,
        w,
        h: rowH,
        side: onRight ? ('right' as const) : ('left' as const),
        path: elbow(from, rootLine + 0.5, Math.round((from + to) / 2) + 0.5, to, lineY),
      };
    }),
  };
}

export type AnalysisCounts = Record<'customers' | 'orders' | 'invoices' | 'expenses' | 'appointments' | 'todos' | 'posts' | 'campaigns', number>;

const SOURCE: Record<AnalysisAreaKey, [keyof AnalysisCounts, one: string, many: string]> = {
  kunden: ['customers', 'Kunde', 'Kunden'],
  auftraege: ['orders', 'Auftrag', 'Aufträge'],
  rechnungen: ['invoices', 'Rechnung', 'Rechnungen'],
  finanzen: ['expenses', 'Ausgabe', 'Ausgaben'],
  termine: ['appointments', 'Termin', 'Termine'],
  aufgaben: ['todos', 'To-do', 'To-dos'],
  social: ['posts', 'Post', 'Posts'],
  werbung: ['campaigns', 'Kampagne', 'Kampagnen'],
};

/** Was in einem Bereich eingetragen ist – steht dort, solange Luna noch keine Punkte vergeben hat */
export function sourceLine(key: AnalysisAreaKey, counts: AnalysisCounts): string {
  const [field, one, many] = SOURCE[key];
  const n = counts[field];
  if (!n) return `Keine ${many} eingetragen`;
  return `${n.toLocaleString('de-DE')} ${n === 1 ? one : many} eingetragen`;
}

/** „12 Sekunden“, ab einer Minute „1:05 Minuten“ */
export function elapsedText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} ${s === 1 ? 'Sekunde' : 'Sekunden'}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} Minuten`;
}

/** Zeile unter der Skala: Lunas Urteil. Ohne Daten steht rechts schon „Keine Daten“ – dann lieber der erste Schritt. */
export function resultLine(area: Pick<AnalysisArea, 'score' | 'headline' | 'steps'>): string {
  return area.score === null ? (area.steps[0] ?? area.headline) : area.headline;
}

/** Abstand zwischen den zehn Punkten einer Skala */
export const DOT_GAP = 3;

/** So weit (px) reicht eine Punktzahl auf der Skala: 7 = genau sieben Felder, 5,7 = fünf und ein angefangenes */
export function scoreExtent(score: number | null, width: number): number {
  if (score === null) return 0;
  const s = clamp(score, 0, 10);
  const dot = (width - 9 * DOT_GAP) / 10;
  const full = Math.floor(s);
  return Math.min(width, full * (dot + DOT_GAP) + (s - full) * dot);
}
