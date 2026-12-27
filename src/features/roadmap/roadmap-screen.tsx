import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { Screen } from '@/components/layout/screen';
import { AnimatedTitle, Reveal } from '@/components/motion/reveal';
import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/notice';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Colors, Spacing, accentAlpha } from '@/constants/theme';
import { AnalysisOverlay, type AnalysisPhase } from '@/features/assistant/analysis-overlay';
import { askGrowthPlan } from '@/features/assistant/assistant-api';
import { NexyAvatar } from '@/features/assistant/nexy-avatar';
import { useCrm } from '@/features/crm/crm-provider';
import { useDocuments } from '@/features/documents/documents-provider';
import { profitExpenses } from '@/features/finance/finance-logic';
import { useFinance } from '@/features/finance/finance-provider';
import { withoutDuplicatePosts } from '@/features/social/connect-logic';
import { useSocialConnect } from '@/features/social/connect-provider';
import { useSocial } from '@/features/social/social-provider';
import { playSound } from '@/features/sound/ui-sound';
import { TourTarget, TutorialButton, useAreaTutorial } from '@/features/tutorial/tour-target';
import { useAuth } from '@/providers/auth-provider';
import { useProfile } from '@/providers/profile-provider';

import { Celebration } from './celebration';
import { phasesFor, type RoadmapPhase } from './content';
import { growthSnapshot, growthSteps, normalizeGrowthPlan, type GrowthPhase } from './growth-logic';
import { useGrowthPlan } from './growth-store';
import { GrowthView } from './growth-view';
import { ReadyOverlay } from './ready-overlay';
import { useRoadmap } from './roadmap-provider';
import { StepRow } from './step-row';

const INTRO: Record<string, string> = {
  idea: 'Von der Idee zum ersten bezahlten Auftrag.',
  started: 'Jetzt: Kunden, Struktur und Routinen.',
  stuck: 'Erst neu ausrichten, dann Schritt für Schritt weiter.',
  growing: 'Mehr Überblick, bessere Abläufe, mehr Umsatz.',
};

/**
 * Wie die Seite gerade steht: Gründer-Fahrplan → (alles abgehakt) „Du bist bereit“ → Starten:
 * der Fahrplan verschwindet (leaving), Luna analysiert (analyzing) → Wachstums-Fahrplan (growth).
 */
type Stage = 'roadmap' | 'leaving' | 'analyzing' | 'growth';
type GrowthOutcome = 'done' | 'failed' | 'quota';

/** So lange verschwinden die Karten des alten Fahrplans, bevor Luna loslegt */
const LEAVE_MS = 900;

