import data from "../episodes/zwei-haeuser-2.voice.json";
import { createTimeline, RawLine } from "../core/timeline";

export const T = createTimeline(data.lines as RawLine[], ["split", "max", "lena", "done", "twist", "end"]);
export const { TL, line, wordAt, scene, SCENES, TOTAL_SEC, TOTAL_FRAMES } = T;
/** Moment, in dem die Uhr auf 17:00 springt */
export const DONE_AT = wordAt("n6b", "Feierabend") - 0.35;
