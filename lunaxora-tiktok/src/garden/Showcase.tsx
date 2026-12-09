import React from "react";
import { AbsoluteFill, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import timing from "./timing.json";
import { Badge, Bg, clamp, Dock, ease, easeIn, font, FPS, G, Glass, Icon, leave, Logo, Luna, rise, sp, Tap, Thumb, Title } from "./ui";

/* Lunaxora-Feature-Animation: Logo → Luna → Social Media → Kunden & Termine → Finanzen → Gründer-Fahrplan → Warteliste.
   Beat-Längen kommen aus timing.json (an den Sprechtext angepasst); Ereignisse in einem Beat skalieren mit. */
const NOMINAL: Record<string, number> = { logo: 2.3, luna: 2.8, social: 2.1, kunden: 2.1, finanzen: 2.3, fahrplan: 2.1, cta: 3.8 };
let acc = 0;
export const SHOW = timing.beats.map((b) => {
  const start = acc;
  acc += b.d;
  return { ...b, start, k: clamp(b.d / NOMINAL[b.id], 0.75, 1.6) };
});
export const SHOW_SECONDS = acc;
export const SHOW_FRAMES = Math.ceil(acc * FPS);

type BP = { lt: number; d: number; k: number };
const DOCK_POS: Record<string, number> = { luna: 0, social: 1, kunden: 2, finanzen: 3, fahrplan: 4 };

/* ---------- Hilfen ---------- */
const typed = (s: string, lt: number, a: number, b: number) => s.slice(0, Math.round(s.length * clamp((lt - a) / (b - a))));
const count = (to: number, lt: number, a: number, b: number) => Math.round(to * ease(lt, a, b));
const euro = (n: number) => n.toLocaleString("de-DE") + " €";
const Row: React.FC<{ style?: React.CSSProperties; children: React.ReactNode }> = ({ style, children }) => <div style={{ display: "flex", alignItems: "center", ...style }}>{children}</div>;
const Card3D: React.FC<{ lt: number; at: number; y: number; children: React.ReactNode; tilt?: number }> = ({ lt, at, y, children, tilt = 1 }) => {
  const p = sp(lt, at, 17, 120);
  const q = ease(lt, at, at + 0.45);
  return (
    <div style={{ position: "absolute", top: y, left: 0, right: 0, display: "flex", justifyContent: "center", perspective: 1800, opacity: clamp(q * 1.6),
      filter: q < 0.995 ? `blur(${(1 - q) * 12}px)` : undefined }}>
      <div style={{ transform: `translateY(${(1 - p) * 160}px) rotateX(${(1 - p) * 24 * tilt + Math.sin(lt * 1.3) * 1.2}deg) rotateY(${Math.sin(lt * 0.9) * 2.2}deg) scale(${0.9 + 0.1 * p})`, transformOrigin: "50% 0%" }}>{children}</div>
    </div>
  );
};
const Toggle: React.FC<{ on: number }> = ({ on }) => (
  <div style={{ width: 92, height: 54, borderRadius: 99, background: on > 0.5 ? G.mint : "rgba(255,255,255,0.14)", position: "relative", boxShadow: on > 0.5 ? `0 0 24px rgba(${G.rgb},0.5)` : "none" }}>
    <div style={{ position: "absolute", top: 5, left: 5 + on * 38, width: 44, height: 44, borderRadius: 99, background: "#fff", boxShadow: "0 3px 8px rgba(0,0,0,0.35)" }} />
  </div>
);
const Btn: React.FC<{ done: boolean; label: string; doneLabel: string; w?: number; size?: number; press?: number }> = ({ done, label, doneLabel, w = 300, size = 32, press = 1 }) => (
  <div style={{ width: w, height: size * 2.3, borderRadius: 99, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontFamily: font, fontWeight: 800, fontSize: size,
    background: done ? `rgba(${G.rgb},0.16)` : G.mint, color: done ? G.mintText : "#03120b", border: done ? `2px solid rgba(${G.rgb},0.6)` : "2px solid transparent",
    boxShadow: done ? "none" : `0 10px 40px rgba(${G.rgb},0.45)`, transform: `scale(${press})` }}>
    {done && <Icon name="check" s={size * 1.1} color={G.mintText} w={3} />}{done ? doneLabel : label}
  </div>
);
const pressAt = (lt: number, at: number) => (lt > at && lt < at + 0.14 ? 0.92 : 1);

/* ---------- A1: Logo ---------- */
const BeatLogo: React.FC<BP> = ({ lt, d }) => {
  const rev = ease(lt, 0.22, 0.95);
  const sc = 1.16 - 0.16 * ease(lt, 0.15, 1.5);
  const flash = lt > 0.22 ? 0.18 * (1 - ease(lt, 0.22, 0.6)) : 0;
  return (
    <AbsoluteFill style={leave(lt, d)}>
      <div style={{ position: "absolute", top: 610, left: 0, right: 0, textAlign: "center", ...rise(lt, 0.7, 30) }}>
        <Badge><span style={{ width: 12, height: 12, borderRadius: 9, background: G.mint, boxShadow: `0 0 14px ${G.mint}` }} />Bald für iPhone, Android & Mac</Badge>
      </div>
      <div style={{ position: "absolute", top: 735, left: 0, right: 0, display: "flex", justifyContent: "center", transform: `scale(${sc})` }}>
        <div style={{ position: "relative" }}>
          <Logo w={860} reveal={rev} glow={0.55 + 0.25 * Math.sin(lt * 3)} />
          {rev > 0 && rev < 0.999 && (
            <div style={{ position: "absolute", top: -50, left: 860 * rev - 30, width: 60, height: 180, background: `linear-gradient(90deg, rgba(${G.rgb},0) 0%, ${G.hot} 50%, rgba(${G.rgb},0) 100%)`, filter: "blur(10px)", opacity: 0.95 }} />
          )}
        </div>
      </div>
      <Title t={lt} at={0.95} lines={["Dein ==Business==.", "Next Level."]} y={880} size={110} />
      <AbsoluteFill style={{ background: G.hot, opacity: flash, mixBlendMode: "screen" }} />
    </AbsoluteFill>
  );
};

/* ---------- A2: Luna ---------- */
const BeatLuna: React.FC<BP> = ({ lt, d, k }) => {
  const T = (x: number) => x * k;
  const ask = "Schreib eine Rechnung für Familie Weber.";
  const sent = lt > T(2.18);
  const dots = lt > T(1.08) && lt < T(1.3);
  return (
    <AbsoluteFill style={leave(lt, d)}>
      <Title t={lt} kicker="Luna · Deine KI-Assistentin" lines={["Sag einfach,", "was ==ansteht.=="]} y={190} size={94} />
      <Card3D lt={lt} at={0.12} y={700}>
        <Glass w={900} h={600} glow={0.4}>
          <div style={{ position: "absolute", left: 40, top: -150, ...rise(lt, 0.25, 60, 0.6) }}>
            <Luna t={lt} size={150} mood={lt > T(1.3) && lt < T(1.75) ? "talk" : "happy"} blinkAt={[T(0.9), T(2.0)]} />
          </div>
          <div style={{ position: "absolute", right: 34, top: 34, maxWidth: 680, ...rise(lt, T(0.3), 40) }}>
            <div style={{ padding: "20px 28px", borderRadius: "34px 34px 10px 34px", background: `rgba(${G.rgb},0.15)`, border: `1.5px solid rgba(${G.rgb},0.4)`, fontFamily: font, fontSize: 34, fontWeight: 600, lineHeight: 1.25 }}>
              {typed(ask, lt, T(0.35), T(1.0))}<span style={{ opacity: lt < T(1.05) && Math.floor(lt * 4) % 2 === 0 ? 1 : 0, color: G.mint }}>|</span>
            </div>
          </div>
          <div style={{ position: "absolute", left: 34, top: 162, ...rise(lt, T(1.08), 30) }}>
            <div style={{ padding: "18px 26px", borderRadius: "34px 34px 34px 10px", background: "rgba(255,255,255,0.07)", border: "1.5px solid rgba(255,255,255,0.1)", fontFamily: font, fontSize: 32, fontWeight: 600, color: "#fff" }}>
              {dots ? (
                <Row style={{ gap: 10, height: 40 }}>{[0, 1, 2].map((i) => <span key={i} style={{ width: 14, height: 14, borderRadius: 9, background: G.mintText, opacity: 0.35 + 0.65 * Math.abs(Math.sin(lt * 9 + i)) }} />)}</Row>
              ) : (
                <span>Gern! Hier ist dein <span style={{ color: G.mintText }}>Entwurf</span>:</span>
              )}
            </div>
          </div>
          <div style={{ position: "absolute", left: 34, right: 34, top: 262, ...rise(lt, T(1.35), 50, 0.9) }}>
            <div style={{ background: "#F7FAF8", borderRadius: 26, padding: "24px 30px", color: "#0B1210", fontFamily: font, boxShadow: "0 20px 60px rgba(0,0,0,0.5)" }}>
              <Row style={{ justifyContent: "space-between" }}>
                <span style={{ fontSize: 26, fontWeight: 800, letterSpacing: 3 }}>RECHNUNG</span>
                <span style={{ fontSize: 22, fontWeight: 800, padding: "6px 16px", borderRadius: 99, background: sent ? G.mint : "#E7ECEA", color: sent ? "#03120b" : "#5B6662" }}>{sent ? "✓ GESENDET" : "ENTWURF"}</span>
              </Row>
              <div style={{ fontSize: 24, color: "#5B6662", marginTop: 8 }}>An: <b style={{ color: "#0B1210" }}>Familie Weber</b> · Nr. 2026-031</div>
              <div style={{ height: 2, background: "#E3E9E6", margin: "16px 0" }} />
              <Row style={{ justifyContent: "space-between", fontSize: 28, fontWeight: 600 }}><span>Hecke schneiden + Grünschnitt</span><span>340,00 €</span></Row>
              <Row style={{ justifyContent: "space-between", fontSize: 30, fontWeight: 800, marginTop: 12 }}><span>Gesamt</span><span>340,00 €</span></Row>
            </div>
          </div>
          <Row style={{ position: "absolute", left: 34, right: 34, bottom: 30, justifyContent: "space-between", ...rise(lt, T(1.75), 30) }}>
            <span style={{ fontFamily: font, fontSize: 30, fontWeight: 600, color: "rgba(255,255,255,0.8)" }}>Luna: „Soll ich sie senden?“</span>
            <Btn done={sent} label="Bestätigen" doneLabel="Gesendet" w={290} size={30} press={pressAt(lt, T(2.1))} />
          </Row>
          <Tap t={lt} at={T(2.1)} x={836} y={560} />
          <div style={{ position: "absolute", right: 30, top: -48 }}><Badge tone="dim" size={18}>Beispieldaten</Badge></div>
        </Glass>
      </Card3D>
    </AbsoluteFill>
  );
};

/* ---------- A3: Social Media ---------- */
const BeatSocial: React.FC<BP> = ({ lt, d, k }) => {
  const T = (x: number) => x * k;
  const on1 = ease(lt, T(0.55), T(0.7));
  const on2 = ease(lt, T(0.72), T(0.87));
  const done = lt > T(1.32);
  return (
    <AbsoluteFill style={leave(lt, d)}>
      <Title t={lt} kicker="Social Media" lines={["Posts für TikTok", "& Insta ==planen.=="]} y={190} size={94} />
      <Card3D lt={lt} at={0.1} y={690}>
        <Glass w={900} h={600} glow={0.35}>
          <Row style={{ position: "absolute", left: 36, right: 36, top: 30, justifyContent: "space-between" }}>
            <span style={{ fontFamily: font, fontSize: 34, fontWeight: 800 }}>Beitrag planen</span>
            <Badge tone="dim" size={18}>Beispieldaten</Badge>
          </Row>
          <div style={{ position: "absolute", left: 36, top: 100, ...rise(lt, T(0.2), 40, 0.85) }}>
            <div style={{ position: "relative" }}>
              <Thumb src="garden/thumb_hecke.jpg" s={290} r={28} />
              <div style={{ position: "absolute", inset: 0, borderRadius: 28, background: "linear-gradient(180deg, rgba(0,0,0,0) 50%, rgba(0,0,0,0.6) 100%)" }} />
              <div style={{ position: "absolute", left: 18, bottom: 16, fontFamily: font, fontSize: 22, fontWeight: 700, color: "#fff" }}>▶ 0:21</div>
            </div>
          </div>
          <div style={{ position: "absolute", left: 360, right: 36, top: 104, fontFamily: font, ...rise(lt, T(0.3), 30) }}>
            <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: 2, color: "rgba(255,255,255,0.5)" }}>BESCHREIBUNG</div>
            <div style={{ fontSize: 30, fontWeight: 600, marginTop: 8, lineHeight: 1.25 }}>Hecke wieder in Form gebracht. <span style={{ color: G.mintText }}>#gartenservice</span></div>
          </div>
          {[["TikTok", on1, T(0.45)], ["Instagram", on2, T(0.55)]].map(([name, on, at], i) => (
            <Row key={i} style={{ position: "absolute", left: 360, right: 36, top: 268 + i * 76, justifyContent: "space-between", ...rise(lt, at as number, 24) }}>
              <span style={{ fontFamily: font, fontSize: 32, fontWeight: 700 }}>{name as string}</span>
              <Toggle on={on as number} />
            </Row>
          ))}
          <Row style={{ position: "absolute", left: 36, right: 36, bottom: 34, justifyContent: "space-between", ...rise(lt, T(0.85), 30) }}>
            <Row style={{ gap: 12, padding: "16px 24px", borderRadius: 99, background: "rgba(255,255,255,0.07)", border: "1.5px solid rgba(255,255,255,0.1)", fontFamily: font, fontSize: 30, fontWeight: 700 }}>
              <Icon name="cal" s={34} color={G.mintText} /> Fr., 18:00
            </Row>
            <Btn done={done} label="Einplanen" doneLabel="Eingeplant" w={320} size={30} press={pressAt(lt, T(1.25))} />
          </Row>
          <Tap t={lt} at={T(1.25)} x={800} y={535} />
          {done && (
            <div style={{ position: "absolute", left: 0, right: 0, top: -96, display: "flex", justifyContent: "center", ...rise(lt, T(1.35), 40) }}>
              <Badge tone="solid" size={24}>✓ Eingeplant · TikTok & Instagram · Fr., 18:00</Badge>
            </div>
          )}
        </Glass>
      </Card3D>
    </AbsoluteFill>
  );
};

