import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { ArrowRight, TrendingDown, TrendingUp } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useCountUp } from '@/components/motion/count-up';
import { burstMoney } from '@/components/motion/money-burst';
import { Card } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { Colors, Spacing } from '@/constants/theme';
import { useCrm } from '@/features/crm/crm-provider';
import { formatEuro } from '@/features/crm/order-logic';
import { useDocuments } from '@/features/documents/documents-provider';
import { useFinance } from '@/features/finance/finance-provider';
import { monthLabel, monthKey, profitExpenses } from '@/features/finance/finance-logic';

import { allTimeIncome, celebrationDone, moneyNumbers, profitTrend, useCelebration, type MoneyNumbers, type MoneyRange } from './money';
import { celebrateIncome } from './money-celebration';
import { ProfitChart } from './profit-chart';

const ZERO: MoneyNumbers = { income: 0, expenses: 0, profit: 0 };

/** Gewählter Zeitraum (Monat/Gesamt) – pro Gerät gemerkt */
const RANGE_KEY = 'nexora.money-range';
let savedRange: MoneyRange = 'month';
const rangeLoaded = AsyncStorage.getItem(RANGE_KEY)
  .then((v) => {
    if (v === 'month' || v === 'total') savedRange = v;
    return savedRange;
  })
  .catch(() => savedRange);

/** Gibt es schon Zahlen? Erst dann erscheint die Karte. */
export function useHasMoney(): boolean {
  const { orders } = useCrm();
  const { expenses } = useFinance();
  return allTimeIncome(orders) > 0 || expenses.length > 0 || orders.some((o) => Number(o.expenses ?? 0) > 0);
}

/**
 * Startseite: Gewinn groß, daneben Einnahmen und Ausgaben klein – für den laufenden
 * Monat oder insgesamt (Umschalter oben), darunter der Gewinn der letzten Monate
 * (profit-chart.tsx). Erscheint ab den ersten Einnahmen oder Ausgaben.
 * Beim Öffnen der Startseite zählen die Zahlen von 0 hoch; beim App-Start fliegen dazu
 * Geldscheine, bei einer neuen Einnahme kommt einmal die große Show (money-celebration.tsx).
 */
