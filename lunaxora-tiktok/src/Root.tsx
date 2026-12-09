import { Composition, Still } from "remotion";
import { Slide1, Slide2, Slide3 } from "./slides/Slides";
import { CASES } from "./slides/cases";
import { N as SWIPE_N, SwipeSlide } from "./slides/Swipe";
import { Hamsterrad, TOTAL as HAMSTER_TOTAL } from "./hamster/Video";
import { FPS, H, W } from "./core/timeline";
import { ZweiHaeuser1 } from "./ep1/Video";
import { TOTAL_FRAMES as F1 } from "./ep1/tl";
import { ZweiHaeuser2 } from "./ep2/Video";
import { AD2_FRAMES, AD_FPS, AdInsert, AdV2Hoch, AdV2Quer, INSERT_FRAMES } from "./ad/Insert";
import { AD3_FRAMES, AdV3Hoch, AdV3Quer } from "./ad/V3";
import { ThumbShorts, ThumbYT } from "./ad/Thumb";
import { GardenPromo, GardenPromo2, GardenPromo2Captions, PROMO_FRAMES, PROMO2_FRAMES } from "./garden/Promo";
import { Showcase2, SHOW2_FRAMES } from "./garden/Showcase2";
import { Showcase, SHOW_FRAMES } from "./garden/Showcase";
import { CAP_FRAMES, CaptionsOverlay, CaptionsOverlay2, CaptionsPreview } from "./garden/Captions";
import { TOTAL_FRAMES as F2 } from "./ep2/tl";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition id="ZweiHaeuser1" component={ZweiHaeuser1} durationInFrames={F1} fps={FPS} width={W} height={H} />
      <Composition id="Hamsterrad" component={Hamsterrad} durationInFrames={HAMSTER_TOTAL} fps={FPS} width={W} height={H} />
      <Composition id="GardenPromo" component={GardenPromo} durationInFrames={PROMO_FRAMES} fps={FPS} width={W} height={H} />
      <Composition id="GardenCaptions" component={CaptionsOverlay} durationInFrames={CAP_FRAMES} fps={FPS} width={W} height={H} />
      <Composition id="GardenCaptionsPreview" component={CaptionsPreview} durationInFrames={CAP_FRAMES} fps={FPS} width={W} height={H} />
      <Composition id="AdInsert" component={AdInsert} durationInFrames={INSERT_FRAMES} fps={AD_FPS} width={W} height={H} />
      <Still id="ThumbYT" component={ThumbYT} width={1280} height={720} />
      <Still id="ThumbShorts" component={ThumbShorts} width={1080} height={1920} />
      <Composition id="AdV3Hoch" component={AdV3Hoch} durationInFrames={AD3_FRAMES} fps={AD_FPS} width={W} height={H} />
      <Composition id="AdV3Quer" component={AdV3Quer} durationInFrames={AD3_FRAMES} fps={AD_FPS} width={1920} height={1080} />
      <Composition id="AdV2Quer" component={AdV2Quer} durationInFrames={AD2_FRAMES} fps={AD_FPS} width={1920} height={1080} />
      <Composition id="AdV2Hoch" component={AdV2Hoch} durationInFrames={AD2_FRAMES} fps={AD_FPS} width={W} height={H} />
      <Composition id="GardenCaptions2" component={CaptionsOverlay2} durationInFrames={PROMO2_FRAMES} fps={FPS} width={W} height={H} />
      <Composition id="GardenPromo2Captions" component={GardenPromo2Captions} durationInFrames={PROMO2_FRAMES} fps={FPS} width={W} height={H} />
      <Composition id="LunaxoraShowcase2" component={Showcase2} durationInFrames={SHOW2_FRAMES} fps={FPS} width={W} height={H} />
      <Composition id="GardenPromo2" component={GardenPromo2} durationInFrames={PROMO2_FRAMES} fps={FPS} width={W} height={H} />
      <Composition id="LunaxoraShowcase" component={Showcase} durationInFrames={SHOW_FRAMES} fps={FPS} width={W} height={H} />
      <Composition id="ZweiHaeuser2" component={ZweiHaeuser2} durationInFrames={F2} fps={FPS} width={W} height={H} />
      {CASES.flatMap((c) =>
        ([["TikTok", 1920, "tiktok"], ["Insta", 1350, "insta"]] as const).flatMap(([name, h, fmt]) =>
          [Slide1, Slide2, Slide3].map((S, i) => (
            <Still key={`${c.id}${name}${i}`} id={`${c.id}-${name}-${i + 1}`} component={S} width={1080} height={h} defaultProps={{ fmt, caseId: c.id }} />
          )),
        ),
      )}
      {CASES.flatMap((c) =>
        ([["TikTok", 1920, "tiktok"], ["Insta", 1350, "insta"]] as const).flatMap(([name, h, fmt]) =>
          Array.from({ length: SWIPE_N }, (_, i) => (
            <Still key={`sw${c.id}${name}${i}`} id={`swipe-${c.id}-${name}-${i + 1}`} component={SwipeSlide} width={1080} height={h} defaultProps={{ fmt, caseId: c.id, idx: i }} />
          )),
        ),
      )}
    </>
  );
};
