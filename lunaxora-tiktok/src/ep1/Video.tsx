import React from "react";
import { AbsoluteFill, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import { DoneScene, EndScene, LenaScene, MaxScene, SplitScene, TwistScene } from "./scenes";
import { BRAND, FPS } from "../core/timeline";
import { Banner, BrandClock, Captions } from "../core/ui";
import { Sfx } from "../core/audio";
import { LinePunch } from "../core/stage";
import { line, scene, SCENES, T, TL, TOTAL_SEC, wordAt } from "./tl";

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

export const ZweiHaeuser1: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  const n5 = line("n5b");
  const total = Math.round(TOTAL_SEC * FPS);
  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 40%, ${BRAND.bg2}, ${BRAND.bg} 75%)`, overflow: "hidden" }}>
      <LinePunch t={t} tl={T}><SceneView t={t} /></LinePunch>
      <Banner t={t} series="Zwei Häuser" part={1} />
      <BrandClock t={t} doneAt={scene("done").start + 0.05} />
      <Captions t={t} tl={T} />
      <AbsoluteFill style={{ pointerEvents: "none", background: "radial-gradient(circle at 50% 45%, transparent 60%, rgba(0,0,0,0.35) 100%)" }} />

      {/* Voiceover */}
      {TL.map((l) => (
        <Sequence key={l.id} from={Math.round(l.start * FPS)} durationInFrames={Math.ceil((l.duration + 0.3) * FPS)} layout="none">
          <Audio src={staticFile(l.file)} volume={1} playbackRate={l.rate ?? 1} preservePitch />
        </Sequence>
      ))}

      {/* Musikbett */}
      <Audio src={staticFile("sfx/bed.wav")} volume={(f) => 0.13 * Math.min(1, (total - f) / 20)} />

      {/* Soundeffekte */}
      <Sfx at={0} src="whoosh" volume={0.5} />
      <Sfx at={0.25} src="paper" volume={0.5} />
      <Sfx at={wordAt("n1", "Lena")} src="pop" />
      <Sfx at={wordAt("n1", "Lena") + 0.15} src="pop" />
      {SCENES.slice(1).map((s) => <Sfx key={s.name} at={s.start} src="whoosh" volume={0.45} />)}
      <Sfx at={wordAt("n3b", "Stunde")} src="pop" />
      <Sfx at={line("m1").start} src="thud" volume={0.9} />
      <Sfx at={line("m1").start + 0.3} src="paper" volume={0.5} />
      <Sfx at={n5.start - 0.05} src="pop" />
      <Sfx at={n5.end - 0.05} src="shutter" volume={0.8} />
      <Sfx at={wordAt("luna1b", "Tankstelle")} src="pop" volume={0.45} />
      <Sfx at={wordAt("luna1b", "64,20")} src="pop" volume={0.45} />
      <Sfx at={wordAt("luna1b", "Fahrzeug")} src="pop" volume={0.45} />
      <Sfx at={line("l2").start + 0.15} src="success" volume={0.6} />
      <Sfx at={SCENES.find((s) => s.name === "done")!.start + 0.05} src="ding" volume={0.9} />
      {[0, 1, 2, 3, 4].map((i) => <Sfx key={i} at={wordAt("n7", "März") - 0.45 + i * 0.11} src="tick" volume={0.7} />)}
      <Sfx at={wordAt("n7", "Waschmaschine") - 0.15} src="pop" />
      <Sfx at={wordAt("n8b", "zahlt")} src="thud" volume={0.6} />
      <Sfx at={wordAt("n8b", "zahlt") + 0.35} src="pop" />
    </AbsoluteFill>
  );
};
