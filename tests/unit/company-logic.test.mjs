// Unit-Tests: mehrere Firmen in einem Konto. Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  canAddCompany,
  chooseCompany,
  companyErrorText,
  CompanyLoads,
  JOIN_HIDE_WARNING,
  JOIN_TEAM_POINTS,
  joinCodeReady,
  joinHidesOwnCompany,
  profilePrefillAllowed,
  normalizeJoinCode,
  parseCompanies,
} from '../../src/features/companies/company-logic.ts';
import { COMPARISON, EXTRA_COMPANY_PRICE, formatPrice } from '../../src/features/plan/plan-logic.ts';

const A = 'aaaaaaaa-0000-0000-0000-000000000000';
const X = 'bbbbbbbb-0000-0000-0000-000000000000';
const T = 'cccccccc-0000-0000-0000-000000000000';

const raw = (o = {}) => ({
  default_id: A,
  extra_allowed: 1,
  extra_used: 1,
  companies: [
    { id: A, name: 'Grau Gartenservice', primary: true, role: 'owner' },
    { id: X, name: 'Lunaxora GbR', primary: false, role: 'owner' },
    { id: T, name: '  ', primary: true, role: 'member' },
  ],
  ...o,
});

test('parseCompanies liest die Antwort der Datenbank', () => {
  const c = parseCompanies(raw());
  assert.equal(c.defaultId, A);
  assert.equal(c.extraAllowed, 1);
  assert.equal(c.extraUsed, 1);
  assert.deepEqual(c.list.map((x) => x.id), [A, X, T]);
  assert.equal(c.list[2].name, 'Firma ohne Namen');
  assert.equal(c.list[2].role, 'member');
  assert.equal(parseCompanies(null), null);
  assert.equal(parseCompanies({ companies: [] }), null);
  assert.equal(parseCompanies(raw({ extra_allowed: -3, extra_used: 'x' })).extraAllowed, 0);
  assert.deepEqual(parseCompanies(raw({ companies: [null, { name: 'ohne id' }] })).list, []);
});

test('chooseCompany: gewünschte Firma nur, solange man dazugehört', () => {
  const c = parseCompanies(raw());
  assert.deepEqual(chooseCompany(c, X, A), { id: X, header: X });
  // Die Kopfzeile nennt immer die offene Firma – auch die Standard-Firma (mehrere Teams: die
  // Standard-Firma kann sich auf dem Server ändern, ohne Kopfzeile landeten Einträge im anderen Team)
  assert.deepEqual(chooseCompany(c, null, A), { id: A, header: A });
  assert.deepEqual(chooseCompany(c, A, A), { id: A, header: A }, 'Standard-Firma mit Kopfzeile');
  assert.deepEqual(chooseCompany(c, 'weg', A), { id: A, header: A }, 'nicht mehr dabei -> Standard');
  assert.deepEqual(chooseCompany(parseCompanies(raw({ default_id: T })), null, A), { id: T, header: T }, 'Teammitglied: Standard = Team');
});

test('chooseCompany offline / ohne Skript: gemerkte Firma oder gar keine Kopfzeile', () => {
  assert.deepEqual(chooseCompany(null, X, A), { id: X, header: X });
  assert.deepEqual(chooseCompany(null, null, A), { id: A, header: null });
});

test('canAddCompany: nur mit freier gebuchter Firma', () => {
  assert.equal(canAddCompany(parseCompanies(raw())), false);
  assert.equal(canAddCompany(parseCompanies(raw({ extra_allowed: 2 }))), true);
  assert.equal(canAddCompany(null), false);
});

test('Fehlertexte', () => {
  assert.match(companyErrorText('company_limit'), /dazugebucht/);
  assert.match(companyErrorText('invalid_name'), /Namen/);
  assert.match(companyErrorText('boom'), /Technische Details: boom/);
});

