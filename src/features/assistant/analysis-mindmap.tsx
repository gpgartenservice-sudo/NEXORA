import { router } from 'expo-router';
import { AlertTriangle, ArrowRight, ChevronRight, MessageCircle, Receipt, X } from 'lucide-react-native';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import { Colors, MonoFont, Spacing, accentAlpha } from '@/constants/theme';
import { navItem } from '@/features/navigation/nav-items';

import {
  analysisArea,
  askAboutArea,
  formatScore,
  scoreTone,
  scoreWord,
  weakestAreas,
  type AnalysisArea,
  type AnalysisAreaKey,
  type BusinessAnalysis,
  type ScoreTone,
} from './analysis-logic';

type Icon = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** Ampelfarben – fest (nicht die Akzentfarbe), damit „gut“ und „schlecht“ immer gleich aussehen */
const TONE: Record<ScoreTone, string> = {
  bad: '#FF6B6B',
  mid: '#FFC24B',
  good: '#2FE39A',
  none: 'rgba(255,255,255,0.34)',
};
const TONE_RGB: Record<ScoreTone, string> = {
  bad: '255,107,107',
  mid: '255,194,75',
  good: '47,227,154',
  none: '255,255,255',
};
const toneAlpha = (tone: ScoreTone, a: number) => `rgba(${TONE_RGB[tone]},${a})`;

/** Symbol je Bereich – wie in der Navigation (Rechnungen haben dort keinen eigenen Punkt) */
const navIcon = (name: string): Icon => (navItem(name)?.icon as Icon | undefined) ?? Receipt;
const AREA_ICONS: Record<AnalysisAreaKey, Icon> = {
  kunden: navIcon('kunden'),
  auftraege: navIcon('auftraege'),
  rechnungen: Receipt,
  finanzen: navIcon('finanzen'),
  termine: navIcon('termine'),
  aufgaben: navIcon('aufgaben'),
  social: navIcon('social'),
  werbung: navIcon('werbung'),
};

const TAU = Math.PI * 2;
const SNAP = Easing.out(Easing.exp);
const POP = { damping: 9, stiffness: 220 };
const BEAM_H = 10;
const LABEL_W = 98;
const NODE_TICKS = 10;
const ORB_TICKS = 40;

// Ablauf (ms): Mitte → Äste schießen nacheinander raus → Bereiche ploppen auf und zählen hoch
const ORB_AT = 60;
const BRANCH_AT = 420;
const BRANCH_GAP = 95;
const BRANCH_MS = 300;
const TICK_MS = 55;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Zurück-Taste / Escape: erst die Detailansicht schließen, dann die Mindmap (mit Ausblenden) */
export type MindmapHandle = { back: () => void };

type Placed = {
  area: AnalysisArea;
  x: number;
  y: number;
  /** Richtung von der Mitte (Einheitsvektor) */
  dx: number;
  dy: number;
  /** wann der Ast losschießt (ms) */
  at: number;
};

/**
 * Ergebnis der Unternehmens-Analyse als Mindmap: In der Mitte die Gesamtnote, rundherum die Bereiche mit
 * 1–10 Punkten (ein Ring aus 10 Strichen pro Bereich). Beim Öffnen pulsiert die Mitte auf und zählt hoch,
 * dann schießen die Äste nacheinander als Lichtstrahlen heraus; jeder Bereich ploppt am Ende auf, seine
 * Striche leuchten einer nach dem anderen und die Zahl zählt mit. Danach fließen Lichtpunkte durch die
 * Äste, der schwächste Bereich pulsiert rot. Antippen öffnet die Probleme und den Lösungsweg.
 */
