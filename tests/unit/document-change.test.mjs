// Unit-Tests: vorhandene Angebote/Rechnungen ändern und löschen (App-Logik, Luna, SQL-Text). Start: npm run test:unit
// Das Skript 20261227090000_dokumente_aendern.sql wurde beim Bauen zusätzlich gegen eine echte Datenbank geprüft
// (PGlite, alle Migrationen, zweimal ausgeführt): Rechte im Team, andere Firma, veralteter Stand, angenommenes Angebot.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  buildProposals,
  customerAfter,
  EXECUTION_ORDER,
  openTarget,
  partiesFor,
  proposalLabel,
  proposalProblem,
} from '../../src/features/assistant/assistant-logic.ts';
import { vaultSteps } from '../../src/features/assistant/guide-logic.ts';
import {
  buildNexyContext,
  nexyDocuments,
  nexyNumbers,
  nexyVault,
  relevantDocuments,
} from '../../src/features/assistant/nexy-context.ts';
import { limitNexyContext } from '../../src/features/assistant/nexy-team.ts';
import { needsConfirmation } from '../../src/features/assistant/safety-logic.ts';
import {
  applyDocumentChange,
  changesDocument,
  documentChangeError,
  documentChangeProblems,
  documentChangeRows,
  lockedReason,
  NO_CHANGE,
} from '../../src/features/documents/document-change.ts';
import { computeTotals, EMPTY_SELLER } from '../../src/features/documents/document-logic.ts';

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const TODAY = '2026-12-27';
const seller = { ...EMPTY_SELLER, company_name: 'GP Garten', small_business: false, vat_rate: 19, iban: 'DE1' };
const items = [
  { description: 'Hecke schneiden', details: 'Vorgarten', quantity: 2, unit: 'Std', unit_price: 40 },
  { description: 'Entsorgung', details: null, quantity: 1, unit: 'pauschal', unit_price: 20 },
];
const invoice = (o = {}, data = {}) => ({
  id: 'd1',
  order_id: 'o1',
  customer_id: 'c1',
  kind: 'invoice',
  number: 'RE-2026-0004',
  issued_on: '2026-12-01',
  due_on: '2026-12-15',
  total: 119,
  paid_at: null,
  accepted_at: null,
  changed_at: null,
  data: {
    kind: 'invoice',
    seller,
    buyer: { name: 'Peter Müller', company: null, address: 'Weg 1, 12345 Berlin', email: 'p@x.de' },
    items,
    totals: computeTotals(items, 0, false, 19),
    monthly: false,
    service_date: '2026-11-30',
    service_period: null,
    small_business: false,
    late_notice: true,
    ...data,
  },
  ...o,
});
const change = (o) => ({ ...NO_CHANGE, ...o });
const pos = (o) => ({ nr: null, remove: false, description: null, details: null, quantity: null, unit: null, unit_price: null, ...o });

// ---------------------------------------------------------------------------
// Rechnen
// ---------------------------------------------------------------------------
test('Position ändern: nur das Genannte, Summen neu, Original bleibt', () => {
  const doc = invoice();
  const before = JSON.stringify(doc);
  const next = applyDocumentChange(doc, change({ positions: [pos({ nr: 1, unit_price: 50 })] }));
  assert.deepEqual(next.data.items[0], { ...items[0], unit_price: 50 });
  assert.equal(next.data.totals.net, 120);
  assert.equal(next.total, 142.8);
  assert.equal(next.total, next.data.totals.gross, 'gespeicherter Betrag = Betrag auf dem Dokument');
  assert.equal(JSON.stringify(doc), before);
});

test('Entfernen und hinzufügen: Nummern beziehen sich auf die alte Liste', () => {
  const next = applyDocumentChange(
    invoice(),
    change({ positions: [pos({ nr: 1, remove: true }), pos({ nr: 2, unit_price: 30 }), pos({ description: 'Anfahrt', unit_price: 10 })] }),
  );
  assert.deepEqual(next.data.items.map((i) => [i.description, i.unit_price]), [['Entsorgung', 30], ['Anfahrt', 10]]);
  assert.equal(next.data.totals.net, 40);
});