test('Preis weitere Firma: 9,99 € im Monat, Jahr = 10 Monate, in Vergleich und Datenbank gleich', () => {
  assert.equal(formatPrice(EXTRA_COMPANY_PRICE.month).replace(/\s/g, ' '), '9,99 €');
  assert.equal(Math.round(EXTRA_COMPANY_PRICE.year * 100), 10 * Math.round(EXTRA_COMPANY_PRICE.month * 100));
  const row = COMPARISON.find((r) => r.label.startsWith('Weitere Firma'));
  assert.deepEqual([row.free, row.pro, row.business], [false, '9,99 €', '9,99 €']);
  const sql = readFileSync(new URL('../../supabase/migrations/20261127090000_mehrere_firmen.sql', import.meta.url), 'utf8');
  assert.match(sql, /9,99 €/);
  assert.match(sql, /x-lunaxora-company/);
});

test('companyFetch: Firma nur an Datenbank und Funktionen, nie an Anmeldung/Speicher', async () => {
  const { COMPANY_HEADER, companyFetch, setCompanyHeader } = await import('../../src/lib/company-header.ts');
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    seen.push({ url: String(input), headers: new Headers(init?.headers) });
    return new Response('{}');
  };
  try {
    const base = 'https://x.supabase.co';
    setCompanyHeader(null);
    await companyFetch(`${base}/rest/v1/customers`, { headers: { apikey: 'k' } });
    assert.equal(seen.at(-1).headers.get(COMPANY_HEADER), null, 'ohne Auswahl keine Kopfzeile');

    setCompanyHeader(X);
    await companyFetch(`${base}/rest/v1/rpc/my_plan`, { method: 'POST', headers: { apikey: 'k', Authorization: 'Bearer t' } });
    assert.equal(seen.at(-1).headers.get(COMPANY_HEADER), X);
    assert.equal(seen.at(-1).headers.get('authorization'), 'Bearer t', 'andere Kopfzeilen bleiben');
    await companyFetch(`${base}/functions/v1/assistant`, { headers: new Headers({ apikey: 'k' }) });
    assert.equal(seen.at(-1).headers.get(COMPANY_HEADER), X);
    await companyFetch(`${base}/auth/v1/token?grant_type=refresh_token`, { headers: { apikey: 'k' } });
    assert.equal(seen.at(-1).headers.get(COMPANY_HEADER), null, 'Anmeldung ohne Firma');
    await companyFetch(`${base}/storage/v1/object/receipts/a.jpg`, {});
    assert.equal(seen.at(-1).headers.get(COMPANY_HEADER), null, 'Speicher ohne Firma');
  } finally {
    setCompanyHeader(null);
    globalThis.fetch = original;
  }
});

test('Team beitreten (Profil → Firmen): Code wie die Datenbank, Knopf erst ab 6 Zeichen', () => {
  assert.equal(normalizeJoinCode('7k2p 9qxa'), '7K2P9QXA');
  assert.equal(normalizeJoinCode(' 7K2P-9QXA '), '7K2P9QXA');
  assert.equal(normalizeJoinCode('7k2p\t9qxa\n'), '7K2P9QXA');
  assert.equal(joinCodeReady('7K2P9'), false);
  assert.equal(joinCodeReady('7K 2P-9'), false);
  assert.equal(joinCodeReady('7k2p9q'), true);
  assert.equal(joinCodeReady('7K2P9QXA'), true);
  assert.equal(joinCodeReady(''), false);
  // Hinweise: bestehende Firmen/Teams bleiben, Wechseln unter Profil → Firmen
  assert.ok(JOIN_TEAM_POINTS.some((p) => /bisherigen Teams und Daten bleiben/.test(p)));
  assert.ok(JOIN_TEAM_POINTS.some((p) => /Profil → Firmen/.test(p)));
});