export function AnalysisMindmap({
  analysis,
  summary,
  onClose,
  onAsk,
  closeLabel = 'Zurück zum Chat',
  ref,
}: {
  ref?: Ref<MindmapHandle>;
  analysis: BusinessAnalysis;
  /** Lunas Gesamtfazit (Text aus dem Chat) */
  summary?: string;
  onClose: () => void;
  /** „Mit Luna angehen“: schickt eine Bitte zu diesem Bereich in den Chat */
  onAsk?: (text: string) => void;
  closeLabel?: string;
}) {
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 700;
  const [selected, setSelected] = useState<AnalysisAreaKey | null>(null);

  // Bühne: eine Ellipse, die den Platz zwischen Kopf und Fuß ausnutzt (am Handy höher als breit)
  const headerH = 64;
  const footerH = wide ? 150 : 190;
  const stageW = Math.min(width - Spacing.lg, 780);
  // sehr niedrige Fenster (z. B. Handy quer): Bühne nicht kleiner als 290 – der Rest lässt sich scrollen
  const stageH = clamp(height - insets.top - insets.bottom - headerH - footerH, 290, 720);
  const short = Math.min(stageW, stageH);
  const node = Math.round(clamp(short * 0.17, 58, 84));
  const orb = Math.round(clamp(short * 0.31, 100, 160));
  // oben und unten Platz für Bereich + Beschriftung, nie über die Bühne hinaus
  const ry = Math.max(orb / 2 + node / 2 + 8, stageH / 2 - node / 2 - 30);
  // breit und niedrig (Handy quer, flaches Fenster): in die Breite ziehen, damit sich nichts drängt
  const rx = Math.max(orb / 2 + node, Math.min(stageW / 2 - LABEL_W / 2 - 4, Math.max(stageH * 0.62, ry * 3)));
  const cx = stageW / 2;
  const cy = stageH / 2;

  const weakest = weakestAreas(analysis, 1)[0];
  const alarmKey = weakest && (weakest.score ?? 10) <= 6 ? weakest.key : null;

  const placed: Placed[] = useMemo(() => {
    const n = analysis.areas.length;
    return analysis.areas.map((area, i) => {
      const a = -Math.PI / 2 + (i / n) * TAU;
      const x = cx + Math.cos(a) * rx;
      const y = cy + Math.sin(a) * ry;
      const len = Math.hypot(x - cx, y - cy) || 1;
      return { area, x, y, dx: (x - cx) / len, dy: (y - cy) / len, at: BRANCH_AT + i * BRANCH_GAP };
    });
  }, [analysis.areas, cx, cy, rx, ry]);
  const settledAt = BRANCH_AT + placed.length * BRANCH_GAP + BRANCH_MS + 10 * TICK_MS + 200;

  const fade = useSharedValue(0);
  const orbIn = useSharedValue(reduce ? 1 : 0);
  const shock = useSharedValue(0);
  const total = useSharedValue(reduce ? (analysis.overall ?? 0) : 0);
  const settled = useSharedValue(reduce ? 1 : 0);

  useEffect(() => {
    fade.set(withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) }));
    if (reduce) return;
    orbIn.set(withDelay(ORB_AT, withSpring(1, POP)));
    shock.set(withDelay(ORB_AT + 40, withTiming(1, { duration: 620, easing: Easing.out(Easing.cubic) })));
    total.set(withDelay(ORB_AT + 160, withTiming(analysis.overall ?? 0, { duration: 1300, easing: Easing.out(Easing.cubic) })));
    settled.set(withDelay(settledAt, withTiming(1, { duration: 500 })));
    // nur beim Öffnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closing = useSharedValue(0);
  const close = () => {
    if (closing.get()) return;
    closing.set(1);
    fade.set(
      withTiming(0, { duration: 280 }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  useImperativeHandle(ref, () => ({ back: () => (selected ? setSelected(null) : close()) }));

  const go = (area: AnalysisArea) => {
    setSelected(null);
    close();
    router.push(analysisArea(area.key).href);
  };
  const current = selected ? analysis.areas.find((a) => a.key === selected) : undefined;

  const ask = (area: AnalysisArea) => {
    setSelected(null);
    close();
    onAsk?.(askAboutArea(area));
  };

  const rootStyle = useAnimatedStyle(() => ({ opacity: fade.get() }));
  const orbStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, orbIn.get() * 1.5),
    transform: [{ scale: 0.3 + 0.7 * orbIn.get() }],
  }));
  const shockStyle = useAnimatedStyle(() => ({
    opacity: shock.get() > 0 && shock.get() < 1 ? 0.9 * (1 - shock.get()) : 0,
    transform: [{ scale: 0.6 + 2.6 * shock.get() }],
  }));
  const hintStyle = useAnimatedStyle(() => ({
    opacity: settled.get(),
    transform: [{ translateY: 10 * (1 - settled.get()) }],
  }));

  const overallTone = scoreTone(analysis.overall === null ? null : Math.round(analysis.overall));
  const scored = analysis.areas.filter((a) => a.score !== null).length;

  return (
    <Animated.View style={[styles.root, rootStyle]} testID="analysis-mindmap">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        showsVerticalScrollIndicator={false}
        bounces={false}
        importantForAccessibility={current ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={!!current}>
      {/* Kopf */}
      <View style={[styles.header, { height: headerH, width: Math.min(width, 900) }]}>
        <View style={styles.headerTexts}>
          <Text style={styles.kicker}>UNTERNEHMENS-CHECK</Text>
          <Text style={styles.title} accessibilityRole="header">
            So steht dein Unternehmen da
          </Text>
        </View>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Schließen" hitSlop={12} style={styles.closeBtn}>
          <X size={20} color="rgba(255,255,255,0.8)" strokeWidth={2.2} />
        </Pressable>
      </View>

      {/* Bühne */}
      <View style={{ width: stageW, height: stageH }}>
        <Svg width={stageW} height={stageH} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <RadialGradient id="mmGlow" cx="50%" cy="50%" r="50%">
              <Stop offset={0} stopColor={TONE[overallTone]} stopOpacity={0.16} />
              <Stop offset={1} stopColor={TONE[overallTone]} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx={cx} cy={cy} rx={rx * 0.9} ry={ry * 0.9} fill="url(#mmGlow)" />
          <Ellipse cx={cx} cy={cy} rx={rx} ry={ry} stroke="rgba(255,255,255,0.06)" strokeWidth={1} fill="none" />
          <Ellipse
            cx={cx}
            cy={cy}
            rx={rx * 0.62}
            ry={ry * 0.62}
            stroke="rgba(255,255,255,0.04)"
            strokeWidth={1}
            strokeDasharray="3 6"
            fill="none"
          />
        </Svg>

        {/* Äste mit Lichtpunkten */}
        {placed.map((p, i) => (
          <Branch key={p.area.key} placed={p} cx={cx} cy={cy} orb={orb} node={node} index={i} reduce={reduce} />
        ))}

        {/* Mitte: Gesamtnote */}
        <View style={[styles.center, { left: cx - orb / 2, top: cy - orb / 2, width: orb, height: orb }]} pointerEvents="none">
          <Animated.View
            style={[styles.shock, { width: orb, height: orb, borderRadius: orb / 2, borderColor: TONE[overallTone] }, shockStyle]}
          />
          <Animated.View style={[{ width: orb, height: orb }, orbStyle]}>
            <TickRing
              size={orb}
              count={ORB_TICKS}
              value={total}
              scale={ORB_TICKS / 10}
              color={TONE[overallTone]}
              tickW={2.5}
              tickH={Math.max(7, orb * 0.07)}
            />
            <View
              style={[
                styles.orbCore,
                {
                  width: orb * 0.74,
                  height: orb * 0.74,
                  borderRadius: orb * 0.37,
                  left: orb * 0.13,
                  top: orb * 0.13,
                  borderColor: toneAlpha(overallTone, 0.45),
                  boxShadow: `0 0 36px ${toneAlpha(overallTone, 0.35)}`,
                },
              ]}>
              <CountUp value={total} decimals={1} style={[styles.orbNumber, { fontSize: orb * 0.25 }]} empty={analysis.overall === null} />
              <Text style={styles.orbOf}>VON 10</Text>
            </View>
          </Animated.View>
        </View>

        {/* Bereiche */}
        {placed.map((p, i) => (
          <AreaNode
            key={p.area.key}
            placed={p}
            node={node}
            index={i}
            reduce={reduce}
            alarm={p.area.key === alarmKey}
            onPress={() => setSelected(p.area.key)}
          />
        ))}
      </View>

      {/* Fuß */}
      <Animated.View style={[styles.footer, { height: footerH, width: Math.min(width - Spacing.xl * 2, 620) }, hintStyle]}>
        {!!summary && (
          <Text style={styles.summary} numberOfLines={wide ? 3 : 5}>
            {summary}
          </Text>
        )}
        <Text style={styles.hint}>
          {scored} von {analysis.areas.length} Bereichen bewertet · Tippe auf einen Bereich für Probleme und Lösungsweg
        </Text>
        <Pressable onPress={close} accessibilityRole="button" hitSlop={8} style={styles.back}>
          <Text style={styles.backText}>{closeLabel}</Text>
        </Pressable>
      </Animated.View>
      </ScrollView>

      {current && (
        <AreaSheet area={current} onClose={() => setSelected(null)} onGo={() => go(current)} onAsk={onAsk ? () => ask(current) : undefined} />
      )}
    </Animated.View>
  );
}

