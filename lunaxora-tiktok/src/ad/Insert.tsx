import React from "react";
import { AbsoluteFill, OffthreadVideo, random, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import cfg2 from "./insert.json";
import cfg3 from "./insert3.json";
const cfg = cfg2;
import { clamp, ease, easeIn, font, G, Icon, Logo, sp } from "../garden/ui";

/* YouTube-Werbung v2: neuer Teil nach der Hook-Frage, im Look der Vorlage (Schwarz, grünes Leuchten, Handy mit App).
   „Eine App, die dein Unternehmen analysiert … dir die nächsten Schritte zum Erfolg zeigt … und dich Schritt für Schritt zu deinem Ziel bringt.“ */
export const AD_FPS = 60;
export const ORIG_FRAMES = 1470; // 24,5 s Vorlage bei 60 fps
export const CUT = 113; // 1,883 s: Hook-Frage ist zu Ende, Bild schon fast dunkel
export const INSERT_FRAMES = Math.round(cfg.end * AD_FPS);
export const AD2_FRAMES = ORIG_FRAMES + INSERT_FRAMES;


/* ---------- Hintergrund wie in der Vorlage ---------- */
export const AdBg: React.FC<{ t: number; q?: boolean }> = ({ t, q = false }) => (
  <Bg t={t} q={q} />
);
const Bg: React.FC<{ t: number; q?: boolean }> = ({ t, q = false }) => (
  <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
    <div style={{ position: "absolute", left: (q ? 1300 : 540) - 760 + Math.sin(t * 0.6) * 40, top: (q ? 540 : 1000) - 900, width: 1520, height: 1800, borderRadius: "50%",
      background: `radial-gradient(ellipse at center, rgba(${G.rgb},0.30) 0%, rgba(${G.rgb},0.12) 35%, rgba(0,0,0,0) 68%)` }} />
    {Array.from({ length: 26 }, (_, i) => {
      const x = random(`ax${i}`) * (q ? 1920 : 1080), y0 = random(`ay${i}`) * (q ? 1080 : 1920), s = 6 + random(`as${i}`) * 10;
      const y = (y0 - t * (12 + random(`av${i}`) * 20) + 1920) % (q ? 1080 : 1920);
      return <div key={i} style={{ position: "absolute", left: x, top: y, width: s, height: s, borderRadius: 2, background: G.mint, opacity: 0.1 + 0.25 * random(`ao${i}`), transform: `rotate(${t * 20 + i * 17}deg)` }} />;
    })}
  </AbsoluteFill>
);

/* Überschrift: weiße Zeile + Mint-Box, wie „Frag die KI Luna: / Umsatz“ */
const Head: React.FC<{ lt: number; d: number; a: string; b: string; q?: boolean }> = ({ lt, d, a, b, q = false }) => {
  const p1 = ease(lt, 0.0, 0.35);
  const p2 = sp(lt, 0.12, 13, 190);
  const box = ease(lt, 0.15, 0.45);
  const out = easeIn(lt, d - 0.2, d);
  return (
    <div style={{ position: "absolute", top: q ? 262 : 352, left: q ? 100 : 40, right: q ? 960 : 40, textAlign: q ? "left" : "center", fontFamily: font, opacity: 1 - out, filter: out > 0.01 ? `blur(${out * 10}px)` : undefined }}>
      <div style={{ fontSize: 68, fontWeight: 800, letterSpacing: -1.5, color: "#fff", opacity: p1, transform: `translateY(${(1 - p1) * 20}px)`, filter: p1 < 0.99 ? `blur(${(1 - p1) * 8}px)` : undefined }}>{a}</div>
      <div style={{ display: "inline-block", marginTop: 8, position: "relative", padding: "0 22px", transform: `scale(${0.85 + 0.15 * p2})`, transformOrigin: q ? "left center" : "center" }}>
        <div style={{ position: "absolute", inset: "6px 0 2px 0", borderRadius: 18, background: G.mint, transformOrigin: "left center", transform: `scaleX(${box})`, boxShadow: `0 0 ${50 * box}px rgba(${G.rgb},0.55)` }} />
        <span style={{ position: "relative", fontSize: 92, fontWeight: 900, letterSpacing: -2.5, color: box > 0.5 ? "#06130d" : "#fff" }}>{b}</span>
      </div>
    </div>
  );
};

/* Handy-Rahmen wie in der Vorlage */
const Phone: React.FC<{ t: number; enter: number; children: React.ReactNode; q?: boolean }> = ({ t, enter, children, q = false }) => (
  <div style={{ position: "absolute", left: q ? 980 : 140, top: (q ? 90 : 640) + (1 - enter) * 500, width: q ? 760 : 800, height: q ? 1300 : 1420, borderRadius: 96, background: "#030504",
    border: "3px solid rgba(255,255,255,0.10)", boxShadow: `0 0 90px rgba(${G.rgb},0.28), inset 0 0 0 10px #0b0f0d`, overflow: "hidden", transform: `rotate(${Math.sin(t * 0.8) * 0.6}deg)` }}>
    {children}
  </div>
);
const Card: React.FC<{ style?: React.CSSProperties; children: React.ReactNode; glow?: number }> = ({ style, children, glow = 0 }) => (
  <div style={{ borderRadius: 30, background: "linear-gradient(180deg, #151a18, #0e1211)", border: `2px solid ${glow > 0 ? `rgba(${G.rgb},${0.35 + 0.4 * glow})` : "rgba(255,255,255,0.07)"}`,
    boxShadow: glow > 0 ? `0 0 ${40 * glow}px rgba(${G.rgb},0.35)` : "none", fontFamily: font, color: "#fff", ...style }}>{children}</div>
);
const Note: React.FC<{ text: string; o: number; q?: boolean; v3?: boolean }> = ({ text, o, q = false, v3 = false }) => (
  <div style={{ position: "absolute", left: q ? 100 : 0, right: q ? undefined : 0, top: q ? 570 : v3 ? 578 : 1545, display: "flex", justifyContent: q ? "flex-start" : "center", opacity: o }}>
    <span style={{ padding: "7px 16px", borderRadius: 12, background: "rgba(0,0,0,0.72)", fontFamily: font, fontSize: v3 ? 24 : 25, fontWeight: 600, color: v3 ? "rgba(255,255,255,0.72)" : "rgba(255,255,255,0.85)" }}>{text}</span>
  </div>
);
const Spinner: React.FC<{ t: number; done: number }> = ({ t, done }) => (
  <div style={{ width: 46, height: 46, position: "relative" }}>
    {done < 1 && <div style={{ position: "absolute", inset: 0, borderRadius: 99, border: `5px solid rgba(${G.rgb},0.2)`, borderTopColor: G.mint, transform: `rotate(${t * 720}deg)`, opacity: 1 - done }} />}
    <div style={{ position: "absolute", inset: 0, borderRadius: 99, background: G.mint, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${done})` }}>
      <Icon name="check" s={30} color="#03120b" w={3.4} />
    </div>
  </div>
);

/* ---------- 1. Analyse ---------- */
const ROWS = [
  { ic: "chart", n: "Umsatz", v: "1.840 € von 3.000 €" },
  { ic: "users", n: "Kunden", v: "390 € noch offen" },
  { ic: "cal", n: "Organisation", v: "3 Aufgaben heute" },
  { ic: "social", n: "Social Media", v: "Top-Post: Hecke vorher/nachher" },
];
const Analyse: React.FC<{ t: number; lt: number; v3?: boolean }> = ({ t, lt, v3 = false }) => {
  const scan = ((lt - 0.25) / 1.6) % 1;
  return (
    <div style={{ position: "absolute", inset: 0, padding: "70px 46px" }}>
      <div style={{ fontFamily: font, color: "rgba(255,255,255,0.5)", fontSize: 24 }}>Dienstag, 24. November</div>
      <div style={{ fontFamily: font, color: "#fff", fontSize: 44, fontWeight: 700, marginTop: 6 }}>Guten Abend, Lena</div>
      <div style={{ fontFamily: font, color: "rgba(255,255,255,0.5)", fontSize: 24, marginTop: 2 }}>Berger Gartenservice</div>
      <div style={{ marginTop: 34, display: "flex", alignItems: "center", gap: 14, fontFamily: font, fontSize: 26, fontWeight: 700, color: G.mintText }}>
        <div style={{ width: 14, height: 14, borderRadius: 9, background: G.mint, boxShadow: `0 0 14px ${G.mint}`, opacity: 0.5 + 0.5 * Math.sin(t * 8) }} />
        {v3 ? (lt < 1.6 ? "Luna wertet deine Zahlen aus …" : "Überblick fertig") : lt < 1.6 ? "Lunaxora analysiert dein Unternehmen …" : "Analyse fertig"}
      </div>
      <div style={{ marginTop: 22, display: "flex", flexDirection: "column", gap: 18 }}>
        {ROWS.map((r, i) => {
          const at = 0.25 + i * 0.28;
          const p = sp(lt, at, 15, 170);
          const done = sp(lt, at + 0.45, 12, 220);
          return (
            <div key={r.n} style={{ opacity: clamp(p * 1.5), transform: `translateX(${(1 - p) * 80}px)` }}>
              <Card glow={done > 0.5 ? 0.4 : 0} style={{ padding: "22px 26px", display: "flex", alignItems: "center", gap: 20 }}>
                <div style={{ width: 70, height: 70, borderRadius: 20, background: `rgba(${G.rgb},0.14)`, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name={r.ic} s={40} color={G.mintText} w={2} /></div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 32, fontWeight: 800 }}>{r.n}</div>
                  <div style={{ fontSize: 24, color: "rgba(255,255,255,0.6)", opacity: clamp(done * 1.4) }}>{r.v}</div>
                </div>
                <Spinner t={t} done={done} />
              </Card>
            </div>
          );
        })}
      </div>
      {lt > 0.25 && lt < 1.9 && (
        <div style={{ position: "absolute", left: 0, right: 0, top: 260 + scan * 700, height: 120, background: `linear-gradient(180deg, rgba(${G.rgb},0) 0%, rgba(${G.rgb},0.22) 70%, rgba(${G.rgb},0.7) 100%)`, borderBottom: `3px solid ${G.mint}`, boxShadow: `0 8px 30px rgba(${G.rgb},0.6)` }} />
      )}
    </div>
  );
};

/* ---------- 2. Nächste Schritte ---------- */
const STEPS3 = [
  { n: "Angebot Brandt nachfassen", s: "Wichtig · von dir markiert" },
  { n: "Mehmet Kaya an 390 € erinnern", s: "Zahlung noch offen" },
  { n: "Post „Hecke vorher/nachher“ planen", s: "Lief zuletzt am besten" },
];
const STEPS = [
  { n: "Angebot Brandt nachfassen", s: "Wichtig · heute" },
  { n: "Mehmet Kaya an 390 € erinnern", s: "Rechnung überfällig" },
  { n: "Post „Hecke vorher/nachher“ planen", s: "Lief zuletzt am besten" },
];
const Schritte: React.FC<{ t: number; lt: number; v3?: boolean }> = ({ lt, v3 = false }) => (
  <div style={{ position: "absolute", inset: 0, padding: "70px 46px" }}>
    <div style={{ fontFamily: font, color: "#fff", fontSize: 42, fontWeight: 800 }}>Deine nächsten Schritte</div>
    <div style={{ fontFamily: font, color: "rgba(255,255,255,0.55)", fontSize: 24, marginTop: 6 }}>{v3 ? "Heute zu tun · aus Kunden, Aufträgen & Posts" : "Aus deinen Zahlen, sortiert nach Wirkung"}</div>
    <div style={{ marginTop: 34, display: "flex", flexDirection: "column", gap: 20 }}>
      {(v3 ? STEPS3 : STEPS).map((st, i) => {
        const at = 0.15 + i * 0.32;
        const p = sp(lt, at, 14, 170);
        const first = i === 0;
        const pulse = first ? 0.5 + 0.5 * Math.sin(lt * 5) : 0;
        return (
          <div key={st.n} style={{ opacity: clamp(p * 1.5), transform: `translateY(${(1 - p) * 60}px) scale(${0.92 + 0.08 * p})` }}>
            <Card glow={first ? 0.6 + 0.4 * pulse : 0} style={{ padding: "26px 26px", display: "flex", alignItems: "center", gap: 22 }}>
              <div style={{ width: 66, height: 66, borderRadius: 99, background: first ? G.mint : `rgba(${G.rgb},0.16)`, color: first ? "#03120b" : G.mintText, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 900 }}>{i + 1}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 30, fontWeight: 800, lineHeight: 1.15 }}>{st.n}</div>
                <div style={{ fontSize: 23, color: first ? G.mintText : "rgba(255,255,255,0.55)", marginTop: 4 }}>{st.s}</div>
              </div>
              <Icon name="arrow" s={38} color={first ? G.mint : "rgba(255,255,255,0.35)"} w={2.6} />
            </Card>
          </div>
        );
      })}
    </div>
  </div>
);

/* ---------- 3. Schritt für Schritt zum Ziel ---------- */
const Ziel: React.FC<{ t: number; lt: number }> = ({ lt }) => {
  const ticks = [0.35, 0.75, 1.15].map((a) => sp(lt, a, 12, 220));
  const prog = 0.61 + 0.08 * ticks[0] + 0.08 * ticks[1] + 0.08 * ticks[2];
  const flag = sp(lt, 1.45, 10, 200);
  return (
    <div style={{ position: "absolute", inset: 0, padding: "70px 46px" }}>
      <Card style={{ padding: "28px 30px" }} glow={0.3}>
        <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: 2, color: "rgba(255,255,255,0.55)" }}>DEIN ZIEL · NOVEMBER</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 14, marginTop: 6 }}>
          <span style={{ fontSize: 60, fontWeight: 900, color: G.mintText }}>3.000 €</span>
          <span style={{ fontSize: 28, color: "rgba(255,255,255,0.6)" }}>Umsatz</span>
        </div>
        <div style={{ height: 22, borderRadius: 99, background: "rgba(255,255,255,0.08)", marginTop: 16, overflow: "hidden" }}>
          <div style={{ width: `${prog * 100}%`, height: "100%", borderRadius: 99, background: `linear-gradient(90deg, ${G.mint}, ${G.mintText})`, boxShadow: `0 0 24px rgba(${G.rgb},0.7)` }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, fontSize: 24, color: "rgba(255,255,255,0.6)" }}><span>Schritt für Schritt</span><span style={{ color: G.mintText, fontWeight: 800 }}>Im Plan</span></div>
      </Card>
      <div style={{ position: "relative", marginTop: 40, height: 470 }}>
        <div style={{ position: "absolute", left: 32, top: 30, width: 6, height: 400, borderRadius: 4, background: "rgba(255,255,255,0.1)" }} />
        <div style={{ position: "absolute", left: 32, top: 30, width: 6, height: 400 * clamp(ease(lt, 0.3, 1.5)), borderRadius: 4, background: G.mint, boxShadow: `0 0 16px ${G.mint}` }} />
        {STEPS.map((st, i) => (
          <div key={st.n} style={{ position: "absolute", left: 0, top: i * 130, display: "flex", alignItems: "center", gap: 24 }}>
            <div style={{ width: 70, height: 70, borderRadius: 99, background: ticks[i] > 0.5 ? G.mint : "#101614", border: `3px solid ${ticks[i] > 0.5 ? G.hot : `rgba(${G.rgb},0.5)`}`, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${1 + 0.15 * Math.max(0, ticks[i] - 1) + (ticks[i] > 0 && ticks[i] < 1 ? 0.1 : 0)})` }}>
              {ticks[i] > 0.5 ? <Icon name="check" s={40} color="#03120b" w={3.2} /> : <span style={{ fontFamily: font, fontSize: 30, fontWeight: 900, color: G.mintText }}>{i + 1}</span>}
            </div>
            <span style={{ fontFamily: font, fontSize: 29, fontWeight: 700, color: ticks[i] > 0.5 ? "#fff" : "rgba(255,255,255,0.6)", textDecoration: "none" }}>{st.n}</span>
          </div>
        ))}
        <div style={{ position: "absolute", left: 0, top: 3 * 130, display: "flex", alignItems: "center", gap: 24, transform: `scale(${flag})`, transformOrigin: "35px 35px" }}>
          <div style={{ width: 70, height: 70, borderRadius: 99, background: `radial-gradient(circle, ${G.mintText}, ${G.mint})`, boxShadow: `0 0 40px ${G.mint}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width={38} height={38} viewBox="0 0 24 24" fill="none" stroke="#03120b" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></svg>
          </div>
          <span style={{ fontFamily: font, fontSize: 34, fontWeight: 900, color: G.mintText }}>Dein Ziel</span>
        </div>
      </div>
    </div>
  );
};

/* ---------- 3. (v3) Schritt für Schritt zum Ziel: Plan, Ziel noch nicht erreicht ---------- */
const Ziel3: React.FC<{ t: number; lt: number }> = ({ lt }) => {
  const prog = 0.613 * ease(lt, 0.15, 0.9);
  const done1 = sp(lt, 0.45, 12, 220);
  const next = sp(lt, 0.75, 14, 200);
  const flag = sp(lt, 1.05, 12, 200);
  const pulse = 0.5 + 0.5 * Math.sin(lt * 6);
  return (
    <div style={{ position: "absolute", inset: 0, padding: "70px 46px" }}>
      <Card style={{ padding: "28px 30px" }} glow={0.3}>
        <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: 2, color: "rgba(255,255,255,0.55)" }}>DEIN ZIEL · NOVEMBER</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 14, marginTop: 6 }}>
          <span style={{ fontSize: 60, fontWeight: 900, color: G.mintText }}>3.000 €</span>
          <span style={{ fontSize: 28, color: "rgba(255,255,255,0.6)" }}>Umsatz</span>
        </div>
        <div style={{ height: 22, borderRadius: 99, background: "rgba(255,255,255,0.08)", marginTop: 16, overflow: "hidden" }}>
          <div style={{ width: `${prog * 100}%`, height: "100%", borderRadius: 99, background: `linear-gradient(90deg, ${G.mint}, ${G.mintText})`, boxShadow: `0 0 24px rgba(${G.rgb},0.7)` }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, fontSize: 24, color: "rgba(255,255,255,0.6)" }}>
          <span>{Math.round(1840 * ease(lt, 0.15, 0.9)).toLocaleString("de-DE")} € erreicht</span><span style={{ color: G.mintText, fontWeight: 800 }}>noch 1.160 €</span>
        </div>
      </Card>
      <div style={{ position: "relative", marginTop: 40, height: 470 }}>
        <div style={{ position: "absolute", left: 32, top: 30, width: 6, height: 400, borderRadius: 4, background: "rgba(255,255,255,0.1)" }} />
        <div style={{ position: "absolute", left: 32, top: 30, width: 6, height: 130 * clamp(ease(lt, 0.4, 0.9)), borderRadius: 4, background: G.mint, boxShadow: `0 0 16px ${G.mint}` }} />
        {STEPS3.map((st, i) => {
          const isDone = i === 0 && done1 > 0.5;
          const isNext = i === 1 && next > 0.5;
          return (
            <div key={st.n} style={{ position: "absolute", left: 0, top: i * 130, display: "flex", alignItems: "center", gap: 24 }}>
              <div style={{ width: 70, height: 70, borderRadius: 99, background: isDone ? G.mint : "#101614", border: `3px solid ${isDone ? G.hot : isNext ? G.mint : `rgba(${G.rgb},0.4)`}`,
                boxShadow: isNext ? `0 0 ${18 + 20 * pulse}px rgba(${G.rgb},0.7)` : "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {isDone ? <Icon name="check" s={40} color="#03120b" w={3.2} /> : <span style={{ fontFamily: font, fontSize: 30, fontWeight: 900, color: G.mintText }}>{i + 1}</span>}
              </div>
              <div style={{ fontFamily: font }}>
                <div style={{ fontSize: 29, fontWeight: 700, color: isDone || isNext ? "#fff" : "rgba(255,255,255,0.6)" }}>{st.n}</div>
                {isNext && <div style={{ fontSize: 22, fontWeight: 800, color: G.mintText, opacity: next }}>Als Nächstes</div>}
              </div>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 0, top: 3 * 130, display: "flex", alignItems: "center", gap: 24, transform: `scale(${flag})`, transformOrigin: "35px 35px" }}>
          <div style={{ width: 70, height: 70, borderRadius: 99, background: "#101614", border: `3px dashed ${G.mint}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width={36} height={36} viewBox="0 0 24 24" fill="none" stroke={G.mint} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></svg>
          </div>
          <span style={{ fontFamily: font, fontSize: 32, fontWeight: 900, color: G.mintText }}>Ziel: 3.000 €</span>
        </div>
      </div>
    </div>
  );
};

