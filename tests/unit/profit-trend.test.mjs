// Unit-Tests: kleines Gewinn-Diagramm auf der Startseite (Gewinn je Monat + Rekord/Plus). Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { profitTrend } from '../../src/features/dashboard/money.ts';

const today = new Date(2026, 11, 14); // 14.12.2026
const done = (price, day) => ({ price, completed: true, execution_at: `${day}T08:00:00Z` });

test('ohne Einnahmen und Ausgaben: kein Verlauf, keine Stimmung', () => {
  assert.deepEqual(profitTrend([], [], today), { months: [], mood: null });
});

test('leere Monate vor dem Start fehlen, Lücken danach zählen mit 0', () => {
  const t = profitTrend([done(100, '2026-10-05'), done(300, '2026-12-02')], [], today);
  assert.deepEqual(t.months, [
    { month: '2026-10', profit: 100 },
    { month: '2026-11', profit: 0 },
    { month: '2026-12', profit: 300 },
  ]);
});

test('höchstens die letzten 6 Monate, Zukunft zählt nicht', () => {
  const orders = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map(
    (m) => done(10, `${m}-03`),
  );
  orders.push(done(999, '2027-01-10'));
  const t = profitTrend(orders, [], today);
  assert.deepEqual(
    t.months.map((m) => m.month),
    ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
  );
});

test('Ausgaben ziehen ab, Minus-Monate bleiben im Verlauf', () => {
  const t = profitTrend([done(100, '2026-11-05')], [{ amount: 250, spent_on: '2026-11-20', repeat: 'once', ends_on: null }], today);
  assert.deepEqual(t.months, [{ month: '2026-11', profit: -150 }, { month: '2026-12', profit: 0 }]);
  assert.equal(t.mood, null);
});

test('Rekord: bester Monat seit Beginn – auch gegen Monate vor dem 6-Monats-Fenster', () => {
  const base = [done(100, '2026-09-01'), done(200, '2026-10-01'), done(150, '2026-11-01')];
  assert.deepEqual(profitTrend([...base, done(250, '2026-12-01')], [], today).mood, { kind: 'record' });
  // Mai war besser (außerhalb des Fensters) -> kein Rekord, aber mehr als im Vormonat
  const old = [done(900, '2026-05-01'), ...base, done(250, '2026-12-01')];
  assert.deepEqual(profitTrend(old, [], today).mood, { kind: 'up', percent: 67 });
});

test('erst ab dem dritten Monat ist ein Rekord ein Rekord', () => {
  const t = profitTrend([done(100, '2026-11-01'), done(200, '2026-12-01')], [], today);
  assert.deepEqual(t.mood, { kind: 'up', percent: 100 });
});

test('Plus nach einem Monat ohne Gewinn: ohne Prozent', () => {
  const t = profitTrend(
    [done(500, '2026-09-01'), done(50, '2026-10-01'), done(80, '2026-12-01')],
    [{ amount: 100, spent_on: '2026-11-03', repeat: 'once', ends_on: null }],
    today,
  );
  assert.deepEqual(t.mood, { kind: 'up', percent: null });
});

test('weniger als im Vormonat oder kein Gewinn: keine Stimmung', () => {
  assert.equal(profitTrend([done(300, '2026-11-01'), done(200, '2026-12-01')], [], today).mood, null);
  assert.equal(profitTrend([done(300, '2026-11-01')], [], today).mood, null);
});
