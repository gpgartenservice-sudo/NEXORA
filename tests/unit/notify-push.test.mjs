import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { DEFAULT_PREFS, NOTIFY_OPTIONS, PREVIEW_OPTION, PUSH_KINDS } from '../../src/features/notifications/notify-logic.ts';
import {
  chatIdOf,
  chatNote,
  effectivePrefs,
  fallbackActive,
  isChatNote,
  isOpenChat,
  notificationData,
  offerNote,
  parseRegistration,
  parseVerified,
  prefsKey,
  REGISTER_FALLBACK_MS,
  REGISTER_FRESH_MS,
  REGISTER_RECHECK_MS,
  registerArgs,
  registerKey,
  registrationFresh,
  registrationOf,
  resolveTap,
  teamChatId,
  wantsPush,
} from '../../src/features/notifications/push-logic.ts';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

const COMPANY = '11111111-2222-4333-8444-555555555555';
const OTHER = '99999999-8888-4777-8666-555555555555';
const PERSON = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ORDER = '12345678-1234-4234-8234-123456789abc';

test('Schalter: Tester-Chat und Nachrichtentext sind standardmäßig an', () => {
  assert.equal(DEFAULT_PREFS.tester, true);
  assert.equal(DEFAULT_PREFS.preview, true);
  assert.equal(DEFAULT_PREFS.team, true);
  assert.equal(DEFAULT_PREFS.offers, true);
  assert.deepEqual([...PUSH_KINDS].sort(), ['offers', 'team', 'tester']);
  assert.ok(NOTIFY_OPTIONS.some((o) => o.key === 'tester'));
  // alte gespeicherte Einstellungen (ohne die neuen Schalter) → neue sind an
  const old = { appointments: false, invoices: true, offers: true, team: false, todos: true, goals: true, motivation: true };
  const merged = { ...DEFAULT_PREFS, ...old };
  assert.equal(merged.tester, true);
  assert.equal(merged.preview, true);
  assert.equal(merged.team, false);
});

test('Push nur, wenn Team-Chat, Tester-Chat oder Angebote an sind', () => {
  assert.equal(wantsPush(DEFAULT_PREFS), true);
  const off = { ...DEFAULT_PREFS, team: false, tester: false, offers: false };
  assert.equal(wantsPush(off), false);
  assert.equal(wantsPush({ ...off, tester: true }), true);
  // Erinnerungen und Nachrichtentext allein brauchen keinen Push
  assert.equal(wantsPush({ ...off, appointments: true, preview: true }), false);
});

test('„Tester-Chat“ zählt nur für Mitglieder (wirksame Schalter)', () => {
  // Standard: alles an – für Nicht-Mitglieder fällt nur „Tester-Chat“ weg
  assert.equal(effectivePrefs(DEFAULT_PREFS, false).tester, false);
  assert.equal(effectivePrefs(DEFAULT_PREFS, true).tester, true);
  assert.equal(effectivePrefs(DEFAULT_PREFS, true), DEFAULT_PREFS);
  assert.equal(effectivePrefs({ ...DEFAULT_PREFS, tester: false }, true).tester, false);
  // Kunde ohne Tester-Chat schaltet Team und Angebote aus → kein Push mehr, Gerät wird abgemeldet
  const off = { ...DEFAULT_PREFS, team: false, offers: false };
  assert.equal(wantsPush(off), true, 'roh hält der unsichtbare Tester-Schalter Push am Leben');
  assert.equal(wantsPush(effectivePrefs(off, false)), false);
  // Tester mit nur „Tester-Chat“ an: Push bleibt
  assert.equal(wantsPush(effectivePrefs(off, true)), true);
  // beim Server landet p_tester = false für Nicht-Mitglieder
  assert.equal(registerArgs('a'.repeat(64), 'ios', effectivePrefs(DEFAULT_PREFS, false), 'dev-1').p_tester, false);
  assert.equal(registerArgs('a'.repeat(64), 'ios', effectivePrefs(DEFAULT_PREFS, true), 'dev-1').p_tester, true);
  // Mitglied wird / ist keins mehr → andere Anmeldung
  assert.notEqual(prefsKey(effectivePrefs(DEFAULT_PREFS, false)), prefsKey(effectivePrefs(DEFAULT_PREFS, true)));
});

