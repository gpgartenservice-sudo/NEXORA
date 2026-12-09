# Schneidet eine Aufnahme, die eine bekannte FOLGE von Sätzen enthält (auch mit Wiederholungen),
# an den passenden Pausen. Nutzung:
#   python3 scripts/split_voice_seq.py <folge> <aufnahme.mp3> <id,id,...> <ausgabeordner>
# Erwartete Satzlängen kommen aus src/episodes/<folge>.voice.json (Feld duration).
import json, math, os, struct, subprocess, sys, wave

ep, src, seq, outdir = sys.argv[1], sys.argv[2], sys.argv[3].split(","), sys.argv[4]
root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
os.makedirs(outdir, exist_ok=True)
expd = {l["id"]: l["duration"] for l in json.load(open(os.path.join(root, "src", "episodes", f"{ep}.voice.json")))["lines"]}

tmp = os.path.join(outdir, "_full.wav")
subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", src, tmp], check=True)
with wave.open(tmp) as w:
    sr = w.getframerate()
    s = struct.unpack(f"<{w.getnframes()}h", w.readframes(w.getnframes()))
os.remove(tmp)
win = sr // 100
rms = [math.sqrt(sum(x * x for x in s[i:i + win]) / win) for i in range(0, len(s) - win, win)]
srt = sorted(rms)
floor, speech = srt[int(len(srt) * 0.10)], srt[int(len(srt) * 0.90)]
thr = floor + 0.05 * (speech - floor)
runs, start = [], None
for i, v in enumerate(rms + [1e9]):
    if v < thr and start is None:
        start = i
    elif v >= thr and start is not None:
        if start > 0 and i < len(rms):
            runs.append((i - start, start, i))
        start = None
cands = sorted([r for r in runs if r[0] >= 15], key=lambda r: r[1])
n_win = len(rms)
exp = [expd[i] for i in seq]
exp_w = [e / sum(exp) * n_win for e in exp]
pos = [0] + [(a + b) // 2 for _, a, b in cands] + [n_win]
plen = [0] + [r[0] for r in cands] + [0]
m, K = len(pos), len(seq)
INF = float("inf")
dp = [[INF] * m for _ in range(K + 1)]
back = [[-1] * m for _ in range(K + 1)]
dp[0][0] = 0.0
for k in range(1, K + 1):
    js = [m - 1] if k == K else range(1, m - 1)
    for j in js:
        for i in range(j):
            if dp[k - 1][i] == INF or pos[j] - pos[i] <= 20:
                continue
            c = dp[k - 1][i] + math.log((pos[j] - pos[i]) / exp_w[k - 1]) ** 2 - (0.25 * math.log(plen[j]) if j < m - 1 else 0)
            if c < dp[k][j]:
                dp[k][j], back[k][j] = c, i
chosen, j = [], m - 1
for k in range(K, 0, -1):
    i = back[k][j]
    if k > 1:
        chosen.append(i)
    j = i
chosen.reverse()
bounds = [0] + [pos[c] * win for c in chosen] + [len(s)]
res = []
for k, lid in enumerate(seq):
    seg = s[bounds[k]:bounds[k + 1]]
    name = f"{k:02d}_{lid}.wav"
    with wave.open(os.path.join(outdir, name), "w") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(struct.pack(f"<{len(seg)}h", *seg))
    res.append({"k": k, "id": lid, "file": name, "dur": round(len(seg) / sr, 3), "exp": exp[k], "pause_after_ms": plen[chosen[k]] * 10 if k < K - 1 else None})
json.dump(res, open(os.path.join(outdir, "segments.json"), "w"), indent=1)
for r in res:
    print(f"{r['k']:02d} {r['id']} {r['dur']:5.2f}s (erwartet ~{r['exp']:.2f}) Pause danach {r['pause_after_ms']}")
