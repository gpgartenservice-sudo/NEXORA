// Unit-Tests: Tester-Chat in der App (Namen, Hinweise statt Eingabefeld, Abzeichen, Blöcke, Mitteilungen).
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  ACTIVE_GAP_MS,
  berlinTime,
  berlinTimeByRule,
  chatOver,
  chatSubtitle,
  dayMonth,
  firstUnreadId,
  gateText,
  isFresh,
  isMissing,
  isTooFast,
  layoutTester,
  MAX_BODY,
  mergeTester,
  moderationText,
  NO_CHAT,
  notifyText,
  parseChatState,
  parseMessages,
  parsePeople,
  POLL_MEMBER_MS,
  POLL_OTHER_MS,
  pollDelay,
  refreshOnActive,
  RETRY_FIRST_MS,
  RETRY_MAX_MS,
  testerErrorText,
  testerName,
  unreadBadge,
  untilLabel,
  writeBlock,
  writeHint,
} from '../../src/features/tester-chat/tester-chat-logic.ts';

// Uhrzeiten wie auf einem Gerät in Deutschland
process.env.TZ = 'Europe/Berlin';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

const LAUNCH = '2027-01-31T23:00:00+00:00'; // 1.2.2027 0 Uhr deutsche Zeit
const GONE = '2027-03-02T23:00:00+00:00'; // 30 Tage später
const member = (o = {}) => ({
  ...NO_CHAT,
  member: true,
  canWrite: true,
  writeUntil: LAUNCH,
  readUntil: GONE,
  ...o,
});

test('Name für andere: Vorname + erster Buchstabe des Nachnamens', () => {
  assert.equal(testerName('Jonas Müller'), 'Jonas M.');
  assert.equal(testerName('  anna   maria  schmidt '), 'anna S.');
  assert.equal(testerName('Pascal'), 'Pascal');
  assert.equal(testerName('Tom van der Grau'), 'Tom G.');
  assert.equal(testerName('Lisa Örtel'), 'Lisa Ö.');
  assert.equal(testerName(''), 'Tester');
  assert.equal(testerName('   '), 'Tester');
  assert.equal(testerName(null), 'Tester');
  assert.equal(testerName(undefined), 'Tester');
  // nie die E-Mail, Satzzeichen vor dem Nachnamen weg (wie nexora_tester_chat_name)
  assert.equal(testerName('jonas@example.de'), 'Tester');
  assert.equal(testerName('Jonas jonas@example.de'), 'Jonas');
  assert.equal(testerName('Anna (Gartenbau)'), 'Anna G.');
  assert.equal(testerName('Anna –'), 'Anna');
  // höchstens 30 Zeichen, auch bei sehr langen Vornamen
  assert.ok(testerName('Maximilianchristophbartholomäus Meier').length <= 30);
  assert.ok(testerName('A'.repeat(50)).length <= 30);
});

test('Stand vom Server lesen: Mitglied, Ungelesene höchstens 99, sonst nicht dabei', () => {
  const s = parseChatState({
    member: true,
    admin: true,
    can_write: true,
    muted_until: null,
    banned: false,
    unread: 250,
    last_at: '2026-12-06T10:00:00+00:00',
    write_until: LAUNCH,
    read_until: GONE,
  });
  assert.deepEqual(s, {
    member: true,
    admin: true,
    canWrite: true,
    mutedUntil: null,
    banned: false,
    unread: 99,
    lastAt: '2026-12-06T10:00:00+00:00',
    writeUntil: LAUNCH,
    readUntil: GONE,
  });
  assert.equal(parseChatState({ member: true, unread: -3 }).unread, 0);
  assert.equal(parseChatState({ member: true, unread: 'x' }).unread, 0);
  assert.equal(parseChatState([{ member: true, unread: 2 }]).unread, 2);
  // nicht dabei: alles aus, aber „entfernt“ und Ende bleiben für den Hinweis
  const out = parseChatState({ member: false, banned: true, unread: 5, read_until: GONE });
  assert.equal(out.member, false);
  assert.equal(out.banned, true);
  assert.equal(out.unread, 0);
  assert.equal(out.readUntil, GONE);
  assert.equal(parseChatState(null).member, false);
  assert.equal(parseChatState('kaputt').member, false);
  assert.equal(parseChatState({ member: 'true' }).member, false);
});

