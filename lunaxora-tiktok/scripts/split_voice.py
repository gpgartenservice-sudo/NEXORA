# Teilt eine lange ElevenLabs-Aufnahme (alle Sätze, getrennt durch [long pause]) an den längsten Pausen
# in einzelne Sätze auf. Nutzung: python3 scripts/split_voice.py <folge> <aufnahme.mp3>
# Ergebnis: public/voice/<folge>/eleven/<id>.wav – danach scripts/import_voice.py laufen lassen.
import json, math, os, struct, subprocess, sys, wave

ep, src = sys.argv[1], sys.argv[2]
root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
spec = json.load(open(os.path.join(root, "voice", f"{ep}.json")))
ids = [l["id"] for l in spec["lines"]]
out = os.path.join(root, "public", "voice", ep, "eleven")
os.makedirs(out, exist_ok=True)

tmp = os.path.join(out, "_full.wav")
subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", src, tmp], check=True)
with wave.open(tmp) as w:
    sr = w.getframerate()
    s = struct.unpack(f"<{w.getnframes()}h", w.readframes(w.getnframes()))
os.remove(tmp)

win = sr // 100  # 10 ms
rms = [math.sqrt(sum(x * x for x in s[i:i + win]) / win) for i in range(0, len(s) - win, win)]
srt = sorted(rms)
floor, speech = srt[int(len(srt) * 0.10)], srt[int(len(srt) * 0.90)]
thr = floor + 0.05 * (speech - floor)

runs, start = [], None
for i, v in enumerate(rms + [1e9]):
    if v < thr and start is None:
        start = i
    elif v >= thr and start is not None:
        if start > 0 and i < len(rms):  # Stille am Anfang/Ende ignorieren
            runs.append((i - start, start, i))
        start = None

need = len(ids) - 1
# Kandidaten: alle Pausen ab 150 ms. Auswahl per DP: Satzlängen sollen zu den erwarteten Anteilen passen
# (Platzhalter-Dauern derselben Texte, sonst Textlänge), längere Pausen werden bevorzugt.
cands = sorted([r for r in runs if r[0] >= 15], key=lambda r: r[1])
if len(cands) < need:
    sys.exit(f"Nur {len(cands)} Pausen gefunden, brauche {need}")
prev = os.path.join(root, "src", "episodes", f"{ep}.voice.json")
exp = None
if os.path.exists(prev):
    pd = {l["id"]: l["duration"] for l in json.load(open(prev))["lines"]}
    if all(i in pd for i in ids):
        exp = [pd[i] for i in ids]
if exp is None:
    exp = [len(l.get("text", l["caption"])) for l in spec["lines"]]
n_win = len(rms)
tot_exp = sum(exp)
exp_w = [e / tot_exp * n_win for e in exp]  # erwartete Länge in 10-ms-Fenstern
pos = [0] + [(a + b) // 2 for _, a, b in cands] + [n_win]
plen = [0] + [r[0] for r in cands] + [0]
INF = float("inf")
m = len(pos)
# dp[k][j]: beste Kosten, wenn Satz k an Position j endet
dp = [[INF] * m for _ in range(len(ids) + 1)]
back = [[-1] * m for _ in range(len(ids) + 1)]
dp[0][0] = 0.0
for k in range(1, len(ids) + 1):
    js = [m - 1] if k == len(ids) else range(1, m - 1)
    for j in js:
        for i in range(j):
            if dp[k - 1][i] == INF:
                continue
            seg = pos[j] - pos[i]
            if seg <= 20:
                continue
            c = dp[k - 1][i] + math.log(seg / exp_w[k - 1]) ** 2 - (0.25 * math.log(plen[j]) if j < m - 1 else 0)
            if c < dp[k][j]:
                dp[k][j], back[k][j] = c, i
chosen, j = [], m - 1
for k in range(len(ids), 0, -1):
    i = back[k][j]
    if k > 1:
        chosen.append(i)
    j = i
chosen.reverse()
print("genutzte Pausen (ms):", [plen[c] * 10 for c in chosen])
cuts = [pos[c] * win for c in chosen]
bounds = [0] + cuts + [len(s)]

for k, lid in enumerate(ids):
    seg = s[bounds[k]:bounds[k + 1]]
    with wave.open(os.path.join(out, f"{lid}.wav"), "w") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(struct.pack(f"<{len(seg)}h", *seg))
    print(f"{lid}: {len(seg) / sr:5.2f}s  {spec['lines'][k].get('text', spec['lines'][k]['caption'])[:60]}")