/* ---------- eingefügter Teil ---------- */
export const AdInsert: React.FC<{ quer?: boolean; v3?: boolean }> = ({ quer = false, v3 = false }) => {
  const frame = useCurrentFrame();
  const t = frame / AD_FPS;
  const C = v3 ? cfg3 : cfg2;
  const B = C.beats;
  const end = C.end;
  const idx = t >= B[2] ? 2 : t >= B[1] ? 1 : 0;
  const bs = B[idx];
  const be = idx < 2 ? B[idx + 1] : end;
  const lt = t - bs;
  const fadeIn = ease(t, 0, 0.3);
  const fadeOut = 1 - easeIn(t, end - 0.25, end);
  const phoneIn = sp(t, 0.05, 15, 120);
  // Handy-Inhalt wechselt mit kurzem Wisch
  const sw = idx > 0 ? ease(lt, 0, 0.3) : 1;
  const prevOut = idx > 0 ? 1 - ease(lt, 0, 0.22) : 0;
  const heads = [["Analysiert dein", "Unternehmen"], ["Zeigt dir die", "nächsten Schritte"], ["Schritt für Schritt", "zu deinem Ziel"]];
  const Views: React.FC<{ t: number; lt: number; v3?: boolean }>[] = [Analyse, Schritte, v3 ? Ziel3 : Ziel];
  const Cur = Views[idx];
  const Prev = idx > 0 ? Views[idx - 1] : null;
  const vis = fadeIn * fadeOut;
  return (
    <AbsoluteFill style={{ background: "#000", opacity: v3 ? 1 : vis }}>
      <Bg t={t} q={quer} />
      <AbsoluteFill style={{ opacity: v3 ? vis : 1 }}>
      <div style={{ position: "absolute", top: quer ? 200 : 292, left: quer ? 100 : 0, right: quer ? undefined : 0, display: "flex", justifyContent: quer ? "flex-start" : "center" }}><Logo w={200} glow={0.2} /></div>
      <Head key={idx} lt={lt} d={be - bs} a={heads[idx][0]} b={heads[idx][1]} q={quer} />
      <Phone t={t} enter={phoneIn} q={quer}>
        {Prev && prevOut > 0 && <div style={{ position: "absolute", inset: 0, opacity: prevOut, transform: `translateX(${-(1 - prevOut) * 120}px)` }}><Prev t={t} lt={t - B[idx - 1]} v3={v3} /></div>}
        <div style={{ position: "absolute", inset: 0, opacity: sw, transform: `translateX(${(1 - sw) * 140}px)` }}><Cur t={t} lt={lt} v3={v3} /></div>
      </Phone>
      <Note text="App-Vorschau mit Beispieldaten · noch in Entwicklung" o={clamp(phoneIn * 1.2)} q={quer} v3={v3} />
      </AbsoluteFill>
      {C.vo && <Sequence from={Math.round(C.voAt * AD_FPS)} layout="none"><Audio src={staticFile(C.vo)} volume={v3 ? 1.0 : 0.92} /></Sequence>}
    </AbsoluteFill>
  );
};