test('Fehlendes Skript heißt: kein Tester-Chat (ohne Fehlermeldung)', () => {
  for (const code of ['PGRST202', '42883', 'PGRST205', '42P01']) assert.equal(isMissing({ code }), true);
  assert.equal(isMissing({ code: '42501' }), false);
  assert.equal(isMissing(null), false);
});

test('Abzeichen am Menüpunkt', () => {
  assert.equal(unreadBadge(0), '');
  assert.equal(unreadBadge(-1), '');
  assert.equal(unreadBadge(Number.NaN), '');
  assert.equal(unreadBadge(1), '1');
  assert.equal(unreadBadge(98), '98');
  // die Datenbank zählt nur bis 99
  assert.equal(unreadBadge(99), '99+');
  assert.equal(unreadBadge(140), '99+');
});

test('Hinweis statt Eingabefeld: stummgeschaltet, entfernt, nach dem Start nur lesen', () => {
  const now = new Date('2026-12-06T10:00:00+01:00');
  assert.equal(writeHint(member(), now), null);
  assert.equal(writeBlock(member(), now), null);

  const today = member({ canWrite: false, mutedUntil: '2026-12-06T14:30:00+01:00' });
  assert.equal(writeBlock(today, now), 'muted');
  assert.equal(writeHint(today, now), 'Du bist bis 14:30 Uhr stummgeschaltet. Lesen kannst du weiter.');
  const tomorrow = member({ canWrite: false, mutedUntil: '2026-12-07T09:05:00+01:00' });
  assert.equal(writeHint(tomorrow, now), 'Du bist bis morgen, 09:05 Uhr stummgeschaltet. Lesen kannst du weiter.');
  const later = member({ canWrite: false, mutedUntil: '2026-12-20T18:00:00+01:00' });
  assert.equal(writeHint(later, now), 'Du bist bis 20. Dezember, 18:00 Uhr stummgeschaltet. Lesen kannst du weiter.');

  const after = new Date('2027-02-03T12:00:00+01:00');
  const closed = member({ canWrite: false });
  assert.equal(writeBlock(closed, after), 'closed');
  assert.equal(writeHint(closed, after), 'Seit dem Start am 1. Februar ist der Tester-Chat nur noch lesbar. Er verschwindet am 3. März.');
  // nach dem Start zählt „nur lesen“ vor einer alten Stummschaltung
  assert.equal(writeBlock(member({ canWrite: false, mutedUntil: '2027-02-05T10:00:00+01:00' }), after), 'closed');

  assert.equal(writeBlock(member({ canWrite: false, banned: true }), now), 'banned');
  assert.match(writeHint(member({ canWrite: false, banned: true }), now), /aus dem Tester-Chat genommen/);
  // abgelaufene Stummschaltung, Server sagt trotzdem nein: allgemeiner Hinweis
  const stale = member({ canWrite: false, mutedUntil: '2026-12-06T09:00:00+01:00' });
  assert.equal(writeBlock(stale, now), 'other');
  assert.match(writeHint(stale, now), /Schreiben geht gerade nicht/);
});

test('Datum und Uhrzeit (deutsche Zeit)', () => {
  assert.equal(dayMonth(LAUNCH), '1. Februar');
  assert.equal(dayMonth(GONE), '3. März');
  assert.equal(dayMonth(null), '');
  assert.equal(dayMonth('kaputt'), '');
  const now = new Date('2026-12-31T22:00:00+01:00');
  // morgen über den Jahreswechsel
  assert.equal(untilLabel('2027-01-01T08:00:00+01:00', now), 'morgen, 08:00 Uhr');
  assert.equal(untilLabel('', now), '');
});

/** Gerät in einer anderen Zeitzone (process.env.TZ wirkt in Node sofort auf Date) */
function inZone(zone, fn) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    fn();
  } finally {
    process.env.TZ = before;
  }
}

