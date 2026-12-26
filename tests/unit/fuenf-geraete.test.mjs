// Unit-Tests: fünf Geräte je Konto – Handy, iPad, Android-Tablet, Mac, Windows-PC (Skript 20261226090000_fuenf_geraete.sql).
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { COMPARISON } from '../../src/features/plan/plan-logic.ts';
import {
  DEVICE_KINDS,
  DEVICE_SLOTS_TEXT,
  KIND_LABEL,
  kindFromNative,
  kindFromUserAgent,
  nameFromUserAgent,
  otherDevices,
  parseDeviceStatus,
} from '../../src/lib/device-logic.ts';

const sql = readFileSync(new URL('../../supabase/migrations/20261226090000_fuenf_geraete.sql', import.meta.url), 'utf8');

const MAC_BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';
const MAC_APP =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Lunaxora/0.1.11 Chrome/142.0.0.0 Electron/45.2.1 Safari/537.36';
const IPAD_OLD = 'Mozilla/5.0 (iPad; CPU OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID_PHONE = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
const ANDROID_TABLET = 'Mozilla/5.0 (Linux; Android 15; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const WIN_TOUCH = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

test('fünf Plätze, jeder mit Namen und im Satz genannt', () => {
  assert.deepEqual(DEVICE_KINDS, ['phone', 'ipad', 'tablet', 'computer', 'windows']);
  for (const k of DEVICE_KINDS) assert.ok(DEVICE_SLOTS_TEXT.includes(KIND_LABEL[k]), KIND_LABEL[k]);
  assert.equal(new Set(Object.values(KIND_LABEL)).size, 5);
});

test('App auf iPhone und iPad', () => {
  assert.equal(kindFromNative({ os: 'ios', isPad: false, shortSide: 440 }), 'phone');
  assert.equal(kindFromNative({ os: 'ios', isPad: true, shortSide: 744 }), 'ipad');
  // iPhone-Größe entscheidet nie: nur isPad zählt
  assert.equal(kindFromNative({ os: 'ios', isPad: false, tablet: true, shortSide: 700 }), 'phone');
});

test('App auf Android: Tablet auch im geteilten Bildschirm, Handy bleibt Handy', () => {
  assert.equal(kindFromNative({ os: 'android', tablet: false, shortSide: 411 }), 'phone');
  assert.equal(kindFromNative({ os: 'android', tablet: true, shortSide: 800 }), 'tablet');
  assert.equal(kindFromNative({ os: 'android', tablet: false, shortSide: 800 }), 'tablet', 'geteilter Bildschirm');
  assert.equal(kindFromNative({ os: 'android', tablet: true }), 'tablet');
  assert.equal(kindFromNative({ os: 'android' }), 'phone', 'unbekannt wie bisher');
});

test('Browser: iPad gibt sich als Mac aus und wird am Touchscreen erkannt', () => {
  assert.equal(kindFromUserAgent(IPAD_OLD), 'ipad');
  assert.equal(kindFromUserAgent(MAC_BROWSER, 5), 'ipad');
  assert.equal(kindFromUserAgent(MAC_BROWSER, 0), 'computer');
  assert.equal(kindFromUserAgent(MAC_APP, 5), 'computer', 'die Mac-App ist nie ein iPad');
  assert.equal(kindFromUserAgent(IPHONE, 5), 'phone');
  assert.equal(kindFromUserAgent(WIN_TOUCH, 10), 'windows', 'Windows mit Touchscreen bleibt PC');
  assert.equal(nameFromUserAgent(MAC_BROWSER, 5), 'Browser auf dem iPad');
  assert.equal(nameFromUserAgent(IPAD_OLD), 'Browser auf dem iPad');
  assert.equal(nameFromUserAgent(MAC_APP, 5), 'Mac-App');
});

test('Browser: Android-Tablet und Android-Handy', () => {
  assert.equal(kindFromUserAgent(ANDROID_PHONE, 5), 'phone');
  assert.equal(kindFromUserAgent(ANDROID_TABLET, 5), 'tablet');
  assert.equal(nameFromUserAgent(ANDROID_PHONE), 'Browser auf Android');
  assert.equal(nameFromUserAgent(ANDROID_TABLET), 'Browser auf dem Android-Tablet');
});

test('alle fünf Geräte werden gelesen und lassen sich von einem aus abmelden', () => {
  const s = parseDeviceStatus({
    active: true,
    limited: true,
    devices: DEVICE_KINDS.map((kind) => ({ kind, name: KIND_LABEL[kind], seen: null, mine: kind === 'computer' })),
  });
  assert.deepEqual(s.devices.map((d) => d.kind), DEVICE_KINDS);
  assert.deepEqual(otherDevices(s.devices).map((d) => d.kind), ['phone', 'ipad', 'tablet', 'windows']);
  assert.equal(parseDeviceStatus({ active: false, limited: true, other: 'iPad', other_kind: 'ipad' }).otherKind, 'ipad');
});

test('Abo-Vergleich: fünf Geräte in jedem Abo', () => {
  const row = COMPARISON.find((r) => r.label.startsWith('Geräte gleichzeitig'));
  assert.deepEqual([row.free, row.pro, row.business, row.teams], ['5', '5', '5', '5']);
});

test('SQL: dieselben fünf Arten wie in der App – Tabelle, Erkennung und Abmelden', () => {
  const list = DEVICE_KINDS.map((k) => `'${k}'`).join(', ');
  assert.ok(sql.includes(`check (kind in (${list}))`));
  assert.ok(sql.includes(`when p_kind in (${list}) then p_kind`));
  assert.ok(sql.includes(`p_kind not in (${list})`));
  assert.match(sql, /revoke all on function public\.nexora_device_kind\(uuid, text, text\) from public, anon, authenticated/);
  assert.match(sql, /revoke all on function public\.device_sign_out_other\(text, text\) from public, anon/);
  assert.match(sql, /grant execute on function public\.device_sign_out_other\(text, text\) to authenticated/);
  assert.match(sql, /notify pgrst, 'reload schema'/);
});
