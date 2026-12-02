import { useEffect } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import { useDesign } from '@/features/design/design-context';
import { usePlanMaybe } from '@/features/plan/plan-provider';

import { LUNA_ROLES, lunaPalette, lunaTierOf, tierAtLeast, type LunaPalette, type LunaTier } from './luna-look';

/**
 * Luna je nach Abo („Luna steigt auf“) – rein optisch, kommt vom Abo:
 *
 * | Abo      | Material (auf der Kugel)       | Himmelskörper (um sie herum)            |
 * |----------|--------------------------------|-----------------------------------------|
 * | Gratis   | matt (wie bisher)              | –                                       |
 * | Pro      | Glas-Glanz                     | Vollmond-Leuchten + funkelnde Sterne    |
 * | Business | + Perlmutt-Schimmer wandert    | + schräger goldener Ring mit Glanzpunkt |
 * | Teams    | + Nordlicht statt Perlmutt     | + drei kleine Monde kreisen             |
 *
 * Aufbau in NexyAvatar: <LunaTierBack> hinter dem Körper (hintere Ringhälfte, Monde hinten,
 * Sterne), <LunaTierSurface> auf dem Körper, <LunaTierFront> davor (vordere Ringhälfte,
 * Monde vorn). Die Bewegungen teilen sich über useLunaTierMotion.
 */

const GOLD = ['#FFF3C4', '#F6C552', '#C9871C', '#F6C552'] as const;
const MOONS = [
  { color: '#5AA9FF', light: '#D6EAFF', size: 0.16, k: 2, phase: 0.4, a: 0.98, b: 0.3, tilt: 9 },
  { color: '#FF6B9A', light: '#FFD6E3', size: 0.13, k: 3, phase: 2.6, a: 0.86, b: 0.24, tilt: -6 },
  { color: '#FFD34D', light: '#FFF4C7', size: 0.11, k: 2, phase: 4.3, a: 1.08, b: 0.34, tilt: 3 },
] as const;
/** Ring (Anteile von Lunas Größe): Mitte, Halbachsen, Neigung */
const RING = { cy: 0.7, a: 0.8, b: 0.17, tilt: -13 };
/** Sterne um Pro-Luna: Lage (Anteil von S), Größe, Phase beim Funkeln */
const STARS = [
  { x: -0.2, y: 0.08, s: 0.14, p: 0 },
  { x: 1.08, y: -0.02, s: 0.11, p: 0.35 },
  { x: 1.16, y: 0.58, s: 0.09, p: 0.7 },
  { x: -0.16, y: 0.7, s: 0.1, p: 0.55 },
];

/** Endlos 0 → 1 (still: fester Wert, damit alles ruhig an seinem Platz steht) */
function useLoop(active: boolean, duration: number, still: number, delay = 0) {
  const t = useSharedValue(still);
  useEffect(() => {
    if (!active) {
      cancelAnimation(t);
      t.set(still);
      return;
    }
    t.set(0);
    t.set(withDelay(delay, withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false)));
    return () => cancelAnimation(t);
  }, [active, duration, still, delay, t]);
  return t;
}

export type LunaTierMotion = {
  /** Ring wiegt sich leicht */
  sway: SharedValue<number>;
  /** Glanzpunkt wandert über den vorderen Ring */
  glint: SharedValue<number>;
  /** Umlauf der Monde (alle 24 s einmal rum, jeder Mond mit eigenem Tempo) */
  orbit: SharedValue<number>;
  /** Funkeln der Sterne */
  twinkle: SharedValue<number>;
  /** Perlmutt/Nordlicht auf der Kugel */
  shimmer: SharedValue<number>;
};

/** Gemeinsame Bewegungen – einmal in NexyAvatar, dann an Back/Surface/Front geben */
export function useLunaTierMotion(tier: LunaTier, moving: boolean): LunaTierMotion {
  const pro = moving && tier !== 'free';
  const ring = moving && tierAtLeast(tier, 'business');
  return {
    sway: useLoop(ring, 7000, 0.25),
    glint: useLoop(ring, 3400, 0.5, 600),
    orbit: useLoop(moving && tier === 'teams', 24000, 0),
    twinkle: useLoop(pro, 2600, 0.25),
    shimmer: useLoop(moving && tierAtLeast(tier, 'business'), tier === 'teams' ? 9000 : 6500, 0.3),
  };
}

// --- Monde: Lage auf der Umlaufbahn -------------------------------------------------------

