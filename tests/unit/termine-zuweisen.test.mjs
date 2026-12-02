// Unit-Tests: Termine im Arbeitsplan an Leute geben (Skript 20261209090000_termine_zuweisen.sql). Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { buildEvents } from '../../src/features/appointments/appointment-logic.ts';
import { layoutPlanImage } from '../../src/features/team/plan-image-logic.ts';
import {
  calendarPicks,
  moveEnd,
  pickLabel,
  myPlanJobs,
  parsePlanSnapshot,
  planJobShowsCrew,
  planJobTitle,
  planSnapshot,
  planTimeLabel,
  samePlan,
  terminJobs,
  terminTimes,
} from '../../src/features/team/staff-logic.ts';

const MON = '2026-11-23';
const SUN = '2026-11-29';
/** lokale Zeit → ISO (wie die App speichert) */
const at = (day, hm) => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = hm.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).toISOString();
};
const termin = (over = {}) => ({
  id: 't1',
  title: 'Besichtigung Müller',
  starts_at: at('2026-11-25', '10:00'),
  ends_at: at('2026-11-25', '11:30'),
  all_day: false,
  location: 'Gartenweg 3, Bonn',
  notes: null,
  assignees: ['lisa'],
  ...over,
});
const shift = (over = {}) => ({
  id: 's1',
  member_id: 'max',
  day: '2026-11-25',
  starts_at: '07:00:00',
  ends_at: '16:00:00',
  note: null,
  site: 'Baustelle A',
  address: null,
  assignment_id: 'a1',
  is_lead: false,
  ...over,
});
const names = { max: 'Max', lisa: 'Lisa', tom: 'Tom' };

test('terminJobs: nur Termine mit Leuten, in der Woche, lokale Uhrzeit', () => {
  const list = [
    termin(),
    termin({ id: 'ohne', assignees: [] }),
    termin({ id: 'alt', assignees: null }),
    termin({ id: 'davor', starts_at: at('2026-11-22', '10:00'), ends_at: null }),
    termin({ id: 'ganz', title: 'Messe', starts_at: at('2026-11-25', '00:00'), ends_at: null, all_day: true, assignees: ['tom', 'tom', 'max'] }),
    termin({ id: 'ohneEnde', starts_at: at('2026-11-27', '14:00'), ends_at: null, location: '  ' }),
  ];
  const jobs = terminJobs(list, MON, SUN);
  assert.deepEqual(jobs.map((j) => j.id), ['ganz', 't1', 'ohneEnde']);
  assert.equal(jobs[0].all_day, true);
  assert.deepEqual(jobs[0].members, ['tom', 'max'], 'doppelte fallen raus');
  assert.equal(jobs[1].day, '2026-11-25');
  assert.equal(jobs[1].starts_at, '10:00');
  assert.equal(jobs[1].ends_at, '11:30');
  assert.equal(jobs[1].key, 't:t1');
  assert.equal(jobs[2].ends_at, '15:00', 'ohne Ende: 1 Stunde');
  assert.equal(jobs[2].location, null);
});

test('terminTimes: lokale Zeit, Ende muss nach dem Beginn liegen, ganztägig ohne Ende', () => {
  assert.deepEqual(terminTimes('2026-11-25', '10:00', '11:30', false), {
    starts_at: at('2026-11-25', '10:00'),
    ends_at: at('2026-11-25', '11:30'),
    all_day: false,
  });
  assert.equal(terminTimes('2026-11-25', '10:00', '10:00', false), null);
  assert.equal(terminTimes('2026-11-25', '22:00', '01:00', false), null);
  assert.deepEqual(terminTimes('2026-11-25', '10:00', '09:00', true), { starts_at: at('2026-11-25', '00:00'), ends_at: null, all_day: true });
  // hin und zurück
  const t = terminTimes('2026-11-26', '08:15', '09:45', false);
  const [job] = terminJobs([termin({ ...t, id: 'x' })], MON, SUN);
  assert.equal(job.day, '2026-11-26');
  assert.equal(`${job.starts_at}-${job.ends_at}`, '08:15-09:45');
});

test('moveEnd: Dauer bleibt, höchstens bis 23:59', () => {
  assert.equal(moveEnd('09:00', '10:30', '14:00'), '15:30');
  assert.equal(moveEnd('09:00', '08:00', '14:00'), '15:00', 'kaputte Dauer → 1 Std.');
  assert.equal(moveEnd('09:00', '11:00', '23:00'), '23:59');
  assert.equal(moveEnd('09:00', '10:00', '23:59'), '10:00', 'kein Platz mehr: Ende bleibt');
});