export function MoneyCard({ style }: { style?: StyleProp<ViewStyle> }) {
  const { orders } = useCrm();
  const { expenses: allExpenses } = useFinance();
  const { seller } = useDocuments();
  // wie in Finanzen: bei Regelbesteuerung Ausgaben ohne Vorsteuer
  const expenses = profitExpenses(allExpenses, seller.small_business);
  const [range, setRange] = useState<MoneyRange>(savedRange);
  useEffect(() => {
    let alive = true;
    void rangeLoaded.then((r) => alive && setRange(r));
    return () => {
      alive = false;
    };
  }, []);
  const numbers = moneyNumbers(range, orders, expenses);
  // Gewinn der letzten Monate für das kleine Diagramm unter dem Gewinn
  const trend = profitTrend(orders, expenses);
  const hasAny = useHasMoney();

  const celebration = useCelebration();
  const [focused, setFocused] = useState(false);
  // Jedes Mal, wenn die Startseite erscheint, zählen die Zahlen von 0 hoch
  const [replay, setReplay] = useState({ n: 1, from: ZERO });
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      setReplay((r) => ({ n: r.n + 1, from: ZERO }));
      return () => setFocused(false);
    }, []),
  );

  // aktueller Stand für die Feier (ohne sie bei jeder Zahl neu zu starten)
  const latest = useRef({ range, numbers });
  useEffect(() => {
    latest.current = { range, numbers };
  });

  useEffect(() => {
    if (!focused || !celebration) return;
    // kurz warten, bis die Seite eingeblendet ist
    const t = setTimeout(() => {
      // celebration.from sind Monatszahlen – bei "Gesamt" vom Stand vor der Einnahme hochzählen
      const { range: r, numbers: n } = latest.current;
      const from =
        r === 'total' && celebration.reason === 'income'
          ? { income: n.income - celebration.amount, expenses: n.expenses, profit: n.profit - celebration.amount }
          : celebration.from;
      setReplay((p) => ({ n: p.n + 1, from }));
      // App-Start: Scheine fliegen. Neue Einnahme: die große Show mit Betrag und Luna
      if (celebration.reason === 'income') celebrateIncome(celebration.amount);
      else burstMoney(22);
      celebrationDone(celebration.id);
    }, 450);
    return () => clearTimeout(t);
  }, [focused, celebration]);

  const profit = useCountUp(numbers.profit, { from: replay.from.profit, replay: replay.n, duration: 1600 });
  const income = useCountUp(numbers.income, { from: replay.from.income, replay: replay.n, duration: 1400 });
  const spent = useCountUp(numbers.expenses, { from: replay.from.expenses, replay: replay.n, duration: 1200 });

  const changeRange = (next: MoneyRange) => {
    if (next === range) return;
    // von den bisher gezeigten Zahlen zu den neuen zählen
    setReplay((r) => ({ n: r.n + 1, from: numbers }));
    setRange(next);
    savedRange = next;
    void AsyncStorage.setItem(RANGE_KEY, next).catch(() => {});
  };

  if (!hasAny) return null;

  return (
    <Card style={style} onPress={() => router.navigate('/finanzen')} accessibilityLabel="Finanzen öffnen">
      <View style={styles.head}>
        <Text style={styles.eyebrow}>
          DEIN GELD · {range === 'total' ? 'GESAMT' : monthLabel(monthKey(new Date())).toUpperCase()}
        </Text>
        <View style={styles.headRight}>
          <View style={styles.rangeWrap}>
            <Segmented
              value={range}
              onChange={changeRange}
              options={[
                { value: 'month', label: 'Monat' },
                { value: 'total', label: 'Gesamt' },
              ]}
            />
          </View>
          <ArrowRight size={16} color={Colors.textMuted} />
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.main}>
          <Text style={styles.label}>Gewinn</Text>
          <Text
            style={[styles.profit, numbers.profit < 0 && styles.negative]}
            numberOfLines={1}
            adjustsFontSizeToFit
            testID="money-profit">
            {formatEuro(profit)}
          </Text>
        </View>
        <View style={styles.side}>
          <View style={styles.item}>
            <TrendingUp size={14} color={Colors.accent} />
            <View>
              <Text style={styles.labelSmall}>Einnahmen</Text>
              <Text style={styles.small} testID="money-income">
                {formatEuro(income)}
              </Text>
            </View>
          </View>
          <View style={styles.item}>
            <TrendingDown size={14} color={Colors.textMuted} />
            <View>
              <Text style={styles.labelSmall}>Ausgaben</Text>
              <Text style={[styles.small, styles.spent]} testID="money-expenses">
                {formatEuro(spent)}
              </Text>
            </View>
          </View>
        </View>
      </View>
      {trend.months.length >= 2 && <ProfitChart months={trend.months} mood={trend.mood} replay={replay.n} />}
      <Text style={styles.linkText}>Alle Zahlen in Finanzen</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rangeWrap: { width: 190 },
  eyebrow: { color: Colors.textFaint, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.2 },
  // Gewinn groß, direkt daneben Einnahmen und Ausgaben klein (wird es zu eng, rutschen die beiden darunter)
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: Spacing.xl, rowGap: Spacing.md },
  main: { gap: 2, flexShrink: 1, minWidth: 150 },
  side: { flexDirection: 'row', columnGap: Spacing.xl, rowGap: Spacing.sm, alignItems: 'flex-end', flexWrap: 'wrap', paddingBottom: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  label: { color: Colors.textMuted, fontSize: 13, fontWeight: '600' },
  labelSmall: { color: Colors.textFaint, fontSize: 12, fontWeight: '600' },
  profit: {
    color: Colors.accent,
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
  negative: { color: Colors.danger },
  small: { color: Colors.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  spent: { color: Colors.textMuted },
  linkText: { color: Colors.textMuted, fontSize: 13.5, fontWeight: '600' },
});
