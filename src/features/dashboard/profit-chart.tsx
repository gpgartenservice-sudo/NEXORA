import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Colors, accentAlpha } from '@/constants/theme';
import { formatEuro } from '@/features/crm/order-logic';
import { monthLabel } from '@/features/finance/finance-logic';

import type { MonthProfit, ProfitMood } from './money';

/** Höhe der Balkenfläche */
const PLOT = 52;
/** Balkenbreite (dünn, nie die ganze Spalte) */
const BAR = 18;
/** Versatz, mit dem die Balken nacheinander hochwachsen (ms) */
const STEP = 110;
/** Frühere Monate zurückhaltend, nur der laufende Monat in der Akzentfarbe */
const PAST = 'rgba(255,255,255,0.2)';
const PAST_HOVER = 'rgba(255,255,255,0.38)';
const ZERO_LINE = 'rgba(255,255,255,0.14)';

/** Haptik für Rekord/Plus nur einmal pro App-Start und Monat – nicht bei jedem Öffnen der Startseite */
let cheered = '';

function moodText(mood: ProfitMood): string | null {
  if (!mood) return null;
  if (mood.kind === 'record') return 'Bester Monat bisher!';
  return mood.percent === null ? 'Mehr als im Vormonat' : `+${mood.percent.toLocaleString('de-DE')} % zum Vormonat`;
}

/**
 * Kleines Diagramm unter dem Gewinn: Gewinn der letzten Monate. Beim Öffnen der Startseite
 * wachsen die Balken nacheinander hoch, der laufende Monat zuletzt. Läuft es gut (Rekord
 * oder mehr als im Vormonat), leuchtet er auf, ein Abzeichen springt herein und am iPhone
 * gibt es einen kleinen Stups. Mit der Maus: Monat und Gewinn oben in der Zeile.
 */
