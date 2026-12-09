import React from "react";
import { AbsoluteFill, Img, random, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import { Badge, clamp, ease, easeIn, font, FPS, G, Icon, Logo, Ribbons, sp } from "./ui";

/* Lunaxora-Animation v2: kürzer, 3D, ohne Luna.
   „Kunden, Social Media, Finanzen, Termine? Alles wird maximal geplant – und du kannst es pushen.“ */
const SCENES = [
  { id: "kunden", d: 1.6 },
  { id: "social", d: 1.6 },
  { id: "finanzen", d: 1.6 },
  { id: "termine", d: 1.7 },
  { id: "geplant", d: 1.8 },
  { id: "pushen", d: 1.8 },
  { id: "end", d: 3.8 },
];
let acc = 0;
export const SC2 = SCENES.map((s) => {
  const start = acc;
  acc += s.d;
  return { ...s, start };
});
export const SHOW2_FRAMES = Math.ceil(acc * FPS);

type SP = { lt: number; d: number };
const EXTRUDE = (c: string, n = 7, step = 2) => Array.from({ length: n }, (_, i) => `0 ${(i + 1) * step}px 0 ${c}`).join(", ");
const DEEP = "0 40px 80px rgba(0,0,0,0.65)";

/* ---------------- 3D-Bühne ---------------- */
const Stage: React.FC<{ t: number; boost: number; ribbons: number }> = ({ t, boost, ribbons }) => {
  const frame = useCurrentFrame();
  const off = (t * 140 + boost) % 120;
  return (
    <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
      <div style={{ position: "absolute", left: -300, right: -300, top: 760, height: 700, background: `radial-gradient(ellipse at 50% 30%, rgba(${G.rgb},0.33) 0%, rgba(${G.rgb},0.09) 35%, rgba(0,0,0,0) 70%)` }} />
      <div style={{ position: "absolute", left: "50%", top: 1060, width: 3600, height: 2600, marginLeft: -1800, transformOrigin: "50% 0%",
        transform: `perspective(700px) rotateX(76deg) translateY(${off}px)`,
        backgroundImage: `linear-gradient(rgba(${G.rgb},0.42) 3px, transparent 3px), linear-gradient(90deg, rgba(${G.rgb},0.42) 3px, transparent 3px)`, backgroundSize: "120px 120px",
        WebkitMaskImage: "linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 6%, rgba(0,0,0,0.0) 55%)", maskImage: "linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 6%, rgba(0,0,0,0) 55%)" }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 1056, height: 4, background: `linear-gradient(90deg, rgba(${G.rgb},0), ${G.mintText}, rgba(${G.rgb},0))`, boxShadow: `0 0 30px ${G.mint}`, opacity: 0.8 }} />
      <Ribbons t={t} opacity={ribbons} />
      {Array.from({ length: 40 }, (_, i) => {
        const x = random(`px${i}`) * 1080, y0 = random(`py${i}`) * 1920, sp2 = 20 + random(`pv${i}`) * 60;
        const y = ((y0 - t * sp2 - boost * 0.5) % 1960 + 1960) % 1960 - 20;
        return <div key={i} style={{ position: "absolute", left: x, top: y, width: 4, height: 4 + (boost > 1 ? 10 : 0), borderRadius: 4, background: i % 3 ? "#fff" : G.mintText, opacity: 0.25 + 0.35 * Math.sin(t * 3 + i) ** 2 }} />;
      })}
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0, opacity: 0.08, mixBlendMode: "screen" }}>
        <filter id="g2"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={Math.floor(frame / 2) % 50} /><feColorMatrix type="saturate" values="0" /></filter>
        <rect width="100%" height="100%" filter="url(#g2)" />
      </svg>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 50%, rgba(0,0,0,0.7) 100%)" }} />
    </AbsoluteFill>
  );
};