/* ---------- A4: Kunden & Termine ---------- */
const KUNDEN = [
  { i: "FW", n: "Familie Weber", s: "Hecke + Grünschnitt", st: "Termin Fr.", hot: true },
  { i: "GG", n: "Grün & Gut", s: "Rasenpflege · 4 Gärten", st: "Angebot offen", hot: false },
  { i: "MK", n: "Mehmet Kaya", s: "Kaya Haustechnik", st: "Aktiv", hot: false },
];
const BeatKunden: React.FC<BP> = ({ lt, d, k }) => {
  const T = (x: number) => x * k;
  const drop = sp(lt, T(1.0), 12, 170);
  return (
    <AbsoluteFill style={leave(lt, d)}>
      <Title t={lt} kicker="Kunden & Termine" lines={["Jeder Kunde.", "Jeder ==Termin.=="]} y={190} size={94} />
      <Card3D lt={lt} at={0.1} y={660}>
        <Glass w={900} h={385} glow={0.3}>
          <Row style={{ position: "absolute", left: 36, right: 36, top: 26, justifyContent: "space-between" }}>
            <span style={{ fontFamily: font, fontSize: 32, fontWeight: 800 }}>Kunden</span>
            <Badge tone="dim" size={18}>Beispieldaten</Badge>
          </Row>
          {KUNDEN.map((c, i) => (
            <Row key={c.n} style={{ position: "absolute", left: 30, right: 30, top: 88 + i * 98, height: 88, padding: "0 10px", gap: 22, borderTop: i ? "1.5px solid rgba(255,255,255,0.06)" : "none", ...rise(lt, T(0.25 + i * 0.13), 40) }}>
              <div style={{ width: 64, height: 64, borderRadius: 99, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font, fontWeight: 800, fontSize: 24,
                background: c.hot ? G.mint : `rgba(${G.rgb},0.14)`, color: c.hot ? "#03120b" : G.mintText }}>{c.i}</div>
              <div style={{ flex: 1, fontFamily: font }}>
                <div style={{ fontSize: 32, fontWeight: 700 }}>{c.n}</div>
                <div style={{ fontSize: 24, color: "rgba(255,255,255,0.55)" }}>{c.s}</div>
              </div>
              <Badge tone={c.hot ? "mint" : "dim"} size={20}>{c.st}</Badge>
            </Row>
          ))}
        </Glass>
      </Card3D>
      <Card3D lt={lt} at={T(0.55)} y={1070} tilt={0.6}>
        <Glass w={900} h={230}>
          <Row style={{ position: "absolute", left: 36, right: 36, top: 22, justifyContent: "space-between", fontFamily: font }}>
            <span style={{ fontSize: 28, fontWeight: 800 }}>Termine · November</span>
            <Row style={{ gap: 10, ...rise(lt, T(1.25), 20) }}><Icon name="check" s={28} color={G.mintText} w={3} /><span style={{ fontSize: 22, fontWeight: 700, color: G.mintText }}>Apple & Google Kalender</span></Row>
          </Row>
          <Row style={{ position: "absolute", left: 36, right: 36, top: 76, justifyContent: "space-between" }}>
            {["Mo 10", "Di 11", "Mi 12", "Do 13", "Fr 14"].map((x, i) => (
              <div key={x} style={{ width: 156, height: 130, borderRadius: 20, background: i === 4 ? `rgba(${G.rgb},0.08)` : "rgba(255,255,255,0.04)", border: `1.5px solid ${i === 4 ? `rgba(${G.rgb},0.35)` : "rgba(255,255,255,0.06)"}`, position: "relative", fontFamily: font }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: "rgba(255,255,255,0.6)", padding: "10px 14px" }}>{x}</div>
                {i === 1 && <div style={{ position: "absolute", left: 8, right: 8, bottom: 10, height: 44, borderRadius: 12, background: "rgba(255,255,255,0.09)", fontSize: 17, fontWeight: 700, padding: "5px 9px", color: "rgba(255,255,255,0.7)", ...rise(lt, T(0.7), 20) }}>Rückruf</div>}
                {i === 2 && <div style={{ position: "absolute", left: 8, right: 8, bottom: 10, height: 44, borderRadius: 12, background: "rgba(255,255,255,0.09)", fontSize: 17, fontWeight: 700, padding: "5px 9px", color: "rgba(255,255,255,0.7)", ...rise(lt, T(0.78), 20) }}>Angebot</div>}
                {i === 4 && lt > T(1.0) && (
                  <div style={{ position: "absolute", left: 6, right: 6, bottom: 8, height: 72, borderRadius: 14, background: G.mint, color: "#03120b", padding: "6px 10px", fontSize: 18, fontWeight: 800, lineHeight: 1.15,
                    transform: `translateY(${(1 - drop) * -150}px)`, boxShadow: `0 10px 30px rgba(${G.rgb},0.5)` }}>9:00 Ausführung<br /><span style={{ fontWeight: 600 }}>Fam. Weber</span></div>
                )}
              </div>
            ))}
          </Row>
        </Glass>
      </Card3D>
    </AbsoluteFill>
  );
};

