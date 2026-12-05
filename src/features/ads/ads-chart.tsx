import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { Colors } from '@/constants/theme';

import { money } from './ads-logic';

const HEIGHT = 120;
const GAP = 2;
const BAR = '#3A3A40';

const dateLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'UTC' });

type Point = { day: string; costMicros: number; clicks: number; conversions: number };

/**
 * Ausgaben je Tag als Balken. Mit der Maus (Mac, Browser) oder per Tippen: Wert des Tages.
 * Der höchste Tag ist grün markiert.
 */
export function AdsChart({ points, currency }: { points: Point[]; currency: string | null }) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  if (!points.length) return null;
  const max = Math.max(...points.map((p) => p.costMicros));
  const top = points.findIndex((p) => p.costMicros === max && max > 0);
  const slot = width / points.length;
  const barWidth = Math.max(1, slot - GAP);
  const pick = (x: number) => {
    if (!width) return;
    setActive(Math.min(points.length - 1, Math.max(0, Math.floor(x / slot))));
  };
  const shown = active !== null ? points[active] : null;
  const total = points.reduce((sum, p) => sum + p.costMicros, 0);

  return (
    <View
      style={styles.wrap}
      accessibilityRole="image"
      accessibilityLabel={`Ausgaben vom ${dateLabel(points[0].day)} bis ${dateLabel(points[points.length - 1].day)}: zusammen ${money(total, currency)}`}>
      <Text style={styles.value}>
        {shown
          ? `${dateLabel(shown.day)}: ${money(shown.costMicros, currency)} · ${shown.clicks.toLocaleString('de-DE')} Klicks`
          : max > 0
            ? `Höchster Tag: ${dateLabel(points[top].day)} mit ${money(max, currency)}`
            : 'In diesem Zeitraum gab es keine Ausgaben.'}
      </Text>
      <View
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={styles.plot}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
        onResponderRelease={() => setActive(null)}
        // Maus/Stift (Mac, Browser)
        {...({
          onPointerMove: (e: { nativeEvent: { offsetX?: number; locationX?: number } }) =>
            pick(e.nativeEvent.offsetX ?? e.nativeEvent.locationX ?? 0),
          onPointerLeave: () => setActive(null),
        } as object)}>
        {width > 0 && (
          <Svg width={width} height={HEIGHT} pointerEvents="none">
            {points.map((p, i) => {
              const h = max > 0 ? Math.max(p.costMicros > 0 ? 2 : 0, (p.costMicros / max) * (HEIGHT - 4)) : 0;
              return (
                <Rect
                  key={p.day}
                  x={i * slot + GAP / 2}
                  y={HEIGHT - h}
                  width={barWidth}
                  height={h}
                  rx={Math.min(3, barWidth / 2)}
                  fill={i === active ? Colors.text : i === top ? Colors.accent : BAR}
                />
              );
            })}
          </Svg>
        )}
      </View>
      <View style={styles.axis} pointerEvents="none">
        <Text style={styles.axisText}>{dateLabel(points[0].day)}</Text>
        <Text style={styles.axisText}>{dateLabel(points[points.length - 1].day)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', gap: 6 },
  value: { color: Colors.textMuted, fontSize: 13 },
  plot: { width: '100%', height: HEIGHT, borderBottomWidth: 1, borderBottomColor: Colors.border },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisText: { color: Colors.textFaint, fontSize: 11.5 },
});
