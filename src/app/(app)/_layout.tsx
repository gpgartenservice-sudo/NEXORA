import { Redirect, Stack, useSegments } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Colors, Spacing } from '@/constants/theme';
import { CompanyProvider } from '@/features/companies/company-provider';
import { allowedWhileWaiting } from '@/features/launch/launch-logic';
import { LaunchProvider, useLaunch } from '@/features/launch/launch-provider';
import { LobbyScreen } from '@/features/launch/lobby-screen';
import { useAuth } from '@/providers/auth-provider';
import { ProfileProvider, useProfile } from '@/providers/profile-provider';

/** Alles in (app)/ ist nur für angemeldete Nutzer sichtbar. */
export default function AppLayout() {
  const { session, initializing } = useAuth();

  if (initializing) return <View style={styles.blank} />;
  if (!session) return <Redirect href="/" />;

  // key: beim Kontowechsel alles neu laden (keine Daten des vorigen Kontos stehen lassen)
  return (
    <ProfileProvider key={session.user.id} userId={session.user.id}>
      <CompanyProvider userId={session.user.id}>
        <LaunchProvider userId={session.user.id}>
          <ProfileGate />
        </LaunchProvider>
      </CompanyProvider>
    </ProfileProvider>
  );
}

/**
 * Wer das Onboarding noch nicht abgeschlossen hat, wird dorthin geleitet.
 * Vor dem Start (Vorab-Zugang): nach dem Onboarding die Warte-Seite mit Countdown.
 */
function ProfileGate() {
  const { profile, loading, error, reload } = useProfile();
  const segments = useSegments();
  const onOnboarding = segments.at(-1) === 'onboarding';
  const { status: launch } = useLaunch();
  // war in dieser Sitzung auf der Warte-Seite und jetzt ist Start → einmal „Lunaxora ist da!“
  const wasWaiting = useRef(false);
  const [justLaunched, setJustLaunched] = useState(false);
  useEffect(() => {
    if (launch && !launch.open) wasWaiting.current = true;
    else if (launch?.open && wasWaiting.current) {
      wasWaiting.current = false;
      setJustLaunched(true);
    }
  }, [launch]);

  if (loading && !profile) return <View style={styles.blank} />;

  if (error) {
    return (
      <View style={[styles.blank, styles.center]}>
        <View style={styles.message}>
          <Text style={styles.title}>{error === 'setup' ? 'Datenbank noch nicht eingerichtet' : 'Profil konnte nicht geladen werden'}</Text>
          <Text style={styles.text}>
            {error === 'setup'
              ? 'Im Supabase-Dashboard unter „SQL Editor“ einmal das Skript aus supabase/migrations ausführen (Anleitung: supabase/README.md).'
              : 'Prüfe deine Internetverbindung und versuch es erneut.'}
          </Text>
          <Button label="Erneut versuchen" variant="secondary" onPress={reload} />
        </View>
      </View>
    );
  }

  if (!profile?.onboarding_completed_at && !onOnboarding) {
    return <Redirect href="/onboarding" />;
  }

  if (profile?.onboarding_completed_at && !allowedWhileWaiting(segments)) {
    if (!launch) return <View style={styles.blank} />;
    const who = { name: profile.display_name, business: profile.business_name };
    if (!launch.open) return <LobbyScreen status={launch} launched={false} onEnter={() => undefined} {...who} />;
    if (justLaunched) return <LobbyScreen status={launch} launched onEnter={() => setJustLaunched(false)} {...who} />;
  }

  return <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: Colors.background } }} />;
}

const styles = StyleSheet.create({
  blank: { flex: 1, backgroundColor: Colors.background },
  center: { alignItems: 'center', justifyContent: 'center', padding: Spacing.xl },
  message: { maxWidth: 420, gap: Spacing.lg },
  title: { color: Colors.text, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  text: { color: Colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
});

/** Fehler beim Laden des Profils o. Ä.: Fehlerseite statt Absturz */
export { AppError as ErrorBoundary } from '@/components/app-error';
