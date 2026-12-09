import React from "react";
import { AbsoluteFill } from "remotion";
import { LenaRoom, MaxRoom } from "../rooms";
import { BRAND, pop, ramp } from "../core/timeline";
import { fontFamily } from "../core/ui";
import { Big, Cam, HookTitle, Stage } from "../core/stage";
import { LunaPhone } from "./phone";
import { line, scene, wordAt } from "./tl";

/* ---------- 1. Hook: Split-Screen ---------- */
export const SplitScene: React.FC<{ t: number }> = ({ t }) => {
  const count = 37; // ab Frame 0 voll sichtbar (auch Vorschaubild)
  const lenaS = 1;
  const tEq = wordAt("n1", "Lena") + 0.15;
  const eqS = pop(t, tEq);
  return (
    <Cam t={t} t0={-0.12}>
      <div style={{ position: "absolute", left: 540, top: 330, bottom: 1200 - 0, width: 6, background: `linear-gradient(${BRAND.green}, transparent)`, transform: "translateX(-50%)", opacity: 0.6 }} />
      <Stage u={27} cx={275} cy={770}><MaxRoom t={t} floorPapers={Math.min(26, count)} flying={0.9} /></Stage>
      <Stage u={27} cx={805} cy={770}><LenaRoom t={t} /></Stage>
      <HookTitle t={t} until={99}>Wer hat um <span style={{ color: BRAND.greenDeep }}>17:00</span> Feierabend?</HookTitle>
      {/* Zähler */}
      <div style={{ position: "absolute", top: 980, left: 0, width: 540, textAlign: "center" }}>
        <Big size={58} color={BRAND.red}>MAX</Big>
        <Big size={150} color={BRAND.red}>{count}</Big>
        <div style={{ fontFamily, fontWeight: 800, fontSize: 40, color: "#fff", marginTop: 6 }}>Belege 📄</div>
      </div>
      <div style={{ position: "absolute", top: 980, left: 540, width: 540, textAlign: "center", transform: `scale(${lenaS})` }}>
        <Big size={58} color={BRAND.green}>LENA</Big>
        <Big size={150} color={BRAND.green}>0</Big>
        <div style={{ fontFamily, fontWeight: 800, fontSize: 40, color: "#fff", marginTop: 6 }}>Belege ✓</div>
      </div>
      {/* gleich viel ausgegeben */}
      {t > tEq && (
        <div style={{ position: "absolute", top: 640, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${eqS})` }}>
          <div style={{ background: BRAND.white, color: BRAND.bg, fontFamily, fontWeight: 900, fontSize: 54, padding: "16px 34px", borderRadius: 24, boxShadow: "0 20px 60px rgba(0,0,0,0.5)", transform: "rotate(-3deg)" }}>
            1.240 € <span style={{ color: BRAND.greenDeep }}>=</span> 1.240 €
          </div>
        </div>
      )}
    </Cam>
  );
};

/* ---------- 2. Max sucht ---------- */
export const MaxScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("max");
  const n4 = line("n3b");
  const m1 = line("m1");
  const shout = t >= m1.start ? 1 - ramp(t, m1.start + 0.6, m1.end + 0.3) * 0.7 : 0;
  const searchSec = 3600 + 180 + Math.max(0, t - n4.start) * 37;
  const hh = Math.floor(searchSec / 3600), mm = Math.floor((searchSec % 3600) / 60), ss = Math.floor(searchSec % 60);
  const chip = pop(t, wordAt("n3b", "Stunde"));
  return (
    <Cam t={t} t0={s.start} push={ramp(t, s.start, s.end) * 0.12 + (t >= m1.start ? 0.1 * pop(t, m1.start, 8, 300) : 0)} shake={shout} origin="50% 45%">
      <Stage u={52} cy={830}><MaxRoom t={t} flying={t >= n4.start ? 1 : 0.4} armUp={t >= m1.start ? 1 : Math.abs(Math.sin(t * 6)) * 0.5} /></Stage>
      <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 45%, transparent 40%, rgba(120,0,0,${0.55 * shout}) 100%)` }} />
      {t >= wordAt("n3b", "Stunde") - 0.05 && (
        <div style={{ position: "absolute", top: 300, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${chip})` }}>
          <div style={{ background: BRAND.red, color: "#fff", fontFamily, fontWeight: 900, fontSize: 52, padding: "14px 30px", borderRadius: 20, fontVariantNumeric: "tabular-nums", boxShadow: "0 16px 50px rgba(0,0,0,0.5)" }}>
            🔍 Suche: {hh}:{String(mm).padStart(2, "0")}:{String(ss).padStart(2, "0")}
          </div>
        </div>
      )}
    </Cam>
  );
};

/* ---------- 3. Lena + Luna ---------- */
export const LenaScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("lena");
  const tBeleg = line("n5b").start - 0.05;
  const tPhone = wordAt("n5b", "Foto") - 0.35;
  const rS = pop(t, tBeleg) * (1 - ramp(t, tPhone, tPhone + 0.25));
  const dim = ramp(t, tPhone, tPhone + 0.4);
  return (
    <Cam t={t} t0={s.start} push={ramp(t, s.start, s.end) * 0.06}>
      <Stage u={52} cy={830}><LenaRoom t={t} armUp={t > tPhone ? 1 : 0} /></Stage>
      <AbsoluteFill style={{ background: `rgba(4,12,8,${0.55 * dim})` }} />
      {rS > 0.01 && (
        <div style={{ position: "absolute", top: 380, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${rS}) rotate(${-6 + 6 * rS}deg)` }}>
          <div style={{ background: "#FFFDF6", padding: "26px 36px", borderRadius: 10, fontFamily: "monospace", fontSize: 34, color: "#222", boxShadow: "0 30px 80px rgba(0,0,0,0.45)" }}>
            <b>TANKSTELLE</b><br />SUMME EUR 64,20
          </div>
        </div>
      )}
      <LunaPhone t={t} />
    </Cam>
  );
};

