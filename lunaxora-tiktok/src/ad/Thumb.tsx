import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { font, G, Icon, Logo } from "../garden/ui";

/* YouTube-Thumbnail (1280×720) und Shorts-Titelbild (1080×1920) für die Werbung v3.
   Bild: die KI-generierte Handwerkerin aus dem Hook (gekennzeichnet), Botschaft: „Deine nächsten Schritte.“ */
const STEPS = [
  { n: "Angebot Brandt nachfassen", done: true },
  { n: "Kaya an 390 € erinnern", done: false, next: true },
  { n: "Post für Freitag planen", done: false },
];
const StepsCard: React.FC<{ w: number; s: number }> = ({ w, s }) => (
  <div style={{ width: w, padding: `${22 * s}px ${24 * s}px`, borderRadius: 28 * s, fontFamily: font, color: "#fff",
    background: "linear-gradient(180deg, rgba(22,30,27,0.94), rgba(9,13,12,0.94))", border: `${2 * s}px solid rgba(${G.rgb},0.55)`,
    boxShadow: `0 ${24 * s}px ${60 * s}px rgba(0,0,0,0.6), 0 0 ${50 * s}px rgba(${G.rgb},0.35)` }}>
    <div style={{ fontSize: 26 * s, fontWeight: 800, marginBottom: 14 * s }}>Heute zu tun</div>
    {STEPS.map((st, i) => (
      <div key={st.n} style={{ display: "flex", alignItems: "center", gap: 14 * s, padding: `${9 * s}px 0`, borderTop: i ? `${1.5 * s}px solid rgba(255,255,255,0.08)` : "none" }}>
        <div style={{ width: 40 * s, height: 40 * s, borderRadius: 99, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
          background: st.done ? G.mint : "#101614", border: `${2.5 * s}px solid ${st.done ? G.hot : st.next ? G.mint : `rgba(${G.rgb},0.4)`}`,
          boxShadow: st.next ? `0 0 ${18 * s}px rgba(${G.rgb},0.8)` : "none" }}>
          {st.done ? <Icon name="check" s={24 * s} color="#03120b" w={3.4} /> : <span style={{ fontSize: 20 * s, fontWeight: 900, color: G.mintText }}>{i + 1}</span>}
        </div>
        <span style={{ fontSize: 22 * s, fontWeight: 700, color: st.done || st.next ? "#fff" : "rgba(255,255,255,0.6)", whiteSpace: "nowrap" }}>{st.n}</span>
      </div>
    ))}
  </div>
);

/* Luna wie in der App und im Original-Video: dunkle Kugel mit dünnem Mint-Rand, große weiße Augen mit Pupillen,
   rosa Wangen, kleines weißes Lächeln, Antenne mit Kugel, Glanzfleck oben links. */
export const LunaOrig: React.FC<{ size: number }> = ({ size }) => (
  <div style={{ width: size, height: (size * 280) / 230, position: "relative" }}>
    <div style={{ position: "absolute", left: -size * 0.3, top: size * 0.12, width: size * 1.6, height: size * 1.6, borderRadius: "50%",
      background: `radial-gradient(circle, rgba(${G.rgb},0.38) 0%, rgba(${G.rgb},0.12) 40%, rgba(${G.rgb},0) 65%)` }} />
    <svg width={size} height={(size * 280) / 230} viewBox="-115 -160 230 280" style={{ position: "absolute", inset: 0, overflow: "visible" }}>
      <defs>
        <radialGradient id="lunaO" cx="0.36" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#173a2d" />
          <stop offset="0.55" stopColor="#0a2018" />
          <stop offset="1" stopColor="#040c09" />
        </radialGradient>
        <filter id="lunaOg" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" /></filter>
      </defs>
      <line x1="0" y1="-99" x2="0" y2="-128" stroke={G.mint} strokeWidth="8" strokeLinecap="round" />
      <circle cx="0" cy="-138" r="13" fill={G.mint} filter="url(#lunaOg)" opacity="0.8" />
      <circle cx="0" cy="-138" r="11" fill={G.mint} />
      <circle cx="0" cy="0" r="100" fill="url(#lunaO)" />
      <circle cx="0" cy="0" r="100" fill="none" stroke={G.mint} strokeWidth="8" filter="url(#lunaOg)" opacity="0.75" />
      <circle cx="0" cy="0" r="100" fill="none" stroke={G.mint} strokeWidth="3.6" />
      <ellipse cx="-36" cy="-62" rx="25" ry="11" fill="rgba(255,255,255,0.12)" />
      {[-31, 31].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="-25" rx="18.5" ry="21.5" fill="#F4F7F5" />
          <circle cx={x - 2.5} cy="-27.5" r="9" fill="#06100c" />
          <circle cx={x - 5.5} cy="-31" r="2.8" fill="#fff" />
        </g>
      ))}
      <rect x="-73" y="5" width="28" height="15" rx="7.5" fill="#d06b7a" opacity="0.6" />
      <rect x="45" y="5" width="28" height="15" rx="7.5" fill="#d06b7a" opacity="0.6" />
      <path d="M -12 17 Q 0 27 12 17" fill="none" stroke="#F4F7F5" strokeWidth="4.6" strokeLinecap="round" />
    </svg>
  </div>
);

