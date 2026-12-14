import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { Reveal } from '@/components/motion/reveal';
import { Card } from '@/components/ui/card';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Colors, Radius, Spacing, accentAlpha } from '@/constants/theme';
import { NexyAvatar } from '@/features/assistant/nexy-avatar';

import type { GrowthPhase, GrowthPlan } from './growth-logic';
import { StepRow } from './step-row';

type Props = {
  plan: GrowthPlan;
  done: Set<string>;
  onToggle: (phase: GrowthPhase, stepKey: string) => void;
  /** Luna neu analysieren lassen (ersetzt den Plan) */
  onRenew: () => void;
  renewing: boolean;
};

const NODE = 46;
/** Auf schmalen Handys: kleinere Stationen, damit die Schritte Platz haben */
const NODE_COMPACT = 34;

/**
 * Der Wachstums-Fahrplan als Zeitstrahl: oben Lunas Analyse mit Stärken und Hebeln, darunter
 * die Phasen als Stationen an einer Linie, die sich mit dem Fortschritt füllt.
 */
export function GrowthView({ plan, done, onToggle, onRenew, renewing }: Props) {
  const steps = plan.phases.flatMap((p) => p.steps);
  const doneCount = steps.filter((s) => done.has(s.key)).length;
  const total = steps.length;
  const nextKey = steps.find((s) => !done.has(s.key))?.key;
  const currentPhase = plan.phases.findIndex((p) => p.steps.some((s) => !done.has(s.key)));
  const [confirm, setConfirm] = useState(false);
  const compact = useWindowDimensions().width < 520;
  const node = compact ? NODE_COMPACT : NODE;
  const nodeSize = { width: node, height: node, borderRadius: node / 2 };

  return (
    <View style={styles.wrap}>
      <Reveal delay={150}>
        <Card style={styles.lunaCard}>
          <View style={styles.lunaHead}>
            <NexyAvatar size={46} mood="happy" />
            <View style={styles.lunaTexts}>
              <Text style={styles.eyebrow}>LUNAS ANALYSE</Text>
              <Text style={styles.analysis}>{plan.analysis}</Text>
            </View>
          </View>
          {(plan.strengths.length > 0 || plan.levers.length > 0) && (
            <View style={styles.tagGroups}>
              {plan.strengths.length > 0 && (
                <View style={styles.tagGroup}>
                  <Text style={styles.tagLabel}>Das läuft schon</Text>
                  <View style={styles.tags}>
                    {plan.strengths.map((t, i) => (
                      <Pop key={t} delay={500 + i * 90}>
                        <View style={styles.tag}>
                          <Text style={styles.tagText}>✓ {t}</Text>
                        </View>
                      </Pop>
                    ))}
                  </View>
                </View>
              )}
              {plan.levers.length > 0 && (
                <View style={styles.tagGroup}>
                  <Text style={styles.tagLabel}>Deine größten Hebel</Text>
                  <View style={styles.tags}>
                    {plan.levers.map((t, i) => (
                      <Pop key={t} delay={800 + i * 90}>
                        <View style={[styles.tag, styles.tagLever]}>
                          <Text style={[styles.tagText, styles.tagLeverText]}>⚡ {t}</Text>
                        </View>
                      </Pop>
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}
        </Card>
      </Reveal>

      <Reveal delay={260}>
        <Card>
          <View style={styles.progressHead}>
            <Text style={styles.progressNumber}>
              {doneCount}
              <Text style={styles.progressTotal}> / {total}</Text>
            </Text>
            <Text style={styles.progressPercent}>{total ? Math.round((doneCount / total) * 100) : 0} %</Text>
          </View>
          <ProgressBar value={total ? doneCount / total : 0} height={8} delay={500} />
          <Text style={styles.progressText}>
            {doneCount === 0
              ? 'Fang mit dem ersten Schritt an – Luna hat ihn genau für dich ausgesucht.'
              : doneCount === total
                ? 'Alles geschafft – du bist gewachsen! 🚀'
                : 'Du ziehst durch – weiter so!'}
          </Text>
        </Card>
      </Reveal>

      <View style={styles.timeline}>
        <TimelineLine node={node} phases={plan.phases.length} current={currentPhase < 0 ? plan.phases.length : currentPhase} />
        {plan.phases.map((phase, i) => {
          const phaseDone = phase.steps.filter((s) => done.has(s.key)).length;
          const complete = phaseDone === phase.steps.length;
          const now = i === currentPhase;
          return (
            <Reveal key={phase.key} delay={380 + i * 140} distance={24}>
              <View style={[styles.station, compact && styles.stationCompact]}>
                <View style={[styles.nodeCol, { width: node }]}>
                  <View style={[styles.node, nodeSize, complete && styles.nodeDone, now && styles.nodeNow]}>
                    <Text style={[styles.nodeEmoji, compact && styles.nodeEmojiCompact]}>{phase.emoji}</Text>
                  </View>
                </View>
                <Card style={[styles.phaseCard, compact && styles.phaseCardCompact, now && styles.phaseNow, complete && styles.phaseComplete]}>
                  <View style={styles.phaseTop}>
                    {!!phase.when && (
                      <View style={[styles.when, now && styles.whenNow]}>
                        <Text style={[styles.whenText, now && styles.whenTextNow]}>{phase.when}</Text>
                      </View>
                    )}
                    {now && <Text style={styles.nowLabel}>Jetzt dran</Text>}
                    {complete && <Text style={styles.doneLabel}>Geschafft ✓</Text>}
                    <Text style={styles.phaseCount}>
                      {phaseDone}/{phase.steps.length}
                    </Text>
                  </View>
                  <Text style={styles.phaseTitle}>{phase.title}</Text>
                  {!!phase.goal && <Text style={styles.phaseGoal}>🎯 {phase.goal}</Text>}
                  <ProgressBar value={phaseDone / phase.steps.length} height={3} delay={600 + i * 140} />
                  <View style={styles.steps}>
                    {phase.steps.map((step) => (
                      <StepRow
                        key={step.key}
                        step={step}
                        done={done.has(step.key)}
                        isNext={step.key === nextKey}
                        userGoals={[]}
                        onToggle={() => onToggle(phase, step.key)}
                      />
                    ))}
                  </View>
                </Card>
              </View>
            </Reveal>
          );
        })}
      </View>

      <View style={styles.renew}>
        {confirm ? (
          <>
            <Text style={styles.renewText}>Luna analysiert deine Firma neu und ersetzt diesen Fahrplan – deine Haken beginnen von vorn. Zählt wie eine Luna-Nachricht.</Text>
            <View style={styles.renewButtons}>
              <Pressable
                onPress={() => {
                  setConfirm(false);
                  onRenew();
                }}
                disabled={renewing}
                accessibilityRole="button"
                style={[styles.renewButton, styles.renewPrimary]}>
                <Text style={styles.renewPrimaryText}>Ja, neu erstellen</Text>
              </Pressable>
              <Pressable onPress={() => setConfirm(false)} accessibilityRole="button" style={styles.renewButton}>
                <Text style={styles.renewLink}>Abbrechen</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <Pressable onPress={() => setConfirm(true)} disabled={renewing} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.renewLink}>{doneCount === total ? '✨ Nächsten Fahrplan von Luna erstellen' : 'Luna neu analysieren lassen'}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** Linie hinter den Stationen: zeichnet sich von oben ein, gefüllt bis zur aktuellen Phase */
function TimelineLine({ node, phases, current }: { node: number; phases: number; current: number }) {
  const reduce = useReducedMotion();
  const draw = useSharedValue(reduce ? 1 : 0);
  const fill = useSharedValue(0);
  const share = phases > 1 ? Math.min(1, current / (phases - 1)) : 1;
  useEffect(() => {
    if (!reduce) draw.set(withDelay(350, withTiming(1, { duration: 900 + phases * 120, easing: Easing.out(Easing.cubic) })));
  }, [draw, phases, reduce]);
  useEffect(() => {
    fill.set(reduce ? share : withDelay(900, withTiming(share, { duration: 900, easing: Easing.out(Easing.cubic) })));
  }, [fill, share, reduce]);
  const base = useAnimatedStyle(() => ({ transform: [{ scaleY: draw.get() }] }));
  const lit = useAnimatedStyle(() => ({ height: `${Math.min(draw.get(), fill.get()) * 100}%` }));
  return (
    <View pointerEvents="none" style={[styles.line, { left: node / 2 - 1.5, top: node / 2 }]}>
      <Animated.View style={[styles.lineBase, base]} />
      <Animated.View style={[styles.lineLit, lit]} />
    </View>
  );
}

/** Kleines Hereinploppen (Stärken, Hebel) */
function Pop({ children, delay }: { children: ReactNode; delay: number }) {
  const reduce = useReducedMotion();
  const p = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (!reduce) p.set(withDelay(delay, withTiming(1, { duration: 420, easing: Easing.out(Easing.back(2)) })));
  }, [delay, p, reduce]);
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, p.get()), transform: [{ scale: 0.6 + 0.4 * p.get() }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.lg },
  lunaCard: { borderColor: accentAlpha(0.3), gap: Spacing.lg },
  lunaHead: { flexDirection: 'row', gap: Spacing.lg, alignItems: 'flex-start' },
  lunaTexts: { flex: 1, gap: 6 },
  eyebrow: { color: Colors.accent, fontSize: 11.5, fontWeight: '800', letterSpacing: 1.4 },
  analysis: { color: Colors.text, fontSize: 15.5, lineHeight: 23 },
  tagGroups: { gap: Spacing.md },
  tagGroup: { gap: 6 },
  tagLabel: { color: Colors.textFaint, fontSize: 12, fontWeight: '700' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  tag: { borderRadius: 999, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 10, paddingVertical: 5 },
  tagText: { color: Colors.text, fontSize: 13, fontWeight: '600' },
  tagLever: { borderColor: accentAlpha(0.45), backgroundColor: accentAlpha(0.1) },
  tagLeverText: { color: Colors.accent },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  progressNumber: { color: Colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -1 },
  progressTotal: { color: Colors.textFaint, fontSize: 20, fontWeight: '600' },
  progressPercent: { color: Colors.textMuted, fontSize: 15, fontWeight: '600' },
  progressText: { color: Colors.textMuted, fontSize: 14.5 },
  timeline: { gap: Spacing.lg },
  line: { position: 'absolute', bottom: NODE, width: 3 },
  lineBase: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 2, backgroundColor: Colors.border, transformOrigin: 'top' },
  lineLit: { position: 'absolute', top: 0, left: 0, right: 0, borderRadius: 2, backgroundColor: Colors.accent, boxShadow: `0 0 12px ${Colors.accentGlow}` },
  station: { flexDirection: 'row', gap: Spacing.md, alignItems: 'flex-start' },
  stationCompact: { gap: Spacing.sm },
  nodeCol: { alignItems: 'center', paddingTop: Spacing.lg },
  node: {
    backgroundColor: Colors.surfaceRaised,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeDone: { borderColor: Colors.accent, backgroundColor: accentAlpha(0.15) },
  nodeNow: { borderColor: Colors.accent, boxShadow: `0 0 24px ${Colors.accentGlow}` },
  nodeEmoji: { fontSize: 20 },
  nodeEmojiCompact: { fontSize: 16 },
  phaseCard: { flex: 1, gap: Spacing.sm },
  phaseCardCompact: { padding: Spacing.lg },
  phaseNow: { borderColor: accentAlpha(0.35) },
  phaseComplete: { opacity: 0.85 },
  phaseTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  when: { borderRadius: 999, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 8, paddingVertical: 2 },
  whenNow: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  whenText: { color: Colors.textMuted, fontSize: 11.5, fontWeight: '700' },
  whenTextNow: { color: Colors.onAccent },
  nowLabel: { color: Colors.accent, fontSize: 12, fontWeight: '700' },
  doneLabel: { color: Colors.accent, fontSize: 12, fontWeight: '700' },
  phaseCount: { color: Colors.textFaint, fontSize: 13, fontWeight: '600', marginLeft: 'auto' },
  phaseTitle: { color: Colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.3 },
  phaseGoal: { color: Colors.textMuted, fontSize: 14, lineHeight: 20 },
  steps: { gap: 2, marginHorizontal: -Spacing.md },
  renew: { alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.sm },
  renewText: { color: Colors.textMuted, fontSize: 13.5, lineHeight: 19, textAlign: 'center', maxWidth: 440 },
  renewButtons: { flexDirection: 'row', gap: Spacing.md, alignItems: 'center' },
  renewButton: { borderRadius: Radius.md, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm },
  renewPrimary: { backgroundColor: Colors.accent },
  renewPrimaryText: { color: Colors.onAccent, fontSize: 14, fontWeight: '700' },
  renewLink: { color: Colors.textMuted, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
});
