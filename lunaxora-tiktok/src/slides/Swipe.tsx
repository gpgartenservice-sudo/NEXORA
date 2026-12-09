import React from "react";
import { AbsoluteFill } from "remotion";
import { BRAND } from "../core/timeline";
import { fontFamily } from "../core/ui";
import { CASES, Case } from "./cases";

/* Swipe-optimierte Slideshow: ein durchgehendes Panorama (5 × 1080 px), das in 5 Bilder geschnitten wird.
   Kurve, Pfeile und Geld fliegen über die Bildkanten → man will weiterwischen. */
export type Fmt = "tiktok" | "insta";
export const N = 5;
const SW = 1080;
const PW = SW * N;
const YELLOW = "#FFE14D";
const PINK = "#FF4FA3";

const L = {
  tiktok: { h: 1920, bar: 150, top: 215, chart: [880, 1250] as const, teaser: 1395 },
  insta: { h: 1350, bar: 56, top: 110, chart: [600, 900] as const, teaser: 1150 },
};
const eur = (n: number) => `${n.toLocaleString("de-DE")} €`;
const rnd = (i: number) => {
  const x = Math.sin(i * 91.7 + 17.3) * 43758.5453;
  return x - Math.floor(x);
};

/** Kontostand nach jedem Slide */
const levels = (c: Case) => {
  const a = c.abzuege.map((x) => x.value);
  return [c.umsatz, c.umsatz - a[0], c.umsatz - a[0] - a[1], c.bleibt, c.bleibt];
};
/** Antwortmöglichkeiten fürs Rate-Spiel – richtig ist immer C */
const options = (c: Case) => [Math.round((c.umsatz * 0.72) / 100) * 100, Math.round((c.umsatz * 0.52) / 100) * 100, c.bleibt];

const Sticker: React.FC<{ bg: string; color?: string; rot: number; size: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ bg, color = BRAND.bg, rot, size, style, children }) => (
  <div style={{ display: "inline-block", background: bg, color, fontWeight: 900, fontSize: size, padding: `${size * 0.22}px ${size * 0.45}px`, borderRadius: size * 0.35,
    transform: `rotate(${rot}deg)`, boxShadow: "0 14px 0 rgba(0,0,0,0.35)", lineHeight: 1.05, ...style }}>{children}</div>
);

const Stamp: React.FC<{ value: number; label: string; rot: number; size: number }> = ({ value, label, rot, size }) => (
  <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", transform: `rotate(${rot}deg)`, border: `${size * 0.07}px solid ${BRAND.red}`,
    borderRadius: size * 0.2, padding: `${size * 0.1}px ${size * 0.3}px`, background: "rgba(255,90,78,0.12)", boxShadow: `0 0 60px rgba(255,90,78,0.35)` }}>
    <div style={{ fontSize: size, fontWeight: 900, color: BRAND.red, lineHeight: 1 }}>− {eur(value)}</div>
    <div style={{ fontSize: size * 0.3, fontWeight: 800, color: "#fff", marginTop: size * 0.06 }}>{label}</div>
  </div>
);

