import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import data from "../episodes/hamsterrad.voice.json";
import { alive, Avatar, C, clamp, Cursor, Dot, FPS, Icon, inter, KText, LightBg, parse, Pill, ramp, sp } from "./kit";
import { AppCard, BrandReveal, BusinessCards, CtaLink, Paycheck, PhoneLock, PriceTag } from "./motifs";

/* „Du bist ein Hamster.“ – Lunaxora, Stil: clean kinetic typography */
type Raw = { id: string; text: string; caption: string; gap: number; duration: number; file: string; rate?: number; onsets?: number[] };
let cur = 0;
export const BEATS = (data.lines as Raw[]).map((l) => {
  const start = cur;
  cur += l.duration + l.gap;
  return { ...l, start, end: start + l.duration, next: cur };
});
export const TOTAL = Math.ceil(cur * FPS); // letztes Bild gehört noch zu b20 (dunkel): kein heller Blitz vor dem TikTok-Loop
const B = (id: string) => BEATS.find((b) => b.id === id)!;
/* „Du.“ knallt genau, wenn Roger es sagt: letzter Teilsatz-Einsatz in b13 (aus import_voice.py), 1 Frame früher */
const DU_AT = (() => { const b = B("b13"); const o = b.onsets ?? []; return o.length > 1 ? o[o.length - 1] - 0.04 : (b.next - b.start) * 0.62; })();

/* Echtes Footage (Pexels, frei nutzbar).
   Hamsterrad-Welt: Schwarz-Weiß, hektisch geschnitten und beschleunigt.
   Erfolg / was Eigenes: Farbe + Luxusauto.
   Mehrere Clips pro Beat: at = Anteil der Sprechdauer, ab dem der Clip läuft; rate = Wiedergabe-Tempo. */
type Clip = { src: string; from: number; rate?: number; at?: number; color?: boolean; bright?: number };
const FOOT: Record<string, Clip[]> = {
  b01: [{ src: "f1_pendler", from: 3, rate: 1.6 }, { src: "h2_verkehr", from: 6, rate: 3, at: 0.55 }],
  b02: [{ src: "h1_shibuya", from: 2, rate: 2.2 }, { src: "f2_gedraenge", from: 1, rate: 1.5, at: 0.5 }],
  b04: [{ src: "f3_buero", from: 2, rate: 1.4 }, { src: "h2_verkehr", from: 12, rate: 2.5, at: 0.55 }],
  b06: [{ src: "f4_uhr", from: 2, rate: 3 }, { src: "h3_wecker", from: 0, rate: 1.8, at: 0.5 }],
  b07: [{ src: "f5_laufband", from: 1, rate: 1.7 }],
  b08: [{ src: "f6_losgehen", from: 2, rate: 1.4 }, { src: "l2_sportwagen", from: 3, rate: 1.3, at: 0.35, color: true, bright: 0.62 }],
  b09: [{ src: "l1_supercar", from: 1, rate: 1.1, color: true, bright: 0.5 }, { src: "l3_innenraum", from: 1, rate: 1.2, at: 0.55, color: true, bright: 0.5 }],
  b20: [{ src: "f8_laptop", from: 3, bright: 0.42 }],
};
/** Start-Frame jedes Clips (für Schnitte und Sounds) */
const clipStarts = (b: (typeof BEATS)[number]) => {
  const beatStart = Math.ceil(b.start * FPS - 1e-6); // gleiche Regel wie der Beat-Wechsel (t >= start), sonst liegt 1 Bild lang alter Text über dem neuen Clip
  return FOOT[b.id].map((c, i) => (i === 0 ? beatStart : beatStart + Math.round((c.at ?? 0) * b.duration * FPS)));
};
const FootageLayer: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <>
      {BEATS.filter((b) => FOOT[b.id]).flatMap((b) => {
        const clips = FOOT[b.id];
        const starts = clipStarts(b);
        const beatEnd = Math.round(b.next * FPS) + 1;
        return clips.map((c, i) => {
          const s0 = starts[i];
          const s1 = i < clips.length - 1 ? starts[i + 1] : beatEnd;
          const dur = Math.max(1, s1 - s0);
          const k = frame - s0;
          const lp = clamp(k / dur);
          const first = b.id === "b01" && i === 0; // Frame 0 (Hook/Vorschaubild) ruhig und scharf
          const punch = first ? 0 : Math.exp(-Math.max(0, k) / 3.5) * 0.14;
          const inB = first ? 0 : 1 - clamp(k / 4);
          const flash = i > 0 ? Math.max(0, 1 - k / 3) * 0.35 : 0;
          const look = c.color ? `saturate(0.95) contrast(1.12) brightness(${c.bright ?? 0.6})` : `grayscale(1) contrast(1.18) brightness(${c.bright ?? 0.52})`;
          return (
            <Sequence key={`${b.id}-${i}`} from={s0} durationInFrames={dur}>
              <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
                <OffthreadVideo src={staticFile(`footage/${c.src}.mp4`)} muted startFrom={Math.round(c.from * FPS)} playbackRate={c.rate ?? 1}
                  style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${1.06 + 0.07 * lp + punch})`, filter: `${look} blur(${inB * 12}px)` }} />
                <svg width={1080} height={1920} style={{ position: "absolute", inset: 0, opacity: 0.16, mixBlendMode: "screen" }}>
                  <filter id={`gr-${b.id}-${i}`}><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={frame % 24} /><feColorMatrix type="saturate" values="0" /></filter>
                  <rect width="100%" height="100%" filter={`url(#gr-${b.id}-${i})`} />
                </svg>
                <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.05) 35%, rgba(0,0,0,0.05) 60%, rgba(0,0,0,0.55) 100%)" }} />
                <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, transparent 45%, rgba(0,0,0,0.6) 100%)" }} />
                {flash > 0 && <AbsoluteFill style={{ background: "#fff", opacity: flash }} />}
              </AbsoluteFill>
            </Sequence>
          );
        });
      })}
    </>
  );
};