test('Anmeldung: iPhone = apns, Android = fcm, Schalter und Geräte-Kennung gehen mit', () => {
  const prefs = { ...DEFAULT_PREFS, tester: false, preview: false };
  assert.deepEqual(registerArgs('a'.repeat(64), 'ios', prefs, 'device-123'), {
    p_token: 'a'.repeat(64),
    p_provider: 'apns',
    p_platform: 'ios',
    p_team: true,
    p_tester: false,
    p_offers: true,
    p_preview: false,
    p_device: 'device-123',
  });
  assert.equal(registerArgs('tok-android-123', 'android', prefs, null).p_provider, 'fcm');
  assert.equal(registerArgs('tok-android-123', 'android', prefs, null).p_device, null);
  // anderer Schalter oder anderes Konto → neu anmelden
  const key = registerKey('u1', 'tok', prefs);
  assert.notEqual(key, registerKey('u1', 'tok', { ...prefs, preview: true }));
  assert.notEqual(key, registerKey('u2', 'tok', prefs));
  assert.notEqual(key, registerKey('u1', 'tok2', prefs));
  assert.equal(key, registerKey('u1', 'tok', { ...prefs, appointments: false }));
  assert.equal(prefsKey(prefs), 'true|false|true|false');
  assert.equal(key, `u1|tok|${prefsKey(prefs)}`);
});

test('Antwort von push_register_device: nur {"verified": true} heißt „Push läuft“', () => {
  assert.equal(parseVerified({ verified: true }), true);
  assert.equal(parseVerified({ verified: false }), false);
  assert.equal(parseVerified([{ verified: true }]), true);
  assert.equal(parseVerified('{"verified":true}'), true);
  // alte Funktion (returns void), Unsinn, falscher Typ
  assert.equal(parseVerified(null), false);
  assert.equal(parseVerified(undefined), false);
  assert.equal(parseVerified(''), false);
  assert.equal(parseVerified('kaputt'), false);
  assert.equal(parseVerified({ verified: 'true' }), false);
  assert.equal(parseVerified({ verified: 1 }), false);
  assert.equal(parseVerified(true), false);
});

const T0 = Date.parse('2026-12-06T10:00:00Z');
const PREFS = { ...DEFAULT_PREFS, tester: false };
const TOKEN = 'b'.repeat(64);

test('Gemerkte Anmeldung: speichern, lesen, kaputte verwerfen', () => {
  const r = registrationOf('u1', TOKEN, PREFS, true, T0);
  assert.deepEqual(r, { user: 'u1', token: TOKEN, prefs: prefsKey(PREFS), verified: true, at: T0 });
  assert.deepEqual(parseRegistration(JSON.stringify(r)), r);
  assert.equal(parseRegistration(null), null);
  assert.equal(parseRegistration(''), null);
  assert.equal(parseRegistration('kaputt'), null);
  assert.equal(parseRegistration('[]'), null);
  assert.equal(parseRegistration(JSON.stringify({ ...r, verified: 'ja' })), null);
  assert.equal(parseRegistration(JSON.stringify({ ...r, user: '' })), null);
  assert.equal(parseRegistration(JSON.stringify({ ...r, at: 'gestern' })), null);
  // altes Format (nur key/at) → keine
  assert.equal(parseRegistration(JSON.stringify({ key: 'u1|tok|true', at: T0 })), null);
});

