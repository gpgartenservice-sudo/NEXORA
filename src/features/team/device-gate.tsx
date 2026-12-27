import { router } from 'expo-router';
import { LogOut, MonitorSmartphone } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { Colors, Spacing } from '@/constants/theme';
import { useCompanies } from '@/features/companies/company-provider';
import {
  checkThisDevice,
  DEVICE_SLOTS_TEXT,
  deviceKind,
  KIND_LABEL,
  rememberSignedOutNotice,
  signedOutNotice,
  signOutHere,
  takeSignedOutNotice,
  type DeviceStatus,
} from '@/lib/device';

const CHECK_EVERY_MS = 60_000;

/**
 * Pro/Business/Testphase: ein Konto läuft auf fünf Geräten gleichzeitig
 * (je ein Handy, iPad, Android-Tablet, Mac und Windows-PC).
 * Ist der Platz schon von einem anderen Gerät der gleichen Art belegt, zeigt dieses Gerät
 * den Hinweis, sich dort zuerst abzumelden (geprüft beim Öffnen, zurück in die App, jede Minute).
 * Hat das andere Gerät dieses abgemeldet (Profil → Geräte), meldet es sich hier selbst ab.
 */
export function DeviceGate({ children }: { children: ReactNode }) {
  const { companies, currentId, switchTo } = useCompanies();
  const others = (companies?.list ?? []).filter((c) => c.id !== currentId);
  const [status, setStatus] = useState<DeviceStatus>({ active: true, limited: false, devices: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);
  const leaving = useRef(false);

  const check = useCallback(async () => {
    if (Date.now() - last.current < 3000) return;
    last.current = Date.now();
    setStatus(await checkThisDevice());
  }, []);

  useEffect(() => {
    void check();
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return () => clearInterval(timer);
      const onFocus = () => void check();
      window.addEventListener('focus', onFocus);
      return () => {
        clearInterval(timer);
        window.removeEventListener('focus', onFocus);
      };
    }
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [check]);

  // von einem anderen Gerät abgemeldet: hier abmelden, die Anmeldeseite zeigt den Hinweis
  useEffect(() => {
    if (!status.signedOut || leaving.current) return;
    leaving.current = true;
    void (async () => {
      await rememberSignedOutNotice(signedOutNotice(status.by));
      const result = await signOutHere().catch(() => 'signed-out' as const);
      leaving.current = false;
      if (result === 'switched') {
        // weiter mit dem nächsten Konto auf diesem Gerät – der Hinweis gilt dann nicht
        await takeSignedOutNotice();
        last.current = 0;
        void check();
        router.replace('/home');
        return;
      }
      router.replace('/');
    })();
  }, [status.signedOut, status.by, check]);

  if (status.active) return <>{children}</>;

  if (status.signedOut) {
    return (
      <View style={styles.root}>
        <View style={styles.box}>
          <View style={styles.icon}>
            <LogOut size={32} color={Colors.accent} strokeWidth={1.6} />
          </View>
          <Text style={styles.title}>Du wurdest abgemeldet</Text>
          <Text style={styles.text}>{signedOutNotice(status.by)}</Text>
          <ActivityIndicator color={Colors.accent} />
        </View>
      </View>
    );
  }

  const retry = async () => {
    setBusy(true);
    setError(null);
    last.current = 0;
    const next = await checkThisDevice();
    setBusy(false);
    if (!next.active) setError('Das andere Gerät ist noch angemeldet. Melde dich dort unter Profil → Abmelden ab.');
    setStatus(next);
  };

  const kind = KIND_LABEL[status.otherKind ?? deviceKind()];
  return (
    <View style={styles.root}>
      <View style={styles.box}>
        <View style={styles.icon}>
          <MonitorSmartphone size={34} color={Colors.accent} strokeWidth={1.6} />
        </View>
        <Text style={styles.title}>Dein Konto ist schon auf einem anderen {kind} angemeldet</Text>
        <Text style={styles.text}>
          {status.other ? `Angemeldet auf: ${status.other}. ` : ''}Mit deinem Abo kannst du auf fünf Geräten
          gleichzeitig angemeldet sein: {DEVICE_SLOTS_TEXT}. Melde dich zuerst auf dem anderen {kind} ab (Profil →
          Abmelden) – dann geht es hier weiter.
        </Text>
        {error && <Notice tone="error">{error}</Notice>}
        <Button label="Ich habe mich dort abgemeldet" loading={busy} onPress={() => void retry()} />
        <Button label="Hier abmelden" variant="secondary" onPress={() => void signOutHere()} />
        {/* In mehreren Firmen/Teams gilt die Grenze des Abos der offenen Firma – nicht hier feststecken */}
        {others.length > 0 && (
          <View style={styles.others}>
            <Text style={styles.small}>
              Oder in eine andere Firma wechseln. Dort zählt die Geräte-Grenze aus deren Abo.
            </Text>
            {others.map((c) => (
              <Button
                key={c.id}
                label={`Zu ${c.name} wechseln (${c.role === 'member' ? 'Team' : 'deine Firma'})`}
                variant="secondary"
                onPress={() => switchTo(c.id)}
              />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center', padding: Spacing.xl },
  box: { width: '100%', maxWidth: 420, gap: Spacing.lg, alignItems: 'stretch' },
  icon: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: Colors.text, fontSize: 24, fontWeight: '700', textAlign: 'center', letterSpacing: -0.3 },
  text: { color: Colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  others: { gap: Spacing.sm, marginTop: Spacing.sm },
  small: { color: Colors.textFaint, fontSize: 13, lineHeight: 18, textAlign: 'center' },
});
