import React from "react";
import { AbsoluteFill, OffthreadVideo, staticFile, useCurrentFrame } from "remotion";
import { clamp, ease, easeIn, font, FPS, G, sp } from "./ui";

/* Animierte Sprechtext-Untertitel für das GP-Gartenservice-Video (transparent, zum Drüberlegen).
   Zeiten in Sekunden, passend zu den Schnitten des Videos (41,13 s). */
export const CAP_FRAMES = 1234;
const CUTS = [1.93, 4.73, 6.37, 7.87, 9.73, 12.0, 14.2, 15.87, 16.93, 17.77, 20.97];

type Fx = "pop" | "slam" | "slice" | "paint" | "drive" | "type" | "droop" | "glow";
type W = { t: string; hl?: boolean; fx?: Fx; at?: number; mint?: boolean; s?: number };
type P = { in: number; out: number; y: number; size: number; lines: W[][]; fx?: Fx; pill?: boolean; reveal?: number; zzz?: boolean; tilt?: number };

const w = (line: string, o: Partial<W> = {}): W[] =>
  [...line.matchAll(/==(.+?)==(\S*)|(\S+)/g)].map((m) => (m[1] !== undefined ? { t: m[1] + m[2], hl: true, ...o } : { t: m[3], ...o }));

const PHRASES: P[] = [
  // ---- Video-Teil: groß, viel Bewegung ----
  { in: 0.1, out: 1.88, y: 1130, size: 132, lines: [w("Ich bin ==Tom,==")], fx: "pop", tilt: -3 },
  { in: 1.98, out: 4.66, y: 1080, size: 90, lines: [w("Mitgründer vom"), w("==GP Gartenservice.==")], fx: "pop", tilt: 2 },
  { in: 4.76, out: 6.3, y: 1060, size: 70, lines: [w("Seit April:", { mint: true }), w("Hecken", { s: 1.7, fx: "slice" }), w("schneiden,", { s: 1.7, fx: "slice" })], reveal: 0.75 },
  { in: 6.4, out: 7.82, y: 1120, size: 120, lines: [w("Holz"), w("==lasieren,==", { fx: "paint" })], fx: "pop", tilt: -2 },
  { in: 7.9, out: 9.68, y: 1060, size: 116, lines: [w("Rasen mähen.", { fx: "drive" }), [{ t: "Und", at: 8.95, s: 0.62 }, { t: "abends?", at: 9.12, s: 0.62, mint: true }]], fx: "drive", reveal: 0.6 },
  { in: 9.78, out: 11.95, y: 880, size: 118, lines: [[{ t: "Papierkram.", at: 9.8, fx: "slam" }], [{ t: "Rechnungen.", at: 10.45, fx: "slam", s: 0.92 }], [{ t: "Zehn", at: 11.1, fx: "slam", s: 1.1 }, { t: "Apps.", at: 11.22, fx: "slam", s: 1.1, hl: true }]] },
  { in: 12.08, out: 14.12, y: 860, size: 116, lines: [w("Und dann kam"), [{ t: "die", s: 1 }, { t: "Idee.", fx: "glow", s: 1.35, mint: true }]], fx: "pop", reveal: 1.0 },
  { in: 14.25, out: 15.84, y: 1180, size: 86, lines: [w("Wir haben"), w("nächtelang gebaut –", { fx: "type" })], reveal: 1.1 },
  { in: 15.92, out: 17.72, y: 1300, size: 84, lines: [w("an unserer App:"), [{ t: "Lunaxora.", at: 16.93, fx: "glow", s: 1.75, mint: true }]], fx: "pop", reveal: 0.6 },
  { in: 17.84, out: 19.7, y: 1150, size: 88, lines: [w("Bis wir selbst"), w("nicht mehr ==konnten.==", { fx: "droop" })], fx: "droop", reveal: 1.2 },
  { in: 19.78, out: 20.9, y: 1180, size: 112, lines: [w("Wortwörtlich.", { fx: "pop" })], zzz: true, tilt: 4 },
  // ---- Animations-Teil: kompakt in den freien Lücken ----
  { in: 21.12, out: 23.75, y: 1205, size: 56, lines: [w("Lunaxora. Die App,"), w("die wir ==gebraucht== hätten.")], pill: true, reveal: 1.7 },
  { in: 24.0, out: 26.55, y: 482, size: 50, lines: [w("Sag ==Luna,== was ansteht.")], pill: true, reveal: 1.1 },
  { in: 26.8, out: 28.45, y: 482, size: 50, lines: [[{ t: "Posts?" }, { t: "Eingeplant.", hl: true, at: 27.55 }]], pill: true },
  { in: 28.7, out: 30.35, y: 482, size: 50, lines: [[{ t: "Kunden?" }, { t: "Sortiert.", hl: true, at: 29.45 }]], pill: true },
  { in: 30.6, out: 32.45, y: 482, size: 50, lines: [[{ t: "Belege?" }, { t: "Liest", at: 31.3 }, { t: "Luna", at: 31.5, hl: true }, { t: "aus.", at: 31.75 }]], pill: true },
  { in: 32.7, out: 34.45, y: 482, size: 50, lines: [[{ t: "Gründen?" }, { t: "Genau", at: 33.35 }, { t: "für", at: 33.6 }, { t: "dich.", at: 33.8, hl: true }]], pill: true },
  { in: 34.72, out: 36.05, y: 1395, size: 50, lines: [w("Jetzt auf die ==Warteliste:==")], pill: true, reveal: 0.9 },
  { in: 36.15, out: 39.05, y: 1395, size: 46, lines: [w("Die ersten ==zwanzig== kriegen"), w("drei Monate Pro-Version gratis.")], pill: true, reveal: 2.2 },
  { in: 39.2, out: 41.08, y: 1395, size: 58, lines: [[{ t: "lunaxora.de", hl: true }]], pill: true },
];

