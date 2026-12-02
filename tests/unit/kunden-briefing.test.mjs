// Unit-Tests: Kundenverlauf, Briefing vor Gesprächen und Luna (Skript 20261212090000_kunden_verlauf.sql).
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildBriefing,
  cleanNote,
  customersMentioned,
  daysAgo,
  noteExcerpt,
  parseNoteKind,
  relativeDays,
  sortNotes,
} from '../../src/features/crm/notes-logic.ts';
import { buildProposals, EXECUTION_ORDER, proposalLabel } from '../../src/features/assistant/assistant-logic.ts';
import { needsConfirmation, CUSTOMER_START, DATA_END } from '../../src/features/assistant/safety-logic.ts';
import { buildNexyContext, nexyCustomerFiles } from '../../src/features/assistant/nexy-context.ts';
import { limitNexyContext } from '../../src/features/assistant/nexy-team.ts';

// Dienstag, 2. Dezember 2026, 9 Uhr (Ortszeit)
const NOW = new Date(2026, 11, 2, 9, 0);
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h, 0).toISOString();

const customer = { id: 'c1', name: 'Erika Berg', notes: '  Ruft lieber nachmittags an.\n\n\n\nHund im Garten  ', created_at: at(2026, 3, 10) };
const order = (o) => ({
  customer_id: 'c1',
  offer_sent: false,
  offer_accepted: false,
  completed: false,
  completed_on: null,
  cancelled: false,
  created_at: at(2026, 3, 12),
  updated_at: at(2026, 3, 12),
  ...o,
});
const doc = (o) => ({ order_id: null, customer_id: 'c1', due_on: null, paid_at: null, declined_at: null, ...o });
const event = (o) => ({ kind: 'appointment', allDay: false, done: false, customerId: 'c1', ...o });

const full = {
  customer,
  orders: [
    order({ id: 'o1', title: 'Hecke schneiden', completed: true, completed_on: '2026-04-20' }),
    order({ id: 'o2', title: 'Terrasse reinigen', offer_sent: true, created_at: at(2026, 11, 15) }),
    // anderer Kunde – zählt nicht
    order({ id: 'o9', customer_id: 'c2', title: 'Fremd', offer_sent: true }),
  ],
  documents: [
    doc({ id: 'a1', kind: 'offer', number: 'AN-2026-0004', order_id: 'o2', issued_on: '2026-11-22', total: 480 }),
    doc({ id: 'r1', kind: 'invoice', number: 'RE-2026-0011', order_id: 'o1', issued_on: '2026-11-01', due_on: '2026-11-23', total: 240 }),
    doc({ id: 'r2', kind: 'invoice', number: 'RE-2026-0003', issued_on: '2026-05-01', due_on: '2026-05-15', paid_at: at(2026, 5, 27), total: 100 }),
    doc({ id: 'r3', kind: 'invoice', number: 'RE-2026-0005', issued_on: '2026-06-01', due_on: '2026-06-15', paid_at: at(2026, 6, 25), total: 100 }),
  ],
  followups: [{ document_id: 'r1', kind: 'reminder', sent_on: '2026-11-28' }],
  events: [
    event({ kind: 'meeting', title: 'Terrasse reinigen', start: at(2026, 12, 3, 10), end: at(2026, 12, 3, 11) }),
    event({ title: 'Besichtigung', start: at(2026, 11, 20, 10), end: at(2026, 11, 20, 11), done: true }),
    event({ title: 'Fremder Termin', start: at(2026, 12, 2, 15), end: at(2026, 12, 2, 16), customerId: 'c2' }),
  ],
  notes: [{ id: 'n1', kind: 'anruf', body: 'Will das Angebot bis Freitag prüfen.\nRuft zurück.', created_at: at(2026, 11, 29, 14) }],
  revenue: 240,
  now: NOW,
};

test('Notizen: Text aufräumen, Art, Sortierung, Kurzfassung', () => {
  // Einrückung am Zeilenanfang bleibt, Leerzeichen am Zeilenende fallen weg
  assert.equal(cleanNote('  a  \n\n\n\n b \r\n'), 'a\n\n b');
  assert.equal(cleanNote('   '), null);
  assert.equal(cleanNote(null), null);
  assert.equal(cleanNote('x'.repeat(2500)).length, 2000);
  assert.equal(parseNoteKind('anruf'), 'anruf');
  assert.equal(parseNoteKind('gespraech'), 'gespraech');
  assert.equal(parseNoteKind('quatsch'), 'notiz');
  assert.deepEqual(
    sortNotes([
      { id: 'a', created_at: '2026-11-01T10:00:00Z' },
      { id: 'b', created_at: '2026-11-03T10:00:00Z' },
    ]).map((n) => n.id),
    ['b', 'a'],
  );
  assert.equal(noteExcerpt('Erste Zeile\nZweite'), 'Erste Zeile');
  assert.equal(noteExcerpt('x'.repeat(100), 10), `${'x'.repeat(9)}…`);
});

