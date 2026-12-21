import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TextField } from '@/components/auth/text-field';
import { AnimatedTitle, Reveal } from '@/components/motion/reveal';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { OptionCard } from '@/components/ui/option-card';
import { StepProgress } from '@/components/ui/step-progress';
import { TextLink } from '@/components/ui/text-link';
import { Colors, Spacing } from '@/constants/theme';
import { GlassBackdrop, glassSurface } from '@/components/ui/glass';
import { useCompanies } from '@/features/companies/company-provider';
import { launchDateLabel } from '@/features/launch/launch-logic';
import { useLaunch } from '@/features/launch/launch-provider';
import { type PayResult, startCheckout } from '@/features/plan/billing-api';
import { usePurchaseWatch, useRefreshOnReturn } from '@/features/plan/purchase-watch';
import { buyInStore, STORE_PLATFORM } from '@/features/plan/store-purchase';
import { teamAnswers, teamJoin } from '@/features/team/team-provider';
import { signOutHere } from '@/lib/device';
import { useAuth } from '@/providers/auth-provider';
import { useProfile } from '@/providers/profile-provider';

import { LunaBuddy } from './luna-buddy';
import {
  GOALS,
  INDUSTRIES,
  industryLabel,
  isTeamForm,
  legalFormInfo,
  legalFormLabel,
  MAX_GOALS,
  STAGES,
  stageLabel,
  type Goal,
  type Industry,
  type LegalForm,
  type Stage,
} from './options';
import { LegalFormInput } from './legal-form-input';
import { PlanStep, type ChosenPlan } from './plan-step';
import { PurchaseDone, PurchaseDoneBurst } from './purchase-done';
import { SuccessBurst } from './success-burst';

/**
 * Die Fragen, in dieser Reihenfolge. 'purchased' (nur bei Pro/Business) und 'done' sind Abschluss-Screens.
 * Gleich nach dem Namen kommt der Firmenname – dort kann man stattdessen mit einem Code einem
 * Business-Team beitreten und überspringt den Rest.
 */
const STEPS = ['name', 'business', 'stage', 'industry', 'legal', 'goals', 'plan', 'purchased', 'done'] as const;
type Step = (typeof STEPS)[number];
const QUESTION_COUNT = STEPS.length - 2;

/** Kurze Pause, bevor es nach einer Einfachauswahl automatisch weitergeht */
const AUTO_ADVANCE_MS = 420;

/** „Antworten ändern“ abbrechen: ohne Speichern zurück zu Profil → Deine Angaben */
const backToProfile = () => (router.canGoBack() ? router.back() : router.replace('/profil/angaben'));

/**
 * Onboarding nach der Registrierung: ein Screen pro Frage, mit animierten
 * Übergängen. Die Antworten landen in der Tabelle "profiles".
 */
