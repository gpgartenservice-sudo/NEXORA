import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Colors, Spacing } from '@/constants/theme';
import { AppBackdrop, useDesign } from '@/features/design/backgrounds';
import { designActive, fineShade } from '@/features/design/design-logic';
import { holdPlanWall } from '@/features/plan/plan-wall';

import { AnalysisDetail, PlainButton } from './analysis-detail';
import { analysisArea, askAboutArea, weakestAreas, type AnalysisArea, type AnalysisAreaKey, type BusinessAnalysis } from './analysis-logic';
import { AnalysisMap, DRAWN_MS } from './analysis-map';
import { SIDES_FROM, WINDOW_BAR, elapsedText, mapLayout } from './analysis-map-logic';

/** Stand der Analyse: läuft, fertig (Antwort da) oder fehlgeschlagen (Fehler steht im Chat) */
export type AnalysisPhase = 'running' | 'done' | 'failed';

export type AnalysisTexts = {
  title: string;
  /** Satz, solange Luna rechnet */
  running: string;
  /** fertig, aber ohne Punkte */
  done: string;
  failed: string;
  hide: string;
  back: string;
};

// Der Kopf ist so hoch wie mit Lunas Fazit – sonst spränge die Zeichnung, wenn es erscheint
const HEAD_WIDE = 128;
const HEAD_NARROW = 172;
const FOOT_H = 72;
/** Fahrplan fertig: kurz stehen lassen, dann zeigt ihn die Seite */
const DONE_HOLD_MS = 1300;

