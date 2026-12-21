// Unit-Tests: Windows-PC als drittes Gerät (Skript 20261225090000_windows_geraet.sql). Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  DEVICE_KINDS,
  KIND_LABEL,
  kindFromUserAgent,
  nameFromUserAgent,
  otherDevice,
  otherDevices,
  parseDeviceStatus,
} from '../../src/lib/device-logic.ts';

const sql = readFileSync(new URL('../../supabase/migrations/20261225090000_windows_geraet.sql', import.meta.url), 'utf8');

const WIN_APP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Lunaxora/0.1.7 Chrome/142.0.0.0 Electron/45.2.1 Safari/537.36';
const MAC_APP =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Lunaxora/0.1.7 Chrome/142.0.0.0 Electron/45.2.1 Safari/537.36';
const WIN_BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const MAC_BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';

test('drei Plätze: Handy, Mac, Windows-PC', () => {
  assert.deepEqual(DEVICE_KINDS, ['phone', 'computer', 'windows']);
  assert.equal(KIND_LABEL.computer, 'Mac');
  assert.equal(KIND_LABEL.windows, 'Windows-PC');
});

test('kindFromUserAgent: Windows-App und Windows-Browser → windows, Mac bleibt computer', () => {
  assert.equal(kindFromUserAgent(WIN_APP), 'windows');
  assert.equal(kindFromUserAgent(WIN_BROWSER), 'windows');
  assert.equal(kindFromUserAgent(MAC_APP), 'computer');
  assert.equal(kindFromUserAgent(MAC_BROWSER), 'computer');
  assert.equal(kindFromUserAgent(IPHONE), 'phone');
  assert.equal(kindFromUserAgent(ANDROID), 'phone');
  assert.equal(kindFromUserAgent(''), 'computer');
});

test('nameFromUserAgent: Windows-App heißt nicht mehr Mac-App', () => {
  assert.equal(nameFromUserAgent(WIN_APP), 'Windows-App');
  assert.equal(nameFromUserAgent(MAC_APP), 'Mac-App');
  assert.equal(nameFromUserAgent(WIN_BROWSER), 'Browser auf Windows');
  assert.equal(nameFromUserAgent(MAC_BROWSER), 'Browser');
  assert.equal(nameFromUserAgent(IPHONE), 'Browser auf dem iPhone');
  assert.equal(nameFromUserAgent(ANDROID), 'Browser auf Android');
});

test('parseDeviceStatus: Windows-PC wird gelesen, unbekannte Arten weiter ausgelassen', () => {
  const s = parseDeviceStatus({
    active: true,
    limited: true,
    devices: [
      { kind: 'phone', name: 'iPhone Tom', seen: null, mine: false },
      { kind: 'computer', name: 'Mac-App', seen: null, mine: false },
      { kind: 'windows', name: 'Windows-App', seen: '2026-12-21T17:00:00Z', mine: true },
      { kind: 'tablet', name: 'kaputt' },
    ],
  });
  assert.deepEqual(
    s.devices.map((d) => d.kind),
    ['phone', 'computer', 'windows'],
  );
  const blocked = parseDeviceStatus({ active: false, limited: true, other: 'Windows-App', other_kind: 'windows' });
  assert.equal(blocked.otherKind, 'windows');
});

test('otherDevices: von einem Gerät aus lassen sich beide anderen abmelden', () => {
  const phone = { kind: 'phone', name: 'iPhone Tom', seen: null, mine: false };
  const mac = { kind: 'computer', name: 'Mac-App', seen: null, mine: true };
  const win = { kind: 'windows', name: 'Windows-App', seen: null, mine: false };
  assert.deepEqual(otherDevices([phone, mac, win]), [phone, win]);
  assert.deepEqual(otherDevices([phone, win]), [], 'dieses Gerät hat keinen Platz');
  assert.deepEqual(otherDevices([mac]), []);
  assert.deepEqual(otherDevice([phone, mac, win]), phone, 'otherDevice bleibt wie bisher');
});

test('SQL: Art windows erlaubt, Funktionen ersetzt, Rechte wie bisher', () => {
  assert.match(sql, /check \(kind in \('phone', 'computer', 'windows'\)\)/);
  const kind = sql.slice(sql.indexOf('function public.nexora_device_kind'), sql.indexOf('function public.device_sign_out_other'));
  assert.match(kind, /when p_kind in \('phone', 'computer', 'windows'\) then p_kind/);
  assert.match(sql, /revoke all on function public\.nexora_device_kind\(uuid, text, text\) from public, anon, authenticated/);
  const fn = sql.slice(sql.indexOf('function public.device_sign_out_other'));
  assert.match(fn, /p_kind not in \('phone', 'computer', 'windows'\)/);
  assert.match(fn, /device_not_signed_in/);
  assert.match(fn, /device_id <> p_device/);
  assert.match(fn, /is distinct from sid/);
  assert.match(sql, /grant execute on function public\.device_sign_out_other\(text, text\) to authenticated/);
  assert.match(sql, /revoke all on function public\.device_sign_out_other\(text, text\) from public, anon/);
  assert.match(sql, /notify pgrst, 'reload schema'/);
});
