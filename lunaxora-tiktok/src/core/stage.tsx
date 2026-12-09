import React from "react";
import { AbsoluteFill } from "remotion";
import { BRAND, pop, ramp, Timeline } from "./timeline";
import { fontFamily, stroke } from "./ui";
export const Stage: React.FC<{ u: number; cx?: number; cy?: number; children: React.ReactNode }> = ({ u, cx = 540, cy = 800, children }) => (
  <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
    <g transform={`translate(${cx} ${cy - 1.8 * u}) scale(${u})`}>{children}</g>
  </svg>
);

/** Kamera: Zoom-Punch beim Schnitt + optional Shake / Push-in */
export const Cam: React.FC<{ t: number; t0: number; push?: number; shake?: number; children: React.ReactNode; origin?: string }> = ({ t, t0, push = 0, shake = 0, children, origin = "50% 42%" }) => {
  const p = pop(t, t0, 14, 240);
  const s = 1 + 0.12 * (1 - p) + push;
  const sx = shake * Math.sin(t * 83) * 18;
  const sy = shake * Math.cos(t * 71) * 14;
  return <AbsoluteFill style={{ transform: `translate(${sx}px, ${sy}px) scale(${s})`, transformOrigin: origin }}>{children}</AbsoluteFill>;
};

export const Big: React.FC<{ children: React.ReactNode; size: number; color?: string; style?: React.CSSProperties }> = ({ children, size, color = "#fff", style }) => (
  <div style={{ fontFamily, fontWeight: 900, fontSize: size, color, lineHeight: 1, ...stroke(size / 7), textShadow: "0 10px 30px rgba(0,0,0,0.5)", ...style }}>{children}</div>
);


/** kleiner Zoom-Punch bei jedem neuen Satz: hält das Tempo hoch */
export const LinePunch: React.FC<{ t: number; tl: Timeline; children: React.ReactNode }> = ({ t, tl, children }) => {
  const cur = [...tl.TL].reverse().find((l) => t >= l.start - 0.02);
  const p = cur ? pop(t, cur.start - 0.02, 13, 320) : 1;
  return <AbsoluteFill style={{ transform: `scale(${1 + 0.045 * (1 - p)})` }}>{children}</AbsoluteFill>;
};

/** Hook-Zeile oben – ab Frame 0 sichtbar, verschwindet nach `until` Sekunden */
export const HookTitle: React.FC<{ t: number; until: number; children: React.ReactNode }> = ({ t, until, children }) => {
  const out = ramp(t, until, until + 0.25);
  if (out >= 1) return null;
  const wob = 1 + 0.03 * Math.sin(t * 9) * (1 - ramp(t, 0, 1.2));
  return (
    <div style={{ position: "absolute", top: 262, left: 50, right: 50, textAlign: "center", transform: `scale(${wob * (1 - out * 0.3)})`, opacity: 1 - out }}>
      <span style={{ display: "inline-block", background: "#FFFFFF", color: BRAND.bg, fontFamily, fontWeight: 900, fontSize: 64, lineHeight: 1.1, padding: "14px 30px",
        borderRadius: 22, boxShadow: "0 18px 50px rgba(0,0,0,0.55)", transform: "rotate(-1.5deg)" }}>{children}</span>
    </div>
  );
};
