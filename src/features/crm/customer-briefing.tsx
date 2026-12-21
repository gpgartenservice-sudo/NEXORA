import { router } from 'expo-router';
import { CircleCheck, Lightbulb, Sparkles, TriangleAlert } from 'lucide-react-native';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ActionChip } from '@/components/ui/action-chip';
import { Card } from '@/components/ui/card';
import { Colors, Radius, Spacing, accentAlpha } from '@/constants/theme';
import { useCalendarEvents } from '@/features/appointments/use-calendar-events';
import { useNexy } from '@/features/assistant/nexy-provider';
import { useDocuments } from '@/features/documents/documents-provider';
import { useFollowups } from '@/features/dunning/followups-provider';
import { useAccess } from '@/features/team/team-provider';
import { useNow } from '@/lib/use-today';

import { useCrm, type Customer } from './crm-provider';
import { buildBriefing, type BriefingLine, type CustomerNote } from './notes-logic';
import { recognizedRevenue } from './order-logic';

/** Was Luna gefragt wird, wenn man „Mit Luna vorbereiten“ tippt */
export function prepPrompt(name: string): string {
  return `Bereite mich auf mein nächstes Gespräch mit ${name} vor: Was ist wichtig, was sollte ich ansprechen und worauf soll ich achten?`;
}

/**
 * Briefing in der Kundenakte: alles Wichtige vor dem nächsten Gespräch –
 * ohne KI, aus den eigenen Daten. „Mit Luna vorbereiten“ geht tiefer.
 */
export function CustomerBriefing({ customer, notes }: { customer: Customer; notes: CustomerNote[] }) {
  const { orders } = useCrm();
  const { documents } = useDocuments();
  const { followups } = useFollowups();
  const events = useCalendarEvents();
  const access = useAccess();
  const { send } = useNexy();
  // erneuert sich beim Tageswechsel
  const now = useNow();
  const money = access.can('finanzen');
  const luna = access.can('luna', 'write');

  const briefing = useMemo(() => {
    const own = orders.filter((o) => o.customer_id === customer.id);
    return buildBriefing({
      customer,
      orders,
      documents,
      followups,
      events,
      notes,
      revenue: money ? own.reduce((sum, o) => sum + recognizedRevenue(o, now), 0) : null,
      now,
    });
  }, [customer, orders, documents, followups, events, notes, money, now]);

  const prepare = () => {
    void send(prepPrompt(customer.name));
    router.push('/assistent');
  };

  return (
    <Card>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text style={styles.eyebrow}>BRIEFING</Text>
          <Text style={styles.title}>
            {briefing.next ? `Vor dem Termin ${briefing.next.when}` : 'Alles Wichtige auf einen Blick'}
          </Text>
        </View>
        {luna && <ActionChip label="Mit Luna vorbereiten" icon={Sparkles} onPress={prepare} />}
      </View>

      {!!briefing.important && (
        <View style={styles.important}>
          <Text style={styles.importantLabel}>Wichtig zu wissen</Text>
          <Text style={styles.importantText}>{briefing.important}</Text>
        </View>
      )}

      <View style={styles.lines}>
        {briefing.lines.map((l) => (
          <Line key={l.key} line={l} />
        ))}
      </View>

      {briefing.tips.length > 0 && (
        <View style={styles.tips}>
          <View style={styles.tipsHead}>
            <Lightbulb size={14} color={Colors.accent} strokeWidth={2.2} />
            <Text style={styles.tipsLabel}>Gesprächstipps</Text>
          </View>
          {briefing.tips.map((t) => (
            <Text key={t} style={styles.tip}>
              • {t}
            </Text>
          ))}
        </View>
      )}
    </Card>
  );
}

function Line({ line }: { line: BriefingLine }) {
  return (
    <View style={styles.line}>
      <View style={styles.icon}>
        {line.tone === 'warn' ? (
          <TriangleAlert size={14} color={Colors.danger} strokeWidth={2.2} />
        ) : line.tone === 'good' ? (
          <CircleCheck size={14} color={Colors.accent} strokeWidth={2.2} />
        ) : (
          <View style={styles.dot} />
        )}
      </View>
      <Text style={[styles.lineText, line.tone === 'warn' && styles.warnText]}>{line.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: Spacing.md, flexWrap: 'wrap' },
  headText: { flex: 1, minWidth: 200, gap: 2 },
  eyebrow: { color: Colors.textFaint, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.2 },
  title: { color: Colors.text, fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  important: {
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: accentAlpha(0.35),
    backgroundColor: accentAlpha(0.08),
    padding: Spacing.md,
    gap: 4,
  },
  importantLabel: { color: Colors.accent, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  importantText: { color: Colors.text, fontSize: 15, lineHeight: 21 },
  lines: { gap: 8 },
  line: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  icon: { width: 16, height: 20, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.textFaint },
  lineText: { flex: 1, color: Colors.text, fontSize: 14.5, lineHeight: 20 },
  warnText: { color: Colors.danger },
  tips: { gap: 6, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.border },
  tipsHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tipsLabel: { color: Colors.textMuted, fontSize: 13, fontWeight: '700' },
  tip: { color: Colors.textMuted, fontSize: 14, lineHeight: 20 },
});
