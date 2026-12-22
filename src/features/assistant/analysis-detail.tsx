import { X } from 'lucide-react-native';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, SlideInDown, SlideInRight, SlideOutDown, SlideOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius, Spacing } from '@/constants/theme';
import { navItem } from '@/features/navigation/nav-items';

import { analysisArea, type AnalysisArea } from './analysis-logic';
import { Scale, scoreColor } from './analysis-map';
import { SIDES_FROM, WINDOW_BAR } from './analysis-map-logic';

const PANEL_W = 440;
// als Bézier: Easing.out(...) kennen die Web-Übergänge nicht und fielen auf linear zurück
const SLIDE = Easing.bezier(0.33, 1, 0.68, 1);

/** Ein Bereich im Einzelnen: Punkte, was hakt, was zu tun ist. Breit als Spalte rechts, am Handy von unten. */
export function AnalysisDetail({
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
  const { width, height } = useWindowDimensions();
  const side = width >= SIDES_FROM;
  const info = analysisArea(area.key);
  // „Rechnungen“ und „Umsatz & Gewinn“ liegen beide auf der Seite Finanzen – der Knopf nennt die Seite
  const page = navItem(info.href.slice(1))?.label ?? info.label;
  const pad = side ? Spacing.xxl : 20;
  const scaleW = (side ? PANEL_W : width) - 2 * pad;

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={[StyleSheet.absoluteFill, styles.dim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Details schließen" />
      </Animated.View>
      <Animated.View
        entering={(side ? SlideInRight : SlideInDown).duration(240).easing(SLIDE)}
        exiting={(side ? SlideOutRight : SlideOutDown).duration(180)}
        style={[
          styles.panel,
          side ? [styles.panelSide, { paddingTop: insets.top + (Platform.OS === 'web' ? WINDOW_BAR : 0) }] : [styles.panelBottom, { maxHeight: height * 0.88 }],
        ]}>
        <View style={[styles.head, { paddingLeft: pad, paddingRight: pad - 12 }]}>
          <Text style={styles.title} accessibilityRole="header">
            {info.label}
          </Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Schließen" style={styles.close}>
            <X size={20} color={Colors.text} strokeWidth={2} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: 24 }}>
          {area.score !== null && (
            <>
              <View style={styles.scoreRow}>
                <Text style={[styles.score, { color: scoreColor(area.score) }]}>{area.score}</Text>
                <Text style={styles.scoreOf}>von 10 Punkten</Text>
              </View>
              <Scale width={scaleW} score={area.score} ticks waiting={false} instant />
            </>
          )}

          <Text style={styles.headline}>{area.headline}</Text>
          {!!area.summary && <Text style={[styles.text, styles.summary]}>{area.summary}</Text>}

          {area.problems.length > 0 && (
            <>
              <Text style={styles.section} accessibilityRole="header">
                Was hakt
              </Text>
              {area.problems.map((p, i) => (
                <Text key={`${i}-${p}`} style={[styles.text, styles.item, i > 0 && styles.divided]}>
                  {p}
                </Text>
              ))}
            </>
          )}

          {area.steps.length > 0 && (
            <>
              <Text style={styles.section} accessibilityRole="header">
                Was du tun kannst
              </Text>
              {area.steps.map((s, i) => (
                <View key={`${i}-${s}`} style={[styles.step, styles.item, i > 0 && styles.divided]}>
                  <Text style={styles.stepNumber}>{i + 1}</Text>
                  <Text style={[styles.text, styles.stepText]}>{s}</Text>
                </View>
              ))}
            </>
          )}

        </ScrollView>

        <View style={[styles.actions, { paddingHorizontal: pad, paddingBottom: insets.bottom + 12 }]}>
          <PlainButton label={`${page} öffnen`} onPress={onGo} primary />
          {onAsk && <PlainButton label="Mit Luna besprechen" onPress={onAsk} />}
        </View>
      </Animated.View>
    </View>
  );
}

/** Maße wie der Button der App, aber ohne Leuchten und Anheben – die gehören nicht in diese Ansicht */
export function PlainButton({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, primary && styles.buttonPrimary, pressed && styles.pressed]}>
      <Text style={[styles.buttonText, primary && styles.buttonTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.64)' },
  panel: { position: 'absolute', backgroundColor: Colors.surfaceRaised, borderColor: Colors.border },
  panelSide: { top: 0, right: 0, bottom: 0, width: PANEL_W, borderLeftWidth: 1 },
  panelBottom: {
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 16 },
  title: { flexShrink: 1, color: Colors.text, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingTop: 8, paddingBottom: 12 },
  score: { fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  scoreOf: { color: Colors.textMuted, fontSize: 13, lineHeight: 18 },
  headline: { color: Colors.text, fontSize: 17, lineHeight: 24, fontWeight: '600', marginTop: 12 },
  text: { color: '#D4D4D8', fontSize: 15, lineHeight: 22 },
  summary: { marginTop: 4 },
  section: { color: Colors.text, fontSize: 15, lineHeight: 20, fontWeight: '700', marginTop: 28, marginBottom: 4 },
  item: { paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  step: { flexDirection: 'row', gap: 12 },
  stepNumber: { width: 12, color: Colors.textMuted, fontSize: 15, lineHeight: 22, fontVariant: ['tabular-nums'] },
  stepText: { flex: 1 },
  actions: { gap: 4, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  button: { minHeight: 48, borderRadius: Radius.md, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  buttonPrimary: { backgroundColor: Colors.buttonPrimary },
  pressed: { opacity: 0.7 },
  buttonText: { color: Colors.text, fontSize: 16, fontWeight: '700' },
  buttonTextPrimary: { color: Colors.buttonPrimaryText },
});
