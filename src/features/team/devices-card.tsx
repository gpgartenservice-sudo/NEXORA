import { useFocusEffect } from 'expo-router';
import { Laptop, Monitor, Smartphone, Tablet } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/notice';
import { Colors, Spacing, accentAlpha } from '@/constants/theme';
import {
  checkThisDevice,
  DEVICE_KINDS,
  DEVICE_SLOTS_TEXT,
  KIND_LABEL,
  otherDevices,
  signOutOtherDevice,
  type AccountDevice,
  type DeviceKind,
} from '@/lib/device';

const KIND_ICON: Record<DeviceKind, typeof Smartphone> = {
  phone: Smartphone,
  ipad: Tablet,
  tablet: Tablet,
  computer: Laptop,
  windows: Monitor,
};

/** „gerade aktiv“ oder „zuletzt aktiv 20.11., 14:03“ */
export function seenText(iso: string | null, now: number): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  if (now - t < 3 * 60_000) return 'gerade aktiv';
  const d = new Date(t);
  const day = d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `zuletzt aktiv ${day}, ${time}`;
}

/**
 * Profil → Geräte: auf welchem Handy, iPad, Android-Tablet, Mac und Windows-PC das Konto gerade angemeldet ist
 * (nur mit Abo – Gratis hat keine Gerätegrenze). Die jeweils anderen Geräte lassen sich von hier aus
 * abmelden (z. B. vom Mac aus das Handy oder den Windows-PC).
 */
export function DevicesCard({ showFree = false }: { showFree?: boolean } = {}) {
  const [devices, setDevices] = useState<AccountDevice[] | null>(null);
  const [checked, setChecked] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // „Abmelden“ am anderen Gerät: erst nachfragen, dann abmelden
  const [asking, setAsking] = useState<DeviceKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    const s = await checkThisDevice();
    setNow(Date.now());
    setChecked(true);
    setDevices(s.limited ? s.devices : null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void checkThisDevice().then((s) => {
        if (!alive) return;
        setNow(Date.now());
        setChecked(true);
        setDevices(s.limited ? s.devices : null);
      });
      return () => {
        alive = false;
      };
    }, []),
  );

  const signOutOther = async (kind: DeviceKind, name: string) => {
    setBusy(true);
    setMessage(null);
    const result = await signOutOtherDevice(kind);
    setBusy(false);
    setAsking(null);
    if (result === 'failed') {
      setMessage({ tone: 'error', text: 'Das hat nicht geklappt. Prüfe deine Internetverbindung und versuch es noch einmal.' });
      return;
    }
    setMessage({
      tone: 'success',
      text:
        result === 'done'
          ? `${name} ist abgemeldet. Das Gerät merkt es, sobald es online ist (spätestens nach einer Minute). Du kannst dich jetzt auf einem anderen ${KIND_LABEL[kind]} anmelden.`
          : `Auf keinem ${KIND_LABEL[kind]} war dein Konto noch angemeldet.`,
    });
    await load();
  };

  if (!devices) {
    // Profil → Geräte: ohne Abo gibt es keine Grenze
    if (!showFree || !checked) return null;
    return (
      <Card>
        <Text style={styles.title}>Keine Gerätegrenze</Text>
        <Text style={styles.text}>
          Mit Lunaxora Gratis kannst du dich auf beliebig vielen Geräten anmelden. Mit einem Abo sind es fünf
          gleichzeitig: {DEVICE_SLOTS_TEXT}.
        </Text>
      </Card>
    );
  }

  const others = otherDevices(devices);

  return (
    <Card>
      <Text style={styles.title}>Geräte</Text>
      <Text style={styles.text}>
        Mit deinem Abo kannst du auf fünf Geräten gleichzeitig angemeldet sein: {DEVICE_SLOTS_TEXT}. Für ein neues
        Gerät der gleichen Art meldest du das alte ab – dort oder von hier aus.
      </Text>
      {DEVICE_KINDS.map((kind) => {
        const d = devices.find((x) => x.kind === kind);
        const Icon = KIND_ICON[kind];
        const canSignOut = !!d && others.some((o) => o.kind === kind);
        const label = d?.name || KIND_LABEL[kind];
        return (
          <View key={kind} style={styles.entry}>
            <View style={styles.row} testID={`device-${kind}`}>
              <View style={styles.icon}>
                <Icon size={18} color={d ? Colors.text : Colors.textFaint} strokeWidth={1.8} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>
                  {d ? d.name || KIND_LABEL[kind] : `Kein ${KIND_LABEL[kind]} angemeldet`}
                </Text>
                {d && (
                  <Text style={styles.sub} numberOfLines={1}>
                    {d.mine ? 'Dieses Gerät' : seenText(d.seen, now) || KIND_LABEL[kind]}
                  </Text>
                )}
              </View>
              {d?.mine && <Text style={styles.badge}>Hier</Text>}
              {canSignOut && asking !== kind && (
                <Pressable
                  onPress={() => {
                    setMessage(null);
                    setAsking(kind);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${label} abmelden`}
                  testID={`device-${kind}-signout`}
                  style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
                  <Text style={styles.actionText}>Abmelden</Text>
                </Pressable>
              )}
            </View>
            {canSignOut && asking === kind && (
              <View style={styles.confirm}>
                <Text style={styles.confirmText}>
                  {label} wirklich abmelden? Dort musst du dich danach neu anmelden.
                </Text>
                <View style={styles.confirmRow}>
                  <Pressable
                    onPress={() => setAsking(null)}
                    disabled={busy}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
                    <Text style={styles.cancelText}>Abbrechen</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void signOutOther(kind, label)}
                    disabled={busy}
                    accessibilityRole="button"
                    testID={`device-${kind}-signout-confirm`}
                    style={({ pressed }) => [styles.action, styles.danger, (pressed || busy) && styles.pressed]}>
                    <Text style={styles.dangerText}>{busy ? 'Wird abgemeldet …' : 'Ja, abmelden'}</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        );
      })}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { color: Colors.text, fontSize: 16, fontWeight: '600' },
  text: { color: Colors.textMuted, fontSize: 14, lineHeight: 20 },
  entry: { gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: 4 },
  action: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  actionText: { color: Colors.text, fontSize: 13, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  confirm: {
    marginLeft: 36 + Spacing.md,
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  confirmText: { color: Colors.textMuted, fontSize: 13.5, lineHeight: 19 },
  confirmRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.sm },
  cancelText: { color: Colors.textMuted, fontSize: 13, fontWeight: '600' },
  danger: { borderColor: 'rgba(255,107,107,0.5)', backgroundColor: 'rgba(255,107,107,0.12)' },
  dangerText: { color: Colors.danger, fontSize: 13, fontWeight: '700' },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  name: { color: Colors.text, fontSize: 15, fontWeight: '600' },
  sub: { color: Colors.textFaint, fontSize: 12.5 },
  badge: {
    color: Colors.accent,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    borderWidth: 1,
    borderColor: accentAlpha(0.4),
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    overflow: 'hidden',
  },
});