const Arrow: React.FC<{ x: number; y: number; s: number }> = ({ x, y, s }) => (
  // ragt ~100 px ins nächste Bild
  <svg width={300 * s} height={140 * s} viewBox="0 0 300 140" style={{ position: "absolute", left: x - 190 * s, top: y, filter: "drop-shadow(0 10px 0 rgba(0,0,0,0.35))" }}>
    <path d="M10 70 C 90 20, 170 120, 250 62" stroke={YELLOW} strokeWidth={22} fill="none" strokeLinecap="round" />
    <path d="M205 22 L 268 60 L 214 112" stroke={YELLOW} strokeWidth={22} fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Panorama: React.FC<{ c: Case; fmt: Fmt }> = ({ c, fmt }) => {
  const l = L[fmt];
  const tall = fmt === "tiktok";
  const k = tall ? 1 : 0.84; // Schriftskalierung
  const lv = levels(c);
  const [y0, y1] = l.chart;
  const yOf = (v: number) => y1 - (v / c.umsatz) * (y1 - y0);
  // Treppen-Kurve über alle Bilder
  let d = `M -40 ${yOf(lv[0])}`;
  for (let i = 1; i < N; i++) {
    if (lv[i] === lv[i - 1]) continue;
    const xs = i * SW + 120, xe = i * SW + 360;
    d += ` L ${xs} ${yOf(lv[i - 1])} C ${xs + 120} ${yOf(lv[i - 1])}, ${xe - 120} ${yOf(lv[i])}, ${xe} ${yOf(lv[i])}`;
  }
  d += ` L ${PW + 40} ${yOf(lv[N - 1])}`;
  const opts = options(c);
  const pct = Math.round((c.bleibt / c.umsatz) * 100);
  const x0 = (i: number) => i * SW + 70;
  const teasers = ["Tipp kommentieren – dann swipe", "Jetzt wird's unangenehm", "Und es geht noch weiter runter", "Hast du richtig getippt?"];

  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: PW, height: l.h, fontFamily, color: "#fff",
      background: `linear-gradient(90deg, #0B2A1C 0%, ${BRAND.bg} 22%, #1A0E10 50%, #200C0E 72%, #0B2A1C 88%, #0F3A25 100%)` }}>
      {/* Raster für Tiefe */}
      <svg width={PW} height={l.h} style={{ position: "absolute", inset: 0, opacity: 0.08 }}>
        {Array.from({ length: Math.ceil(PW / 90) }, (_, i) => <line key={i} x1={i * 90} y1={0} x2={i * 90} y2={l.h} stroke="#fff" strokeWidth={2} />)}
        {Array.from({ length: Math.ceil(l.h / 90) }, (_, i) => <line key={`h${i}`} x1={0} y1={i * 90} x2={PW} y2={i * 90} stroke="#fff" strokeWidth={2} />)}
      </svg>

      {/* Kurve */}
      <svg width={PW} height={l.h} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <linearGradient id="lineg" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={BRAND.green} />
            <stop offset="0.25" stopColor={YELLOW} />
            <stop offset="0.45" stopColor={BRAND.red} />
            <stop offset="0.75" stopColor={BRAND.red} />
            <stop offset="0.85" stopColor={BRAND.green} />
          </linearGradient>
          <linearGradient id="fillg" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity={0.14} />
            <stop offset="1" stopColor="#fff" stopOpacity={0} />
          </linearGradient>
        </defs>
        <path d={`${d} L ${PW + 40} ${l.h} L -40 ${l.h} Z`} fill="url(#fillg)" />
        <path d={d} stroke="url(#lineg)" strokeWidth={26} fill="none" strokeLinecap="round" style={{ filter: "drop-shadow(0 0 18px rgba(255,255,255,0.35))" }} />
        {lv.map((v, i) => i > 0 && v === lv[i - 1] ? null : (
          <circle key={i} cx={i === 0 ? 860 : i * SW + 360} cy={yOf(v)} r={24} fill="#fff" stroke={i === 0 ? BRAND.green : BRAND.red} strokeWidth={10} />
        ))}
      </svg>

      {/* Kontostand-Blasen */}
      {lv.slice(0, 4).map((v, i) => (
        <div key={i} style={{ position: "absolute", left: (i === 0 ? 860 : i * SW + 360) - 150, top: i === 0 ? yOf(v) + 46 : yOf(v) - 150 * k, width: 300, textAlign: "center" }}>
          <Sticker bg={i === 0 ? BRAND.green : "#fff"} rot={i % 2 ? 3 : -3} size={54 * k}>{eur(v)}</Sticker>
        </div>
      ))}

      {/* Geld fliegt über die Kanten */}
      {[1, 2, 3].map((i) => (
        <div key={i} style={{ position: "absolute", left: i * SW - 70, top: yOf(lv[i - 1]) + 40 + (i % 2) * 50, fontSize: 120 * k, transform: `rotate(${-18 + i * 9}deg)` }}>💸</div>
      ))}

      {/* ---------- Slide 1: Rate-Spiel ---------- */}
      <div style={{ position: "absolute", left: x0(0), top: l.top, width: 940 }}>
        <Sticker bg={YELLOW} rot={-4} size={44 * k}>RATE MAL 👀</Sticker>
        <div style={{ marginTop: 26 * k, fontSize: 64 * k, fontWeight: 900, lineHeight: 1.05 }}>
          {c.role} macht <span style={{ color: BRAND.green }}>{eur(c.umsatz)}</span> Umsatz.
        </div>
        <div style={{ marginTop: 8, fontSize: 92 * k, fontWeight: 900, lineHeight: 1 }}>Wie viel bleibt?</div>
        <div style={{ display: "flex", gap: 16, marginTop: 30 * k }}>
          {opts.map((o, i) => (
            <div key={i} style={{ flex: 1, background: "rgba(255,255,255,0.1)", border: "4px solid rgba(255,255,255,0.35)", borderRadius: 26, padding: `${16 * k}px 0`, textAlign: "center",
              transform: `rotate(${[-2, 1.5, -1][i]}deg)` }}>
              <div style={{ fontSize: 34 * k, fontWeight: 900, color: YELLOW }}>{"ABC"[i]}</div>
              <div style={{ fontSize: 46 * k, fontWeight: 900 }}>{eur(o)}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ---------- Slide 2–4: Abzüge ---------- */}
      {[1, 2].map((i) => (
        <div key={i} style={{ position: "absolute", left: x0(i), top: l.top, width: 940 }}>
          <div style={{ fontSize: 40 * k, fontWeight: 800, color: "rgba(255,255,255,0.75)" }}>Abzug {i} von 4</div>
          <div style={{ marginTop: 18 * k }}><Stamp value={c.abzuege[i - 1].value} label={c.abzuege[i - 1].label} rot={i === 1 ? -4 : 3} size={118 * k} /></div>
          <div style={{ marginTop: 30 * k, fontSize: 44 * k, fontWeight: 800, lineHeight: 1.2, maxWidth: 900 }}>
            {i === 1 ? <>{c.abzuege[0].sub}.</> : <>Angestellt zahlt der Chef die Hälfte.<br /><span style={{ color: YELLOW }}>Selbstständig: alles du.</span></>}
          </div>
        </div>
      ))}
      <div style={{ position: "absolute", left: x0(3), top: l.top, width: 940 }}>
        <div style={{ fontSize: 40 * k, fontWeight: 800, color: "rgba(255,255,255,0.75)" }}>Abzug 3 + 4 von 4</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 * k, marginTop: 18 * k, alignItems: "flex-start" }}>
          <Stamp value={c.abzuege[2].value} label={c.abzuege[2].label} rot={-3} size={96 * k} />
          <div style={{ marginLeft: 120 }}><Stamp value={c.abzuege[3].value} label={c.abzuege[3].label} rot={4} size={96 * k} /></div>
        </div>
      </div>

      {/* ---------- Slide 5: Auflösung ---------- */}
      {Array.from({ length: 70 }, (_, i) => (
        <div key={i} style={{ position: "absolute", left: 4 * SW + (rnd(i) < 0.3 ? rnd(i) * 150 - 20 : SW - (rnd(i) - 0.3) * 330), top: rnd(i + 99) * l.h * 0.92, width: 14 + rnd(i + 7) * 18, height: 26 + rnd(i + 3) * 22,
          background: [BRAND.green, YELLOW, PINK, "#fff", "#4FC3FF"][i % 5], transform: `rotate(${rnd(i + 11) * 360}deg)`, borderRadius: 4, opacity: 0.9 }} />
      ))}
      <div style={{ position: "absolute", left: x0(4), top: l.top, width: 940 }}>
        <Sticker bg={BRAND.green} rot={-3} size={48 * k}>C war richtig ✅</Sticker>
        <div style={{ marginTop: 22 * k, fontSize: 48 * k, fontWeight: 800 }}>Von {eur(c.umsatz)} bleiben:</div>
        <div style={{ fontSize: 210 * k, fontWeight: 900, lineHeight: 1, color: BRAND.green, textShadow: `0 0 70px ${BRAND.green}` }}>{eur(c.bleibt)}</div>
        <div style={{ marginTop: 10, fontSize: 46 * k, fontWeight: 900 }}>Nur <span style={{ color: YELLOW }}>{pct} %</span>. Hättest du's gewusst?</div>
      </div>
      <div style={{ position: "absolute", left: x0(4), top: l.teaser - (tall ? 330 : 280), width: 940 }}>
        <div style={{ background: "#fff", color: BRAND.bg, borderRadius: 32, padding: `${22 * k}px ${28 * k}px`, display: "flex", alignItems: "center", gap: 20, transform: "rotate(-1.5deg)",
          boxShadow: "0 16px 0 rgba(0,0,0,0.35)" }}>
          <div style={{ width: 70 * k, height: 70 * k, flexShrink: 0, borderRadius: 999, background: `radial-gradient(circle at 35% 35%, #8FF5C2, ${BRAND.greenDeep})`, boxShadow: `0 0 26px ${BRAND.green}` }} />
          <div style={{ fontSize: 36 * k, fontWeight: 900, lineHeight: 1.15 }}><span style={{ color: BRAND.greenDeep }}>Luna</span> rechnet dir das nach {c.perJob} aus. Automatisch.</div>
        </div>
      </div>

      {/* ---------- Cliffhanger unten + Pfeil über die Kante ---------- */}
      {teasers.map((tx, i) => (
        <React.Fragment key={i}>
          <div style={{ position: "absolute", left: x0(i) + (i > 0 ? 70 : 0), top: l.teaser, width: i > 0 ? 690 : 760, fontSize: 50 * k, fontWeight: 900, lineHeight: 1.1 }}>{tx}</div>
          <Arrow x={(i + 1) * SW} y={l.teaser - 20 * k} s={k} />
        </React.Fragment>
      ))}
      <div style={{ position: "absolute", left: x0(4) + 70, top: l.teaser, width: 870, display: "flex", gap: 14, flexWrap: "wrap" }}>
        <Sticker bg="#fff" rot={-2} size={32 * k}>📌 Speichern</Sticker>
        <Sticker bg="#FE2C55" color="#fff" rot={2} size={32 * k}>+ Folgen{c.part < CASES.length ? ` für #${c.part + 1}` : ""}</Sticker>
        <Sticker bg={BRAND.green} rot={-1} size={32 * k}>lunaxora.de</Sticker>
      </div>
      <div style={{ position: "absolute", left: x0(4), top: l.teaser + 110 * k, width: 870, marginLeft: 70, fontSize: 20, fontWeight: 600, color: "rgba(255,255,255,0.7)" }}>
        Vereinfachte Beispielrechnung pro Monat, gerundet. Keine Steuerberatung.
      </div>
    </div>
  );
};

export const SwipeSlide: React.FC<{ fmt: Fmt; caseId: string; idx: number }> = ({ fmt, caseId, idx }) => {
  const c = CASES.find((x) => x.id === caseId)!;
  const l = L[fmt];
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: BRAND.bg }}>
      <div style={{ position: "absolute", left: -idx * SW, top: 0 }}>
        <Panorama c={c} fmt={fmt} />
      </div>
      {/* Story-Fortschritt + Branding */}
      <div style={{ position: "absolute", left: 70, right: 70, top: l.bar, display: "flex", gap: 10 }}>
        {Array.from({ length: N }, (_, i) => (
          <div key={i} style={{ flex: 1, height: 12, borderRadius: 99, background: i <= idx ? "#fff" : "rgba(255,255,255,0.25)" }} />
        ))}
      </div>
      <div style={{ position: "absolute", right: 70, top: l.bar + 26, fontFamily, fontSize: 24, fontWeight: 900, color: "rgba(255,255,255,0.7)", letterSpacing: 1 }}>
        LUNAXORA · WAS BLEIBT ÜBRIG? #{c.part}
      </div>
    </AbsoluteFill>
  );
};
