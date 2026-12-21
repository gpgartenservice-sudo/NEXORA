import { Check } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Colors, MonoFont, Spacing, accentAlpha } from '@/constants/theme';
import { useAppointments } from '@/features/appointments/appointments-provider';
import { useCrm } from '@/features/crm/crm-provider';
import { useDocuments } from '@/features/documents/documents-provider';
import { useFinance } from '@/features/finance/finance-provider';
import { useGoals } from '@/features/goals/goals-provider';
import { NAV_ITEMS, type NavItem } from '@/features/navigation/nav-items';
import { useSocial } from '@/features/social/social-provider';
import { useNavVisible } from '@/features/team/area-gate';

import type { BusinessAnalysis } from './analysis-logic';
import { AnalysisMindmap, type MindmapHandle } from './analysis-mindmap';
import { NexyAvatar } from './nexy-avatar';

/** Stand der Analyse: läuft, fertig (Antwort da) oder fehlgeschlagen (Fehler steht im Chat) */
export type AnalysisPhase = 'running' | 'done' | 'failed';

export type AnalysisTexts = { done: string; failed: string; hide: string };
const CHAT_TEXTS: AnalysisTexts = {
  done: 'HIER IST DEIN ERGEBNIS',
  failed: 'MEHR DAZU IM CHAT',
  hide: 'Ausblenden – Luna rechnet im Chat weiter',
};

/**
 * Ablauf: Luna wird zum Lichtpunkt und zündet einmal rundherum alle Bereiche (intro) → der Punkt
 * blitzt von Bereich zu Bereich (scan) → zurück zur Mitte (return) → Luna ist wieder da (done/failed).
 */
type Step = 'intro' | 'scan' | 'return' | 'done' | 'failed' | 'map';

/** Bereiche, die Luna nicht auswertet (Start, sie selbst, Profil, „Mehr“, Tester-Chat – den sieht Luna nie) */
const NOT_ANALYZED = new Set(['home', 'assistent', 'profil', 'mehr', 'tester-chat']);
/** So lange läuft die Animation mindestens – auch wenn Luna schneller antwortet */
const MIN_MS = 4200;
/** So lange steht „Analyse fertig“, bevor es zurück in den Chat geht */
const DONE_HOLD_MS = 1300;
/** Mit Punkten je Bereich: so lange steht „Analyse fertig“, dann wird daraus die Mindmap */
const MAP_HOLD_MS = 950;
const FADE_IN_MS = 200;
const FADE_OUT_MS = 360;

// Einstieg
/** Luna federt kurz herein … */
const LUNA_IN_MS = 380;
/** … und schrumpft zum Lichtpunkt */
const COLLAPSE_MS = 280;
/** Ein Umlauf des Lichtpunkts, der die Bereiche zündet */
const ORBIT_MS = 720;
/** Der Umlauf läuft etwas weiter, damit die zuletzt gezündeten Bereiche ausglühen */
const ORBIT_END = 1.4;

// Analyse
/** Flug des Lichtpunkts von Bereich zu Bereich – sehr schnell */
const HOP_MS = 115;
/** kurzer Halt am Bereich */
const DWELL_MS = 85;
/** Der Lichtblitz zieht sich am Ziel so schnell zusammen */
const RETRACT_MS = 210;

const CHIP = 46;
/** Größe des Lichtpunkts */
const DOT = 14;
/** Kometenschweif beim Umlauf */
const TAIL_DOTS = 12;
const BEAM_H = 10;
const TAU = Math.PI * 2;
/** Schnell los, hart abgebremst */
const SNAP = Easing.out(Easing.exp);
const SLAM = { damping: 11, stiffness: 240 };

type Beam = { id: number; x0: number; y0: number; x1: number; y1: number; burst?: boolean };

/** Bereiche, die Luna auswertet – nur die, die man sehen darf */
function useAnalyzedAreas(): NavItem[] {
  const visible = useNavVisible();
  return NAV_ITEMS.filter((i) => !NOT_ANALYZED.has(i.name) && visible(i.name));
}

