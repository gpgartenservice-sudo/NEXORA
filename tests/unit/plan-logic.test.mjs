// Unit-Tests: Abo (Gratis/Pro/Business/Teams). Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  COMPARISON,
  formatPrice,
  hasTeamPlan,
  isPro,
  LIMITS,
  parsePlan,
  planLabel,
  PRICES,
  quotaExceededText,
  quotaText,
  seatsFor,
  trialDaysLeft,
} from '../../src/features/plan/plan-logic.ts';

const NOW = new Date('2026-11-03T10:00:00Z');
const raw = (o = {}) => ({
  plan: 'free',
  status: 'trial',
  trial_ends_at: '2026-10-20T10:00:00Z',
  current_period_end: null,
  month: '2026-11',
  usage: { nexy: { used: 12, limit: 15 }, receipt: { used: 3, limit: 3 }, voice: { used: 4, limit: 30 } },
  ...o,
});

test('Antwort der Datenbank prüfen', () => {
  const p = parsePlan(raw());
  assert.equal(p.plan, 'free');
  assert.deepEqual(p.usage.nexy, { used: 12, limit: 15 });
  assert.deepEqual(p.usage.voice, { used: 4, limit: 30 });
  assert.equal(parsePlan({ plan: 'gold' }), null);
  assert.equal(parsePlan(null), null);
  // fehlende Zahlen -> Standardgrenzen
  assert.deepEqual(parsePlan({ plan: 'free' }).usage.receipt, { used: 0, limit: 3 });
  assert.equal(parsePlan({ plan: 'pro' }).usage.nexy.limit, 100);
  assert.equal(parsePlan({ plan: 'business' }).usage.receipt.limit, 250);
  assert.equal(parsePlan({ plan: 'trial' }).usage.voice.limit, 70);
  assert.equal(parsePlan({ plan: 'teams' }).usage.nexy.limit, 2000);
  // alte Datenbank ohne Vorlesen-Zähler -> Standardgrenze
  assert.deepEqual(parsePlan(raw({ usage: { nexy: { used: 1, limit: 15 } } })).usage.voice, { used: 0, limit: 30 });
  assert.equal(parsePlan(raw({ trial_ends_at: 'quatsch' })).trial_ends_at, null);
});

test('Testphase und Business zählen wie Pro, Tage aufgerundet', () => {
  assert.equal(isPro('trial'), true);
  assert.equal(isPro('pro'), true);
  assert.equal(isPro('business'), true);
  assert.equal(isPro('free'), false);
  const t = parsePlan(raw({ plan: 'trial', trial_ends_at: '2026-11-15T09:00:00Z' }));
  assert.equal(trialDaysLeft(t, NOW), 12);
  assert.equal(planLabel(t, NOW), 'Pro-Test · noch 12 Tage');
  assert.equal(planLabel(parsePlan(raw({ plan: 'trial', trial_ends_at: '2026-11-03T20:00:00Z' })), NOW), 'Pro-Test · noch 1 Tag');
  assert.equal(planLabel(parsePlan(raw({ plan: 'pro' })), NOW), 'Pro');
  assert.equal(planLabel(parsePlan(raw({ plan: 'business' })), NOW), 'Business');
  assert.equal(planLabel(parsePlan(raw({ plan: 'teams' })), NOW), 'Teams');
  assert.equal(isPro('teams'), true);
  assert.equal(planLabel(parsePlan(raw()), NOW), 'Gratis');
  assert.equal(trialDaysLeft(parsePlan(raw()), NOW), null);
});

test('Verbleibende Nachrichten/Belege/Vorlesen – in jedem Abo', () => {
  const p = parsePlan(raw());
  assert.equal(quotaText(p, 'nexy'), 'Noch 3 von 15 Luna-Nachrichten in diesem Monat');
  assert.equal(quotaText(p, 'receipt'), 'Noch 0 von 3 Belegen zum Auslesen in diesem Monat');
  assert.equal(quotaText(p, 'voice'), 'Noch 26 von 30-mal Vorlesen in diesem Monat');
  const pro = parsePlan(raw({ plan: 'pro', usage: { nexy: { used: 40, limit: 100 } } }));
  assert.equal(quotaText(pro, 'nexy'), 'Noch 60 von 100 Luna-Nachrichten in diesem Monat');
});

test('Kontingent aufgebraucht: Text passt zum Abo', () => {
  assert.match(quotaExceededText('nexy', 'free', 15), /^Deine 15 Gratis-Nachrichten an Luna .* Mit Lunaxora Pro geht es gleich weiter/);
  assert.match(quotaExceededText('receipt', 'trial', 20), /^Deine 20 Test-Belege .* selbst ein/);
  assert.match(quotaExceededText('nexy', 'pro', 100), /^Deine 100 Nachrichten .* Mit Lunaxora Business habt ihr fünfmal so viel/);
  assert.match(quotaExceededText('voice', 'business', 600), /600-mal Vorlesen.*als Text\. Mit Lunaxora Teams habt ihr viermal so viel – für bis zu 30 Personen/);
  assert.match(quotaExceededText('nexy', 'teams', 2000), /^Deine 2000 Nachrichten .* Ab dem 1\. des nächsten Monats geht es weiter\./);
  // ohne Angaben vom Server: Gratis-Grenze
  assert.match(quotaExceededText('nexy', undefined, undefined), /^Deine 15 Gratis-Nachrichten/);
});

