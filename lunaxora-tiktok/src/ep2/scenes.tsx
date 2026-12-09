import React from "react";
import { AbsoluteFill } from "remotion";
import { LenaRoom, MaxRoom } from "../rooms";
import { BRAND, pop, ramp } from "../core/timeline";
import { fontFamily } from "../core/ui";
import { Big, Cam, HookTitle, Stage } from "../core/stage";
import { LunaReminderPhone, MaxChatPhone } from "./phones";
import { DONE_AT, line, scene, wordAt } from "./tl";

const Chip: React.FC<{ s: number; bg: string; color?: string; top: number; size?: number; rot?: number; children: React.ReactNode }> = ({ s, bg, color = "#fff", top, size = 52, rot = 0, children }) => (
  <div style={{ position: "absolute", top, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${s}) rotate(${rot}deg)`, opacity: s > 0.01 ? 1 : 0 }}>
    <div style={{ background: bg, color, fontFamily, fontWeight: 900, fontSize: size, padding: "14px 30px", borderRadius: 20, boxShadow: "0 16px 50px rgba(0,0,0,0.5)", fontVariantNumeric: "tabular-nums" }}>{children}</div>
  </div>
);

const Invoice: React.FC<{ no: string; who: string; amount: string; style?: React.CSSProperties; stamp?: React.ReactNode }> = ({ no, who, amount, style, stamp }) => (
  <div style={{ position: "relative", width: 600, background: "#fff", borderRadius: 26, padding: "30px 38px", fontFamily, boxShadow: "0 30px 90px rgba(0,0,0,0.55)", ...style }}>
    <div style={{ fontSize: 28, fontWeight: 700, color: "#6A7A72" }}>Rechnung {no}</div>
    <div style={{ fontSize: 34, fontWeight: 800, color: "#111", marginTop: 4 }}>an {who}</div>
    <div style={{ fontSize: 66, fontWeight: 900, color: "#111", marginTop: 6 }}>{amount}</div>
    {stamp}
  </div>
);

/* ---------- 1. Hook ---------- */
export const SplitScene: React.FC<{ t: number }> = ({ t }) => {
  const days = 47; // ab Frame 0 voll sichtbar (auch Vorschaubild)
  const lenaS = 1;
  const paidS = 1;
  const owedS = 1;
  return (
    <Cam t={t} t0={-0.12}>
      <div style={{ position: "absolute", left: 540, top: 330, height: 870, width: 6, background: `linear-gradient(${BRAND.green}, transparent)`, transform: "translateX(-50%)", opacity: 0.6 }} />
      <Stage u={27} cx={275} cy={770}><MaxRoom t={t} floorPapers={14} mood="neutral" /></Stage>
      <Stage u={27} cx={805} cy={770}><LenaRoom t={t} /></Stage>
      <HookTitle t={t} until={99}>Gleiche Rechnung. <span style={{ color: BRAND.red }}>47</span> vs. <span style={{ color: BRAND.greenDeep }}>9</span> Tage.</HookTitle>
      <div style={{ position: "absolute", top: 980, left: 0, width: 540, textAlign: "center" }}>
        <Big size={58} color={BRAND.red}>MAX · Tag</Big>
        <Big size={150} color={BRAND.red}>{days}</Big>
        <div style={{ marginTop: 10, display: "inline-block", background: BRAND.red, color: "#fff", fontFamily, fontWeight: 900, fontSize: 36, padding: "6px 18px", borderRadius: 12, transform: `scale(${owedS})` }}>850 € offen</div>
      </div>
      <div style={{ position: "absolute", top: 980, left: 540, width: 540, textAlign: "center", transform: `scale(${lenaS})` }}>
        <Big size={58} color={BRAND.green}>LENA · Tag</Big>
        <Big size={150} color={BRAND.green}>9</Big>
        <div style={{ marginTop: 10, display: "inline-block", background: BRAND.green, color: BRAND.bg, fontFamily, fontWeight: 900, fontSize: 36, padding: "6px 18px", borderRadius: 12, transform: `scale(${paidS})` }}>✓ bezahlt</div>
      </div>
    </Cam>
  );
};

/* ---------- 2. Max wartet ---------- */
export const MaxScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("max");
  const tForget = wordAt("n34", "Vergessen") - 0.15;
  const inv = pop(t, s.start);
  const fly = ramp(t, tForget, tForget + 0.45);
  const tWait = line("m1").start;
  const days = [12, 23, 35, 47][Math.min(3, Math.max(0, Math.floor((t - tWait) / 0.18)))];
  const m1 = line("m1");
  return (
    <Cam t={t} t0={s.start} push={ramp(t, s.start, s.end) * 0.1} origin="50% 45%">
      <Stage u={52} cy={830}><MaxRoom t={t} floorPapers={14} mood={t >= m1.start ? "neutral" : "stress"} armUp={t >= m1.start ? 0.6 : 0} /></Stage>
      {t < tForget + 0.5 && (
        <div style={{ position: "absolute", top: 330, left: 0, right: 0, display: "flex", justifyContent: "center",
          transform: `translate(${fly * 120}px, ${fly * 620}px) scale(${inv * (1 - fly * 0.85)}) rotate(${fly * 35}deg)`, opacity: 1 - fly * 0.6 }}>
          <Invoice no="#0047" who="Herrn Krause" amount="850,00 €" />
        </div>
      )}
      {t >= tWait - 0.05 && t < m1.start + 0.6 && (
        <Chip s={pop(t, tWait - 0.05)} bg={BRAND.red} top={330} size={60}>📅 Tag {days}</Chip>
      )}
      {t >= m1.start && (
        <div style={{ position: "absolute", top: 420, left: 600, fontFamily, fontWeight: 900, fontSize: 150, color: BRAND.orange, ...{ WebkitTextStroke: "10px #000", paintOrder: "stroke fill" },
          transform: `scale(${pop(t, m1.start + 0.3)}) rotate(${Math.sin(t * 6) * 8}deg)` }}>?</div>
      )}
      <MaxChatPhone t={t} />
    </Cam>
  );
};

/* ---------- 3. Lena + Luna ---------- */
export const LenaScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("lena");
  const tPhone = line("luna1b").start - 0.3;
  const dim = ramp(t, tPhone, tPhone + 0.4);
  return (
    <Cam t={t} t0={s.start} push={ramp(t, s.start, s.end) * 0.06}>
      <Stage u={52} cy={830}><LenaRoom t={t} armUp={t > tPhone ? 1 : 0} /></Stage>
      <AbsoluteFill style={{ background: `rgba(4,12,8,${0.55 * dim})` }} />
      <LunaReminderPhone t={t} />
    </Cam>
  );
};

/* ---------- 4. Geld da + 17:00 ---------- */
export const DoneScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("done");
  const tMoney = wordAt("n6b", "Geld") - 0.1;
  const note = pop(t, tMoney, 13, 200);
  const big = pop(t, tMoney + 0.15, 8, 220);
  const clock = pop(t, DONE_AT, 8, 200);
  const ring = ramp(t, DONE_AT, DONE_AT + 0.9);
  return (
    <Cam t={t} t0={s.start}>
      <Stage u={52} cy={830}><LenaRoom t={t} sunset={t >= DONE_AT ? 1 : 0} mood="happy" armUp={t >= tMoney ? 0.8 : 0} /></Stage>
      <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 42%, rgba(6,16,12,${0.25 + 0.35 * ramp(t, tMoney, tMoney + 0.3)}), rgba(6,16,12,0.92) 70%)` }} />
      {/* Bank-Benachrichtigung */}
      <div style={{ position: "absolute", top: 260, left: 90, right: 90, transform: `translateY(${(1 - note) * -300}px)`, opacity: note,
        background: "rgba(250,255,252,0.97)", borderRadius: 30, padding: "22px 28px", display: "flex", alignItems: "center", gap: 20, boxShadow: "0 20px 60px rgba(0,0,0,0.5)", fontFamily }}>
        <div style={{ width: 72, height: 72, borderRadius: 18, background: BRAND.greenDeep, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40 }}>💶</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#5E7A6C" }}>Zahlungseingang · jetzt</div>
          <div style={{ fontSize: 34, fontWeight: 900, color: "#0E1A14" }}>+850,00 € von Frau Berger</div>
        </div>
      </div>
      {t < DONE_AT ? (
        <div style={{ position: "absolute", top: 600, left: 0, right: 0, textAlign: "center", transform: `scale(${0.4 + 0.6 * big})`, opacity: big }}>
          <Big size={230} color={BRAND.green} style={{ textShadow: `0 0 70px ${BRAND.green}` }}>+850 €</Big>
        </div>
      ) : (
        <>
          <div style={{ position: "absolute", left: 540, top: 760, width: 900 * ring, height: 900 * ring, borderRadius: 999, border: `${10 * (1 - ring)}px solid ${BRAND.green}`,
            transform: "translate(-50%,-50%)", opacity: 1 - ring }} />
          <div style={{ position: "absolute", top: 560, left: 0, right: 0, textAlign: "center", transform: `scale(${0.4 + 0.6 * clock})` }}>
            <Big size={290} color={BRAND.green} style={{ textShadow: `0 0 80px ${BRAND.green}`, fontVariantNumeric: "tabular-nums" }}>17:00</Big>
          </div>
          <div style={{ position: "absolute", top: 900, left: 0, right: 0, textAlign: "center", transform: `scale(${pop(t, DONE_AT + 0.35, 10, 220)})` }}>
            <Big size={110}>FEIERABEND.</Big>
          </div>
        </>
      )}
    </Cam>
  );
};

