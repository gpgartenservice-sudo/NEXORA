// Unit-Tests: Tester-Code auf der Warte-Seite (Skript 20261215090000_tester_code.sql). Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  cleanTesterCode,
  earlyEntry,
  parseTesterAnswer,
  testerSuccessText,
} from '../../src/features/launch/launch-logic.ts';

const sql = readFileSync(new URL('../../supabase/migrations/20261215090000_tester_code.sql', import.meta.url), 'utf8');
const lobby = readFileSync(new URL('../../src/features/launch/lobby-screen.tsx', import.meta.url), 'utf8');

test('cleanTesterCode: groß, ohne Leerzeichen, mindestens 4 Zeichen', () => {
  assert.equal(cleanTesterCode(' luna-beta '), 'LUNA-BETA');
  assert.equal(cleanTesterCode('luna beta'), 'LUNABETA');
  assert.equal(cleanTesterCode('ab-c'), null, 'Bindestriche zählen nicht');
  assert.equal(cleanTesterCode(''), null);
  assert.equal(cleanTesterCode('abcd'), 'ABCD');
});

test('parseTesterAnswer: Erfolg mit Pro-Datum', () => {
  const r = parseTesterAnswer({ ok: true, pro: true, pro_until: '2027-02-28T22:59:59+00:00' }, null);
  assert.equal(r.ok, true);
  assert.equal(r.pro, true);
  assert.equal(r.already, false);
  assert.equal(r.proUntil, Date.parse('2027-02-28T22:59:59Z'));
  assert.equal(testerSuccessText(r), 'Willkommen im Testteam! Du hast Pro bis zum 28. Februar 2027.');
});

test('parseTesterAnswer: schon Tester / Abo bleibt', () => {
  const again = parseTesterAnswer({ ok: true, already: true, pro_until: '2027-02-28T22:59:59+00:00' }, null);
  assert.equal(again.ok && again.already, true);
  assert.match(testerSuccessText(again), /schon als Tester/);
  const paid = parseTesterAnswer({ ok: true, pro: false, pro_until: '2027-02-28T22:59:59+00:00' }, null);
  assert.equal(testerSuccessText(paid), 'Willkommen im Testteam! Dein Abo bleibt, wie es ist.');
});

test('parseTesterAnswer: Fehler aus der Antwort', () => {
  assert.match(parseTesterAnswer({ error: 'tester_invalid' }, null).error, /kennen wir nicht/);
  assert.match(parseTesterAnswer({ error: 'tester_full' }, null).error, /Plätze sind schon vergeben/);
  assert.match(parseTesterAnswer({ error: 'too_many_attempts' }, null).error, /in einer Stunde/);
  assert.match(parseTesterAnswer({ error: 'was_neues' }, null).error, /nicht geklappt/);
  assert.equal(parseTesterAnswer(null, null).ok, false);
  assert.equal(parseTesterAnswer({ ok: 'ja' }, null).ok, false);
});

test('parseTesterAnswer: Fehler der Datenbank', () => {
  assert.match(parseTesterAnswer(null, { code: 'PGRST202', message: 'x' }).error, /noch nicht eingerichtet/);
  assert.match(parseTesterAnswer(null, { code: '42883', message: 'x' }).error, /noch nicht eingerichtet/);
  assert.match(parseTesterAnswer(null, { code: 'PT401', message: 'not_signed_in' }).error, /neu an/);
  assert.match(parseTesterAnswer(null, { message: 'network' }).error, /Internetverbindung/);
});

test('earlyEntry: nur vor dem Starttag', () => {
  const at = Date.parse('2027-02-01T00:00:00+01:00');
  assert.equal(earlyEntry(at, at - 1000), true);
  assert.equal(earlyEntry(at, at), false);
  assert.equal(earlyEntry(null, 0), false);
});

test('SQL und App passen zusammen', () => {
  // Fehlerschlüssel, die die Funktion liefert, kennt die App
  for (const key of ['tester_invalid', 'tester_full', 'too_many_attempts'])
    assert.ok(sql.includes(`'${key}'`), key);
  assert.match(sql, /'LUNA-BETA', 50, '2027-02-28 23:59:59\+01'/);
  assert.match(sql, /grant execute on function public\.redeem_tester_code\(text\) to authenticated/);
  assert.match(sql, /revoke all on function public\.redeem_tester_code\(text\) from public, anon/);
  // Der Code selbst steht nicht in der App (er kommt per Mail)
  assert.ok(!/LUNA-BETA/.test(lobby));
  assert.match(lobby, /Ich bin Tester/);
  assert.match(lobby, /Du hast einen Tester-Code aus unserer Mail\? Gib ihn hier ein – dann bist du sofort drin\./);
  assert.match(lobby, /placeholder="Code aus der Mail"/);
  assert.doesNotMatch(lobby, /von lunaxora\.de\/Tester|Code von der Tester-Seite/);
});
