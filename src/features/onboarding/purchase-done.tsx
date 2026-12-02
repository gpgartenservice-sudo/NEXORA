import { Check } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { AnimatedTitle, Reveal } from '@/components/motion/reveal';
import { MoneyBurst } from '@/components/motion/money-burst';
import { Button } from '@/components/ui/button';
import { GradientText } from '@/components/ui/gradient';
import { Colors, Spacing } from '@/constants/theme';
import { type LunaTier } from '@/features/assistant/luna-look';
import { LunaUpgrade } from '@/features/assistant/luna-upgrade';
import { BUSINESS_SEATS, formatPrice, PRICES, TEAMS_SEATS } from '@/features/plan/plan-logic';

import type { ChosenPlan } from './plan-step';

/**
 * „Kauf abgeschlossen“ – mit Geldscheinen, die durch den Bildschirm fliegen. Kommt erst nach
 * der echten Zahlung (Stripe bzw. App Store / Google Play) oder einem eingelösten Gutschein:
 * im Onboarding nach der Abo-Wahl und auf der Abo-Seite (Profil → Abo).
 * Die Geldscheine dazu: <PurchaseDoneBurst /> (bildschirmfüllend, siehe unten).
 */
export function PurchaseDone({
  plan,
  voucherMonths,
  interval = 'month',
  lunaFrom = 'free',
  onContinue,
}: {
  plan: Exclude<ChosenPlan, 'free'>;
  voucherMonths?: number;
  /** Jahresabo: Jahrespreis anzeigen (Abo-Seite nach dem Kauf bei Stripe bzw. im Store) */
  interval?: 'month' | 'year';
  /** Lunas Optik vor dem Kauf (Verwandlung „Luna steigt auf“); Standard: Gratis */
  lunaFrom?: LunaTier;
  onContinue: () => void;
}) {
  const pop = useSharedValue(0);
  const ring = useSharedValue(0);

  useEffect(() => {
    pop.set(withDelay(120, withSpring(1, { damping: 8, stiffness: 150 })));
    ring.set(withDelay(300, withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1)));
  }, [pop, ring]);

  const checkStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.get() * 1.5),
    transform: [{ scale: 0.3 + 0.7 * pop.get() }, { rotate: `${(1 - pop.get()) * -40}deg` }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.6 * (1 - ring.get()),
    transform: [{ scale: 1 + ring.get() * 1.4 }],
  }));

  const name = plan === 'teams' ? 'Teams' : plan === 'business' ? 'Business' : 'Pro';
  const gift = !!voucherMonths;
  const price = (tier: Exclude<ChosenPlan, 'free'>) =>
    interval === 'year' ? `${formatPrice(PRICES[tier].year)} im Jahr` : `${formatPrice(PRICES[tier].month)} im Monat`;

  return (
    <View style={styles.wrap}>
      <View style={styles.badgeWrap}>
        <Animated.View style={[styles.ring, ringStyle]} />
        <Animated.View style={[styles.badge, checkStyle]}>
          <Check size={46} color={Colors.onAccent} strokeWidth={3} />
        </Animated.View>
      </View>
      <AnimatedTitle text={gift ? 'Gutschein eingelöst!' : 'Kauf abgeschlossen!'} style={styles.title} delay={350} />
      <Reveal delay={700}>
        <View style={styles.planRow}>
          <Text style={styles.welcome}>Willkommen bei </Text>
          {plan === 'business' || plan === 'teams' ? (
            <GradientText style={styles.welcome}>{`Lunaxora ${name}`}</GradientText>
          ) : (
            <Text style={[styles.welcome, styles.pro]}>Lunaxora {name}</Text>
          )}
        </View>
      </Reveal>
      <Reveal delay={850}>
        <Text style={styles.text}>
          {gift
            ? `Du nutzt alle Pro-Funktionen jetzt ${voucherMonths} Monate kostenlos. Danach entscheidest du selbst, ob es weitergeht.`
            : plan === 'teams'
              ? `${price('teams')} – für bis zu ${TEAMS_SEATS} Personen. Mitarbeiter lädst du unter Profil → Team ein.`
              : plan === 'business'
              ? `${price('business')} – für bis zu ${BUSINESS_SEATS} Personen. Dein Team lädst du unter Profil → Team ein.`
              : `${price('pro')} – alle Pro-Funktionen sind freigeschaltet.`}
        </Text>
      </Reveal>
      {/* Luna steigt auf: dreht sich und trägt danach die Optik des neuen Abos */}
      <LunaUpgrade from={lunaFrom} to={plan} delay={1250} />
      <Reveal delay={1100} style={styles.button}>
        <Button label="Weiter" onPress={onContinue} />
      </Reveal>
    </View>
  );
}

/**
 * Die Geldscheine zu „Kauf abgeschlossen“ – gehören über den GANZEN Bildschirm: als letztes Kind
 * eines bildschirmfüllenden Containers einsetzen, gleichzeitig mit <PurchaseDone>. (Steckten sie in
 * PurchaseDone selbst, wären sie auf dessen Kasten in der Mitte beschnitten und tauchten mitten im
 * Bild auf bzw. verschwänden an einer harten Kante.)
 */
export function PurchaseDoneBurst() {
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    const first = setTimeout(() => setBurst(1), 250);
    const second = setTimeout(() => setBurst(2), 1500);
    return () => {
      clearTimeout(first);
      clearTimeout(second);
    };
  }, []);
  return <MoneyBurst trigger={burst} count={26} />;
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: Spacing.lg, paddingTop: Spacing.xl },
  badgeWrap: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.md },
  ring: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 2,
    borderColor: Colors.accent,
  },
  badge: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.accent,
    shadowOpacity: 0.6,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 0 },
  },
  title: { color: Colors.text, fontSize: 32, fontWeight: '800', letterSpacing: -0.6, lineHeight: 40, textAlign: 'center' },
  planRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' },
  welcome: { color: Colors.text, fontSize: 19, fontWeight: '600' },
  pro: { color: Colors.accent },
  text: { color: Colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 420 },
  button: { width: '100%', maxWidth: 320, marginTop: Spacing.md },
});