test('Profil → Firmen: Knopf „Team beitreten“ für alle, Seite ruft team_join und öffnet die neue Firma', () => {
  const card = readFileSync(new URL('../../src/features/companies/companies-card.tsx', import.meta.url), 'utf8');
  assert.match(card, /router\.push\('\/profil\/team-beitreten'\)/);
  assert.match(card, /'Einem weiteren Team beitreten' : 'Einem Team beitreten'/);
  // nicht an ein Abo gebunden: steht außerhalb der Firmen-Liste und ohne canAdd/paid-Bedingung
  const link = card.slice(card.indexOf("'/profil/firma-hinzufuegen'"), card.indexOf("'/profil/team-beitreten'"));
  assert.doesNotMatch(link, /canAdd|paid|pro\b/);
  const route = readFileSync(new URL('../../src/app/(app)/(tabs)/profil/team-beitreten.tsx', import.meta.url), 'utf8');
  assert.match(route, /JoinTeamScreen/);
  const screen = readFileSync(new URL('../../src/features/companies/join-team-screen.tsx', import.meta.url), 'utf8');
  assert.match(screen, /await teamJoin\(code\)/);
  assert.match(screen, /await reload\(r\.companyId\)/);
  // Einladungstext zeigt auf den Weg, der für alle klappt
  const team = readFileSync(new URL('../../src/features/team/team-screen.tsx', import.meta.url), 'utf8');
  assert.match(team, /Profil → Firmen → „Team beitreten“/);
});