const syl = (s: string) => Math.max(1, (s.toLowerCase().match(/[aeiouäöüy]+/g) || []).length);

/** Zeitpunkt jedes Wortes: explizit (at) oder nach Silben über das Einblend-Fenster verteilt. */
const timesOf = (p: P) => {
  const flat = p.lines.flat();
  const win = p.reveal ?? Math.min(p.out - p.in - 0.45, flat.length * 0.3);
  const ws = flat.map((x) => syl(x.t) + 0.6);
  const tot = ws.reduce((a, b) => a + b, 0);
  let acc = 0;
  return flat.map((x, i) => {
    const t = x.at ?? p.in + (win * acc) / tot;
    acc += ws[i];
    return t;
  });
};

const OUTLINE = "0 0 2px rgba(0,0,0,0.9), 0 3px 0 rgba(0,0,0,0.55), 0 6px 22px rgba(0,0,0,0.6), 0 0 40px rgba(0,0,0,0.35)";

const Word: React.FC<{ x: W; t: number; at: number; p: P; idx: number; size: number }> = ({ x, t, at, p, idx, size }) => {
  if (t < at - 0.02) return <span style={{ display: "inline-block", opacity: 0, fontSize: size * (x.s ?? 1), marginRight: size * 0.24 }}>{x.t}</span>;
  const fx: Fx = x.fx ?? p.fx ?? "pop";
  const lt = t - at;
  const dir = idx % 2 === 0 ? 1 : -1;
  const fs = size * (x.s ?? 1);
  const q = ease(lt, 0, 0.3);
  const s1 = sp(t, at, 10, 210, 0.7);
  // Dauerbewegung
  const live = clamp(lt / 0.4);
  const amp = p.pill ? 0.45 : 1;
  const fy = Math.sin(t * 2.6 + idx * 1.1) * fs * 0.05 * live * amp;
  const fr = Math.sin(t * 1.9 + idx * 1.7) * 2.2 * live * amp;
  const breathe = 1 + Math.sin(t * 3.3 + idx) * 0.025 * live;
  // Ausflug mit Schwung am Phrasenende
  const xq = easeIn(t, p.out - 0.24 + idx * 0.018, p.out + idx * 0.018);
  let tx = 0, ty = 0, rot = 0, sc = 1, blur = 0, op = 1, clip: string | undefined, extra: React.CSSProperties = {};
  switch (fx) {
    case "slam": {
      const k = ease(lt, 0, 0.16);
      sc = 2.6 - 1.6 * k;
      op = clamp(lt / 0.06);
      const shake = lt > 0.16 ? Math.exp(-(lt - 0.16) * 9) : 0;
      tx = Math.sin(lt * 70) * 16 * shake + Math.sin(t * 31 + idx) * 2.5 * live;
      rot = dir * 3 * shake + Math.sin(t * 27 + idx) * 0.8;
      blur = (1 - k) * 10;
      break;
    }
    case "slice": {
      const k = ease(lt, 0, 0.22);
      clip = `inset(-30% ${(1 - k) * 100}% -30% -5%)`;
      tx = (1 - k) * -60;
      extra = { position: "relative" };
      break;
    }
    case "drive": {
      const k = ease(lt, 0, 0.42);
      sc = 2.4 - 1.4 * k;
      ty = (1 - k) * 260;
      op = clamp(lt / 0.12);
      blur = (1 - k) * 12;
      rot = (1 - k) * dir * 6;
      break;
    }
    case "type": {
      extra = { position: "relative" };
      break;
    }
    case "droop": {
      sc = 0.5 + 0.5 * s1;
      ty = (1 - s1) * 70 + ease(lt, 0.5, 1.8) * fs * 0.22;
      rot = (1 - s1) * dir * 12 + ease(lt, 0.5, 1.8) * dir * 7;
      op = clamp(q * 1.6);
      blur = (1 - q) * 10;
      break;
    }
    case "glow": {
      sc = 0.3 + 0.7 * s1;
      ty = (1 - s1) * 50;
      op = clamp(q * 1.8);
      blur = (1 - q) * 14;
      const pulse = 0.6 + 0.4 * Math.sin(lt * 6);
      extra = { textShadow: `0 0 ${30 + 30 * pulse}px rgba(${G.rgb},0.9), 0 0 ${90 * pulse}px rgba(${G.rgb},0.6), ${OUTLINE}` };
      break;
    }
    case "paint":
    case "pop":
    default: {
      sc = 0.35 + 0.65 * s1;
      ty = (1 - s1) * fs * 0.6;
      tx = (1 - s1) * fs * 0.25 * dir;
      rot = (1 - s1) * 16 * dir;
      op = clamp(q * 1.7);
      blur = (1 - q) * 12;
    }
  }
  // Ausflug
  tx += -xq * fs * (1.4 + (idx % 3) * 0.3);
  ty += fy - xq * fs * (idx % 2 ? 0.9 : 0.4);
  rot += fr - xq * 18 * dir;
  sc *= breathe * (1 - 0.25 * xq);
  op = Math.min(op, 1 - xq);
  blur += xq * 14;
  const text = fx === "type" ? x.t.slice(0, Math.max(0, Math.round(x.t.length * clamp(lt / 0.32)))) : x.t;
  const hl = x.hl;
  const paintK = fx === "paint" ? ease(lt, 0.05, 0.5) : ease(lt, 0.08, 0.36);
  return (
    <span style={{ display: "inline-block", marginRight: fs * 0.24, fontSize: fs, transform: `translate(${tx}px, ${ty}px) rotate(${rot}deg) scale(${sc})`, opacity: op,
      filter: blur > 0.3 ? `blur(${blur}px)` : undefined, clipPath: clip, color: x.mint ? G.mintText : "#fff", textShadow: hl ? undefined : OUTLINE, ...extra }}>
      {hl ? (
        <span style={{ position: "relative", display: "inline-block", padding: `0 ${fs * 0.13}px`, color: paintK > 0.5 ? "#03120b" : "#fff", textShadow: paintK > 0.5 ? "none" : OUTLINE }}>
          <span style={{ position: "absolute", inset: `${fs * 0.05}px 0 ${fs * 0.01}px 0`, borderRadius: fs * 0.16, background: G.mint, transformOrigin: "left center",
            transform: `scaleX(${paintK}) skewX(${fx === "paint" ? (1 - paintK) * -14 : 0}deg)`, boxShadow: `0 0 ${36 * paintK}px rgba(${G.rgb},0.55), 0 8px 26px rgba(0,0,0,0.45)` }} />
          <span style={{ position: "relative", whiteSpace: "nowrap" }}>{text}</span>
        </span>
      ) : text}
      {fx === "type" && lt < 0.6 && <span style={{ color: G.mint, opacity: Math.floor(lt * 8) % 2 === 0 ? 1 : 0 }}>|</span>}
      {fx === "slice" && lt < 0.26 && (
        <span style={{ position: "absolute", top: "-10%", bottom: "-10%", left: `calc(${ease(lt, 0, 0.22) * 100}% - 12px)`, width: 8, background: "#fff", boxShadow: `0 0 18px #fff, 0 0 30px ${G.mint}`, transform: "skewX(-18deg)" }} />
      )}
    </span>
  );
};

