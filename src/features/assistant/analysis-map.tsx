import { ChevronRight } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { Colors } from '@/constants/theme';
import { useHover } from '@/hooks/use-hover';

import { analysisArea, formatScore, scoreTone, type AnalysisArea, type AnalysisAreaKey, type BusinessAnalysis } from './analysis-logic';
import { LINE_AT, resultLine, type MapLayout } from './analysis-map-logic';

// durchscheinend statt grau: bleibt auch auf farbigen Hintergründen (Profil → Design) sichtbar
const LINE = 'rgba(255,255,255,0.28)';
const TICK = 'rgba(255,255,255,0.48)';

/** Die Zeilen der Zeichnung haben feste Höhen – sehr große Systemschrift liefe sonst ineinander */
const MAX_FONT = 1.2;

const OUT = Easing.out(Easing.cubic);
const DRAW_DELAY = 120;
const DRAW_MS = 520;
/** So lange braucht die Zeichnung, bis man sie lesen kann – vorher kommen keine Punkte */
export const DRAWN_MS = DRAW_DELAY + DRAW_MS + 500;
const SCORE_MS = 480;
const SCORE_GAP = 45;

/** Farbe nur für das, was Aufmerksamkeit braucht (1–4 Punkte) – alles andere bleibt weiß */
export const scoreColor = (score: number | null) => (scoreTone(score) === 'bad' ? Colors.danger : Colors.text);

/**
 * Mindmap der Unternehmens-Analyse: links/rechts (breit) oder an einem Stamm (Handy). Jeder Ast läuft
 * in eine Skala von 1 bis 10 aus. Solange Luna rechnet, steht dort, was eingetragen ist, und auf der
 * Skala der Firma läuft ein Abschnitt hin und her; mit der Antwort fahren die Marken auf die Punkte.
 */