/** Der persönliche Gründer-Fahrplan – und danach der Wachstums-Fahrplan von Luna. */
export function RoadmapScreen() {
  const { profile } = useProfile();
  const { user } = useAuth();
  const { done, error, saveError, toggle } = useRoadmap();
  const growth = useGrowthPlan(user?.id);
  const crm = useCrm();
  const finance = useFinance();
  const { seller } = useDocuments();
  const social = useSocial();
  const connected = useSocialConnect();
  const [celebration, setCelebration] = useState<string | null>(null);
  const clearCelebration = useCallback(() => setCelebration(null), []);
  const [ready, setReady] = useState(false);
  const [stage, setStage] = useState<Stage>('roadmap');
  const [analysis, setAnalysis] = useState<AnalysisPhase | null>(null);
  const [growthError, setGrowthError] = useState<string | null>(null);
  /** false: Luna ist nicht eingerichtet – ein neuer Versuch ändert nichts */
  const [canRetry, setCanRetry] = useState(true);
  /** Luna arbeitet gerade am Wachstums-Fahrplan (auch wenn die Animation ausgeblendet wurde) */
  const [working, setWorking] = useState(false);
  /** Gründer-Fahrplan trotz Wachstums-Fahrplan ansehen */
  const [showFirst, setShowFirst] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
  }, []);

  const phases = phasesFor(profile?.stage);
  const allSteps = phases.flatMap((p) => p.steps);
  const doneCount = allSteps.filter((s) => done.has(s.key)).length;
  const total = allSteps.length;
  const nextKey = allSteps.find((s) => !done.has(s.key))?.key;
  const currentPhaseKey = phases.find((p) => p.steps.some((s) => !done.has(s.key)))?.key;
  const goals = profile?.goals ?? [];
  useAreaTutorial('fahrplan');

  const onToggle = async (phase: RoadmapPhase, stepKey: string) => {
    const completing = !done.has(stepKey);
    const phaseNowDone = completing && phase.steps.every((s) => s.key === stepKey || done.has(s.key));
    const allNowDone = completing && doneCount + 1 === total;
    await toggle(stepKey);
    // Alles geschafft (und noch kein Wachstums-Fahrplan): die große „Du bist bereit“-Animation
    if (allNowDone && growth.status !== 'ready') setTimeout(() => setReady(true), 450);
    else if (allNowDone) setCelebration('🏆 Fahrplan komplett geschafft!');
    else if (phaseNowDone) setCelebration(`🎉 Phase „${phase.title}“ geschafft!`);
    if (phaseNowDone && !allNowDone) setTimeout(() => playSound('success'), 250);
  };

  /** Luna analysiert die Firma und erstellt den Wachstums-Fahrplan (läuft parallel zur Animation) */
  const createGrowth = async () => {
    setGrowthError(null);
    setWorking(true);
    try {
      return await requestGrowth();
    } finally {
      setWorking(false);
    }
  };

  const requestGrowth = async (): Promise<GrowthOutcome> => {
    const snapshot = growthSnapshot({
      profile: profile ?? {},
      customers: crm.customers,
      orders: crm.orders,
      // wie in Finanzen: bei Regelbesteuerung Ausgaben ohne Vorsteuer
      expenses: profitExpenses(finance.expenses, seller.small_business),
      posts: withoutDuplicatePosts(social.posts, connected.videoRows),
      accounts: connected.accounts.map((a) => ({ platform: a.platform, followers: a.followers })),
    });
    const { plan: raw, error: askError, quota, notSetUp } = await askGrowthPlan(snapshot);
    const plan = askError ? null : normalizeGrowthPlan(raw);
    if (!plan) {
      setCanRetry(!notSetUp);
      setGrowthError(askError ?? 'Luna konnte gerade keinen Fahrplan erstellen. Versuch es noch einmal.');
      return quota ? 'quota' : 'failed';
    }
    await growth.save(plan);
    return 'done';
  };

  /** „Starten“: alter Fahrplan verschwindet, Luna analysiert, neuer Fahrplan erscheint */
  const start = () => {
    setReady(false);
    setShowFirst(false);
    setStage('leaving');
    const request = createGrowth();
    leaveTimer.current = setTimeout(() => {
      setStage('analyzing');
      showAnalysis(request);
    }, LEAVE_MS);
  };

  const showAnalysis = (request: Promise<GrowthOutcome>) => {
    setAnalysis('running');
    // Monatsgrenze: Ansicht zu, dann erscheint das Abo-Fenster (die Seite zeigt den Grund)
    void request.then((outcome) => {
      if (outcome === 'quota') closeAnalysis();
      else setAnalysis((now) => (now === 'running' ? outcome : now));
    });
  };

  const closeAnalysis = () => {
    setAnalysis(null);
    // fertig: Wachstums-Fahrplan zeigen; „Ausblenden“ vorher: er erscheint, sobald Luna fertig ist
    setStage('growth');
  };

  const onGrowthToggle = async (phase: GrowthPhase, stepKey: string) => {
    if (!growth.plan) return;
    const completing = !growth.done.has(stepKey);
    const all = growthSteps(growth.plan);
    const allNowDone = completing && all.every((s) => s.key === stepKey || growth.done.has(s.key));
    const phaseNowDone = completing && phase.steps.every((s) => s.key === stepKey || growth.done.has(s.key));
    await growth.toggle(stepKey);
    if (allNowDone) setCelebration('🚀 Wachstums-Fahrplan geschafft!');
    else if (phaseNowDone) setCelebration(`🎉 Phase „${phase.title}“ geschafft!`);
    if (allNowDone || phaseNowDone) setTimeout(() => playSound('success'), 250);
  };

  const progressText =
    doneCount === 0
      ? 'Hak deinen ersten Schritt ab – jeder Haken bringt dich weiter.'
      : doneCount === total
        ? 'Alles erledigt. Stark! 🎉'
        : doneCount / total >= 0.5
          ? 'Mehr als die Hälfte geschafft – bleib dran!'
          : 'Guter Start – weiter so!';

  const allDone = total > 0 && doneCount === total;
  const hasGrowth = growth.status === 'ready' && !!growth.plan;
  const view: 'first' | 'growth' | 'none' =
    stage === 'leaving'
      ? 'first'
      : stage === 'analyzing' || (allDone && growth.status === 'loading') || (working && !showFirst && stage !== 'roadmap')
        ? 'none'
        : hasGrowth && !showFirst
          ? 'growth'
          : 'first';
  const leaving = stage === 'leaving';
  const company = profile?.business_name?.trim();

  return (
    <View style={styles.root}>
      <Screen maxWidth={860}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <View style={styles.titleText}>
              <AnimatedTitle
                key={view === 'growth' ? 'growth' : 'first'}
                text={view === 'growth' ? 'Dein Wachstums-Fahrplan' : 'Dein Fahrplan'}
                style={styles.title}
                align="left"
              />
            </View>
            <TutorialButton id="fahrplan" />
          </View>
          <Reveal delay={200} key={view === 'growth' ? 'sub-growth' : 'sub-first'}>
            <Text style={styles.subtitle}>
              {view === 'growth'
                ? `Von Luna – zugeschnitten auf ${company || 'deine Firma'}, damit du schnell wächst.`
                : INTRO[profile?.stage ?? 'started']}
            </Text>
          </Reveal>
        </View>

        {error === 'setup' && (
          <Notice tone="error">
            Dein Fortschritt kann noch nicht gespeichert werden: Das Datenbank-Skript für den Fahrplan fehlt. Anleitung:
            supabase/README.md
          </Notice>
        )}
        {saveError && <Notice tone="error">{saveError}</Notice>}
        {growth.saveError && <Notice tone="error">{growth.saveError}</Notice>}
        {growthError && stage !== 'analyzing' && <Notice tone="error">{growthError}</Notice>}

        {view === 'none' && working && !analysis && (
          <Reveal delay={100}>
            <Card style={styles.workingCard}>
              <NexyAvatar size={40} mood="thinking" />
              <Text style={styles.workingText}>Luna analysiert dein Unternehmen und baut deinen Wachstums-Fahrplan … Das dauert etwa eine Minute.</Text>
            </Card>
          </Reveal>
        )}

        {view === 'growth' && growth.plan && (
          <>
            <GrowthView
              plan={growth.plan}
              done={growth.done}
              onToggle={onGrowthToggle}
              renewing={stage === 'analyzing'}
              onRenew={() => {
                setStage('analyzing');
                showAnalysis(createGrowth());
              }}
            />
            <Pressable onPress={() => setShowFirst(true)} accessibilityRole="button" style={styles.switchLink}>
              <Text style={styles.switchText}>Gründer-Fahrplan ansehen ({doneCount}/{total} ✓)</Text>
            </Pressable>
          </>
        )}

        {view === 'first' && (
          <>
            {hasGrowth && !leaving && (
              <Pressable onPress={() => setShowFirst(false)} accessibilityRole="button" style={styles.backLink}>
                <Text style={styles.switchText}>← Zurück zum Wachstums-Fahrplan</Text>
              </Pressable>
            )}

            {allDone && !hasGrowth && !leaving && (
              <Reveal delay={250}>
                <Card style={styles.readyCard}>
                  <Text style={styles.readyEmoji}>🏆</Text>
                  <View style={styles.readyTexts}>
                    <Text style={styles.readyTitle}>Fahrplan geschafft – du bist bereit, jetzt richtig durchzuziehen.</Text>
                    <Text style={styles.readySub}>Luna analysiert dein Unternehmen und baut dir einen neuen Fahrplan, um schnell zu wachsen.</Text>
                  </View>
                  <Pressable onPress={() => setReady(true)} accessibilityRole="button" style={({ pressed }) => [styles.readyButton, pressed && styles.pressed]}>
                    <Text style={styles.readyButtonText}>Starten 🚀</Text>
                  </Pressable>
                </Card>
              </Reveal>
            )}

            <Leave index={0} leaving={leaving}>
              <TourTarget id="fahrplan.fortschritt">
                <Reveal delay={300}>
                  <Card>
                    <View style={styles.progressHead}>
                      <Text style={styles.progressNumber}>
                        {doneCount}
                        <Text style={styles.progressTotal}> / {total}</Text>
                      </Text>
                      <Text style={styles.progressPercent}>{Math.round((doneCount / total) * 100)} %</Text>
                    </View>
                    <ProgressBar value={doneCount / total} height={8} delay={400} />
                    <Text style={styles.progressText}>{progressText}</Text>
                  </Card>
                </Reveal>
              </TourTarget>
            </Leave>

            {phases.map((phase, i) => {
              const phaseDone = phase.steps.filter((s) => done.has(s.key)).length;
              const complete = phaseDone === phase.steps.length;
              const recommended = phase.key === currentPhaseKey;
              const highlight = recommended || (!currentPhaseKey && i === 0);
              return (
                <Leave key={phase.key} index={i + 1} leaving={leaving}>
                  <TourTarget id={highlight ? 'fahrplan.phasen' : `fahrplan.${phase.key}`}>
                    <Reveal delay={420 + i * 90}>
                      <Card style={[recommended && styles.cardRecommended, complete && styles.cardComplete]}>
                        <View style={styles.phaseHead}>
                          <View style={[styles.phaseIcon, complete && styles.phaseIconDone]}>
                            <Text style={styles.phaseEmoji}>{phase.emoji}</Text>
                          </View>
                          <View style={styles.phaseTexts}>
                            <View style={styles.phaseTitleRow}>
                              <Text style={styles.phaseTitle}>{phase.title}</Text>
                              {recommended && (
                                <View style={styles.pillLight}>
                                  <Text style={styles.pillLightText}>Jetzt dran</Text>
                                </View>
                              )}
                              {complete && (
                                <View style={styles.pill}>
                                  <Text style={styles.pillText}>Geschafft ✓</Text>
                                </View>
                              )}
                            </View>
                            <Text style={styles.phaseDescription}>{phase.description}</Text>
                          </View>
                          <Text style={styles.phaseCount}>
                            {phaseDone}/{phase.steps.length}
                          </Text>
                        </View>
                        <ProgressBar value={phaseDone / phase.steps.length} height={3} delay={500 + i * 90} />
                        <View style={styles.steps}>
                          {phase.steps.map((step) => (
                            <StepRow
                              key={step.key}
                              step={step}
                              done={done.has(step.key)}
                              isNext={step.key === nextKey}
                              userGoals={goals}
                              onToggle={() => onToggle(phase, step.key)}
                            />
                          ))}
                        </View>
                      </Card>
                    </Reveal>
                  </TourTarget>
                </Leave>
              );
            })}
          </>
        )}

        <Text style={styles.disclaimer}>
          Nach bestem Wissen (Stand 2026) – keine Rechts- oder Steuerberatung.
        </Text>
      </Screen>

      {celebration && <Celebration message={celebration} onDone={clearCelebration} />}
      {ready && <ReadyOverlay steps={total} onStart={start} onLater={() => setReady(false)} />}
      {analysis && (
        <AnalysisOverlay
          phase={analysis}
          onClose={closeAnalysis}
          growth
          error={growthError ?? undefined}
          onRetry={canRetry ? () => showAnalysis(createGrowth()) : undefined}
        />
      )}
    </View>
  );
}