export function ProfitChart({ months, mood, replay }: { months: MonthProfit[]; mood: ProfitMood; replay: number }) {
  const reduce = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  const last = months.length - 1;
  const current = months[last];

  // Maßstab: Plus nach oben, Minus nach unten – die Nulllinie liegt dazwischen
  const maxPos = Math.max(0, ...months.map((m) => m.profit));
  const maxNeg = Math.max(0, ...months.map((m) => -m.profit));
  const posH = maxNeg ? Math.round((PLOT * maxPos) / (maxPos + maxNeg)) : PLOT;
  const negH = PLOT - posH;
  const heightOf = (v: number) => {
    if (!v) return 0;
    const h = v > 0 ? (v / maxPos) * posH : (-v / maxNeg) * negH;
    return Math.max(3, h);
  };

  // Abzeichen und Leuchten, sobald der laufende Monat steht
  const landed = STEP * last + 650;
  const pop = useSharedValue(0);
  const glow = useSharedValue(0);
  const moodKind = mood?.kind ?? null;
  const cheerKey = `${current?.month}:${moodKind}`;
  useEffect(() => {
    if (!moodKind) {
      pop.set(0);
      glow.set(0);
      return;
    }
    if (reduce) {
      pop.set(1);
      glow.set(0.6);
      return;
    }
    pop.set(0);
    glow.set(0);
    pop.set(withDelay(landed, withSpring(1, { damping: 9, stiffness: 170 })));
    glow.set(withDelay(landed, withSequence(withTiming(1, { duration: 320 }), withTiming(0.55, { duration: 1100 }))));
    if (Platform.OS === 'web' || cheered === cheerKey) return;
    const timer = setTimeout(() => {
      cheered = cheerKey;
      const run =
        moodKind === 'record'
          ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void run.catch(() => {});
    }, landed);
    return () => clearTimeout(timer);
  }, [replay, moodKind, cheerKey, reduce, landed, pop, glow]);

  const badge = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.get()),
    transform: [{ scale: 0.6 + 0.4 * pop.get() }],
  }));

  if (!current) return null;
  const shown = hover !== null ? months[hover] : null;
  const label = moodText(mood);
  const summary = months.map((m) => `${monthLabel(m.month)} ${formatEuro(m.profit)}`).join(', ');

  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Gewinn pro Monat: ${summary}${label ? `. ${label}` : ''}`}>
      <View style={styles.head}>
        <Text style={[styles.caption, shown && styles.captionHover]} numberOfLines={1}>
          {shown ? `${monthLabel(shown.month)}: ${formatEuro(shown.profit)}` : 'Gewinn pro Monat'}
        </Text>
        {label && (
          <Animated.View style={[styles.badge, badge]} pointerEvents="none">
            <Text style={styles.badgeIcon}>{mood?.kind === 'record' ? '🏆' : '▲'}</Text>
            <Text style={styles.badgeText} numberOfLines={1}>
              {label}
            </Text>
          </Animated.View>
        )}
      </View>

      <View style={styles.plot}>
        <View pointerEvents="none" style={[styles.zero, { top: Math.min(posH, PLOT - 1) }]} />
        {months.map((m, i) => {
          const now = i === last;
          const color = now ? (m.profit < 0 ? Colors.danger : Colors.accent) : hover === i ? PAST_HOVER : PAST;
          const bar = (
            <Bar
              height={heightOf(m.profit)}
              color={color}
              down={m.profit < 0}
              delay={i * STEP}
              replay={replay}
              reduce={reduce}
              glow={now && m.profit > 0 && moodKind ? glow : null}
            />
          );
          return (
            <View
              key={m.month}
              style={styles.col}
              // Maus (Mac, Browser): Monat und Betrag oben anzeigen
              {...({
                onPointerEnter: () => setHover(i),
                onPointerLeave: () => setHover((h) => (h === i ? null : h)),
              } as object)}>
              <View style={[styles.up, { height: posH }]}>{m.profit > 0 && bar}</View>
              <View style={[styles.down, { height: negH }]}>{m.profit < 0 && bar}</View>
            </View>
          );
        })}
      </View>

      <View style={styles.months}>
        {months.map((m, i) => (
          <Text key={m.month} style={[styles.month, i === last && styles.monthNow]} numberOfLines={1}>
            {monthLabel(m.month, true)}
          </Text>
        ))}
      </View>
    </View>
  );
}

function Bar({
  height,
  color,
  down,
  delay,
  replay,
  reduce,
  glow,
}: {
  height: number;
  color: string;
  down: boolean;
  delay: number;
  replay: number;
  reduce: boolean;
  glow: SharedValue<number> | null;
}) {
  const grow = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) {
      grow.set(1);
      return;
    }
    grow.set(0);
    // mit leichtem Nachfedern – der Balken „hüpft“ auf seinen Wert
    grow.set(withDelay(delay, withSpring(1, { damping: 13, stiffness: 120 })));
  }, [replay, reduce, delay, grow]);
  const size = useAnimatedStyle(() => ({ height: Math.max(0, height * grow.get()) }));
  const shine = useAnimatedStyle(() => ({ opacity: glow ? glow.get() : 0 }));
  return (
    <Animated.View style={[styles.bar, down ? styles.barDown : styles.barUp, { backgroundColor: color }, size]}>
      {glow && (
        <Animated.View
          pointerEvents="none"
          style={[styles.glow, down ? styles.barDown : styles.barUp, { boxShadow: `0 0 16px 2px ${accentAlpha(0.75)}` }, shine]}
        />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', maxWidth: 340, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 24 },
  caption: { color: Colors.textFaint, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  captionHover: { color: Colors.text },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: accentAlpha(0.45),
    backgroundColor: Colors.accentSoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  badgeIcon: { color: Colors.accent, fontSize: 11 },
  badgeText: { color: Colors.text, fontSize: 12, fontWeight: '700' },
  plot: { flexDirection: 'row', height: PLOT },
  zero: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: ZERO_LINE },
  col: { flex: 1, alignItems: 'center' },
  up: { width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  down: { width: '100%', alignItems: 'center', justifyContent: 'flex-start' },
  bar: { width: BAR },
  // runde Enden nur am Datenende, an der Nulllinie gerade
  barUp: { borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  barDown: { borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
  glow: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  months: { flexDirection: 'row' },
  month: { flex: 1, textAlign: 'center', color: Colors.textFaint, fontSize: 11 },
  monthNow: { color: Colors.text, fontWeight: '700' },
});
