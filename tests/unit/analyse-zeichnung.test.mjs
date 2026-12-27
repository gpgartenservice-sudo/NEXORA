import assert from 'node:assert/strict';
import test from 'node:test';

import { SWATCHES, fineShade, strengthOpacity } from '../../src/features/design/design-logic.ts';
import { SCORE_COLORS, scoreTone } from '../../src/features/assistant/analysis-logic.ts';
import { DOT_GAP, LINE_AT, elapsedText, mapLayout, resultLine, scoreExtent, sourceLine } from '../../src/features/assistant/analysis-map-logic.ts';

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('Zeichnung: Bereiche überlappen sich nie und bleiben in der Fläche', () => {
  for (const width of [280, 335, 520, 695, 696, 760, 960, 1040])
    for (const height of [120, 420, 900])
      for (let n = 0; n <= 8; n++) {
        const m = mapLayout(n, width, height);
        assert.equal(m.areas.length, n);
        const root = { ...m.root };
        assert.ok(root.y >= 0, `${width}/${n}: Mitte ragt oben heraus`);
        m.areas.forEach((a, i) => {
          assert.ok(a.x >= 0 && a.x + a.w <= width, `${width}/${n}/${i} ragt seitlich heraus`);
          assert.ok(a.y >= 0 && a.y + a.h <= m.height + 1, `${width}/${n}/${i} ragt unten heraus`);
          assert.ok(a.w >= 190, `${width}: Bereich nur ${a.w} breit`);
          assert.ok(!overlap(a, root), `${width}/${n}/${i} liegt auf der Mitte`);
          for (const b of m.areas.slice(i + 1)) assert.ok(!overlap(a, b));
          assert.doesNotMatch(a.path, /NaN|undefined/);
        });
      }
});

test('Zeichnung: jede Verbindung endet genau an der Linie ihres Bereichs', () => {
  for (const width of [335, 900])
    for (const n of [2, 5, 7, 8]) {
      const m = mapLayout(n, width, 440);
      for (const a of m.areas) {
        const end = Number(a.path.split('H').at(-1));
        assert.equal(end, a.side === 'left' ? a.x + a.w : a.x);
        assert.ok(a.path.includes(` ${a.y + LINE_AT + 0.5}`), 'Höhe der Linie');
      }
    }
});

test('Zeichnung: breit auf zwei Seiten, am Handy an einem Stamm', () => {
  assert.equal(mapLayout(8, 335, 400).mode, 'tree');
  const m = mapLayout(7, 1040, 440);
  assert.deepEqual(m.areas.map((a) => a.side), ['right', 'right', 'right', 'right', 'left', 'left', 'left']);
});

test('Eingetragene Daten: Einzahl, Mehrzahl, nichts', () => {
  const counts = { customers: 1, orders: 0, invoices: 1234, expenses: 2, appointments: 3, todos: 1, posts: 0, campaigns: 1 };
  assert.equal(sourceLine('kunden', counts), '1 Kunde eingetragen');
  assert.equal(sourceLine('auftraege', counts), 'Keine Aufträge eingetragen');
  assert.equal(sourceLine('rechnungen', counts), '1.234 Rechnungen eingetragen');
  assert.equal(sourceLine('werbung', counts), '1 Kampagne eingetragen');
});

test('Laufzeit: Sekunden, ab einer Minute mit Minuten', () => {
  assert.equal(elapsedText(1), '1 Sekunde');
  assert.equal(elapsedText(59.9), '59 Sekunden');
  assert.equal(elapsedText(65), '1:05 Minuten');
});

test('Ohne Daten steht unter der Skala der erste Schritt statt zweimal „Keine Daten“', () => {
  const area = { score: null, headline: 'Noch keine Daten', steps: ['Leg deinen ersten Kunden an.'] };
  assert.equal(resultLine(area), 'Leg deinen ersten Kunden an.');
  assert.equal(resultLine({ ...area, steps: [] }), 'Noch keine Daten');
  assert.equal(resultLine({ ...area, score: 3, headline: 'Geld liegt herum' }), 'Geld liegt herum');
});

test('Farbiger Hintergrund: rote Zahlen, Text und Striche bleiben auf jeder Auswahlfarbe lesbar', () => {
  const lin = (c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const lum = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (const { hex, name } of SWATCHES)
    for (const strength of ['soft', 'medium', 'strong']) {
      const design = { base: 'color', strength, moving: false, icons: 'none' };
      const bg = rgb(hex).map((c) => c * strengthOpacity(strength) * (1 - fineShade(design)));
      // große, fette Schrift braucht 3:1, normaler Text 4,5:1
      for (const [tone, color] of Object.entries(SCORE_COLORS)) assert.ok(contrast(rgb(color), bg) >= 3, `${name} ${strength}: ${tone}`);
      assert.ok(contrast(bg.map((c) => 255 * 0.76 + c * 0.24), bg) >= 4.5, `${name} ${strength}: graue Schrift`);
      assert.ok(contrast(bg.map((c) => 255 * 0.48 + c * 0.52), bg) >= 3, `${name} ${strength}: Striche`);
    }
  assert.equal(fineShade({ base: 'classic', strength: 'strong', moving: false, icons: 'none' }), 0);
  assert.equal(fineShade({ base: 'color', strength: 'soft', moving: false, icons: 'none' }), 0);
});

test('Skala: ganze Punkte füllen genau ganze Felder, 5,7 ein angefangenes', () => {
  const width = 327; // zehn Felder à 30 px
  assert.equal(scoreExtent(null, width), 0);
  assert.equal(scoreExtent(10, width), width);
  assert.equal(scoreExtent(1, width), 30 + DOT_GAP);
  assert.equal(scoreExtent(7, width), 7 * (30 + DOT_GAP));
  assert.ok(Math.abs(scoreExtent(5.7, width) - (5 * (30 + DOT_GAP) + 21)) < 1e-9);
});

test('Ampel: die Gesamtnote zählt gerundet, wie sie auch gelesen wird', () => {
  assert.equal(scoreTone(4.4), 'bad');
  assert.equal(scoreTone(4.5), 'mid');
  assert.equal(scoreTone(6.4), 'mid');
  assert.equal(scoreTone(6.5), 'good');
});