/** Weißer, zentrierter Text oben (für UI-Szenen auf Footage) */
const FootTop: React.FC<{ text: string; lt: number; sd: number; size?: number; y?: number; ex?: number }> = ({ text, lt, sd, size = 68, y = 300, ex }) => (
  <div style={{ position: "absolute", top: y, left: 70, right: 70, display: "flex", justifyContent: "center", filter: "drop-shadow(0 4px 18px rgba(0,0,0,0.6))", transform: `translateY(${-lt * 7}px)` }}>
    <KText text={text} lt={lt} times={wordTimes(text, sd)} size={size} color="#fff" exitAt={ex} />
  </div>
);

/** Text auf Footage: weiß, clean, linksbündig */
const FootText: React.FC<{ text: string; lt: number; sd: number; size?: number; y?: number; lead?: number; fixed?: boolean; ex?: number }> = ({ text, lt, sd, size = 96, y = 720, lead = 0.02, fixed, ex }) => (
  <div style={{ position: "absolute", top: y, left: 90, right: 150, transform: `translateY(${-lt * 9}px) scale(${1 + Math.min(lt, 3) * 0.008})`, transformOrigin: "0% 50%" }}>
    <KText text={text} lt={lt} times={fixed ? parse(text).filter((t) => !t.br).map(() => -1) : wordTimes(text, sd, lead)} size={size} color="#fff" align="left" width={840} lh={1.12} box exitAt={ex} />
  </div>
);

/** Wort-Zeitpunkte: Tokens proportional zur Länge über die gesprochene Dauer verteilt */
const wordTimes = (text: string, dur: number, lead = 0.02) => {
  const toks = parse(text).filter((t) => !t.br);
  const w = toks.map((t) => t.w.replace(/[^\p{L}\p{N}€]/gu, "").length + 2);
  const tot = w.reduce((a, b) => a + b, 0);
  let acc = lead;
  return w.map((x) => {
    const at = acc;
    acc += (dur * 0.8 * x) / tot;
    return at;
  });
};