test('Gerät in London, New York, UTC oder Tokio: Datum trotzdem in deutscher Zeit', () => {
  for (const zone of ['UTC', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo']) {
    inZone(zone, () => {
      // Probe: die Simulation wirkt (westlich von Deutschland ist der Start noch der 31. Januar)
      if (zone !== 'Asia/Tokyo') assert.equal(new Date(LAUNCH).getDate(), 31, zone);
      assert.equal(dayMonth(LAUNCH), '1. Februar', zone);
      assert.equal(dayMonth(GONE), '3. März', zone);
      const now = new Date('2026-12-06T10:00:00+01:00');
      assert.equal(chatSubtitle(member(), now), 'Alle Tester und das LUNAXORA-Team · bis zum Start am 1. Februar', zone);
      const after = new Date('2027-02-03T12:00:00+01:00');
      assert.equal(
        writeHint(member({ canWrite: false }), after),
        'Seit dem Start am 1. Februar ist der Tester-Chat nur noch lesbar. Er verschwindet am 3. März.',
        zone,
      );
      assert.equal(chatSubtitle(member({ canWrite: false }), after), 'Nur noch lesbar · verschwindet am 3. März', zone);
      // Stummschaltung: Uhrzeit und „heute/morgen“ nach deutscher Zeit
      assert.equal(untilLabel('2026-12-06T14:30:00+01:00', now), '14:30 Uhr', zone);
      assert.equal(untilLabel('2026-12-07T09:05:00+01:00', now), 'morgen, 09:05 Uhr', zone);
      assert.equal(untilLabel('2026-12-20T18:00:00+01:00', now), '20. Dezember, 18:00 Uhr', zone);
      // kurz vor Mitternacht deutscher Zeit (in New York noch Nachmittag): morgen = deutscher Folgetag
      const late = new Date('2026-12-06T23:30:00+01:00');
      assert.equal(untilLabel('2026-12-07T00:15:00+01:00', late), 'morgen, 00:15 Uhr', zone);
      // Sommerzeit
      assert.equal(untilLabel('2026-07-01T12:00:00+02:00', new Date('2026-06-30T12:00:00+02:00')), 'morgen, 12:00 Uhr', zone);
    });
  }
});

test('Deutsche Zeit ohne Intl (EU-Regel) stimmt mit Intl überein – auch an den Umstellungen', () => {
  const at = (iso) => Date.parse(iso);
  // Umstellung 2027: 28. März 1 Uhr UTC (2 → 3 Uhr), 31. Oktober 1 Uhr UTC (3 → 2 Uhr)
  assert.deepEqual(berlinTimeByRule(at('2027-03-28T00:59:00Z')), { y: 2027, mo: 2, d: 28, h: 1, mi: 59 });
  assert.deepEqual(berlinTimeByRule(at('2027-03-28T01:00:00Z')), { y: 2027, mo: 2, d: 28, h: 3, mi: 0 });
  assert.deepEqual(berlinTimeByRule(at('2027-10-31T00:59:00Z')), { y: 2027, mo: 9, d: 31, h: 2, mi: 59 });
  assert.deepEqual(berlinTimeByRule(at('2027-10-31T01:00:00Z')), { y: 2027, mo: 9, d: 31, h: 2, mi: 0 });
  // Jahreswechsel
  assert.deepEqual(berlinTimeByRule(at('2026-12-31T23:30:00Z')), { y: 2027, mo: 0, d: 1, h: 0, mi: 30 });
  // über zwei Jahre alle 7 Stunden 13 Minuten: Regel = Intl
  for (let t = at('2026-01-01T00:00:00Z'); t < at('2028-01-01T00:00:00Z'); t += 7 * 3_600_000 + 13 * 60_000) {
    assert.deepEqual(berlinTimeByRule(t), berlinTime(t), new Date(t).toISOString());
  }
});

test('Nachfragen: Mitglieder alle 30 s, andere alle 15 min, nach dem Ende gar nicht mehr', () => {
  const now = Date.parse('2026-12-06T10:00:00+01:00');
  const known = { known: true, failures: 0, now };
  assert.equal(POLL_MEMBER_MS, 30_000);
  assert.equal(POLL_OTHER_MS, 15 * 60_000);
  assert.equal(pollDelay(member(), known), POLL_MEMBER_MS);
  assert.equal(pollDelay({ ...NO_CHAT, readUntil: GONE }, known), POLL_OTHER_MS);
  // Skript fehlt (kein Ende bekannt): selten nachfragen
  assert.equal(pollDelay(NO_CHAT, known), POLL_OTHER_MS);
  // nach read_until: aus – für alle
  const after = Date.parse('2027-03-03T00:00:00+01:00');
  assert.equal(chatOver(member(), after), true);
  assert.equal(chatOver(member(), after - 1), false);
  assert.equal(chatOver(NO_CHAT, after), false);
  assert.equal(pollDelay(member(), { ...known, now: after }), null);
  assert.equal(pollDelay({ ...NO_CHAT, readUntil: GONE }, { ...known, now: after }), null);
  // noch nie eine Antwort (kein Netz): nach 5 s, dann 10, 20, 40, höchstens 60 s
  const retry = (failures) => pollDelay(NO_CHAT, { known: false, failures, now });
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(retry), [RETRY_FIRST_MS, 10_000, 20_000, 40_000, RETRY_MAX_MS, RETRY_MAX_MS]);
  assert.equal(retry(0), RETRY_FIRST_MS);
});