function moonAt(i: number, t: number, S: number) {
  'worklet';
  const m = MOONS[i];
  const th = t * Math.PI * 2 * m.k + m.phase;
  const x = Math.cos(th) * m.a * S;
  const y = Math.sin(th) * m.b * S;
  const r = (m.tilt * Math.PI) / 180;
  return {
    x: S / 2 + x * Math.cos(r) - y * Math.sin(r),
    y: S * 0.55 + x * Math.sin(r) + y * Math.cos(r),
    front: Math.sin(th),
  };
}

function Moon({ i, size: S, motion, front }: { i: number; size: number; motion: LunaTierMotion; front: boolean }) {
  const m = MOONS[i];
  const d = Math.max(4, S * m.size);
  const style = useAnimatedStyle(() => {
    const p = moonAt(i, motion.orbit.get(), S);
    const visible = front ? p.front >= 0 : p.front < 0;
    return {
      opacity: visible ? 1 : 0,
      transform: [{ translateX: p.x - d / 2 }, { translateY: p.y - d / 2 }, { scale: 0.82 + 0.18 * p.front }],
    };
  });
  const eyes = S >= 80;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.moon,
        { width: d, height: d, borderRadius: d / 2, boxShadow: `0 0 ${d * 0.6}px ${m.color}99` },
        style,
      ]}>
      <Svg width={d} height={d}>
        <Defs>
          <RadialGradient id={`lt-moon-${i}`} cx="38%" cy="32%" r="70%">
            <Stop offset="0" stopColor={m.light} />
            <Stop offset="1" stopColor={m.color} />
          </RadialGradient>
        </Defs>
        <Circle cx={d / 2} cy={d / 2} r={d / 2} fill={`url(#lt-moon-${i})`} />
        {eyes && (
          <>
            <Ellipse cx={d * 0.36} cy={d * 0.46} rx={d * 0.07} ry={d * 0.1} fill="#0A1C15" />
            <Ellipse cx={d * 0.64} cy={d * 0.46} rx={d * 0.07} ry={d * 0.1} fill="#0A1C15" />
          </>
        )}
      </Svg>
    </Animated.View>
  );
}

// --- Ring -----------------------------------------------------------------------------------

function useRingBox(S: number) {
  const pad = S * 0.06;
  const A = RING.a * S;
  const B = RING.b * S;
  const W = 2 * (A + pad);
  const H = 2 * (B + pad);
  return { A, B, W, H, left: S / 2 - W / 2, top: RING.cy * S - H / 2 };
}

function RingHalf({ size: S, motion, front }: { size: number; motion: LunaTierMotion; front: boolean }) {
  const { A, B, W, H, left, top } = useRingBox(S);
  const cx = W / 2;
  const cy = H / 2;
  const d = `M ${cx - A} ${cy} A ${A} ${B} 0 0 ${front ? 0 : 1} ${cx + A} ${cy}`;
  const sway = useAnimatedStyle(() => ({
    transform: [{ rotate: `${RING.tilt + Math.sin(motion.sway.get() * Math.PI * 2) * 2.5}deg` }],
  }));
  const dot = Math.max(3, S * 0.06);
  const glint = useAnimatedStyle(() => {
    const th = Math.PI * (1 - motion.glint.get());
    const s = Math.sin(th);
    return {
      opacity: s * s,
      transform: [{ translateX: cx + A * Math.cos(th) - dot / 2 }, { translateY: cy + B * s - dot / 2 }],
    };
  });
  const id = `lt-ring-${front ? 'f' : 'b'}-${Math.round(S)}`;
  return (
    <Animated.View pointerEvents="none" style={[styles.abs, { left, top, width: W, height: H }, sway]}>
      <Svg width={W} height={H}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            {GOLD.map((c, i) => (
              <Stop key={i} offset={i / (GOLD.length - 1)} stopColor={c} />
            ))}
          </LinearGradient>
        </Defs>
        {/* breites, durchscheinendes Band + feine helle Kante */}
        <Path d={d} stroke={`url(#${id})`} strokeWidth={Math.max(2, S * 0.075)} strokeOpacity={front ? 0.42 : 0.28} fill="none" />
        <Path d={d} stroke={`url(#${id})`} strokeWidth={Math.max(1, S * 0.02)} strokeOpacity={front ? 1 : 0.6} fill="none" strokeLinecap="round" />
      </Svg>
      {front && S >= 26 && (
        <Animated.View
          style={[
            styles.abs,
            { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: '#FFFBEA', boxShadow: `0 0 ${dot * 1.6}px #FFE38A` },
            glint,
          ]}
        />
      )}
    </Animated.View>
  );
}

// --- Sterne (Pro) ---------------------------------------------------------------------------