/* ---------- 5. Twist ---------- */
export const TwistScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("twist");
  const tInv = wordAt("n7", "nächste") - 0.1;
  const tSame = wordAt("n7", "denselben") - 0.1;
  const flip = t >= wordAt("n7", "Kunden");
  return (
    <Cam t={t} t0={s.start} push={ramp(t, s.start, s.end) * 0.08}>
      <Stage u={52} cy={830}><MaxRoom t={t} clock={[22, 15]} floorPapers={18} mood="happy" /></Stage>
      {t >= tInv && (
        <div style={{ position: "absolute", top: 330, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${pop(t, tInv)}) rotate(-2deg)` }}>
          <Invoice no="#0048" who="Herrn Krause" amount="850,00 €"
            stamp={t >= tSame ? (
              <div style={{ position: "absolute", right: -20, top: -30, border: `6px solid ${BRAND.red}`, background: "rgba(255,255,255,0.9)", color: BRAND.red, fontWeight: 900, fontSize: 36,
                padding: "4px 16px", borderRadius: 10, transform: `rotate(12deg) scale(${pop(t, tSame, 8, 300)})` }}>DERSELBE KUNDE</div>
            ) : null} />
        </div>
      )}
      {t >= tSame && <Chip s={pop(t, tSame + 0.2)} bg={BRAND.red} top={720} size={54}>Offen: {flip ? "1.700 €" : "850 €"}</Chip>}
    </Cam>
  );
};

/* ---------- 6. Cliffhanger ---------- */
export const EndScene: React.FC<{ t: number }> = ({ t }) => {
  const s = scene("end");
  const p1 = pop(t, s.start + 0.05, 9, 220);
  const p2 = pop(t, wordAt("n8b", "Termine") - 0.1);
  const tClash = wordAt("n8b", "gleichzeitig");
  const tF = wordAt("n8b", "gleichzeitig") + 0.45;
  const p3 = pop(t, tF, 9, 220);
  const pulse = t > tF + 0.4 ? 1 + 0.05 * Math.sin((t - tF) * 10) : 1;
  const clash = t >= tClash ? 0.5 + 0.5 * Math.sin((t - tClash) * 14) : 0;
  return (
    <Cam t={t} t0={s.start}>
      <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 35%, ${BRAND.bg2}, ${BRAND.bg} 70%)` }} />
      <div style={{ position: "absolute", top: 300, left: 0, right: 0, textAlign: "center", transform: `scale(${p1})` }}>
        <Big size={200} color={BRAND.green}>TEIL 3</Big>
      </div>
      <div style={{ position: "absolute", top: 540, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${p2}) rotate(-2deg)` }}>
        <div style={{ width: 640, background: "#fff", borderRadius: 26, padding: "26px 30px", fontFamily, boxShadow: "0 30px 90px rgba(0,0,0,0.55)" }}>
          <div style={{ fontSize: 28, fontWeight: 800, color: "#6A7A72", marginBottom: 14 }}>Dienstag · Max</div>
          <div style={{ position: "relative", height: 230 }}>
            <div style={{ position: "absolute", left: 0, top: 10, fontSize: 26, fontWeight: 800, color: "#999" }}>10:00</div>
            <div style={{ position: "absolute", left: 110, right: 120, top: 0, height: 150, background: "#DDF3E7", borderLeft: `8px solid ${BRAND.greenDeep}`, borderRadius: 14, padding: 14, fontSize: 28, fontWeight: 800, color: "#0E1A14" }}>Garten · Fam. Müller</div>
            <div style={{ position: "absolute", left: 200, right: 0, top: 70, height: 150, background: "#FFE3E0", borderLeft: `8px solid ${BRAND.red}`, borderRadius: 14, padding: 14, fontSize: 28, fontWeight: 800, color: "#0E1A14",
              boxShadow: `0 0 0 ${6 * clash}px rgba(255,90,78,0.6)` }}>Hecke · Hr. Schmidt</div>
          </div>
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