test('planSnapshot: Termine stehen im Plan, nach Uhrzeit zwischen den Einsätzen', () => {
  const termine = terminJobs(
    [termin(), termin({ id: 'ganz', title: 'Messe', starts_at: at('2026-11-25', '00:00'), ends_at: null, all_day: true, assignees: ['tom'] })],
    MON,
    SUN,
  );
  const plan = planSnapshot(MON, [shift(), shift({ id: 's2', starts_at: '12:00:00', ends_at: '18:00:00', assignment_id: 'a2', member_id: 'tom' })], [], names, () => null, termine);
  const wed = plan.days.find((d) => d.day === '2026-11-25');
  assert.deepEqual(
    wed.jobs.map((j) => planJobTitle(j, (id) => names[id])),
    ['Termin: Messe', 'Baustelle A', 'Termin: Besichtigung Müller', 'Baustelle A'],
  );
  const besichtigung = wed.jobs[2];
  assert.equal(besichtigung.kind, 'termin');
  assert.equal(besichtigung.address, 'Gartenweg 3, Bonn');
  assert.deepEqual(besichtigung.members, ['lisa']);
  assert.equal(planTimeLabel(wed.jobs[0]), 'Ganztägig');
  assert.equal(planTimeLabel(besichtigung), '10:00 – 11:30');
  assert.equal(planJobShowsCrew(besichtigung), true);
  assert.equal(plan.people.lisa, 'Lisa');

  // gespeichert und wieder gelesen: gleich
  const back = parsePlanSnapshot(JSON.parse(JSON.stringify(plan)));
  assert.deepEqual(back, plan);
  assert.equal(samePlan(back, plan), true);
  // Lisa sieht ihren Termin auf der Startseite
  assert.deepEqual(myPlanJobs(plan, 'lisa').map((j) => j.title), ['Besichtigung Müller']);
  // Termin geändert → Plan geändert
  const later = planSnapshot(MON, [shift(), shift({ id: 's2', starts_at: '12:00:00', ends_at: '18:00:00', assignment_id: 'a2', member_id: 'tom' })], [], names, () => null, termine.slice(1));
  assert.equal(samePlan(plan, later), false);
});

test('planSnapshot ohne Termine bleibt wie vorher (ältere Pläne gelten als unverändert)', () => {
  const before = planSnapshot(MON, [shift()], [], names);
  const now = planSnapshot(MON, [shift()], [], names, () => null, []);
  assert.equal(JSON.stringify(before), JSON.stringify(now));
  assert.equal(JSON.stringify(now).includes('kind'), false);
});

test('Plan-Bild schreibt Termine mit „Termin:“ und den Leuten', () => {
  const plan = planSnapshot(MON, [], [], names, () => null, terminJobs([termin()], MON, SUN));
  const drawing = layoutPlanImage({ plan, company: { name: 'GP', lines: [] }, version: 1, publishedAt: new Date().toISOString(), accent: '#2FE39A' });
  const texts = drawing.items.filter((i) => i.t === 'text').map((i) => i.text);
  assert.ok(texts.includes('Termin: Besichtigung Müller'));
  assert.ok(texts.includes('10:00 – 11:30'));
  assert.ok(texts.includes('Lisa'));
});

test('Termine-Liste weiß, wer den Termin übernimmt', () => {
  const [e] = buildEvents([], [], [{ ...termin(), customer_id: null, done: false, created_at: '', updated_at: '' }]);
  assert.deepEqual(e.assignees, ['lisa']);
  const [plain] = buildEvents([], [], [{ ...termin({ assignees: [] }), customer_id: null, done: false, created_at: '', updated_at: '' }]);
  assert.equal('assignees' in plain, false);
});

test('Skript: Zuweisung nur mit Personal, nur Leute aus der Firma, nur Business/Teams', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261209090000_termine_zuweisen.sql', import.meta.url), 'utf8');
  assert.match(sql, /add column if not exists assignees uuid\[\] not null default '\{\}'/);
  assert.match(sql, /nexora_may_in\(new\.user_id, 'personal', 'write'\)/);
  assert.match(sql, /nexora_in_company\(new\.user_id, a\)/);
  assert.match(sql, /nexora_team_plan_ok\(new\.user_id\)/);
  assert.match(sql, /raise exception 'assignee_not_member'/);
  assert.match(sql, /^begin;$/m);
  assert.match(sql, /^commit;$/m);
});

