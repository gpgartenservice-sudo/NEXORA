import { spring } from "remotion";

export const FPS = 30;
export const W = 1080;
export const H = 1920;
export const LEAD = 0.05;

export type Word = { text: string; start: number; end: number };
export type Line = {
  id: string;
  speaker: "narrator" | "max" | "lena" | "luna";
  scene: SceneName;
  gap: number;
  text?: string;
  caption: string;
  file: string;
  duration: number;
  rate?: number;
  words: Word[];
  start: number;
  end: number;
};
export type SceneName = "split" | "max" | "lena" | "done" | "twist" | "end";

export type RawLine = Omit<Line, "start" | "end">;

/** Baut aus den Voiceover-Daten einer Folge die Zeitleiste */
export const createTimeline = (raw: RawLine[], order: SceneName[]) => {
  let cursor = LEAD;
  const TL: Line[] = raw.map((l) => {
    const start = cursor;
    cursor += l.duration + l.gap;
    return { ...l, start, end: start + l.duration };
  });
  const TOTAL_SEC = cursor;
  const line = (id: string) => {
    const l = TL.find((x) => x.id === id);
    if (!l) throw new Error(`line ${id}`);
    return l;
  };
  const wordAt = (id: string, match: string) => {
    const l = line(id);
    const w = l.words.find((x) => x.text.toLowerCase().includes(match.toLowerCase()));
    if (!w) throw new Error(`word ${match} in ${id}`);
    return l.start + w.start;
  };
  const SCENES = order.map((name, i) => {
    const first = TL.find((l) => l.scene === name)!;
    const next = order[i + 1] ? TL.find((l) => l.scene === order[i + 1])! : null;
    return { name, start: i === 0 ? 0 : first.start - 0.05, end: next ? next.start - 0.05 : TOTAL_SEC };
  });
  const scene = (n: SceneName) => SCENES.find((s) => s.name === n)!;
  return { TL, TOTAL_SEC, TOTAL_FRAMES: Math.ceil(TOTAL_SEC * FPS), line, wordAt, SCENES, scene };
};
export type Timeline = ReturnType<typeof createTimeline>;

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const pop = (t: number, t0: number, damping = 11, stiffness = 220) =>
  t < t0 ? 0 : spring({ frame: (t - t0) * FPS, fps: FPS, config: { damping, stiffness } });
export const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

export const BRAND = {
  bg: "#06100C",
  bg2: "#0C1F17",
  green: "#36E28F",
  greenDeep: "#14A866",
  red: "#FF5A4E",
  orange: "#FFB547",
  white: "#F4FFF9",
};
