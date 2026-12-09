import React from "react";
import { AbsoluteFill, Easing, Img, random, spring, staticFile, useCurrentFrame } from "remotion";
import { inter } from "../hamster/kit";

/* Lunaxora-Look (von lunaxora.de ausgelesen): Schwarz, Mint #2FE39A, helles Mint #7DFFC0, Glüh-Weiß #E6FFF2,
   SF-Pro-artige Schrift (hier Inter 800, enge Laufweite), Ease cubic-bezier(.16,1,.3,1). */
export const FPS = 30;
export const G = {
  mint: "#2FE39A",
  rgb: "47,227,154",
  mintText: "#7DFFC0",
  hot: "#E6FFF2",
  ink: "#060908",
  muted: "#A1A1A6",
  line: "rgba(255,255,255,0.09)",
};
export const font = inter;

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const expo = Easing.bezier(0.16, 1, 0.3, 1);
export const ease = (t: number, a: number, b: number, fn: (x: number) => number = expo) => fn(clamp((t - a) / (b - a)));
export const easeIn = (t: number, a: number, b: number) => ease(t, a, b, Easing.in(Easing.cubic));
export const sp = (t: number, at: number, damping = 15, stiffness = 160, mass = 0.9) =>
  t < at ? 0 : spring({ frame: (t - at) * FPS, fps: FPS, config: { damping, stiffness, mass } });

/** Einblenden: federt von unten rein, Unschärfe aus einer Kurve ohne Überschwingen (nie negativ). */
export const rise = (t: number, at: number, dist = 70, from = 0.94): React.CSSProperties => {
  const p = sp(t, at, 16, 150);
  const q = ease(t, at, at + 0.38);
  return {
    opacity: clamp(q * 1.5),
    transform: `translateY(${(1 - p) * dist}px) scale(${from + (1 - from) * p})`,
    filter: q < 0.995 ? `blur(${(1 - q) * 14}px)` : undefined,
  };
};
/** Ausblenden am Beat-Ende: kurz nach oben, kleiner, unscharf. */
export const leave = (t: number, d: number, dur = 0.26): React.CSSProperties => {
  const x = easeIn(t, d - dur, d);
  return { opacity: 1 - x, transform: `translateY(${-x * 70}px) scale(${1 - x * 0.07})`, filter: x > 0.002 ? `blur(${x * 18}px)` : undefined };
};

/* ---------------- Hintergrund ---------------- */
const RIBBONS = [
  // oben rechts (wie das Lunaxora-Wallpaper)
  { d: "M 1250 -120 C 980 160, 820 260, 560 520", w: [110, 40, 12], o: 1 },
  { d: "M 1300 40 C 1060 300, 900 380, 700 560", w: [70, 24, 8], o: 0.7 },
  // unten links
  { d: "M -180 1820 C 120 1600, 330 1520, 620 1440", w: [120, 44, 12], o: 1 },
  { d: "M -200 1700 C 60 1560, 260 1500, 480 1470", w: [60, 20, 7], o: 0.6 },
];

export const Ribbons: React.FC<{ t: number; draw?: number; opacity?: number }> = ({ t, draw = 1, opacity = 1 }) => (
  <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0, opacity }}>
    <defs>
      <linearGradient id="rb" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0" stopColor={G.mint} stopOpacity="0" />
        <stop offset="0.45" stopColor={G.mint} stopOpacity="0.85" />
        <stop offset="0.7" stopColor={G.hot} stopOpacity="1" />
        <stop offset="1" stopColor={G.mint} stopOpacity="0" />
      </linearGradient>
      <filter id="rbglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="22" /></filter>
    </defs>
    {RIBBONS.map((r, i) => {
      const dx = Math.sin(t * 0.6 + i) * 18;
      const dy = Math.cos(t * 0.45 + i * 1.7) * 14;
      return (
        <g key={i} transform={`translate(${dx}, ${dy})`} opacity={r.o}>
          {r.w.map((w, k) => (
            <path key={k} d={r.d} fill="none" stroke="url(#rb)" strokeWidth={w} strokeLinecap="round" pathLength={1}
              strokeDasharray="1 1" strokeDashoffset={1 - draw} opacity={k === 0 ? 0.35 : k === 1 ? 0.55 : 1}
              filter={k === 0 ? "url(#rbglow)" : undefined} />
          ))}
        </g>
      );
    })}
  </svg>
);