// ---------------------------------------------------------------------------
// Termine aus dem Kalender im Arbeitsplan übernehmen
// ---------------------------------------------------------------------------
const order = (over = {}) => ({
  id: 'o1',
  title: 'Hecke schneiden',
  customer_id: 'k1',
  meeting_at: at('2026-11-25', '09:00'),
  execution_at: at('2026-11-25', '13:00'),
  meeting_done: false,
  completed: false,
  cancelled: false,
  ...over,
});
const customers = [{ id: 'k1', name: 'Müller', address: 'Gartenweg 3, Bonn', phone: null }];
const appt = (over = {}) => ({ ...termin({ assignees: [], location: null }), customer_id: null, done: false, created_at: '', updated_at: '', ...over });

test('calendarPicks: was an dem Tag im Kalender steht und noch nicht im Plan ist', () => {
  const events = buildEvents(
    [order(), order({ id: 'o2', title: 'Rasen', meeting_at: null, execution_at: at('2026-11-25', '15:00') })],
    customers,
    [
      appt(), // 10:00–11:30, noch niemandem gegeben
      appt({ id: 'schon', title: 'Schon vergeben', assignees: ['lisa'] }),
      appt({ id: 'erledigt', title: 'Erledigt', done: true }),
      appt({ id: 'morgen', title: 'Morgen', starts_at: at('2026-11-26', '10:00'), ends_at: null }),
      appt({ id: 'ganz', title: 'Messe', starts_at: at('2026-11-25', '00:00'), ends_at: null, all_day: true }),
    ],
  );
  const picks = calendarPicks(events, '2026-11-25', ['o2']);
  assert.deepEqual(
    picks.map((p) => `${p.kind}:${p.title}`),
    ['appointment:Messe', 'meeting:Hecke schneiden', 'appointment:Besichtigung Müller', 'execution:Hecke schneiden'],
    'vergebene, erledigte, andere Tage und Aufträge mit Einsatz fallen weg',
  );
  const [ganz, gespraech, besichtigung, ausfuehrung] = picks;
  assert.equal(ganz.all_day, true);
  assert.equal(`${gespraech.starts_at}-${gespraech.ends_at}`, '09:00-10:00');
  assert.equal(gespraech.location, 'Gartenweg 3, Bonn', 'Adresse vom Kunden');
  assert.equal(gespraech.orderId, 'o1');
  assert.equal(`${besichtigung.starts_at}-${besichtigung.ends_at}`, '10:00-11:30');
  assert.equal(besichtigung.appointmentId, 't1');
  assert.equal(`${ausfuehrung.starts_at}-${ausfuehrung.ends_at}`, '13:00-15:00');
  assert.equal(pickLabel(gespraech), '09:00 · Erstgespräch · Hecke schneiden · Müller');
  assert.equal(pickLabel(ganz), 'Ganztägig · Termin · Messe');
  assert.equal(pickLabel(besichtigung), '10:00 · Termin · Besichtigung Müller');
});

test('übernommenes Erstgespräch steht im Kalender nur einmal (als Termin)', () => {
  const before = buildEvents([order()], customers, []);
  assert.equal(before.filter((e) => e.kind === 'meeting').length, 1);
  const times = terminTimes('2026-11-25', '09:00', '10:00', false);
  const copy = appt({ id: 'eg', title: 'Erstgespräch: Hecke schneiden', ...times, customer_id: 'k1', assignees: ['lisa'] });
  const after = buildEvents([order()], customers, [copy]);
  assert.equal(after.filter((e) => e.kind === 'meeting').length, 0);
  assert.deepEqual(after.filter((e) => e.kind === 'appointment').map((e) => e.title), ['Erstgespräch: Hecke schneiden']);
  assert.equal(after.filter((e) => e.kind === 'execution').length, 1, 'die Ausführung bleibt');
  // anderer Kunde oder andere Zeit: beides bleibt
  assert.equal(buildEvents([order()], customers, [{ ...copy, customer_id: 'k2' }]).filter((e) => e.kind === 'meeting').length, 1);
  assert.equal(
    buildEvents([order()], customers, [{ ...copy, ...terminTimes('2026-11-25', '09:30', '10:00', false) }]).filter((e) => e.kind === 'meeting').length,
    1,
  );
  // und im Plan ist es kein Vorschlag mehr
  assert.equal(calendarPicks(after, '2026-11-25').some((p) => p.kind === 'meeting' || p.appointmentId === 'eg'), false);
});