/* ---------- 4. 17:00 ---------- */
export const DoneScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("done");
  const p = pop(t, s.start + 0.05, 8, 200);
  const sub = pop(t, s.start + 0.45, 10, 220);
  const ring = ramp(t, s.start, s.start + 0.9);
  return (
    <Cam t={t} t0={s.start}>
      <Stage u={52} cy={830}><LenaRoom t={t} sunset={1} mood="happy" armUp={0.8} /></Stage>
      <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 42%, rgba(6,16,12,0.55), rgba(6,16,12,0.92) 70%)" }} />
      <div style={{ position: "absolute", left: 540, top: 760, width: 900 * ring, height: 900 * ring, borderRadius: 999, border: `${10 * (1 - ring)}px solid ${BRAND.green}`,
        transform: "translate(-50%,-50%)", opacity: 1 - ring }} />
      <div style={{ position: "absolute", top: 380, left: 0, right: 0, display: "flex", justifyContent: "center", opacity: pop(t, s.start) }}>
        <div style={{ background: "rgba(255,255,255,0.12)", border: "3px solid rgba(255,255,255,0.4)", color: "#fff", fontFamily, fontWeight: 800, fontSize: 44, padding: "10px 28px", borderRadius: 999 }}>⏱ 0:03 Sek.</div>
      </div>
      <div style={{ position: "absolute", top: 560, left: 0, right: 0, textAlign: "center", transform: `scale(${0.4 + 0.6 * p})` }}>
        <Big size={290} color={BRAND.green} style={{ textShadow: `0 0 80px ${BRAND.green}`, fontVariantNumeric: "tabular-nums" }}>17:00</Big>
      </div>
      <div style={{ position: "absolute", top: 900, left: 0, right: 0, textAlign: "center", transform: `scale(${sub})` }}>
        <Big size={110}>FEIERABEND.</Big>
      </div>
    </Cam>
  );
};