/** Vollbild der Unternehmens-Analyse: dieselbe Zeichnung beim Warten und mit dem Ergebnis */
export function AnalysisScreen({
  phase,
  keys,
  company,
  sources,
  analysis,
  summary,
  scored = true,
  reopened = false,
  texts,
  error,
  autoClose = false,
  onRetry,
  onClose,
  onAsk,
}: {
  phase: AnalysisPhase;
  keys: readonly AnalysisAreaKey[];
  company: string;
  sources?: Partial<Record<AnalysisAreaKey, string>>;
  analysis?: BusinessAnalysis | null;
  /** Lunas Gesamtfazit (Text aus dem Chat) */
  summary?: string;
  scored?: boolean;
  /** Ergebnis aus dem Chat erneut geöffnet: steht sofort da */
  reopened?: boolean;
  texts: AnalysisTexts;
  /** Warum es nicht geklappt hat */
  error?: string;
  /** Fertig ohne Punkte: von selbst schließen (das Ergebnis steht auf der Seite dahinter) */
  autoClose?: boolean;
  /** nur, wenn ein neuer Versuch etwas ändern kann */
  onRetry?: () => void;
  onClose: () => void;
  /** Schickt eine Bitte zu einem Bereich in den Chat */
  onAsk?: (text: string) => void;
}) {
  // Hintergrund aus Profil → Design, wie auf allen Seiten
  const design = useDesign();
  const reduce = useReducedMotion();
  const instant = reduce || reopened;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= SIDES_FROM;
  const pad = wide ? Spacing.xxl : 20;
  const contentW = Math.min(width - 2 * pad, 1040);
  // Mac-App: unter den Fensterknöpfen anfangen
  const top = insets.top + (wide && Platform.OS === 'web' ? WINDOW_BAR + 16 : 16);
  const headH = wide ? HEAD_WIDE : HEAD_NARROW;
  const freeH = height - top - insets.bottom - headH - FOOT_H;
  const layout = useMemo(() => mapLayout(keys.length, contentW, freeH), [keys.length, contentW, freeH]);

  // Kommt die Antwort sehr schnell, wird erst die Zeichnung fertig
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [shown, setShown] = useState<AnalysisPhase>(reopened ? phase : 'running');
  useEffect(() => {
    if (phase === 'running' || shown !== 'running') return;
    const t = setTimeout(() => setShown(phase), instant ? 0 : Math.max(0, DRAWN_MS - (Date.now() - startedAt)));
    return () => clearTimeout(t);
  }, [phase, shown, instant, startedAt]);

  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (shown !== 'running') return;
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [shown, startedAt]);

  // „Kontingent aufgebraucht“ läge sonst unsichtbar hinter dieser Ansicht
  useEffect(() => holdPlanWall(), []);

  const fade = useSharedValue(0);
  useEffect(() => {
    fade.set(withTiming(1, { duration: 160 }));
  }, [fade]);
  const closing = useRef(false);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    fade.set(
      withTiming(0, { duration: 160 }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  const result = shown === 'done' ? analysis : null;
  useEffect(() => {
    if (!autoClose || shown !== 'done') return;
    const t = setTimeout(close, DONE_HOLD_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, autoClose]);

  const [selected, setSelected] = useState<AnalysisAreaKey | null>(null);
  const current = selected ? result?.areas.find((a) => a.key === selected) : undefined;
  const back = () => (current ? setSelected(null) : close());

  const go = (area: AnalysisArea) => {
    close();
    router.push(analysisArea(area.key).href);
  };
  const ask = (area: AnalysisArea) => {
    close();
    onAsk?.(askAboutArea(area));
  };

  const weakest = result ? weakestAreas(result, 1)[0] : undefined;
  const first = weakest && (weakest.score ?? 10) <= 6 ? weakest : undefined;

  const retry = () => {
    setStartedAt(Date.now());
    setSeconds(0);
    setShown('running');
    onRetry?.();
  };

  const title = shown === 'failed' ? texts.failed : texts.title;
  // Technische Einzelheiten (nach der Leerzeile) stehen im Chat bzw. auf der Seite
  const reason = error?.split('\n\n')[0];
  const note = shown === 'running' ? texts.running : shown === 'failed' ? reason : (result || !autoClose) && summary ? summary : texts.done;

  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.get() }));

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={back}>
      <Animated.View style={[styles.root, fadeStyle]} accessibilityViewIsModal testID="nexy-analysis">
        {designActive(design) && (
          <>
            <AppBackdrop />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${fineShade(design)})` }]} pointerEvents="none" />
          </>
        )}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingTop: top }]}
          bounces={false}
          importantForAccessibility={current ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={!!current}>
          <View style={{ width: contentW }}>
            <View style={{ minHeight: headH }}>
              <View style={styles.titleRow}>
                <Text style={[styles.title, wide && styles.titleWide]} accessibilityRole="header">
                  {title}
                </Text>
                <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Schließen" style={styles.close}>
                  <X size={22} color={Colors.text} strokeWidth={2} />
                </Pressable>
              </View>
              {!!note && (
                <Text style={styles.note} accessibilityLiveRegion="polite">
                  {note}
                </Text>
              )}
              {shown === 'running' && <Text style={styles.elapsed}>Läuft seit {elapsedText(seconds)}</Text>}
            </View>

            <AnalysisMap
              layout={layout}
              keys={keys}
              company={company}
              sources={sources}
              analysis={result}
              waiting={shown === 'running'}
              scored={scored}
              instant={instant}
              onSelect={setSelected}
            />
          </View>
        </ScrollView>

        <View
          style={[styles.foot, !wide && styles.footLine, { paddingBottom: insets.bottom + 12 }]}
          importantForAccessibility={current ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={!!current}>
          <View style={[{ width: contentW }, wide && styles.footWide]}>
            {shown === 'running' && <Text style={styles.hide}>{texts.hide}</Text>}
            {first && (
              <PlainButton primary label={`${analysisArea(first.key).label} zuerst ansehen`} onPress={() => setSelected(first.key)} />
            )}
            {shown === 'failed' && onRetry && <PlainButton primary label="Noch einmal versuchen" onPress={retry} />}
            {((shown === 'failed' && !onRetry) || (shown === 'done' && !result && !autoClose)) && (
              <PlainButton primary label={texts.back} onPress={close} />
            )}
          </View>
        </View>

        {current && (
          <AnalysisDetail
            area={current}
            onClose={() => setSelected(null)}
            onGo={() => go(current)}
            onAsk={onAsk ? () => ask(current) : undefined}
          />
        )}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  scroll: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', paddingBottom: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  title: { flexShrink: 1, color: Colors.text, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  titleWide: { fontSize: 26, lineHeight: 32, letterSpacing: -0.3 },
  note: { maxWidth: 720, color: '#D4D4D8', fontSize: 15, lineHeight: 22, marginBottom: 16 },
  elapsed: { color: Colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: -12, fontVariant: ['tabular-nums'] },
  close: { width: 44, height: 44, marginRight: -11, alignItems: 'center', justifyContent: 'center' },
  foot: { minHeight: FOOT_H, paddingTop: 12, alignItems: 'center' },
  footLine: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.14)' },
  footWide: { alignItems: 'flex-start' },
  hide: { color: Colors.textMuted, fontSize: 13, lineHeight: 18, paddingVertical: 15 },
});
