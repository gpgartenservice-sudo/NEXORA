import React from "react";
import { Avatar, C, Card, Check, clamp, Cursor, Dot, easeInOut, Icon, inter, KText, Pill, ramp, Skel, sp } from "./kit";

/* Jedes Motiv bekommt lt = Zeit seit Beat-Start (s) und d = Beat-Dauer. Zeitpunkte (at) sind relativ zum Beat. */
type M = { lt: number; d: number };
const pop = (lt: number, at = 0) => sp(lt, at, 13, 190);
const rise = (lt: number, at = 0) => {
  const p = pop(lt, at);
  return { opacity: clamp(p * 1.4), transform: `translateY(${(1 - p) * 60}px) scale(${0.92 + 0.08 * p})` };
};

/* Sperrbildschirm mit Uhrzeit + Benachrichtigung */
export const PhoneLock: React.FC<M & { day: string; time: string; notif?: { from: string; text: string; at: number } }> = ({ lt, day, time, notif }) => {
  const n = notif ? pop(lt, notif.at) : 0;
  return (
    <div style={{ ...rise(lt), width: 520, height: 900, borderRadius: 86, background: "#111214", padding: 18, boxShadow: C.shadow }}>
      <div style={{ position: "relative", width: "100%", height: "100%", borderRadius: 70, background: "linear-gradient(180deg, #2A2C30, #141518)", overflow: "hidden", fontFamily: inter, color: "#fff", textAlign: "center" }}>
        <div style={{ position: "absolute", top: 24, left: "50%", transform: "translateX(-50%)", width: 150, height: 42, borderRadius: 99, background: "#000" }} />
        <div style={{ marginTop: 120, fontSize: 34, fontWeight: 600, opacity: 0.85 }}>{day}</div>
        <div style={{ fontSize: 190, fontWeight: 700, letterSpacing: -6, lineHeight: 1 }}>{time}</div>
        {notif && (
          <div style={{ position: "absolute", left: 26, right: 26, top: 400, background: "rgba(255,255,255,0.92)", borderRadius: 34, padding: "22px 24px", display: "flex", gap: 18, alignItems: "center",
            color: C.ink, textAlign: "left", opacity: n, transform: `translateY(${(1 - n) * -40}px) scale(${0.9 + 0.1 * n})` }}>
            <Avatar s={64} />
            <div>
              <div style={{ fontSize: 28, fontWeight: 800 }}>{notif.from}</div>
              <div style={{ fontSize: 26, fontWeight: 500, color: "#3A3D42" }}>{notif.text}</div>
            </div>
            <div style={{ position: "absolute", right: 20, top: 18 }}><Dot s={14} color={C.red} /></div>
          </div>
        )}
      </div>
    </div>
  );
};

/* Wochentage */
export const Weekdays: React.FC<M & { active: number; labels?: string[]; moveAt?: number[] }> = ({ lt, active, labels = ["MO", "DI", "MI", "DO", "FR"], moveAt }) => {
  // optional: Auswahl wandert über die Woche (z. B. MO→FR in Schleife)
  const cur = moveAt ? moveAt.reduce((acc, at, i) => (lt >= at ? i : acc), 0) % labels.length : active;
  return (
    <div style={{ display: "flex", gap: 22 }}>
      {labels.map((l, i) => {
        const p = pop(lt, 0.05 * i);
        const on = i === cur;
        return (
          <div key={l} style={{ width: 150, height: 150, borderRadius: 40, background: on ? C.ink : C.card, color: on ? "#fff" : C.muted, boxShadow: C.shadow, display: "flex", alignItems: "center",
            justifyContent: "center", fontFamily: inter, fontWeight: 800, fontSize: 46, opacity: p, transform: `translateY(${(1 - p) * 50}px) scale(${on ? 1.08 : 1})` }}>{l}</div>
        );
      })}
    </div>
  );
};