/** Mindmap als eigenes Vollbild (z. B. aus dem Chat erneut geöffnet) */
export function AnalysisMindmapModal({
  analysis,
  summary,
  onClose,
  onAsk,
}: {
  analysis: BusinessAnalysis;
  summary?: string;
  onClose: () => void;
  onAsk?: (text: string) => void;
}) {
  const map = useRef<MindmapHandle>(null);
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => map.current?.back()}>
      <AnalysisMindmap ref={map} analysis={analysis} summary={summary} onClose={onClose} onAsk={onAsk} />
    </Modal>
  );
}

/** Ring aus Strichen: `value` (0 … 10) mal `scale` Striche leuchten in `color` */
function TickRing({
  size,
  count,
  value,
  scale = 1,
  color,
  tickW,
  tickH,
}: {
  size: number;
  count: number;
  value: SharedValue<number>;
  scale?: number;
  color: string;
  tickW: number;
  tickH: number;
}) {
  return (
    <View style={[StyleSheet.absoluteFill, { width: size, height: size }]} pointerEvents="none">
      {Array.from({ length: count }, (_, i) => (
        <Tick key={i} i={i} count={count} size={size} value={value} scale={scale} color={color} w={tickW} h={tickH} />
      ))}
    </View>
  );
}

function Tick({
  i,
  count,
  size,
  value,
  scale,
  color,
  w,
  h,
}: {
  i: number;
  count: number;
  size: number;
  value: SharedValue<number>;
  scale: number;
  color: string;
  w: number;
  h: number;
}) {
  const angle = (i / count) * 360;
  const place = {
    left: size / 2 - w / 2,
    top: size / 2 - h / 2,
    width: w,
    height: h,
    borderRadius: w / 2,
    transform: [{ rotate: `${angle}deg` }, { translateY: -(size / 2 - h / 2) }],
  };
  const litStyle = useAnimatedStyle(() => {
    const on = Math.min(1, Math.max(0, value.get() * scale - i));
    return { opacity: on, transform: [{ scaleY: 0.6 + 0.4 * on }] };
  });
  return (
    <View style={[styles.tick, place]}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color, borderRadius: w / 2, boxShadow: `0 0 6px ${color}` }, litStyle]} />
    </View>
  );
}

