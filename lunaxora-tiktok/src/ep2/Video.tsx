import React from "react";
import { AbsoluteFill, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import { BRAND, FPS } from "../core/timeline";
import { Banner, BrandClock, Captions } from "../core/ui";
import { Sfx } from "../core/audio";
import { LinePunch } from "../core/stage";
import { DoneScene, EndScene, LenaScene, MaxScene, SplitScene, TwistScene } from "./scenes";
import { DONE_AT, line, SCENES, T, TL, TOTAL_SEC, wordAt } from "./tl";

const SceneView: React.FC<{ t: number }> = ({ t }) => {
  const s = SCENES.find((x) => t >= x.start && t < x.end) ?? SCENES[SCENES.length - 1];
  switch (s.name) {
    case "split": return <SplitScene t={t} />;
    case "max": return <MaxScene t={t} />;
    case "lena": return <LenaScene t={t} />;
    case "done": return <DoneScene t={t} />;
    case "twist": return <TwistScene t={t} />;
    case "end": return <EndScene t={t} />;
  }
};

export const ZweiHaeuser2: React.FC = () => {
  const t = useCurrentFrame() / FPS;
  const total = Math.round(TOTAL_SEC * FPS);
  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 40%, ${BRAND.bg2}, ${BRAND.bg} 75%)`, overflow: "hidden" }}>
      <LinePunch t={t} tl={T}><SceneView t={t} /></LinePunch>
      <Banner t={t} series="Zwei Häuser" part={2} />
      <BrandClock t={t} doneAt={DONE_AT} />
      <Captions t={t} tl={T} />
      <AbsoluteFill style={{ pointerEvents: "none", background: "radial-gradient(circle at 50% 45%, transparent 60%, rgba(0,0,0,0.35) 100%)" }} />

      {TL.map((l) => (
        <Sequence key={l.id} from={Math.round(l.start * FPS)} durationInFrames={Math.ceil((l.duration + 0.3) * FPS)} layout="none">
          <Audio src={staticFile(l.file)} volume={1} playbackRate={l.rate ?? 1} preservePitch />
        </Sequence>
      ))}
      <Audio src={staticFile("sfx/bed.wav")} volume={(f) => 0.13 * Math.min(1, (total - f) / 20)} />

      <Sfx at={0} src="whoosh" volume={0.5} />
      {[0, 1, 2].map((i) => <Sfx key={`t${i}`} at={i * 0.12} src="tick" volume={0.5} />)}
      <Sfx at={0.4} src="thud" volume={0.6} />
            {SCENES.slice(1).map((s) => <Sfx key={s.name} at={s.start} src="whoosh" volume={0.45} />)}
      <Sfx at={wordAt("n34", "Vergessen") - 0.15} src="paper" volume={0.6} />
      <Sfx at={wordAt("n34", "Nachfragen") - 0.25} src="pop" />
      <Sfx at={wordAt("n34", "Peinlich")} src="thud" volume={0.5} />
      {[0, 1, 2, 3].map((i) => <Sfx key={`d${i}`} at={line("m1").start + i * 0.18} src="tick" volume={0.7} />)}
      <Sfx at={wordAt("luna1b", "Berger") - 0.1} src="pop" volume={0.45} />
      <Sfx at={wordAt("luna1b", "Woche")} src="pop" volume={0.45} />
      <Sfx at={wordAt("luna1b", "Soll")} src="pop" volume={0.45} />
      <Sfx at={line("l1").start + 0.35} src="success" volume={0.6} />
      <Sfx at={wordAt("n6b", "Geld") - 0.1} src="success" volume={0.7} />
      <Sfx at={DONE_AT} src="ding" volume={0.9} />
      <Sfx at={wordAt("n7", "nächste") - 0.1} src="pop" />
      <Sfx at={wordAt("n7", "denselben") - 0.1} src="thud" volume={0.7} />
      <Sfx at={wordAt("n8b", "Termine") - 0.1} src="pop" />
      <Sfx at={wordAt("n8b", "gleichzeitig")} src="thud" volume={0.5} />
      <Sfx at={wordAt("n8b", "gleichzeitig") + 0.45} src="pop" />
    </AbsoluteFill>
  );
};
