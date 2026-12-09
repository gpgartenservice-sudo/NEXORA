import React from "react";
import { loadFont } from "@remotion/google-fonts/Montserrat";
import { BRAND, Line, pop, ramp, Timeline } from "./timeline";

export const { fontFamily } = loadFont("normal", { weights: ["600", "700", "800", "900"], subsets: ["latin", "latin-ext"] });

export const stroke = (px: number, color = "#000") => ({
  WebkitTextStroke: `${px}px ${color}`,
  paintOrder: "stroke fill" as const,
});

/* ---------- Serien-Banner oben links ---------- */
export const Banner: React.FC<{ t: number; series: string; part: number }> = ({ t, series, part }) => {
  const s = 1; // ab Frame 0 sichtbar
  return (
    <div style={{ position: "absolute", left: 64, top: 150, transform: `translateX(${(1 - s) * -60}px)`, opacity: s, display: "flex", alignItems: "center", gap: 14,
      background: "rgba(6,16,12,0.82)", border: `3px solid ${BRAND.green}`, borderRadius: 999, padding: "14px 28px", fontFamily, color: BRAND.white }}>
      <span style={{ fontWeight: 900, fontSize: 34, color: BRAND.green, letterSpacing: 1 }}>PROJEKT 17:00</span>
      <span style={{ fontWeight: 700, fontSize: 30, opacity: 0.9 }}>· {series} · Teil {part}</span>
    </div>
  );
};

/* ---------- Die laufende Uhr oben rechts (Markenzeichen) ---------- */
export const BrandClock: React.FC<{ t: number; doneAt: number }> = ({ t, doneAt }) => {
  const done = doneAt;
  const hit = t >= done;
  const min = hit ? 60 : Math.min(59, 51 + Math.floor((8 * t) / done));
  const label = hit ? "17:00" : `16:${String(min).padStart(2, "0")}`;
  const colon = Math.floor(t * 2) % 2 === 0 || hit;
  const [hh, mm] = label.split(":");
  return (
    <div style={{ position: "absolute", right: 64, top: 140, transform: `scale(${1 + (hit ? Math.sin(Math.PI * ramp(t, done, done + 0.5)) * 0.3 : 0)})`, transformOrigin: "top right",
      background: hit ? BRAND.green : "rgba(6,16,12,0.85)", color: hit ? BRAND.bg : BRAND.white, border: `3px solid ${BRAND.green}`,
      boxShadow: hit ? `0 0 ${40 + 40 * (1 - ramp(t, done, done + 1))}px ${BRAND.green}` : "none",
      borderRadius: 22, padding: "10px 24px", fontFamily, fontWeight: 900, fontSize: 56, fontVariantNumeric: "tabular-nums", letterSpacing: 2 }}>
      {hh}<span style={{ opacity: colon ? 1 : 0.15 }}>:</span>{mm}
    </div>
  );
};

/* ---------- Wort-für-Wort-Untertitel ---------- */
const chunk = (l: Line) => {
  const out: Line["words"][] = [];
  let cur: Line["words"] = [];
  for (const w of l.words) {
    cur.push(w);
    if (cur.length >= 3 || /[.,?!:]$/.test(w.text)) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
};
const SPEAKER: Record<Line["speaker"], { label: string; color: string } | null> = {
  narrator: null,
  max: { label: "MAX", color: BRAND.red },
  lena: { label: "LENA", color: "#FF8FC7" },
  luna: { label: "✦ LUNA", color: BRAND.green },
};

export const Captions: React.FC<{ t: number; tl: Timeline; y?: number }> = ({ t, tl, y = 1440 }) => {
  const l = tl.TL.find((x) => t >= x.start - 0.05 && t < x.end + x.gap);
  if (!l) return null;
  const lt = t - l.start;
  const chunks = chunk(l);
  let idx = 0;
  chunks.forEach((c, i) => {
    if (lt >= c[0].start - 0.03) idx = i;
  });
  const c = chunks[idx];
  const sp = SPEAKER[l.speaker];
  return (
    <div style={{ position: "absolute", left: 70, right: 70, top: y, transform: "translateY(-50%)", textAlign: "center", fontFamily }}>
      {sp && (
        <div style={{ display: "inline-block", marginBottom: 18, background: sp.color, color: "#0A0A0A", fontWeight: 900, fontSize: 36, padding: "6px 22px", borderRadius: 12,
          transform: `scale(${pop(t, l.start - 0.05, 12, 260)})` }}>{sp.label}</div>
      )}
      <div style={{ fontWeight: 900, fontSize: 92, lineHeight: 1.08, color: "#fff", ...stroke(16), textShadow: "0 8px 24px rgba(0,0,0,0.55)" }}>
        {c.map((w, i) => {
          const on = lt >= w.start - 0.03;
          const active = lt >= w.start - 0.03 && lt < w.end;
          const s = on ? pop(t, l.start + w.start - 0.03, 10, 320) : 0;
          return (
            <span key={`${idx}-${i}`} style={{ display: "inline-block", margin: "0 18px", transform: `scale(${0.6 + 0.4 * s})`, opacity: on ? 1 : 0,
              color: active ? (l.speaker === "max" ? BRAND.orange : BRAND.green) : "#fff" }}>{w.text}</span>
          );
        })}
      </div>
    </div>
  );
};