/* ---------- A5: Finanzen ---------- */
const BARS = [["Jun", 0.38], ["Jul", 0.52], ["Aug", 0.61], ["Sep", 0.57], ["Okt", 0.72], ["Nov", 0.86]] as const;
const BeatFinanzen: React.FC<BP> = ({ lt, d, k }) => {
  const T = (x: number) => x * k;
  const prog = ease(lt, T(0.35), T(1.1));
  const scan = clamp((lt - T(0.95)) / (0.5 * k));
  const caught = lt > T(1.5);
  return (
    <AbsoluteFill style={leave(lt, d)}>
      <Title t={lt} kicker="Finanzen & Steuern" lines={["Deine Zahlen.", "Immer ==im Griff.=="]} y={190} size={94} />
      <Card3D lt={lt} at={0.1} y={650}>
        <Glass w={900} h={400} glow={0.35}>
          <Row style={{ position: "absolute", left: 36, right: 36, top: 28, justifyContent: "space-between", fontFamily: font }}>
            <div>
              <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 2, color: "rgba(255,255,255,0.55)" }}>UMSATZ · NOVEMBER</div>
              <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: -3, marginTop: 2 }}>{euro(count(2460, lt, T(0.3), T(1.1)))}</div>
            </div>
            <Badge tone="dim" size={18}>Beispieldaten</Badge>
          </Row>
          <div style={{ position: "absolute", left: 36, top: 150, width: 420, fontFamily: font }}>
            <div style={{ height: 16, borderRadius: 99, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
              <div style={{ width: `${82 * prog}%`, height: "100%", borderRadius: 99, background: `linear-gradient(90deg, ${G.mint}, ${G.mintText})`, boxShadow: `0 0 20px rgba(${G.rgb},0.6)` }} />
            </div>
            <Row style={{ justifyContent: "space-between", marginTop: 10, fontSize: 24, color: "rgba(255,255,255,0.6)" }}><span>Ziel 3.000 €</span><span style={{ color: G.mintText, fontWeight: 700 }}>Im Plan</span></Row>
          </div>
          <Row style={{ position: "absolute", right: 36, bottom: 30, gap: 14, alignItems: "flex-end", height: 300 }}>
            {BARS.map(([m, h], i) => {
              const g = sp(lt, T(0.25 + i * 0.07), 14, 140);
              const last = i === BARS.length - 1;
              return (
                <div key={m} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                  <div style={{ width: 52, height: 220 * h * g, borderRadius: 14, background: last ? `linear-gradient(180deg, ${G.mintText}, ${G.mint})` : "rgba(255,255,255,0.16)", boxShadow: last ? `0 0 30px rgba(${G.rgb},0.6)` : "none" }} />
                  <span style={{ fontFamily: font, fontSize: 20, fontWeight: 700, color: last ? G.mintText : "rgba(255,255,255,0.5)" }}>{m}</span>
                </div>
              );
            })}
          </Row>
          <div style={{ position: "absolute", left: 36, bottom: 34, fontFamily: font, fontSize: 24, color: "rgba(255,255,255,0.55)", ...rise(lt, T(0.6), 20) }}>Einnahmen · Ausgaben · Gewinn</div>
        </Glass>
      </Card3D>
      <Row style={{ position: "absolute", top: 1078, left: 90, right: 90, justifyContent: "space-between" }}>
        <div style={rise(lt, T(0.55), 60, 0.88)}>
          <Glass w={436} h={236}>
            <div style={{ position: "absolute", left: 30, top: 26, fontFamily: font }}>
              <Row style={{ gap: 12 }}><Icon name="jar" s={40} color={G.mintText} /><span style={{ fontSize: 26, fontWeight: 800 }}>Steuer-Topf</span></Row>
              <div style={{ fontSize: 22, color: "rgba(255,255,255,0.55)", marginTop: 14 }}>Zurücklegen</div>
              <div style={{ fontSize: 58, fontWeight: 800, letterSpacing: -2, color: G.mintText }}>{euro(count(410, lt, T(0.7), T(1.3)))}</div>
            </div>
          </Glass>
        </div>
        <div style={rise(lt, T(0.68), 60, 0.88)}>
          <Glass w={436} h={236}>
            <div style={{ position: "absolute", left: 30, top: 26, right: 30, fontFamily: font }}>
              <Row style={{ gap: 12 }}><Icon name="camera" s={40} color={G.mintText} /><span style={{ fontSize: 26, fontWeight: 800 }}>Beleg per Foto</span></Row>
              <div style={{ marginTop: 14, height: 120, borderRadius: 16, background: "#F2F5F3", position: "relative", overflow: "hidden", padding: "12px 16px", color: "#27302C" }}>
                <div style={{ fontSize: 18, fontWeight: 800 }}>TANKSTELLE</div>
                {[0.9, 0.7, 0.8].map((w, i) => <div key={i} style={{ height: 8, width: `${w * 100}%`, borderRadius: 4, background: "#D5DCD8", marginTop: 9 }} />)}
                {scan > 0 && scan < 1 && <div style={{ position: "absolute", left: 0, right: 0, top: scan * 120 - 4, height: 8, background: G.mint, boxShadow: `0 0 20px ${G.mint}` }} />}
                {caught && (
                  <div style={{ position: "absolute", inset: 0, background: "rgba(3,18,11,0.82)", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, color: G.mintText, fontSize: 30, fontWeight: 800, ...rise(lt, T(1.5), 10) }}>
                    <Icon name="check" s={34} color={G.mintText} w={3} /> 64,20 €
                  </div>
                )}
              </div>
            </div>
          </Glass>
        </div>
      </Row>
    </AbsoluteFill>
  );
};