test('Gleiche Anmeldung erst nach 6 Stunden wieder – unbestätigte nach 30 Minuten', () => {
  const ok = registrationOf('u1', TOKEN, PREFS, true, T0);
  assert.equal(registrationFresh(ok, 'u1', TOKEN, PREFS, T0 + REGISTER_FRESH_MS - 1), true);
  assert.equal(registrationFresh(ok, 'u1', TOKEN, PREFS, T0 + REGISTER_FRESH_MS), false);
  const pending = registrationOf('u1', TOKEN, PREFS, false, T0);
  assert.equal(registrationFresh(pending, 'u1', TOKEN, PREFS, T0 + REGISTER_RECHECK_MS - 1), true);
  assert.equal(registrationFresh(pending, 'u1', TOKEN, PREFS, T0 + REGISTER_RECHECK_MS), false);
  // anderes Konto, Kennzeichen oder anderer Schalter → sofort neu
  assert.equal(registrationFresh(ok, 'u2', TOKEN, PREFS, T0 + 1), false);
  assert.equal(registrationFresh(ok, 'u1', 'c'.repeat(64), PREFS, T0 + 1), false);
  assert.equal(registrationFresh(ok, 'u1', TOKEN, { ...PREFS, offers: false }, T0 + 1), false);
  // nach dem Start (nichts gemerkt in dieser Sitzung) → immer neu
  assert.equal(registrationFresh(null, 'u1', TOKEN, PREFS, T0), false);
});

test('Kurz kein Netz/kein Kennzeichen: die letzte bestätigte Anmeldung gilt weiter – sonst meldet die App selbst', () => {
  const ok = registrationOf('u1', TOKEN, PREFS, true, T0);
  const now = T0 + 60 * 60_000;
  // Server kurz weg, gleiches Konto, Kennzeichen, Schalter
  assert.equal(fallbackActive(ok, { user: 'u1', token: TOKEN, prefs: PREFS }, now), true);
  // Kennzeichen kam nicht (Zeitüberschreitung) – Konto und Schalter gleich
  assert.equal(fallbackActive(ok, { user: 'u1', token: null, prefs: PREFS }, now), true);
  // nie bestätigt, nichts gemerkt
  assert.equal(fallbackActive(registrationOf('u1', TOKEN, PREFS, false, T0), { user: 'u1', token: TOKEN, prefs: PREFS }, now), false);
  assert.equal(fallbackActive(null, { user: 'u1', token: TOKEN, prefs: PREFS }, now), false);
  // anderes Konto, anderes Kennzeichen, andere Schalter
  assert.equal(fallbackActive(ok, { user: 'u2', token: TOKEN, prefs: PREFS }, now), false);
  assert.equal(fallbackActive(ok, { user: 'u1', token: 'c'.repeat(64), prefs: PREFS }, now), false);
  assert.equal(fallbackActive(ok, { user: 'u1', token: TOKEN, prefs: { ...PREFS, preview: false } }, now), false);
  // zu alt
  assert.equal(fallbackActive(ok, { user: 'u1', token: TOKEN, prefs: PREFS }, T0 + REGISTER_FALLBACK_MS), false);
  // Anmeldung über einen Neustart: gespeichert → gelesen → gilt weiter
  const restored = parseRegistration(JSON.stringify(ok));
  assert.equal(fallbackActive(restored, { user: 'u1', token: null, prefs: PREFS }, now), true);
});

test('Daten einer Mitteilung: lokal, Android-Push und Apple-Push (ohne content.data)', () => {
  assert.deepEqual(notificationData({ kind: 'team', chat: 'alle' }, null), { kind: 'team', chat: 'alle' });
  // iPhone, direkt über APNs: Daten stehen neben „aps“
  const apns = { type: 'push', payload: { aps: { alert: { title: 'x', body: 'y' } }, kind: 'tester', chat: 'tester' } };
  assert.deepEqual(notificationData(undefined, apns), { kind: 'tester', chat: 'tester' });
  assert.deepEqual(notificationData({}, apns), { kind: 'tester', chat: 'tester' });
  // Format des Expo-Push-Dienstes (Daten unter „body“)
  assert.deepEqual(notificationData(null, { type: 'push', payload: { aps: {}, body: { kind: 'offers' } } }), { kind: 'offers' });
  // Android: zur Not aus remoteMessage.data
  assert.deepEqual(notificationData(null, { type: 'push', remoteMessage: { data: { kind: 'offer', order_id: ORDER } } }), {
    kind: 'offer',
    order_id: ORDER,
  });
  assert.deepEqual(notificationData(null, null), {});
  assert.deepEqual(notificationData('kaputt', 'auch'), {});
});