test('Neues Rechnungsdatum nimmt die Frist mit, eigene Frist gewinnt', () => {
  assert.equal(applyDocumentChange(invoice(), change({ issued_on: '2026-12-10' })).due_on, '2026-12-24');
  assert.equal(applyDocumentChange(invoice(), change({ issued_on: '2026-12-10', due_on: '2026-12-31' })).due_on, '2026-12-31');
  assert.equal(applyDocumentChange(invoice(), change({ due_on: '' })).due_on, null);
});

test('Kunden- und Firmendaten neu übernehmen; Einzelangaben gewinnen', () => {
  const customer = { name: 'Peter Müller', company: 'Müller GmbH', address: 'Neue Str. 2', email: null };
  const next = applyDocumentChange(
    invoice(),
    change({ customer_data: true, buyer_address: 'Dritte Str. 3', company_data: true }),
    { customer, seller: { ...seller, small_business: true, iban: 'DE2' } },
  );
  assert.deepEqual(next.data.buyer, { name: 'Peter Müller', company: 'Müller GmbH', address: 'Dritte Str. 3', email: null });
  assert.equal(next.data.late_notice, false, 'Firmenkunde: kein Hinweis für Privatkunden');
  assert.equal(next.data.seller.iban, 'DE2');
  assert.equal(next.data.small_business, true);
  assert.equal(next.total, 100, 'Kleinunternehmer: keine Umsatzsteuer');
});

test('Leistungsdatum und Zeitraum schließen sich aus', () => {
  const period = { from: '2026-11-01', to: '2026-11-30' };
  const a = applyDocumentChange(invoice(), change({ service_period: period })).data;
  assert.deepEqual([a.service_date, a.service_period], [null, period]);
  const b = applyDocumentChange(invoice({}, { service_date: null, service_period: period }), change({ service_date: '2026-11-05' })).data;
  assert.deepEqual([b.service_date, b.service_period], ['2026-11-05', null]);
});

test('Was im Weg steht: letzte Position, Anschrift, Jahr, Zukunft, Frist, unvollständige Position', () => {
  const problems = (c, current = {}) => documentChangeProblems(invoice(), change(c), current, TODAY).join(' | ');
  assert.equal(problems({ positions: [pos({ nr: 1, unit_price: 50 })] }), '');
  assert.match(problems({ positions: [pos({ nr: 1, remove: true }), pos({ nr: 2, remove: true })] }), /mindestens eine Position/);
  assert.match(problems({ buyer_address: '' }), /Anschrift des Kunden/);
  assert.match(problems({ issued_on: '2025-12-31' }), /Jahr 2026/);
  assert.match(problems({ issued_on: '2026-12-28' }), /Zukunft/);
  assert.match(problems({ due_on: '2026-11-01' }), /Zahlungsfrist/);
  assert.match(problems({ positions: [pos({ description: 'Anfahrt' })] }), /Preis für „Anfahrt“/);
  assert.match(problems({ positions: [pos({ nr: 1, unit_price: -500 })] }), /Gesamtbetrag ab 0/);
  assert.match(problems({ customer_data: true }), /Kunde/);
});

test('Karte: nur Änderungen, am Ende bisher → neu', () => {
  const rows = documentChangeRows(invoice(), change({ positions: [pos({ nr: 1, unit_price: 50 }), pos({ nr: 2, remove: true })] }));
  assert.deepEqual(rows.map((r) => r[0]), ['Position 1', 'Position 2', 'Gesamt']);
  assert.match(rows[1][1], /wird entfernt: Entsorgung/);
  assert.match(rows[2][1], /119,00.*→.*119,00|bleibt/);
  const discount = documentChangeRows(invoice(), change({ discount_percent: 10 }));
  assert.deepEqual(discount[0], ['Rabatt', '10 %']);
  assert.match(discount.at(-1)[1], /119,00.*→.*107,10/);
});

test('Nichts geändert erkannt, auch wenn die Datenbank die Schlüssel umsortiert', () => {
  const doc = invoice();
  const sorted = { ...doc, data: Object.fromEntries(Object.entries(doc.data).reverse()) };
  assert.equal(changesDocument(sorted, change({})), false);
  assert.equal(changesDocument(sorted, change({ buyer_name: 'Petra Müller' })), true);
});

