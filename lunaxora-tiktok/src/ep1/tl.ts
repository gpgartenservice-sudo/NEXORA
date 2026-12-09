import data from "../episodes/zwei-haeuser-1.voice.json";
import { createTimeline, RawLine } from "../core/timeline";

export const T = createTimeline(data.lines as RawLine[], ["split", "max", "lena", "done", "twist", "end"]);
export const { TL, line, wordAt, scene, SCENES, TOTAL_SEC, TOTAL_FRAMES } = T;