/** Wisch-Übergang mit Richtungs-Unschärfe */
const Whip: React.FC<{ id: string; lt: number; d: number; enter?: boolean; children: React.ReactNode }> = ({ id, lt, d, enter = true, children }) => {
  const pin = enter ? clamp(lt / 0.2) : 1;
  const ein = 1 - Math.pow(1 - pin, 3);
  const pout = ramp(lt, d - 0.1, d + 0.02);
  const x = (1 - ein) * 260 - pout * pout * 320;
  const blur = (1 - ein) * 40 + pout * 50;
  return (
    <AbsoluteFill style={{ transform: `translateX(${x}px)`, filter: blur > 0.5 ? `url(#mb-${id})` : undefined }}>
      <svg width={0} height={0} style={{ position: "absolute" }}>
        <filter id={`mb-${id}`} x="-20%" y="-5%" width="140%" height="110%"><feGaussianBlur stdDeviation={`${blur} 0`} /></filter>
      </svg>
      <AbsoluteFill style={{ transform: "translateX(-52px) scale(0.92)", transformOrigin: "50% 50%" }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

const Top: React.FC<{ text: string; lt: number; d: number; size?: number; y?: number; ex?: number }> = ({ text, lt, d, size = 62, y = 330, ex }) => (
  <div style={{ position: "absolute", top: y, left: 70, right: 70, display: "flex", justifyContent: "center", transform: `translateY(${-lt * 6}px)` }}>
    <KText text={text} lt={lt} times={wordTimes(text, d)} size={size} exitAt={ex} />
  </div>
);
const Center: React.FC<{ children: React.ReactNode; y?: number; lt?: number }> = ({ children, y = 1060, lt = 0 }) => (
  <div style={{ position: "absolute", left: 0, right: 0, top: y, display: "flex", justifyContent: "center",
    transform: `translateY(calc(-50% + ${Math.sin(lt * 1.6) * 9}px)) rotate(${Math.sin(lt * 1.1) * 0.6}deg)` }}>{children}</div>
);

/* ---------- kleine Sonder-Motive ---------- */
const GuruCard: React.FC<{ lt: number; d: number }> = ({ lt, d }) => {
  const p = sp(lt, 0, 13, 190);
  const leave = ramp(lt, d * 0.55, d * 0.9);
  const grey = ramp(lt, d * 0.5, d * 0.7);
  const x = ramp(lt, d * 0.5, d * 0.68);
  const pulse = 1 + 0.05 * Math.sin(lt * 12) * (1 - grey);
  return (
    <div style={{ position: "relative", opacity: p, transform: `translateY(${(1 - p) * 60}px)` }}>
      <div style={{ width: 760, background: C.card, borderRadius: 40, boxShadow: C.shadow, padding: "54px 40px 50px", fontFamily: inter, textAlign: "center" }}>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <svg width={170} height={170} viewBox="0 0 100 100"><circle cx={50} cy={50} r={50} fill="#D9DCE1" /><circle cx={50} cy={38} r={17} fill="#B6BBC3" /><path d="M18 84 C 26 62, 74 62, 82 84 Z" fill="#B6BBC3" /><rect x={30} y={33} width={40} height={9} rx={4} fill={C.ink} /></svg>
        </div>
        <div style={{ marginTop: 18, fontSize: 54, fontWeight: 800 }}>Der Guru</div>
        <div style={{ fontSize: 38, fontWeight: 600, color: C.muted }}>„Mein System macht dich frei.“</div>
        <div style={{ position: "relative", marginTop: 38, display: "inline-block" }}>
          <div style={{ background: grey > 0.5 ? "#D5D8DD" : C.ink, color: "#fff", fontSize: 44, fontWeight: 800, padding: "28px 64px", borderRadius: 24, transform: `scale(${pulse})` }}>Kurs kaufen</div>
          <svg width={460} height={160} viewBox="0 0 460 160" style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", overflow: "visible" }}>
            <line x1={40} y1={20} x2={40 + 380 * x} y2={20 + 120 * x} stroke="#FF3B30" strokeWidth={12} strokeLinecap="round" />
            <line x1={420} y1={20} x2={420 - 380 * clamp(x * 2 - 1)} y2={20 + 120 * clamp(x * 2 - 1)} stroke="#FF3B30" strokeWidth={12} strokeLinecap="round" />
          </svg>
        </div>
      </div>
      <Cursor x={470 + leave * 260} y={560 + leave * 220 + Math.sin(lt * 4) * 6} />
    </div>
  );
};

/* Wippe: ein Job trägt alles – fällt er weg, kippt alles */
const JobSeesaw: React.FC<{ lt: number; d: number; dropAt: number }> = ({ lt, d, dropAt }) => {
  const p = sp(lt, 0, 13, 190);
  const drop = ramp(lt, dropAt, dropAt + 0.45);
  const tilt = drop > 0 ? 16 * sp(lt, dropAt + 0.05, 5, 120) + Math.sin((lt - dropAt) * 16) * 4 * Math.exp(-(lt - dropAt) * 1.5) : Math.sin(lt * 3) * 0.8;
  return (
    <div style={{ position: "relative", width: 860, height: 700, opacity: p, transform: `translateY(${(1 - p) * 60}px)`, fontFamily: inter }}>
      <div style={{ position: "absolute", left: 40, right: 40, top: 470, transform: `rotate(${tilt}deg)` }}>
        <div style={{ position: "absolute", left: 70, bottom: 22, display: "flex", flexDirection: "column", alignItems: "center", gap: 12, transform: `translate(${-drop * 140}px, ${drop * drop * 700}px) rotate(${-drop * 40}deg)`, opacity: 1 - drop * 0.8 }}>
          <Pill size={40} bg={C.ink} color="#fff">Dein Job</Pill>
          <div style={{ width: 230, height: 180, borderRadius: 24, background: C.ink }} />
        </div>
        <div style={{ position: "absolute", right: 90, bottom: 22, display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
          <Pill size={40} bg="#fff">Du</Pill>
          <Avatar s={170} />
        </div>
        <div style={{ height: 22, borderRadius: 99, background: C.ink }} />
      </div>
      <div style={{ position: "absolute", left: 370, top: 495, width: 0, height: 0, borderLeft: "60px solid transparent", borderRight: "60px solid transparent", borderBottom: "110px solid #D5D8DD" }} />
      {drop > 0 && <div style={{ position: "absolute", left: 0, right: 0, top: 30, textAlign: "center", opacity: sp(lt, dropAt) }}><Pill size={46} bg="#FFE9E8" color={C.red}><Dot s={14} color={C.red} />Kündigung</Pill></div>}
    </div>
  );
};

/* Bildkarte mit echtem Küsten-Clip + Möglichkeits-Punkten (wie im Referenzvideo) */
const CoastCard: React.FC<{ lt: number; d: number; start: number }> = ({ lt, d, start }) => {
  const p = sp(lt, 0, 13, 170);
  const dots = [[180, 520], [330, 380], [520, 470], [640, 300], [760, 560], [420, 640], [260, 250]];
  return (
    <div style={{ position: "relative", width: 900, height: 900, borderRadius: 44, overflow: "hidden", boxShadow: C.shadow, opacity: p, transform: `translateY(${(1 - p) * 70}px) scale(${0.94 + 0.06 * p})` }}>
      <Sequence from={Math.round(start * FPS)} layout="none">
        <OffthreadVideo src={staticFile("footage/f7_kueste.mp4")} muted startFrom={3 * FPS} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${1.05 + lt * 0.02})` }} />
      </Sequence>
      {dots.map(([x, y], i) => {
        const q = sp(lt, 0.35 + i * (d * 0.5) / dots.length, 10, 220);
        const g = i === dots.length - 1;
        return <div key={i} style={{ position: "absolute", left: x, top: y, width: g ? 40 : 26, height: g ? 40 : 26, borderRadius: 99, background: g ? C.green : "#fff",
          boxShadow: g ? `0 0 30px ${C.green}` : "0 0 16px rgba(255,255,255,0.7)", transform: `translate(-50%,-50%) scale(${q})` }} />;
      })}
    </div>
  );
};

/* ---------- die 20 Beats ---------- */
const Beat: React.FC<{ id: string; lt: number; d: number; frame: number }> = ({ id, lt, d, frame }) => {
  const b = B(id);
  const t = b.caption;
  const sd = b.duration; // gesprochene Dauer
  const parts = t.split("##").map((x) => x.trim()); // Untertitel-Teile (z. B. Haupttext ## Zusatzzeile)
  const ex = d - 0.3; // ab hier fliegen die Texte mit Schwung raus
  switch (id) {
    case "b01": {
      const strikeAt = sd * 0.62;
      return (
        <>
          <FootText ex={ex} text={parts[0]} lt={lt} sd={sd} size={130} y={640} fixed />
          {parts[1] && <div style={{ position: "absolute", top: 1000, left: 90, right: 150 }}><KText text={parts[1]} lt={lt} times={wordTimes(parts[1], sd * 0.3, strikeAt - 0.3)} size={84} color="rgba(255,255,255,0.88)" align="left" width={840} exitAt={ex} /></div>}
        </>
      );
    }
    case "b02":
      return <FootText ex={ex} text={t} lt={lt} sd={sd} size={104} y={700} />;
    case "b03":
      return (<><Top ex={ex} text={t} lt={lt} d={sd} /><Center lt={lt} y={1130}><PhoneLock lt={lt} d={d} day="Montag" time="06:12" notif={{ from: "Chef", text: "Kannst du heute früher kommen?", at: d * 0.42 }} /></Center></>);
    case "b04":
      return <FootText ex={ex} text={t} lt={lt} sd={sd} size={82} y={720} />;
    case "b05":
      return (<><Top ex={ex} text={t} lt={lt} d={sd} /><Center lt={lt} y={1110}><div style={{ position: "relative" }}><Paycheck lt={lt} d={d} amount={2400} drains={[{ label: "Miete", value: 1100, at: d * 0.25 }, { label: "Fixkosten", value: 750, at: d * 0.45 }, { label: "Abos", value: 550, at: d * 0.62 }]} />
</div></Center></>);
    case "b06":
      return <FootText ex={ex} text={t} lt={lt} sd={sd} size={110} y={760} />;
    case "b07":
      return <FootText ex={ex} text={t} lt={lt} sd={sd} size={82} y={720} />;
    case "b08":
      return <FootText ex={ex} text={t} lt={lt} sd={sd} size={96} y={720} />;
    case "b09": {
      const w = wordTimes(t, sd);
      const toks = parse(t).filter((x) => !x.br).map((x) => x.w.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase());
      const atOf = (keys: string[], fb: number) => { const i = toks.findIndex((x) => keys.includes(x)); return i >= 0 ? w[i] : sd * fb; };
      const t5 = atOf(["5", "fünf"], 0.68);
      const items = [
        { n: "1", label: "Fotografie", icon: "", at: atOf(["1", "ein", "eins", "einem"], 0.12) }, { n: "2", label: "Online-Shop", icon: "", at: atOf(["2", "zwei"], 0.35) },
        { n: "3", label: "Nachhilfe", icon: "", at: atOf(["3", "drei"], 0.5) }, { n: "4", label: "Social-Media-Service", icon: "", at: t5 }, { n: "5", label: "Webdesign", icon: "", at: t5 + 0.08 },
      ];
      return (<><FootTop ex={ex} text={t} lt={lt} sd={sd} size={70} y={300} /><Center lt={lt} y={1110}><div style={{ position: "relative" }}><BusinessCards lt={lt} d={d} items={items} />
        <div style={{ position: "absolute", right: 6, bottom: -60, fontFamily: inter, fontSize: 32, fontWeight: 600, color: "rgba(255,255,255,0.75)", opacity: sp(lt, w[1]) }}>Beispiele</div></div></Center></>);
    }
    case "b10":
      return (<><Top ex={ex} text={t} lt={lt} d={sd} /><Center lt={lt} y={1100}><JobSeesaw lt={lt} d={d} dropAt={sd * 0.42} /></Center></>);
    case "b11":
      return (<><Top ex={ex} text={t} lt={lt} d={sd} /><Center lt={lt} y={1110}><PriceTag lt={lt} d={d} title="Erfolgs-Kurs · nur heute" promise="In 30 Tagen raus aus dem 9‑to‑5" price="1.997 €" strikeAt={sd * 0.25} /></Center></>);
    case "b12":
      return (<><Top ex={ex} text={t} lt={lt} d={sd} /><Center lt={lt} y={1110}><GuruCard lt={lt} d={d} /></Center></>);
    case "b13": {
      const duAt = DU_AT;
      const p = sp(lt, duAt, 9, 200);
      const duEx = ex + 0.08; // „Du.“ bleibt länger scharf, der Zoom endet mit dem Beat
      return (
        <>
          <Top ex={ex} text={parts[0]} lt={lt} d={d * 0.6} size={70} y={560} />
          <Center lt={lt} y={1060}>
            <div style={{ fontFamily: inter, fontWeight: 900, fontSize: 520, letterSpacing: -30, color: C.ink, opacity: p * alive(lt, duEx, "zoom", 2).opacity, filter: alive(lt, duEx, "zoom", 2).filter ?? `blur(${Math.max(0, 1 - p) * 24}px)`, transform: `${alive(lt, duEx, "zoom", 2).transform} scale(${0.7 + 0.3 * p})` }}>
              {(parts[1] ?? "Du").replace(/[.!?]+$/, "")}<span style={{ color: C.green }}>.</span>
            </div>
          </Center>
        </>
      );
    }
    case "b14":
      return (<><Top ex={ex} text={t} lt={lt} d={sd} /><Center lt={lt} y={1080}><CoastCard lt={lt} d={d} start={b.start} /></Center></>);
    case "b15":
      return (<><Top ex={ex} text={parts[0]} lt={lt} d={d * 0.4} size={70} y={640} /><Center lt={lt} y={980}><div style={alive(lt, ex, "zoom", 3)}><BrandReveal lt={lt - d * 0.35} d={d} /></div></Center></>);
    case "b16":
      return (<><Top ex={ex} text={t} lt={lt} d={sd} /><Center lt={lt} y={1080}><div style={{ position: "relative" }}>
        <RoadmapBeat lt={lt} d={d} /></div></Center></>);
    case "b17":
      return (<><Top ex={ex} text={t} lt={lt} d={sd} size={70} y={300} /><Center lt={lt} y={1080}><AppCard lt={lt} d={d} question="Passt die Kleinunternehmer-Regelung zu dir? Lass uns das prüfen." options={["Ja, prüfen", "Erklär's mir", "Später"]} selectAt={d * 0.62} />
      </Center><Center lt={lt} y={1540}><div style={{ display: "flex", gap: 12, opacity: sp(lt, d * 0.3) }}>{["Rechnungen", "Belege", "Termine", "Finanzen"].map((x) => <Pill key={x} size={32} bg="#fff">{x}</Pill>)}</div></Center></>);
    case "b18":
      return (<><Top ex={ex} text={t} lt={lt} d={sd * 0.62} /><Center lt={lt} y={1080}><CtaLink lt={lt} d={d} url="lunaxora.de" badge="Warteliste · kostenlos" clickAt={d * 0.5} /></Center>
        <Center lt={lt} y={1420}><div style={{ fontFamily: inter, fontSize: 40, fontWeight: 700, color: C.muted, opacity: sp(lt, d * 0.6) }}>Start: 1. Februar 2027</div></Center></>);
    case "b19": {
      const p = sp(lt, 0, 10, 200);
      return (<>
        <Center lt={lt} y={900}><div style={{ display: "flex", alignItems: "center", gap: 36, fontFamily: inter }}>
          <div style={{ fontSize: 300, fontWeight: 900, letterSpacing: -16, opacity: p, filter: `blur(${Math.max(0, 1 - p) * 18}px)` }}><div style={{ display: "inline-block", ...alive(lt, ex, "swing", 1), transform: `${alive(lt, ex, "swing", 1).transform} scale(${0.6 + 0.4 * p})` }}>{parts[0]}<span style={{ color: C.green }}>.</span></div></div>
          <KText text={parts[1] ?? ""} lt={lt} times={wordTimes(parts[1] ?? "", sd, 0.25)} size={62} align="left" width={440} exitAt={ex} />
        </div></Center>
        <Center lt={lt} y={1250}><div style={{ opacity: sp(lt, 0.5) }}><Pill size={44} bg={C.ink} color="#fff"><Icon name="link" s={44} color="#fff" />lunaxora.de</Pill></div></Center>
      </>);
    }
    case "b20":
      return (<>
        <FootText ex={ex} text={t} lt={lt} sd={sd} size={110} y={660} />
        <div style={{ position: "absolute", left: 90, top: 1160, fontFamily: inter, color: "#fff", opacity: sp(lt, sd * 0.45) }}>
          <div style={{ fontSize: 72, fontWeight: 900, letterSpacing: -2 }}>lunaxora<span style={{ color: C.green }}>.</span></div>
          <div style={{ fontSize: 38, fontWeight: 600, opacity: 0.75 }}>Mehr Feierabend. Weniger Büro.</div>
          <div style={{ marginTop: 30 }}><Pill size={44} bg="#fff" color={C.ink}><Icon name="link" s={44} color={C.ink} />lunaxora.de</Pill></div>
        </div>
      </>);
  }
  return null;
};

/* Fahrplan mit Auszug der Schritte */
const RoadmapBeat: React.FC<{ lt: number; d: number }> = ({ lt, d }) => {
  const steps = ["Geschäftsidee prüfen", "Gewerbe anmelden", "Kleinunternehmer ja/nein", "Geschäftskonto", "Erste Preise", "Erstes Angebot"];
  const p = sp(lt, 0, 13, 190);
  return (
    <div style={{ width: 880, background: C.card, borderRadius: 40, boxShadow: C.shadow, padding: "36px 42px", fontFamily: inter, opacity: p, transform: `translateY(${(1 - p) * 60}px)` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 32, fontWeight: 800 }}>Gründer-Fahrplan</span>
        <Pill bg="#E3F7EC" color={C.greenDeep} size={22}><Dot s={10} />26 Schritte · 6 Phasen</Pill>
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 26 }}>
        {Array.from({ length: 6 }, (_, i) => <div key={i} style={{ flex: 1, height: 12, borderRadius: 9, background: i === 0 ? C.green : "#ECEEF1", opacity: sp(lt, 0.1 + i * 0.06) }} />)}
      </div>
      <div style={{ marginTop: 22, fontSize: 22, fontWeight: 700, color: C.muted }}>AUSZUG · PHASE 1–2</div>
      {steps.map((s, i) => {
        const at = 0.25 + i * (d * 0.62) / steps.length;
        const q = sp(lt, at, 13, 200);
        return (
          <div key={s} style={{ display: "flex", alignItems: "center", gap: 20, padding: "16px 0", borderTop: i ? `2px solid ${C.line}` : "none", opacity: clamp(q * 1.4), transform: `translateX(${(1 - q) * 50}px)` }}>
            <div style={{ width: 44, height: 44, borderRadius: 99, background: lt > at + 0.25 ? C.green : "#fff", border: lt > at + 0.25 ? "none" : `3px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 900, fontSize: 24 }}>{lt > at + 0.25 ? "✓" : ""}</div>
            <span style={{ fontSize: 34, fontWeight: 700 }}>{s}</span>
          </div>
        );
      })}
    </div>
  );
};