const STARS = Array.from({ length: 46 }, (_, i) => ({
  x: random(`sx${i}`) * 1080, y: random(`sy${i}`) * 1920, r: 1.2 + random(`sr${i}`) * 2.6, v: 8 + random(`sv${i}`) * 22, ph: random(`sp${i}`) * 6.28,
}));

export const Bg: React.FC<{ t: number; ribbons?: number; draw?: number }> = ({ t, ribbons = 0.4, draw = 1 }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
      <div style={{ position: "absolute", left: -260 + Math.sin(t * 0.5) * 90, top: 140 + Math.cos(t * 0.4) * 70, width: 1300, height: 1300, borderRadius: "50%",
        background: `radial-gradient(circle, rgba(${G.rgb},0.17) 0%, rgba(${G.rgb},0.05) 35%, rgba(${G.rgb},0) 62%)` }} />
      <div style={{ position: "absolute", left: 300 + Math.cos(t * 0.35) * 80, top: 1050 + Math.sin(t * 0.5) * 60, width: 1100, height: 1100, borderRadius: "50%",
        background: `radial-gradient(circle, rgba(${G.rgb},0.10) 0%, rgba(${G.rgb},0) 60%)` }} />
      <Ribbons t={t} draw={draw} opacity={ribbons} />
      {STARS.map((s, i) => {
        const y = (s.y + t * s.v) % 1960 - 20;
        const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 + s.ph));
        return <div key={i} style={{ position: "absolute", left: s.x, top: y, width: s.r * 2, height: s.r * 2, borderRadius: 9, background: "#fff", opacity: 0.55 * tw }} />;
      })}
      {/* Filmkorn wie auf der Website */}
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0, opacity: 0.09, mixBlendMode: "screen" }}>
        <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={Math.floor(frame / 2) % 50} /><feColorMatrix type="saturate" values="0" /></filter>
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.65) 100%)" }} />
    </AbsoluteFill>
  );
};

/* ---------------- Bausteine ---------------- */
export const Glass: React.FC<{ w: number; h?: number; r?: number; style?: React.CSSProperties; children?: React.ReactNode; glow?: number }> = ({ w, h, r = 40, style, children, glow = 0 }) => (
  <div style={{
    width: w, height: h, borderRadius: r, position: "relative", fontFamily: font, color: "#fff",
    background: "linear-gradient(180deg, rgba(24,32,29,0.96) 0%, rgba(11,15,14,0.96) 100%)",
    border: `1.5px solid rgba(255,255,255,0.09)`,
    boxShadow: `0 50px 120px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.07), 0 0 ${60 * glow}px rgba(${G.rgb},${0.35 * glow})`,
    ...style,
  }}>{children}</div>
);

export const Badge: React.FC<{ children: React.ReactNode; tone?: "mint" | "dim" | "solid"; size?: number; style?: React.CSSProperties }> = ({ children, tone = "mint", size = 22, style }) => (
  <span style={{
    display: "inline-flex", alignItems: "center", gap: size * 0.4, padding: `${size * 0.35}px ${size * 0.75}px`, borderRadius: 999, fontFamily: font, fontWeight: 700,
    fontSize: size, letterSpacing: size * 0.06, textTransform: "uppercase", whiteSpace: "nowrap",
    color: tone === "solid" ? "#03120b" : tone === "mint" ? G.mintText : "rgba(255,255,255,0.62)",
    background: tone === "solid" ? G.mint : tone === "mint" ? `rgba(${G.rgb},0.12)` : "rgba(255,255,255,0.06)",
    border: tone === "solid" ? "none" : `1.5px solid ${tone === "mint" ? `rgba(${G.rgb},0.35)` : "rgba(255,255,255,0.1)"}`,
    ...style,
  }}>{children}</span>
);