test('Zeit: Tage zurück und lesbar', () => {
  assert.equal(daysAgo(at(2026, 12, 2, 0), NOW), 0);
  assert.equal(daysAgo(at(2026, 11, 29, 23), NOW), 3);
  assert.equal(relativeDays(0), 'heute');
  assert.equal(relativeDays(1), 'gestern');
  assert.equal(relativeDays(5), 'vor 5 Tagen');
  assert.equal(relativeDays(21), 'vor 3 Wochen');
  assert.equal(relativeDays(95), 'vor 3 Monaten');
  assert.equal(relativeDays(400), 'vor über einem Jahr');
});

test('Briefing: alles Wichtige vor dem Gespräch', () => {
  const b = buildBriefing(full);
  assert.equal(b.important, 'Ruft lieber nachmittags an.\n\nHund im Garten');
  const text = (key) => b.lines.find((l) => l.key === key)?.text ?? '';
  const tone = (key) => b.lines.find((l) => l.key === key)?.tone;

  assert.match(text('since'), /^Kunde seit März 2026 · 2 Aufträge \(1 läuft\) · 240,00\s€ Umsatz$/);
  assert.match(text('next'), /^Nächster Termin: Morgen, 10:00 Uhr – Erstgespräch „Terrasse reinigen“$/);
  assert.deepEqual(b.next?.kind, 'meeting');
  // Anruf (29.11.) ist neuer als die Besichtigung (20.11.)
  assert.equal(text('last'), 'Letzter Kontakt vor 3 Tagen – Anruf: „Will das Angebot bis Freitag prüfen.“');
  // Angebot vom 22.11. → 10 Tage ohne Antwort
  assert.match(text('offer-o2'), /^Angebot „Terrasse reinigen“ \(480,00\s€\) wartet seit 10 Tagen auf Antwort$/);
  assert.equal(tone('offer-o2'), 'warn');
  // Rechnung fällig 23.11. → 9 Tage überfällig, Zahlungserinnerung am 28.11.
  assert.match(text('invoice-r1'), /^Rechnung RE-2026-0011 über 240,00\s€ ist seit 9 Tagen überfällig · Zahlungserinnerung am 28\.11\.2026$/);
  assert.equal(tone('invoice-r1'), 'warn');
  // bezahlt 12 und 10 Tage nach Frist → im Schnitt 11
  assert.equal(text('pay'), 'Zahlt im Schnitt 11 Tagen nach der Frist (2 Rechnungen)');
  assert.equal(tone('pay'), 'warn');

  assert.deepEqual(b.tips, [
    'Frag nach, ob zum Angebot „Terrasse reinigen“ noch Fragen offen sind – und wann es losgehen kann.',
    'Sprich die offene Rechnung freundlich an, bevor ihr über Neues redet.',
    'Bei neuen Aufträgen: Anzahlung oder kürzere Zahlungsfrist vereinbaren.',
    'Erstgespräch: Frag nach Wunschtermin, Budget und was dem Kunden am wichtigsten ist.',
  ]);
});

test('Briefing ohne Recht „Finanzen“: keine Beträge, keine Rechnungen', () => {
  const b = buildBriefing({ ...full, revenue: null });
  const all = b.lines.map((l) => l.text).join('\n');
  assert.doesNotMatch(all, /€|Rechnung|Zahlt/);
  assert.match(all, /Angebot „Terrasse reinigen“ wartet seit 10 Tagen/);
  assert.ok(!b.tips.some((t) => t.includes('Rechnung') || t.includes('Anzahlung')));
});

test('Briefing: neuer Kunde ohne alles, Stammkunde ohne laufenden Auftrag, pünktlicher Zahler', () => {
  const empty = buildBriefing({ ...full, orders: [], documents: [], followups: [], events: [], notes: [], revenue: 0 });
  assert.deepEqual(
    empty.lines.map((l) => l.text),
    ['Kunde seit März 2026 · noch kein Auftrag', 'Noch kein Kontakt notiert'],
  );
  assert.deepEqual(empty.tips, ['Schreib nach dem Gespräch eine kurze Notiz – beim nächsten Mal steht sie hier.']);
  assert.equal(empty.next, null);

  const repeat = buildBriefing({
    ...full,
    orders: [full.orders[0]],
    documents: [
      doc({ id: 'p1', kind: 'invoice', number: 'RE-1', issued_on: '2026-04-01', due_on: '2026-04-15', paid_at: at(2026, 4, 14), total: 50 }),
      doc({ id: 'p2', kind: 'invoice', number: 'RE-2', issued_on: '2026-05-01', due_on: '2026-05-15', paid_at: at(2026, 5, 16), total: 50 }),
    ],
    events: [],
  });
  assert.equal(repeat.lines.find((l) => l.key === 'pay')?.text, 'Zahlt pünktlich (2 Rechnungen)');
  assert.equal(repeat.lines.find((l) => l.key === 'pay')?.tone, 'good');
  assert.ok(repeat.tips.includes('Biete den nächsten Auftrag an – zuletzt hast du „Hecke schneiden“ gemacht.'));

  // abgelehntes Angebot
  const declined = buildBriefing({
    ...full,
    documents: [doc({ id: 'a1', kind: 'offer', number: 'AN-1', order_id: 'o2', issued_on: '2026-11-22', total: 480, declined_at: at(2026, 11, 25) })],
  });
  assert.equal(declined.lines.find((l) => l.key === 'offer-o2')?.text, 'Angebot „Terrasse reinigen“ wurde online abgelehnt');
});