test('Fehler der Datenbank verständlich, fehlendes Skript mit Namen', () => {
  assert.match(documentChangeError({ code: 'PGRST202' }, 'RE-1'), /20261227090000_dokumente_aendern\.sql/);
  assert.match(documentChangeError({ message: 'document_changed' }, 'RE-1'), /inzwischen/);
  assert.match(documentChangeError({ message: 'offer_accepted' }, 'AN-1'), /Vertrag/);
  assert.equal(documentChangeError({ message: 'sonst was' }, 'RE-1'), null);
  assert.equal(lockedReason({ kind: 'invoice', number: 'RE-1', accepted_at: null }), null);
});

// ---------------------------------------------------------------------------
// Luna: Vorschläge
// ---------------------------------------------------------------------------
const customers = [{ id: 'c1', name: 'Peter Müller', company: null, address: 'Weg 1, 12345 Berlin', email: 'p@x.de' }];
const offer = invoice({ id: 'd2', kind: 'offer', number: 'AN-2026-0002', accepted_at: '2026-12-05T10:00:00Z' }, { kind: 'offer' });
const file = { id: 'f1', title: 'Haftpflicht', category: 'versicherung', note: null, valid_until: '2027-01-10', file_path: 'x/f1.pdf', created_at: '2026-01-01T00:00:00Z' };
const number = { id: 'n1', title: 'Betriebsnummer', value: '12345678', note: null };
const known = {
  customers,
  orders: [],
  documents: [invoice(), offer],
  canVault: true,
  vault: [file],
  vaultRefs: { D1: 'f1' },
  numbers: [number],
  numberRefs: { N1: 'n1' },
};
const build = (actions, extra = {}) => buildProposals({ actions: actions.map(([type, data]) => ({ type, [type]: data })) }, { ...known, ...extra }, new Date(2026, 11, 27, 12));

test('Luna ändert eine Rechnung: Nummer zuordnen, nur Unterschiede, immer bestätigen', () => {
  const [p] = build([['document_change', { number: 're-2026-0004', positions: [{ nr: 1, price: '50', unit: 'Std' }], due_on: '2026-12-15' }]]);
  assert.equal(p.kind, 'document_change');
  assert.deepEqual(p.data.positions, [pos({ nr: 1, unit_price: 50 })]);
  assert.equal(p.data.due_on, null, 'Frist war schon so');
  assert.equal(p.document.id, 'd1');
  assert.equal(needsConfirmation(p), true);
  assert.equal(proposalProblem(p, [p]), null);
  assert.equal(proposalLabel(p), 'Rechnung RE-2026-0004 ändern');
});

test('Luna: unbekannte Nummer, nichts geändert, erfundene Position → kein Vorschlag', () => {
  assert.deepEqual(build([['document_change', { number: 'RE-2026-9999', discount: 5 }]]), []);
  assert.deepEqual(build([['document_change', { number: 'RE-2026-0004', discount: 0 }]]), []);
  assert.deepEqual(build([['document_change', { number: 'RE-2026-0004', positions: [{ nr: 9, price: 5 }] }]]), []);
  assert.deepEqual(build([['document_change', { number: 'RE-2026-0004', vat_rate: 25 }]]), []);
  assert.deepEqual(build([['document_delete', { number: 'RE-2026-9999' }]]), []);
});

test('Luna: eine einzige Position braucht keine Nummer', () => {
  const single = invoice({}, { items: [items[0]] });
  const [p] = build([['document_change', { number: 'RE-2026-0004', positions: [{ price: 60 }] }]], { documents: [single] });
  assert.deepEqual(p.data.positions, [pos({ nr: 1, unit_price: 60 })]);
});

test('Luna löscht: bestätigen, einmal je Dokument, Löschen schlägt Ändern', () => {
  const list = build([
    ['document_change', { number: 'RE-2026-0004', discount: 5 }],
    ['document_delete', { number: 'RE-2026-0004' }],
    ['document_delete', { number: 'RE-2026-0004' }],
  ]);
  assert.deepEqual(list.map((p) => p.kind), ['document_delete']);
  assert.equal(needsConfirmation(list[0]), true);
  assert.equal(proposalLabel(list[0]), 'Rechnung RE-2026-0004 löschen');
});