function Star({ i, size: S, motion }: { i: number; size: number; motion: LunaTierMotion }) {
  const st = STARS[i];
  const d = Math.max(5, S * st.s);
  const style = useAnimatedStyle(() => {
    const v = 0.5 + 0.5 * Math.sin((motion.twinkle.get() + st.p) * Math.PI * 2);
    return { opacity: 0.2 + 0.8 * v, transform: [{ scale: 0.45 + 0.55 * v }, { rotate: `${v * 45}deg` }] };
  });
  const c = d / 2;
  const k = d * 0.13;
  return (
    <Animated.View pointerEvents="none" style={[styles.abs, { left: st.x * S, top: st.y * S, width: d, height: d }, style]}>
      <Svg width={d} height={d}>
        <Path
          d={`M ${c} 0 Q ${c + k} ${c - k} ${d} ${c} Q ${c + k} ${c + k} ${c} ${d} Q ${c - k} ${c + k} 0 ${c} Q ${c - k} ${c - k} ${c} 0 Z`}
          fill="#FFF3C9"
        />
      </Svg>
    </Animated.View>
  );
}

// --- Material auf der Kugel ----------------------------------------------------------------

/** Glas-Glanz: weicher Lichtfleck oben links, kleiner harter Glanzpunkt, Lichtkante unten rechts */
function Shine({ size: S, id }: { size: number; id: string }) {
  const r = S / 2;
  const a0 = (25 * Math.PI) / 180;
  const a1 = (75 * Math.PI) / 180;
  const rr = r - S * 0.045;
  return (
    <Svg width={S} height={S} style={StyleSheet.absoluteFill}>
      <Defs>
        <RadialGradient id={`${id}-shine`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.55} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse
        cx={S * 0.33}
        cy={S * 0.2}
        rx={S * 0.2}
        ry={S * 0.1}
        fill={`url(#${id}-shine)`}
        transform={`rotate(-28 ${S * 0.33} ${S * 0.2})`}
      />
      <Circle cx={S * 0.25} cy={S * 0.2} r={Math.max(0.8, S * 0.022)} fill="#FFFFFF" opacity={0.75} />
      <Path
        d={`M ${r + rr * Math.cos(a0)} ${r + rr * Math.sin(a0)} A ${rr} ${rr} 0 0 1 ${r + rr * Math.cos(a1)} ${r + rr * Math.sin(a1)}`}
        stroke="#FFFFFF"
        strokeOpacity={0.22}
        strokeWidth={Math.max(1, S * 0.03)}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

/** Perlmutt: ein zartes Band in Rosé/Hellblau wandert schräg über die Kugel */
function Pearl({ size: S, motion, id }: { size: number; motion: LunaTierMotion; id: string }) {
  const w = S * 0.75;
  const style = useAnimatedStyle(() => {
    // erste Hälfte: Band zieht durch, zweite Hälfte: Pause
    const p = Math.min(1, motion.shimmer.get() / 0.55);
    return { transform: [{ translateX: -w + p * (S + w * 1.4) }, { rotate: '24deg' }] };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.abs, { top: -S * 0.35, left: 0, width: w, height: S * 1.7 }, style]}>
      <Svg width={w} height={S * 1.7}>
        <Defs>
          <LinearGradient id={`${id}-pearl`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.38" stopColor="#FFE3F1" stopOpacity={0.32} />
            <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity={0.4} />
            <Stop offset="0.7" stopColor="#CFE6FF" stopOpacity={0.3} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={`M 0 0 H ${w} V ${S * 1.7} H 0 Z`} fill={`url(#${id}-pearl)`} />
      </Svg>
    </Animated.View>
  );
}

const AURORA = [
  { color: '#2FE39A', x: 0.22, sp: 1, ph: 0, w: 0.34 },
  { color: '#22D3EE', x: 0.52, sp: 2, ph: 0.33, w: 0.28 },
  { color: '#B57BFF', x: 0.8, sp: 1, ph: 0.66, w: 0.32 },
] as const;

/**
 * Nordlicht: drei weiche, schräge Lichtvorhänge (grün, türkis, violett), die sich langsam
 * hin und her wiegen und dabei heller und dunkler werden
 */
function AuroraBand({ i, size: S, motion, id }: { i: number; size: number; motion: LunaTierMotion; id: string }) {
  const b = AURORA[i];
  const W = S * b.w;
  const H = S * 1.25;
  const style = useAnimatedStyle(() => {
    const t = (motion.shimmer.get() * b.sp + b.ph) * Math.PI * 2;
    return {
      opacity: 0.6 + 0.4 * Math.sin(t * 2 + i),
      transform: [
        { translateX: b.x * S - W / 2 + Math.sin(t) * S * 0.12 },
        { translateY: -S * 0.12 },
        { rotate: `${-22 + Math.sin(t) * 8}deg` },
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.abs, { left: 0, top: 0, width: W, height: H }, style]}>
      <Svg width={W} height={H}>
        <Defs>
          <RadialGradient id={`${id}-au${i}`} cx="50%" cy="45%" r="50%">
            <Stop offset="0" stopColor={b.color} stopOpacity={0.62} />
            <Stop offset="0.55" stopColor={b.color} stopOpacity={0.28} />
            <Stop offset="1" stopColor={b.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={W / 2} cy={H / 2} rx={W / 2} ry={H / 2} fill={`url(#${id}-au${i})`} />
      </Svg>
    </Animated.View>
  );
}

// --- Bausteine für NexyAvatar ----------------------------------------------------------------

/** Hinter dem Körper: Sterne (Pro+), hintere Ringhälfte (Business+), Monde hinten (Teams) */
export function LunaTierBack({ tier, size: S, motion }: { tier: LunaTier; size: number; motion: LunaTierMotion }) {
  if (tier === 'free') return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID={`luna-tier-${tier}`}>
      {S >= 26 && STARS.map((_, i) => <Star key={i} i={i} size={S} motion={motion} />)}
      {tierAtLeast(tier, 'business') && <RingHalf size={S} motion={motion} front={false} />}
      {tier === 'teams' && S >= 30 && MOONS.map((_, i) => <Moon key={i} i={i} size={S} motion={motion} front={false} />)}
    </View>
  );
}

/** Auf der Kugel (beschnitten auf den Kreis): Perlmutt (Business) bzw. Nordlicht (Teams), Glas-Glanz (Pro+) */
export function LunaTierSurface({ tier, size: S, motion }: { tier: LunaTier; size: number; motion: LunaTierMotion }) {
  if (tier === 'free') return null;
  const id = `lt-${tier}-${Math.round(S)}`;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: S / 2, overflow: 'hidden' }]}>
      {tier === 'business' && <Pearl size={S} motion={motion} id={id} />}
      {tier === 'teams' && AURORA.map((_, i) => <AuroraBand key={i} i={i} size={S} motion={motion} id={id} />)}
      <Shine size={S} id={id} />
    </View>
  );
}