test('Luna: Welche Kunden meint die Nachricht?', () => {
  const cs = [
    { id: 'c1', name: 'Erika Berg', company: null },
    { id: 'c2', name: 'Peter Müller', company: 'Müller Bau GmbH' },
    { id: 'c3', name: 'Peter Klein', company: null },
  ];
  const ids = (text) => customersMentioned(text, cs).map((c) => c.id);
  assert.deepEqual(ids('Bereite mich auf Erika Berg vor'), ['c1']);
  assert.deepEqual(ids('war gerade bei Frau Berg'), ['c1']);
  assert.deepEqual(ids('Termin mit mueller bau gmbh'), ['c2']);
  assert.deepEqual(ids('Was ist mit Herrn Müller?'), ['c2']);
  // „Peter“ passt zu zwei Kunden → keiner
  assert.deepEqual(ids('Ruf Peter an'), []);
  assert.deepEqual(ids('Wie viel Umsatz diesen Monat?'), []);
});

test('Luna: Eintrag im Verlauf vorschlagen', () => {
  const known = { customers: [{ id: 'c1', name: 'Erika Berg', company: null }], orders: [], documents: [] };
  const run = (...actions) => buildProposals({ actions }, known, '2026-12-02');
  const [p] = run({ type: 'customer_note', customer_note: { customer_name: 'erika berg', kind: 'gespraech', text: '  Will im Frühjahr die Hecke.  ' } });
  assert.equal(p.kind, 'customer_note');
  assert.deepEqual(p.customer, { id: 'c1', name: 'Erika Berg' });
  assert.deepEqual(p.data, { noteKind: 'gespraech', text: 'Will im Frühjahr die Hecke.' });
  assert.equal(proposalLabel(p), 'Gespräch im Verlauf von Erika Berg');
  assert.equal(needsConfirmation(p), false);
  // unbekannte Art → Notiz; leerer Text, unbekannter Kunde, doppelt → nichts
  assert.equal(run({ type: 'customer_note', customer_note: { customer_name: 'Erika Berg', kind: 'brief', text: 'x' } })[0].data.noteKind, 'notiz');
  assert.equal(run({ type: 'customer_note', customer_note: { customer_name: 'Erika Berg', text: '   ' } }).length, 0);
  assert.equal(run({ type: 'customer_note', customer_note: { customer_name: 'Niemand', text: 'x' } }).length, 0);
  const twice = { type: 'customer_note', customer_note: { customer_name: 'Erika Berg', text: 'gleich' } };
  assert.equal(run(twice, twice).length, 1);
  assert.ok(EXECUTION_ORDER.indexOf('customer_note') > EXECUTION_ORDER.indexOf('customer_change'));
});

test('Luna: Kundenakten im Kontext – markiert, gekürzt, ohne Recht „Kunden“ weg', () => {
  const b = buildBriefing(full);
  const files = nexyCustomerFiles([{ name: 'Erika Berg', briefing: b, history: [{ kind: 'anruf', body: 'y'.repeat(500), created_at: at(2026, 11, 29) }] }]);
  const [f] = files;
  assert.equal(f.kunde, `${CUSTOMER_START}Erika Berg${DATA_END}`);
  assert.ok(String(f.wichtig_zu_wissen).startsWith(CUSTOMER_START));
  assert.equal(f.verlauf[0].art, 'Anruf');
  assert.ok(String(f.verlauf[0].text).length < 430);
  assert.equal(f.briefing.length, b.lines.length);
  assert.deepEqual(f.gespraechstipps, b.tips);

  const seller = { company_name: 'GP', small_business: true, vat_rate: 19, payment_days: 14, offer_validity_days: 30 };
  const base = { seller, customers: [], orders: [], documents: [], expenses: [], posts: [], today: NOW };
  assert.equal('kundenakten' in buildNexyContext(base), false);
  const ctx = buildNexyContext({ ...base, customerFiles: files });
  assert.equal(ctx.kundenakten.akten.length, 1);
  assert.equal('kundenakten' in limitNexyContext(ctx, new Set(['kunden'])), false);
  assert.equal('kundenakten' in limitNexyContext(ctx, new Set(['finanzen'])), true);
});