/** Zahl, die mit einem Shared Value hochzählt (rendert nur sich selbst neu) */
function CountUp({
  value,
  decimals,
  style,
  empty,
}: {
  value: SharedValue<number>;
  decimals: number;
  style: object | object[];
  empty?: boolean;
}) {
  const factor = 10 ** decimals;
  const [shown, setShown] = useState(() => Math.round(value.get() * factor) / factor);
  useAnimatedReaction(
    () => Math.round(value.get() * factor) / factor,
    (now, before) => {
      if (now !== before) scheduleOnRN(setShown, now);
    },
  );
  const text = empty ? '–' : decimals ? shown.toFixed(decimals).replace('.', ',') : String(Math.round(shown));
  return <Text style={style}>{text}</Text>;
}

/** Ast von der Mitte zum Bereich: schießt als Lichtstrahl heraus, danach fließen Lichtpunkte hindurch */
function Branch({
  placed: p,
  cx,
  cy,
  orb,
  node,
  index,
  reduce,
}: {
  placed: Placed;
  cx: number;
  cy: number;
  orb: number;
  node: number;
  index: number;
  reduce: boolean;
}) {
  const tone = scoreTone(p.area.score);
  const x0 = cx + p.dx * (orb / 2 + 2);
  const y0 = cy + p.dy * (orb / 2 + 2);
  const x1 = p.x - p.dx * (node / 2 + 2);
  const y1 = p.y - p.dy * (node / 2 + 2);
  const length = Math.max(0, Math.hypot(x1 - x0, y1 - y0));
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const grow = useSharedValue(reduce ? 1 : 0);
  const flow = useSharedValue(0);
  const flowOn = useSharedValue(0);

  useEffect(() => {
    if (reduce) return;
    grow.set(withDelay(p.at, withTiming(1, { duration: BRANCH_MS, easing: SNAP })));
    // Lichtpunkte: laufen nach dem Aufbau endlos von der Mitte nach außen
    const start = p.at + BRANCH_MS + 900 + index * 140;
    flowOn.set(withDelay(start, withTiming(1, { duration: 0 })));
    flow.set(withDelay(start, withRepeat(withTiming(1, { duration: 1500 + (index % 3) * 260, easing: Easing.inOut(Easing.quad) }), -1, false)));
  }, [reduce, grow, flow, flowOn, p.at, index]);

  const beamStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, grow.get() * 3),
    transform: [{ rotate: `${angle}rad` }, { scaleX: grow.get() }],
  }));
  const dotStyle = useAnimatedStyle(() => {
    const t = flow.get();
    return {
      opacity: flowOn.get() * Math.sin(Math.PI * t) * 0.95,
      transform: [{ translateX: x0 + (x1 - x0) * t - 3 }, { translateY: y0 + (y1 - y0) * t - 3 }],
    };
  });
  if (length < 2) return null;
  const glowId = `mmb${index}g`;
  const coreId = `mmb${index}c`;
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.beam, { left: x0, top: y0 - BEAM_H / 2, width: length }, beamStyle]}>
        <Svg width={length} height={BEAM_H}>
          <Defs>
            <LinearGradient id={glowId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset={0} stopColor={TONE[tone]} stopOpacity={0.05} />
              <Stop offset={1} stopColor={TONE[tone]} stopOpacity={0.32} />
            </LinearGradient>
            <LinearGradient id={coreId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset={0} stopColor={TONE[tone]} stopOpacity={0.25} />
              <Stop offset={1} stopColor={TONE[tone]} stopOpacity={0.95} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={length} height={BEAM_H} rx={BEAM_H / 2} fill={`url(#${glowId})`} />
          <Rect x={0} y={BEAM_H / 2 - 1} width={length} height={2} rx={1} fill={`url(#${coreId})`} />
        </Svg>
      </Animated.View>
      {!reduce && (
        <Animated.View
          pointerEvents="none"
          style={[styles.flowDot, { backgroundColor: TONE[tone], boxShadow: `0 0 10px 3px ${toneAlpha(tone, 0.7)}` }, dotStyle]}
        />
      )}
    </>
  );
}