/** Anzahl der Einträge, die Luna auswertet (Kunden, Aufträge, Belege, Ausgaben, Termine, To-dos, Posts) */
function useEntryCount(): number {
  const { customers, orders } = useCrm();
  const { documents } = useDocuments();
  const { expenses } = useFinance();
  const { appointments } = useAppointments();
  const { todos } = useGoals();
  const { posts } = useSocial();
  return customers.length + orders.length + documents.length + expenses.length + appointments.length + todos.length + posts.length;
}

/** Nächster Bereich: nie derselbe oder der davor, lieber weit weg – so kreuzen sich die Blitze */
function pickNext(current: number, previous: number, count: number): number {
  if (count < 2) return 0;
  const all = Array.from({ length: count }, (_, i) => i);
  const far = all.filter((i) => {
    const gap = Math.min(Math.abs(i - current), count - Math.abs(i - current));
    return i !== previous && (count < 5 ? gap > 0 : gap >= 2);
  });
  const pool = far.length ? far : all.filter((i) => i !== current);
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Vollbild-Animation, während Luna das Unternehmen analysiert – schlicht und schnell, alles aus Licht:
 * Der Bildschirm wird schwarz, Luna federt herein und schrumpft zu einem Lichtpunkt. Der schießt nach
 * oben und rast einmal mit Kometenschweif um den Kreis; jeder Bereich zündet, wenn er vorbeikommt.
 * Dann blitzt der Punkt von Bereich zu Bereich – jeder Sprung ist ein kurzer Lichtstrahl, der sich am
 * Ziel sofort zusammenzieht, und der Bereich leuchtet auf. Darunter füllt sich der Ladebalken, bis die
 * Antwort da ist. Zum Schluss fliegt der Punkt zur Mitte, Lichtstrahlen schießen zu allen Bereichen,
 * Luna ist wieder da: „Analyse fertig“. „Ausblenden“ schließt vorher – Luna rechnet im Chat weiter.
 */
export function AnalysisOverlay({
  phase,
  onClose,
  texts = CHAT_TEXTS,
  analysis,
  summary,
  onAsk,
}: {
  phase: AnalysisPhase;
  onClose: () => void;
  /** Texte für einen anderen Ort als den Chat (z. B. Wachstums-Fahrplan) */
  texts?: AnalysisTexts;
  /** Punkte je Bereich: nach „Analyse fertig“ geht es in die Mindmap (statt zurück in den Chat) */
  analysis?: BusinessAnalysis | null;
  /** Lunas Gesamtfazit für die Mindmap */
  summary?: string;
  onAsk?: (text: string) => void;
}) {
  const areas = useAnalyzedAreas();
  const entries = useEntryCount();
  const count = Math.max(areas.length, 1);
  const reduce = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const radius = Math.round(Math.max(110, Math.min(170, Math.min(width - 2 * CHIP - 32, height * 0.5) / 2)));
  const stage = radius * 2 + CHIP;
  const c = stage / 2;
  const barWidth = Math.min(340, width - Spacing.xxl * 2);
  const hopMs = reduce ? 0 : HOP_MS;
  const pointOf = (i: number) => {
    const a = (i / count) * TAU - Math.PI / 2;
    return { x: c + Math.cos(a) * radius, y: c + Math.sin(a) * radius };
  };

  const [startedAt] = useState(() => Date.now());
  const [step, setStep] = useState<Step>('intro');
  const [beams, setBeams] = useState<Beam[]>([]);
  const [hit, setHit] = useState<{ index: number; id: number } | null>(null);
  // wo der Lichtpunkt gerade ist (nur in Effekten gelesen)
  const at = useRef({ x: c, y: c, index: -1, previous: -1, seq: 0 });

  const fade = useSharedValue(0);
  const intro = useSharedValue(0);
  const luna = useSharedValue(0);
  const dot = useSharedValue(0);
  const dotX = useSharedValue(c);
  const dotY = useSharedValue(c);
  const orbit = useSharedValue(reduce ? ORBIT_END : 0);
  const orbiting = useSharedValue(0);
  const shock = useSharedValue(0);
  const progress = useSharedValue(0);
  const lit = useSharedValue(0);

  const map = useRef<MindmapHandle>(null);
  const close = () => {
    cancelAnimation(progress);
    fade.set(
      withTiming(0, { duration: FADE_OUT_MS }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  /** Lichtpunkt zu (x, y) schicken – mit Lichtblitz dorthin */
  const flyTo = (x: number, y: number, ms: number) => {
    const id = ++at.current.seq;
    const { x: x0, y: y0 } = at.current;
    setBeams((list) => [...list.filter((b) => !b.burst).slice(-3), { id, x0, y0, x1: x, y1: y }]);
    dotX.set(withTiming(x, { duration: ms, easing: SNAP }));
    dotY.set(withTiming(y, { duration: ms, easing: SNAP }));
    at.current.x = x;
    at.current.y = y;
    return id;
  };

  const ring = () => {
    shock.set(0);
    shock.set(withTiming(1, { duration: 460, easing: Easing.out(Easing.cubic) }));
  };

  /** Umlauf fertig: Der Punkt steht oben am ersten Bereich, jetzt wird analysiert */
  const beginScan = () => {
    const top = pointOf(0);
    at.current = { ...at.current, x: top.x, y: top.y, index: 0, previous: -1 };
    setStep('scan');
  };

  // Während des Umlaufs fährt der Lichtpunkt den Kreis ab; oben angekommen geht die Analyse los
  useAnimatedReaction(
    () => orbit.get(),
    (o) => {
      if (!orbiting.get()) return;
      if (o >= 1) {
        orbiting.set(0);
        dotX.set(c);
        dotY.set(c - radius);
        scheduleOnRN(beginScan);
        return;
      }
      const a = o * TAU - Math.PI / 2;
      dotX.set(c + Math.cos(a) * radius);
      dotY.set(c + Math.sin(a) * radius);
    },
  );

  // Einstieg: schwarz – Luna federt herein, schrumpft zum Lichtpunkt, der schießt nach oben und zündet rundherum alles
  useEffect(() => {
    fade.set(withTiming(1, { duration: FADE_IN_MS, easing: Easing.out(Easing.cubic) }));
    intro.set(withDelay(reduce ? 0 : 420, withTiming(1, { duration: 480, easing: Easing.out(Easing.cubic) })));
    progress.set(
      withDelay(
        reduce ? 0 : 600,
        withSequence(
          withTiming(0.86, { duration: 14000, easing: Easing.out(Easing.quad) }),
          withTiming(0.97, { duration: 45000, easing: Easing.out(Easing.quad) }),
        ),
      ),
    );
    if (reduce) {
      dot.set(1);
      const t = setTimeout(beginScan, 300);
      return () => clearTimeout(t);
    }
    const timers: ReturnType<typeof setTimeout>[] = [];
    // herein mit Überschwinger, kurz stehen, dann zum Punkt zusammenziehen
    const collapseAt = LUNA_IN_MS;
    luna.set(
      withSequence(
        withTiming(1, { duration: 260, easing: Easing.out(Easing.back(2.2)) }),
        withDelay(LUNA_IN_MS - 260, withTiming(0, { duration: COLLAPSE_MS, easing: Easing.in(Easing.cubic) })),
      ),
    );
    dot.set(withDelay(collapseAt + COLLAPSE_MS - 60, withSpring(1, SLAM)));
    timers.push(setTimeout(ring, collapseAt + COLLAPSE_MS - 40));
    // nach oben schießen …
    const launchAt = collapseAt + COLLAPSE_MS + 120;
    timers.push(
      setTimeout(() => {
        flyTo(c, c - radius, HOP_MS + 30);
      }, launchAt),
    );
    // … und einmal rundherum
    timers.push(
      setTimeout(() => {
        orbiting.set(1);
        orbit.set(withTiming(ORBIT_END, { duration: ORBIT_MS * ORBIT_END, easing: Easing.linear }));
      }, launchAt + HOP_MS + 60),
    );
    return () => timers.forEach(clearTimeout);
    // nur beim Öffnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lichtpunkt blitzt von Bereich zu Bereich, bis die Antwort da ist
  useEffect(() => {
    if (step !== 'scan') return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const hop = () => {
      const next = pickNext(at.current.index, at.current.previous, count);
      const p = pointOf(next);
      const id = flyTo(p.x, p.y, hopMs);
      at.current.previous = at.current.index;
      at.current.index = next;
      timers.push(setTimeout(() => setHit({ index: next, id }), hopMs));
      timers.push(setTimeout(hop, hopMs + (reduce ? 650 : DWELL_MS)));
    };
    timers.push(setTimeout(hop, reduce ? 0 : 120));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Antwort da: Mindestdauer abwarten, dann zurück zur Mitte
  useEffect(() => {
    if (phase === 'running' || step !== 'scan') return;
    const t = setTimeout(() => setStep('return'), Math.max(0, MIN_MS - (Date.now() - startedAt)));
    return () => clearTimeout(t);
  }, [phase, step, startedAt]);

  // Zurück zur Mitte, Balken voll – Lichtstrahlen zu allen Bereichen, Luna ist wieder da
  useEffect(() => {
    if (step !== 'return') return;
    const ms = reduce ? 0 : 190;
    flyTo(c, c, ms);
    progress.set(withTiming(1, { duration: ms + 120, easing: Easing.out(Easing.cubic) }));
    const t = setTimeout(() => {
      dot.set(withTiming(0, { duration: 160 }));
      luna.set(withSpring(1, SLAM));
      ring();
      if (phase === 'done') {
        lit.set(withSequence(withTiming(1, { duration: 90 }), withTiming(0.5, { duration: 700 })));
        if (!reduce) {
          const base = ++at.current.seq * 100;
          setBeams(
            areas.map((_, i) => {
              const p = pointOf(i);
              return { id: base + i, x0: c, y0: c, x1: p.x, y1: p.y, burst: true };
            }),
          );
        }
      }
      setStep(phase === 'failed' ? 'failed' : 'done');
    }, ms + 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // „fertig“ kurz stehen lassen, dann ausblenden – oder mit Punkten je Bereich in die Mindmap
  useEffect(() => {
    if (step !== 'done' && step !== 'failed') return;
    const toMap = step === 'done' && !!analysis;
    const t = setTimeout(toMap ? () => setStep('map') : close, toMap ? (reduce ? 300 : MAP_HOLD_MS) : step === 'done' ? DONE_HOLD_MS : 1700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const rootStyle = useAnimatedStyle(() => ({ opacity: fade.get() }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, orbit.get()) }));
  const lunaStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, luna.get() * 1.6),
    transform: [{ scale: 0.25 + 0.75 * luna.get() }],
  }));
  const dotStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, dot.get()),
    transform: [{ translateX: dotX.get() - DOT / 2 }, { translateY: dotY.get() - DOT / 2 }, { scale: dot.get() * (orbiting.get() ? 1.25 : 1) }],
  }));
  const shockStyle = useAnimatedStyle(() => ({
    opacity: shock.get() > 0 && shock.get() < 1 ? 0.85 * (1 - shock.get()) : 0,
    transform: [{ scale: 0.2 + 2.2 * shock.get() }],
  }));
  const textsStyle = useAnimatedStyle(() => ({
    opacity: intro.get(),
    transform: [{ translateY: 22 * (1 - intro.get()) }],
  }));

  const ended = step === 'done' || step === 'failed';
  const area = hit ? areas[hit.index % count] : undefined;
  const title = step === 'done' ? 'Analyse fertig' : step === 'failed' ? 'Das hat nicht geklappt' : 'Luna analysiert dein Unternehmen';
  const status =
    step === 'done'
      ? texts.done
      : step === 'failed'
        ? texts.failed
        : step === 'intro' || !area
          ? '› BEREICHE WERDEN VERBUNDEN'
          : `› ${area.label.toUpperCase()}`;

  // Mindmap: übernimmt den schwarzen Bildschirm; beim Schließen blendet sie sich aus, dann das Ganze
  if (step === 'map' && analysis) {
    return (
      <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => map.current?.back()}>
        <Animated.View style={[styles.root, rootStyle]} accessibilityViewIsModal testID="nexy-analysis">
          <AnalysisMindmap ref={map} analysis={analysis} summary={summary} onClose={close} onAsk={onAsk} />
        </Animated.View>
      </Modal>
    );
  }

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <Animated.View style={[styles.root, rootStyle]} accessibilityViewIsModal testID="nexy-analysis">
        <View style={{ width: stage, height: stage }}>
          {/* Bahn, auf der die Bereiche liegen – erscheint mit dem Umlauf */}
          <Animated.View style={[StyleSheet.absoluteFill, ringStyle]} pointerEvents="none">
            <Svg width={stage} height={stage}>
              <Circle cx={c} cy={c} r={radius} stroke="rgba(255,255,255,0.08)" strokeWidth={1} fill="none" />
            </Svg>
          </Animated.View>

          {/* Lichtblitze */}
          {beams.map((b, i) => (
            <LightBeam key={b.id} beam={b} ms={b.burst ? 170 : hopMs} latest={i === beams.length - 1} dotX={dotX} dotY={dotY} />
          ))}

          {/* Luna – schrumpft zum Punkt und kommt am Ende zurück */}
          <View style={[styles.center, { width: stage, height: stage }]} pointerEvents="none">
            <Animated.View
              style={[styles.shock, { width: radius * 0.5, height: radius * 0.5, borderRadius: radius * 0.25 }, shockStyle]}
            />
            <Animated.View style={lunaStyle}>
              <NexyAvatar size={Math.round(radius * 0.55)} mood={step === 'done' ? 'happy' : step === 'failed' ? 'sad' : 'thinking'} />
            </Animated.View>
          </View>

          {/* Bereiche – zünden beim Umlauf nacheinander */}
          {areas.map((a, i) => {
            const p = pointOf(i);
            return (
              <AreaNode
                key={a.name}
                item={a}
                x={p.x}
                y={p.y}
                at={i / count}
                orbit={orbit}
                hitId={hit?.index === i ? hit.id : 0}
                lit={lit}
              />
            );
          })}

          {/* Kometenschweif beim Umlauf */}
          {!reduce &&
            Array.from({ length: TAIL_DOTS }, (_, k) => (
              <TailDot key={k} k={k} orbit={orbit} orbiting={orbiting} c={c} radius={radius} />
            ))}

          {/* der Lichtpunkt */}
          <Animated.View pointerEvents="none" style={[styles.dot, dotStyle]}>
            <View style={styles.dotCore} />
          </Animated.View>
        </View>

        <Animated.View style={[styles.texts, textsStyle]}>
          <View style={styles.titleRow}>
            {step === 'done' && (
              <View style={styles.doneBadge}>
                <Check size={14} color={Colors.onAccent} strokeWidth={3} />
              </View>
            )}
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
          </View>
          <Text style={[styles.status, ended && styles.statusEnded]} accessibilityLiveRegion="polite" numberOfLines={1}>
            {status}
          </Text>
          <ProgressBar progress={progress} intro={intro} width={barWidth} failed={step === 'failed'} />
          <BarReadout progress={progress} width={barWidth} entries={entries} areas={areas.length} />
        </Animated.View>

        {!ended && (
          <Pressable onPress={close} accessibilityRole="button" hitSlop={10} style={styles.hide}>
            <Text style={styles.hideText}>{texts.hide}</Text>
          </Pressable>
        )}
      </Animated.View>
    </Modal>
  );
}

/** Ein Punkt des Kometenschweifs: folgt dem Lichtpunkt auf dem Kreis, immer kleiner und blasser */
function TailDot({
  k,
  orbit,
  orbiting,
  c,
  radius,
}: {
  k: number;
  orbit: SharedValue<number>;
  orbiting: SharedValue<number>;
  c: number;
  radius: number;
}) {
  const size = DOT * (1 - (k / TAIL_DOTS) * 0.65);
  const style = useAnimatedStyle(() => {
    const o = orbit.get() - (k + 1) * 0.016;
    const a = o * TAU - Math.PI / 2;
    return {
      opacity: orbiting.get() && o > 0 ? 0.85 * (1 - k / TAIL_DOTS) : 0,
      transform: [{ translateX: c + Math.cos(a) * radius - size / 2 }, { translateY: c + Math.sin(a) * radius - size / 2 }],
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.tail, { width: size, height: size, borderRadius: size / 2 }, style]} />;
}

/**
 * Lichtblitz zwischen zwei Punkten: hinten durchsichtig, vorne weiß glühend. Der neueste wächst genau bis
 * zum Lichtpunkt mit (er folgt dessen Position, so hängt er nie hinterher); am Ziel zieht er sich sofort
 * zusammen und verlischt. Die Strahlen zum Schluss (burst) schießen von selbst nach außen.
 */
function LightBeam({
  beam,
  ms,
  latest,
  dotX,
  dotY,
}: {
  beam: Beam;
  ms: number;
  latest: boolean;
  dotX: SharedValue<number>;
  dotY: SharedValue<number>;
}) {
  const dx = beam.x1 - beam.x0;
  const dy = beam.y1 - beam.y0;
  const length = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const follow = !beam.burst;
  const full = useSharedValue(follow && ms ? 0 : 1);
  const grow = useSharedValue(follow || !ms ? 1 : 0);
  const retract = useSharedValue(0);

  useEffect(() => {
    if (!follow && ms) grow.set(withTiming(1, { duration: ms, easing: SNAP }));
    // angekommen: ab jetzt voll, egal wohin der Punkt weiterfliegt
    if (follow && ms) full.set(withDelay(ms + 10, withTiming(1, { duration: 0 })));
    retract.set(withDelay(ms + (follow ? 15 : 120), withTiming(1, { duration: RETRACT_MS + (follow ? 0 : 140), easing: Easing.in(Easing.quad) })));
  }, [follow, grow, retract, full, ms]);
  useEffect(() => {
    if (!latest) full.set(1);
  }, [latest, full]);

  const style = useAnimatedStyle(() => {
    // wie weit der Punkt auf diesem Strahl schon ist (0 … 1)
    const along = length ? ((dotX.get() - beam.x0) * dx + (dotY.get() - beam.y0) * dy) / (length * length) : 1;
    const head = follow && !full.get() ? Math.min(1, Math.max(0, along)) : grow.get();
    const r = retract.get();
    return {
      opacity: 1 - r * r,
      transform: [{ rotate: `${angle}rad` }, { translateX: r * head * length }, { scaleX: head * (1 - r) }],
    };
  });
  if (length < 1) return null;
  const glowId = `lb${beam.id}g`;
  const coreId = `lb${beam.id}c`;
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.beam, { left: beam.x0, top: beam.y0 - BEAM_H / 2, width: length }, style]}>
      <Svg width={length} height={BEAM_H}>
        <Defs>
          <LinearGradient id={glowId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset={0} stopColor={Colors.accent} stopOpacity={0} />
            <Stop offset={1} stopColor={Colors.accent} stopOpacity={0.5} />
          </LinearGradient>
          <LinearGradient id={coreId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset={0} stopColor={Colors.accent} stopOpacity={0} />
            <Stop offset={0.65} stopColor={Colors.accent} stopOpacity={0.9} />
            <Stop offset={1} stopColor="#FFFFFF" stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={length} height={BEAM_H} rx={BEAM_H / 2} fill={`url(#${glowId})`} />
        <Rect x={0} y={BEAM_H / 2 - 1.25} width={length} height={2.5} rx={1.25} fill={`url(#${coreId})`} />
      </Svg>
    </Animated.View>
  );
}

/** 0 … 1: wie weit ein Bereich beim Umlauf schon gezündet ist (on) und wie hell er dabei noch aufblitzt (pop) */
function ignition(orbit: number, at: number): { on: number; pop: number } {
  'worklet';
  const since = orbit - at;
  return {
    on: since > 0 ? Math.min(1, since / 0.05) : 0,
    pop: since > 0 ? Math.max(0, 1 - since / 0.3) : 0,
  };
}

/** Ein Bereich: zündet beim Umlauf (mit Aufblitzen), leuchtet hart auf, wenn ein Lichtblitz ihn trifft */
function AreaNode({
  item,
  x,
  y,
  at,
  orbit,
  hitId,
  lit,
}: {
  item: NavItem;
  x: number;
  y: number;
  /** Stelle auf dem Umlauf (0 … 1), an der der Bereich zündet */
  at: number;
  orbit: SharedValue<number>;
  hitId: number;
  lit: SharedValue<number>;
}) {
  const Icon = item.icon;
  const flash = useSharedValue(0);
  const wave = useSharedValue(1);

  useEffect(() => {
    if (!hitId) return;
    flash.set(withSequence(withTiming(1, { duration: 40 }), withTiming(0.12, { duration: 460, easing: Easing.out(Easing.quad) })));
    wave.set(0);
    wave.set(withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) }));
  }, [hitId, flash, wave]);

  // orbit.get() wird direkt in jedem Stil gelesen – nur so merkt Reanimated (auch im Web), dass er sich ändert
  const nodeStyle = useAnimatedStyle(() => {
    const { on, pop } = ignition(orbit.get(), at);
    const f = Math.max(flash.get(), lit.get(), pop);
    return {
      opacity: on * (0.72 + 0.28 * f),
      transform: [{ scale: on * (0.85 + 0.15 * on) + 0.28 * pop + 0.14 * Math.max(0, flash.get() - 0.12) + 0.05 * lit.get() }],
    };
  });
  const litStyle = useAnimatedStyle(() => ({ opacity: Math.max(flash.get(), lit.get(), ignition(orbit.get(), at).pop) }));
  const waveStyle = useAnimatedStyle(() => {
    const { pop } = ignition(orbit.get(), at);
    const w = wave.get() < 1 ? wave.get() : pop > 0 ? 1 - pop : 1;
    return { opacity: w < 1 ? 0.9 * (1 - w) : 0, transform: [{ scale: 1 + 1.1 * w }] };
  });

  return (
    <Animated.View style={[styles.node, { left: x - CHIP / 2, top: y - CHIP / 2 }, nodeStyle]} accessibilityLabel={item.label}>
      <Animated.View pointerEvents="none" style={[styles.wave, waveStyle]} />
      <Icon size={20} color="rgba(255,255,255,0.6)" strokeWidth={1.8} />
      <Animated.View style={[StyleSheet.absoluteFill, styles.nodeLit, litStyle]}>
        <View style={[StyleSheet.absoluteFill, styles.nodeTint]}>
          <Icon size={20} color={Colors.accent} strokeWidth={2.2} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

/** Schlanker Ladebalken – fährt beim Einstieg von der Mitte aus auf */
function ProgressBar({
  progress,
  intro,
  width,
  failed,
}: {
  progress: SharedValue<number>;
  intro: SharedValue<number>;
  width: number;
  failed: boolean;
}) {
  const trackStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: intro.get() }] }));
  const fillStyle = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));
  return (
    <Animated.View style={[styles.track, { width }, trackStyle]}>
      <Animated.View style={[styles.fill, failed && styles.fillFailed, fillStyle]} />
    </Animated.View>
  );
}

