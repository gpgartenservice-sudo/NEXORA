// Unit-Tests: „heute“ erneuert sich beim Tageswechsel. Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { todayIso } from '../../src/features/documents/document-logic.ts';
import { dayIso, msUntilNextDay, sameDay } from '../../src/lib/today-logic.ts';

test('dayIso: gleiches Format wie todayIso (Ortszeit)', () => {
  for (const d of [new Date(2026, 0, 1, 0, 0), new Date(2026, 11, 21, 23, 59, 59), new Date(2026, 4, 9, 12)]) {
    assert.equal(dayIso(d), todayIso(d));
  }
  assert.equal(dayIso(new Date(2026, 2, 5, 8)), '2026-03-05');
});

test('sameDay: Mitternacht trennt die Tage', () => {
  assert.equal(sameDay(new Date(2026, 11, 21, 0, 0), new Date(2026, 11, 21, 23, 59, 59, 999)), true);
  assert.equal(sameDay(new Date(2026, 11, 21, 23, 59, 59, 999), new Date(2026, 11, 22, 0, 0)), false);
  // gleiche Uhrzeit, anderer Monat/Jahr
  assert.equal(sameDay(new Date(2026, 11, 31, 12), new Date(2027, 0, 31, 12)), false);
});

test('msUntilNextDay: bis kurz nach Mitternacht', () => {
  const now = new Date(2026, 11, 21, 23, 59, 0);
  assert.equal(msUntilNextDay(now, 0), 60_000);
  assert.equal(msUntilNextDay(now), 61_000);
  // landet sicher im neuen Tag
  const fire = new Date(now.getTime() + msUntilNextDay(now));
  assert.equal(dayIso(fire), '2026-12-22');
  // Jahreswechsel
  const nye = new Date(2026, 11, 31, 22, 0);
  assert.equal(dayIso(new Date(nye.getTime() + msUntilNextDay(nye))), '2027-01-01');
  // genau um Mitternacht: ein ganzer Tag (bis zur nächsten)
  const midnight = new Date(2026, 5, 10, 0, 0);
  assert.equal(dayIso(new Date(midnight.getTime() + msUntilNextDay(midnight))), '2026-06-11');
});

test('msUntilNextDay: nie negativ, höchstens gut ein Tag', () => {
  for (let h = 0; h < 24; h++) {
    const ms = msUntilNextDay(new Date(2026, 9, 25, h, 30));
    assert.ok(ms > 0);
    assert.ok(ms <= 25 * 3600_000 + 1000);
  }
});