test('Zurück in der App: Mitglieder immer, andere höchstens einmal pro Minute, nach dem Ende nie', () => {
  const now = Date.parse('2026-12-06T10:00:00+01:00');
  assert.equal(refreshOnActive(member(), { known: true, lastAt: now - 1000, now }), true);
  const other = { ...NO_CHAT, readUntil: GONE };
  assert.equal(refreshOnActive(other, { known: true, lastAt: now - 1000, now }), false);
  assert.equal(refreshOnActive(other, { known: true, lastAt: now - ACTIVE_GAP_MS, now }), true);
  // noch unbekannt (kein Netz beim Start): sofort neu versuchen
  assert.equal(refreshOnActive(NO_CHAT, { known: false, lastAt: now - 1000, now }), true);
  const after = Date.parse('2027-03-04T10:00:00+01:00');
  assert.equal(refreshOnActive(member(), { known: true, lastAt: 0, now: after }), false);
  assert.equal(refreshOnActive(other, { known: true, lastAt: 0, now: after }), false);
});

test('Untertitel und Seite ohne Zugang', () => {
  const now = new Date('2026-12-06T10:00:00+01:00');
  assert.equal(chatSubtitle(member(), now), 'Alle Tester und das LUNAXORA-Team · bis zum Start am 1. Februar');
  assert.equal(chatSubtitle(member({ canWrite: false }), new Date('2027-02-10T10:00:00+01:00')), 'Nur noch lesbar · verschwindet am 3. März');
  assert.equal(chatSubtitle(member({ writeUntil: null }), now), 'Alle Tester und das LUNAXORA-Team');

  assert.equal(gateText({ ...NO_CHAT, banned: true }, now).title, 'Du bist nicht mehr im Tester-Chat');
  assert.equal(gateText({ ...NO_CHAT, readUntil: GONE }, new Date('2027-03-05T10:00:00+01:00')).title, 'Der Tester-Chat ist vorbei');
  assert.equal(gateText({ ...NO_CHAT, readUntil: GONE }, now).title, 'Den Tester-Chat gibt es nur für Tester');
});

const M = (id, sender, at, extra = {}) => ({ id, sender_id: sender, body: `Text ${id}`, reply_to: null, created_at: at, ...extra });

test('Blöcke wie im Team-Chat: gleiche Person kurz hintereinander, neuer Tag mit Trennlinie', () => {
  const list = [
    M('1', 'a', '2026-12-05T20:00:00+01:00'),
    M('2', 'a', '2026-12-06T09:00:00+01:00'),
    M('3', 'a', '2026-12-06T09:03:00+01:00'),
    M('4', 'b', '2026-12-06T09:04:00+01:00'),
    M('5', 'b', '2026-12-06T09:30:00+01:00'),
  ];
  assert.deepEqual(
    layoutTester(list).map((l) => [l.newDay, l.first, l.last]),
    [
      [true, true, true],
      [true, true, false],
      [false, false, true],
      [false, true, true],
      [false, true, true],
    ],
  );
});