/* Szene fliegt aus der Tiefe rein und am Ende an der Kamera vorbei */
const Fly: React.FC<{ lt: number; d: number; children: React.ReactNode; noOut?: boolean }> = ({ lt, d, children, noOut }) => {
  const i = ease(lt, -0.06, 0.45);
  const o = noOut ? 0 : easeIn(lt, d - 0.28, d - 0.02);
  const z = -1100 * (1 - i) + 700 * o;
  const blur = (1 - i) * 12 + o * 16;
  return (
    <AbsoluteFill style={{ perspective: 1200, perspectiveOrigin: "50% 50%" }}>
      <AbsoluteFill style={{ transform: `translateZ(${z}px) rotateX(${(1 - i) * 12}deg)`, opacity: clamp(i * 1.7) * (1 - o), filter: blur > 0.3 ? `blur(${blur}px)` : undefined }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

/* Riesige Überschrift, Wörter klappen in 3D auf; ==Wort== bekommt die Mint-Box */
const Head: React.FC<{ lt: number; d: number; lines: string[]; size: number; y: number; at?: number }> = ({ lt, d, lines, size, y, at = 0.05 }) => {
  let k = 0;
  const out = easeIn(lt, d - 0.25, d);
  return (
    <div style={{ position: "absolute", top: y, left: 40, right: 40, textAlign: "center", fontFamily: font, perspective: 900, transform: `translateY(${-out * 140}px) scale(${1 + out * 0.15})`, opacity: 1 - out, filter: out > 0.01 ? `blur(${out * 14}px)` : undefined }}>
      {lines.map((ln, li) => (
        <div key={li} style={{ fontSize: size, fontWeight: 900, letterSpacing: -size * 0.045, lineHeight: 1.02, color: "#fff", whiteSpace: "nowrap" }}>
          {[...ln.matchAll(/==(.+?)==(\S*)|(\S+)/g)].map((m, wi) => {
            const hl = m[1] !== undefined;
            const word = hl ? m[1] : m[3];
            const tail = hl ? m[2] : "";
            const a = at + k++ * 0.07;
            const p = sp(lt, a, 12, 200, 0.8);
            const q = ease(lt, a, a + 0.3);
            const fill = ease(lt, a + 0.12, a + 0.42);
            return (
              <span key={wi} style={{ display: "inline-block", marginRight: size * 0.22, transformOrigin: "50% 100%", opacity: clamp(q * 1.6),
                transform: `rotateX(${(1 - p) * -88}deg) translateZ(${(1 - p) * 120}px) translateY(${Math.sin(lt * 3 + wi) * 4}px)`, backfaceVisibility: "hidden", filter: q < 0.995 ? `blur(${(1 - q) * 10}px)` : undefined,
                textShadow: `0 10px 40px rgba(0,0,0,0.6), 0 0 ${hl ? 0 : 30}px rgba(${G.rgb},0.25)` }}>
                {hl ? (
                  <span style={{ position: "relative", display: "inline-block", padding: `0 ${size * 0.13}px`, color: fill > 0.5 ? "#03120b" : "#fff" }}>
                    <span style={{ position: "absolute", inset: `${size * 0.05}px 0 ${size * 0.01}px 0`, borderRadius: size * 0.16, background: G.mint, transformOrigin: "left center", transform: `scaleX(${fill})`, boxShadow: `0 0 ${50 * fill}px rgba(${G.rgb},0.6)` }} />
                    <span style={{ position: "relative" }}>{word}</span>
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

const Tile: React.FC<{ w: number; h: number; r?: number; glow?: number; style?: React.CSSProperties; children?: React.ReactNode; edge?: string }> = ({ w, h, r = 30, glow = 0, style, children, edge = "#0a2219" }) => (
  <div style={{ width: w, height: h, borderRadius: r, position: "relative", fontFamily: font, color: "#fff",
    background: "linear-gradient(180deg, #1b2a25 0%, #0d1513 100%)", border: `2px solid rgba(${G.rgb},0.35)`,
    boxShadow: `${EXTRUDE(edge)}, ${DEEP}, 0 0 ${70 * glow}px rgba(${G.rgb},${0.45 * glow}), inset 0 2px 0 rgba(255,255,255,0.08)`, ...style }}>{children}</div>
);
const Check: React.FC<{ p: number; s?: number }> = ({ p, s = 64 }) => (
  <div style={{ width: s, height: s, borderRadius: 99, background: G.mint, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${p})`, boxShadow: `0 0 30px rgba(${G.rgb},0.8), ${EXTRUDE("#11704a", 4, 2)}` }}>
    <Icon name="check" s={s * 0.62} color="#03120b" w={3.2} />
  </div>
);

/* ---------------- 1. Kunden: Karten kreisen auf einer Umlaufbahn ---------------- */
const CUST = [
  { i: "FW", n: "Familie Weber", s: "Hecke + Grünschnitt" },
  { i: "GG", n: "Grün & Gut", s: "Rasenpflege" },
  { i: "MK", n: "Mehmet Kaya", s: "Kaya Haustechnik" },
  { i: "SN", n: "Sophie Neumann", s: "Studio Nord" },
  { i: "LB", n: "Lea Brandt", s: "Fotostudio Brandt" },
  { i: "JW", n: "Jonas Weber", s: "Weber Tischlerei" },
];
const Kunden: React.FC<SP> = ({ lt, d }) => {
  const open = sp(lt, 0.08, 13, 110);
  const spin = 30 + lt * 70 + (1 - open) * -120;
  const cx = 520, cy = 1010, rx = 300 * open, ry = 230 * open;
  const tiles = CUST.map((c, i) => {
    const th = ((spin + i * 60) * Math.PI) / 180;
    const depth = (Math.sin(th) + 1) / 2;
    return { c, i, x: cx + rx * Math.cos(th), y: cy + ry * Math.sin(th), depth };
  }).sort((a, b) => a.depth - b.depth);
  const core = sp(lt, 0.15, 10, 180);
  return (
    <>
      <Fly lt={lt} d={d}>
        <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
          <ellipse cx={cx} cy={cy} rx={rx + 10} ry={ry + 6} fill="none" stroke={G.mint} strokeWidth={4} opacity={0.7} style={{ filter: `drop-shadow(0 0 12px ${G.mint})` }} />
          <circle cx={cx + (rx + 10) * Math.cos(lt * 4)} cy={cy + (ry + 6) * Math.sin(lt * 4)} r={10} fill={G.hot} style={{ filter: `drop-shadow(0 0 14px ${G.mint})` }} />
        </svg>
        {tiles.filter((x) => x.depth < 0.5).map(({ c, i, x, y, depth }) => <CustTile key={c.i} c={c} x={x} y={y} depth={depth} p={sp(lt, 0.05 + i * 0.05, 14, 160)} />)}
        <div style={{ position: "absolute", left: cx - 130, top: cy - 150, width: 260, height: 260, borderRadius: 999, transform: `scale(${core})`,
          background: `radial-gradient(circle at 40% 35%, #2a6b52 0%, #0c2a1f 60%, #061510 100%)`, border: `4px solid ${G.mint}`, boxShadow: `0 0 80px rgba(${G.rgb},0.6), ${EXTRUDE("#062016", 8, 3)}`,
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <Icon name="users" s={110} color={G.hot} w={1.8} />
          <span style={{ fontFamily: font, fontWeight: 800, fontSize: 28, color: G.mintText }}>Kundenakte</span>
        </div>
        {tiles.filter((x) => x.depth >= 0.5).map(({ c, i, x, y, depth }) => <CustTile key={c.i} c={c} x={x} y={y} depth={depth} p={sp(lt, 0.05 + i * 0.05, 14, 160)} />)}
      </Fly>
      <Head lt={lt} d={d} lines={["Kunden,"]} size={170} y={250} />
    </>
  );
};
const CustTile: React.FC<{ c: (typeof CUST)[number]; x: number; y: number; depth: number; p: number }> = ({ c, x, y, depth, p }) => {
  const sc = (0.78 + 0.25 * depth) * p;
  return (
    <div style={{ position: "absolute", left: x - 140, top: y - 52, transform: `scale(${sc})`, opacity: (0.45 + 0.55 * depth) * clamp(p * 1.5), filter: depth < 0.35 ? `blur(${(0.35 - depth) * 8}px)` : undefined }}>
      <Tile w={280} h={104} r={26} glow={depth > 0.8 ? 0.5 : 0}>
        <div style={{ position: "absolute", left: 16, top: 20, width: 62, height: 62, borderRadius: 99, background: depth > 0.8 ? G.mint : `rgba(${G.rgb},0.18)`, color: depth > 0.8 ? "#03120b" : G.mintText, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 24 }}>{c.i}</div>
        <div style={{ position: "absolute", left: 90, top: 22, right: 8 }}>
          <div style={{ fontSize: 24, fontWeight: 800, whiteSpace: "nowrap" }}>{c.n}</div>
          <div style={{ fontSize: 18, color: "rgba(255,255,255,0.6)", whiteSpace: "nowrap" }}>{c.s}</div>
        </div>
      </Tile>
    </div>
  );
};

/* ---------------- 2. Social Media: Post-Karten fächern auf, Stempel „Eingeplant“ ---------------- */
const POSTS = [
  { img: "garden/card_haenger.jpg", p: "Instagram", t: "Mo 18:00" },
  { img: "garden/card_tom.jpg", p: "TikTok", t: "Di 17:30" },
  { img: "garden/card_hecke.jpg", p: "TikTok", t: "Fr 18:00" },
  { img: "garden/card_lasur.jpg", p: "Instagram", t: "Sa 12:00" },
  { img: "garden/card_rasen.jpg", p: "TikTok", t: "So 19:00" },
];
const Social: React.FC<SP> = ({ lt, d }) => {
  const fan = sp(lt, 0.12, 13, 130);
  const lift = sp(lt, 0.55, 12, 170);
  const stamp = lt > 0.78 ? ease(lt, 0.78, 0.92) : 0;
  return (
    <>
      <Fly lt={lt} d={d}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 690, height: 700, perspective: 1600 }}>
          <div style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", transform: `rotateX(${14 - lift * 6}deg) rotateY(${Math.sin(lt * 1.6) * 8}deg)` }}>
            {POSTS.map((po, i) => {
              const o = i - 2;
              const c = o === 0;
              const ang = o * 12 * fan;
              const x = 540 - 135 + o * 138 * fan;
              const y = 60 + Math.abs(o) * 34 * fan - (c ? lift * 70 : 0);
              const z = c ? lift * 120 : -Math.abs(o) * 30;
              return (
                <div key={i} style={{ position: "absolute", left: x, top: y, transform: `translateZ(${z}px) rotate(${ang}deg) scale(${c ? 1 + lift * 0.12 : 1})`, transformOrigin: "50% 120%", zIndex: 10 - Math.abs(o) }}>
                  <Tile w={270} h={430} r={30} glow={c ? lift : 0} edge={c ? "#11704a" : "#0a2219"}>
                    <Img src={staticFile(po.img)} style={{ position: "absolute", left: 10, top: 10, width: 250, height: 300, borderRadius: 22, objectFit: "cover" }} />
                    <div style={{ position: "absolute", left: 18, bottom: 22, right: 18, fontFamily: font }}>
                      <div style={{ fontSize: 26, fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}><Icon name="social" s={28} color={G.mintText} />{po.p}</div>
                      <div style={{ fontSize: 22, color: "rgba(255,255,255,0.6)", marginTop: 4 }}>{po.t}</div>
                    </div>
                    {c && stamp > 0 && (
                      <div style={{ position: "absolute", left: 18, top: 120, transform: `rotate(-14deg) scale(${2.6 - 1.6 * stamp})`, opacity: clamp(stamp * 2), padding: "10px 22px", borderRadius: 16,
                        border: `5px solid ${G.mint}`, color: G.mint, fontFamily: font, fontWeight: 900, fontSize: 36, letterSpacing: 1, background: "rgba(3,18,11,0.75)", boxShadow: `0 0 40px rgba(${G.rgb},0.7)` }}>✓ EINGEPLANT</div>
                    )}
                  </Tile>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ position: "absolute", top: 1300, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 18 }}>
          {["TikTok", "Instagram"].map((n, i) => {
            const p = sp(lt, 0.95 + i * 0.12, 11, 220);
            return <div key={n} style={{ transform: `scale(${p})` }}><Badge tone="solid" size={28}>✓ {n}</Badge></div>;
          })}
        </div>
      </Fly>
      <Head lt={lt} d={d} lines={["Social Media,"]} size={136} y={260} />
    </>
  );
};

/* ---------------- 3. Finanzen: Münzen stapeln sich, 3D-Balken wachsen ---------------- */
const Coin: React.FC<{ x: number; y: number; o: number }> = ({ x, y, o }) => (
  <div style={{ position: "absolute", left: x, top: y, width: 230, height: 74, borderRadius: "50%", opacity: o,
    background: "radial-gradient(ellipse at 40% 35%, #FFF3B0 0%, #F7C948 35%, #D99A1E 75%, #A86E0C 100%)",
    boxShadow: `${EXTRUDE("#8A5A0A", 9, 2)}, 0 22px 30px rgba(0,0,0,0.45), inset 0 0 0 6px rgba(255,236,160,0.55)` }}>
    <div style={{ position: "absolute", inset: 16, borderRadius: "50%", border: "3px solid rgba(160,105,10,0.55)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font, fontWeight: 900, fontSize: 30, color: "rgba(120,75,5,0.75)" }}>€</div>
  </div>
);
const Bar3D: React.FC<{ x: number; base: number; h: number; hot?: boolean }> = ({ x, base, h, hot }) => {
  const w = 74, dpt = 34;
  const front = hot ? `linear-gradient(180deg, ${G.mintText}, ${G.mint})` : "linear-gradient(180deg, #3b4a45, #222c29)";
  return (
    <div style={{ position: "absolute", left: x, top: base - h }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: w, height: h, background: front, boxShadow: hot ? `0 0 40px rgba(${G.rgb},0.6)` : "none" }} />
      <div style={{ position: "absolute", left: 0, top: -dpt, width: w, height: dpt, background: hot ? G.hot : "#56665f", transform: "skewX(-45deg)", transformOrigin: "0 100%" }} />
      <div style={{ position: "absolute", left: w, top: -dpt, width: dpt, height: h, background: hot ? "#1aa874" : "#151c1a", transform: "skewY(-45deg)", transformOrigin: "0 100%" }} />
    </div>
  );
};
const Finanzen: React.FC<SP> = ({ lt, d }) => {
  const N = 11;
  const amount = Math.round(2460 * ease(lt, 0.2, 1.15));
  return (
    <>
      <Fly lt={lt} d={d}>
        <div style={{ position: "absolute", top: 560, left: 0, right: 0, textAlign: "center", fontFamily: font }}>
          <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: 4, color: "rgba(255,255,255,0.6)" }}>UMSATZ · NOVEMBER</div>
          <div style={{ fontSize: 130, fontWeight: 900, letterSpacing: -6, color: G.mintText, textShadow: `0 0 50px rgba(${G.rgb},0.55)`, lineHeight: 1.05 }}>{amount.toLocaleString("de-DE")} €</div>
        </div>
        {Array.from({ length: N }, (_, i) => {
          const at = 0.12 + i * 0.075;
          const p = lt < at ? 0 : ease(lt, at, at + 0.16, (x) => 1 - (1 - x) * (1 - x));
          const bounce = lt > at + 0.16 ? Math.exp(-(lt - at - 0.16) * 18) * Math.sin((lt - at - 0.16) * 40) * 6 : 0;
          const y = 1290 - i * 19 - (1 - p) * 700 + bounce;
          return p > 0 ? <Coin key={i} x={115 + Math.sin(i * 2.1) * 6} y={y} o={clamp(p * 3)} /> : null;
        })}
        {[0.34, 0.48, 0.6, 0.55, 0.78, 1].map((h, i) => {
          const g = sp(lt, 0.2 + i * 0.08, 13, 150);
          return <Bar3D key={i} x={380 + i * 86} base={1350} h={360 * h * g} hot={i === 5} />;
        })}
        <div style={{ position: "absolute", top: 1400, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 24 }}>
          {[["jar", "Steuer-Topf"], ["camera", "Belege"], ["chart", "Gewinn"]].map(([ic, n], i) => {
            const p = sp(lt, 0.62 + i * 0.1, 17, 200);
            return <div key={n} style={{ transform: `scale(${p})` }}><Badge size={26}><Icon name={ic} s={30} color={G.mintText} />{n} ✓</Badge></div>;
          })}
        </div>
      </Fly>
      <Head lt={lt} d={d} lines={["Finanzen,"]} size={170} y={250} />
    </>
  );
};

/* ---------------- 4. Termine: schwebender Kalender, Termine fallen drauf ---------------- */
const APPTS = [
  { c: 0, r: 0, t: "9:00", n: "Hecke", at: 0.32 },
  { c: 2, r: 1, t: "11:00", n: "Rasen", at: 0.42 },
  { c: 4, r: 0, t: "8:30", n: "Schnitt", at: 0.52 },
  { c: 1, r: 2, t: "14:00", n: "Angebot", at: 0.62 },
  { c: 3, r: 1, t: "10:00", n: "Lasur", at: 0.72 },
  { c: 4, r: 2, t: "16:00", n: "Rückruf", at: 0.82 },
];
const Termine: React.FC<SP> = ({ lt, d }) => {
  const inn = sp(lt, 0.0, 14, 110);
  const cw = 132, ch = 118, gx = 40, gy = 110;
  return (
    <>
      <Fly lt={lt} d={d}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 640, height: 800, perspective: 1500 }}>
          <div style={{ position: "absolute", left: 540 - 380, top: 40, width: 760, height: 560, transformStyle: "preserve-3d",
            transform: `rotateX(${38 + (1 - inn) * 30}deg) rotateZ(${-8 - (1 - inn) * 30 + Math.sin(lt * 1.4) * 2}deg) scale(${0.8 + 0.2 * inn})` }}>
            <div style={{ position: "absolute", inset: 0, borderRadius: 40, background: "linear-gradient(180deg, #1b2a25, #0c1412)", border: `3px solid rgba(${G.rgb},0.5)`,
              boxShadow: `${EXTRUDE("#0a2219", 12, 3)}, 0 60px 120px rgba(0,0,0,0.7), 0 0 60px rgba(${G.rgb},0.25)` }} />
            {["Mo", "Di", "Mi", "Do", "Fr"].map((dname, c) => (
              <div key={dname} style={{ position: "absolute", left: gx + c * (cw + 8), top: 34, width: cw, textAlign: "center", fontFamily: font, fontSize: 30, fontWeight: 800, color: c === 4 ? G.mintText : "rgba(255,255,255,0.65)" }}>{dname}</div>
            ))}
            {Array.from({ length: 15 }, (_, k) => {
              const c = k % 5, r = Math.floor(k / 5);
              return <div key={k} style={{ position: "absolute", left: gx + c * (cw + 8), top: gy + r * (ch + 8), width: cw, height: ch, borderRadius: 18, background: "rgba(255,255,255,0.05)", border: "1.5px solid rgba(255,255,255,0.07)" }} />;
            })}
            {APPTS.map((a, i) => {
              if (lt < a.at) return null;
              const p = ease(lt, a.at, a.at + 0.18, (x) => 1 - (1 - x) * (1 - x));
              const bounce = lt > a.at + 0.18 ? Math.exp(-(lt - a.at - 0.18) * 14) * Math.sin((lt - a.at - 0.18) * 34) * 18 : 0;
              const z = (1 - p) * 420 + Math.abs(bounce);
              const hot = i === 0;
              return (
                <div key={i} style={{ position: "absolute", left: gx + a.c * (cw + 8) + 6, top: gy + a.r * (ch + 8) + 8, width: cw - 12, height: ch - 16, borderRadius: 14,
                  transform: `translateZ(${z}px)`, background: hot ? G.mint : "#E9F5EF", color: "#03120b", fontFamily: font, padding: "8px 8px", boxSizing: "border-box",
                  boxShadow: `0 ${8 + z * 0.08}px ${14 + z * 0.1}px rgba(0,0,0,${0.35 + (1 - p) * 0.2})` }}>
                  <div style={{ fontSize: 28, fontWeight: 900 }}>{a.t}</div>
                  <div style={{ fontSize: 22, fontWeight: 800, opacity: 0.85, whiteSpace: "nowrap" }}>{a.n}</div>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ position: "absolute", top: 1380, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 24 }}>
          {[["cal", "Apple- oder Google-Kalender"], ["route", "Tagesroute"]].map(([ic, n], i) => {
            const p = sp(lt, 0.78 + i * 0.12, 17, 200);
            return <div key={n} style={{ transform: `scale(${p})` }}><Badge size={26}><Icon name={ic} s={30} color={G.mintText} />{n}</Badge></div>;
          })}
        </div>
      </Fly>
      <Head lt={lt} d={d} lines={["Termine?"]} size={170} y={250} />
    </>
  );
};

/* ---------------- 5. Alles wird maximal geplant ---------------- */
const FEATS = [["users", "Kunden"], ["social", "Social Media"], ["chart", "Finanzen"], ["cal", "Termine"]] as const;
const FROM = [[-700, -500], [700, -500], [-700, 700], [700, 700]];
const Geplant: React.FC<SP> = ({ lt, d }) => {
  const ring = ease(lt, 0.35, 1.25);
  const size = 230, gap = 34, cx = 540, cy = 1060;
  const r = 370;
  const circ = 2 * Math.PI * r;
  return (
    <>
      <Fly lt={lt} d={d}>
        <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={16} />
          <circle cx={cx} cy={cy} r={r} fill="none" stroke={G.mint} strokeWidth={16} strokeLinecap="round" strokeDasharray={`${circ * ring} ${circ}`} transform={`rotate(-90 ${cx} ${cy})`}
            style={{ filter: `drop-shadow(0 0 16px ${G.mint})` }} />
        </svg>
        {FEATS.map(([ic, n], i) => {
          const p = sp(lt, 0.02 + i * 0.07, 14, 140);
          const col = i % 2, row = Math.floor(i / 2);
          const tx = cx - size - gap / 2 + col * (size + gap);
          const ty = cy - size - gap / 2 + row * (size + gap);
          const chk = sp(lt, 0.55 + i * 0.13, 10, 240);
          return (
            <div key={n} style={{ position: "absolute", left: tx + FROM[i][0] * (1 - p), top: ty + FROM[i][1] * (1 - p), transform: `rotate(${(1 - p) * (i % 2 ? 40 : -40)}deg) scale(${0.6 + 0.4 * p})`, opacity: clamp(p * 1.5) }}>
              <Tile w={size} h={size} r={44} glow={chk > 0.5 ? 0.6 : 0}>
                <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12 }}>
                  <Icon name={ic} s={92} color={chk > 0.5 ? G.mintText : "#fff"} w={1.8} />
                  <span style={{ fontSize: 28, fontWeight: 800 }}>{n}</span>
                </div>
                <div style={{ position: "absolute", right: -18, top: -18 }}><Check p={chk} /></div>
              </Tile>
            </div>
          );
        })}
        <div style={{ position: "absolute", top: cy + r + 40, left: 0, right: 0, textAlign: "center", fontFamily: font, fontSize: 40, fontWeight: 900, color: G.mintText, opacity: ease(lt, 1.1, 1.3) }}>
          {Math.round(100 * ring)} % geplant
        </div>
      </Fly>
      <Head lt={lt} d={d} lines={["Alles wird", "maximal ==geplant.=="]} size={118} y={220} />
    </>
  );
};

/* ---------------- 6. Und du kannst es pushen ---------------- */
const Pushen: React.FC<SP> = ({ lt, d }) => {
  const squeeze = ease(lt, 0.0, 0.3);
  const launch = ease(lt, 0.42, 0.95, (x) => x * x * x);
  const tileY = 1060 - launch * 1500;
  const line = ease(lt, 0.3, 1.0);
  const burst = lt > 0.42 ? ease(lt, 0.42, 1.0) : 0;
  const pts = [[110, 1430], [260, 1330], [390, 1370], [540, 1180], [680, 1220], [860, 900]];
  const path = pts.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" ");
  return (
    <>
      <Fly lt={lt} d={d}>
        <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
          <path d={path} fill="none" stroke={G.mint} strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - line} style={{ filter: `drop-shadow(0 0 16px ${G.mint})` }} />
          {line > 0.98 && <path d="M 860 900 l -70 10 M 860 900 l 10 70" stroke={G.mint} strokeWidth={14} strokeLinecap="round" style={{ filter: `drop-shadow(0 0 16px ${G.mint})` }} />}
        </svg>
        {launch > 0 && <div style={{ position: "absolute", left: 540 - 60, top: tileY + 120, width: 120, height: launch * 1400, background: `linear-gradient(180deg, rgba(${G.rgb},0.9), rgba(${G.rgb},0))`, filter: "blur(16px)" }} />}
        <div style={{ position: "absolute", left: 540 - 120, top: tileY - 120, transform: `scale(${1 - 0.25 * squeeze + 0.15 * launch}) rotate(${launch * 8}deg)` }}>
          <Tile w={240} h={240} r={50} glow={1} edge="#11704a" style={{ background: `radial-gradient(circle at 40% 30%, ${G.mintText}, ${G.mint} 55%, #13a06c)` }}>
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="arrow" s={140} color="#03120b" w={2.6} style={{ transform: "rotate(-90deg)" }} /></div>
          </Tile>
        </div>
        {burst > 0 && Array.from({ length: 22 }, (_, i) => {
          const a = (i / 22) * Math.PI * 2 + random(`ba${i}`);
          const dist = burst * (300 + random(`bd${i}`) * 260);
          return <div key={i} style={{ position: "absolute", left: 540 + Math.cos(a) * dist, top: 1060 + Math.sin(a) * dist * 0.7, width: 12, height: 12, borderRadius: 9, background: i % 2 ? G.mint : G.hot, opacity: 1 - burst, boxShadow: `0 0 16px ${G.mint}` }} />;
        })}
      </Fly>
      <Head lt={lt} d={d} lines={["Und du kannst es", "==pushen.=="]} size={124} y={230} at={0.0} />
    </>
  );
};

/* ---------------- 7. Ende: Logo + Warteliste ---------------- */
const End: React.FC<SP> = ({ lt }) => {
  const rev = ease(lt, 0.08, 0.6);
  return (
    <>
      <div style={{ position: "absolute", top: 520, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${1.15 - 0.15 * ease(lt, 0.05, 1.0)})` }}>
        <div style={{ position: "relative" }}>
          <Logo w={820} reveal={rev} glow={0.6 + 0.3 * Math.sin(lt * 3)} />
          {rev > 0 && rev < 0.999 && <div style={{ position: "absolute", top: -50, left: 820 * rev - 30, width: 60, height: 170, background: `linear-gradient(90deg, rgba(${G.rgb},0) 0%, ${G.hot} 50%, rgba(${G.rgb},0) 100%)`, filter: "blur(10px)" }} />}
        </div>
      </div>
      <div style={{ position: "absolute", top: 680, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 12 }}>
        {["Kunden", "Social Media", "Finanzen", "Termine"].map((n, i) => {
          const p = sp(lt, 0.4 + i * 0.07, 12, 220);
          return <div key={n} style={{ transform: `scale(${p})` }}><Badge size={24}>{n}</Badge></div>;
        })}
      </div>
      <div style={{ position: "absolute", top: 840, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${sp(lt, 0.7, 11, 180) * (1 + 0.025 * Math.sin(lt * 5))})` }}>
        <div style={{ padding: "30px 66px", borderRadius: 99, background: G.mint, color: "#03120b", fontFamily: font, fontSize: 66, fontWeight: 900, letterSpacing: -1.5, display: "flex", alignItems: "center", gap: 18,
          boxShadow: `0 20px 70px rgba(${G.rgb},0.6), ${EXTRUDE("#11704a", 6, 2)}` }}>
          lunaxora.de <Icon name="arrow" s={60} color="#03120b" w={2.8} />
        </div>
      </div>
      <div style={{ position: "absolute", top: 1030, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${sp(lt, 0.8, 12, 200)})` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22, padding: "20px 40px", borderRadius: 40, background: "rgba(4,12,9,0.88)", border: `2px solid rgba(${G.rgb},0.55)`, fontFamily: font, color: "#fff", boxShadow: `0 0 40px rgba(${G.rgb},0.25)` }}>
          <Icon name="gift" s={58} color={G.mintText} w={2} />
          <div>
            <div style={{ fontSize: 30, fontWeight: 700, color: "rgba(255,255,255,0.8)" }}>Die ersten 20 auf der Warteliste:</div>
            <div style={{ fontSize: 44, fontWeight: 900, color: G.mintText, letterSpacing: -1 }}>3 Monate Pro gratis</div>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", top: 1210, left: 0, right: 0, display: "flex", justifyContent: "center", opacity: ease(lt, 0.95, 1.2) }}>
        <Badge tone="dim" size={24} style={{ background: "rgba(0,0,0,0.7)" }}>Release · 1. Februar 2027</Badge>
      </div>
    </>
  );
};

const C2: Record<string, React.FC<SP>> = { kunden: Kunden, social: Social, finanzen: Finanzen, termine: Termine, geplant: Geplant, pushen: Pushen, end: End };

/* ---------------- Sounds ---------------- */
const Sfx: React.FC<{ at: number; src: string; volume?: number; rate?: number }> = ({ at, src, volume = 0.6, rate = 1 }) => (
  <Sequence from={Math.max(0, Math.round(at * FPS))} durationInFrames={FPS * 2} layout="none"><Audio src={staticFile(`sfx/${src}.wav`)} volume={volume} playbackRate={rate} /></Sequence>
);
const S = (id: string) => SC2.find((s) => s.id === id)!.start;
export const Showcase2Sfx: React.FC = () => (
  <>
    {SC2.map((s) => <Sfx key={s.id} at={Math.max(0, s.start - 0.05)} src="whoosh" volume={0.45} />)}
    {CUST.map((_, i) => <Sfx key={`c${i}`} at={S("kunden") + 0.1 + i * 0.2} src="softpop" volume={0.28} />)}
    <Sfx at={S("kunden") + 0.75} src="whip" volume={0.25} />
    <Sfx at={S("social") + 0.12} src="paper" volume={0.45} />
    <Sfx at={S("social") + 0.8} src="hit" volume={0.55} />
    <Sfx at={S("social") + 0.95} src="click" volume={0.5} />
    <Sfx at={S("social") + 1.07} src="click" volume={0.5} />
    {Array.from({ length: 11 }, (_, i) => <Sfx key={`m${i}`} at={S("finanzen") + 0.28 + i * 0.075} src="tick" volume={0.35} rate={0.9 + (i % 4) * 0.15} />)}
    <Sfx at={S("finanzen") + 1.15} src="ding" volume={0.4} />
    {APPTS.map((a, i) => <Sfx key={`t${i}`} at={S("termine") + a.at + 0.17} src="thud" volume={0.3} />)}
    {[0, 1, 2, 3].map((i) => <Sfx key={`g${i}`} at={S("geplant") + 0.55 + i * 0.13} src="softpop" volume={0.4} />)}
    <Sfx at={S("geplant") + 1.25} src="success" volume={0.4} />
    <Sfx at={S("pushen") - 0.6} src="riser" volume={0.35} />
    <Sfx at={S("pushen") + 0.42} src="hit" volume={0.7} />
    <Sfx at={S("end") + 0.08} src="hit" volume={0.45} />
    <Sfx at={S("end") + 0.7} src="ding" volume={0.45} />
    <Sfx at={S("end") + 0.85} src="softpop" volume={0.35} />
  </>
);

/* ---------------- Komposition ---------------- */
export const Showcase2: React.FC<{ sfx?: boolean }> = ({ sfx = true }) => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  const found = SC2.findIndex((s) => t >= s.start && t < s.start + s.d);
  const idx = found === -1 ? SC2.length - 1 : found;
  const sc = SC2[idx];
  const lt = t - sc.start;
  const Comp = C2[sc.id];
  // Gitter rast beim Szenenwechsel kurz los
  const boost = SC2.filter((s) => s.start <= t).reduce((a, s) => a + 260 * (1 - Math.exp(-(t - s.start) * 7)), 0);
  const kick = Math.exp(-lt * 7);
  const ribbons = sc.id === "end" ? 0.9 : 0.3;
  const shake = sc.id === "pushen" && lt > 0.42 ? Math.exp(-(lt - 0.42) * 6) * 14 : 0;
  const flash = idx > 0 && lt > 0.03 ? 0.2 * Math.exp(-(lt - 0.03) * 14) : 0;
  return (
    <AbsoluteFill style={{ background: "#000", fontFamily: font }}>
      <Stage t={t} boost={boost} ribbons={ribbons} />
      <AbsoluteFill style={{ transform: `translate(${Math.sin(t * 90) * shake}px, ${Math.cos(t * 77) * shake}px) scale(${1 + kick * 0.03})` }}>
        <Comp lt={lt} d={sc.d} />
      </AbsoluteFill>
      {sc.id !== "end" && sc.id !== "geplant" && sc.id !== "pushen" && (
        <div style={{ position: "absolute", left: 0, right: 0, top: 1452, display: "flex", justifyContent: "center" }}><span style={{ padding: "6px 18px", borderRadius: 99, background: "rgba(0,0,0,0.6)", fontFamily: font, fontSize: 26, fontWeight: 600, color: "rgba(255,255,255,0.68)" }}>Designvorschau · Beispieldaten</span></div>
      )}
      <AbsoluteFill style={{ background: G.hot, opacity: flash, mixBlendMode: "screen" }} />
      {sfx && <Showcase2Sfx />}
    </AbsoluteFill>
  );
};
