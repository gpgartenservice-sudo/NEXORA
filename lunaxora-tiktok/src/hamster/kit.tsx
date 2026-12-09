import React from "react";
import { AbsoluteFill, spring } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";

/* Bausteine im „clean kinetic typography“-Stil: helle Welt, Wort-für-Wort-Text mit Bewegungsunschärfe,
   minimalistische UI-Motive, ein grüner Punkt als Marken-Akzent. */

export const { fontFamily: inter } = loadFont("normal", { weights: ["400", "500", "600", "700", "800", "900"], subsets: ["latin", "latin-ext"] });
export const FPS = 30;
export const C = {
  bg: "#F2F3F5",
  ink: "#0E0F11",
  muted: "#9AA0A8",
  line: "#E3E5E9",
  card: "#FFFFFF",
  green: "#12B76A",
  greenDeep: "#0E9F5B",
  red: "#E5484D",
  shadow: "0 40px 80px rgba(16,20,28,0.12), 0 8px 20px rgba(16,20,28,0.07)",
};

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const sp = (lt: number, at: number, damping = 14, stiffness = 170) =>
  lt < at ? 0 : spring({ frame: (lt - at) * FPS, fps: FPS, config: { damping, stiffness } });
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/* ---------------- Hintergründe ---------------- */
export const LightBg: React.FC = () => (
  <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 38%, #FFFFFF 0%, ${C.bg} 55%, #E7E9ED 100%)` }} />
);

export const DarkBg: React.FC<{ lt: number; frame: number; wheel?: boolean }> = ({ lt, frame, wheel = true }) => (
  <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 40%, #16181B 0%, #060607 70%)", overflow: "hidden" }}>
    {/* wenige, schwache Lichter */}
    {[0, 1, 2].map((i) => (
      <div key={i} style={{ position: "absolute", left: [140, 820, 420][i] - lt * (20 + i * 12), top: [300, 520, 1500][i], width: 220, height: 220, borderRadius: 999,
        background: "radial-gradient(circle, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0) 70%)" }} />
    ))}
    {/* Hamsterrad, schwach im Hintergrund, dreht sich */}
    {wheel && (
      <svg width={1400} height={1400} viewBox="-700 -700 1400 1400" style={{ position: "absolute", left: -160, top: 260, opacity: 0.13 }}>
        <g transform={`rotate(${lt * 140})`}>
          <circle r={600} fill="none" stroke="#fff" strokeWidth={16} />
          {Array.from({ length: 36 }, (_, i) => { const a = (i / 36) * Math.PI * 2; return <line key={i} x1={Math.cos(a) * 545} y1={Math.sin(a) * 545} x2={Math.cos(a) * 600} y2={Math.sin(a) * 600} stroke="#fff" strokeWidth={8} />; })}
          {Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2; return <line key={`s${i}`} x1={0} y1={0} x2={Math.cos(a) * 545} y2={Math.sin(a) * 545} stroke="#fff" strokeWidth={6} />; })}
          <circle r={545} fill="none" stroke="#fff" strokeWidth={4} />
        </g>
      </svg>
    )}
    {/* Handy, klar gezeichnet, mit Display-Glow */}
    <div style={{ position: "absolute", left: 640, top: 1180 - lt * 18, width: 330, height: 670, borderRadius: 58, background: "#0C0D0F", border: "4px solid #3A3D42",
      boxShadow: "0 0 120px rgba(170,190,210,0.16), inset 0 0 0 10px #050506", transform: "rotate(-9deg)" }}>
      <div style={{ position: "absolute", inset: 14, borderRadius: 46, background: "linear-gradient(170deg, #2B3036 0%, #15181B 100%)", overflow: "hidden" }}>
        <div style={{ position: "absolute", top: 18, left: "50%", transform: "translateX(-50%)", width: 96, height: 28, borderRadius: 99, background: "#000" }} />
        <div style={{ marginTop: 90, textAlign: "center", fontFamily: inter, color: "rgba(255,255,255,0.75)", fontSize: 92, fontWeight: 700, letterSpacing: -3 }}>06:12</div>
        <div style={{ margin: "30px 18px 0", height: 70, borderRadius: 18, background: "rgba(255,255,255,0.14)" }} />
      </div>
    </div>
    {/* Korn */}
    <svg width={1080} height={1920} style={{ position: "absolute", inset: 0, opacity: 0.2, mixBlendMode: "screen" }}>
      <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={frame % 30} /><feColorMatrix type="saturate" values="0" /></filter>
      <rect width="100%" height="100%" filter="url(#grain)" />
    </svg>
    <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, transparent 40%, rgba(0,0,0,0.8) 100%)" }} />
  </AbsoluteFill>
);

