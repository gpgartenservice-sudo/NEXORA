import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AnimatedTitle, Reveal } from '@/components/motion/reveal';
import { Button } from '@/components/ui/button';
import { GlassBackdrop, glassSurface } from '@/components/ui/glass';
import { TextLink } from '@/components/ui/text-link';
import { Colors, Spacing, accentAlpha } from '@/constants/theme';
import { LEGAL_URLS } from '@/features/legal/legal-logic';
import { LunaBuddy } from '@/features/onboarding/luna-buddy';
import { signOutHere } from '@/lib/device';

import { countdown, launchDateLabel, LOBBY_FEATURES, lobbyLine, two, type LaunchStatus } from './launch-logic';
import { useLaunch } from './launch-provider';

/**
 * Warte-Seite bis zum Start: Countdown, Luna kennt die Firma schon, was am Starttag kommt.
 * Läuft der Countdown ab, fragt sie den Server; ist die App offen, zeigt sie „Es ist so weit!“.
 */
export function LobbyScreen({
  status,
  launched,
  onEnter,
  name,
  business,
}: {
  status: LaunchStatus;
  launched: boolean;
  onEnter: () => void;
  /** Name und Firma aus dem Onboarding */
  name?: string | null;
  business?: string | null;
}) {
  const { recheck } = useLaunch();
  const [now, setNow] = useState(() => Date.now() + status.offset);
  const asked = useRef(false);

  useEffect(() => {
    if (launched) return;
    const t = setInterval(() => setNow(Date.now() + status.offset), 1000);
    return () => clearInterval(t);
  }, [status.offset, launched]);

  const launchAt = status.launchAt ?? now;
  const left = countdown(launchAt, now);

  // Countdown bei null: beim Server nachfragen (der entscheidet, nicht die Uhr des Geräts)
  useEffect(() => {
    if (!left.done || launched || asked.current) return;
    asked.current = true;
    void recheck().finally(() => {
      // falls der Server noch „zu“ sagt (Uhr ein paar Sekunden vor): gleich noch einmal
      setTimeout(() => (asked.current = false), 10_000);
    });
  }, [left.done, launched, recheck]);

  const firstName = name?.trim().split(/\s+/)[0] || null;
  const firm = business?.trim() || null;
  const dateLabel = launchDateLabel(launchAt);
  const message = launched
    ? `${firstName ? `${firstName}, es` : 'Es'} ist so weit! Ich bin bereit${firm ? ` für ${firm}` : ''}.`
    : lobbyLine({ firstName, business: firm, days: left.days, dateLabel });

  const signOut = async () => {
    const result = await signOutHere();
    router.replace(result === 'switched' ? '/home' : '/');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll} testID="launch-lobby">
        <View style={styles.column}>
          <LunaBuddy message={message} mood={launched || left.days === 0 ? 'celebrate' : 'happy'} />

          {launched ? (
            <View style={styles.center}>
              <AnimatedTitle text="Lunaxora ist da!" style={styles.title} delay={200} />
              <Reveal delay={500}>
                <Text style={styles.subtitle}>Deine Angaben sind schon drin – du kannst sofort loslegen.</Text>
              </Reveal>
              <Reveal delay={750} style={styles.enter}>
                <Button label="Los geht's" onPress={onEnter} />
              </Reveal>
            </View>
          ) : (
            <>
              <View style={styles.center}>
                <Reveal delay={150}>
                  <Text style={styles.eyebrow}>Du bist dabei</Text>
                </Reveal>
                <AnimatedTitle text={`Start am ${dateLabel}`} style={styles.title} delay={250} />
              </View>

              <Reveal delay={450}>
                <View style={styles.clock} accessibilityRole="timer" accessibilityLabel={`Noch ${left.days} Tage, ${left.hours} Stunden und ${left.minutes} Minuten bis zum Start`}>
                  {[
                    { value: String(left.days), label: left.days === 1 ? 'Tag' : 'Tage' },
                    { value: two(left.hours), label: 'Std.' },
                    { value: two(left.minutes), label: 'Min.' },
                    { value: two(left.seconds), label: 'Sek.' },
                  ].map((part) => (
                    <View key={part.label} style={[styles.tile, glassSurface]}>
                      <GlassBackdrop radius={18} />
                      <Text style={styles.tileValue}>{part.value}</Text>
                      <Text style={styles.tileLabel}>{part.label}</Text>
                    </View>
                  ))}
                </View>
              </Reveal>

              <Reveal delay={650}>
                <View style={[styles.card, glassSurface]}>
                  <GlassBackdrop radius={20} />
                  <Text style={styles.cardTitle}>Was dich am Starttag erwartet</Text>
                  {LOBBY_FEATURES.map((f) => (
                    <View key={f.text} style={styles.feature}>
                      <Text style={styles.featureEmoji}>{f.emoji}</Text>
                      <Text style={styles.featureText}>{f.text}</Text>
                    </View>
                  ))}
                </View>
              </Reveal>

              <Reveal delay={800}>
                <View style={styles.center}>
                  <Text style={styles.hint}>
                    Dein Konto ist fertig eingerichtet. Am Starttag öffnest du Lunaxora einfach wieder – ganz ohne neue
                    Anmeldung.
                  </Text>
                  <TextLink label="Angaben ändern" onPress={() => router.push('/onboarding')} />
                </View>
              </Reveal>
            </>
          )}

          <View style={styles.footer}>
            <TextLink label="Abmelden" onPress={() => void signOut()} />
            <Text style={styles.dot}>·</Text>
            <TextLink label="Konto löschen" onPress={() => router.push('/profil/konto-loeschen')} />
            <Text style={styles.dot}>·</Text>
            <TextLink label="Datenschutz" onPress={() => void Linking.openURL(LEGAL_URLS.datenschutz)} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xl },
  column: { width: '100%', maxWidth: 520, gap: Spacing.xl },
  center: { alignItems: 'center', gap: Spacing.md },
  eyebrow: {
    color: Colors.accent,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  title: { color: Colors.text, fontSize: 30, fontWeight: '800', textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { color: Colors.textMuted, fontSize: 16, lineHeight: 23, textAlign: 'center' },
  enter: { alignSelf: 'stretch', marginTop: Spacing.md },
  clock: { flexDirection: 'row', gap: Spacing.sm, justifyContent: 'center' },
  tile: {
    flex: 1,
    maxWidth: 112,
    alignItems: 'center',
    paddingVertical: Spacing.lg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: accentAlpha(0.25),
    backgroundColor: 'rgba(255,255,255,0.04)',
    overflow: 'hidden',
  },
  tileValue: { color: Colors.text, fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
  tileLabel: { color: Colors.textFaint, fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  card: {
    gap: Spacing.md,
    padding: Spacing.lg,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: 'rgba(255,255,255,0.03)',
    overflow: 'hidden',
  },
  cardTitle: { color: Colors.text, fontSize: 16, fontWeight: '700' },
  feature: { flexDirection: 'row', gap: Spacing.md, alignItems: 'flex-start' },
  featureEmoji: { fontSize: 18, lineHeight: 22 },
  featureText: { flex: 1, color: Colors.textMuted, fontSize: 15, lineHeight: 22 },
  hint: { color: Colors.textFaint, fontSize: 13.5, lineHeight: 20, textAlign: 'center' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: Spacing.sm },
  dot: { color: Colors.textFaint },
});
