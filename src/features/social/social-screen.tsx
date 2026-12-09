import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Music2, Sparkles } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Screen } from '@/components/layout/screen';
import { Reveal } from '@/components/motion/reveal';
import { Button } from '@/components/ui/button';
import { ActionChip } from '@/components/ui/action-chip';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/segmented';
import { Spacing } from '@/constants/theme';
import { useNexy } from '@/features/assistant/nexy-provider';
import { StatRow, StatTile } from '@/features/crm/ui';
import { TourTarget, TutorialButton, useAreaTutorial } from '@/features/tutorial/tour-target';

import { AccountsView, ImportAllButton } from './accounts-view';
import { BoardView } from './board-view';
import { useSocialConnect } from './connect-provider';
import { HashtagSetsView } from './hashtag-sets-view';
import { MetricsView } from './metrics-view';
import { computePostStatus, dayKey, startOfWeek } from './social-logic';
import { useSocial } from './social-provider';
import type { ReturnParams } from './oauth';
import { WeekView } from './week-view';

type View_ = 'board' | 'week' | 'numbers' | 'tags' | 'accounts';

const ANALYZE_PROMPT =
  'Analysiere meine Social-Media-Zahlen: Welche Formate und Plattformen liefen am besten, welche Posts waren am stärksten – und was sollte ich als Nächstes mehr posten?';

/** Bereich Social Media: Content-Board, Wochenplan, Zahlen, Hashtag-Sets, verbundene Konten. */
export function SocialScreen() {
  const { posts, loading, error } = useSocial();
  const connect = useSocialConnect();
  // canManage = useAccess().can('social', 'write'): verbinden und abgleichen (Konten gehören der offenen Firma)
  const { finishReturn, autoSync, loading: accountsLoading, canManage, refresh } = connect;
  const { send, thinking } = useNexy();
  const params = useLocalSearchParams<ReturnParams>();
  const { width } = useWindowDimensions();
  useAreaTutorial('social');
  const returning = !!(params.social_state || params.social_error);
  const [chosen, setView] = useState<View_>('board');
  // Rückkehr von der Anmeldung: gleich die Konten zeigen
  const view: View_ = returning ? 'accounts' : chosen;
  const handled = useRef(false);

  // Rückkehr von der Anmeldung bei TikTok/Instagram (Browser)
  useEffect(() => {
    if (handled.current || !returning) return;
    handled.current = true;
    void finishReturn(params).then(() => {
      setView('accounts');
      // Code & Co. aus der Adresse entfernen (ohne die Seite neu aufzubauen)
      router.setParams({
        social_platform: undefined,
        social_code: undefined,
        social_state: undefined,
        social_error: undefined,
        social_error_description: undefined,
      });
    });
  }, [returning, params, finishReturn]);

  // Beim Öffnen der Seite den Stand der Firma neu laden – ein Teammitglied kann inzwischen verbunden
  // oder getrennt haben (sonst zeigte „Verbinden“ einen alten Stand)
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  // Zahlen der verbundenen Konten auffrischen, wenn sie älter als ein paar Stunden sind
  // (schreibt in die Datenbank – nur mit Bearbeiten-Recht)
  useEffect(() => {
    if (!accountsLoading && canManage) autoSync();
  }, [accountsLoading, canManage, autoSync]);

  // Luna wertet die Zahlen aus (Formate, Plattformen, stärkste Posts – siehe socialAnalysis im Kontext)
  const analyze = () => {
    void send(ANALYZE_PROMPT);
    router.push('/assistent');
  };

  const count = (s: ReturnType<typeof computePostStatus>) => posts.filter((p) => computePostStatus(p) === s).length;
  const monday = startOfWeek(new Date());
  const weekStart = dayKey(monday);
  const weekEnd = dayKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6));
  const thisWeek = posts.filter((p) => {
    const when = p.planned_for ?? p.published_at;
    if (!when) return false;
    const k = dayKey(when);
    return k >= weekStart && k <= weekEnd;
  }).length;

  return (
    <Screen maxWidth={1180}>
      <PageHeader
        title="Social Media"
        subtitle="Von der Idee bis zum Post – mit deinen Zahlen."
        help={<TutorialButton id="social" />}
        action={
          <TourTarget id="social.aktionen" style={styles.actions}>
            <ActionChip
              icon={Music2}
              label={connect.accounts.length || !canManage ? 'TikTok' : 'TikTok verbinden'}
              active={view === 'accounts'}
              onPress={() => setView('accounts')}
            />
            <ActionChip icon={Sparkles} label="Mit Luna analysieren" onPress={analyze} disabled={thinking} />
            <Button label="+ Idee" onPress={() => router.push('/social/neu')} style={styles.action} />
          </TourTarget>
        }
      />
      {error && (
        <Notice tone="error">
          {error === 'setup'
            ? 'Social Media kann noch nicht gespeichert werden: Das Datenbank-Skript dafür fehlt (siehe supabase/README.md).'
            : 'Deine Posts konnten nicht geladen werden. Prüfe deine Internetverbindung.'}
        </Notice>
      )}

      <Reveal delay={150}>
        <StatRow>
          <StatTile label="Ideen" value={String(count('idea'))} />
          <StatTile label="In Arbeit" value={String(count('in_progress'))} />
          <StatTile
            label="Bereit zum Posten"
            value={String(count('ready'))}
            tone={count('ready') ? 'accent' : undefined}
          />
          <StatTile label="Diese Woche geplant" value={String(thisWeek)} />
        </StatRow>
      </Reveal>

      <TourTarget id="social.ansicht">
        <Reveal delay={210}>
          <View style={styles.tabs}>
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'board', label: 'Board' },
                { value: 'week', label: width < 480 ? 'Woche' : 'Wochenplan' },
                { value: 'numbers', label: 'Zahlen' },
                { value: 'tags', label: 'Hashtags' },
                { value: 'accounts', label: 'Konten' },
              ]}
            />
          </View>
        </Reveal>
      </TourTarget>

      {!loading && view === 'board' && connect.accounts.length > 0 && <ImportAllButton compact />}

      {!loading && (
        <Reveal delay={260}>
          {view === 'board' && <BoardView posts={posts} />}
          {view === 'week' && <WeekView posts={posts} />}
          {view === 'numbers' && <MetricsView posts={posts} />}
          {view === 'tags' && <HashtagSetsView />}
          {view === 'accounts' && <AccountsView />}
        </Reveal>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  action: { minWidth: 120 },
  tabs: { maxWidth: 640 },
});