const Headline: React.FC<{ s: number; align?: "left" | "center" }> = ({ s, align = "left" }) => (
  <div style={{ fontFamily: font, textAlign: align }}>
    <div style={{ fontSize: 30 * s, fontWeight: 800, color: G.mintText, letterSpacing: 0.5 * s, marginBottom: 6 * s }}>KI-App für Selbstständige</div>
    <div style={{ fontSize: 78 * s, fontWeight: 900, letterSpacing: -2.5 * s, color: "#fff", lineHeight: 1.0, textShadow: `0 ${4 * s}px ${24 * s}px rgba(0,0,0,0.7)` }}>Deine nächsten</div>
    <div style={{ display: "inline-block", marginTop: 10 * s, padding: `0 ${20 * s}px`, borderRadius: 20 * s, background: G.mint, boxShadow: `0 0 ${50 * s}px rgba(${G.rgb},0.6), 0 ${10 * s}px ${30 * s}px rgba(0,0,0,0.5)` }}>
      <span style={{ fontSize: 124 * s, fontWeight: 900, letterSpacing: -4 * s, color: "#04120b", lineHeight: 1.12 }}>Schritte.</span>
    </div>
  </div>
);
const KiLabel: React.FC<{ s: number }> = ({ s }) => (
  <div style={{ padding: `${4 * s}px ${10 * s}px`, borderRadius: 8 * s, background: "rgba(0,0,0,0.55)", fontFamily: font, fontSize: 15 * s, fontWeight: 600, color: "rgba(255,255,255,0.75)" }}>Bild: KI-generiert</div>
);

/* 16:9 – YouTube-Thumbnail */
export const ThumbYT: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    {/* 4K-Original (4096×3072), gleiche Lage wie das frühere Videostandbild */}
    <Img src={staticFile("ad/frau_4k.png")} style={{ position: "absolute", left: 40.67, top: -192, width: 1791.3, height: 1343.5, filter: "saturate(1.08) contrast(1.05)" }} />
    <AbsoluteFill style={{ background: "linear-gradient(90deg, #040706 0%, #040706 53%, rgba(4,7,6,0.88) 58%, rgba(4,7,6,0.2) 69%, rgba(4,7,6,0) 77%)" }} />
    <AbsoluteFill style={{ background: `radial-gradient(ellipse at 18% 60%, rgba(${G.rgb},0.22) 0%, rgba(${G.rgb},0) 45%)` }} />
    <div style={{ position: "absolute", left: 56, top: 58 }}><Logo w={250} glow={0.4} /></div>
    <div style={{ position: "absolute", left: 50, top: 168 }}><Headline s={1} /></div>
    <div style={{ position: "absolute", left: 600, top: 438, transform: "rotate(-3deg)" }}><StepsCard w={430} s={0.95} /></div>
    <div style={{ position: "absolute", left: 1000, top: 345 }}><LunaOrig size={120} /></div>
    <div style={{ position: "absolute", right: 14, top: 14 }}><KiLabel s={1} /></div>
  </AbsoluteFill>
);

/* 9:16 – Titelbild für Shorts */
export const ThumbShorts: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <Img src={staticFile("ad/frau_4k.png")} style={{ position: "absolute", left: -1274.4, top: -388.8, width: 3627.4, height: 2720.5, filter: "saturate(1.08) contrast(1.05)" }} />
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(4,7,6,0.6) 0%, rgba(4,7,6,0) 13%, rgba(4,7,6,0) 38%, rgba(4,7,6,0.9) 50%, #040706 58%, #040706 100%)" }} />
    <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 72%, rgba(${G.rgb},0.22) 0%, rgba(${G.rgb},0) 50%)` }} />
    <div style={{ position: "absolute", left: 0, right: 0, top: 96, display: "flex", justifyContent: "center" }}><Logo w={300} glow={0.5} /></div>
    <div style={{ position: "absolute", left: 0, right: 0, top: 930, display: "flex", justifyContent: "center" }}><Headline s={1.35} align="center" /></div>
    <div style={{ position: "absolute", left: 110, top: 1420, transform: "rotate(-2deg)" }}><StepsCard w={760} s={1.6} /></div>
    <div style={{ position: "absolute", left: 800, top: 1340 }}><LunaOrig size={160} /></div>
    <div style={{ position: "absolute", right: 22, top: 22 }}><KiLabel s={1.5} /></div>
  </AbsoluteFill>
);