/* ---------- 5. Twist: Waschmaschine ---------- */
const MONTHS = ["NOV", "DEZ", "JAN", "FEB", "MÄRZ"];
export const TwistScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("twist");
  const tMarch = wordAt("n7", "März") - 0.45;
  const tWash = wordAt("n7", "Waschmaschine") - 0.15;
  if (t < tWash) {
    const mi = Math.min(4, Math.max(0, Math.floor((t - tMarch) / 0.11)));
    const calS = pop(t, tMarch - 0.15);
    return (
      <Cam t={t} t0={s.start} push={ramp(t, s.start, tWash) * 0.05}>
        <Stage u={52} cy={830}><MaxRoom t={t} clock={[3, 12]} mood="sleep" flying={0} tipped={1} floorPapers={26} /></Stage>
        <div style={{ position: "absolute", top: 470, left: 610, fontFamily, fontWeight: 900, fontSize: 70, color: "#BFD7FF", opacity: 0.85, transform: `translateY(${-((t * 40) % 40)}px)` }}>Z<span style={{ fontSize: 50 }}>z</span><span style={{ fontSize: 36 }}>z</span></div>
        {t >= tMarch - 0.15 && (
          <div style={{ position: "absolute", top: 300, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${calS})` }}>
            <div style={{ width: 360, borderRadius: 30, overflow: "hidden", background: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,0.6)", textAlign: "center", fontFamily }}>
              <div style={{ background: BRAND.red, color: "#fff", fontWeight: 900, fontSize: 40, padding: "12px 0" }}>2027</div>
              <div style={{ fontWeight: 900, fontSize: 120, color: "#111", padding: "24px 0" }}>{t < tMarch ? "NOV" : MONTHS[mi]}</div>
            </div>
          </div>
        )}
      </Cam>
    );
  }
  const spin = (t - tWash) * 540;
  return (
    <Cam t={t} t0={tWash}>
      <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 45%, #233a52, #0A121C 75%)" }} />
      <div style={{ position: "absolute", left: 540 - 360, top: 330, width: 720, height: 860, borderRadius: 50, background: "linear-gradient(#F4F6F8,#D5DBE1)", boxShadow: "0 40px 120px rgba(0,0,0,0.6)" }}>
        <div style={{ position: "absolute", top: 40, left: 50, width: 220, height: 50, borderRadius: 14, background: "#2B3440" }} />
        <div style={{ position: "absolute", top: 40, right: 60, width: 60, height: 60, borderRadius: 999, background: "#9AA6B2" }} />
        <div style={{ position: "absolute", top: 180, left: 85, width: 550, height: 550, borderRadius: 999, background: "#AEB8C2", padding: 40, boxSizing: "border-box" }}>
          <div style={{ width: "100%", height: "100%", borderRadius: 999, overflow: "hidden", position: "relative", background: "radial-gradient(circle at 40% 35%, #6FB7E8, #1F5D8F)" }}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} style={{ position: "absolute", left: 60 + ((i * 97) % 300), top: 300 - ((t * 120 + i * 60) % 340), width: 30 + (i % 3) * 14, height: 30 + (i % 3) * 14, borderRadius: 999, border: "4px solid rgba(255,255,255,0.6)" }} />
            ))}
            <div style={{ position: "absolute", left: "50%", top: "50%", transform: `translate(-50%,-50%) rotate(${spin}deg) translateY(-90px) rotate(${-spin * 0.3}deg)` }}>
              <div style={{ background: "#F2EEDF", padding: "14px 18px", fontFamily: "monospace", fontSize: 24, color: "#555", borderRadius: 6, filter: "blur(0.4px)", opacity: 0.92 }}>TANKST..<br />64,2?</div>
            </div>
          </div>
        </div>
      </div>
    </Cam>
  );
};

/* ---------- 6. Cliffhanger + Follow ---------- */
export const EndScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("end");
  const p1 = pop(t, s.start + 0.05, 9, 220);
  const p2 = pop(t, wordAt("n8b", "Kunde") - 0.1);
  const tF = wordAt("n8b", "zahlt") + 0.35;
  const p3 = pop(t, tF, 9, 220);
  const pulse = t > tF + 0.4 ? 1 + 0.05 * Math.sin((t - tF) * 10) : 1;
  return (
    <Cam t={t} t0={s.start}>
      <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 35%, ${BRAND.bg2}, ${BRAND.bg} 70%)` }} />
      <div style={{ position: "absolute", top: 300, left: 0, right: 0, textAlign: "center", transform: `scale(${p1})` }}>
        <Big size={200} color={BRAND.green}>TEIL 2</Big>
      </div>
      <div style={{ position: "absolute", top: 560, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${p2}) rotate(-2deg)` }}>
        <div style={{ position: "relative", width: 640, background: "#fff", borderRadius: 26, padding: "34px 40px", fontFamily, boxShadow: "0 30px 90px rgba(0,0,0,0.55)" }}>
          <div style={{ fontSize: 30, fontWeight: 700, color: "#6A7A72" }}>Rechnung #0047 · Max</div>
          <div style={{ fontSize: 66, fontWeight: 900, color: "#111", marginTop: 6 }}>850,00 €</div>
          <div style={{ fontSize: 32, fontWeight: 800, color: BRAND.red, marginTop: 6 }}>offen seit 47 Tagen</div>
          <div style={{ position: "absolute", right: 30, top: 40, border: `6px solid ${BRAND.red}`, color: BRAND.red, fontWeight: 900, fontSize: 40, padding: "4px 16px", borderRadius: 10,
            transform: `rotate(14deg) scale(${pop(t, wordAt("n8b", "zahlt"), 8, 300) * 1})`, opacity: t > wordAt("n8b", "zahlt") ? 1 : 0 }}>NICHT BEZAHLT</div>
        </div>
      </div>
      {t > tF && (
        <div style={{ position: "absolute", top: 940, left: 0, right: 0, display: "flex", justifyContent: "center", alignItems: "center", gap: 26, transform: `scale(${p3 * pulse})` }}>
          <div style={{ background: "#FE2C55", color: "#fff", fontFamily, fontWeight: 900, fontSize: 60, padding: "22px 54px", borderRadius: 20, boxShadow: "0 16px 50px rgba(254,44,85,0.45)" }}>+ Folgen</div>
          <svg width={110} height={70} viewBox="0 0 110 70" style={{ transform: `translateX(${Math.sin(t * 10) * 10}px)` }}>
            <path d="M5 35 H85 M65 12 L92 35 L65 58" stroke="#fff" strokeWidth={12} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      )}
      <div style={{ position: "absolute", top: 1110, left: 0, right: 0, textAlign: "center", fontFamily, fontWeight: 800, fontSize: 34, color: "rgba(255,255,255,0.75)" }}>Luna · lunaxora.de</div>
    </Cam>
  );
};