export function OnboardingFlow() {
  const { user } = useAuth();
  const { profile, save } = useProfile();
  const companies = useCompanies();
  const { width } = useWindowDimensions();

  const [stepIndex, setStepIndex] = useState(0);
  const step: Step = STEPS[stepIndex];

  // Antworten (vorbelegt, falls das Onboarding wiederholt wird)
  const metaName = String(user?.user_metadata?.full_name ?? '').trim().split(/\s+/)[0] ?? '';
  const [name, setName] = useState(profile?.display_name ?? metaName);
  const [stage, setStage] = useState<Stage | null>(profile?.stage ?? null);
  const [business, setBusiness] = useState(profile?.business_name ?? '');
  const [industry, setIndustry] = useState<Industry | null>(profile?.industry ?? null);
  const [goals, setGoals] = useState<Goal[]>(profile?.goals ?? []);
  const [industryOther, setIndustryOther] = useState(profile?.industry_other ?? '');
  const [legal, setLegal] = useState<LegalForm | null>(profile?.legal_form ?? null);
  const [chosen, setChosen] = useState<ChosenPlan | null>(null);
  const [voucherMonths, setVoucherMonths] = useState<number>();
  /**
   * Bezahlen: Web-App/Mac-App über Stripe (Mac: eigenes Fenster, schließt sich nach der Zahlung),
   * Handy über App Store / Google Play. „Kauf abgeschlossen“ kommt erst, wenn wirklich bezahlt ist.
   */
  const watch = usePurchaseWatch();
  useRefreshOnReturn(watch.refresh);
  const [paying, setPaying] = useState<ChosenPlan | null>(null);
  const [payNote, setPayNote] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  // Onboarding schon einmal abgeschlossen (Profil → Antworten ändern)
  const [repeating] = useState(() => !!profile?.onboarding_completed_at);
  // Vorab-Zugang vor dem Start: kein Abo wählen – danach kommt die Warte-Seite
  const { status: launch, recheck: recheckLaunch } = useLaunch();
  const waiting = !!launch && !launch.open;
  const shortFlow = repeating || waiting;

  const [nameError, setNameError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Einem Business-Team beitreten (statt eigener Antworten)
  const [teamMode, setTeamMode] = useState(false);
  const [teamCode, setTeamCode] = useState('');
  const [teamError, setTeamError] = useState<string>();
  const [joining, setJoining] = useState(false);
  /** Name des Teams, sobald beigetreten (Abschluss-Screen) */
  const [teamName, setTeamName] = useState<string | null>(null);
  // Beitritt hat geklappt, nur das Speichern nicht: beim nächsten Versuch nicht noch einmal beitreten
  const joined = useRef<string | null>(null);
  // Firma des Teams, dem man gerade beigetreten ist (für team_answers, auch wenn die App sie noch nicht geöffnet hat)
  const joinedCompany = useRef<string | undefined>(undefined);

  // --- Übergang zwischen den Schritten: alter Inhalt gleitet raus, neuer blendet ein
  const leave = useSharedValue(0);
  const direction = useSharedValue(1);
  const busy = useRef(false);
  const autoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(autoTimer.current), []);

  const goTo = (next: number) => {
    if (busy.current || next < 0 || next >= STEPS.length) return;
    busy.current = true;
    direction.set(next > stepIndex ? 1 : -1);
    const switchStep = () => {
      setStepIndex(next);
      leave.set(0);
      busy.current = false;
    };
    leave.set(
      withTiming(1, { duration: 220, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) scheduleOnRN(switchStep);
      }),
    );
  };
  const next = () => goTo(stepIndex + 1);
  const back = () => goTo(stepIndex - 1);

  /** Nur beim Ändern der Antworten: abbrechen, nichts wird gespeichert (Antworten liegen bis „Speichern“ nur hier) */
  // nur einmal zurück – Doppelklick oder gehaltenes Escape soll nicht über „Deine Angaben“ hinaus zurückspringen
  const leaving = useRef(false);
  const cancelRepeat = () => {
    if (leaving.current) return;
    leaving.current = true;
    clearTimeout(autoTimer.current);
    backToProfile();
  };

  // Mac-App/Web: Escape bricht „Antworten ändern“ ab (dort gibt es weder Seitenleiste noch Zurück-Knopf)
  useEffect(() => {
    if (!repeating || step === 'done' || step === 'purchased' || saving) return;
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat || leaving.current) return;
      leaving.current = true;
      clearTimeout(autoTimer.current);
      backToProfile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [repeating, step, saving]);

  const leaveStyle = useAnimatedStyle(() => ({
    opacity: 1 - leave.get(),
    transform: [{ translateX: -28 * direction.get() * leave.get() }],
  }));

  const autoAdvance = () => {
    clearTimeout(autoTimer.current);
    autoTimer.current = setTimeout(next, AUTO_ADVANCE_MS);
  };

  // --- Aktionen pro Schritt
  const submitName = () => {
    if (name.trim().length < 2) {
      setNameError('Bitte gib deinen Namen ein.');
      return;
    }
    setNameError(undefined);
    next();
  };

  const toggleGoal = (key: Goal) => {
    setGoals((current) =>
      current.includes(key) ? current.filter((g) => g !== key) : current.length < MAX_GOALS ? [...current, key] : current,
    );
  };

  /** Abo gewählt bzw. Gutschein eingelöst: alles speichern, dann Kauf-Screen (Pro/Business) oder Abschluss */
  const finish = async (plan: ChosenPlan, months?: number, repeat = false) => {
    setChosen(plan);
    setSaving(true);
    setSaveError(null);
    const { error } = await save({
      display_name: name.trim(),
      stage,
      business_name: business.trim() || null,
      industry,
      industry_other: industry === 'other' ? industryOther.trim() || null : null,
      legal_form: legal,
      goals,
      chosen_plan: plan,
      onboarding_completed_at: profile?.onboarding_completed_at ?? new Date().toISOString(),
    });
    setSaving(false);
    if (error) {
      setSaveError(error);
      return;
    }
    setVoucherMonths(months);
    if (repeat || plan === 'free') goTo(STEPS.indexOf('done'));
    // Gutschein: schon freigeschaltet, nichts zu bezahlen
    else if (months) goTo(STEPS.indexOf('purchased'));
    else await pay(plan);
  };

  /** Echte Bezahlung (monatlich, wie auf den Karten angezeigt) */
  const pay = async (plan: Exclude<ChosenPlan, 'free'>) => {
    setPayNote(null);
    setPaying(plan);
    watch.expect('month');
    if (STORE_PLATFORM) {
      const r = await buyInStore(plan, 'month', user?.id ?? '');
      setPaying(null);
      if (r.ok) {
        watch.poll();
        goTo(STEPS.indexOf('purchased'));
        return;
      }
      watch.reset();
      if (r.error) setPayNote({ tone: 'error', text: r.error });
      else if (r.info) setPayNote({ tone: 'info', text: r.info });
      return;
    }
    const { error, result } = await startCheckout(plan, 'month');
    setPaying(null);
    if (error) {
      watch.reset();
      setPayNote({ tone: 'error', text: error });
      return;
    }
    afterPayWindow(result);
  };

  const afterPayWindow = (result: PayResult | undefined) => {
    if (result === 'ok') {
      // Stripe hat die Zahlung bestätigt – das Abo kommt gleich per Webhook an
      watch.poll();
      goTo(STEPS.indexOf('purchased'));
    } else if (result === 'abbruch') {
      watch.reset();
      setPayNote({ tone: 'info', text: 'Bezahlung abgebrochen – es wurde nichts berechnet. Wähl ein Abo oder starte mit Gratis.' });
    } else if (result === 'closed' || result === 'portal') {
      watch.poll();
      setPayNote({ tone: 'info', text: 'Bezahlseite geschlossen. Falls du schon bezahlt hast, geht es gleich von selbst weiter.' });
    } else {
      // Web-App: Bezahlseite im neuen Tab – beim Zurückkommen lädt die App das Abo neu
      setPayNote({ tone: 'info', text: 'Die Bezahlseite ist in einem neuen Tab offen. Sobald du bezahlt hast, geht es hier von selbst weiter.' });
    }
  };

  // Zahlung ist angekommen (z. B. nach dem Zurückkommen aus dem Browser-Tab) → „Kauf abgeschlossen“
  const paidPlan = watch.paid?.plan;
  useEffect(() => {
    if (paidPlan && step === 'plan') goTo(STEPS.indexOf('purchased'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- goTo ist bei jedem Rendern neu, wichtig sind nur Zahlung und Schritt
  }, [paidPlan, step]);

  /**
   * Mit Code einem Team beitreten: übrige Fragen und Abo entfallen (es gilt das Business des
   * Inhabers). Firmenname, Phase, Branche usw. kommen vom Inhaber, damit alle dasselbe sehen.
   */
  const joinTeam = async () => {
    if (joining) return;
    setJoining(true);
    setTeamError(undefined);
    if (joined.current === null) {
      const r = await teamJoin(teamCode);
      if (r.error) {
        setJoining(false);
        setTeamError(r.error);
        return;
      }
      joined.current = r.ownerName ?? '';
      joinedCompany.current = r.companyId;
      // die Firma des Teams öffnen (mehrere Firmen pro Konto)
      await companies.reload(r.companyId);
    }
    // ausdrücklich diese Firma fragen – reload kann zurückkehren, bevor sie offen ist
    const answers = await teamAnswers(joinedCompany.current);
    const { error } = await save({
      display_name: name.trim(),
      business_name: answers?.business_name ?? null,
      stage: answers?.stage ?? null,
      industry: answers?.industry ?? null,
      industry_other: answers?.industry_other ?? null,
      legal_form: answers?.legal_form ?? null,
      goals: answers?.goals ?? [],
      onboarding_completed_at: profile?.onboarding_completed_at ?? new Date().toISOString(),
    });
    setJoining(false);
    if (error) {
      setTeamError(error);
      return;
    }
    // Team eines offenen Kontos: dann ist die App auch vor dem Start offen
    void recheckLaunch();
    // für die Übersicht auf dem Abschluss-Screen
    setBusiness(answers?.business_name ?? '');
    setStage(answers?.stage ?? null);
    setIndustry(answers?.industry ?? null);
    setIndustryOther(answers?.industry_other ?? '');
    setLegal(answers?.legal_form ?? null);
    setGoals(answers?.goals ?? []);
    setTeamName(joined.current || answers?.business_name || 'deinem Team');
    goTo(STEPS.indexOf('done'));
  };

  // --- Was Luna gerade sagt (reagiert auf jede Eingabe)
  const typedName = name.trim().split(/\s+/)[0];
  const luna = lunaLine(step, {
    name: typedName,
    stage,
    business: business.trim(),
    industry,
    industryOther: industryOther.trim(),
    legal,
    goals,
    team: teamMode,
  });

  const firstName = name.trim().split(/\s+/)[0];
  const twoColumns = width >= 640;

  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={[styles.column, step === 'industry' && twoColumns && styles.columnWide]}>
            {step !== 'done' && step !== 'purchased' && (
              <View style={styles.topBar}>
                <StepProgress steps={shortFlow ? QUESTION_COUNT - 1 : QUESTION_COUNT} current={stepIndex} />
                <View style={styles.topRow}>
                  <Text style={styles.stepLabel}>
                    Schritt {stepIndex + 1} von {shortFlow ? QUESTION_COUNT - 1 : QUESTION_COUNT}
                  </Text>
                  {stepIndex > 0 ? (
                    <TextLink label="← Zurück" onPress={back} />
                  ) : repeating ? (
                    <TextLink label="Abbrechen" onPress={cancelRepeat} disabled={saving} />
                  ) : (
                    <TextLink label="Abmelden" onPress={() => void signOutHere()} />
                  )}
                </View>
              </View>
            )}

            {/* Luna bleibt über alle Schritte stehen und reagiert auf die Antworten */}
            {step !== 'purchased' && step !== 'done' && <LunaBuddy message={luna.text} mood={luna.mood} compact={step === 'plan'} />}

            {/* key = Schritt: bei jedem Wechsel spielen die Einblend-Effekte neu ab */}
            <Animated.View key={step} style={[styles.stepBody, leaveStyle]}>
              {step === 'name' && (
                <StepLayout title="Wie dürfen wir dich nennen?" subtitle="So sprechen wir dich in Lunaxora an.">
                  <Reveal delay={420}>
                    <TextField
                      label="Dein Vorname"
                      value={name}
                      onChangeText={(v) => {
                        setName(v);
                        if (nameError) setNameError(undefined);
                      }}
                      error={nameError}
                      placeholder="z. B. Lena"
                      autoFocus
                      autoComplete="given-name"
                      textContentType="givenName"
                      autoCapitalize="words"
                      returnKeyType="next"
                      onSubmitEditing={submitName}
                      maxLength={80}
                    />
                  </Reveal>
                  <Reveal delay={520}>
                    <Button label="Weiter" onPress={submitName} />
                  </Reveal>
                </StepLayout>
              )}

              {step === 'stage' && (
                <StepLayout eyebrow={`Hallo ${firstName} 👋`} title="Wo stehst du gerade?" subtitle="Damit wir dich genau da abholen, wo du bist.">
                  <View style={styles.options}>
                    {STAGES.map((s, i) => (
                      <Reveal key={s.key} delay={380 + i * 70}>
                        <OptionCard
                          emoji={s.emoji}
                          title={s.title}
                          description={s.description}
                          selected={stage === s.key}
                          onPress={() => {
                            setStage(s.key);
                            autoAdvance();
                          }}
                        />
                      </Reveal>
                    ))}
                  </View>
                </StepLayout>
              )}

              {step === 'business' && (
                <StepLayout
                  title={teamMode ? 'Welchem Team trittst du bei?' : 'Wie heißt dein Business?'}
                  subtitle={
                    teamMode
                      ? 'Gib den Einladungscode ein, den du aus deinem Team bekommen hast.'
                      : 'Noch kein Name? Kannst du jederzeit ergänzen.'
                  }>
                  {!teamMode && (
                    <>
                      <Reveal delay={420}>
                        <TextField
                          label="Name deines Business"
                          value={business}
                          onChangeText={setBusiness}
                          placeholder="z. B. Lena Design Studio"
                          autoFocus
                          autoCapitalize="words"
                          returnKeyType="next"
                          onSubmitEditing={next}
                          maxLength={120}
                        />
                      </Reveal>
                      <Reveal delay={520}>
                        <Button
                          label={business.trim() ? 'Weiter' : 'Überspringen'}
                          variant={business.trim() ? 'primary' : 'secondary'}
                          onPress={next}
                        />
                      </Reveal>
                    </>
                  )}
                  {/* Antworten ändern (Profil): kein Team-Beitritt hier, das geht unter Profil → Team */}
                  {!repeating && (
                    <Reveal delay={teamMode ? 0 : 640}>
                      <OptionCard
                        emoji="🤝"
                        title="Ich trete einem Team bei"
                        description="Du hast einen Einladungscode? Dann überspringst du die restlichen Fragen und siehst alles, was dein Team sieht."
                        selected={teamMode}
                        onPress={() => {
                          setTeamMode((on) => !on);
                          setTeamError(undefined);
                        }}
                      />
                    </Reveal>
                  )}
                  {teamMode && (
                    <Reveal distance={10}>
                      <View style={styles.otherBox}>
                        <TextField
                          label="Einladungscode"
                          value={teamCode}
                          onChangeText={(v) => {
                            setTeamCode(v.toUpperCase());
                            if (teamError) setTeamError(undefined);
                          }}
                          error={teamError}
                          placeholder="z. B. 7K2P9QXAM4HT"
                          autoFocus
                          autoCapitalize="characters"
                          autoCorrect={false}
                          returnKeyType="go"
                          onSubmitEditing={() => teamCode.trim().length >= 6 && void joinTeam()}
                          maxLength={20}
                        />
                        <Button
                          label="Team beitreten"
                          loading={joining}
                          disabled={teamCode.trim().length < 6}
                          onPress={() => void joinTeam()}
                        />
                      </View>
                    </Reveal>
                  )}
                </StepLayout>
              )}

              {step === 'industry' && (
                <StepLayout title="In welcher Branche bist du unterwegs?" subtitle="Wähle, was am besten passt.">
                  <View style={[styles.options, twoColumns && styles.grid]}>
                    {INDUSTRIES.map((s, i) => (
                      <Reveal key={s.key} delay={360 + i * 55} style={twoColumns ? styles.gridItem : undefined}>
                        <OptionCard
                          compact
                          emoji={s.emoji}
                          title={s.title}
                          selected={industry === s.key}
                          onPress={() => {
                            setIndustry(s.key);
                            // „Etwas anderes“: erst eintragen lassen, dann weiter
                            if (s.key === 'other') clearTimeout(autoTimer.current);
                            else autoAdvance();
                          }}
                        />
                      </Reveal>
                    ))}
                  </View>
                  {industry === 'other' && (
                    <Reveal distance={10}>
                      <View style={styles.otherBox}>
                        <TextField
                          label="Deine Branche"
                          value={industryOther}
                          onChangeText={setIndustryOther}
                          placeholder="z. B. Hundefriseur, Fotografie, Nachhilfe"
                          autoFocus
                          autoCapitalize="sentences"
                          returnKeyType="next"
                          onSubmitEditing={next}
                          maxLength={80}
                        />
                        <Button
                          label={industryOther.trim() ? 'Weiter' : 'Überspringen'}
                          variant={industryOther.trim() ? 'primary' : 'secondary'}
                          onPress={next}
                        />
                      </View>
                    </Reveal>
                  )}
                </StepLayout>
              )}

              {step === 'legal' && (
                <StepLayout
                  title="Welche Rechtsform hat dein Business?"
                  subtitle="Wichtig für Steuern und Rechnungen. Änderbar unter Firma.">
                  <Reveal delay={360}>
                    <LegalFormInput
                      value={legal}
                      autoOpen={!legal}
                      onChange={(key) => {
                        setLegal(key);
                        autoAdvance();
                      }}
                    />
                  </Reveal>
                </StepLayout>
              )}

              {step === 'goals' && (
                <StepLayout title="Was ist dir gerade am wichtigsten?" subtitle={`Wähle bis zu ${MAX_GOALS} Punkte – darauf richten wir deinen Fahrplan aus.`}>
                  <View style={styles.options}>
                    {GOALS.map((g, i) => (
                      <Reveal key={g.key} delay={360 + i * 55}>
                        <OptionCard
                          compact
                          multiple
                          emoji={g.emoji}
                          title={g.title}
                          selected={goals.includes(g.key)}
                          disabled={!goals.includes(g.key) && goals.length >= MAX_GOALS}
                          onPress={() => toggleGoal(g.key)}
                        />
                      </Reveal>
                    ))}
                  </View>
                  <Reveal delay={760}>
                    <Text style={styles.counter}>
                      {goals.length} von {MAX_GOALS} ausgewählt
                    </Text>
                  </Reveal>
                  {saveError && shortFlow && <Notice tone="error">{saveError}</Notice>}
                  <Reveal delay={820}>
                    {shortFlow ? (
                      // Antworten ändern (Profil) oder Vorab-Zugang: Abo nicht abfragen
                      <Button
                        label="Fertig"
                        loading={saving}
                        onPress={() =>
                          void (repeating ? finish(profile?.chosen_plan ?? 'free', undefined, true) : finish('free'))
                        }
                        disabled={goals.length === 0}
                      />
                    ) : (
                      <Button label="Weiter" onPress={next} disabled={goals.length === 0} />
                    )}
                  </Reveal>
                </StepLayout>
              )}

              {step === 'plan' && (
                <StepLayout title="Wähle dein Abo" subtitle="Du kannst jederzeit wechseln oder kündigen.">
                  {saveError && <Notice tone="error">{saveError}</Notice>}
                  {payNote && <Notice tone={payNote.tone}>{payNote.text}</Notice>}
                  <PlanStep
                    recommended={isTeamForm(legal) ? 'business' : 'pro'}
                    busy={saving ? chosen : paying}
                    onChoose={(p) => void finish(p)}
                    onVoucher={(months) => void finish('pro', months)}
                  />
                </StepLayout>
              )}

              {step === 'purchased' && chosen && chosen !== 'free' && (
                <PurchaseDone
                  plan={watch.paid?.plan ?? chosen}
                  voucherMonths={voucherMonths}
                  onContinue={() => goTo(STEPS.indexOf('done'))}
                />
              )}

              {step === 'done' && (
                <View style={styles.done}>
                  <SuccessBurst />
                  <AnimatedTitle
                    text={
                      teamName
                        ? `Willkommen im Team, ${firstName}!`
                        : waiting
                          ? `Du bist dabei, ${firstName}!`
                          : `Dein Lunaxora ist bereit, ${firstName}.`
                    }
                    style={styles.title}
                    delay={450}
                  />
                  <Reveal delay={800}>
                    <Text style={styles.subtitle}>
                      {teamName
                        ? `Du bist jetzt bei ${teamName} und siehst dasselbe wie alle im Team – Kunden, Aufträge, Umsatz und mehr.`
                        : waiting && launch?.launchAt
                          ? `Am ${launchDateLabel(launch.launchAt)} geht Lunaxora los. Luna kennt deine Firma dann schon.`
                          : 'Wir haben alles auf dich eingestellt.'}
                    </Text>
                  </Reveal>
                  <View style={styles.pills}>
                    {[
                      stage && `${STAGES.find((s) => s.key === stage)?.emoji} ${stageLabel(stage)}`,
                      industry && `${INDUSTRIES.find((s) => s.key === industry)?.emoji} ${industryLabel(industry, industryOther)}`,
                      legal && `${legalFormInfo(legal).emoji} ${legalFormLabel(legal)}`,
                      ...goals.map((g) => `${GOALS.find((x) => x.key === g)?.emoji} ${GOALS.find((x) => x.key === g)?.title}`),
                    ]
                      .filter(Boolean)
                      .map((label, i) => (
                        <Reveal key={String(label)} delay={950 + i * 80} distance={10}>
                          <View style={[styles.pill, glassSurface]}>
                            <GlassBackdrop radius={999} />
                            <Text style={styles.pillText}>{label}</Text>
                          </View>
                        </Reveal>
                      ))}
                  </View>
                  <Reveal delay={1350} style={styles.doneButton}>
                    <Button label={waiting && !teamName ? 'Weiter' : "Los geht's"} onPress={() => router.replace('/home')} />
                  </Reveal>
                </View>
              )}
            </Animated.View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {/* Geldscheine über den ganzen Bildschirm (nicht nur über den Kasten in der Mitte) */}
      {step === 'purchased' && chosen && chosen !== 'free' && <PurchaseDoneBurst />}
    </SafeAreaView>
  );
}

