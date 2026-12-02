// Unit-Tests: Wichtige Nummern der Firma (Dokumente -> Nummern). Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  MAX_NUMBERS,
  MAX_NUMBER_TITLE,
  MAX_NUMBER_VALUE,
  NUMBER_SUGGESTIONS,
  cleanNumber,
  filterNumbers,
  numberErrorText,
  parseNumber,
  sortNumbers,
} from '../../src/features/vault/numbers-logic.ts';

const C = '11111111-1111-4111-8111-111111111111';
const nr = (o = {}) => ({
  id: 'n1',
  user_id: C,
  title: 'Steuernummer',
  value: '12/345/67890',
  note: null,
  created_by: C,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  ...o,
});

test('Eingaben: Bezeichnung und Nummer Pflicht, Notiz optional, Leerraum aufgeräumt', () => {
  assert.deepEqual(cleanNumber({ title: '  USt-IdNr.  ', value: ' DE123456789 ', note: '  ' }).meta, {
    title: 'USt-IdNr.',
    value: 'DE123456789',
    note: null,
  });
  // Zeilenumbruch aus dem Einfügen weg, Leerzeichen in der Nummer bleiben
  assert.equal(cleanNumber({ title: 'IBAN Geschäftskonto', value: 'DE12 3456\n7890  1234', note: null }).meta?.value, 'DE12 3456 7890 1234');
  assert.equal(cleanNumber({ title: 'Kunden-\nnummer  Großhandel', value: '4711', note: ' Bestellung per Mail ' }).meta?.title, 'Kunden- nummer Großhandel');
  assert.equal(cleanNumber({ title: 'x', value: '1', note: ' Bestellung per Mail ' }).meta?.note, 'Bestellung per Mail');
  assert.match(cleanNumber({ title: ' ', value: '1', note: null }).error, /Bezeichnung/);
  assert.match(cleanNumber({ title: 'Steuernummer', value: '  ', note: null }).error, /Nummer ein/);
  assert.match(cleanNumber({ title: 'a'.repeat(MAX_NUMBER_TITLE + 1), value: '1', note: null }).error, /zu lang/);
  assert.match(cleanNumber({ title: 'a', value: '1'.repeat(MAX_NUMBER_VALUE + 1), note: null }).error, /zu lang/);
  assert.match(cleanNumber({ title: 'a', value: '1', note: 'x'.repeat(1001) }).error, /Notiz ist zu lang/);
  assert.ok(cleanNumber({ title: 'a'.repeat(MAX_NUMBER_TITLE), value: '1'.repeat(MAX_NUMBER_VALUE), note: 'x'.repeat(1000) }).meta);
});

test('Sortierung: alphabetisch (deutsch, Groß/klein egal), gleiche Bezeichnung: Neueste zuerst', () => {
  const list = sortNumbers([
    nr({ id: 'a', title: 'versicherungsnummer' }),
    nr({ id: 'b', title: 'Ärztekammer' }),
    nr({ id: 'c', title: 'Kundennummer', created_at: '2026-11-01T10:00:00Z' }),
    nr({ id: 'd', title: 'Kundennummer', created_at: '2026-12-01T10:00:00Z' }),
    nr({ id: 'e', title: 'Betriebsnummer' }),
  ]);
  assert.deepEqual(
    list.map((n) => n.id),
    ['b', 'e', 'd', 'c', 'a'],
  );
});

test('Suche: Bezeichnung, Nummer, Notiz – Nummer auch ohne Leerzeichen, Schrägstriche, Punkte', () => {
  const list = [
    nr({ id: 'st' }),
    nr({ id: 'ust', title: 'USt-IdNr.', value: 'DE 123 456 789' }),
    nr({ id: 'kd', title: 'Kundennummer', value: 'K-4711', note: 'Großhandel Müller' }),
  ];
  const ids = (q) => filterNumbers(list, q).map((n) => n.id);
  assert.deepEqual(ids(''), ['st', 'ust', 'kd']);
  assert.deepEqual(ids('steuer'), ['st']);
  assert.deepEqual(ids('müller'), ['kd']);
  assert.deepEqual(ids('1234567890'), ['st']);
  assert.deepEqual(ids('DE123456789'), ['ust']);
  assert.deepEqual(ids('k4711'), ['kd']);
  assert.deepEqual(ids('gibtsnicht'), []);
});

test('Zeile aus der Datenbank: leere Notiz = null', () => {
  assert.equal(parseNumber({ ...nr(), note: '' }).note, null);
  assert.equal(parseNumber({ ...nr(), note: 'Finanzamt Musterstadt' }).note, 'Finanzamt Musterstadt');
  assert.equal(parseNumber({ ...nr(), value: null }).value, '');
});

test('Fehlertexte: Skript fehlt, Grenze, Rechte, Prüfungen', () => {
  assert.match(numberErrorText({ code: 'PGRST205', message: 'Could not find the table' }), /20261211090000_nummern\.sql/);
  assert.match(numberErrorText({ code: '42P01', message: 'relation does not exist' }), /Datenbank-Skript/);
  assert.match(numberErrorText({ code: '23514', message: 'numbers_limit' }), new RegExp(`${MAX_NUMBERS} Nummern`));
  assert.match(numberErrorText({ message: 'new row violates row-level security policy' }), /Inhaber und Mitgründer/);
  assert.match(numberErrorText({ message: 'violates check constraint "business_numbers_value_check"' }), /Nummer ein/);
  assert.match(numberErrorText({ message: 'violates check constraint "business_numbers_title_check"' }), /Bezeichnung/);
  assert.match(numberErrorText({ message: 'kaputt' }), /Technische Details: kaputt/);
});

test('Vorschläge passen in die Bezeichnung', () => {
  assert.ok(NUMBER_SUGGESTIONS.length >= 5);
  for (const s of NUMBER_SUGGESTIONS) assert.deepEqual(cleanNumber({ title: s, value: '1', note: null }).meta?.title, s);
});

test('Grenzen und Rechte passen zum Datenbank-Skript', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261211090000_nummern.sql', import.meta.url), 'utf8');
  assert.match(sql, new RegExp(`between 1 and ${MAX_NUMBER_TITLE}\\)`));
  assert.match(sql, new RegExp(`between 1 and ${MAX_NUMBER_VALUE}\\)`));
  assert.match(sql, /char_length\(note\) <= 1000/);
  assert.match(sql, new RegExp(`>= ${MAX_NUMBERS}`));
  assert.match(sql, /'numbers_limit'/);
  // nur Inhaber und Mitgründer der offenen Firma, alle vier Richtlinien
  for (const op of ['select', 'insert', 'update', 'delete']) assert.match(sql, new RegExp(`"business_numbers_${op}"`));
  assert.equal(sql.match(/user_id = public\.nexora_workspace\(\) and public\.nexora_is_employer\(user_id\)/g)?.length, 5);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /grant update \(title, value, note\) on public\.business_numbers to authenticated;/);
  assert.match(sql, /on delete cascade/);
  assert.match(sql, /^begin;$/m);
  assert.match(sql, /^commit;$/m);
});