/** Abschnitts-Titel: kleiner Mint-Kicker + große Zeilen, Wort für Wort; ==Wort== bekommt die Mint-Box wie auf der Website. */
export const Title: React.FC<{ t: number; at?: number; kicker?: string; lines: string[]; size?: number; y?: number; align?: "center" | "left" }> = ({ t, at = 0, kicker, lines, size = 96, y = 230, align = "center" }) => {
  let k = 0;
  return (
    <div style={{ position: "absolute", top: y, left: 70, right: 70, textAlign: align, fontFamily: font }}>
      {kicker && <div style={{ ...rise(t, at, 30), marginBottom: 26 }}><Badge><span style={{ width: 12, height: 12, borderRadius: 9, background: G.mint, boxShadow: `0 0 14px ${G.mint}` }} />{kicker}</Badge></div>}
      {lines.map((ln, li) => (
        <div key={li} style={{ fontSize: size, fontWeight: 800, letterSpacing: -size * 0.045, lineHeight: 1.04, color: "#fff" }}>
          {[...ln.matchAll(/==(.+?)==(\S*)|(\S+)/g)].map((m, wi) => {
            const hl = m[1] !== undefined;
            const word = hl ? m[1] : m[3];
            const tail = hl ? m[2] : "";
            const at2 = at + 0.08 + k++ * 0.055;
            const fill = ease(t, at2 + 0.12, at2 + 0.45);
            return (
              <span key={wi} style={{ display: "inline-block", marginRight: size * 0.24, ...rise(t, at2, size * 0.7, 0.9) }}>
                {hl ? (
                  <span style={{ position: "relative", display: "inline-block", padding: `0 ${size * 0.14}px`, color: fill > 0.5 ? "#03120b" : "#fff" }}>
                    <span style={{ position: "absolute", inset: `${size * 0.04}px 0 ${size * 0.02}px 0`, borderRadius: size * 0.16, background: G.mint, transformOrigin: "left center",
                      transform: `scaleX(${fill})`, boxShadow: `0 0 ${40 * fill}px rgba(${G.rgb},0.5)` }} />
                    <span style={{ position: "relative", whiteSpace: "nowrap" }}>{word}</span>
                  </span>
                ) : word}
                {tail}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

/* ---------------- Icons (Linien-Icons, 24er-Raster) ---------------- */
const ICONS: Record<string, React.ReactNode> = {
  home: <path d="M3.5 10.5 12 4l8.5 6.5V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1z" />,
  luna: <><path d="M12 3.6v1.1" /><circle cx="12" cy="2.4" r="1.1" /><circle cx="12" cy="13.2" r="8.4" /><path d="M9.2 11.4v1.3M14.8 11.4v1.3" strokeWidth={2.9} /><path d="M10.2 15.7q1.8 1.3 3.6 0" /></>,
  social: <><rect x="3.5" y="3.5" width="17" height="17" rx="4.5" /><path d="M10 8.8v6.4l5.2-3.2z" /></>,
  users: <><circle cx="9" cy="8" r="3.6" /><path d="M2.8 20c.6-3.6 3.2-5.6 6.2-5.6s5.6 2 6.2 5.6" /><path d="M15.5 4.6a3.4 3.4 0 0 1 0 6.6M18 14.6c1.8.7 3 2.5 3.3 5.4" /></>,
  chart: <><path d="M4 20h16" /><path d="M6.5 16v-4M11 16V8M15.5 16v-6M20 16V5" /></>,
  route: <><circle cx="6" cy="18" r="2.2" /><circle cx="18" cy="6" r="2.2" /><path d="M8.2 18H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.8" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  gift: <><rect x="3.5" y="8.5" width="17" height="12" rx="2" /><path d="M2.8 8.5h18.4M12 8.5v12M12 8.5c-1.6-4.2-6.5-4.6-6.5-1.6 0 1.6 2.6 1.6 6.5 1.6zM12 8.5c1.6-4.2 6.5-4.6 6.5-1.6 0 1.6-2.6 1.6-6.5 1.6z" /></>,
  camera: <><path d="M4 8.5a2 2 0 0 1 2-2h2.2l1.4-2h4.8l1.4 2H18a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="3.6" /></>,
  cal: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  jar: <><path d="M7 4.5h10M8 4.5v2.5c-2 1-3 2.6-3 4.8V18a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 18v-6.2c0-2.2-1-3.8-3-4.8V4.5" /><path d="M12 10.5v6M10 12.2c0-.9.9-1.5 2-1.5s2 .5 2 1.3c0 1.9-4 1-4 3 0 .8.9 1.3 2 1.3s2-.6 2-1.5" /></>,
  bolt: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />,
};
export const Icon: React.FC<{ name: keyof typeof ICONS | string; s?: number; color?: string; w?: number; style?: React.CSSProperties }> = ({ name, s = 40, color = "currentColor", w = 2, style }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, ...style }}>{ICONS[name]}</svg>
);

/* ---------------- Luna (nach der Figur auf lunaxora.de) ---------------- */
export const Luna: React.FC<{ t: number; size?: number; blinkAt?: number[]; mood?: "happy" | "talk" | "wink"; glow?: number }> = ({ t, size = 220, blinkAt = [], mood = "happy", glow = 1 }) => {
  const blink = blinkAt.some((b) => t > b && t < b + 0.16) ? 0.12 : 1;
  const wink = mood === "wink";
  const talk = mood === "talk" ? 0.5 + 0.5 * Math.abs(Math.sin(t * 16)) : 0;
  const ant = Math.sin(t * 5) * 7;
  const bob = Math.sin(t * 3.2) * 6;
  return (
    <div style={{ width: size, height: size * 1.22, position: "relative", transform: `translateY(${bob}px)` }}>
      <div style={{ position: "absolute", left: -size * 0.35, top: size * 0.05, width: size * 1.7, height: size * 1.7, borderRadius: "50%",
        background: `radial-gradient(circle, rgba(${G.rgb},${0.32 * glow}) 0%, rgba(${G.rgb},0) 62%)`, opacity: 0.85 + 0.15 * Math.sin(t * 4) }} />
      <svg width={size} height={size * 1.22} viewBox="-110 -150 220 268" style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <defs>
          <radialGradient id="lunaBody" cx="0.38" cy="0.3" r="0.8">
            <stop offset="0" stopColor="#1d4a39" />
            <stop offset="0.55" stopColor="#0b2219" />
            <stop offset="1" stopColor="#04100b" />
          </radialGradient>
          <filter id="lunaGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
        </defs>
        <ellipse cx="0" cy="112" rx="70" ry="10" fill="rgba(0,0,0,0.55)" />
        <g transform={`rotate(${ant} 0 -96)`}>
          <line x1="0" y1="-96" x2="0" y2="-124" stroke={G.mint} strokeWidth="6" strokeLinecap="round" />
          <circle cx="0" cy="-132" r="11" fill={G.mint} filter="url(#lunaGlow)" />
          <circle cx="0" cy="-132" r="9" fill={G.hot} />
        </g>
        <circle cx="0" cy="0" r="98" fill="url(#lunaBody)" />
        <circle cx="0" cy="0" r="98" fill="none" stroke={G.mint} strokeWidth="7" filter="url(#lunaGlow)" opacity={0.9} />
        <circle cx="0" cy="0" r="98" fill="none" stroke={G.mintText} strokeWidth="3.5" />
        <path d="M -62 -52 A 80 80 0 0 1 -18 -84" fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="7" strokeLinecap="round" />
        <g transform={`translate(-30 -8) scale(1 ${blink})`}><rect x="-9" y="-19" width="18" height="38" rx="9" fill={G.hot} /><circle cx="-2" cy="-9" r="4" fill="#fff" /></g>
        {wink ? (
          <path d="M 18 -6 Q 30 -16 42 -6" fill="none" stroke={G.hot} strokeWidth="7" strokeLinecap="round" />
        ) : (
          <g transform={`translate(30 -8) scale(1 ${blink})`}><rect x="-9" y="-19" width="18" height="38" rx="9" fill={G.hot} /><circle cx="-2" cy="-9" r="4" fill="#fff" /></g>
        )}
        <ellipse cx="-58" cy="22" rx="14" ry="8" fill={G.mint} opacity="0.28" />
        <ellipse cx="58" cy="22" rx="14" ry="8" fill={G.mint} opacity="0.28" />
        {talk > 0 ? (
          <ellipse cx="0" cy="34" rx={12} ry={4 + 9 * talk} fill={G.hot} opacity={0.95} />
        ) : (
          <path d="M -20 28 Q 0 46 20 28" fill="none" stroke={G.hot} strokeWidth="7" strokeLinecap="round" />
        )}
      </svg>
    </div>
  );
};

/* Fingertipp mit Welle */
export const Tap: React.FC<{ t: number; at: number; x: number; y: number; from?: [number, number] }> = ({ t, at, x, y, from = [x + 160, y + 220] }) => {
  const move = ease(t, at - 0.45, at - 0.05);
  const vis = clamp((t - (at - 0.5)) / 0.12) * (1 - clamp((t - (at + 0.2)) / 0.15));
  if (vis <= 0) return null;
  const cx = from[0] + (x - from[0]) * move;
  const cy = from[1] + (y - from[1]) * move;
  const press = t > at && t < at + 0.14 ? 0.82 : 1;
  const ring = clamp((t - at) / 0.32);
  return (
    <div style={{ position: "absolute", left: cx, top: cy, width: 0, height: 0, opacity: vis, zIndex: 50 }}>
      {t > at && <div style={{ position: "absolute", left: -20 - ring * 50, top: -20 - ring * 50, width: 40 + ring * 100, height: 40 + ring * 100, borderRadius: 999, border: `3px solid rgba(255,255,255,${0.7 * (1 - ring)})` }} />}
      <div style={{ position: "absolute", left: -30, top: -30, width: 60, height: 60, borderRadius: 999, background: "rgba(255,255,255,0.85)", boxShadow: "0 8px 30px rgba(0,0,0,0.5)", transform: `scale(${press})`, border: "3px solid rgba(255,255,255,0.4)" }} />
    </div>
  );
};

/* App-Leiste unten: zeigt, in welchem Bereich wir gerade sind */
export const DOCK = [
  { k: "luna", label: "Luna", icon: "luna" },
  { k: "social", label: "Social", icon: "social" },
  { k: "kunden", label: "Kunden", icon: "users" },
  { k: "finanzen", label: "Finanzen", icon: "chart" },
  { k: "fahrplan", label: "Fahrplan", icon: "route" },
];
export const Dock: React.FC<{ pos: number; opacity: number; y?: number }> = ({ pos, opacity, y = 1336 }) => {
  const w = 880, cell = w / DOCK.length;
  return (
    <div style={{ position: "absolute", left: (1080 - w) / 2, top: y, opacity, transform: `translateY(${(1 - opacity) * 60}px)` }}>
      <Glass w={w} h={124} r={62} style={{ display: "flex", alignItems: "center" }}>
        <div style={{ position: "absolute", left: 10 + pos * cell, top: 10, width: cell - 20, height: 104, borderRadius: 52, background: `rgba(${G.rgb},0.16)`, border: `1.5px solid rgba(${G.rgb},0.45)`, boxShadow: `0 0 30px rgba(${G.rgb},0.25)` }} />
        {DOCK.map((d, i) => {
          const on = clamp(1 - Math.abs(pos - i));
          return (
            <div key={d.k} style={{ width: cell, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, position: "relative" }}>
              <Icon name={d.icon} s={38} color={on > 0.5 ? G.mint : "rgba(255,255,255,0.5)"} w={2.1} />
              <div style={{ fontFamily: font, fontSize: 21, fontWeight: 700, color: on > 0.5 ? G.mintText : "rgba(255,255,255,0.45)" }}>{d.label}</div>
            </div>
          );
        })}
      </Glass>
    </div>
  );
};

export const Logo: React.FC<{ w: number; reveal?: number; glow?: number }> = ({ w, reveal = 1, glow = 0.6 }) => (
  <div style={{ width: w, height: (w * 58) / 641, position: "relative", clipPath: `inset(-40% ${(1 - reveal) * 100}% -40% 0)` }}>
    <Img src={staticFile("lunaxora/logo.png")} style={{ width: w, height: "auto", filter: `drop-shadow(0 0 ${18 * glow}px rgba(${G.rgb},${0.8 * glow}))` }} />
  </div>
);

export const Thumb: React.FC<{ src: string; s: number; r?: number }> = ({ src, s, r = 24 }) => (
  <Img src={staticFile(src)} style={{ width: s, height: s, borderRadius: r, objectFit: "cover", display: "block" }} />
);