/* ---------- ganze Werbung: Vorlage bis zur Hook-Frage, neuer Teil, Rest der Vorlage ---------- */
const SRC = "ad/vorlage-hochkant.mp4";
export const AdV2Hoch: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <Sequence durationInFrames={CUT}>
      <OffthreadVideo src={staticFile(SRC)} />
    </Sequence>
    <Sequence from={CUT} durationInFrames={INSERT_FRAMES}>
      <AdInsert />
    </Sequence>
    <Sequence from={CUT + INSERT_FRAMES} durationInFrames={ORIG_FRAMES - CUT}>
      <OffthreadVideo src={staticFile(SRC)} startFrom={CUT} />
    </Sequence>
  </AbsoluteFill>
);

/* Querformat 16:9: gleiche Stimme, gleiche Schnittstelle, Layout wie die Quer-Vorlage */
const SRC_Q = "ad/vorlage-quer.mp4";
const AdInsertQuer: React.FC = () => <AdInsert quer />;
export const AdV2Quer: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <Sequence durationInFrames={CUT}>
      <OffthreadVideo src={staticFile(SRC_Q)} />
    </Sequence>
    <Sequence from={CUT} durationInFrames={INSERT_FRAMES}>
      <AdInsertQuer />
    </Sequence>
    <Sequence from={CUT + INSERT_FRAMES} durationInFrames={ORIG_FRAMES - CUT}>
      <OffthreadVideo src={staticFile(SRC_Q)} startFrom={CUT} />
    </Sequence>
  </AbsoluteFill>
);
