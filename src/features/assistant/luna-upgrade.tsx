import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Colors } from '@/constants/theme';

import { LUNA_ROLES, type LunaTier } from './luna-look';
import { LunaRoleBadge } from './luna-tier';
import { NexyAvatar } from './nexy-avatar';

const SIZE = 84;
/** Luna taucht auf → dreht sich → mitten in der Drehung kommt die neue Optik (mit Lichtblitz) */
const SPIN_AFTER = 650;
const SPIN_MS = 900;

/**
 * „Luna steigt auf“ – Verwandlung auf „Kauf abgeschlossen“: Luna erscheint in ihrer alten
 * Optik, dreht sich zweimal, mitten in der Drehung blitzt es und sie trägt die neue (Glanz,
 * Ring, Monde …), jubelt, und ihre neue Rolle erscheint darunter.
 */
export function LunaUpgrade({ from, to, delay = 1300 }: { from: LunaTier; to: LunaTier; delay?: number }) {
  const reduce = useReducedMotion();
  const [changed, setChanged] = useState(false);
  const appear = useSharedValue(0);
  const spin = useSharedValue(0);
  const flash = useSharedValue(0);
  const roleIn = useSharedValue(0);

  useEffect(() => {
    const swapAt = reduce ? delay : delay + SPIN_AFTER + SPIN_MS / 2;
    appear.set(withDelay(delay, withSpring(1, { damping: 11, stiffness: 140 })));
    if (!reduce) {
      spin.set(withDelay(delay + SPIN_AFTER, withTiming(1, { duration: SPIN_MS, easing: Easing.inOut(Easing.cubic) })));
      flash.set(withDelay(swapAt, withSequence(withTiming(1, { duration: 140 }), withTiming(0, { duration: 750 }))));
    }
    roleIn.set(withDelay(swapAt + 150, withTiming(1, { duration: 450 })));
    const timer = setTimeout(() => setChanged(true), swapAt);
    return () => clearTimeout(timer);
  }, [appear, spin, flash, roleIn, delay, reduce]);

  const lunaStyle = useAnimatedStyle(() => ({
    opacity: appear.get(),
    transform: [
      { perspective: 600 },
      { scale: (0.4 + 0.6 * appear.get()) * (1 + 0.18 * Math.sin(spin.get() * Math.PI)) },
      { rotateY: `${spin.get() * 720}deg` },
    ],
  }));
  const flashStyle = useAnimatedStyle(() => ({
    opacity: flash.get() * 0.9,
    transform: [{ scale: 0.5 + flash.get() * 1.6 }],
  }));
  const roleStyle = useAnimatedStyle(() => ({
    opacity: roleIn.get(),
    transform: [{ translateY: (1 - roleIn.get()) * 8 }],
  }));

  return (
    <View style={styles.wrap} testID="luna-upgrade">
      <View style={styles.stage}>
        <Animated.View pointerEvents="none" style={[styles.flash, flashStyle]} />
        <Animated.View style={lunaStyle}>
          <NexyAvatar size={SIZE} tier={changed ? to : from} mood={changed ? 'celebrate' : 'happy'} />
        </Animated.View>
      </View>
      <Animated.View style={[styles.role, roleStyle]}>
        <LunaRoleBadge tier={to} />
        <Text style={styles.text}>Luna ist jetzt deine {LUNA_ROLES[to]}.</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 10 },
  stage: { width: SIZE * 2, height: SIZE * 1.45, alignItems: 'center', justifyContent: 'center' },
  flash: {
    position: 'absolute',
    width: SIZE * 1.3,
    height: SIZE * 1.3,
    borderRadius: SIZE,
    backgroundColor: 'rgba(255,248,220,0.55)',
    boxShadow: '0 0 40px 18px rgba(255,236,170,0.55)',
  },
  role: { alignItems: 'center', gap: 6 },
  text: { color: Colors.textMuted, fontSize: 14 },
});
