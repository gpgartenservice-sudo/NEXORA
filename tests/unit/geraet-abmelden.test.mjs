// Unit-Tests: das andere Gerät abmelden (Skript 20261210090000_geraet_abmelden.sql). Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { otherDevice, parseDeviceStatus, signedOutNotice } from '../../src/lib/device-logic.ts';

const sql = readFileSync(new URL('../../supabase/migrations/20261210090000_geraet_abmelden.sql', import.meta.url), 'utf8');

test('parseDeviceStatus: von einem anderen Gerät abgemeldet', () => {
  const s = parseDeviceStatus({ active: false, limited: true, signed_out: true, by: ' Mac-App ', devices: [] });
  assert.equal(s.active, false);
  assert.equal(s.signedOut, true);
  assert.equal(s.by, 'Mac-App');
});

test('parseDeviceStatus: signed_out sperrt auch, wenn active fehlt', () => {
  const s = parseDeviceStatus({ signed_out: true });
  assert.equal(s.active, false);
  assert.equal(s.signedOut, true);
  assert.equal(s.by, null);
});

test('parseDeviceStatus: normale Antworten bleiben wie bisher', () => {
  const ok = parseDeviceStatus({
    active: true,
    limited: true,
    devices: [
      { kind: 'phone', name: 'iPhone Tom', seen: '2026-11-27T10:00:00Z', mine: false },
      { kind: 'computer', name: 'Mac-App', seen: null, mine: true },
      { kind: 'tablet', name: 'kaputt' },
    ],
  });
  assert.equal(ok.active, true);
  assert.equal(ok.signedOut, false);
  assert.equal(ok.devices.length, 2);
  const blocked = parseDeviceStatus({ active: false, limited: true, other: 'iPhone Tom', other_kind: 'phone' });
  assert.equal(blocked.active, false);
  assert.equal(blocked.signedOut, false);
  assert.equal(blocked.otherKind, 'phone');
  assert.deepEqual(parseDeviceStatus(null), { active: true, limited: false, devices: [] });
});

test('otherDevice: nur wer selbst angemeldet ist, sieht das andere Gerät zum Abmelden', () => {
  const phone = { kind: 'phone', name: 'iPhone Tom', seen: null, mine: false };
  const mac = { kind: 'computer', name: 'Mac-App', seen: null, mine: true };
  assert.deepEqual(otherDevice([phone, mac]), phone);
  assert.equal(otherDevice([mac]), null, 'kein anderes Gerät');
  assert.equal(otherDevice([phone]), null, 'dieses Gerät hat keinen Platz');
  assert.equal(otherDevice([]), null);
});

test('signedOutNotice: mit und ohne Gerätename', () => {
  assert.match(signedOutNotice('Mac-App'), /anderen Gerät abgemeldet \(Mac-App\)/);
  assert.doesNotMatch(signedOutNotice(null), /\(/);
  assert.doesNotMatch(signedOutNotice('  '), /\(/);
});

test('SQL: nur angemeldete Geräte dürfen abmelden, nie die eigene Sitzung', () => {
  const fn = sql.slice(sql.indexOf('function public.device_sign_out_other'));
  assert.match(fn, /device_not_signed_in/);
  assert.match(fn, /device_id <> p_device/);
  assert.match(fn, /is distinct from sid/);
  assert.match(fn, /exception when others then/);
  assert.match(sql, /grant execute on function public\.device_sign_out_other\(text, text\) to authenticated/);
  assert.match(sql, /revoke all on function public\.device_sign_out_other\(text, text\) from public, anon/);
});

test('SQL: abgemeldetes Gerät bekommt keinen Platz, neue Anmeldung schon', () => {
  const claim = sql.slice(sql.indexOf('function public.device_claim'), sql.indexOf('function public.device_status'));
  assert.match(claim, /nexora_signed_out\(uid, p_device\) then return false/);
  const status = sql.slice(sql.indexOf('function public.device_status'), sql.indexOf('function public.device_release'));
  assert.ok(status.indexOf('signed_out') < status.indexOf('perform public.device_claim'), 'Prüfung vor dem Eintragen');
  const release = sql.slice(sql.indexOf('function public.device_release'), sql.indexOf('function public.device_sign_out_other'));
  assert.match(release, /delete from public\.account_device_signouts/);
  const check = sql.slice(sql.indexOf('function public.nexora_signed_out'), sql.indexOf('function public.device_claim'));
  assert.match(check, /s\.session_id = me then return true/);
  assert.match(check, /delete from public\.account_device_signouts/, 'alter Eintrag nach neuer Anmeldung weg');
  assert.match(sql, /account_device_signouts enable row level security/);
});
