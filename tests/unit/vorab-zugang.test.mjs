// Unit-Tests: Vorab-Zugang bis zum Start (Skript 20261213090000_vorab_zugang.sql). Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  allowedWhileWaiting,
  countdown,
  launchDateLabel,
  LOBBY_FEATURES,
  lobbyLine,
  OPEN_LAUNCH,
  parseLaunchStatus,
  two,
} from '../../src/features/launch/launch-logic.ts';

const sql = readFileSync(new URL('../../supabase/migrations/20261213090000_vorab_zugang.sql', import.meta.url), 'utf8');
const LAUNCH = '2027-02-01T00:00:00+01:00';

test('parseLaunchStatus: zu, mit Startzeit und Serverzeit-Versatz', () => {
  const client = Date.parse('2026-12-02T20:00:00Z');
  const s = parseLaunchStatus({ open: false, launch_at: LAUNCH, now: '2026-12-02T20:00:05Z' }, client);
  assert.equal(s.open, false);
  assert.equal(s.launchAt, Date.parse(LAUNCH));
  assert.equal(s.offset, 5000);
});

test('parseLaunchStatus: im Zweifel offen (niemanden aussperren)', () => {
  assert.deepEqual(parseLaunchStatus(null, 0), OPEN_LAUNCH);
  assert.deepEqual(parseLaunchStatus('kaputt', 0), OPEN_LAUNCH);
  assert.equal(parseLaunchStatus({ open: false }, 0).open, true, 'ohne Startzeit kein Countdown');
  assert.equal(parseLaunchStatus({ open: false, launch_at: 'quatsch' }, 0).open, true);
  assert.equal(parseLaunchStatus({ open: true, launch_at: LAUNCH }, 0).open, true);
  assert.equal(parseLaunchStatus({ launch_at: LAUNCH }, 0).open, true, 'open fehlt = offen');
  assert.equal(parseLaunchStatus({ open: false, launch_at: LAUNCH }, 0).offset, 0, 'ohne Serverzeit kein Versatz');
});

test('countdown: Tage, Stunden, Minuten, Sekunden', () => {
  const at = Date.parse(LAUNCH);
  const c = countdown(at, at - (60 * 86_400 + 3 * 3600 + 4 * 60 + 5) * 1000);
  assert.deepEqual(c, { days: 60, hours: 3, minutes: 4, seconds: 5, done: false });
  assert.equal(countdown(at, at - 1500).seconds, 2, 'angefangene Sekunde zählt');
  assert.deepEqual(countdown(at, at), { days: 0, hours: 0, minutes: 0, seconds: 0, done: true });
  assert.equal(countdown(at, at + 99_000).done, true, 'danach nie negativ');
  assert.equal(countdown(at, at + 99_000).seconds, 0);
});

test('launchDateLabel: deutsches Datum in deutscher Zeit', () => {
  assert.equal(launchDateLabel(Date.parse(LAUNCH)), '1. Februar 2027');
});

test('two: zweistellig', () => {
  assert.equal(two(7), '07');
  assert.equal(two(12), '12');
  assert.equal(two(-3), '00');
});

test('lobbyLine: Luna kennt Name und Firma', () => {
  const line = lobbyLine({ firstName: 'Jonas', business: "Jonas' Gartenbau", days: 60, dateLabel: '1. Februar 2027' });
  assert.match(line, /^Hey Jonas! /);
  assert.match(line, /Am 1\. Februar 2027 leg ich für Jonas' Gartenbau los/);
  assert.match(lobbyLine({ firstName: null, business: null, days: 60, dateLabel: 'x' }), /^Hey! .*für dich los/);
  assert.match(lobbyLine({ firstName: 'A', business: 'B', days: 1, dateLabel: 'x' }), /Morgen/);
  assert.match(lobbyLine({ firstName: 'A', business: 'B', days: 0, dateLabel: 'x' }), /Heute/);
});

test('LOBBY_FEATURES: keine Versprechen, die die App nicht hält', () => {
  const all = LOBBY_FEATURES.map((f) => f.text).join(' ');
  assert.doesNotMatch(all, /E-Rechnung/i);
  assert.match(all, /14 Tage/);
  assert.equal(LOBBY_FEATURES.length, 4);
});

test('allowedWhileWaiting: nur Onboarding und Konto löschen', () => {
  assert.equal(allowedWhileWaiting(['(app)', 'onboarding']), true);
  assert.equal(allowedWhileWaiting(['(app)', '(tabs)', 'profil', 'konto-loeschen']), true);
  assert.equal(allowedWhileWaiting(['(app)', '(tabs)', 'home']), false);
  assert.equal(allowedWhileWaiting(['(app)', '(tabs)', 'profil']), false);
  assert.equal(allowedWhileWaiting([]), false);
});

test('SQL: Start 1.2.2027 0 Uhr, Stichtag bleibt beim erneuten Ausführen', () => {
  assert.match(sql, /'2027-02-01 00:00:00\+01', now\(\)\)\s*on conflict \(id\) do nothing/);
  assert.match(sql, /app_launch enable row level security/);
  assert.match(sql, /launch_early_access enable row level security/);
  assert.match(sql, /grant execute on function public\.launch_status\(\) to authenticated/);
  assert.match(sql, /revoke all on function public\.launch_status\(\) from public, anon/);
});

test('SQL: wer schon vorher rein darf, und Testphase ab dem Start', () => {
  const early = sql.slice(sql.indexOf('function public.nexora_launch_early'), sql.indexOf('function public.launch_status'));
  assert.match(early, /u\.created_at < l\.cutoff_at/);
  assert.match(early, /s\.source = 'admin'/);
  assert.match(early, /launch_early_access/);
  const status = sql.slice(sql.indexOf('function public.launch_status'), sql.indexOf('function public.nexora_ensure_subscription'));
  assert.match(status, /team_members/);
  assert.match(status, /coalesce\(c\.owner_id, m\.company_id\)/);
  const trial = sql.slice(sql.indexOf('function public.nexora_ensure_subscription'));
  assert.match(trial, /greatest\(now\(\), coalesce\(\(select l\.launch_at/);
  assert.match(trial, /interval '14 days'/);
  assert.match(trial, /on conflict \(user_id\) do nothing/);
});