/* ---------- A6: Gründer-Fahrplan ---------- */
const BeatFahrplan: React.FC<BP> = ({ lt, d, k }) => {
  const T = (x: number) => x * k;
  const draw = ease(lt, T(0.35), T(1.25));
  const n26 = count(26, lt, T(0.25), T(1.0));
  const pts = [[100, 300], [250, 220], [400, 300], [550, 220], [700, 300], [830, 220]] as const;
  const path = pts.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" ");
  return (
    <AbsoluteFill style={leave(lt, d)}>
      <Title t={lt} kicker="Gründer-Fahrplan" lines={["Dein Start.", "==Schritt== für Schritt."]} y={190} size={94} />
      <Card3D lt={lt} at={0.1} y={680}>
        <Glass w={900} h={600} glow={0.35}>
          <Row style={{ position: "absolute", left: 40, right: 40, top: 34, justifyContent: "space-between", fontFamily: font }}>
            <Row style={{ gap: 18, alignItems: "baseline" }}>
              <span style={{ fontSize: 150, fontWeight: 800, letterSpacing: -8, color: G.mintText, lineHeight: 1, textShadow: `0 0 40px rgba(${G.rgb},0.5)` }}>{n26}</span>
              <div>
                <div style={{ fontSize: 44, fontWeight: 800 }}>Schritte</div>
                <div style={{ fontSize: 30, fontWeight: 600, color: "rgba(255,255,255,0.6)" }}>in 6 Phasen</div>
              </div>
            </Row>
            <Badge tone="dim" size={18}>Vorschau</Badge>
          </Row>
          <svg width={900} height={600} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
            <path d={path} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" transform="translate(0 140)" />
            <path d={path} fill="none" stroke={G.mint} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - draw} transform="translate(0 140)"
              style={{ filter: `drop-shadow(0 0 10px rgba(${G.rgb},0.8))` }} />
          </svg>
          {pts.map(([x, y], i) => {
            const at = T(0.35) + (T(1.25) - T(0.35)) * (i / (pts.length - 1));
            const p = sp(lt, at, 11, 200);
            const first = i === 0;
            return (
              <div key={i} style={{ position: "absolute", left: x - 34, top: y + 140 - 34, width: 68, height: 68, borderRadius: 99, transform: `scale(${p})`,
                background: first ? G.mint : "#0F1513", border: `4px solid ${first ? G.hot : `rgba(${G.rgb},0.7)`}`, boxShadow: first ? `0 0 40px rgba(${G.rgb},0.9)` : `0 0 16px rgba(${G.rgb},0.35)`,
                display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font, fontWeight: 800, fontSize: 28, color: first ? "#03120b" : G.mintText }}>{i + 1}</div>
            );
          })}
          <div style={{ position: "absolute", left: 40, bottom: 40, fontFamily: font, ...rise(lt, T(0.9), 30) }}>
            <Row style={{ gap: 14 }}>
              <span style={{ fontSize: 32, fontWeight: 800 }}>Phase 1 · Idee & Fundament</span>
              <Badge tone="solid" size={20}>Jetzt dran</Badge>
            </Row>
          </div>
        </Glass>
      </Card3D>
    </AbsoluteFill>
  );
};

