import { ChevronRight } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { Colors } from '@/constants/theme';
import { useHover } from '@/hooks/use-hover';

import { SCORE_COLORS, analysisArea, formatScore, scoreTone, type AnalysisArea, type AnalysisAreaKey, type BusinessAnalysis } from './analysis-logic';
import { DOT_GAP, LINE_AT, resultLine, scoreExtent, type MapLayout } from './analysis-map-logic';

// durchscheinend statt grau: bleibt auch auf farbigen Hintergründen (Profil → Design) sichtbar
const LINE = 'rgba(255,255,255,0.28)';
const EMPTY = 'rgba(255,255,255,0.2)';
const WAVE = 'rgba(255,255,255,0.8)';
const DOT_H = 8;

/** Die Zeilen der Zeichnung haben feste Höhen – sehr große Systemschrift liefe sonst ineinander */
const MAX_FONT = 1.2;

const OUT = Easing.out(Easing.cubic);
const DRAW_DELAY = 120;
const DRAW_MS = 520;
/** So lange braucht die Zeichnung, bis man sie lesen kann – vorher kommen keine Punkte */
export const DRAWN_MS = DRAW_DELAY + DRAW_MS + 500;
const SCORE_MS = 480;
const SCORE_GAP = 45;
const WAVE_MS = 1100;
const WAVE_REST = 500;
/** So viel später beginnt die Welle im nächsten Bereich */
const WAVE_STEP = 110;
/** Länge der Welle als Anteil der Skala */
const WAVE_LEN = 0.3;

/** Rot, Gelb oder Grün; ohne Punkte weiß */
export const scoreColor = (score: number | null) => {
  const tone = scoreTone(score);
  return tone === 'none' ? Colors.text : SCORE_COLORS[tone];
};

/**
 * Mindmap der Unternehmens-Analyse: links/rechts (breit) oder an einem Stamm (Handy). Jeder Ast läuft
 * in eine Skala aus zehn Punkten aus. Solange Luna rechnet, steht dort, was eingetragen ist, eine Welle
 * läuft durch die Skalen und in der Mitte dreht sich ein Ring; mit der Antwort füllen sich die Punkte.
 */
export function AnalysisMap({
  layout,
  keys,
  company,
  sources,
  analysis,
  waiting,
  elapsed,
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
  /** „12 Sekunden“ – Wartezeit neben dem Ladering */
  elapsed: string;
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
      {/* deckend gezeichnet und als Ganzes durchscheinend: sonst würden gemeinsame Stücke heller */}
      <Svg width={width} height={height} style={[StyleSheet.absoluteFill, styles.lines]} pointerEvents="none">
        <Path
          d={layout.areas
            .filter((a) => a.side === side)
            .map((a) => a.path)
            .join('')}
          stroke="#FFFFFF"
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
            waiting={waiting && !instant}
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
        {waiting && (
          <Animated.View
            entering={instant ? undefined : FadeIn.duration(160)}
            exiting={instant ? undefined : FadeOut.duration(120)}
            style={[styles.loading, mode === 'tree' && styles.overallTree]}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Luna rechnet">
            <Ring still={instant} />
            <View>
              <Text style={styles.loadingTitle} maxFontSizeMultiplier={MAX_FONT}>Luna rechnet</Text>
              <Text style={styles.loadingTime} maxFontSizeMultiplier={MAX_FONT}>seit {elapsed}</Text>
            </View>
          </Animated.View>
        )}
        {analysis && (
          <Animated.View
            entering={instant ? undefined : FadeIn.delay(keys.length * SCORE_GAP + SCORE_MS).duration(160)}
            style={[styles.overall, mode === 'tree' && styles.overallTree]}>
            <Text style={[styles.overallNumber, { color: scoreColor(analysis.overall) }]} maxFontSizeMultiplier={MAX_FONT}>{formatScore(analysis.overall)}</Text>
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
  waiting,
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
  waiting: boolean;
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
      <Scale width={box.w} score={score} ticks={scored} waiting={waiting} order={order + 1} delay={delay} instant={instant} />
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

/** Zehn Felder nebeneinander; ohne Punkte (Fahrplan) eine durchgehende Linie */
function Dots({ width, count, color }: { width: number; count: number; color: string }) {
  return (
    <View style={[styles.dots, { width }]}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.dot, { height: count === 1 ? 2 : DOT_H, backgroundColor: color }]} />
      ))}
    </View>
  );
}