const Sfx: React.FC<{ at: number; src: string; volume?: number }> = ({ at, src, volume = 0.6 }) => (
  <Sequence from={Math.max(0, Math.round(at * FPS))} durationInFrames={FPS * 2} layout="none"><Audio src={staticFile(`sfx/${src}.wav`)} volume={volume} /></Sequence>
);

export const Hamsterrad: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  const idx = BEATS.findIndex((b) => t >= b.start && t < b.next);
  const b = BEATS[idx === -1 ? BEATS.length - 1 : idx];
  const lt = t - b.start;
  const d = b.next - b.start;
  const b13 = B("b13");
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: C.bg }}>
      {FOOT[b.id] ? <FootageLayer /> : <LightBg />}
      <Whip id={b.id} lt={lt} d={d} enter={b.id !== "b01"}>
        <Beat id={b.id} lt={lt} d={d} frame={frame} />
      </Whip>

      {BEATS.map((x) => (
        <Sequence key={x.id} from={Math.round(x.start * FPS)} durationInFrames={Math.ceil((x.duration + 0.3) * FPS)} layout="none">
          <Audio src={staticFile(x.file)} volume={1} playbackRate={x.rate ?? 1} preservePitch />
        </Sequence>
      ))}
      <Audio src={staticFile("sfx/ambient.wav")} volume={(f) => {
        const s = f / FPS;
        const drop = s >= b13.start && s < b13.next ? 0.15 : 1; // Musik setzt bei „Du.“ kurz aus
        return 0.22 * drop * Math.min(1, (TOTAL - f) / 15) * (s < B("b03").start ? 0.6 : 1);
      }} />
      <Sfx at={0} src="hit" volume={0.8} />
      {BEATS.filter((x) => FOOT[x.id] && FOOT[x.id].length > 1).flatMap((x) => clipStarts(x).slice(1).map((f, i) => <Sfx key={`cut-${x.id}-${i}`} at={f / FPS - 0.03} src="whip" volume={0.4} />))}
      <Sfx at={clipStarts(B("b08"))[1] / FPS} src="hit" volume={0.55} />
      {BEATS.slice(1).map((x) => <Sfx key={x.id} at={x.start - 0.04} src="whip" volume={0.35} />)}
      <Sfx at={B("b01").start + B("b01").duration * 0.55} src="thud" volume={0.4} />
      <Sfx at={B("b03").start + B("b03").duration * 0.42} src="pop" volume={0.5} />
      <Sfx at={B("b08").start + 0.6 + B("b08").duration * 0.3 - 0.6} src="hit" volume={0.6} />
      <Sfx at={B("b11").start + B("b11").duration * 0.3} src="thud" volume={0.6} />
      <Sfx at={b13.start + DU_AT} src="hit" volume={0.9} />
      <Sfx at={B("b15").start - 1.0} src="riser" volume={0.35} />
      <Sfx at={B("b15").start + (B("b15").next - B("b15").start) * 0.35 + 0.45} src="ding" volume={0.6} />
      <Sfx at={B("b17").start + (B("b17").next - B("b17").start) * 0.62} src="click" volume={0.8} />
      <Sfx at={B("b18").start + (B("b18").next - B("b18").start) * 0.5} src="click" volume={0.8} />
      <Sfx at={B("b18").start + (B("b18").next - B("b18").start) * 0.5 + 0.2} src="success" volume={0.45} />
      <Sfx at={B("b20").start} src="hit" volume={0.5} />
    </AbsoluteFill>
  );
};
