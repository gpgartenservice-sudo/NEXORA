# Erzeugt die Soundeffekte synthetisch (keine Downloads nötig).
import math, random, struct, wave, os

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "sfx")
os.makedirs(OUT, exist_ok=True)


def write(name, samples):
    peak = max(1e-9, max(abs(s) for s in samples))
    with wave.open(os.path.join(OUT, name), "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(s / peak * 0.9 * 32767)) for s in samples))


def n(sec):
    return int(SR * sec)


# Markenzeichen: der 17:00-Ding (Glocke, zwei Töne)
ding = []
for i in range(n(1.6)):
    t = i / SR
    s = 0.0
    for f, a in ((1318.5, 1.0), (2637, 0.35), (3955, 0.12)):
        s += a * math.sin(2 * math.pi * f * t) * math.exp(-t * 3.2)
    if t > 0.11:
        t2 = t - 0.11
        for f, a in ((1760, 0.8), (3520, 0.25)):
            s += a * math.sin(2 * math.pi * f * t2) * math.exp(-t2 * 2.6)
    s *= min(1, t / 0.003)
    ding.append(s)
write("ding.wav", ding)

# Whoosh für Schnitte
random.seed(1)
wh, lp = [], 0.0
L = n(0.35)
for i in range(L):
    p = i / L
    alpha = 0.05 + 0.6 * math.sin(math.pi * p)
    lp += alpha * (random.uniform(-1, 1) - lp)
    wh.append(lp * math.sin(math.pi * p) ** 2)
write("whoosh.wav", wh)

# Pop für Text/Elemente
write("pop.wav", [math.sin(2 * math.pi * (600 + 900 * math.exp(-i / SR * 40)) * i / SR) * math.exp(-i / SR * 30) for i in range(n(0.15))])

# Auslöser/Kamera
sh = []
for i in range(n(0.18)):
    t = i / SR
    click = random.uniform(-1, 1) * (math.exp(-t * 90) + 0.6 * math.exp(-max(0, t - 0.07) * 90) * (t > 0.07))
    sh.append(click)
write("shutter.wav", sh)

# Dumpfer Schlag (Max-Stress)
write("thud.wav", [math.sin(2 * math.pi * (55 + 80 * math.exp(-i / SR * 25)) * i / SR) * math.exp(-i / SR * 9) for i in range(n(0.45))])

# Tick (Uhr)
write("tick.wav", [random.uniform(-1, 1) * math.exp(-i / SR * 400) for i in range(n(0.04))])

# Bestätigen / Erfolg
succ = []
for i in range(n(0.4)):
    t = i / SR
    f = 880 if t < 0.09 else 1318.5
    succ.append(math.sin(2 * math.pi * f * t) * math.exp(-((t % 0.09) if t < 0.09 else t - 0.09) * 12))
write("success.wav", succ)

# Papierrascheln
pap, lp = [], 0.0
for i in range(n(0.5)):
    lp += 0.5 * (random.uniform(-1, 1) - lp)
    env = abs(math.sin(i / SR * 30)) * math.exp(-i / SR * 3)
    pap.append((random.uniform(-1, 1) - lp) * env)
write("paper.wav", pap)

# Leiser Beat-Bed (Kick + Hi-Hat, 120 BPM, 40 s)
bed = [0.0] * n(40)
beat = 0.5
for b in range(int(40 / beat)):
    s = n(b * beat)
    if b % 2 == 0:
        for i in range(n(0.25)):
            if s + i < len(bed):
                t = i / SR
                bed[s + i] += 0.9 * math.sin(2 * math.pi * (45 + 90 * math.exp(-t * 30)) * t) * math.exp(-t * 10)
    hs = s + n(beat / 2)
    for i in range(n(0.05)):
        if hs + i < len(bed):
            bed[hs + i] += 0.18 * random.uniform(-1, 1) * math.exp(-i / SR * 80)
for b in range(int(40 / 2)):
    s = n(b * 2)
    root = (110, 98, 87.3, 98)[b % 4]
    for i in range(n(2)):
        if s + i < len(bed):
            t = i / SR
            bed[s + i] += 0.12 * (math.sin(2 * math.pi * root * t) + 0.5 * math.sin(2 * math.pi * root * 1.5 * t)) * min(1, t * 8) * math.exp(-t * 0.8)
write("bed.wav", bed)
print("sfx ok")