/* Hamsterrad: läuft, wird schneller, kann in Stücke brechen */
export const HamsterWheel: React.FC<M & { speed?: number; accel?: number; breakAt?: number; label?: string }> = ({ lt, speed = 1, accel = 0, breakAt, label }) => {
  const broken = breakAt !== undefined && lt >= breakAt;
  const tRun = broken ? breakAt! : lt;
  const angle = (speed * tRun + accel * tRun * tRun) * 220;
  const R = 330;
  const ph = tRun * (14 + accel * tRun * 6);
  const legA = Math.sin(ph), legB = Math.sin(ph + Math.PI), armA = Math.sin(ph + Math.PI * 0.9), armB = Math.sin(ph - Math.PI * 0.1);
  const bk = broken ? ramp(lt, breakAt!, breakAt! + 0.7) : 0;
  const fall = broken ? sp(lt, breakAt! + 0.05, 10, 160) : 0;
  const arcs = [0, 1, 2];
  const arcPath = (a0: number, a1: number, r: number) => {
    const p0 = [Math.cos(a0) * r, Math.sin(a0) * r], p1 = [Math.cos(a1) * r, Math.sin(a1) * r];
    return `M ${p0[0]} ${p0[1]} A ${r} ${r} 0 0 1 ${p1[0]} ${p1[1]}`;
  };
  return (
    <div style={{ ...rise(lt), position: "relative", width: 820, height: 860 }}>
      <svg width={820} height={860} viewBox="-410 -400 820 860" style={{ overflow: "visible" }}>
        <path d="M -170 420 L 0 0 L 170 420" stroke="#C9CDD3" strokeWidth={22} fill="none" strokeLinecap="round" opacity={1 - bk * 0.6} />
        {!broken ? (
          <g transform={`rotate(${angle})`}>
            <circle r={R} fill="none" stroke={C.ink} strokeWidth={20} />
            <circle r={R - 34} fill="none" stroke="#D5D8DD" strokeWidth={6} />
            {Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return <line key={i} x1={Math.cos(a) * (R - 34)} y1={Math.sin(a) * (R - 34)} x2={Math.cos(a) * R} y2={Math.sin(a) * R} stroke={C.ink} strokeWidth={7} />; })}
            {Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2; return <line key={`s${i}`} x1={0} y1={0} x2={Math.cos(a) * (R - 34)} y2={Math.sin(a) * (R - 34)} stroke="#D5D8DD" strokeWidth={6} />; })}
            <circle r={26} fill={C.ink} />
          </g>
        ) : (
          arcs.map((k) => {
            const a0 = (k / 3) * Math.PI * 2 + 0.08 + (angle * Math.PI) / 180, a1 = ((k + 1) / 3) * Math.PI * 2 - 0.08 + (angle * Math.PI) / 180;
            const mid = (a0 + a1) / 2;
            const dx = Math.cos(mid) * bk * 420, dy = Math.sin(mid) * bk * 420 + bk * bk * 260;
            return (
              <g key={k} transform={`translate(${dx} ${dy}) rotate(${bk * (k - 1) * 70})`} opacity={1 - bk * 0.9}>
                <path d={arcPath(a0, a1, R)} stroke={C.ink} strokeWidth={20} fill="none" strokeLinecap="round" />
              </g>
            );
          })
        )}
        {/* Läufer */}
        <g transform={`translate(${broken ? fall * 40 : 0} ${R - 150 + (broken ? fall * 70 : 0)})`}>
          <circle cx={0} cy={-62} r={30} fill={C.ink} />
          <line x1={0} y1={-32} x2={-4} y2={40} stroke={C.ink} strokeWidth={20} strokeLinecap="round" />
          {broken ? (
            <>
              <line x1={-4} y1={40} x2={-34} y2={104} stroke={C.ink} strokeWidth={17} strokeLinecap="round" />
              <line x1={-4} y1={40} x2={30} y2={104} stroke={C.ink} strokeWidth={17} strokeLinecap="round" />
              <line x1={-2} y1={-10} x2={-50} y2={-60} stroke={C.ink} strokeWidth={15} strokeLinecap="round" />
              <line x1={-2} y1={-10} x2={50} y2={-60} stroke={C.ink} strokeWidth={15} strokeLinecap="round" />
            </>
          ) : (
            <>
              <line x1={-4} y1={40} x2={-4 + legA * 40} y2={104} stroke={C.ink} strokeWidth={17} strokeLinecap="round" />
              <line x1={-4} y1={40} x2={-4 + legB * 40} y2={104} stroke="#5B6068" strokeWidth={17} strokeLinecap="round" />
              <line x1={-2} y1={-10} x2={-2 + armA * 42} y2={26} stroke={C.ink} strokeWidth={15} strokeLinecap="round" />
              <line x1={-2} y1={-10} x2={-2 + armB * 42} y2={26} stroke="#5B6068" strokeWidth={15} strokeLinecap="round" />
              {[0, 1, 2].map((i) => <line key={i} x1={-80} y1={-40 + i * 40} x2={-80 - 30 - accel * lt * 20} y2={-40 + i * 40} stroke="#C9CDD3" strokeWidth={8} strokeLinecap="round" />)}
            </>
          )}
        </g>
      </svg>
      {label && <div style={{ position: "absolute", top: -10, right: 40 }}><Pill bg={C.ink} color="#fff" size={34}>{label}</Pill></div>}
    </div>
  );
};

