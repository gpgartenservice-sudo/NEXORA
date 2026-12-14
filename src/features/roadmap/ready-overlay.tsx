import * as Haptics from 'expo-haptics';
import { useEffect, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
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

import { Colors, Spacing, accentAlpha } from '@/constants/theme';
import { playSound } from '@/features/sound/ui-sound';

type Props = {
  /** Wie viele Schritte geschafft wurden (für die Zeile oben) */
  steps: number;
  onStart: () => void;
  onLater: () => void;
};

const TITLE = ['Du', 'bist', 'bereit,', 'jetzt', 'richtig', 'durchzuziehen.'];
const RAYS = 12;
const SPARKS = 18;
const TAU = Math.PI * 2;

/**
 * Der Gründer-Fahrplan ist komplett: Vollbild mit Pokal, Lichtstrahlen und Funken.
 * „Du bist bereit, jetzt richtig durchzuziehen.“ erscheint Wort für Wort, dann pulsiert „Starten“.
 */
export function ReadyOverlay({ steps, onStart, onLater }: Props) {
  const reduce = useReducedMotion();
  const backdrop = useSharedValue(0);
  const trophy = useSharedValue(reduce ? 1 : 0);
  const burst = useSharedValue(reduce ? 1 : 0);
  const spin = useSharedValue(0);
  const glow = useSharedValue(0);
  const float = useSharedValue(0);
  const button = useSharedValue(reduce ? 1 : 0);
  const pulse = useSharedValue(0);

  useEffect(() => {
    backdrop.set(withTiming(1, { duration: 380 }));
    if (!reduce) {
      trophy.set(withDelay(250, withSpring(1, { damping: 7, stiffness: 120 })));
      burst.set(withDelay(330, withTiming(1, { duration: 1400, easing: Easing.out(Easing.cubic) })));
      spin.set(withRepeat(withTiming(1, { duration: 16000, easing: Easing.linear }), -1, false));
      glow.set(withRepeat(withSequence(withTiming(1, { duration: 1600 }), withTiming(0, { duration: 1600 })), -1, false));
      float.set(withDelay(1100, withRepeat(withSequence(withTiming(1, { duration: 1800 }), withTiming(0, { duration: 1800 })), -1, false)));
      button.set(withDelay(250 + TITLE.length * 110 + 500, withSpring(1, { damping: 12, stiffness: 160 })));
      pulse.set(withDelay(2400, withRepeat(withTiming(1, { duration: 1500, easing: Easing.out(Easing.quad) }), -1, false)));
    }
    const sound = setTimeout(() => playSound('success'), 300);
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    return () => {
      clearTimeout(sound);
      for (const v of [spin, glow, float, pulse]) cancelAnimation(v);
    };
  }, [backdrop, trophy, burst, spin, glow, float, button, pulse, reduce]);

  const start = () => {
    if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    onStart();
  };

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.get() }));
  const raysStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, trophy.get()) * (0.55 + 0.25 * glow.get()),
    transform: [{ rotate: `${spin.get() * 360}deg` }, { scale: 0.6 + 0.4 * Math.min(1, trophy.get()) }],
  }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, trophy.get()) * (0.5 + 0.35 * glow.get()),
    transform: [{ scale: 0.9 + 0.15 * glow.get() }],
  }));
  const trophyStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -8 * float.get() }, { scale: trophy.get() }, { rotate: `${(1 - Math.min(1, trophy.get())) * -25}deg` }],
  }));
  const buttonStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, button.get()),
    transform: [{ translateY: (1 - button.get()) * 24 }, { scale: 0.9 + 0.1 * button.get() }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: (1 - pulse.get()) * 0.7,
    transform: [{ scaleX: 1 + pulse.get() * 0.18 }, { scaleY: 1 + pulse.get() * 0.5 }],
  }));

  return (
    <Modal transparent visible animationType="none" onRequestClose={onLater} statusBarTranslucent>
      <Animated.View style={[styles.backdrop, backdropStyle]}>
        <View style={styles.center}>
          <View style={styles.stage}>
            <Animated.View pointerEvents="none" style={[styles.glow, glowStyle]} />
            <Animated.View pointerEvents="none" style={[styles.rays, raysStyle]}>
              {Array.from({ length: RAYS }, (_, i) => (
                <View key={i} style={[styles.ray, { transform: [{ rotate: `${(360 / RAYS) * i}deg` }, { translateY: -78 }] }]} />
              ))}
            </Animated.View>
            {!reduce && Array.from({ length: SPARKS }, (_, i) => <Spark key={i} index={i} burst={burst} />)}
            <Animated.Text style={[styles.trophy, trophyStyle]} accessibilityElementsHidden>
              🏆
            </Animated.Text>
          </View>

          <FadeUp delay={200} reduce={reduce}>
            <Text style={styles.eyebrow}>FAHRPLAN GESCHAFFT · {steps} VON {steps} SCHRITTEN</Text>
          </FadeUp>
          <View style={styles.titleRow} accessible accessibilityRole="header" accessibilityLabel={TITLE.join(' ')}>
            {TITLE.map((word, i) => (
              <FadeUp key={word} delay={350 + i * 110} reduce={reduce} distance={18}>
                <Text style={[styles.title, i >= 3 && styles.titleAccent]}>{word}</Text>
              </FadeUp>
            ))}
          </View>
          <FadeUp delay={350 + TITLE.length * 110 + 150} reduce={reduce}>
            <Text style={styles.sub}>
              Luna analysiert jetzt dein Unternehmen und baut dir einen neuen Fahrplan – zugeschnitten darauf, schnell zu
              wachsen.
            </Text>
          </FadeUp>

          <Animated.View style={[styles.buttonWrap, buttonStyle]}>
            {!reduce && <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />}
            <Pressable onPress={start} accessibilityRole="button" style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}>
              <Text style={styles.buttonText}>Starten 🚀</Text>
            </Pressable>
          </Animated.View>
          <FadeUp delay={350 + TITLE.length * 110 + 900} reduce={reduce}>
            <Pressable onPress={onLater} accessibilityRole="button" hitSlop={10}>
              <Text style={styles.later}>Später</Text>
            </Pressable>
          </FadeUp>
        </View>
      </Animated.View>
    </Modal>
  );
}