test('Nachrichten zusammenführen, prüfen und erste ungelesene finden', () => {
  const a = [M('1', 'a', '2026-12-06T09:00:00Z'), M('3', 'b', '2026-12-06T09:02:00Z')];
  const merged = mergeTester(a, [M('2', 'c', '2026-12-06T09:01:00Z'), { ...M('3', 'b', '2026-12-06T09:02:00Z'), body: 'neu' }]);
  assert.deepEqual(
    merged.map((m) => m.id),
    ['1', '2', '3'],
  );
  assert.equal(merged[2].body, 'neu');

  assert.deepEqual(parseMessages([M('x', 'a', '2026-12-06T09:00:00Z', { reply_to: 'y' }), { id: 'kaputt' }, null]), [
    M('x', 'a', '2026-12-06T09:00:00Z', { reply_to: 'y' }),
  ]);
  assert.deepEqual(parseMessages(null), []);
  assert.deepEqual(parsePeople([{ id: 'a', name: ' Jonas M. ', admin: false }, { id: 'b', name: '', admin: true }, { name: 'ohne id' }]), [
    { id: 'a', name: 'Jonas M.', admin: false },
    { id: 'b', name: 'Tester', admin: true },
  ]);

  const list = [M('1', 'x', 't1'), M('2', 'me', 't2'), M('3', 'y', 't3'), M('4', 'me', 't4'), M('5', 'x', 't5')];
  assert.equal(firstUnreadId(list, 0, 'me'), null);
  assert.equal(firstUnreadId(list, 1, 'me'), '5');
  // eigene Nachrichten zählen nicht mit
  assert.equal(firstUnreadId(list, 2, 'me'), '3');
  assert.equal(firstUnreadId(list, 9, 'me'), null);
  assert.ok(MAX_BODY === 2000);
});

test('Mitteilung nur für wirklich neue Nachrichten (erster Abruf meldet nichts)', () => {
  const s = member({ unread: 2, lastAt: '2026-12-06T10:00:00.5+00:00' });
  assert.equal(isFresh(undefined, s), false);
  assert.equal(isFresh(null, s), true);
  assert.equal(isFresh('2026-12-06T09:00:00+00:00', s), true);
  assert.equal(isFresh('2026-12-06T10:00:00.5+00:00', s), false);
  assert.equal(isFresh(null, { ...s, unread: 0 }), false);
  assert.equal(isFresh(null, { ...s, member: false }), false);
});

test('Text der Mitteilung: wie der Push vom Server, ohne Text wenn „Nachrichtentext zeigen“ aus ist', () => {
  assert.deepEqual(notifyText({ name: 'Jonas M.', body: 'Hallo  zusammen!', unread: 1, preview: true }), {
    title: 'Tester-Chat',
    body: 'Jonas M.: Hallo zusammen!',
  });
  assert.equal(notifyText({ name: 'Jonas M.', body: 'x', unread: 3, preview: true }).title, 'Tester-Chat · 3 neue Nachrichten');
  assert.deepEqual(notifyText({ name: 'Jonas M.', body: 'geheim', unread: 1, preview: false }), {
    title: 'LUNAXORA',
    body: 'Neue Nachricht im Tester-Chat',
  });
  assert.equal(notifyText({ name: 'Jonas M.', body: 'geheim', unread: 4, preview: false }).title, 'LUNAXORA');
  assert.ok(notifyText({ name: 'A', body: 'y'.repeat(500), unread: 1, preview: true }).body.length <= 204);
});

test('Fehler verständlich: zu schnell, Skript fehlt, Team geschützt, gesperrt', () => {
  const fast = { code: 'PT429', message: 'too_fast' };
  assert.equal(isTooFast(fast), true);
  assert.equal(isTooFast({ message: 'other' }), false);
  assert.match(testerErrorText(fast, 'x'), /sehr schnell/);
  assert.match(testerErrorText({ code: 'PGRST202', message: 'Could not find tester_chat_state' }, 'x'), /20261220090000_tester_chat\.sql/);
  assert.match(testerErrorText({ code: 'PT409', message: 'admin_protected' }, 'x'), /nicht stummschalten/);
  assert.equal(testerErrorText({ code: 'PT403', message: 'not_chat_admin' }, 'x'), 'Das darf nur das LUNAXORA-Team.');
  assert.match(
    testerErrorText({ code: '42501', message: 'new row violates row-level security policy for table "tester_messages"' }, 'Nicht angekommen.'),
    /^Nicht angekommen\. Vielleicht bist du gerade stummgeschaltet/,
  );
  assert.match(testerErrorText({ message: 'boom' }, 'Fehler.'), /Technische Details: boom/);
  assert.equal(moderationText('mute', 'Jonas M.'), 'Jonas M. ist jetzt 24 Stunden stummgeschaltet.');
  assert.equal(moderationText('ban', 'Jonas M.'), 'Jonas M. ist nicht mehr im Tester-Chat.');
});