test('Mehrere Teams (20261223090000_mehrere_teams.sql): eigene Firma bleibt, nie ins falsche Team, schon Mitglied', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261223090000_mehrere_teams.sql', import.meta.url), 'utf8');
  // eine Regel für Firmenliste und Standard-Firma: genutzte eigene Firma (Daten oder bezahltes Abo) bleibt sichtbar
  assert.match(sql, /function public\.nexora_own_company_shown\(p_user uuid\)/);
  assert.match(sql, /nexora_plan\(p_user\) in \('pro', 'business', 'teams'\)/);
  // nur bezahlte Abos – Tester-Codes/Gutscheine (voucher), Admin und Testphase zählen nicht
  assert.match(sql, /s\.source in \('stripe', 'apple', 'google'\)/);
  for (const t of ['customers', 'orders', 'documents', 'expenses']) assert.match(sql, new RegExp(`public\\.${t} t where t\\.user_id = p_user`));
  // Standard-Firma hängt NICHT an Daten/Abo (sonst landen Teammitglieder still in der eigenen Firma)
  assert.match(sql, /when public\.nexora_own_company_first\(p_user\) then p_user/);
  assert.match(sql, /revoke all on function public\.nexora_own_company_first\(uuid\) from public, anon, authenticated/);
  assert.match(sql, /x\.owner_id = uid and \(x\.id <> uid or v_own\)/);
  assert.match(sql, /revoke all on function public\.nexora_own_company_shown\(uuid\) from public, anon, authenticated/);
  // genannte Firma ohne Zugriff -> eigene erste Firma, nicht die Standard-Firma (anderes Team)
  const ws = sql.slice(sql.indexOf('function public.nexora_workspace()'), sql.indexOf('revoke all on function public.nexora_workspace()'));
  assert.match(ws, /if public\.nexora_can_access\(h::uuid\) then\s+return h::uuid;\s+end if;[\s\S]*?return uid;/);
  // schon im Team: Fehler vor dem Einfügen (Code bleibt unbenutzt) und vor „schon benutzt/abgelaufen“
  const tj = sql.slice(sql.indexOf('function public.team_join(p_code text)'));
  assert.ok(tj.indexOf("'already_member'") > 0 && tj.indexOf("'already_member'") < tj.indexOf('insert into public.team_members'));
  assert.ok(tj.indexOf("'already_member'") < tj.indexOf('update public.team_invites set accepted_by'));
  assert.ok(tj.indexOf("'already_member'") < tj.indexOf('inv.accepted_by is not null'));
  // genutzt = auch Termine, Aufgaben usw.; die App erfährt own_kept; Kosten-Übersicht folgt der Standard-Firma
  for (const t of ['appointments', 'todos', 'goals', 'inventory_items', 'social_posts']) assert.match(sql, new RegExp(`public\\.${t} t where t\\.user_id = p_user`));
  assert.match(sql, /'own_kept', v_used/);
  assert.match(sql, /v_used := public\.nexora_own_company_used\(uid\)/);
  // offene eigene Firma bleibt gelistet; Liste über Indizes statt über alle Firmen
  assert.match(sql, /v_own := public\.nexora_own_company_shown\(uid\) or lower\(trim\(coalesce\(h, ''\)\)\) = uid::text/);
  assert.match(sql, /where c\.id in \(select x\.id from public\.companies x where x\.owner_id = uid/);
  assert.match(sql, /c\.id = public\.nexora_default_company\(p_user\)\),\s+p_user\);\s+exception when undefined_table/);
  // App: Fehlertext, Gerätesperre mit Firmenwechsel, Weg zum Beitreten auch im Team-Bereich
  const provider = readFileSync(new URL('../../src/features/team/team-provider.tsx', import.meta.url), 'utf8');
  assert.match(provider, /already_member: 'Du bist schon in diesem Team/);
  const gate = readFileSync(new URL('../../src/features/team/device-gate.tsx', import.meta.url), 'utf8');
  assert.match(gate, /onPress=\{\(\) => switchTo\(c\.id\)\}/);
  // Netzfehler nach dem Beitreten: gewünschte Firma trotzdem öffnen
  const companyProvider = readFileSync(new URL('../../src/features/companies/company-provider.tsx', import.meta.url), 'utf8');
  assert.match(companyProvider, /if \(want\) select\(null, want\);/);
  // Firmenliste jede Minute neu (Entfernen/Beitreten auf einem anderen Gerät, auch bei offener App)
  assert.match(companyProvider, /const timer = setInterval\(\(\) => void reload\(\), CHECK_EVERY_MS\)/);
  assert.match(companyProvider, /clearInterval\(timer\)/);
  // nur die neueste Antwort zählt; Hintergrund-Nachsehen erst nach dem ersten Laden; nicht nach Abmelden
  assert.match(companyProvider, /const seq = loads\.start\(o\);/);
  // Kaltstart: gemerkte Firma als Kopfzeile VOR der ersten Liste
  assert.match(companyProvider, /setCompanyHeader\(stored\);\s+const r = await fetchCompanies\(\);/);
  // jede fehlgeschlagene Abfrage einmal kurz danach wiederholen (nicht endlos)
  assert.match(companyProvider, /if \(!retried\) \{[\s\S]*?run\(undefined, true\)/);
  // Anmeldung mit Code: Angaben ausdrücklich von der beigetretenen Firma
  const onboarding = readFileSync(new URL('../../src/features/onboarding/onboarding-flow.tsx', import.meta.url), 'utf8');
  assert.match(onboarding, /await teamAnswers\(joinedCompany\.current\)/);
  assert.match(provider, /req\.setHeader\(COMPANY_HEADER, companyId\)/);
  assert.match(companyProvider, /const done = loads\.finish\(seq\);\s+if \(!done\) return;/);
  // „permission denied“ (abgelaufene Anmeldung) ist kein fehlendes Skript
  assert.doesNotMatch(companyProvider, /\|\| \/my_companies\/\.test/);
  // zweiter Beitrittsweg (Profil → Team) warnt ebenso
  const teamScreen = readFileSync(new URL('../../src/features/team/team-screen.tsx', import.meta.url), 'utf8');
  assert.match(teamScreen, /joinHidesOwnCompany\(companies\.companies\) && <Notice>\{JOIN_HIDE_WARNING\}/);
  // Beitrittsseite warnt, wenn die eigene Firma ausgeblendet würde
  const join = readFileSync(new URL('../../src/features/companies/join-team-screen.tsx', import.meta.url), 'utf8');
  assert.match(join, /\{hidesOwn && <Notice>\{JOIN_HIDE_WARNING\}<\/Notice>\}/);
  // 12-stellige Codes mit Leerzeichen/Strichen dürfen nicht abgeschnitten werden
  for (const f of ['../../src/features/companies/join-team-screen.tsx', '../../src/features/team/team-screen.tsx', '../../src/features/onboarding/onboarding-flow.tsx']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /maxLength=\{12\}/, f);
  }
  const team = readFileSync(new URL('../../src/features/team/team-screen.tsx', import.meta.url), 'utf8');
  assert.match(team, /role !== 'solo' && \(/);
  assert.doesNotMatch(team, /wieder nur deine eigenen Daten/);
});