/* ---------- A7: Warteliste ---------- */
export const CTA_AT = { offer: 0.2, luna: 0.25, release: 0.36, footer: 0.44, url: 0.56, tap: 0.72, wink: 0.8 };
const BeatCTA: React.FC<BP> = ({ lt, d }) => {
  const A = (x: number) => x * d;
  const spin = lt * 120;
  const shimmer = ((lt - A(CTA_AT.offer) - 0.4) % 2.2) / 0.9;
  const push = 1 + 0.035 * ease(lt, 0, d, (x) => x);
  return (
    <AbsoluteFill style={{ transform: `scale(${push})` }}>
      <div style={{ position: "absolute", top: 220, left: 0, right: 0, display: "flex", justifyContent: "center", ...rise(lt, 0.05, 30) }}><Logo w={500} glow={0.7} /></div>
      <Title t={lt} at={0.12} lines={["Ab auf die", "==Warteliste.=="]} y={330} size={122} />
      <div style={{ position: "absolute", top: 690, left: 90, ...rise(lt, A(CTA_AT.offer), 80, 0.85) }}>
        <div style={{ position: "relative", width: 900, height: 270, borderRadius: 44, padding: 3, overflow: "hidden",
          background: `conic-gradient(from ${spin}deg, rgba(${G.rgb},0.1), ${G.mint}, ${G.hot}, rgba(${G.rgb},0.1) 40%, rgba(${G.rgb},0.1) 60%, ${G.mint}, rgba(${G.rgb},0.1))`, boxShadow: `0 0 80px rgba(${G.rgb},0.35)` }}>
          <div style={{ width: "100%", height: "100%", borderRadius: 41, background: "linear-gradient(180deg, #0F1916, #070B0A)", position: "relative", overflow: "hidden" }}>
            {shimmer > 0 && shimmer < 1 && <div style={{ position: "absolute", top: -40, bottom: -40, left: -200 + shimmer * 1300, width: 160, transform: "skewX(-20deg)", background: "linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.14), rgba(255,255,255,0))" }} />}
            <Row style={{ position: "absolute", left: 44, top: 0, bottom: 0, gap: 34 }}>
              <div style={{ width: 130, height: 130, borderRadius: 36, background: `rgba(${G.rgb},0.15)`, border: `2px solid rgba(${G.rgb},0.5)`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Icon name="gift" s={76} color={G.mintText} w={1.8} />
              </div>
              <div style={{ fontFamily: font, color: "#fff" }}>
                <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: 3, color: G.mintText }}>DIE ERSTEN 20 BEKOMMEN</div>
                <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: -3, lineHeight: 1.02 }}>3 Monate</div>
                <div style={{ fontSize: 60, fontWeight: 800, letterSpacing: -2, lineHeight: 1.02 }}>Pro <span style={{ color: G.mint }}>gratis.</span></div>
              </div>
            </Row>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", top: 548, right: 70, ...rise(lt, A(CTA_AT.luna), 60, 0.5) }}>
        <Luna t={lt} size={132} mood={lt > A(CTA_AT.wink) && lt < A(CTA_AT.wink) + 0.6 ? "wink" : "happy"} blinkAt={[A(0.4), A(0.62), A(0.95)]} />
      </div>
      <div style={{ position: "absolute", top: 1010, left: 0, right: 0, display: "flex", justifyContent: "center", ...rise(lt, A(CTA_AT.url), 50) }}>
        <div style={{ transform: `scale(${pressAt(lt, A(CTA_AT.tap)) * (1 + 0.025 * Math.sin(lt * 5))})`, padding: "30px 64px", borderRadius: 99, background: G.mint, color: "#03120b",
          fontFamily: font, fontSize: 62, fontWeight: 800, letterSpacing: -1.5, display: "flex", alignItems: "center", gap: 18, boxShadow: `0 20px 70px rgba(${G.rgb},0.55)` }}>
          lunaxora.de <Icon name="arrow" s={58} color="#03120b" w={2.8} />
        </div>
      </div>
      <Tap t={lt} at={A(CTA_AT.tap)} x={700} y={1080} />
      <div style={{ position: "absolute", top: 1190, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 16, ...rise(lt, A(CTA_AT.release), 30) }}>
        <Badge size={24}><Icon name="bolt" s={26} color={G.mintText} w={2.2} />Release · 1. Februar 2027</Badge>
        <Badge tone="dim" size={24}>Warteliste kostenlos</Badge>
      </div>
      <div style={{ position: "absolute", top: 1290, left: 0, right: 0, textAlign: "center", fontFamily: font, fontSize: 36, fontWeight: 700, color: "rgba(255,255,255,0.7)", ...rise(lt, A(CTA_AT.footer), 20) }}>
        Mehr Feierabend. Weniger Büro.
      </div>
    </AbsoluteFill>
  );
};