test('Menü, Seite und Provider sind verdrahtet – Luna liest nicht mit', () => {
  const items = read('src/features/navigation/nav-items.ts');
  assert.match(items, /name: 'tester-chat',\s*href: '\/tester-chat',\s*label: 'Tester-Chat'/);
  assert.match(read('src/features/team/area-gate.tsx'), /name === 'tester-chat'\) return tester/);
  assert.match(read('src/features/navigation/nav-bar.tsx'), /item\.name === 'tester-chat'/);
  const layout = read('src/app/(app)/(tabs)/_layout.tsx');
  assert.match(layout, /<TesterChatProvider>/);
  assert.match(layout, /<\/TesterChatProvider>/);
  assert.match(read('src/app/(app)/(tabs)/tester-chat.tsx'), /TesterChatScreen/);

  const screen = read('src/features/tester-chat/tester-chat-screen.tsx');
  assert.match(screen, /setOpenChat\(OPEN_ID\)/);
  assert.match(screen, /clearOpenChat\(OPEN_ID\)/);
  assert.match(screen, /askNotifyPermissionOnce\(\)/);
  assert.match(screen, /tester_chat_delete/);
  assert.match(screen, /tester_chat_moderate/);
  assert.doesNotMatch(screen, /from '\.\.\/team\/chat-screen'|features\/team\/chat-screen/);

  const provider = read('src/features/tester-chat/tester-chat-provider.tsx');
  assert.match(provider, /rpc\('tester_chat_state'\)/);
  assert.match(provider, /rpc\('tester_chat_read'\)/);
  assert.match(provider, /await pushActive\(\)/);
  assert.match(provider, /prefs\.tester/);
  assert.match(provider, /kind: 'tester', chat: 'tester'/);
  // Antippen wertet nur NotificationTaps aus (ein zweiter Listener würde ihm das Antippen wegnehmen)
  assert.doesNotMatch(provider, /onNotificationOpen/);
  // Nachrichten anderer erscheinen in der App nie mit E-Mail
  assert.doesNotMatch(provider + screen, /email/i);

  for (const f of ['src/features/assistant/nexy-provider.tsx']) assert.doesNotMatch(read(f), /tester_messages|tester_chat/);
  // Luna wertet den Tester-Chat auch in der Unternehmens-Analyse nicht aus
  assert.doesNotMatch(read('src/features/assistant/analysis-logic.ts') + read('src/features/assistant/analysis-overlay.tsx'), /tester/i);
});

test('Provider: kein „nur für Tester“ ohne Antwort, eigenes Live-Thema je Einhängen, Namen je Konto', () => {
  const provider = read('src/features/tester-chat/tester-chat-provider.tsx');
  // Live-Thema mit Zähler (ein neues Einhängen erwischt nie den Kanal, der gerade geht)
  assert.match(provider, /\.channel\(`tester-chat-\$\{me\}-\$\{\+\+channelSeq\}`\)/);
  assert.match(provider, /supabase\.removeChannel\(channel\)/);
  // Namen vergessen, sobald ein anderes Konto angemeldet ist
  assert.match(provider, /keepPeopleFor\(me\)/);
  assert.match(provider, /if \(peopleUser === user\) return;\s*people\.clear\(\);/);
  // Takt aus pollDelay/refreshOnActive, kein fester 30-Sekunden-Takt für alle
  assert.match(provider, /pollDelay\(/);
  assert.match(provider, /refreshOnActive\(/);
  assert.doesNotMatch(provider, /setInterval\(/);
  // Fehler beim ersten Abruf: offline statt NO_CHAT/„bereit“
  assert.match(provider, /setOffline\(true\)/);
  const screen = read('src/features/tester-chat/tester-chat-screen.tsx');
  assert.match(screen, /Gerade keine Verbindung/);
  assert.match(screen, /chat\.offline/);
});
