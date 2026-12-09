import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame } from "remotion";
import { AD_FPS, AdBg, AdInsert } from "./Insert";
import cfg3 from "./insert3.json";
import { clamp } from "../garden/ui";

/* YouTube-Werbung v3: Hook → „Bald mit Lunaxora!“ → neuer Teil → „Frag einfach die KI Luna“ (Umsatz, Kunden)
   → Social Media + „Luna analysiert“ → Warteliste. Organisations-Frage und Startdatum-Szene fallen weg.
   Alle Schnitte liegen in Sprechpausen; an jeder Naht verdeckt eine kurze Blende auf den grünen Hintergrund
   das Bild, bis die nächste Szene sauber steht. o0/o1 = Zeiten in der Vorlage, hold = bis wann die Blende deckt. */
type Seg = { kind: "orig"; o0: number; o1: number; hold?: number } | { kind: "insert" };
const SEGS: Seg[] = [
  { kind: "orig", o0: 0, o1: 3.72 },
  { kind: "insert" },
  { kind: "orig", o0: 3.8, o1: 9.72, hold: 4.1 },
  { kind: "orig", o0: 12.05, o1: 17.72, hold: 12.42 },
  { kind: "orig", o0: 19.58, o1: 23.9, hold: 19.82 },
];
const F = (s: number) => Math.round(s * AD_FPS);
let acc = 0;
const PLACED = SEGS.map((s) => {
  const len = s.kind === "insert" ? cfg3.end : s.o1 - s.o0;
  const t0 = acc;
  acc += len;
  return { ...s, t0, len };
});
export const AD3_FRAMES = F(acc);
const INS_T0 = PLACED.find((p) => p.kind === "insert")!.t0; // gleiche Zeitbasis wie der Hintergrund im Einschub → kein Sprung an den Nähten

const IN = 0.15; // Blende rein (am Ende des vorigen Teils)
const OUT = 0.18; // Blende raus (wenn die neue Szene steht)
const dipAt = (t: number) => {
  let o = 0;
  PLACED.forEach((p, i) => {
    if (i === 0) return;
    const prev = PLACED[i - 1];
    // rein: nur wenn der vorige Teil ein Originalteil ist (der Einschub blendet selbst aus)
    const rampIn = prev.kind === "orig" ? clamp((t - (p.t0 - IN)) / IN) : t >= p.t0 ? 1 : 0;
    const holdEnd = p.kind === "orig" && p.hold !== undefined ? p.t0 + (p.hold - p.o0) : p.t0;
    const rampOut = 1 - clamp((t - holdEnd) / OUT);
    if (t >= p.t0 - IN && t < holdEnd + OUT) o = Math.max(o, Math.min(rampIn, rampOut));
  });
  return o;
};

const V3: React.FC<{ quer: boolean }> = ({ quer }) => {
  const frame = useCurrentFrame();
  const t = frame / AD_FPS;
  const src = staticFile(quer ? "ad/vorlage-quer.mp4" : "ad/vorlage-hochkant.mp4");
  const dip = dipAt(t);
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {PLACED.map((p, i) =>
        p.kind === "insert" ? (
          <Sequence key={i} from={F(p.t0)} durationInFrames={F(p.t0 + p.len) - F(p.t0)}>
            <AdInsert quer={quer} v3 />
          </Sequence>
        ) : (
          <Sequence key={i} from={F(p.t0)} durationInFrames={F(p.t0 + p.len) - F(p.t0)}>
            <OffthreadVideo src={src} startFrom={F(p.o0)} />
          </Sequence>
        ),
      )}
      {dip > 0.001 && <AbsoluteFill style={{ opacity: dip }}><AdBg t={t - INS_T0} q={quer} /></AbsoluteFill>}
    </AbsoluteFill>
  );
};
export const AdV3Hoch: React.FC = () => <V3 quer={false} />;
export const AdV3Quer: React.FC = () => <V3 quer />;
