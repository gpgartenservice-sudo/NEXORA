// Erzeugt die Voiceover-Dateien für eine Folge.
// Nutzung:  node scripts/voice.mjs zwei-haeuser-1
// Mit ElevenLabs:  ELEVENLABS_API_KEY=... node scripts/voice.mjs zwei-haeuser-1
// Ohne Key wird die macOS-Systemstimme als Platzhalter genutzt.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const episode = process.argv[2] ?? "zwei-haeuser-1";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const spec = JSON.parse(fs.readFileSync(path.join(root, "voice", `${episode}.json`), "utf8"));
const outDir = path.join(root, "public", "voice", episode);
fs.mkdirSync(outDir, { recursive: true });

const KEY = process.env.ELEVENLABS_API_KEY;

// ElevenLabs-Stimmen (premade, multilingual). Per Env überschreibbar,
// z. B. ELEVEN_VOICE_LUNA=<die Stimme aus der App>.
const elevenVoices = {
  narrator: process.env.ELEVEN_VOICE_NARRATOR ?? "XAezqB2SuTKEhjCMe7Oy",
  max: process.env.ELEVEN_VOICE_MAX ?? "MHOybJN5BsVS5H8m3mru",
  lena: process.env.ELEVEN_VOICE_LENA ?? "NE7AIW5DoJ7lUosXV2KR",
  luna: process.env.ELEVEN_VOICE_LUNA ?? "zKHQdbB8oaQ7roNTiDTK",
};
const macVoices = {
  narrator: ["Reed (Deutsch (Deutschland))", 245],
  max: ["Rocko (Deutsch (Deutschland))", 235],
  lena: ["Shelley (Deutsch (Deutschland))", 225],
  luna: ["Anna", 220],
};

const durationOf = (file) => {
  const out = execFileSync("afinfo", [file]).toString();
  return parseFloat(out.match(/estimated duration: ([\d.]+)/)[1]);
};

// Wort-Timings für die Untertitel: Caption-Wörter proportional zur
// Zeichenlänge über die gesprochene Dauer verteilen.
const wordTimings = (caption, start, end) => {
  const words = caption.split(/\s+/).filter(Boolean);
  const weights = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  let t = start;
  return words.map((w, i) => {
    const d = ((end - start) * weights[i]) / total;
    const r = { text: w, start: +t.toFixed(3), end: +(t + d).toFixed(3) };
    t += d;
    return r;
  });
};

const result = [];
for (const line of spec.lines) {
  let file, duration, speechStart = 0, speechEnd;
  if (KEY) {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${elevenVoices[line.speaker]}/with-timestamps?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: { "xi-api-key": KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: line.text,
          model_id: "eleven_multilingual_v2",
          language_code: "de",
          voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.35, speed: 1.1 },
        }),
      },
    );
    if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`);
    const json = await res.json();
    file = `${line.id}.mp3`;
    fs.writeFileSync(path.join(outDir, file), Buffer.from(json.audio_base64, "base64"));
    const a = json.alignment;
    speechStart = a.character_start_times_seconds[0];
    speechEnd = a.character_end_times_seconds.at(-1);
    duration = speechEnd + 0.05;
  } else {
    const [voice, rate] = macVoices[line.speaker];
    const aiff = path.join(outDir, `${line.id}.aiff`);
    file = `${line.id}.wav`;
    execFileSync("say", ["-v", voice, "-r", String(rate), "-o", aiff, line.text]);
    execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@44100", aiff, path.join(outDir, file)]);
    fs.rmSync(aiff);
    duration = durationOf(path.join(outDir, file));
    speechEnd = duration;
  }
  result.push({
    ...line,
    file: `voice/${episode}/${file}`,
    duration: +duration.toFixed(3),
    words: wordTimings(line.caption, speechStart, speechEnd),
  });
  console.log(`${line.id.padEnd(6)} ${duration.toFixed(2)}s  ${line.caption}`);
}

fs.writeFileSync(
  path.join(root, "src", "episodes", `${episode}.voice.json`),
  JSON.stringify({ source: KEY ? "elevenlabs" : "macos-say", lines: result }, null, 2),
);
console.log(`\nQuelle: ${KEY ? "ElevenLabs" : "macOS (Platzhalter)"}`);