test('Angenommenes Angebot und fehlendes Recht sperren Ändern und Löschen', () => {
  for (const type of ['document_change', 'document_delete']) {
    const [accepted] = build([[type, { number: 'AN-2026-0002', discount: 5 }]]);
    assert.match(proposalProblem(accepted, [accepted]), /Vertrag/);
    const [noRight] = build([[type, { number: 'RE-2026-0004', discount: 5 }]], { canDocuments: false });
    assert.match(proposalProblem(noRight, [noRight]), /nicht freigeschaltet/);
  }
});

test('Adresse ändern + auf Rechnung übernehmen in einer Nachricht: neue Anschrift zählt', () => {
  const list = build([
    ['customer_change', { customer_name: 'Peter Müller', address: 'Neue Str. 2, 10115 Berlin' }],
    ['document_change', { number: 'RE-2026-0004', customer_data: true }],
  ]);
  assert.deepEqual(list.map((p) => p.kind), ['customer_change', 'document_change']);
  const parties = partiesFor(list[1], list, seller, customers);
  assert.equal(parties.customer.address, 'Neue Str. 2, 10115 Berlin');
  assert.equal(applyDocumentChange(list[1].document, list[1].data, parties).data.buyer.address, 'Neue Str. 2, 10115 Berlin');
  // abgewählt → zählt nicht
  assert.equal(customerAfter(customers[0], [{ ...list[0], include: false }]).address, customers[0].address);
  assert.ok(EXECUTION_ORDER.indexOf('customer_change') < EXECUTION_ORDER.indexOf('document_change'));
  assert.ok(EXECUTION_ORDER.indexOf('company_change') < EXECUTION_ORDER.indexOf('document_change'));
  assert.ok(EXECUTION_ORDER.indexOf('document_change') < EXECUTION_ORDER.indexOf('mark_paid'));
  assert.ok(EXECUTION_ORDER.indexOf('document_delete') < EXECUTION_ORDER.indexOf('order_delete'));
});

test('Unterlagen und Nummern der Firma: ändern, löschen, nur Inhaber', () => {
  const list = build([
    ['vault_change', { ref: 'D1', valid_until: '2028-01-10', title: 'Haftpflicht' }],
    // gibt es nicht
    ['vault_change', { ref: 'D7', remove: true }],
    ['number_change', { ref: 'n1', remove: true }],
    ['number_new', { title: 'Kundennummer', value: '4711' }],
  ]);
  assert.deepEqual(list.map((p) => p.kind), ['vault_change', 'number_change', 'number_new']);
  const [v, rm, n] = list;
  assert.deepEqual([v.data.title, v.data.valid_until], [null, '2028-01-10']);
  assert.equal(needsConfirmation(v), true);
  assert.equal(needsConfirmation(rm), true);
  assert.equal(needsConfirmation(n), false);
  assert.equal(vaultSteps(v)[0].do, 'go');
  assert.equal(openTarget({ ref: 'D1' }, known)?.href, '/dokumente');
  assert.equal(openTarget({ ref: 'N1' }, known)?.href, '/dokumente?ansicht=nummern');

  const staff = build(
    [['vault_change', { ref: 'D1', remove: true }], ['number_new', { title: 'X', value: '1' }]],
    { canVault: false, vault: undefined, vaultRefs: undefined, numbers: undefined, numberRefs: undefined },
  );
  assert.deepEqual(staff.map((p) => p.kind), ['number_new']);
  assert.match(proposalProblem(staff[0], staff), /Inhaber/);
});

// ---------------------------------------------------------------------------
// Luna: was sie mitbekommt
// ---------------------------------------------------------------------------
test('Genannte Dokumente zuerst, dann die neuesten', () => {
  const docs = [9, 8, 7, 4].map((n) => invoice({ id: `d${n}`, number: `RE-2026-000${n}`, customer_id: n === 7 ? 'c1' : 'c9' }));
  const first = (text, max = 8) => relevantDocuments(docs, customers, [text], max).map((d) => d.id);
  assert.equal(first('Ändere RE-2026-0004')[0], 'd4');
  assert.equal(first('Lösch die Rechnung 4')[0], 'd4');
  assert.equal(first('Rechnung von Peter Müller')[0], 'd7');
  assert.deepEqual(first('Hallo', 2), ['d9', 'd8']);
});