function StepLayout({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.step}>
      <View style={styles.header}>
        {!!eyebrow && (
          <Reveal delay={0} distance={8}>
            <Text style={styles.eyebrow}>{eyebrow}</Text>
          </Reveal>
        )}
        <AnimatedTitle text={title} style={styles.title} delay={eyebrow ? 120 : 0} />
        {!!subtitle && (
          <Reveal delay={260}>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </Reveal>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: Spacing.xl, paddingVertical: Spacing.xxxl },
  column: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: Spacing.xxl },
  columnWide: { maxWidth: 640 },
  topBar: { gap: Spacing.md },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepLabel: { color: Colors.textFaint, fontSize: 13, fontWeight: '500' },
  stepBody: { width: '100%' },
  step: { gap: Spacing.xl },
  header: { gap: Spacing.sm, alignItems: 'center', marginBottom: Spacing.sm },
  eyebrow: { color: Colors.textMuted, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  title: { color: Colors.text, fontSize: 30, fontWeight: '700', letterSpacing: -0.5, lineHeight: 38, textAlign: 'center' },
  subtitle: { color: Colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  options: { gap: Spacing.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  gridItem: { width: '48.8%' },
  counter: { color: Colors.textFaint, fontSize: 13, textAlign: 'center' },
  done: { alignItems: 'center', gap: Spacing.lg },
  pills: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.sm, maxWidth: 520 },
  pill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  pillText: { color: Colors.text, fontSize: 13, fontWeight: '500' },
  doneButton: { width: '100%', maxWidth: 320, marginTop: Spacing.lg },
  otherBox: { gap: Spacing.md, marginTop: Spacing.sm },
});

type LunaFacts = {
  name: string;
  stage: Stage | null;
  business: string;
  industry: Industry | null;
  industryOther: string;
  legal: LegalForm | null;
  goals: Goal[];
  /** „Ich trete einem Team bei“ gewählt */
  team: boolean;
};

const STAGE_REPLY: Record<Stage, string> = {
  idea: 'Eine Idee ist der beste Anfang! 💡 Ich zeig dir jeden Schritt.',
  started: 'Super, dann legen wir jetzt richtig los! 🚀',
  stuck: 'Kenn ich – da holen wir dich zusammen raus. 💪',
  growing: 'Stark! Dann sorgen wir für noch mehr Wachstum. 📈',
};

const INDUSTRY_REPLY: Record<Industry, string> = {
  craft_service: 'Handwerk hat goldenen Boden! 🛠️',
  ecommerce: 'Ein eigener Shop – richtig cool! 🛍️',
  creator: 'Content Creator? Dann wird Social Media dein Freund. 🎥',
  agency_freelance: 'Freelance – frei und flexibel! 💻',
  gastro: 'Mmh, Gastronomie! Ich hab schon Hunger. 🍽️',
  consulting: 'Beratung & Coaching – du hilfst anderen weiter. 🧠',
  other: 'Spannend! Was machst du genau?',
};

const LEGAL_REPLY: Partial<Record<LegalForm, string>> = {
  sole: 'Einzelunternehmen – du bist der Chef! 👑',
  freelance: 'Freiberufler – kein Gewerbe nötig, praktisch! ✍️',
  gbr: 'Zu mehreren? Mit Business arbeitet ihr bis zu fünft im selben Konto. 🤝',
  ug: 'Eine UG – ich achte auf die Pflichtangaben auf deinen Rechnungen. 🏢',
  gmbh: 'Eine GmbH – ganz offiziell! Ich denk an die Pflichtangaben. 🏛️',
  none: 'Kein Problem – im Fahrplan zeig ich dir, wie die Anmeldung geht. 🌱',
  ev: 'Ein Verein – schön, dass du was für andere machst! 🫶',
  foreign: 'Eine ausländische Firma – spannend! Die Pflichtangaben klärst du am besten mit der Steuerberatung. 🌍',
};

/** Was Luna zur gewählten Rechtsform sagt (seltene Formen: passend zur Gruppe) */
function legalReply(key: LegalForm): string {
  const own = LEGAL_REPLY[key];
  if (own) return own;
  const info = legalFormInfo(key);
  if (info.team) return `${info.short} – zu mehreren seid ihr mit Business im selben Konto. ${info.emoji}`;
  if (info.register?.required) return `${info.short} – ich achte auf die Pflichtangaben auf deinen Rechnungen. ${info.emoji}`;
  return `${info.short} – alles klar, merk ich mir! ${info.emoji}`;
}

/** Was Luna im Onboarding sagt – passend zu Schritt und Eingaben */
function lunaLine(step: Step, f: LunaFacts): { text: string; mood: 'idle' | 'happy' | 'listening' | 'thinking' } {
  switch (step) {
    case 'name':
      return f.name.length >= 2
        ? { text: `Hallo ${f.name}! Schön, dass du da bist. 👋`, mood: 'happy' }
        : { text: 'Hi, ich bin Luna! Ich helfe dir bei allem rund um dein Business. Wie heißt du?', mood: 'idle' };
    case 'stage':
      return f.stage ? { text: STAGE_REPLY[f.stage], mood: 'happy' } : { text: `Erzähl mal, ${f.name || 'du'} – wo stehst du gerade?`, mood: 'listening' };
    case 'business':
      if (f.team) return { text: 'Du hast einen Code von deinem Team? Gib ihn ein, dann bist du gleich drin! 🤝', mood: 'listening' };
      return f.business.length >= 2
        ? { text: `„${f.business}“ – klingt richtig gut! ✨`, mood: 'happy' }
        : { text: 'Wie heißt dein Business? Noch kein Name? Auch okay!', mood: 'listening' };
    case 'industry':
      if (f.industry === 'other' && f.industryOther.length >= 2) return { text: `${f.industryOther} – cool, merk ich mir! 📝`, mood: 'happy' };
      return f.industry ? { text: INDUSTRY_REPLY[f.industry], mood: f.industry === 'other' ? 'thinking' : 'happy' } : { text: 'In welcher Branche bist du unterwegs?', mood: 'listening' };
    case 'legal':
      return f.legal ? { text: legalReply(f.legal), mood: 'happy' } : { text: 'Noch kurz zur Rechtsform – keine Sorge, das kannst du später ändern.', mood: 'thinking' };
    case 'goals':
      if (f.goals.length === 0) return { text: 'Was ist dir am wichtigsten? Such dir bis zu drei Sachen aus.', mood: 'listening' };
      if (f.goals.length === 1) return { text: 'Gute Wahl! Noch was?', mood: 'happy' };
      if (f.goals.length === 2) return { text: 'Zwei Ziele – da bin ich voll dabei!', mood: 'happy' };
      return { text: 'Drei Ziele – ambitioniert! Ich mag das. 🔥', mood: 'happy' };
    case 'plan':
      return isTeamForm(f.legal)
        ? { text: `Für euch als ${legalFormInfo(f.legal).short} passt Business – da arbeitet ihr zu fünft im selben Konto.`, mood: 'happy' }
        : { text: 'Fast geschafft! Such dir dein Abo aus – du kannst jederzeit wechseln.', mood: 'happy' };
    default:
      return { text: `Ich freu mich auf dich, ${f.name || 'du'}! 💚`, mood: 'happy' };
  }
}
