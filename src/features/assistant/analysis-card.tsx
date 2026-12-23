import { ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius } from '@/constants/theme';

import { scoreColor } from './analysis-map';
import { analysisArea, formatScore, weakestAreas, type BusinessAnalysis } from './analysis-logic';

/** Unter Lunas Antwort im Chat: öffnet das Ergebnis der Unternehmens-Analyse */
export function AnalysisCard({ analysis, onPress }: { analysis: BusinessAnalysis; onPress: () => void }) {
  const weakest = weakestAreas(analysis, 1)[0];
  const scored = analysis.areas.filter((a) => a.score !== null).length;
  const line =
    weakest && (weakest.score ?? 10) <= 6
      ? `Am schwächsten: ${analysisArea(weakest.key).label} mit ${weakest.score} von 10`
      : `${scored} von ${analysis.areas.length} Bereichen bewertet`;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Analyse ansehen. Gesamt ${formatScore(analysis.overall)} von 10. ${line}`}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <Text style={[styles.number, { color: scoreColor(analysis.overall) }]}>{formatScore(analysis.overall)}</Text>
      <View style={styles.texts}>
        <Text style={styles.title}>Analyse ansehen</Text>
        <Text style={styles.line}>{line}</Text>
      </View>
      <ChevronRight size={18} color={Colors.textMuted} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#4A4A50',
  },
  pressed: { opacity: 0.7 },
  number: { color: Colors.text, fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  texts: { flex: 1, gap: 2 },
  title: { color: Colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  line: { color: Colors.textMuted, fontSize: 13, lineHeight: 18 },
});