test('offener Chat: kein Banner für genau diesen Chat', () => {
  const alle = { kind: 'team', chat: 'alle', company: COMPANY };
  assert.equal(chatIdOf(alle), `team:${COMPANY}:alle`);
  assert.equal(isOpenChat(alle, teamChatId(COMPANY, 'alle')), true);
  // anderer Chat, andere Firma, nichts offen
  assert.equal(isOpenChat(alle, teamChatId(COMPANY, 'leitung')), false);
  assert.equal(isOpenChat({ ...alle, company: OTHER }, teamChatId(COMPANY, 'alle')), false);
  assert.equal(isOpenChat(alle, null), false);
  // Direkt-Chat: Schlüssel aus Sicht des Empfängers (direkt:<Absender>)
  const direkt = { kind: 'team', chat: `direkt:${PERSON}`, company: COMPANY };
  assert.equal(isOpenChat(direkt, teamChatId(COMPANY, `direkt:${PERSON}`)), true);
  // Tester-Chat
  assert.equal(isOpenChat({ kind: 'tester', chat: 'tester' }, 'tester'), true);
  assert.equal(isOpenChat({ kind: 'tester' }, teamChatId(COMPANY, 'alle')), false);
  // Team-Mitteilung ohne Chat (Urlaub, To-do) oder Angebot: nie unterdrücken
  assert.equal(isOpenChat({ kind: 'team', tab: 'urlaub', company: COMPANY }, teamChatId(COMPANY, 'alle')), false);
  assert.equal(isOpenChat({ kind: 'offer' }, 'tester'), false);
  assert.equal(isOpenChat({ kind: 'team', chat: 'quatsch', company: COMPANY }, teamChatId(COMPANY, 'quatsch')), false);
});

test('Ton nur für Chat-Nachrichten', () => {
  assert.equal(isChatNote({ kind: 'team' }), true);
  assert.equal(isChatNote({ kind: 'tester' }), true);
  assert.equal(isChatNote({ kind: 'offer' }), false);
  assert.equal(isChatNote({ kind: 'appointments' }), false);
});

test('Nachrichtentext aus: neutrale Mitteilung wie beim Server', () => {
  assert.deepEqual(chatNote(true, 'team', 'Alle im Team', 'Anna: Hallo'), { title: 'Alle im Team', body: 'Anna: Hallo' });
  assert.deepEqual(chatNote(false, 'team', 'Alle im Team', 'Anna: Hallo'), { title: 'LUNAXORA', body: 'Neue Nachricht im Team-Chat' });
  assert.deepEqual(chatNote(false, 'tester', 'Tester-Chat', 'Jonas M.: Hi'), { title: 'LUNAXORA', body: 'Neue Nachricht im Tester-Chat' });
});

test('Antwort auf ein Angebot (lokal): ohne „Nachrichtentext zeigen“ neutral wie der Push', () => {
  const note = { id: 'offer-accepted-1', title: 'Angebot AN-2026-0042 angenommen', body: 'Anna Berg hat das Angebot über 1.200,00 € online angenommen.' };
  assert.deepEqual(offerNote(true, note), { title: note.title, body: note.body });
  assert.deepEqual(offerNote(false, note), { title: 'LUNAXORA', body: 'Neue Antwort auf ein Angebot' });
  // genau der Text des Servers (20261219090000_push_mitteilungen.sql)
  assert.match(read('supabase/migrations/20261219090000_push_mitteilungen.sql'), /'Neue Antwort auf ein Angebot'/);
  assert.match(PREVIEW_OPTION.text, /Neue Antwort auf ein Angebot/);
  const watcher = read('src/features/notifications/offer-reply-watcher.tsx');
  assert.match(watcher, /offerNote\(prefs\.preview, n\)/);
});