export function AnalysisMap({
  layout,
  keys,
  company,
  sources,
  analysis,
  waiting,
  scored = true,
  instant,
  onSelect,
}: {
  layout: MapLayout;
  keys: readonly AnalysisAreaKey[];
  company: string;
  sources?: Partial<Record<AnalysisAreaKey, string>>;
  analysis?: BusinessAnalysis | null;
  waiting: boolean;
  /** false: Luna vergibt keine Punkte (Wachstums-Fahrplan) – dann ohne Skalen */
  scored?: boolean;
  /** ohne Aufbau (aus dem Chat erneut geöffnet oder „Bewegung reduzieren“) */
  instant: boolean;
  onSelect: (key: AnalysisAreaKey) => void;
}) {
  const { root, mode, width, height } = layout;
  const drawn = useSharedValue(instant ? 1 : 0);
  useEffect(() => {
    if (!instant) drawn.set(withDelay(DRAW_DELAY, withTiming(1, { duration: DRAW_MS, easing: Easing.inOut(Easing.cubic) })));
  }, [drawn, instant]);

  // Die Zeichnung entsteht von der Firma aus: nach links und rechts, am Handy nach unten
  const rightX = root.x + root.w;
  const wipeRight = useAnimatedStyle(() => ({ width: (width - rightX) * drawn.get() }));
  const wipeLeft = useAnimatedStyle(() => ({ width: root.x * drawn.get() }));
  const wipeDown = useAnimatedStyle(() => ({ height: (height - LINE_AT) * drawn.get() }));

  const part = (side: 'left' | 'right') => (
    <>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* ein einziger Pfad: Einzeln übereinander würden die gemeinsamen Stücke heller */}
        <Path
          d={layout.areas
            .filter((a) => a.side === side)
            .map((a) => a.path)
            .join('')}
          stroke={LINE}
          strokeWidth={1}
          fill="none"
        />
      </Svg>
      {layout.areas.map((a, i) =>
        a.side === side ? (
          <AreaBlock
            key={keys[i]}
            areaKey={keys[i]}
            box={a}
            source={sources?.[keys[i]]}
            area={analysis?.areas.find((x) => x.key === keys[i])}
            answered={!!analysis}
            scored={scored}
            order={i}
            instant={instant}
            onPress={() => onSelect(keys[i])}
          />
        ) : null,
      )}
    </>
  );

  return (
    <View style={{ width, height }}>
      {mode === 'sides' ? (
        <>
          <Animated.View style={[styles.wipe, { left: rightX, top: 0, height }, wipeRight]}>
            <View style={{ position: 'absolute', left: -rightX, top: 0, width, height }}>{part('right')}</View>
          </Animated.View>
          <Animated.View style={[styles.wipe, { right: width - root.x, top: 0, height }, wipeLeft]}>
            <View style={{ position: 'absolute', right: root.x - width, top: 0, width, height }}>{part('left')}</View>
          </Animated.View>
        </>
      ) : (
        <Animated.View style={[styles.wipe, { left: 0, top: LINE_AT, width }, wipeDown]}>
          <View style={{ position: 'absolute', left: 0, top: -LINE_AT, width, height }}>{part('right')}</View>
        </Animated.View>
      )}

      <View style={{ position: 'absolute', left: root.x, top: root.y, width: root.w }} pointerEvents="none">
        <View style={styles.nameRow}>
          <Text style={styles.company} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT}>
            {company}
          </Text>
        </View>
        <Scale
          width={root.w}
          score={analysis?.overall ?? null}
          ticks={scored}
          waiting={waiting && !instant}
          delay={keys.length * SCORE_GAP}
          instant={instant}
        />
        {analysis && (
          <Animated.View
            entering={instant ? undefined : FadeIn.delay(keys.length * SCORE_GAP + SCORE_MS).duration(160)}
            style={[styles.overall, mode === 'tree' && styles.overallTree]}>
            <Text style={styles.overallNumber} maxFontSizeMultiplier={MAX_FONT}>{formatScore(analysis.overall)}</Text>
            <Text style={styles.overallOf} maxFontSizeMultiplier={MAX_FONT}>{analysis.overall === null ? 'noch keine Punkte' : 'von 10 Punkten'}</Text>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

function AreaBlock({
  areaKey,
  box,
  source,
  area,
  answered,
  scored,
  order,
  instant,
  onPress,
}: {
  areaKey: AnalysisAreaKey;
  box: { x: number; y: number; w: number; h: number };
  source?: string;
  area?: AnalysisArea;
  answered: boolean;
  scored: boolean;
  order: number;
  instant: boolean;
  onPress: () => void;
}) {
  const { hovered, hoverProps } = useHover();
  const { label } = analysisArea(areaKey);
  const score = area?.score ?? null;
  const delay = order * SCORE_GAP;
  const line = area ? resultLine(area) : answered ? 'Dazu hat Luna nichts gesagt' : source;
  return (
    <Pressable
      onPress={onPress}
      disabled={!area}
      {...hoverProps}
      accessibilityRole={area ? 'button' : 'text'}
      accessibilityLabel={`${label}: ${!area ? (line ?? '') : `${score === null ? 'keine Daten' : `${score} von 10 Punkten`}, ${line}`}`}
      style={({ pressed }) => [
        { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h - 8 },
        pressed && styles.pressed,
      ]}>
      <View style={styles.nameRow}>
        <Text style={[styles.label, hovered && !!area && styles.labelHover]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT}>
          {label}
        </Text>
        {area && (
          <Animated.Text
            entering={instant ? undefined : FadeIn.delay(delay + SCORE_MS - 120).duration(160)}
            maxFontSizeMultiplier={MAX_FONT}
            style={score === null ? styles.none : [styles.score, { color: scoreColor(score) }]}>
            {score === null ? 'Keine Daten' : score}
          </Animated.Text>
        )}
      </View>
      <Scale width={box.w} score={score} ticks={scored} waiting={false} delay={delay} instant={instant} />
      {!!line && (
        <Animated.Text
          key={area ? 'result' : 'source'}
          entering={area && !instant ? FadeIn.delay(delay).duration(160) : undefined}
          style={[styles.line, !!area && styles.lineResult]}
          numberOfLines={2}
          maxFontSizeMultiplier={MAX_FONT}>
          {line}
        </Animated.Text>
      )}
      {area && (
        <Animated.View entering={instant ? undefined : FadeIn.delay(delay).duration(160)} style={styles.more} pointerEvents="none">
          <ChevronRight size={16} color={hovered ? Colors.text : Colors.textMuted} strokeWidth={2} />
        </Animated.View>
      )}
    </Pressable>
  );
}

/** Länge des Abschnitts, der beim Warten über die Skala läuft */
const RUNNER = 0.16;

/** Linie mit zehn Strichen; der dicke Teil reicht bis zur Punktzahl und endet in einer Marke */
export function Scale({
  width,
  score,
  ticks,
  waiting,
  delay = 0,
  instant,
}: {
  width: number;
  score: number | null;
  ticks: boolean;
  waiting: boolean;
  delay?: number;
  instant: boolean;
}) {
  const target = (score ?? 0) / 10;
  const from = useSharedValue(0);
  const to = useSharedValue(instant ? target : 0);
  const mark = useSharedValue(instant && score !== null ? 1 : 0);

  useEffect(() => {
    if (waiting) {
      const run = { duration: 1500, easing: Easing.inOut(Easing.quad) };
      to.set(RUNNER);
      from.set(withDelay(DRAW_DELAY + DRAW_MS, withRepeat(withTiming(1 - RUNNER, run), -1, true)));
      to.set(withDelay(DRAW_DELAY + DRAW_MS, withRepeat(withTiming(1, run), -1, true)));
      return;
    }
    if (instant) {
      from.set(0);
      to.set(target);
      mark.set(score === null ? 0 : 1);
      return;
    }
    from.set(withDelay(delay, withTiming(0, { duration: SCORE_MS, easing: OUT })));
    to.set(withDelay(delay, withTiming(target, { duration: SCORE_MS, easing: OUT })));
    mark.set(withDelay(delay, withTiming(score === null ? 0 : 1, { duration: 120 })));
  }, [waiting, instant, target, score, delay, from, to, mark]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: from.get() * width }, { scaleX: Math.max(0, to.get() - from.get()) }],
  }));
  const markStyle = useAnimatedStyle(() => ({ opacity: mark.get(), transform: [{ translateX: to.get() * width - 3 }] }));
  const color = scoreColor(score);

  return (
    <View style={{ width, height: 14 }} pointerEvents="none">
      <View style={styles.axis} />
      {ticks &&
        Array.from({ length: 10 }, (_, i) => (
          <View key={i} style={[styles.tick, { left: Math.round(((i + 1) / 10) * width) - 1 }, (i + 1) % 5 === 0 && styles.tickLong]} />
        ))}
      <Animated.View style={[styles.fill, { width, backgroundColor: color }, fillStyle]} />
      <Animated.View style={[styles.mark, { backgroundColor: color }, markStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  wipe: { position: 'absolute', overflow: 'hidden' },
  nameRow: {
    height: LINE_AT,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  company: { flexShrink: 1, color: Colors.text, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  label: { flexShrink: 1, color: Colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  labelHover: { textDecorationLine: 'underline' },
  score: { fontSize: 20, lineHeight: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  none: { color: Colors.textMuted, fontSize: 13, lineHeight: 20 },
  line: { color: Colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2, paddingRight: 24 },
  more: { position: 'absolute', right: -5, top: LINE_AT + 17 },
  lineResult: { color: '#D4D4D8' },
  pressed: { opacity: 0.6 },
  axis: { position: 'absolute', left: 0, right: 0, top: 0, height: 1, backgroundColor: LINE },
  tick: { position: 'absolute', top: 1, width: 1, height: 4, backgroundColor: TICK },
  tickLong: { height: 7 },
  fill: { position: 'absolute', left: 0, top: -1, height: 3, transformOrigin: '0% 50%' },
  mark: { position: 'absolute', left: 0, top: -6, width: 3, height: 13 },
  overall: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  overallTree: { paddingLeft: 20 },
  overallNumber: { color: Colors.text, fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  overallOf: { color: Colors.textMuted, fontSize: 13, lineHeight: 18 },
});