test('Beitreten: Warnung nur, wenn die eigene (sichtbare) Firma ungenutzt ist', () => {
  const own = { id: A, name: 'Eigene', primary: true, role: 'owner' };
  const team = { id: T, name: 'Team', primary: true, role: 'member' };
  const c = (ownKept, list) => ({ defaultId: list[0].id, extraAllowed: 0, extraUsed: 0, ownKept, list });
  assert.equal(joinHidesOwnCompany(c(false, [own])), true, 'ungenutzt + sichtbar -> warnen');
  assert.equal(joinHidesOwnCompany(c(true, [own])), false, 'genutzt -> bleibt, keine Warnung');
  assert.equal(joinHidesOwnCompany(c(false, [team])), false, 'schon ausgeblendet -> nichts zu warnen');
  assert.equal(joinHidesOwnCompany(null), false);
  // ohne neues Skript (kein own_kept) nie warnen
  assert.equal(parseCompanies(raw()).ownKept, true);
  assert.equal(parseCompanies(raw({ own_kept: false })).ownKept, false);
  assert.match(JOIN_HIDE_WARNING, /ausgeblendet/);
  assert.match(JOIN_HIDE_WARNING, /wieder da/);
});

test('Firma-Seite: Vorschlag aus dem Profil nur für die eigene erste Firma, nie mit Team-Namen', () => {
  const own = { id: A, name: 'Müller Bau', primary: true, role: 'owner' };
  const extra = { id: X, name: 'Zweitfirma', primary: false, role: 'owner' };
  const team = { id: T, name: 'Firma A GmbH', primary: true, role: 'member' };
  const c = (list) => ({ defaultId: list[0].id, extraAllowed: 1, extraUsed: 0, ownKept: true, list });
  assert.equal(profilePrefillAllowed(c([own, team]), A, 'Müller Bau', A), true);
  assert.equal(profilePrefillAllowed(c([own, team]), A, 'firma a gmbh ', A), false, 'Profilname = Team (mit Code angemeldet)');
  assert.equal(profilePrefillAllowed(c([own, extra]), X, 'Müller Bau', A), false, 'weitere Firma');
  assert.equal(profilePrefillAllowed(c([own, team]), T, 'Müller Bau', A), false, 'Team offen');
  assert.equal(profilePrefillAllowed(c([own]), A, null, A), true);
  assert.equal(profilePrefillAllowed(null, A, 'Müller Bau', A), true, 'ohne Liste: eigene erste Firma wie bisher');
  assert.equal(profilePrefillAllowed(null, X, 'Müller Bau', A), false, 'ohne Liste: weitere Firma/Team nicht');
});

test('CompanyLoads: nur die neueste Antwort zählt, gewünschte Firma bleibt, Hintergrund erst nach dem Laden', () => {
  const l = new CompanyLoads();
  assert.equal(l.start(), null, 'Hintergrund vor dem ersten Laden entfällt');
  l.setReady(true);
  const poll = l.start();
  const join = l.start(T);
  assert.equal(l.finish(poll), null, 'ältere Minuten-Abfrage antwortet später -> ignoriert');
  assert.deepEqual(l.finish(join), { want: T });
  // Beitritt zuerst gestartet, dann eine neuere Abfrage: die neuere öffnet trotzdem das Team
  const join2 = l.start(X);
  const poll2 = l.start();
  assert.equal(l.finish(join2), null);
  assert.deepEqual(l.finish(poll2), { want: X });
  assert.deepEqual(l.finish(l.start()), { want: null }, 'normales Nachsehen: offene Firma bleibt');
  // Kontowechsel ohne Neuaufbau: alte, noch laufende Abfrage zählt nicht
  const old = l.start(T);
  l.reset();
  assert.equal(l.finish(old), null);
  assert.equal(l.start(), null, 'nach reset wieder erst aufs erste Laden warten');
  l.setReady(true);
  // abgemeldet: nichts zählt mehr
  const late = l.start();
  l.setAlive(false);
  assert.equal(l.finish(late), null);
  assert.equal(l.isAlive(), false);
});
