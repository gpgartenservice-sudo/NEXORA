# Übernimmt fertige ElevenLabs-MP3s (public/voice/<folge>/eleven/<id>.mp3),
# schneidet Stille am Anfang/Ende weg und schreibt die Timing-Datei fürs Video.
# Nutzung: python3 scripts/import_voice.py zwei-haeuser-1 [tempo] [max_pause_s]
#   max_pause_s: Sprechpausen innerhalb eines Satzes werden auf diese Länge gekürzt (roh, vor dem Tempo).
#   Pro Satz überschreibbar mit "maxPause" in voice/<folge>.json (z. B. für eine absichtliche Kunstpause).
import json, math, os, re, struct, subprocess, sys, wave

ep = sys.argv[1] if len(sys.argv) > 1 else "zwei-haeuser-1"
tempo = float(sys.argv[2]) if len(sys.argv) > 2 else 1.15
max_pause = float(sys.argv[3]) if len(sys.argv) > 3 else None
root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
spec = json.load(open(os.path.join(root, "voice", f"{ep}.json")))
src = os.path.join(root, "public", "voice", ep, "eleven")
out = os.path.join(root, "public", "voice", ep, "final")
os.makedirs(out, exist_ok=True)


def levels(s, sr):
    """RMS je 10 ms und eine Schwelle knapp über dem Grundrauschen dieser Aufnahme."""
    win = sr // 100
    rms = [math.sqrt(sum(x * x for x in s[i:i + win]) / win) for i in range(0, len(s) - win, win)]
    srt = sorted(rms)
    floor, speech = srt[int(len(srt) * 0.1)], srt[int(len(srt) * 0.9)]
    return rms, max(60, floor + 0.04 * (speech - floor))


def pauses(rms, thr, min_win):
    """Stille-Abschnitte im Inneren (nicht am Anfang/Ende) als (start, ende) in 10-ms-Fenstern."""
    runs, st = [], None
    for j, v in enumerate(rms + [1e9]):
        if v < thr and st is None:
            st = j
        elif v >= thr and st is not None:
            if st > 0 and j < len(rms) and j - st >= min_win:
                runs.append((st, j))
            st = None
    return runs


def squeeze(s, sr, maxp):
    """Kürzt jede Pause länger als maxp: die Mitte fliegt raus, 10 ms Überblendung an der Schnittstelle."""
    win = xf = sr // 100
    rms, thr = levels(s, sr)
    keep = int(round(maxp * 100))
    out, pos = [], 0
    for a, b in pauses(rms, thr, keep + 1):
        ca = (a + keep // 2) * win
        cb = (b - (keep - keep // 2)) * win - xf
        out.extend(s[pos:ca])
        out.extend(int(s[ca + k] * (1 - k / xf) + s[cb + k] * k / xf) for k in range(xf))
        pos = cb + xf
    out.extend(s[pos:])
    return out


def trim(mp3, wav_out, maxp=None):
    tmp = wav_out + ".tmp.wav"
    subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", mp3, tmp], check=True)
    with wave.open(tmp) as w:
        sr = w.getframerate()
        data = w.readframes(w.getnframes())
    os.remove(tmp)
    s = struct.unpack(f"<{len(data)//2}h", data)
    thr = 600
    win = int(sr * 0.01)
    loud = [i for i in range(0, len(s) - win, win) if max(abs(x) for x in s[i:i + win]) > thr]
    a = max(0, loud[0] - int(sr * 0.03))
    b = min(len(s), loud[-1] + win + int(sr * 0.06))
    seg = s[a:b]
    before = len(seg)
    if maxp:
        seg = squeeze(seg, sr, maxp)
    rms, lthr = levels(seg, sr)
    onsets = [0.0] + [j / 100 for _, j in pauses(rms, lthr, 10)]  # Einsätze der Teilsätze (roh, s)
    with wave.open(wav_out, "w") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(struct.pack(f"<{len(seg)}h", *seg))
    return {"raw": len(seg) / sr, "cut_a": a / sr, "cut_b": (len(s) - b) / sr, "squeezed": (before - len(seg)) / sr, "onsets": onsets}


def words(caption, dur):
    ws = caption.split()
    weights = [len(re.sub(r"[^\w]", "", w)) + 2 for w in ws]
    tot = sum(weights)
    t, res = 0.0, []
    for w, k in zip(ws, weights):
        d = dur * k / tot
        res.append({"text": w, "start": round(t, 3), "end": round(t + d, 3)})
        t += d
    return res


lines = []
for l in spec["lines"]:
    srcf = os.path.join(src, f"{l['id']}.wav")  # aus split_voice.py
    if not os.path.exists(srcf):
        srcf = os.path.join(src, f"{l['id']}.mp3")
    r = trim(srcf, os.path.join(out, f"{l['id']}.wav"), l.get("maxPause", max_pause))
    dur = r["raw"] / tempo
    lines.append({**l, "file": f"voice/{ep}/final/{l['id']}.wav", "duration": round(dur, 3), "rate": tempo,
                  "onsets": [round(x / tempo, 3) for x in r["onsets"]], "words": words(l["caption"], dur)})
    print(f"{l['id']:6} {r['raw']:5.2f}s -> {dur:5.2f}s  (Stille weg: {r['cut_a']:.2f}s / {r['cut_b']:.2f}s, Pausen gekürzt: {r['squeezed']:.2f}s)"
          f"  Einsätze: {[round(x / tempo, 2) for x in r['onsets']]}")

json.dump({"source": "elevenlabs", "lines": lines}, open(os.path.join(root, "src", "episodes", f"{ep}.voice.json"), "w"), ensure_ascii=False, indent=2)
print("gesamt ~", round(sum(x["duration"] + x["gap"] for x in lines) + 0.2, 1), "s")