/* Gehalt kommt rein – und ist sofort weg */
export const Paycheck: React.FC<M & { amount: number; drains: { label: string; value: number; at: number }[] }> = ({ lt, amount, drains }) => {
  const gone = drains.reduce((s, x) => s + (lt >= x.at ? x.value * ramp(lt, x.at, x.at + 0.35) : 0), 0);
  const bal = Math.round(amount - gone);
  return (
    <Card w={760} style={{ ...rise(lt), padding: "40px 44px", fontFamily: inter }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 38, fontWeight: 700, color: C.muted }}>Gehalt · Beispiel</span><Dot s={16} color={bal < amount * 0.2 ? C.red : C.green} />
      </div>
      <div style={{ fontSize: 120, fontWeight: 800, letterSpacing: -4, color: bal < amount * 0.2 ? C.red : C.ink, fontVariantNumeric: "tabular-nums" }}>{bal.toLocaleString("de-DE")} €</div>
      <div style={{ marginTop: 10 }}>
        {drains.map((x) => {
          const p = pop(lt, x.at);
          return (
            <div key={x.label} style={{ display: "flex", justifyContent: "space-between", padding: "18px 0", borderTop: `2px solid ${C.line}`, fontSize: 44, fontWeight: 600, opacity: p, transform: `translateX(${(1 - p) * 40}px)` }}>
              <span>{x.label}</span><span style={{ color: C.red, fontWeight: 800 }}>− {x.value.toLocaleString("de-DE")} €</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
};

/* Lebens-Balken bis zur Rente: großer Zähler, Balken kriecht */
export const LifeBar: React.FC<M & { from: number; to: number; now: number; label: string; endLabel?: string }> = ({ lt, d, from, to, label, endLabel = "Rente" }) => {
  const years = Math.round((to - from) * clamp(ramp(lt, 0.05, Math.min(d * 0.6, 1.2)) ** 0.7));
  const crawl = 0.035 * ramp(lt, 0.3, d);
  return (
    <Card w={880} style={{ ...rise(lt), padding: "44px 48px", fontFamily: inter }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 18 }}>
        <span style={{ fontSize: 170, fontWeight: 900, letterSpacing: -8, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{years}</span>
        <span style={{ fontSize: 56, fontWeight: 800 }}>Jahre</span>
      </div>
      <div style={{ fontSize: 40, fontWeight: 700, color: C.muted, marginTop: 6 }}>{label}</div>
      <div style={{ position: "relative", marginTop: 40, height: 44, borderRadius: 99, background: "#EEF0F3", overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(0.02 + crawl) * 100}%`, borderRadius: 99, background: C.ink }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 22, fontSize: 42, fontWeight: 800 }}>
        <span>{from}</span>
        <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <svg width={40} height={40} viewBox="0 0 24 24" style={{ transform: `rotate(${lt * 300}deg)` }}><path d="M12 3a9 9 0 1 0 9 9" stroke={C.muted} strokeWidth={3} fill="none" strokeLinecap="round" /></svg>
          <Dot s={16} color={C.red} />{endLabel} · {to}
        </span>
      </div>
    </Card>
  );
};

/* Kurs-Verkaufskarte: Preis wird durchgestrichen, Karte verblasst */
export const PriceTag: React.FC<M & { title: string; promise: string; price: string; strikeAt?: number }> = ({ lt, title, promise, price, strikeAt }) => {
  const s = strikeAt !== undefined ? ramp(lt, strikeAt, strikeAt + 0.28) : 0;
  const fade = strikeAt !== undefined ? ramp(lt, strikeAt + 0.3, strikeAt + 0.7) : 0;
  return (
    <div style={{ position: "relative", ...rise(lt) }}>
      <Card w={840} style={{ padding: "40px 46px", fontFamily: inter }}>
        <div style={{ opacity: 1 - fade * 0.45 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <svg width={92} height={92} viewBox="0 0 100 100"><circle cx={50} cy={50} r={50} fill="#D9DCE1" /><circle cx={50} cy={38} r={17} fill="#B6BBC3" /><path d="M18 84 C 26 62, 74 62, 82 84 Z" fill="#B6BBC3" /></svg>
            <div>
              <div style={{ fontSize: 40, fontWeight: 800 }}>Der Guru</div>
              <div style={{ fontSize: 32, fontWeight: 600, color: C.muted }}>{title}</div>
            </div>
          </div>
          <div style={{ fontSize: 58, fontWeight: 800, letterSpacing: -1.5, lineHeight: 1.1, marginTop: 30 }}>{promise}</div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 34 }}>
            <div style={{ position: "relative", fontSize: 104, fontWeight: 900, letterSpacing: -4 }}>
              {price}
              <div style={{ position: "absolute", left: -8, top: "52%", height: 12, width: `calc(${s * 100}% + 16px)`, background: "#FF3B30", borderRadius: 8 }} />
            </div>
            <div style={{ background: fade > 0.5 ? "#D5D8DD" : C.ink, color: "#fff", fontSize: 38, fontWeight: 800, padding: "26px 38px", borderRadius: 24 }}>Jetzt kaufen</div>
          </div>
        </div>
      </Card>
    </div>
  );
};

/* Person mit Fragezeichen */
export const AvatarQuestion: React.FC<M & { n?: number; caption?: string }> = ({ lt, n = 4, caption }) => (
  <div style={{ position: "relative", width: 760, height: 620, ...rise(lt) }}>
    <div style={{ position: "absolute", left: 250, top: 230 }}><Avatar s={260} /></div>
    {Array.from({ length: n }, (_, i) => {
      const p = pop(lt, 0.25 + i * 0.22);
      const pos = [[120, 120], [560, 90], [600, 330], [60, 380], [330, 20]][i % 5];
      const big = i === n - 1;
      return (
        <div key={i} style={{ position: "absolute", left: pos[0], top: pos[1], width: big ? 120 : 84, height: big ? 120 : 84, borderRadius: 999, background: big ? C.ink : C.card, color: big ? "#fff" : C.ink,
          boxShadow: C.shadow, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: inter, fontWeight: 900, fontSize: big ? 70 : 48, transform: `scale(${p}) translateY(${Math.sin(lt * 3 + i) * 8}px)` }}>?</div>
      );
    })}
    {caption && <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, textAlign: "center" }}><Pill size={28}>{caption}</Pill></div>}
  </div>
);

/* Wippe */
export const Seesaw: React.FC<M & { left: { label: string; n: number }; right: { label: string; n: number }; at?: number }> = ({ lt, left, right, at = 0.4 }) => {
  const nl = Math.round(left.n * ramp(lt, at, at + 0.5));
  const nr = Math.round(right.n * ramp(lt, at + 0.3, at + 1.0));
  const tilt = clamp((nr - nl) * 2.2, -12, 12);
  const Stack: React.FC<{ n: number; dark: boolean; label: string }> = ({ n, dark, label }) => (
    <div style={{ display: "flex", flexDirection: "column-reverse", alignItems: "center", gap: 6 }}>
      {Array.from({ length: n }, (_, i) => <div key={i} style={{ width: 120, height: 46, borderRadius: 12, background: dark ? C.ink : "#C9CDD3" }} />)}
      <div style={{ marginBottom: 8 }}><Pill size={22}><Dot s={10} color={dark ? C.green : C.red} />{label}</Pill></div>
    </div>
  );
  return (
    <div style={{ position: "relative", width: 860, height: 640, ...rise(lt) }}>
      <div style={{ position: "absolute", left: 30, right: 30, top: 470, transform: `rotate(${tilt}deg)`, transformOrigin: "50% 50%" }}>
        <div style={{ position: "absolute", left: 40, bottom: 18 }}><Stack n={nl} dark label={left.label} /></div>
        <div style={{ position: "absolute", right: 40, bottom: 18 }}><Stack n={nr} dark={false} label={right.label} /></div>
        <div style={{ height: 18, borderRadius: 99, background: C.ink }} />
      </div>
      <div style={{ position: "absolute", left: 370, top: 490, width: 0, height: 0, borderLeft: "60px solid transparent", borderRight: "60px solid transparent", borderBottom: "110px solid #D5D8DD" }} />
    </div>
  );
};

/* Business-Karten 1, 2, 3 … 5 */
export const BusinessCards: React.FC<M & { items: { n: string; label: string; icon: string; at: number }[] }> = ({ lt, items }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 20, width: 820 }}>
    {items.map((it, i) => {
      const p = pop(lt, it.at);
      const ok = sp(lt, it.at + 0.3, 12, 220);
      return (
        <Card key={i} w={820} r={30} style={{ padding: "26px 32px", display: "flex", alignItems: "center", gap: 26, fontFamily: inter, opacity: clamp(p * 1.4), transform: `translateX(${(1 - p) * 120}px) rotate(${(1 - p) * 4}deg)` }}>
          <div style={{ fontSize: 44, fontWeight: 900, color: C.muted, width: 70 }}>{it.n}</div>
          <div style={{ width: 82, height: 82, borderRadius: 24, background: "#EEF0F3", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40, fontWeight: 900, color: "#8A9099" }}>{it.label[0]}</div>
          <div style={{ flex: 1, fontSize: 40, fontWeight: 800, letterSpacing: -1 }}>{it.label}</div>
          <Pill bg={ok > 0.5 ? "#E3F7EC" : "#F1F2F4"} color={ok > 0.5 ? C.greenDeep : C.muted} size={28}><Dot s={10} color={ok > 0.5 ? C.green : C.muted} />{ok > 0.5 ? "START" : "IDEE"}</Pill>
        </Card>
      );
    })}
  </div>
);

/* Checkliste mit Mauszeiger */
export const Checklist: React.FC<M & { title?: string; items: string[]; ats: number[] }> = ({ lt, title, items, ats }) => {
  const cur = ats.reduce((acc, at, i) => (lt >= at - 0.35 ? i : acc), 0);
  const press = ats.some((at) => lt >= at - 0.05 && lt < at + 0.1) ? 1 : 0;
  return (
    <div style={{ position: "relative", ...rise(lt) }}>
      <Card w={800} style={{ padding: "34px 40px", fontFamily: inter }}>
        <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>{["#FF5F57", "#FEBC2E", "#28C840"].map((c) => <Dot key={c} s={16} color={c} />)}</div>
        {title && <div style={{ fontSize: 30, fontWeight: 800, color: C.muted, marginBottom: 10 }}>{title}</div>}
        {items.map((it, i) => (
          <div key={it} style={{ display: "flex", alignItems: "center", gap: 22, padding: "18px 0", borderTop: i ? `2px solid ${C.line}` : "none" }}>
            <Check s={52} p={ramp(lt, ats[i], ats[i] + 0.25)} />
            <span style={{ fontSize: 38, fontWeight: 700, color: lt >= ats[i] ? C.ink : "#B5BAC1" }}>{it}</span>
          </div>
        ))}
      </Card>
      <Cursor x={88 + (cur === 0 ? 30 : 0)} y={150 + (title ? 50 : 0) + cur * 92 + 20} press={press} />
    </div>
  );
};

/* Gründer-Fahrplan */
export const Roadmap: React.FC<M & { phases: string[]; active: number; step: string; stepLabel: string }> = ({ lt, phases, active, step, stepLabel }) => {
  const fill = easeInOut(ramp(lt, 0.3, 1.2));
  return (
    <Card w={900} style={{ ...rise(lt), padding: "40px 44px", fontFamily: inter }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 30, fontWeight: 800 }}>Dein Gründer-Fahrplan</span>
        <Pill bg="#E3F7EC" color={C.greenDeep} size={22}><Dot s={10} />{step}</Pill>
      </div>
      <div style={{ position: "relative", marginTop: 54, height: 60 }}>
        <div style={{ position: "absolute", left: 30, right: 30, top: 27, height: 6, borderRadius: 9, background: "#ECEEF1" }} />
        <div style={{ position: "absolute", left: 30, top: 27, height: 6, borderRadius: 9, background: C.green, width: `${((active + 0.5) / phases.length) * 92 * fill}%` }} />
        <div style={{ display: "flex", justifyContent: "space-between", position: "relative" }}>
          {phases.map((ph, i) => {
            const on = i <= active && fill > i / phases.length;
            return (
              <div key={ph} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 120 }}>
                <div style={{ width: 60, height: 60, borderRadius: 999, background: on ? C.green : C.card, border: on ? "none" : `5px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center",
                  color: "#fff", fontWeight: 900, fontSize: 26, transform: `scale(${pop(lt, 0.1 + i * 0.08)})` }}>{on ? i + 1 : ""}</div>
                <div style={{ marginTop: 14, fontSize: 21, fontWeight: 700, color: on ? C.ink : C.muted, textAlign: "center" }}>{ph}</div>
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ marginTop: 70, background: "#F6F7F8", borderRadius: 24, padding: "24px 28px", display: "flex", alignItems: "center", gap: 20, opacity: pop(lt, 0.9) }}>
        <Check s={50} p={ramp(lt, 1.3, 1.55)} color={C.green} />
        <span style={{ fontSize: 34, fontWeight: 800 }}>{stepLabel}</span>
      </div>
    </Card>
  );
};

/* Marken-Reveal */
export const BrandReveal: React.FC<M & { sub?: string }> = ({ lt, sub = "Mehr Feierabend. Weniger Büro." }) => {
  const p = pop(lt, 0.05);
  const dot = sp(lt, 0.45, 7, 260);
  return (
    <div style={{ textAlign: "center", fontFamily: inter }}>
      <div style={{ fontSize: 210, fontWeight: 900, letterSpacing: -10, color: C.ink, opacity: p, filter: `blur(${Math.max(0, 1 - p) * 18}px)`, transform: `scale(${0.9 + 0.1 * p})` }}>
        lunaxora<span style={{ display: "inline-block", width: 40, height: 40, borderRadius: 999, background: C.green, marginLeft: 6, verticalAlign: "baseline", transform: `translateY(${(1 - dot) * -260}px) scale(${dot})` }} />
      </div>
      <div style={{ marginTop: 10, fontSize: 44, fontWeight: 600, color: C.muted, opacity: pop(lt, 0.7) }}>{sub}</div>
    </div>
  );
};

/* Luna-App-Karte mit Fragen/Optionen */
const CUR_Y = 372;
export const AppCard: React.FC<M & { question: string; options: string[]; selectAt?: number; selected?: number; step?: string }> = ({ lt, question, options, selectAt, selected = 0, step = "01 / 26" }) => {
  const sel = selectAt !== undefined && lt >= selectAt;
  return (
    <div style={{ position: "relative", ...rise(lt) }}>
      <Card w={760} style={{ padding: "36px 40px", fontFamily: inter }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ width: 52, height: 52, borderRadius: 999, background: `radial-gradient(circle at 35% 35%, #8FF5C2, ${C.greenDeep})`, boxShadow: `0 0 26px rgba(18,183,106,0.5)` }} />
            <span style={{ fontSize: 30, fontWeight: 800 }}>lunaxora<span style={{ color: C.green }}>.</span></span>
          </div>
          <span style={{ fontSize: 24, fontWeight: 700, color: C.muted }}>{step}</span>
        </div>
        <div style={{ height: 6, borderRadius: 9, background: "#ECEEF1", marginTop: 24 }}><div style={{ width: "18%", height: 6, borderRadius: 9, background: C.green }} /></div>
        <div style={{ marginTop: 30, fontSize: 46, fontWeight: 800, letterSpacing: -1.2, lineHeight: 1.15 }}>{question}</div>
        <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 14 }}>
          {options.map((o, i) => {
            const on = sel && i === selected;
            return (
              <div key={o} style={{ padding: "22px 26px", borderRadius: 20, border: `3px solid ${on ? C.ink : C.line}`, background: on ? C.ink : C.card, color: on ? "#fff" : C.ink,
                fontSize: 32, fontWeight: 700, display: "flex", justifyContent: "space-between", alignItems: "center", opacity: pop(lt, 0.2 + i * 0.1) }}>
                {o}{on && <Check s={40} p={1} color={C.green} />}
              </div>
            );
          })}
        </div>
      </Card>
      {selectAt !== undefined && <Cursor x={600 - ramp(lt, selectAt - 0.6, selectAt) * 160} y={CUR_Y + selected * 96 + (1 - ramp(lt, selectAt - 0.6, selectAt)) * 260} press={lt >= selectAt && lt < selectAt + 0.15 ? 1 : 0} />}
    </div>
  );
};

