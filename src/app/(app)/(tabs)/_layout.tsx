import { ThemeProvider, useTheme } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';
import { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { ACCENT, Colors } from '@/constants/theme';
import { EdgeSwipe } from '@/features/navigation/edge-swipe';
import { NavBar, NavButton } from '@/features/navigation/nav-bar';
import { NAV_ITEMS, SIDEBAR_BREAKPOINT } from '@/features/navigation/nav-items';
import { CrmProvider } from '@/features/crm/crm-provider';
import { DocumentsProvider } from '@/features/documents/documents-provider';
import { FollowupsProvider } from '@/features/dunning/followups-provider';
import { FinanceProvider } from '@/features/finance/finance-provider';
import { InventoryProvider } from '@/features/inventory/inventory-provider';
import { GoalsProvider } from '@/features/goals/goals-provider';
import { RoadmapProvider } from '@/features/roadmap/roadmap-provider';
import { SocialConnectProvider } from '@/features/social/connect-provider';
import { SocialProvider } from '@/features/social/social-provider';
import { AdsProvider } from '@/features/ads/ads-provider';
import { GuideProvider } from '@/features/assistant/nexy-guide';
import { setSpeechVoice } from '@/features/assistant/luna-voice';
import { NexyProvider } from '@/features/assistant/nexy-provider';
import { AppointmentsProvider } from '@/features/appointments/appointments-provider';
import { PlanProvider } from '@/features/plan/plan-provider';
import { useCompanies } from '@/features/companies/company-provider';
import { TutorialProvider } from '@/features/tutorial/tutorial-provider';
import { TeamHubProvider } from '@/features/team/team-hub-provider';
import { TesterChatProvider } from '@/features/tester-chat/tester-chat-provider';
import { TeamProvider, useWorkspaceId } from '@/features/team/team-provider';
import { DeviceGate } from '@/features/team/device-gate';
import { AppExtras } from '@/features/dashboard/app-extras';
import { AppBackdrop, DesignProvider, sharedBackdropOn } from '@/features/design/backgrounds';
import { saveDesign } from '@/features/design/saved-design';
import { storeAccent } from '@/constants/accent-store';
import { DEFAULT_DESIGN, readDesign } from '@/features/design/design-logic';
import { usePlan } from '@/features/plan/plan-provider';
import { PlanWall } from '@/features/plan/plan-wall';
import { useProfile } from '@/providers/profile-provider';
import { useAuth } from '@/providers/auth-provider';

/**
 * App-Rahmen: breites Fenster (Mac) = Seitenleiste links,
 * schmal (Handy) = Seitenmenü über den ☰-Knopf oben links. Der Aufbau bleibt gleich, damit beim
 * Verändern der Fenstergröße nichts neu geladen wird – nur die Anordnung
 * (Zeile vs. Spalte) wechselt.
 */
export default function TabsLayout() {
  const { user } = useAuth();
  // Firma gewechselt → Abo, Team und alle Daten der neuen Firma laden
  const { currentId } = useCompanies();
  return (
    <PlanProvider key={currentId} userId={user?.id ?? ''}>
      <TeamProvider userId={user?.id ?? ''}>
        <DeviceGate>
          <Workspace />
        </DeviceGate>
      </TeamProvider>
    </PlanProvider>
  );
}

/**
 * Alle Business-Daten. Im Business-Team gehören sie dem Inhaber (workspace) – wechselt das
 * (Team beitreten/verlassen), wird alles neu geladen (key).
 */
function Workspace() {
  const { width } = useWindowDimensions();
  const wide = width >= SIDEBAR_BREAKPOINT;
  const { user } = useAuth();
  const ws = useWorkspaceId();
  const { profile } = useProfile();
  const { pro } = usePlan();
  const rawDesign = profile?.design;
  // Hintergrund/Symbole nur mit Pro – Akzentfarbe und Lunas Hut für alle
  const design = useMemo(() => {
    const chosen = readDesign(rawDesign);
    // solange das Profil lädt: die Farbe, mit der die App gestartet ist (kein Aufblitzen)
    const accent = rawDesign === undefined ? ACCENT : chosen.accent;
    return pro ? { ...chosen, accent } : { ...DEFAULT_DESIGN, accent, luna: chosen.luna, voice: chosen.voice };
  }, [pro, rawDesign]);
  // Lunas Stimme (Profil → Design) fürs Vorlesen überall
  useEffect(() => setSpeechVoice(design.voice), [design.voice]);
  // fürs nächste Öffnen merken: das Intro zeigt dann schon diesen Hintergrund
  useEffect(() => saveDesign(design), [design]);
  // Akzentfarbe auf dem Gerät merken – gilt ab dem nächsten Start (z. B. am Handy gewählt → Mac)
  const hasProfile = !!profile;
  useEffect(() => {
    if (hasProfile) storeAccent(design.accent);
  }, [hasProfile, design.accent]);
  // Mac: Hintergrund (Profil → Design) einmal hinter Seitenleiste und Seiten
  const sharedBackdrop = sharedBackdropOn(width, design);
  // Die Seiten-Stapel malen im Web sonst die Theme-Farbe (Schwarz) über den Hintergrund
  const navTheme = useTheme();
  const clearTheme = useMemo(() => ({ ...navTheme, colors: { ...navTheme.colors, background: 'transparent' } }), [navTheme]);

  return (
    <DesignProvider design={design}>
    <RoadmapProvider userId={user?.id ?? ''} key={ws}>
        <CrmProvider userId={ws}>
          <DocumentsProvider userId={ws}>
            <FollowupsProvider userId={ws}>
              <FinanceProvider userId={ws}>
                <InventoryProvider userId={ws}>
                <SocialProvider userId={ws}>
                  {/* Verbundene Konten (TikTok, Google Ads) gehören der offenen Firma */}
                  <SocialConnectProvider userId={ws}>
                  <AdsProvider userId={ws}>
                    <AppointmentsProvider userId={ws}>
                      <GoalsProvider userId={ws}>
                        <NexyProvider key={user?.id ?? ''}>
                          <TutorialProvider>
                            <GuideProvider>
                              <TeamHubProvider>
                              {/* Tester-Chat: für alle Tester – unabhängig von Abo, Team und Firma */}
                              <TesterChatProvider>
                              <View style={styles.root}>
                              {sharedBackdrop && <AppBackdrop />}
                              <Tabs style={[styles.slot, wide ? styles.row : styles.columnReverse]}>
                                <TabList asChild>
                                  <NavBar wide={wide}>
                                    {NAV_ITEMS.map((item) => (
                                      // Profil öffnet immer die Übersicht – auch wenn vorher z. B. „Team verwalten“
                                      // aus dem Team-Bereich dort offen war (sonst kam man nicht mehr zurück)
                                      <TabTrigger
                                        key={item.name}
                                        name={item.name}
                                        href={item.href}
                                        resetOnFocus={item.name === 'profil'}
                                        asChild>
                                        <NavButton item={item} />
                                      </TabTrigger>
                                    ))}
                                  </NavBar>
                                </TabList>
                                <ThemeProvider value={sharedBackdrop ? clearTheme : navTheme}>
                                  <EdgeSwipe enabled={!wide} style={styles.slot}>
                                    <TabSlot style={styles.slot} />
                                  </EdgeSwipe>
                                </ThemeProvider>
                              </Tabs>
                              </View>
                              <AppExtras />
                              <PlanWall />
                              </TesterChatProvider>
                              </TeamHubProvider>
                            </GuideProvider>
                          </TutorialProvider>
                        </NexyProvider>
                      </GoalsProvider>
                    </AppointmentsProvider>
                  </AdsProvider>
                  </SocialConnectProvider>
                </SocialProvider>
                </InventoryProvider>
              </FinanceProvider>
            </FollowupsProvider>
          </DocumentsProvider>
        </CrmProvider>
      </RoadmapProvider>
    </DesignProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  row: { flexDirection: 'row' },
  columnReverse: { flexDirection: 'column-reverse' },
  slot: { flex: 1 },
});

/** Fehler in diesem Bereich: Fehlerseite statt Absturz */
export { AppError as ErrorBoundary } from '@/components/app-error';