/* einfache Linien-Icons statt Emojis */
export const Icon: React.FC<{ name: "link" | "bell" | "sad"; s: number; color?: string }> = ({ name, s, color = "currentColor" }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" style={{ display: "inline-block", verticalAlign: "middle" }}>
    {name === "link" && (<><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" /></>)}
    {name === "bell" && (<><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>)}
    {name === "sad" && (<><circle cx={12} cy={12} r={9} /><path d="M8.5 16.5c1.8-1.6 5.2-1.6 7 0" /><path d="M9 9.5h.01M15 9.5h.01" /></>)}
  </svg>
);

/* ---------------- Kinetischer Text ----------------
   Markup: **fett**  ~~durchgestrichen~~  ==grün==  ||  = Zeilenumbruch */
type Tok = { w: string; bold: boolean; strike: boolean; green: boolean; br: boolean };
export const parse = (s: string): Tok[] => {
  const out: Tok[] = [];
  let bold = false, strike = false, green = false;
  for (const raw of s.split(/[ \t\n]+/).filter(Boolean)) {
    if (raw === "||") { out.push({ w: "", bold, strike, green, br: true }); continue; }
    let w = raw;
    // Satzzeichen hinter einer schließenden Markierung (z. B. „~~Sicherheit~~.“) abtrennen
    let trail = "";
    const tm = w.match(/^(.*?(?:\*\*|~~|==))([.,!?:;…“”]+)$/);
    if (tm) { w = tm[1]; trail = tm[2]; }
    const flags = { bold, strike, green };
    const open = (m: string) => w.startsWith(m) && ((w = w.slice(m.length)), true);
    const close = (m: string) => w.endsWith(m) && ((w = w.slice(0, -m.length)), true);
    if (open("**")) { bold = true; flags.bold = true; }
    if (open("~~")) { strike = true; flags.strike = true; }
    if (open("==")) { green = true; flags.green = true; }
    if (close("==")) green = false;
    if (close("~~")) strike = false;
    if (close("**")) bold = false;
    out.push({ w: w + trail, ...flags, br: false });
  }
  return out;
};

/** Kinetischer Text, Wort für Wort:
 *  1. Rein mit Schwung: Feder mit Überschwingen, Drehung, Wischspur (fette Wörter springen stärker)
 *  2. Leben: solange er steht, schwebt, wippt und kippt jedes Wort leicht (versetzt)
 *  3. Raus mit Schwung: ab exitAt fliegen die Wörter gestaffelt nach links oben weg */
export const KText: React.FC<{
  text: string; lt: number; times: number[]; size: number; color?: string; align?: "left" | "center"; width?: number; lh?: number; weight?: number; box?: boolean;
  exitAt?: number; live?: boolean;
}> = ({ text, lt, times, size, color = C.ink, align = "center", width = 940, lh = 1.12, weight = 500, box = false, exitAt, live = true }) => {
  const toks = parse(text);
  let wi = 0;
  return (
    <div style={{ width, fontFamily: inter, fontSize: size, lineHeight: lh, color, textAlign: align, letterSpacing: -size * 0.025, fontWeight: weight, textWrap: "balance" } as React.CSSProperties}>
      {toks.map((tk, i) => {
        if (tk.br) return <br key={i} />;
        const idx = wi;
        const at = times[Math.min(wi++, times.length - 1)] ?? 0;
        const big = tk.bold || tk.green;
        const dir = idx % 2 === 0 ? 1 : -1;
        // 1) Eingang: Feder mit Überschwingen
        const e = lt < at ? 0 : spring({ frame: (lt - at) * FPS, fps: FPS, config: { damping: big ? 8.5 : 11, stiffness: big ? 280 : 230, mass: 0.75 } });
        const pe = 1 - Math.pow(1 - clamp((lt - at) / 0.16), 3); // für Unschärfe/Wischspur
        // 2) Leben: leichtes Schweben, Kippen, Atmen
        const lv = live ? clamp((lt - at) / 0.45) : 0;
        const fy = Math.sin(lt * 2.4 + idx * 0.9) * size * 0.045 * lv;
        const fr = Math.sin(lt * 1.8 + idx * 1.7) * 1.6 * lv;
        const fs = 1 + Math.sin(lt * 3.1 + idx * 0.6) * (big ? 0.035 : 0.014) * lv;
        // 3) Ausgang mit Schwung, gestaffelt
        const xq = exitAt !== undefined ? clamp((lt - (exitAt + idx * 0.022)) / 0.2) : 0;
        const ex = xq * xq; // beschleunigt
        const tx = (1 - e) * size * 0.4 * dir - ex * size * (1.6 + (idx % 3) * 0.25);
        const ty = (1 - e) * size * 0.75 + fy - ex * size * (idx % 2 ? 1.0 : 0.45);
        const rot = (1 - e) * 11 * dir + fr - ex * 20 * dir;
        const sc = (0.5 + 0.5 * e) * fs * (1 - 0.3 * ex);
        const op = Math.min(clamp(e * 1.8), 1 - ex);
        const col = tk.green ? C.greenDeep : color;
        const sk = (1 - pe) * size * 0.45 + ex * size * 0.7; // Wischspur rein/raus
        const sdir = ex > 0 ? 1 : -dir;
        const strikeP = tk.strike ? ramp(lt, at + 0.28, at + 0.48) : 0;
        const shake = tk.strike && lt > at + 0.28 && lt < at + 0.62 ? Math.sin(lt * 70) * size * 0.03 * (1 - ramp(lt, at + 0.28, at + 0.62)) : 0;
        const blur = (1 - pe) * size * 0.05 + ex * size * 0.07;
        return (
          <span key={i} style={{ display: "inline-block", position: "relative", marginRight: size * 0.24, opacity: op,
            transform: `translate(${tx + shake}px, ${ty}px) rotate(${rot}deg) scale(${sc})`, transformOrigin: "50% 70%",
            filter: blur > 0.3 ? `blur(${blur}px)` : undefined,
            textShadow: sk > 1 ? `${sdir * sk * 0.35}px 0 0 ${col}55, ${sdir * sk * 0.7}px 0 0 ${col}30, ${sdir * sk}px 0 0 ${col}15` : undefined,
            fontWeight: tk.bold || (box && tk.green) ? 800 : weight, color: tk.green ? (box ? "#0E0F11" : C.greenDeep) : tk.strike && strikeP > 0.5 ? C.muted : color,
            ...(box && tk.green ? { background: "#fff", padding: `0 ${size * 0.12}px`, borderRadius: size * 0.06, textShadow: "none" } : {}) }}>
            {tk.w}
            {tk.strike && <span style={{ position: "absolute", left: -6, top: "52%", height: Math.max(8, size * 0.1), width: `calc(${strikeP * 100}% + 12px)`, background: "#FF3B30", borderRadius: 6 }} />}
          </span>
        );
      })}
    </div>
  );
};

/** Lebendige Bewegung für große Einzel-Elemente (z. B. „Du.“, „0 €.“, Marke): schweben + mit Schwung raus */
export const alive = (lt: number, exitAt: number | undefined, mode: "zoom" | "swing" = "swing", seed = 0) => {
  const fy = Math.sin(lt * 2.1 + seed) * 10;
  const fr = Math.sin(lt * 1.5 + seed * 1.3) * 1.4;
  const fs = 1 + Math.sin(lt * 2.8 + seed) * 0.025;
  const xq = exitAt !== undefined ? clamp((lt - exitAt) / 0.24) : 0;
  const ex = xq * xq;
  if (mode === "zoom") {
    return { transform: `translateY(${fy}px) rotate(${fr}deg) scale(${fs * (1 + 0.9 * ex)})`, opacity: 1 - ex, filter: ex > 0.01 ? `blur(${ex * 26}px)` : undefined };
  }
  return { transform: `translate(${-ex * 900}px, ${fy - ex * 160}px) rotate(${fr - ex * 18}deg) scale(${fs * (1 - 0.2 * ex)})`, opacity: 1 - ex, filter: ex > 0.01 ? `blur(${ex * 18}px)` : undefined };
};

/* ---------------- kleine UI-Teile ---------------- */
export const Card: React.FC<{ w: number; h?: number; r?: number; style?: React.CSSProperties; children?: React.ReactNode }> = ({ w, h, r = 36, style, children }) => (
  <div style={{ width: w, height: h, background: C.card, borderRadius: r, boxShadow: C.shadow, position: "relative", ...style }}>{children}</div>
);
export const Avatar: React.FC<{ s: number; dark?: boolean }> = ({ s, dark = true }) => (
  <svg width={s} height={s} viewBox="0 0 100 100">
    <circle cx={50} cy={50} r={50} fill={dark ? C.ink : "#D9DCE1"} />
    <circle cx={50} cy={38} r={17} fill="#fff" />
    <path d="M18 84 C 26 62, 74 62, 82 84 Z" fill="#fff" />
  </svg>
);
export const Cursor: React.FC<{ x: number; y: number; press?: number }> = ({ x, y, press = 0 }) => (
  <svg width={64} height={64} viewBox="0 0 24 24" style={{ position: "absolute", left: x, top: y, transform: `scale(${1 - press * 0.15})`, filter: "drop-shadow(0 6px 8px rgba(0,0,0,0.25))" }}>
    <path d="M4 2 L 4 19 L 8.5 14.8 L 11.5 21.5 L 14.3 20.3 L 11.4 13.8 L 17.5 13.6 Z" fill={C.ink} stroke="#fff" strokeWidth={1.4} strokeLinejoin="round" />
  </svg>
);
export const Check: React.FC<{ s: number; p: number; color?: string }> = ({ s, p, color = C.ink }) => (
  <div style={{ width: s, height: s, borderRadius: 999, background: p > 0 ? color : "transparent", border: p > 0 ? "none" : `3px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${0.6 + 0.4 * p})` }}>
    {p > 0 && <svg width={s * 0.62} height={s * 0.62} viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" strokeWidth={3.4} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={24} strokeDashoffset={24 * (1 - p)} /></svg>}
  </div>
);
export const Dot: React.FC<{ s: number; color?: string }> = ({ s, color = C.green }) => <span style={{ display: "inline-block", width: s, height: s, borderRadius: 999, background: color }} />;
export const Pill: React.FC<{ children: React.ReactNode; color?: string; bg?: string; size?: number }> = ({ children, color = C.ink, bg = "#F1F2F4", size = 22 }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, background: bg, color, fontFamily: inter, fontWeight: 700, fontSize: size, padding: `${size * 0.3}px ${size * 0.6}px`, borderRadius: 999, letterSpacing: 0.5 }}>{children}</span>
);
export const Skel: React.FC<{ w: number; h?: number; c?: string }> = ({ w, h = 14, c = "#ECEEF1" }) => <div style={{ width: w, height: h, borderRadius: 99, background: c }} />;
