import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TextField } from '@/components/auth/text-field';
import { Screen } from '@/components/layout/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { Colors, Spacing } from '@/constants/theme';
import { playSound } from '@/features/sound/ui-sound';
import { teamJoin } from '@/features/team/team-provider';

import { JOIN_HIDE_WARNING, JOIN_TEAM_POINTS, joinCodeReady, joinHidesOwnCompany, normalizeJoinCode } from './company-logic';
import { useCompanies } from './company-provider';

const back = () => (router.canGoBack() ? router.back() : router.replace('/profil/firmen'));

/**
 * Profil → Firmen → „Einem (weiteren) Team beitreten“: mit dem Einladungscode einer Firma deren
 * Team beitreten – auch wenn man schon in einem anderen Team ist oder eigene Firmen hat. Die Firma
 * kommt zu den Firmen des Kontos dazu und ist danach offen; alles andere bleibt, wie es ist.
 */
export function JoinTeamScreen() {
  const { companies, missing, reload } = useCompanies();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const inTeam = !!companies?.list.some((c) => c.role === 'member');
  const hidesOwn = joinHidesOwnCompany(companies);

  const submit = async () => {
    if (busy || !joinCodeReady(code)) return;
    setBusy(true);
    setError(undefined);
    const r = await teamJoin(code);
    if (r.error) {
      setBusy(false);
      setError(r.error);
      // z. B. „schon in diesem Team“ von einem anderen Gerät: Firmenliste auffrischen
      void reload();
      return;
    }
    playSound('success');
    // Firmenliste neu laden und die Firma öffnen, der man beigetreten ist (lädt alle Daten neu)
    await reload(r.companyId);
    router.replace('/home');
  };

  return (
    <Screen maxWidth={560}>
      <PageHeader
        title={inTeam ? 'Weiterem Team beitreten' : 'Einem Team beitreten'}
        subtitle="Mit dem Einladungscode einer Firma – sie kommt zu deinen Firmen dazu."
        back={{ label: 'Firmen', onPress: back }}
      />

      <Card>
        {JOIN_TEAM_POINTS.map((p) => (
          <View key={p} style={styles.point}>
            <Text style={styles.dot}>•</Text>
            <Text style={styles.body}>{p}</Text>
          </View>
        ))}
      </Card>

      {hidesOwn && <Notice>{JOIN_HIDE_WARNING}</Notice>}

      {missing ? (
        <Notice>Firmen-Skript fehlt noch in der Datenbank (20261127090000_mehrere_firmen.sql).</Notice>
      ) : (
        <View style={styles.form}>
          <TextField
            label="Einladungscode"
            value={code}
            onChangeText={(v) => {
              setCode(normalizeJoinCode(v));
              if (error) setError(undefined);
            }}
            error={error}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="z. B. 7K2P9QXAM4HT"
            maxLength={20}
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
          />
          <Button label="Beitreten" loading={busy} disabled={!joinCodeReady(code)} onPress={() => void submit()} />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  point: { flexDirection: 'row', gap: Spacing.sm },
  dot: { color: Colors.accent, fontSize: 15, lineHeight: 21 },
  body: { color: Colors.textMuted, fontSize: 14.5, lineHeight: 21, flex: 1 },
  form: { gap: Spacing.md },
});