/** Vor dem Körper: vordere Ringhälfte mit Glanzpunkt (Business+), Monde vorn (Teams) */
export function LunaTierFront({ tier, size: S, motion }: { tier: LunaTier; size: number; motion: LunaTierMotion }) {
  if (!tierAtLeast(tier, 'business')) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <RingHalf size={S} motion={motion} front />
      {tier === 'teams' && S >= 30 && MOONS.map((_, i) => <Moon key={i} i={i} size={S} motion={motion} front />)}
    </View>
  );
}

/** Stärkeres Leuchten ab Pro („Vollmond“) */
export function lunaTierGlow(tier: LunaTier, S: number, pal: LunaPalette) {
  return tier === 'free'
    ? `0 0 ${S * 0.45}px ${S * 0.08}px ${pal.glow(0.45)}`
    : `0 0 ${S * 0.6}px ${S * 0.14}px ${pal.glow(0.62)}`;
}

/** Lunas Stufe aus dem eigenen Abo (außerhalb des PlanProviders: Gratis) */
export function useLunaTier(): LunaTier {
  return lunaTierOf(usePlanMaybe()?.info?.plan);
}

/** Rollen-Abzeichen unter Lunas Namen: Starthelferin · Assistentin · Büroleitung · Teamleiterin */
export function LunaRoleBadge({ tier, style }: { tier: LunaTier; style?: StyleProp<ViewStyle> }) {
  const accent = lunaPalette(useDesign().accent).accent;
  const tone =
    tier === 'teams'
      ? { bg: 'rgba(181,123,255,0.16)', border: 'rgba(34,211,238,0.55)', text: '#B9F5FF' }
      : tier === 'business'
        ? { bg: 'rgba(246,197,82,0.14)', border: 'rgba(246,197,82,0.6)', text: '#FFE08A' }
        : tier === 'pro'
          ? { bg: `${accent}22`, border: `${accent}99`, text: accent }
          : { bg: 'rgba(255,255,255,0.06)', border: 'rgba(255,255,255,0.18)', text: 'rgba(255,255,255,0.7)' };
  return (
    <View style={[styles.badge, { backgroundColor: tone.bg, borderColor: tone.border }, style]} testID={`luna-role-${tier}`}>
      <Text style={[styles.badgeText, { color: tone.text }]}>{LUNA_ROLES[tier]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute', left: 0, top: 0 },
  moon: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  badge: { alignSelf: 'center', borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
});
