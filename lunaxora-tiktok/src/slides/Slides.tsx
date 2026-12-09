import React from "react";
import { AbsoluteFill } from "remotion";
import { BRAND } from "../core/timeline";
import { fontFamily } from "../core/ui";
import { LenaRoom, MaxRoom } from "../rooms";
import { CASES, Case } from "./cases";

/* Slideshow-Serie „Was bleibt wirklich übrig?“ – TikTok (1080×1920) und Instagram (1080×1350) */
export type Fmt = "tiktok" | "insta";
export type SlideProps = { fmt: Fmt; caseId: string };
const PAD: Record<Fmt, { top: number; bottom: number }> = {
  tiktok: { top: 170, bottom: 380 }, // TikTok-UI oben/unten freihalten
  insta: { top: 80, bottom: 80 },
};
const eur = (n: number) => `${n.toLocaleString("de-DE")} €`;
const get = (id: string) => CASES.find((c) => c.id === id)!;

const Frame: React.FC<{ fmt: Fmt; n: number; c: Case; children: React.ReactNode }> = ({ fmt, n, c, children }) => (
  <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 30%, ${BRAND.bg2}, ${BRAND.bg} 75%)`, fontFamily, color: BRAND.white }}>
    <div style={{ position: "absolute", left: 70, right: 70, top: PAD[fmt].top, bottom: PAD[fmt].bottom, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: fmt === "tiktok" ? 46 : 30 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ border: `3px solid ${BRAND.green}`, borderRadius: 999, padding: "10px 22px", fontSize: 26, fontWeight: 900, color: BRAND.green, letterSpacing: 1 }}>LUNAXORA</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "rgba(255,255,255,0.75)" }}>Was bleibt übrig? <span style={{ color: BRAND.green }}>#{c.part}</span></div>
        </div>
        <div style={{ fontSize: 28, fontWeight: 800, color: "rgba(255,255,255,0.6)" }}>{n}/3</div>
      </div>
      {children}
    </div>
  </AbsoluteFill>
);

const Iso: React.FC<{ w: number; h: number; u: number; children: React.ReactNode }> = ({ w, h, u, children }) => (
  <svg width={w} height={h} style={{ display: "block", margin: "0 auto" }}>
    <g transform={`translate(${w / 2} ${h / 2 - 1.8 * u}) scale(${u})`}>{children}</g>
  </svg>
);

/** Bild auf Slide 1: Raum aus der Video-Serie oder Emoji-Kachel mit verdecktem Ergebnis */
const Visual: React.FC<{ c: Case; tall: boolean }> = ({ c, tall }) => {
  if (c.visual === "lena" || c.visual === "max") {
    return (
      <Iso w={940} h={tall ? 640 : 380} u={tall ? 33 : 20}>
        {c.visual === "lena" ? <LenaRoom t={0.3} mood="neutral" /> : <MaxRoom t={0.3} mood="neutral" floorPapers={0} flying={0} clock={[16, 52]} />}
      </Iso>
    );
  }
  const s = tall ? 1 : 0.72;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 40 * s }}>
      <div style={{ width: 300 * s, height: 300 * s, borderRadius: 70 * s, background: "rgba(255,255,255,0.08)", border: `4px solid ${BRAND.green}`, display: "flex",
        alignItems: "center", justifyContent: "center", fontSize: 170 * s, boxShadow: "0 0 80px rgba(54,226,143,0.25)", transform: "rotate(-4deg)" }}>{c.visual}</div>
      <div style={{ background: "#fff", color: BRAND.bg, borderRadius: 30 * s, padding: `${26 * s}px ${34 * s}px`, transform: "rotate(3deg)", boxShadow: "0 30px 80px rgba(0,0,0,0.5)" }}>
        <div style={{ fontSize: 30 * s, fontWeight: 800, color: "#5E7A6C" }}>Bleibt für dich:</div>
        <div style={{ fontSize: 96 * s, fontWeight: 900, filter: `blur(${5 * s}px)` }}>?.??? €</div>
      </div>
    </div>
  );
};

/* ---------- Slide 1: Hook ---------- */
export const Slide1: React.FC<SlideProps> = ({ fmt, caseId }) => {
  const c = get(caseId);
  const tall = fmt === "tiktok";
  return (
    <Frame fmt={fmt} n={1} c={c}>
      <div style={{ alignSelf: "flex-start", background: BRAND.white, color: BRAND.bg, fontWeight: 900, fontSize: 30, padding: "8px 20px", borderRadius: 12, transform: "rotate(-2deg)" }}>
        {c.role} · selbstständig
      </div>
      <div style={{ marginTop: 26, fontSize: tall ? 150 : 128, fontWeight: 900, lineHeight: 0.95 }}>
        {eur(c.umsatz)}<br /><span style={{ fontSize: tall ? 86 : 74 }}>Umsatz im Monat.</span>
      </div>
      <div style={{ marginTop: 22, fontSize: tall ? 74 : 64, fontWeight: 900, lineHeight: 1.05, color: BRAND.green }}>Was bleibt wirklich übrig?</div>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", minHeight: 0 }}>
        <Visual c={c} tall={tall} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20 }}>
        <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1.15 }}>Spoiler: <span style={{ color: BRAND.orange }}>{c.spoiler}</span></div>
        <div style={{ fontSize: 54 }}>👉</div>
      </div>
    </Frame>
  );
};

/* ---------- Slide 2: Rechnung ---------- */
export const Slide2: React.FC<SlideProps> = ({ fmt, caseId }) => {
  const c = get(caseId);
  const tall = fmt === "tiktok";
  const rows = [{ label: "Umsatz", sub: c.umsatzSub, value: c.umsatz, plus: true }, ...c.abzuege.map((a) => ({ ...a, plus: false }))];
  const sum = c.umsatz - c.abzuege.reduce((s, a) => s + a.value, 0);
  if (sum !== c.bleibt) throw new Error(`${c.id}: Rechnung geht nicht auf (${sum} ≠ ${c.bleibt})`);
  return (
    <Frame fmt={fmt} n={2} c={c}>
      <div style={{ fontSize: tall ? 72 : 62, fontWeight: 900, lineHeight: 1.05 }}>So rechnet sich<br />das wirklich:</div>
      <div style={{ marginTop: tall ? 40 : 26, display: "flex", flexDirection: "column", gap: tall ? 18 : 12 }}>
        {rows.map((r) => (
          <div key={r.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20, background: "rgba(255,255,255,0.07)", borderRadius: 22,
            padding: tall ? "22px 28px" : "14px 24px", borderLeft: `8px solid ${r.plus ? BRAND.white : BRAND.red}` }}>
            <div>
              <div style={{ fontSize: tall ? 36 : 31, fontWeight: 800 }}>{r.label}</div>
              <div style={{ fontSize: tall ? 25 : 22, fontWeight: 600, color: "rgba(255,255,255,0.6)" }}>{r.sub}</div>
            </div>
            <div style={{ fontSize: tall ? 44 : 38, fontWeight: 900, color: r.plus ? BRAND.white : BRAND.red, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
              {r.plus ? "" : "− "}{eur(r.value)}
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: tall ? 30 : 20, background: BRAND.green, color: BRAND.bg, borderRadius: 28, padding: tall ? "26px 30px" : "18px 26px", display: "flex",
        justifyContent: "space-between", alignItems: "center", boxShadow: "0 0 60px rgba(54,226,143,0.35)" }}>
        <div style={{ fontSize: tall ? 44 : 38, fontWeight: 900, lineHeight: 1 }}>Bleibt<br />für dich:</div>
        <div style={{ fontSize: tall ? 120 : 100, fontWeight: 900, lineHeight: 1 }}>{eur(c.bleibt)}</div>
      </div>
      <div style={{ marginTop: "auto", paddingTop: 16, fontSize: tall ? 22 : 20, fontWeight: 600, color: "rgba(255,255,255,0.55)", lineHeight: 1.35 }}>
        Vereinfachte Beispielrechnung pro Monat, Werte gerundet. Je nach Situation sehr unterschiedlich. Keine Steuerberatung.
      </div>
    </Frame>
  );
};

/* ---------- Slide 3: Lösung + CTA ---------- */
const Row: React.FC<{ label: string; value: string; color?: string; big?: boolean }> = ({ label, value, color = "#0E1A14", big }) => (
  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: big ? "18px 0 4px" : "12px 0", borderTop: big ? "3px solid #E3EEE8" : "none" }}>
    <span style={{ fontSize: big ? 34 : 29, fontWeight: big ? 900 : 700, color: big ? "#0E1A14" : "#5E7A6C" }}>{label}</span>
    <span style={{ fontSize: big ? 52 : 34, fontWeight: 900, color }}>{value}</span>
  </div>
);

export const Slide3: React.FC<SlideProps> = ({ fmt, caseId }) => {
  const c = get(caseId);
  const tall = fmt === "tiktok";
  const next = CASES.find((x) => x.part === c.part + 1);
  return (
    <Frame fmt={fmt} n={3} c={c}>
      <div style={{ fontSize: tall ? 50 : 44, fontWeight: 800, lineHeight: 1.15, color: "rgba(255,255,255,0.8)" }}>
        {c.pain[0]} <span style={{ color: BRAND.red }}>{c.pain[1]}</span>
      </div>
      <div style={{ marginTop: 18, fontSize: tall ? 74 : 62, fontWeight: 900, lineHeight: 1.05 }}>
        <span style={{ color: BRAND.green }}>Luna</span> zeigt dir nach {c.perJob}, was wirklich deins ist.
      </div>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", minHeight: 0 }}>
        <div style={{ width: tall ? 760 : 700, background: "#fff", borderRadius: 40, padding: tall ? "30px 38px" : "22px 32px", boxShadow: "0 30px 90px rgba(0,0,0,0.5)", transform: "rotate(-1.5deg)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 10 }}>
            <div style={{ width: 54, height: 54, borderRadius: 999, background: `radial-gradient(circle at 35% 35%, #8FF5C2, ${BRAND.greenDeep})`, boxShadow: `0 0 24px ${BRAND.green}` }} />
            <div style={{ fontSize: 32, fontWeight: 900, color: "#0E1A14" }}>Luna <span style={{ fontWeight: 600, color: "#5E7A6C", fontSize: 24 }}>· gerade eben</span></div>
          </div>
          <Row label={c.job.label} value={eur(c.job.amount)} />
          <Row label="Kosten & Rücklagen" value={`− ${eur(c.job.amount - c.job.mine)}`} color={BRAND.red} />
          <Row label="Wirklich deins" value={eur(c.job.mine)} color={BRAND.greenDeep} big />
          <div style={{ marginTop: 10, fontSize: 18, fontWeight: 600, color: "#8AA698" }}>Vorschau · Beispieldaten</div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ background: BRAND.white, color: BRAND.bg, fontWeight: 900, fontSize: tall ? 34 : 30, padding: "14px 24px", borderRadius: 18 }}>📌 Speichern</div>
        <div style={{ background: "#FE2C55", color: "#fff", fontWeight: 900, fontSize: tall ? 34 : 30, padding: "14px 24px", borderRadius: 18 }}>
          + Folgen{next ? ` für #${next.part}: ${next.role}` : ""}
        </div>
      </div>
      <div style={{ marginTop: 18, fontSize: tall ? 34 : 30, fontWeight: 800 }}>
        Start 1. Februar · Warteliste: <span style={{ color: BRAND.green }}>lunaxora.de</span>
      </div>
    </Frame>
  );
};
