# Sounds für den „clean kinetic“-Stil (synthetisch, keine Downloads)
import math, random, struct, wave, os

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "sfx")
os.makedirs(OUT, exist_ok=True)
random.seed(7)


def write(name, L, R=None, peak=0.9):
    R = R or L
    m = max(1e-9, max(max(abs(a) for a in L), max(abs(b) for b in R)))
    with wave.open(os.path.join(OUT, name), "w") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<hh", int(a / m * peak * 32767), int(b / m * peak * 32767)) for a, b in zip(L, R)))


def n(s):
    return int(SR * s)


# --- Musikbett: warme Pad-Akkorde + weicher Puls, 72 s, 96 BPM
dur = 72
L = [0.0] * n(dur); R = [0.0] * n(dur)
chords = [(220.0, 277.18, 329.63, 415.30), (196.0, 246.94, 293.66, 369.99), (174.61, 220.0, 261.63, 329.63), (196.0, 246.94, 293.66, 392.0)]  # Amaj7 G#… sanft
bar = 60 / 96 * 4
t_chord = bar * 2
for ci in range(int(dur / t_chord) + 1):
    s0 = n(ci * t_chord)
    ch = chords[ci % 4]
    for i in range(n(t_chord + 1.5)):
        idx = s0 + i
        if idx >= len(L):
            break
        t = i / SR
        env = min(1, t / 1.2) * (1 if t < t_chord else max(0, 1 - (t - t_chord) / 1.5))
        v = 0
        for k, f in enumerate(ch):
            v += math.sin(2 * math.pi * f * t + k) * 0.22 + math.sin(2 * math.pi * f * 2.003 * t) * 0.05
        v *= env * 0.35
        L[idx] += v * (1 + 0.15 * math.sin(t * 0.7)); R[idx] += v * (1 - 0.15 * math.sin(t * 0.7))
# Puls: weiche Kick auf 1 und 3, leise Hats
beat = 60 / 96
for b in range(int(dur / beat)):
    s0 = n(b * beat)
    if b % 2 == 0:
        for i in range(n(0.3)):
            if s0 + i < len(L):
                t = i / SR
                v = 0.55 * math.sin(2 * math.pi * (48 + 70 * math.exp(-t * 28)) * t) * math.exp(-t * 9)
                L[s0 + i] += v; R[s0 + i] += v
    h = s0 + n(beat / 2)
    for i in range(n(0.04)):
        if h + i < len(L):
            v = 0.06 * random.uniform(-1, 1) * math.exp(-i / SR * 90)
            L[h + i] += v; R[h + i] += v * 0.8
# Ein-/Ausblenden
for i in range(n(1.0)):
    L[i] *= i / n(1.0); R[i] *= i / n(1.0)
write("ambient.wav", L, R, 0.8)

# --- Maus-Klick
c = [(random.uniform(-1, 1) * math.exp(-i / SR * 900) + 0.5 * math.sin(2 * math.pi * 3200 * i / SR) * math.exp(-i / SR * 600)) for i in range(n(0.05))]
write("click.wav", c)

# --- Whip (kurzer, heller Swoosh)
wl, lp = [], 0.0
Ln = n(0.22)
for i in range(Ln):
    p = i / Ln
    a = 0.08 + 0.85 * math.sin(math.pi * p) ** 2
    lp += a * (random.uniform(-1, 1) - lp)
    wl.append(lp * math.sin(math.pi * p) ** 1.5)
write("whip.wav", wl, [x * 0.8 for x in wl])

# --- Bass-Hit (Sub-Drop) für harte Aussagen
bh = [math.sin(2 * math.pi * (38 + 90 * math.exp(-i / SR * 10)) * i / SR) * math.exp(-i / SR * 3.2) + 0.25 * random.uniform(-1, 1) * math.exp(-i / SR * 40) for i in range(n(1.4))]
write("hit.wav", bh)

# --- Riser vor dem Marken-Reveal
rs, lp = [], 0.0
Ln = n(1.2)
for i in range(Ln):
    p = i / Ln
    lp += (0.02 + 0.5 * p * p) * (random.uniform(-1, 1) - lp)
    rs.append(lp * p * p + 0.3 * math.sin(2 * math.pi * (200 + 900 * p * p) * i / SR) * p * p)
write("riser.wav", rs)

# --- Tick (Text-Pop, sehr leise eingesetzt)
write("softpop.wav", [math.sin(2 * math.pi * (900 + 600 * math.exp(-i / SR * 60)) * i / SR) * math.exp(-i / SR * 45) for i in range(n(0.1))])
print("ok")