const BEAT_C: Record<string, React.FC<BP>> = { logo: BeatLogo, luna: BeatLuna, social: BeatSocial, kunden: BeatKunden, finanzen: BeatFinanzen, fahrplan: BeatFahrplan, cta: BeatCTA };

/* ---------- Sounds ---------- */
const Sfx: React.FC<{ at: number; src: string; volume?: number }> = ({ at, src, volume = 0.6 }) => (
  <Sequence from={Math.max(0, Math.round(at * FPS))} durationInFrames={FPS * 2} layout="none"><Audio src={staticFile(`sfx/${src}.wav`)} volume={volume} /></Sequence>
);
const B = (id: string) => SHOW.find((b) => b.id === id)!;
export const ShowcaseSfx: React.FC<{ offset?: number }> = ({ offset = 0 }) => {
  const s = (id: string, x: number) => offset + B(id).start + x * B(id).k;
  const c = (f: number) => offset + B("cta").start + f * B("cta").d;
  const typing = Array.from({ length: 8 }, (_, i) => s("luna", 0.38 + i * 0.08));
  return (
    <>
      <Sfx at={offset + 0.0} src="hit" volume={0.55} />
      <Sfx at={offset + 0.2} src="whoosh" volume={0.45} />
      {SHOW.slice(1).map((b) => <Sfx key={b.id} at={offset + b.start - 0.06} src="whoosh" volume={0.4} />)}
      {typing.map((x, i) => <Sfx key={i} at={x} src="tick" volume={0.22} />)}
      <Sfx at={s("luna", 1.1)} src="softpop" volume={0.45} />
      <Sfx at={s("luna", 1.35)} src="pop" volume={0.45} />
      <Sfx at={s("luna", 2.1)} src="click" volume={0.7} />
      <Sfx at={s("luna", 2.18)} src="ding" volume={0.45} />
      <Sfx at={s("social", 0.55)} src="softpop" volume={0.4} />
      <Sfx at={s("social", 0.72)} src="softpop" volume={0.4} />
      <Sfx at={s("social", 1.25)} src="click" volume={0.7} />
      <Sfx at={s("social", 1.32)} src="success" volume={0.35} />
      {[0, 1, 2].map((i) => <Sfx key={i} at={s("kunden", 0.25 + i * 0.13)} src="softpop" volume={0.32} />)}
      <Sfx at={s("kunden", 1.05)} src="thud" volume={0.45} />
      <Sfx at={s("finanzen", 0.3)} src="riser" volume={0.18} />
      <Sfx at={s("finanzen", 0.95)} src="shutter" volume={0.5} />
      <Sfx at={s("finanzen", 1.5)} src="ding" volume={0.4} />
      {Array.from({ length: 6 }, (_, i) => <Sfx key={i} at={s("fahrplan", 0.35 + i * 0.18)} src="softpop" volume={0.3} />)}
      <Sfx at={c(0)} src="hit" volume={0.5} />
      <Sfx at={c(CTA_AT.offer)} src="success" volume={0.35} />
      <Sfx at={c(CTA_AT.url)} src="softpop" volume={0.4} />
      <Sfx at={c(CTA_AT.tap)} src="click" volume={0.7} />
      <Sfx at={c(CTA_AT.tap) + 0.06} src="ding" volume={0.5} />
    </>
  );
};