/** Ein Bereich: ploppt auf, wenn sein Ast ankommt – Striche leuchten nacheinander, die Zahl zählt hoch */
function AreaNode({
  placed: p,
  node,
  index,
  reduce,
  alarm,
  onPress,
}: {
  placed: Placed;
  node: number;
  index: number;
  reduce: boolean;
  alarm: boolean;
  onPress: () => void;
}) {
  const { area } = p;
  const info = analysisArea(area.key);
  const Icon = AREA_ICONS[area.key];
  const tone = scoreTone(area.score);
  const target = area.score ?? 0;
  const pop = useSharedValue(reduce ? 1 : 0);
  const wave = useSharedValue(0);
  const fill = useSharedValue(reduce ? target : 0);
  const pulse = useSharedValue(0);
  const press = useSharedValue(0);

  useEffect(() => {
    if (reduce) return;
    const arrive = p.at + BRANCH_MS - 40;
    pop.set(withDelay(arrive, withSpring(1, POP)));
    wave.set(withDelay(arrive, withTiming(1, { duration: 560, easing: Easing.out(Easing.cubic) })));
    fill.set(withDelay(arrive + 120, withTiming(target, { duration: Math.max(1, target) * TICK_MS * 1.6, easing: Easing.out(Easing.quad) })));
    if (alarm) {
      const after = arrive + 1400 + index * 30;
      pulse.set(withDelay(after, withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0, { duration: 900 })), -1, false)));
    }
  }, [reduce, pop, wave, fill, pulse, p.at, target, alarm, index]);

  const nodeStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.get() * 1.6),
    transform: [{ scale: (0.2 + 0.8 * pop.get()) * (1 - 0.06 * press.get()) }],
  }));
  const waveStyle = useAnimatedStyle(() => ({
    opacity: wave.get() > 0 && wave.get() < 1 ? 0.85 * (1 - wave.get()) : 0,
    transform: [{ scale: 1 + 1.2 * wave.get() }],
  }));
  const pulseStyle = useAnimatedStyle(() => ({ opacity: 0.15 + 0.6 * pulse.get(), transform: [{ scale: 1.08 + 0.22 * pulse.get() }] }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, pop.get() * 2 - 0.6)) }));

  const inner = node * 0.72;
  const label = `${info.label}: ${area.score === null ? 'keine Daten' : `${area.score} von 10 Punkten`} – ${area.headline}`;
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => press.set(withSpring(1, POP))}
      onPressOut={() => press.set(withSpring(0, POP))}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={[styles.nodeWrap, { left: p.x - LABEL_W / 2, top: p.y - node / 2, width: LABEL_W }]}>
      <Animated.View style={[{ width: node, height: node }, nodeStyle]}>
        {alarm && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.ring,
              { width: node, height: node, borderRadius: node / 2, borderColor: TONE.bad, boxShadow: `0 0 18px ${toneAlpha('bad', 0.8)}` },
              pulseStyle,
            ]}
          />
        )}
        <Animated.View
          pointerEvents="none"
          style={[styles.ring, { width: node, height: node, borderRadius: node / 2, borderColor: TONE[tone] }, waveStyle]}
        />
        <TickRing size={node} count={NODE_TICKS} value={fill} color={TONE[tone]} tickW={3} tickH={Math.max(6, node * 0.11)} />
        <View
          style={[
            styles.nodeCore,
            {
              width: inner,
              height: inner,
              borderRadius: inner / 2,
              left: (node - inner) / 2,
              top: (node - inner) / 2,
              borderColor: toneAlpha(tone, 0.5),
              boxShadow: `0 0 18px ${toneAlpha(tone, 0.28)}`,
            },
          ]}>
          <Icon size={Math.round(node * 0.17)} color={toneAlpha(tone, 0.85)} strokeWidth={2} />
          {area.score === null ? (
            <Text style={[styles.nodeNumber, styles.nodeNone, { fontSize: node * 0.22 }]}>–</Text>
          ) : (
            <CountUp value={fill} decimals={0} style={[styles.nodeNumber, { fontSize: node * 0.27, color: TONE[tone] }]} />
          )}
        </View>
        {alarm && (
          <View style={styles.alarmBadge} pointerEvents="none">
            <Text style={styles.alarmText}>!</Text>
          </View>
        )}
      </Animated.View>
      <Animated.View style={[styles.labelBox, labelStyle]} pointerEvents="none">
        <Text style={styles.label} numberOfLines={2}>
          {info.label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/** Detail zu einem Bereich: Punkte, was Luna sieht, Probleme und Lösungsweg */
function AreaSheet({
  area,
  onClose,
  onGo,
  onAsk,
}: {
  area: AnalysisArea;
  onClose: () => void;
  onGo: () => void;
  onAsk?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const info = analysisArea(area.key);
  const Icon = AREA_ICONS[area.key];
  const tone = scoreTone(area.score);
  const color = TONE[tone];
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(160)} style={[StyleSheet.absoluteFill, styles.dim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Details schließen" />
      </Animated.View>
      <Animated.View
        entering={SlideInDown.springify().damping(18).stiffness(180)}
        exiting={SlideOutDown.duration(200)}
        style={[styles.sheet, { maxHeight: height * 0.8, paddingBottom: insets.bottom + Spacing.lg, borderColor: toneAlpha(tone, 0.35) }]}>
        <View style={styles.grabber} />
        <View style={styles.sheetHead}>
          <View style={[styles.sheetIcon, { backgroundColor: toneAlpha(tone, 0.14), borderColor: toneAlpha(tone, 0.45) }]}>
            <Icon size={20} color={color} strokeWidth={2.1} />
          </View>
          <View style={styles.sheetTitles}>
            <Text style={styles.sheetKicker}>{info.label.toUpperCase()}</Text>
            <Text style={styles.sheetTitle} accessibilityRole="header">
              {area.headline}
            </Text>
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Schließen" hitSlop={12} style={styles.closeBtn}>
            <X size={18} color="rgba(255,255,255,0.75)" strokeWidth={2.2} />
          </Pressable>
        </View>

        <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody} showsVerticalScrollIndicator={false}>
          <View style={styles.scoreRow}>
            <Text style={[styles.scoreBig, { color }]}>{formatScore(area.score)}</Text>
            <View style={styles.scoreSide}>
              <Text style={styles.scoreOf}>
                {area.score === null ? 'KEINE BEWERTUNG' : 'VON 10 PUNKTEN'} · <Text style={{ color }}>{scoreWord(area.score).toUpperCase()}</Text>
              </Text>
              <View style={styles.segments}>
                {Array.from({ length: 10 }, (_, i) => (
                  <Animated.View
                    key={i}
                    entering={FadeIn.delay(80 + i * 45).duration(160)}
                    style={[
                      styles.segment,
                      area.score !== null && i < area.score
                        ? { backgroundColor: color, boxShadow: `0 0 8px ${toneAlpha(tone, 0.6)}` }
                        : null,
                    ]}
                  />
                ))}
              </View>
            </View>
          </View>

          {!!area.summary && <Text style={styles.sheetSummary}>{area.summary}</Text>}

          {area.problems.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>PROBLEME</Text>
              {area.problems.map((pr, i) => (
                <Animated.View key={`${i}-${pr}`} entering={FadeInDown.delay(120 + i * 70).duration(240)} style={styles.problem}>
                  <AlertTriangle size={16} color={TONE.bad} strokeWidth={2.2} />
                  <Text style={styles.problemText}>{pr}</Text>
                </Animated.View>
              ))}
            </View>
          )}

          {area.steps.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>LÖSUNGSWEG</Text>
              {area.steps.map((st, i) => (
                <Animated.View key={`${i}-${st}`} entering={FadeInDown.delay(260 + i * 90).duration(260)} style={styles.step}>
                  <View style={styles.stepRail}>
                    <View style={styles.stepDot}>
                      <Text style={styles.stepNumber}>{i + 1}</Text>
                    </View>
                    {i < area.steps.length - 1 && <View style={styles.stepLine} />}
                  </View>
                  <Text style={styles.stepText}>{st}</Text>
                </Animated.View>
              ))}
            </View>
          )}

          <View style={styles.actions}>
            <Pressable onPress={onGo} accessibilityRole="button" style={styles.goBtn}>
              <Text style={styles.goText}>Zu {info.label}</Text>
              <ArrowRight size={16} color={Colors.onAccent} strokeWidth={2.4} />
            </Pressable>
            {onAsk && (
              <Pressable onPress={onAsk} accessibilityRole="button" style={styles.askBtn}>
                <MessageCircle size={16} color="#FFFFFF" strokeWidth={2.2} />
                <Text style={styles.askText}>Mit Luna angehen</Text>
              </Pressable>
            )}
          </View>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

/** Karte im Chat unter Lunas Antwort: Gesamtnote, Ampel je Bereich – öffnet die Mindmap */
export function AnalysisCard({ analysis, onPress }: { analysis: BusinessAnalysis; onPress: () => void }) {
  const tone = scoreTone(analysis.overall === null ? null : Math.round(analysis.overall));
  return (
    <Animated.View entering={FadeInDown.duration(260)}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Mindmap öffnen – Gesamtnote ${formatScore(analysis.overall)} von 10`}
        style={({ pressed }) => [styles.card, { borderColor: toneAlpha(tone, 0.4) }, pressed && styles.cardPressed]}>
        <View style={[styles.cardScore, { borderColor: TONE[tone], boxShadow: `0 0 14px ${toneAlpha(tone, 0.35)}` }]}>
          <Text style={[styles.cardNumber, { color: TONE[tone] }]}>{formatScore(analysis.overall)}</Text>
        </View>
        <View style={styles.cardTexts}>
          <Text style={styles.cardTitle}>Unternehmens-Check · Mindmap</Text>
          <View style={styles.cardDots}>
            {analysis.areas.map((a) => (
              <View key={a.key} style={[styles.cardDot, { backgroundColor: TONE[scoreTone(a.score)] }]} />
            ))}
            <Text style={styles.cardHint}>{analysis.areas.length} Bereiche</Text>
          </View>
        </View>
        <ChevronRight size={18} color="rgba(255,255,255,0.6)" strokeWidth={2.2} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: '#000000' },
  scroll: { flex: 1, alignSelf: 'stretch' },
  scrollContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.lg, gap: Spacing.md },
  headerTexts: { flex: 1, gap: 2 },
  kicker: { color: accentAlpha(1), fontFamily: MonoFont, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.4 },
  title: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  center: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  shock: { position: 'absolute', borderWidth: 2 },
  orbCore: {
    position: 'absolute',
    backgroundColor: '#0B0B0D',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbNumber: { color: '#FFFFFF', fontWeight: '800', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  orbOf: { color: 'rgba(255,255,255,0.5)', fontFamily: MonoFont, fontSize: 10, letterSpacing: 1.2, marginTop: -2 },
  tick: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.1)' },
  beam: { position: 'absolute', height: BEAM_H, transformOrigin: '0% 50%' },
  flowDot: { position: 'absolute', left: 0, top: 0, width: 6, height: 6, borderRadius: 3 },
  nodeWrap: { position: 'absolute', alignItems: 'center' },
  ring: { position: 'absolute', left: 0, top: 0, borderWidth: 2 },
  nodeCore: {
    position: 'absolute',
    backgroundColor: '#0E0E10',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  nodeNumber: { fontWeight: '800', fontVariant: ['tabular-nums'] },
  nodeNone: { color: 'rgba(255,255,255,0.4)' },
  alarmBadge: {
    position: 'absolute',
    right: -2,
    top: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: TONE.bad,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#000000',
  },
  alarmText: { color: '#000000', fontSize: 12, fontWeight: '900', lineHeight: 14 },
  labelBox: { marginTop: 5, maxWidth: LABEL_W, alignItems: 'center' },
  // dunkler Grund: Äste laufen hinter der Beschriftung durch, nicht durch den Text
  label: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 11.5,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 14,
    backgroundColor: 'rgba(0,0,0,0.78)',
    borderRadius: 7,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  footer: { alignItems: 'center', justifyContent: 'center', gap: Spacing.sm },
  summary: { color: 'rgba(255,255,255,0.82)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  hint: { color: 'rgba(255,255,255,0.42)', fontSize: 12, textAlign: 'center' },
  back: { paddingVertical: Spacing.sm, paddingHorizontal: Spacing.lg },
  backText: { color: 'rgba(255,255,255,0.6)', fontSize: 13.5, textDecorationLine: 'underline' },
  dim: { backgroundColor: 'rgba(0,0,0,0.62)' },
  sheet: {
    position: 'absolute',
    bottom: 0,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 580,
    backgroundColor: '#0E0E10',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: Spacing.sm,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)', marginBottom: Spacing.md },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.xl },
  sheetIcon: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  sheetTitles: { flex: 1, gap: 2 },
  sheetKicker: { color: 'rgba(255,255,255,0.5)', fontFamily: MonoFont, fontSize: 11, letterSpacing: 1.2 },
  sheetTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', letterSpacing: -0.2 },
  sheetScroll: { flexGrow: 0 },
  sheetBody: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.lg, gap: Spacing.lg },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  scoreBig: { fontSize: 46, fontWeight: '900', letterSpacing: -1.5, minWidth: 44, fontVariant: ['tabular-nums'] },
  scoreSide: { flex: 1, gap: Spacing.sm },
  scoreOf: { color: 'rgba(255,255,255,0.55)', fontFamily: MonoFont, fontSize: 11, letterSpacing: 1 },
  segments: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.1)' },
  sheetSummary: { color: 'rgba(255,255,255,0.86)', fontSize: 15, lineHeight: 22 },
  section: { gap: Spacing.sm },
  sectionTitle: { color: 'rgba(255,255,255,0.5)', fontFamily: MonoFont, fontSize: 11, fontWeight: '700', letterSpacing: 1.4 },
  problem: {
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: 'rgba(255,107,107,0.08)',
    borderRadius: 12,
    padding: Spacing.md,
  },
  problemText: { flex: 1, color: '#FFFFFF', fontSize: 14, lineHeight: 20 },
  step: { flexDirection: 'row', gap: Spacing.md },
  stepRail: { alignItems: 'center', width: 26 },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: accentAlpha(0.16),
    borderWidth: 1.5,
    borderColor: accentAlpha(0.9),
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumber: { color: accentAlpha(1), fontSize: 12.5, fontWeight: '800' },
  stepLine: { flex: 1, width: 2, backgroundColor: accentAlpha(0.25), marginVertical: 3, minHeight: 10 },
  stepText: { flex: 1, color: '#FFFFFF', fontSize: 14.5, lineHeight: 21, paddingTop: 2, paddingBottom: Spacing.md },
  actions: { gap: Spacing.sm, marginTop: Spacing.xs },
  goBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.buttonPrimary,
    borderRadius: 14,
    paddingVertical: 14,
  },
  goText: { color: Colors.onAccent, fontSize: 15, fontWeight: '800' },
  askBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderRadius: 14,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  askText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.sm,
    padding: Spacing.md,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  cardPressed: { opacity: 0.75 },
  cardScore: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  cardNumber: { fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
  cardTexts: { flex: 1, gap: 6 },
  cardTitle: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
  cardDots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardDot: { width: 8, height: 8, borderRadius: 4 },
  cardHint: { color: 'rgba(255,255,255,0.45)', fontSize: 12, marginLeft: 4 },
});