const Phrase: React.FC<{ p: P; t: number }> = ({ p, t }) => {
  const times = timesOf(p);
  const lt = t - p.in;
  const cut = CUTS.reduce((m, c) => (t >= c && t - c < m ? t - c : m), 9);
  const punch = p.pill ? 0 : Math.exp(-cut * 9) * 0.07;
  const drift = 1 + 0.04 * ease(lt, 0, p.out - p.in, (x) => x);
  const rot = (p.tilt ?? 0) * (0.4 + 0.6 * ease(lt, 0, 0.6)) + Math.sin(t * 1.2) * 0.8;
  let k = 0;
  const box = p.pill ? (
    (() => {
      const pin = sp(t, p.in - 0.05, 14, 200);
      const pout = easeIn(t, p.out - 0.2, p.out);
      return { transform: `scale(${(0.7 + 0.3 * pin) * (1 - 0.2 * pout)}) translateY(${-pout * 40}px)`, opacity: clamp(pin * 1.5) * (1 - pout) };
    })()
  ) : {};
  const zz = p.zzz ? clamp(lt / 0.3) * (1 - easeIn(t, p.out - 0.2, p.out)) : 0;
  return (
    <div style={{ position: "absolute", top: p.y, left: p.pill ? 40 : 30, right: p.pill ? 40 : 130, display: "flex", justifyContent: "center", transform: `scale(${drift + punch}) rotate(${rot}deg)`, transformOrigin: "50% 50%" }}>
      <div style={{ position: "relative", ...box }}>
        {p.pill && <div style={{ position: "absolute", inset: `-${p.size * 0.32}px -${p.size * 0.6}px`, borderRadius: p.size * 0.9, background: "rgba(4,10,8,0.72)", border: `2px solid rgba(${G.rgb},0.45)`, boxShadow: `0 0 40px rgba(${G.rgb},0.25), 0 20px 50px rgba(0,0,0,0.5)` }} />}
        {!p.pill && <div style={{ position: "absolute", inset: `-${p.size * 0.5}px -${p.size * 0.4}px`, borderRadius: 999, background: "radial-gradient(ellipse at center, rgba(0,0,0,0.38) 0%, rgba(0,0,0,0.18) 45%, rgba(0,0,0,0) 72%)", opacity: clamp(lt / 0.3) * (1 - easeIn(t, p.out - 0.25, p.out)) }} />}
        <div style={{ position: "relative", fontFamily: font, fontWeight: 900, letterSpacing: -p.size * 0.035, lineHeight: p.pill ? 1.28 : 1.08, textAlign: "center" }}>
          {p.lines.map((ln, li) => (
            <div key={li} style={{ whiteSpace: "nowrap" }}>
              {ln.map((x) => {
                const idx = k++;
                return <Word key={idx} x={x} t={t} at={times[idx]} p={p} idx={idx} size={p.size} />;
              })}
            </div>
          ))}
        </div>
        {zz > 0 && ["z", "z", "Z"].map((c, i) => {
          const ph = ((t * 0.9 + i * 0.33) % 1);
          return <span key={i} style={{ position: "absolute", right: -60 - i * 30, top: -40 - ph * 160, fontFamily: font, fontWeight: 900, fontSize: 46 + i * 14, color: G.mintText, opacity: zz * (1 - ph), textShadow: OUTLINE, transform: `rotate(${-12 + i * 8}deg)` }}>{c}</span>;
        })}
      </div>
    </div>
  );
};

/** Nur die Untertitel, ohne Hintergrund: für den transparenten Export. */
export const CaptionsOverlay: React.FC<{ footageOnly?: boolean }> = ({ footageOnly = false }) => {
  const t = useCurrentFrame() / FPS;
  return (
    <AbsoluteFill>
      {PHRASES.filter((p) => (!footageOnly || p.in < 21) && t >= p.in - 0.1 && t <= p.out + 0.1).map((p) => <Phrase key={p.in} p={p} t={t} />)}
    </AbsoluteFill>
  );
};

/** Vorschau: Video drunter, Untertitel drüber. */
export const CaptionsPreview: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <OffthreadVideo src={staticFile("garden/final_v2.mp4")} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    <CaptionsOverlay />
  </AbsoluteFill>
);

/** Für das kurze Video v2: nur die Untertitel über dem eigenen Material (die Animation zeigt ihren Text selbst). */
export const CaptionsOverlay2: React.FC = () => <CaptionsOverlay footageOnly />;