/** Skala aus zehn Punkten: So viele leuchten in der Ampelfarbe, wie Luna vergeben hat */
export function Scale({
  width,
  score,
  ticks,
  waiting,
  order = 0,
  delay = 0,
  instant,
}: {
  width: number;
  score: number | null;
  /** false: keine Punkte, nur eine Linie */
  ticks: boolean;
  /** Luna rechnet: eine Welle läuft durch die Felder */
  waiting: boolean;
  /** Reihenfolge der Welle */
  order?: number;
  delay?: number;
  instant: boolean;
}) {
  const target = scoreExtent(score, width);
  const extent = useSharedValue(instant ? target : 0);
  useEffect(() => {
    extent.set(instant ? target : withDelay(delay, withTiming(target, { duration: SCORE_MS, easing: OUT })));
  }, [instant, target, delay, extent]);
  const fillStyle = useAnimatedStyle(() => ({ width: extent.get() }));
  const count = ticks ? 10 : 1;

  return (
    <View style={{ width, height: 14 }} pointerEvents="none">
      <View style={[styles.clip, { width }]}>
        <Dots width={width} count={count} color={EMPTY} />
      </View>
      {waiting && <Wave width={width} count={count} order={order} />}
      <Animated.View style={[styles.clip, fillStyle]}>
        <Dots width={width} count={count} color={scoreColor(score)} />
      </Animated.View>
    </View>
  );
}

/** Heller Abschnitt, der von links nach rechts durch die Felder zieht – Bereich für Bereich versetzt */
function Wave({ width, count, order }: { width: number; count: number; order: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(
      withDelay(
        DRAW_DELAY + DRAW_MS + order * WAVE_STEP,
        withRepeat(withSequence(withTiming(1, { duration: WAVE_MS, easing: Easing.inOut(Easing.quad) }), withDelay(WAVE_REST, withTiming(0, { duration: 0 }))), -1),
      ),
    );
  }, [t, order]);
  const w = width * WAVE_LEN;
  // das Fenster wandert, die Felder darin bleiben stehen
  const windowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -w + (width + w) * t.get() }] }));
  const stillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: w - (width + w) * t.get() }] }));
  return (
    <Animated.View exiting={FadeOut.duration(160)} style={[styles.clip, { width }]}>
      <Animated.View style={[styles.clip, styles.inner, { width: w }, windowStyle]}>
        <Animated.View style={stillStyle}>
          <Dots width={width} count={count} color={WAVE} />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const RING = 32;

/** Ladering: ein Viertel des Kreises dreht sich, solange Luna rechnet */
function Ring({ still }: { still: boolean }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!still) turn.set(withRepeat(withTiming(360, { duration: 1100, easing: Easing.linear }), -1));
  }, [turn, still]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  const r = RING / 2 - 2;
  const c = 2 * Math.PI * r;
  return (
    <Animated.View style={[{ width: RING, height: RING }, style]}>
      <Svg width={RING} height={RING}>
        <Circle cx={RING / 2} cy={RING / 2} r={r} stroke={LINE} strokeWidth={3} fill="none" />
        <Circle cx={RING / 2} cy={RING / 2} r={r} stroke={Colors.text} strokeWidth={3} strokeLinecap="round" strokeDasharray={`${c / 4} ${c}`} fill="none" />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  lines: { opacity: 0.28 },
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
  // die Verbindungslinie trifft die Felder in der Mitte
  dots: { position: 'absolute', left: 0, top: 0, height: DOT_H, flexDirection: 'row', alignItems: 'center', gap: DOT_GAP },
  dot: { flex: 1, borderRadius: 2 },
  clip: { position: 'absolute', left: 0, top: -DOT_H / 2, height: DOT_H, overflow: 'hidden' },
  inner: { top: 0 },
  loading: { position: 'absolute', left: 0, top: LINE_AT + 18, flexDirection: 'row', alignItems: 'center', gap: 12 },
  loadingTitle: { color: Colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  loadingTime: { color: Colors.textMuted, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  overall: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  overallTree: { paddingLeft: 20 },
  overallNumber: { color: Colors.text, fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  overallOf: { color: Colors.textMuted, fontSize: 13, lineHeight: 18 },
});