/** Funke, der aus dem Pokal herausfliegt und verglüht */
function Spark({ index, burst }: { index: number; burst: SharedValue<number> }) {
  const angle = (index / SPARKS) * TAU + (index % 2 ? 0.12 : -0.08);
  const dist = 95 + (index % 3) * 28;
  const size = 4 + (index % 4);
  const color = index % 3 === 0 ? '#FFFFFF' : Colors.accent;
  const style = useAnimatedStyle(() => {
    const p = burst.get();
    return {
      opacity: p <= 0 ? 0 : (1 - p) * 1.2,
      transform: [{ translateX: Math.cos(angle) * dist * p }, { translateY: Math.sin(angle) * dist * p + 30 * p * p }, { scale: 1 - 0.5 * p }],
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.spark, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]} />;
}

/** Einblenden von unten – mit Verzögerung */
function FadeUp({ children, delay, reduce, distance = 12 }: { children: ReactNode; delay: number; reduce: boolean; distance?: number }) {
  const p = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (!reduce) p.set(withDelay(delay, withTiming(1, { duration: 520, easing: Easing.out(Easing.exp) })));
  }, [delay, p, reduce]);
  const style = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ translateY: (1 - p.get()) * distance }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: Colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xl, gap: Spacing.md },
  stage: { width: 240, height: 200, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.sm },
  glow: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: accentAlpha(0.22),
    boxShadow: `0 0 90px 30px ${accentAlpha(0.35)}`,
  },
  rays: { position: 'absolute', width: 0, height: 0, alignItems: 'center', justifyContent: 'center' },
  ray: { position: 'absolute', width: 3, height: 64, borderRadius: 2, backgroundColor: accentAlpha(0.35) },
  spark: { position: 'absolute' },
  trophy: { fontSize: 84, lineHeight: 100 },
  eyebrow: { color: Colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 1.6, textAlign: 'center' },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 10, maxWidth: 560 },
  title: { color: Colors.text, fontSize: 38, fontWeight: '800', letterSpacing: -1, lineHeight: 46 },
  titleAccent: { color: Colors.accent },
  sub: { color: Colors.textMuted, fontSize: 16, lineHeight: 23, textAlign: 'center', maxWidth: 460 },
  buttonWrap: { marginTop: Spacing.lg, alignItems: 'center', justifyContent: 'center' },
  ring: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: Colors.accent,
  },
  button: {
    backgroundColor: Colors.accent,
    borderRadius: 999,
    paddingVertical: 16,
    paddingHorizontal: 44,
    boxShadow: `0 10px 40px ${Colors.accentGlow}`,
  },
  buttonPressed: { transform: [{ scale: 0.97 }] },
  buttonText: { color: Colors.onAccent, fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
  later: { color: Colors.textFaint, fontSize: 14, fontWeight: '600', marginTop: Spacing.sm, padding: Spacing.sm, textAlign: 'center' },
});