test('Antippen: Team-Chat der offenen Firma', () => {
  const ctx = { company: COMPANY, companies: [COMPANY, OTHER] };
  assert.deepEqual(resolveTap({ kind: 'team', chat: 'alle', company: COMPANY }, ctx), {
    route: { to: 'team-chat', key: 'alle' },
    switchTo: null,
  });
  assert.deepEqual(resolveTap({ kind: 'team', chat: `direkt:${PERSON}`, company: COMPANY }, ctx), {
    route: { to: 'team-chat', key: `direkt:${PERSON}` },
    switchTo: null,
  });
  // ältere lokale Mitteilung ohne Firma: in der offenen Firma
  assert.deepEqual(resolveTap({ kind: 'team', chat: 'leitung' }, ctx), { route: { to: 'team-chat', key: 'leitung' }, switchTo: null });
});

test('Antippen: andere Firma → erst wechseln, unbekannte Firma → nur Team-Seite', () => {
  assert.deepEqual(resolveTap({ kind: 'team', chat: 'alle', company: OTHER }, { company: COMPANY, companies: [COMPANY, OTHER] }), {
    route: { to: 'team-chat', key: 'alle' },
    switchTo: OTHER,
  });
  assert.deepEqual(resolveTap({ kind: 'team', chat: 'alle', company: OTHER }, { company: COMPANY, companies: [COMPANY] }), {
    route: { to: 'team' },
    switchTo: null,
  });
});

test('Antippen: Urlaub/Arbeitsplan, To-do, Tester-Chat, Angebot', () => {
  const ctx = { company: COMPANY, companies: [COMPANY] };
  assert.deepEqual(resolveTap({ kind: 'team', tab: 'urlaub', company: COMPANY }, ctx)?.route, { to: 'team', tab: 'urlaub' });
  assert.deepEqual(resolveTap({ kind: 'team', tab: 'plan' }, ctx)?.route, { to: 'team', tab: 'plan' });
  assert.deepEqual(resolveTap({ kind: 'team', tab: 'irgendwas' }, ctx)?.route, { to: 'team' });
  assert.deepEqual(resolveTap({ kind: 'team', path: `/aufgaben/${ORDER}` }, ctx)?.route, { to: 'todo', id: ORDER });
  assert.deepEqual(resolveTap({ kind: 'team', path: '/aufgaben/../../etwas' }, ctx)?.route, { to: 'team' });
  assert.deepEqual(resolveTap({ kind: 'tester', chat: 'tester' }, ctx), { route: { to: 'tester-chat' }, switchTo: null });
  assert.deepEqual(resolveTap({ kind: 'offer', order_id: ORDER }, ctx)?.route, { to: 'order', id: ORDER });
  // alte Push-Nachrichten hießen „offers“; ohne Auftrag (FCM schickt nur Texte) → Auftragsliste
  assert.deepEqual(resolveTap({ kind: 'offers', order_id: ORDER }, ctx)?.route, { to: 'order', id: ORDER });
  assert.deepEqual(resolveTap({ kind: 'offer', order_id: '' }, ctx)?.route, { to: 'order', id: null });
  assert.deepEqual(resolveTap({ kind: 'offer', order_id: 'null' }, ctx)?.route, { to: 'order', id: null });
  // Erinnerungen und Unbekanntes: nichts tun
  assert.equal(resolveTap({ kind: 'appointments' }, ctx), null);
  assert.equal(resolveTap({}, ctx), null);
});