/**
 * Karte des alten Fahrplans: verschwindet beim Start nacheinander – nach oben, kleiner, blasser.
 */
function Leave({ index, leaving, children }: { index: number; leaving: boolean; children: ReactNode }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(leaving ? withDelay(index * 70, withTiming(1, { duration: 420, easing: Easing.in(Easing.cubic) })) : 0);
  }, [index, leaving, p]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - p.get(),
    transform: [{ translateY: -28 * p.get() }, { scale: 1 - 0.06 * p.get() }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { gap: Spacing.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  titleText: { flexShrink: 1 },
  title: { color: Colors.text, fontSize: 34, fontWeight: '700', letterSpacing: -0.7, lineHeight: 42 },
  subtitle: { color: Colors.textMuted, fontSize: 16, lineHeight: 23 },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  progressNumber: { color: Colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -1 },
  progressTotal: { color: Colors.textFaint, fontSize: 20, fontWeight: '600' },
  progressPercent: { color: Colors.textMuted, fontSize: 15, fontWeight: '600' },
  progressText: { color: Colors.textMuted, fontSize: 14.5 },
  cardRecommended: { borderColor: accentAlpha(0.3) },
  cardComplete: { opacity: 0.85 },
  phaseHead: { flexDirection: 'row', gap: Spacing.lg, alignItems: 'flex-start' },
  phaseIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: Colors.surfaceRaised,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phaseIconDone: { borderColor: Colors.accent, boxShadow: `0 0 24px ${Colors.accentSoft}` },
  phaseEmoji: { fontSize: 22 },
  phaseTexts: { flex: 1, gap: 4 },
  phaseTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  phaseTitle: { color: Colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.3 },
  phaseDescription: { color: Colors.textMuted, fontSize: 14, lineHeight: 20 },
  phaseCount: { color: Colors.textFaint, fontSize: 14, fontWeight: '600', paddingTop: 2 },
  pill: { borderRadius: 999, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { color: Colors.accent, fontSize: 11.5, fontWeight: '600' },
  pillLight: { borderRadius: 999, backgroundColor: Colors.accent, paddingHorizontal: 8, paddingVertical: 2 },
  pillLightText: { color: Colors.onAccent, fontSize: 11.5, fontWeight: '700' },
  steps: { gap: 2, marginHorizontal: -Spacing.md },
  disclaimer: { color: Colors.textFaint, fontSize: 12.5, textAlign: 'center', marginTop: Spacing.md },
  readyCard: {
    borderColor: accentAlpha(0.45),
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.lg,
    boxShadow: `0 0 40px ${accentAlpha(0.18)}`,
  },
  readyEmoji: { fontSize: 40 },
  readyTexts: { flex: 1, minWidth: 220, gap: 4 },
  readyTitle: { color: Colors.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.3, lineHeight: 24 },
  readySub: { color: Colors.textMuted, fontSize: 14, lineHeight: 20 },
  readyButton: {
    backgroundColor: Colors.accent,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 26,
    boxShadow: `0 8px 30px ${Colors.accentGlow}`,
  },
  readyButtonText: { color: Colors.onAccent, fontSize: 16, fontWeight: '800' },
  pressed: { transform: [{ scale: 0.97 }] },
  workingCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  workingText: { flex: 1, color: Colors.textMuted, fontSize: 14.5, lineHeight: 21 },
  switchLink: { alignSelf: 'center', padding: Spacing.sm },
  backLink: { alignSelf: 'flex-start', paddingVertical: Spacing.xs },
  switchText: { color: Colors.textMuted, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
});