/* CTA: Link-Pille wird angeklickt */
export const CtaLink: React.FC<M & { url: string; badge: string; clickAt: number }> = ({ lt, url, badge, clickAt }) => {
  const k = ramp(lt, clickAt - 0.7, clickAt);
  const pressed = lt >= clickAt && lt < clickAt + 0.18;
  const ripple = ramp(lt, clickAt, clickAt + 0.6);
  const bell = sp(lt, clickAt + 0.2, 8, 260);
  return (
    <div style={{ position: "relative", ...rise(lt) }}>
      <Card w={780} style={{ padding: "34px 40px 46px", fontFamily: inter }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ width: 64, height: 64, borderRadius: 999, background: C.ink, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30, fontWeight: 900 }}>L<span style={{ color: C.green }}>.</span></div>
            <div><Skel w={220} h={16} /><div style={{ height: 10 }} /><Skel w={140} h={12} /></div>
          </div>
          <div style={{ position: "relative" }}><Icon name="bell" s={48} color={C.ink} />{bell > 0 && <span style={{ position: "absolute", right: -8, top: -6, width: 30, height: 30, borderRadius: 99, background: C.green, color: "#fff", fontSize: 18, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${bell})` }}>1</span>}</div>
        </div>
        <div style={{ position: "relative", marginTop: 36, display: "flex", justifyContent: "center" }}>
          {ripple > 0 && ripple < 1 && <div style={{ position: "absolute", left: "50%", top: "50%", width: 520 + ripple * 160, height: 110 + ripple * 120, borderRadius: 999, border: `4px solid ${C.green}`, transform: "translate(-50%,-50%)", opacity: 1 - ripple }} />}
          <div style={{ display: "flex", alignItems: "center", gap: 18, background: C.ink, color: "#fff", borderRadius: 999, padding: "28px 60px", fontSize: 52, fontWeight: 800, letterSpacing: -1,
            transform: `scale(${pressed ? 0.95 : 1})` }}><Icon name="link" s={50} color="#fff" />{url}</div>
        </div>
        <div style={{ marginTop: 26, textAlign: "center" }}><Pill bg="#E3F7EC" color={C.greenDeep} size={28}><Dot s={12} />{badge}</Pill></div>
      </Card>
      <Cursor x={720 - k * 200} y={430 - k * 250} press={pressed ? 1 : 0} />
    </div>
  );
};

/* Große Zahl mit grünem Punkt + Text */
export const BigNumber: React.FC<M & { n: string; text: string; times: number[] }> = ({ lt, n, text, times }) => {
  const p = pop(lt, 0);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 40, width: 960, fontFamily: inter }}>
      <div style={{ fontSize: 260, fontWeight: 900, letterSpacing: -12, lineHeight: 1, opacity: p, filter: `blur(${Math.max(0, 1 - p) * 16}px)` }}>{n}<span style={{ color: C.green }}>.</span></div>
      <KText text={text} lt={lt} times={times} size={58} align="left" width={520} lh={1.15} />
    </div>
  );
};