test('Antippen: Angebot einer anderen Firma → erst wechseln (wie beim Team)', () => {
  const ctx = { company: COMPANY, companies: [COMPANY, OTHER] };
  assert.deepEqual(resolveTap({ kind: 'offer', order_id: ORDER, company: OTHER }, ctx), {
    route: { to: 'order', id: ORDER },
    switchTo: OTHER,
  });
  // ältere Push-Nachricht „offers“ mit Firma
  assert.deepEqual(resolveTap({ kind: 'offers', order_id: ORDER, company: OTHER }, ctx), {
    route: { to: 'order', id: ORDER },
    switchTo: OTHER,
  });
  // gleiche Firma oder ohne Firma: kein Wechsel
  assert.deepEqual(resolveTap({ kind: 'offer', order_id: ORDER, company: COMPANY }, ctx), {
    route: { to: 'order', id: ORDER },
    switchTo: null,
  });
  assert.deepEqual(resolveTap({ kind: 'offer', order_id: ORDER, company: '' }, ctx), { route: { to: 'order', id: ORDER }, switchTo: null });
  // Firma, die dieses Konto hier nicht öffnen kann: nur die Auftragsliste (den Auftrag gibt es hier nicht)
  assert.deepEqual(resolveTap({ kind: 'offer', order_id: ORDER, company: OTHER }, { company: COMPANY, companies: [COMPANY] }), {
    route: { to: 'order', id: null },
    switchTo: null,
  });
  // ohne Auftrag, andere Firma: wechseln und Auftragsliste
  assert.deepEqual(resolveTap({ kind: 'offer', company: OTHER }, ctx), { route: { to: 'order', id: null }, switchTo: OTHER });
});

test('Verdrahtung: Push nur bestätigt, mit Geräte-Kennung, Tester-Schalter nur für Mitglieder', () => {
  const native = read('src/features/notifications/push.native.ts');
  assert.match(native, /parseVerified\(result\)/);
  assert.match(native, /registerArgs\(t, PLATFORM, p, await thisDevice\(\)\)/);
  assert.match(native, /import\('@\/lib\/device'\)/);
  assert.match(native, /AsyncStorage\.setItem\(STORE_KEY/);
  assert.match(native, /fallbackActive\(/);
  // kein fester Import von lib/device.ts (die Datei importiert push.native.ts → Kreis)
  assert.doesNotMatch(native, /^import .*@\/lib\/device/m);

  const registrar = read('src/features/notifications/push-registrar.tsx');
  assert.match(registrar, /useTesterChat\(\)/);
  assert.match(registrar, /effectivePrefs\(raw, member\)/);
  assert.match(registrar, /!testerKnown/);
  // PushRegistrar sitzt in AppExtras, und AppExtras innerhalb von TesterChatProvider
  assert.match(read('src/features/dashboard/app-extras.tsx'), /<PushRegistrar \/>/);
  const layout = read('src/app/(app)/(tabs)/_layout.tsx');
  const open = layout.indexOf('<TesterChatProvider>');
  const close = layout.indexOf('</TesterChatProvider>');
  const extras = layout.indexOf('<AppExtras />');
  assert.ok(open >= 0 && open < extras && extras < close, 'AppExtras muss innerhalb von TesterChatProvider liegen');

  const settings = read('src/features/notifications/notification-settings.tsx');
  assert.match(settings, /effectivePrefs\(prefs, tester\.member\)/);
});

test('Texte versprechen nicht mehr, als Push kann', () => {
  const team = NOTIFY_OPTIONS.find((o) => o.key === 'team');
  // Team-Chat per Push, Urlaub/Krank/Arbeitsplan/To-dos nur bei offener App
  assert.match(team.text, /Team-Chat – auf iPhone und Android auch, wenn Lunaxora geschlossen ist/);
  assert.match(team.text, /Urlaubsanträge, Krankmeldungen, Arbeitspläne und To-dos von der Leitung nur, solange Lunaxora offen ist/);
  for (const k of ['tester', 'offers']) assert.match(NOTIFY_OPTIONS.find((o) => o.key === k).text, /auch, wenn Lunaxora geschlossen ist/);
  // Erinnerungen versprechen nichts über geschlossene App
  for (const o of NOTIFY_OPTIONS.filter((x) => !PUSH_KINDS.includes(x.key))) assert.doesNotMatch(o.text, /geschlossen/);
  const settings = read('src/features/notifications/notification-settings.tsx');
  assert.match(settings, /gerade nur, solange Lunaxora offen ist/);
  assert.doesNotMatch(settings, /Chats, Angebote und Erinnerungen kommen auch/);
});