test('dokument_details: Positionen mit Nummer, ohne Anschrift und E-Mail', () => {
  const [d] = nexyDocuments([invoice()]);
  assert.deepEqual(d.positionen[0], { nr: 1, titel: 'Hecke schneiden', beschreibung: 'Vorgarten', menge: 2, einheit: 'Std', preis: 40 });
  assert.equal(d.gesamt, 119);
  assert.ok(!/Weg 1|p@x\.de|DE1/.test(JSON.stringify(d)));
  assert.match(nexyDocuments([offer])[0].stand, /angenommen/);
});

test('Unterlagen ohne Notiztext, Nummern ohne die Nummer', () => {
  const v = nexyVault([{ ...file, note: 'Police liegt im Tresor' }], TODAY);
  assert.deepEqual(v.entries, [{ ref: 'D1', titel: 'Haftpflicht', bereich: 'Versicherungen', gueltig_bis: '2027-01-10', hat_notiz: true }]);
  assert.deepEqual(v.refs, { D1: 'f1' });
  const n = nexyNumbers([number]);
  assert.ok(!JSON.stringify(n.entries).includes('12345678'));
  assert.deepEqual(n.refs, { N1: 'n1' });
});

test('Übersicht: neue Listen nur, wenn es sie gibt; ohne Recht keine Dokument-Inhalte', () => {
  const base = { seller, customers: [], orders: [], documents: [], expenses: [], posts: [], today: new Date(2026, 11, 27, 12) };
  const empty = buildNexyContext(base);
  assert.ok(!('unterlagen' in empty) && !('nummern' in empty) && !('dokument_details' in empty));
  const full = buildNexyContext({ ...base, documentDetails: nexyDocuments([invoice()]), vaultList: [{ ref: 'D1' }], numberList: [] });
  assert.equal(full.dokument_details.length, 1);
  assert.deepEqual(full.nummern, []);
  assert.equal(limitNexyContext(full, new Set(['dokumente'])).dokument_details, undefined);
});

// ---------------------------------------------------------------------------
// Server-Funktion und Skript
// ---------------------------------------------------------------------------
test('Server und App kennen dieselben Dokument-Aktionen', () => {
  const server = read('supabase/functions/assistant/index.ts');
  for (const kind of ['document_change', 'document_delete', 'vault_change', 'number_new', 'number_change']) {
    assert.match(server, new RegExp(`\\n  ${kind}: \\[`), kind);
    assert.match(server, new RegExp(`\\n   - ${kind} – `), `${kind} erklärt`);
  }
  assert.doesNotMatch(server, /nicht mehr änderbar|Rechnungen lassen sich nicht löschen/);
});

test('Skript: nur über die Funktionen, bisheriger Stand vor jeder Änderung', () => {
  const sql = read('supabase/migrations/20261227090000_dokumente_aendern.sql').replace(/--.*$/gm, '');
  assert.match(sql, /add column if not exists changed_at/);
  assert.match(sql, /revoke all on public\.document_history from public, anon, authenticated;\s*grant select on public\.document_history to authenticated;/);
  assert.match(sql, /to_jsonb\(d\) - 'public_token'/);
  assert.doesNotMatch(sql, /grant (update|delete|insert|all)/i, 'keine direkten Schreibrechte');
  for (const f of ['change_document', 'delete_document']) {
    const body = sql.match(new RegExp(`function public\\.${f}\\(([\\s\\S]*?)\\n\\$\\$;`))[0];
    assert.match(body, /security definer\s+set search_path = ''/, f);
    assert.ok(body.indexOf('nexora_document_archive') < body.search(/update public\.documents|delete from public\.documents/), f);
    assert.match(sql, new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon;`), f);
  }
  assert.match(sql, /revoke all on function public\.nexora_document_archive\([^)]*\) from public, anon, authenticated;/);
  for (const e of ['role_forbidden:dokumente', 'document_not_found', 'document_changed', 'offer_accepted']) assert.ok(sql.includes(e), e);
});
