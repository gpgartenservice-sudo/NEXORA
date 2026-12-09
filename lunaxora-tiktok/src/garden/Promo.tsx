import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import { Showcase, SHOW_FRAMES } from "./Showcase";
import { Showcase2, SHOW2_FRAMES } from "./Showcase2";
import { clamp, FPS, G } from "./ui";
import { CaptionsOverlay } from "./Captions";

/* GP Gartenservice: eigenes Video (21 s) + Lunaxora-Animation am Ende */
export const SRC_FRAMES = 629; // 20,97 s Originalvideo
export const PROMO_FRAMES = SRC_FRAMES + SHOW_FRAMES;
export const PROMO2_FRAMES = SRC_FRAMES + SHOW2_FRAMES;

const Streaks: React.FC<{ p: number }> = ({ p }) => (
  <AbsoluteFill style={{ overflow: "hidden", pointerEvents: "none" }}>
    {[0, 1, 2].map((i) => {
      const x = -900 + (p * (1.3 + i * 0.25)) * 2600;
      return (
        <div key={i} style={{ position: "absolute", top: -500 + i * 260, left: x, width: [220, 120, 60][i], height: 3000, transform: "rotate(28deg)",
          background: `linear-gradient(90deg, rgba(${G.rgb},0) 0%, rgba(${G.rgb},0.55) 45%, rgba(230,255,242,0.9) 50%, rgba(${G.rgb},0.55) 55%, rgba(${G.rgb},0) 100%)`, filter: "blur(14px)", opacity: p }} />
      );
    })}
  </AbsoluteFill>
);

export const GardenPromo: React.FC<{ v2?: boolean }> = ({ v2 = false }) => {
  const frame = useCurrentFrame();
  const trans = clamp((frame - (SRC_FRAMES - 10)) / 10); // letzte 0,33 s: Zoom + Unschärfe + Mint-Streifen
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Sequence durationInFrames={SRC_FRAMES}>
        <AbsoluteFill style={{ transform: `scale(${1 + 0.14 * trans * trans})`, filter: trans > 0 ? `blur(${trans * 16}px) brightness(${1 - 0.65 * trans})` : undefined }}>
          <OffthreadVideo src={staticFile("garden/source.mp4")} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </AbsoluteFill>
        {trans > 0 && <Streaks p={trans} />}
      </Sequence>
      <Sequence from={SRC_FRAMES} durationInFrames={v2 ? SHOW2_FRAMES : SHOW_FRAMES}>
        {v2 ? <Showcase2 /> : <Showcase />}
      </Sequence>
      {!v2 && <Sequence from={SRC_FRAMES - 9} durationInFrames={FPS * 2} layout="none"><Audio src={staticFile("sfx/whoosh.wav")} volume={0.5} /></Sequence>}
    </AbsoluteFill>
  );
};

export const GardenPromo2: React.FC = () => <GardenPromo v2 />;

export const GardenPromo2Captions: React.FC = () => (
  <AbsoluteFill>
    <GardenPromo v2 />
    <CaptionsOverlay footageOnly />
  </AbsoluteFill>
);