/* ---------- Komposition ---------- */
export const Showcase: React.FC<{ sfx?: boolean }> = ({ sfx = true }) => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  const i = Math.max(0, SHOW.findIndex((b) => t >= b.start && t < b.start + b.d));
  const idx = SHOW.findIndex((b) => t >= b.start && t < b.start + b.d) === -1 ? SHOW.length - 1 : i;
  const b = SHOW[idx];
  const lt = t - b.start;
  const C = BEAT_C[b.id];
  // Bänder: voll bei Logo und Warteliste, gedimmt hinter der App
  const ribTarget = (id: string) => (id === "logo" || id === "cta" ? 1 : 0.32);
  const prev = SHOW[Math.max(0, idx - 1)];
  const rib = ribTarget(prev.id) + (ribTarget(b.id) - ribTarget(prev.id)) * ease(lt, 0, 0.5);
  // App-Leiste
  const inDock = b.id in DOCK_POS;
  const prevPos = DOCK_POS[prev.id] ?? DOCK_POS[b.id] ?? 0;
  const pos = inDock ? prevPos + ((DOCK_POS[b.id] ?? 0) - prevPos) * sp(lt, 0.02, 16, 170) : 4;
  const dockOp = b.id === "luna" ? ease(lt, 0.3, 0.8) : inDock ? 1 : b.id === "cta" ? 1 - easeIn(lt, 0, 0.25) : 0;
  // Lichtstreifen beim Wechsel
  const sweep = ease(lt, 0, 0.32);
  return (
    <AbsoluteFill style={{ background: "#000", fontFamily: font }}>
      <Bg t={t} ribbons={rib} draw={ease(t, 0, 1.1)} />
      <C lt={lt} d={b.d} k={b.k} />
      {dockOp > 0.01 && <Dock pos={pos} opacity={dockOp} />}
      {idx > 0 && sweep < 1 && (
        <div style={{ position: "absolute", top: -400, left: -700 + sweep * 2600, width: 260, height: 2800, transform: "rotate(24deg)", transformOrigin: "50% 50%",
          background: `linear-gradient(90deg, rgba(${G.rgb},0) 0%, rgba(${G.rgb},0.22) 45%, rgba(230,255,242,0.35) 50%, rgba(${G.rgb},0.22) 55%, rgba(${G.rgb},0) 100%)`, filter: "blur(18px)" }} />
      )}
      {sfx && <ShowcaseSfx />}
    </AbsoluteFill>
  );
};