/** Zeile unter dem Balken: geprüfte Einträge (zählen mit) und Prozent – rendert sich allein neu */
function BarReadout({
  progress,
  width,
  entries,
  areas,
}: {
  progress: SharedValue<number>;
  width: number;
  entries: number;
  areas: number;
}) {
  const [percent, setPercent] = useState(0);
  useAnimatedReaction(
    () => Math.round(progress.get() * 100),
    (now, before) => {
      if (now !== before) scheduleOnRN(setPercent, now);
    },
  );
  const checked = Math.round((entries * percent) / 100);
  return (
    <View style={[styles.barFoot, { width }]}>
      <Text style={styles.barLabel}>
        {entries > 0 ? (
          <>
            EINTRÄGE <Text style={styles.barCount}>{checked.toLocaleString('de-DE')}</Text> / {entries.toLocaleString('de-DE')}
          </>
        ) : (
          `${areas} BEREICHE`
        )}
      </Text>
      <Text style={styles.percent} accessibilityLabel={`${percent} Prozent`}>
        {percent} %
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xxl,
    padding: Spacing.xl,
  },
  center: { position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
  shock: { position: 'absolute', borderWidth: 2, borderColor: Colors.accent, boxShadow: `0 0 20px ${accentAlpha(0.8)}` },
  beam: { position: 'absolute', height: BEAM_H, transformOrigin: '0% 50%' },
  dot: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: accentAlpha(0.4),
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `0 0 20px 8px ${accentAlpha(0.75)}`,
  },
  dotCore: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#FFFFFF' },
  tail: { position: 'absolute', left: 0, top: 0, backgroundColor: accentAlpha(0.9), boxShadow: `0 0 12px 3px ${accentAlpha(0.5)}` },
  node: {
    position: 'absolute',
    width: CHIP,
    height: CHIP,
    borderRadius: CHIP / 2,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: '#0E0E10',
    alignItems: 'center',
    justifyContent: 'center',
  },
  wave: {
    position: 'absolute',
    width: CHIP,
    height: CHIP,
    borderRadius: CHIP / 2,
    borderWidth: 2,
    borderColor: Colors.accent,
  },
  nodeLit: {
    borderRadius: CHIP / 2,
    borderWidth: 1.5,
    borderColor: Colors.accent,
    backgroundColor: '#0E0E10',
    overflow: 'hidden',
    boxShadow: `0 0 24px ${accentAlpha(0.75)}`,
  },
  nodeTint: { backgroundColor: accentAlpha(0.18), alignItems: 'center', justifyContent: 'center' },
  texts: { alignItems: 'center', gap: Spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  doneBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: '#FFFFFF', fontSize: 22, fontWeight: '800', letterSpacing: -0.3, textAlign: 'center' },
  status: {
    color: Colors.accent,
    fontSize: 13,
    fontWeight: '700',
    fontFamily: MonoFont,
    letterSpacing: 1.2,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  statusEnded: { color: 'rgba(255,255,255,0.66)' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2, backgroundColor: Colors.accent, boxShadow: `0 0 12px ${accentAlpha(0.9)}` },
  fillFailed: { backgroundColor: Colors.danger, boxShadow: '0 0 12px rgba(255,107,107,0.6)' },
  barFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  barLabel: { color: 'rgba(255,255,255,0.42)', fontSize: 11.5, fontFamily: MonoFont, letterSpacing: 0.6 },
  barCount: { color: '#FFFFFF', fontWeight: '700' },
  percent: { color: Colors.accent, fontSize: 12.5, fontWeight: '700', fontFamily: MonoFont },
  hide: { position: 'absolute', bottom: Spacing.xxl },
  hideText: { color: 'rgba(255,255,255,0.45)', fontSize: 13, textDecorationLine: 'underline' },
});