test('Vergleich: Business und Teams können alles, Pro alles außer Team, Gratis die Grundfunktionen', () => {
  assert.ok(COMPARISON.every((r) => r.business !== false && r.teams !== false));
  const proMissing = COMPARISON.filter((r) => r.pro === false).map((r) => r.label);
  assert.equal(proMissing.length, 2, proMissing.join(', '));
  assert.ok(proMissing.every((l) => /Team|Arbeits/.test(l)));
  assert.ok(COMPARISON.filter((r) => r.free === true).length >= 5);
  const luna = COMPARISON.find((r) => r.label.startsWith('Luna-Nachrichten'));
  assert.deepEqual([luna.free, luna.pro, luna.business, luna.teams], ['15', '100', '500', '2000']);
  const seats = COMPARISON.find((r) => r.label === 'Personen im Konto');
  assert.deepEqual([seats.free, seats.pro, seats.business, seats.teams], ['1', '1', '5', '30']);
  assert.deepEqual(['free', 'pro', 'trial', 'business', 'teams'].map(seatsFor), [1, 1, 5, 5, 30]);
  assert.deepEqual(['free', 'pro', 'trial', 'business', 'teams'].map(hasTeamPlan), [false, false, true, true, true]);
});

test('Preise: Jahr = zwei Monate geschenkt, Teams > Business > Pro', () => {
  for (const t of ['pro', 'business', 'teams']) {
    const saved = PRICES[t].month * 12 - PRICES[t].year;
    assert.ok(saved >= PRICES[t].month * 1.9 && saved <= PRICES[t].month * 2.1, `${t}: ${saved}`);
  }
  assert.ok(PRICES.business.month > PRICES.pro.month);
  assert.ok(PRICES.teams.month > PRICES.business.month);
  assert.deepEqual([PRICES.pro.month, PRICES.business.month, PRICES.teams.month, PRICES.teams.year], [23.99, 150, 349, 3490]);
  // Pro jährlich: 10 Monatsbeiträge (239,90 €), angezeigt als 19,99 € im Monat
  assert.equal(Math.round(PRICES.pro.year * 100), 10 * Math.round(PRICES.pro.month * 100));
  assert.equal(formatPrice(PRICES.pro.year / 12).replace(/\s/g, ' '), '19,99 €');
});

test('Grenzen in der App = Grenzen in der Datenbank (nexora_limit, neuestes Skript)', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261128090000_teams.sql', import.meta.url), 'utf8');
  const body = sql.slice(sql.indexOf('function public.nexora_limit'), sql.indexOf('$$;', sql.indexOf('function public.nexora_limit')));
  const row = (plan) => {
    const line = body.split('\n').find((l) => (plan === 'free' ? /^\s*else\s+case/.test(l) : l.includes(`when '${plan}'`)));
    const [, nexy, receipt, voice] = line.match(/'nexy' then (\d+)\s+when 'receipt' then (\d+)\s+else (\d+)/);
    return { nexy: +nexy, receipt: +receipt, voice: +voice };
  };
  for (const plan of ['free', 'trial', 'pro', 'business', 'teams']) assert.deepEqual(row(plan), LIMITS[plan], plan);
});

test('Server sagt „nur mit Pro“ (Datenbank PT402 bzw. Text)', async () => {
  const { isProRequired, proRequiredText } = await import('../../src/features/plan/plan-logic.ts');
  assert.equal(isProRequired({ code: 'PT402', message: 'pro_required' }), true);
  assert.equal(isProRequired({ code: 'P0001', message: 'pro_required' }), true);
  assert.equal(isProRequired({ code: '42501', message: 'permission denied' }), false);
  assert.equal(isProRequired(null), false);
  assert.match(proRequiredText('dunning'), /^„1\. Mahnung und letzte Mahnung“ gibt es mit Lunaxora Pro\./);
});

test('Nach dem Bezahlen: neuer bezahlter Tarif startet die Animation', async () => {
  const { paidSince, isPaidTier, toPayResult } = await import('../../src/features/plan/plan-logic.ts');
  assert.equal(paidSince(null, 'pro'), null, 'ohne geöffnete Bezahlseite nichts');
  assert.equal(paidSince({ before: 'trial', interval: 'month' }, 'trial'), null, 'Zahlung noch nicht angekommen');
  assert.equal(paidSince({ before: 'free', interval: 'month' }, 'free'), null);
  assert.deepEqual(paidSince({ before: 'trial', interval: 'month' }, 'pro'), { plan: 'pro', interval: 'month', before: 'trial' });
  assert.deepEqual(paidSince({ before: null, interval: 'year' }, 'teams'), { plan: 'teams', interval: 'year', before: null });
  assert.deepEqual(paidSince({ before: 'pro', interval: 'year' }, 'business'), { plan: 'business', interval: 'year', before: 'pro' }, 'Wechsel Pro → Business');
  assert.equal(paidSince({ before: 'pro', interval: 'month' }, 'pro'), null, 'war schon Pro');
  assert.equal(isPaidTier('trial'), false);
  assert.equal(isPaidTier('business'), true);
  assert.equal(toPayResult('ok'), 'ok');
  assert.equal(toPayResult('abbruch'), 'abbruch');
  assert.equal(toPayResult(undefined), 'closed');
  assert.equal(toPayResult('irgendwas'), 'closed');
});
