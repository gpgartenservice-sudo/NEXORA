import { router } from 'expo-router';
import { BellRing, Clock3, Laptop, Smartphone } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Screen } from '@/components/layout/screen';
import { Reveal } from '@/components/motion/reveal';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { ToggleRow } from '@/components/ui/toggle-row';
import { Colors, Spacing } from '@/constants/theme';
import { useTesterChat } from '@/features/tester-chat/tester-chat-provider';

import { replanNotifications } from './notification-scheduler';
import { NOTIFY_OPTIONS, PREVIEW_OPTION, PUSH_KINDS, type NotifyKind } from './notify-logic';
import { notifyPermissionGranted } from './notify-permission';
import { permission, requestPermission, sendTest, type Permission } from './notify-platform';
import { useNotifyPrefs } from './notify-prefs';
import { onPushChange, pushActive } from './push';
import { effectivePrefs, wantsPush } from './push-logic';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/profil'));
const phone = Platform.OS !== 'web';
const isPush = (k: NotifyKind) => (PUSH_KINDS as readonly NotifyKind[]).includes(k);

/** Profil → Benachrichtigungen: erlauben, Arten an/aus, testen. */
export function NotificationSettings() {
  const { prefs, set } = useNotifyPrefs();
  const tester = useTesterChat();
  const [state, setState] = useState<Permission | null>(null);
  const [pushOn, setPushOn] = useState(false);
  const [info, setInfo] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    void permission().then(setState);
    let alive = true;
    void pushActive().then((on) => alive && setPushOn(on));
    const off = onPushChange(setPushOn);
    return () => {
      alive = false;
      off();
    };
  }, []);

  const allow = async () => {
    const p = await requestPermission();
    setState(p);
    if (p === 'granted') {
      replanNotifications();
      // iPhone/Android: jetzt für Push anmelden (Chats und Angebote auch bei geschlossener App)
      notifyPermissionGranted();
      setInfo({ tone: 'success', text: 'Benachrichtigungen sind an.' });
    } else if (p === 'denied') {
      setInfo({
        tone: 'error',
        text: phone
          ? 'Benachrichtigungen sind blockiert. Erlaube sie in den Einstellungen deines Handys → Mitteilungen → Lunaxora.'
          : 'Benachrichtigungen sind blockiert. Erlaube sie in den Systemeinstellungen → Mitteilungen → Lunaxora.',
      });
    }
  };

  // Was auf diesem Gerät gerade gilt. Push vom Server gibt es nur für Chat-Nachrichten und Antworten auf
  // Angebote – und erst, wenn er auf diesem Handy bestätigt ist (pushActive). Nie mehr versprechen.
  // „Tester-Chat“ zählt nur für Mitglieder (für alle anderen ist der Schalter unsichtbar).
  const pushWanted = wantsPush(effectivePrefs(prefs, tester.member));
  const status =
    state === 'unsupported'
      ? 'Diese Version der App kann noch keine Benachrichtigungen. Mit dem nächsten Update geht es.'
      : !phone
        ? 'In der Mac-App kommen Mitteilungen, solange Lunaxora läuft – auch im Hintergrund.'
        : state !== 'granted'
          ? 'Erlaube Mitteilungen – dann können Chat-Nachrichten und Antworten auf Angebote auch kommen, wenn Lunaxora geschlossen ist.'
          : !pushWanted
            ? 'Chat-Nachrichten und Antworten auf Angebote hast du ausgeschaltet.'
            : pushOn
              ? 'Chat-Nachrichten und Antworten auf Angebote kommen auch, wenn Lunaxora geschlossen ist.'
              : 'Chat-Nachrichten und Antworten auf Angebote kommen auf diesem Handy gerade nur, solange Lunaxora offen ist.';

  const messages = NOTIFY_OPTIONS.filter((o) => isPush(o.key) && (o.key !== 'tester' || tester.member));
  const reminders = NOTIFY_OPTIONS.filter((o) => !isPush(o.key));

  return (
    <Screen maxWidth={640}>
      <PageHeader
        title="Benachrichtigungen"
        subtitle="Chats, Angebote und Erinnerungen – du entscheidest, was kommt."
        back={{ label: 'Profil', onPress: back }}
      />
      {info && <Notice tone={info.tone}>{info.text}</Notice>}

      <Reveal delay={120}>
        <Card>
          <View style={styles.head}>
            <BellRing size={20} color={state === 'granted' ? Colors.accent : Colors.textMuted} />
            <Text style={styles.title}>
              {state === 'granted'
                ? 'Benachrichtigungen sind an'
                : state === 'unsupported'
                  ? 'Auf diesem Gerät nicht verfügbar'
                  : 'Benachrichtigungen erlauben'}
            </Text>
          </View>
          <Text style={styles.body}>{status}</Text>
          <View style={styles.where}>
            <View style={styles.whereRow}>
              <Smartphone size={16} color={Colors.textMuted} />
              <Text style={styles.whereText}>
                <Text style={styles.whereLabel}>iPhone & Android: </Text>
                Chat-Nachrichten und Antworten auf Angebote auch, wenn Lunaxora geschlossen ist – sobald du
                Mitteilungen erlaubt hast und dein Handy dafür eingerichtet ist (das passiert von selbst).
              </Text>
            </View>
            <View style={styles.whereRow}>
              <Clock3 size={16} color={Colors.textMuted} />
              <Text style={styles.whereText}>
                <Text style={styles.whereLabel}>Alles andere: </Text>
                Urlaub, Krankmeldungen, Arbeitsplan und To-dos aus dem Team nur, solange Lunaxora offen ist.
                Erinnerungen plant Lunaxora für die nächsten Tage, wenn du die App öffnest.
              </Text>
            </View>
            <View style={styles.whereRow}>
              <Laptop size={16} color={Colors.textMuted} />
              <Text style={styles.whereText}>
                <Text style={styles.whereLabel}>Mac-App: </Text>
                alles nur, solange Lunaxora läuft (auch im Hintergrund).
              </Text>
            </View>
          </View>
          {state !== 'granted' && state !== 'unsupported' && <Button label="Erlauben" onPress={() => void allow()} />}
          {state === 'granted' && (
            <Button
              label="Test-Benachrichtigung"
              variant="secondary"
              onPress={async () => {
                const ok = await sendTest('Hallo von Luna 👋', 'So sehen Benachrichtigungen von Lunaxora aus.');
                if (!ok) setInfo({ tone: 'error', text: 'Das hat nicht geklappt.' });
              }}
            />
          )}
        </Card>
      </Reveal>

      <Reveal delay={180}>
        <Card>
          <Text style={styles.title}>Nachrichten</Text>
          {messages.map((o) => (
            <ToggleRow key={o.key} label={o.title} hint={o.text} value={prefs[o.key]} onChange={(v) => void set(o.key, v)} />
          ))}
          <ToggleRow
            label={PREVIEW_OPTION.title}
            hint={PREVIEW_OPTION.text}
            value={prefs.preview}
            onChange={(v) => void set('preview', v)}
          />
        </Card>
      </Reveal>

      <Reveal delay={240}>
        <Card>
          <Text style={styles.title}>Woran soll ich dich erinnern?</Text>
          {reminders.map((o) => (
            <ToggleRow key={o.key} label={o.title} hint={o.text} value={prefs[o.key]} onChange={(v) => void set(o.key, v)} />
          ))}
          <Text style={styles.hint}>Die Auswahl gilt für dieses Gerät.</Text>
        </Card>
      </Reveal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { color: Colors.text, fontSize: 17, fontWeight: '700' },
  body: { color: Colors.textMuted, fontSize: 14.5, lineHeight: 21 },
  where: { gap: Spacing.sm },
  whereRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  whereText: { flex: 1, color: Colors.textMuted, fontSize: 13.5, lineHeight: 19 },
  whereLabel: { color: Colors.text, fontWeight: '600' },
  hint: { color: Colors.textFaint, fontSize: 12.5 },
});
