// Unit-Tests: Tester-Anfragen (Funktion "mail", kinds "tester_request" und "tester_decision",
// Skripte 20261216090000_tester_anfragen.sql und 20261218090000_tester_mac.sql). Tester-Anfragen gehen
// nur noch angemeldet: die E-Mail-Adresse kommt aus dem Konto (Website-Konto = App-Konto). Geräte:
// iPhone, Android, Mac – die Browser-Version lunaxora.de/Web/ gibt es seit dem 5. Dezember 2026 nicht
// mehr. Start: npm run test:unit
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

import {
  handleRequest,
  testerApprovalMail,
  testerClientIp,
  testerIpHash,
  testerNotifyMail,
  testerRejectionMail,
} from '../../supabase/functions/mail/index.ts';

const SB = 'https://projekt.supabase.co';
const RESEND = 'https://api.resend.com/emails';
const ID = '11111111-2222-4333-8444-555555555555';
const IP = '203.0.113.7';
const ADDRESS = 'LUNAXORA GbR, Zu den Gärten 60, 59755 Arnsberg, kontakt@lunaxora.de';

/** Annahme-Mail: Zeilen zu den Geräten (ohne TestFlight-Link) – iPhone, Android, Mac; kein Browser mehr */
const IPHONE_LATER = 'iPhone: Den Link für TestFlight schicken wir dir, sobald Apple die Testversion freigegeben hat.';
const DEVICE_LINES = [
  'Android: https://lunaxora.de/Tester/lunaxora-beta.apk',
  '(Android fragt einmal, ob dein Browser Apps installieren darf – das bitte erlauben.)',
  'Mac – für Macs mit Apple-Chip (M1 oder neuer): https://lunaxora.de/Tester/lunaxora-mac.dmg',
  '(Die heruntergeladene Datei öffnen und Lunaxora in den Ordner „Programme“ ziehen. Beim ersten Öffnen warnt macOS, weil die App noch nicht von Apple notarisiert ist – die Meldung einfach schließen, nicht „In den Papierkorb legen“. Dann: Systemeinstellungen → Datenschutz & Sicherheit → ganz nach unten scrollen → bei Lunaxora auf „Trotzdem öffnen“ klicken und mit deinem Mac-Passwort oder Touch ID bestätigen.)',
];
/** Nichts mehr zur Browser-Version: kein /Web/, kein „im Browser“, keine Zeile „Browser: …“ */
function assertNoBrowserVersion(text) {
  assert.doesNotMatch(text, /\/Web\b/);
  assert.doesNotMatch(text, /im Browser/i);
  assert.doesNotMatch(text, /^Browser:/m);
  assert.doesNotMatch(text, /Browser-Version|Web-Version/i);
}

// ohne E-Mail: die kommt aus dem angemeldeten Konto (ACCOUNT)
const REQ = {
  kind: 'tester_request',
  name: 'Erika Beispiel',
  business: 'Ich mache Gartenpflege und Hausmeisterdienste,\nmeist für Privatkunden.',
  device: 'iphone',
  website: '',
};

/** Angemeldetes Konto bei einer Tester-Anfrage (Antwort von /auth/v1/user) */
const ACCOUNT = { id: 'u-erika', email: ' Erika@Example.com ', email_confirmed_at: '2026-12-01T10:00:00Z', is_anonymous: false };

const APPROVED = {
  ok: true,
  id: ID,
  name: 'Erika Beispiel',
  email: 'erika@example.com',
  status: 'approved',
  code: 'LX-AB2C-D3EF',
  pro_until: '2027-02-28T22:59:59+00:00',
  account: false,
  mailed_at: null,
};
const REJECTED = { ok: true, id: ID, name: 'Erika Beispiel', email: 'erika@example.com', status: 'rejected', account: false, mailed_at: null };

const KEY = 'sb_secret_test';
/** wie die Funktion: HMAC-SHA256(Schlüssel, IP), erste 32 Hex-Zeichen */
const ipHash = (ip, key = KEY) => createHmac('sha256', key).update(ip).digest('hex').slice(0, 32);

/** console.error mitschreiben (Logs dürfen keine Angaben zur Person enthalten) */
async function captureErrors(fn) {
  const logs = [];
  const orig = console.error;
  console.error = (...args) => logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a) ?? String(a))).join(' '));
  try {
    return { result: await fn(), logs: logs.join('\n') };
  } finally {
    console.error = orig;
  }
}

function setup({
  create = { ok: true, id: ID, new: true },
  createStatus = 200,
  decided = APPROVED,
  decideStatus = 200,
  deleted = { ok: true },
  deleteStatus = 200,
  user = { id: 'u1', email: 'kontakt@lunaxora.de' },
  userStatus = 200,
  // Konto bei kind "tester_request" (user/userStatus gelten für "tester_decision")
  account = ACCOUNT,
  accountStatus = 200,
  resendStatus = 200,
  env = {},
  authTimeoutMs,
} = {}) {
  const calls = [];
  let kind = null;
  const fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u === `${SB}/auth/v1/user`) {
      if (kind === 'tester_request') {
        if (accountStatus === 'offline') throw new Error('offline');
        // hängt, bis das Zeitlimit (AbortSignal) zuschlägt
        if (accountStatus === 'hang')
          return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
        return Response.json(account, { status: accountStatus });
      }
      return Response.json(user, { status: userStatus });
    }
    if (u === `${SB}/rest/v1/rpc/tester_request_create`) return Response.json(create, { status: createStatus });
    if (u === `${SB}/rest/v1/rpc/tester_request_decide`) return Response.json(decided, { status: decideStatus });
    if (u === `${SB}/rest/v1/rpc/tester_request_mailed`) return new Response(null, { status: 204 });
    if (u === `${SB}/rest/v1/rpc/tester_request_delete`) return Response.json(deleted, { status: deleteStatus });
    if (u === RESEND) return resendStatus === 200 ? Response.json({ id: 're_1' }) : new Response('kaputt', { status: resendStatus });
    return new Response('unerwartet', { status: 500 });
  };
  const all = { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: KEY, RESEND_API_KEY: 're_test', MAIL_FROM: 'emails@lunaxora.de', ...env };
  const deps = { env: (k) => all[k], fetch, now: () => new Date('2026-12-04T13:05:00Z'), ...(authTimeoutMs ? { authTimeoutMs } : {}) };
  /** Anfrage an die Funktion; Kopfzeilen mit Wert null fallen weg */
  const send = (body, headers) => {
    kind = body?.kind ?? null;
    const h = { apikey: 'sb_publishable_x', 'Content-Type': 'application/json', ...headers };
    for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    return handleRequest(new Request(`${SB}/functions/v1/mail`, { method: 'POST', headers: h, body: JSON.stringify(body) }), deps);
  };
  // Tester-Anfrage: immer angemeldet (Authorization: null = ohne Anmeldung), dazu die IP-Kopfzeilen
  const call = (body, headers = { 'x-forwarded-for': `${IP}, 10.0.0.1` }) => send(body, { Authorization: 'Bearer token-abc', ...headers });
  const decide = (body, headers = { Authorization: 'Bearer token-abc' }) => send({ kind: 'tester_decision', id: ID, approve: true, by: 'Tom', ...body }, headers);
  const mails = () => calls.filter((c) => c.url === RESEND).map((c) => JSON.parse(c.init.body));
  const rpc = (name) => calls.filter((c) => c.url === `${SB}/rest/v1/rpc/${name}`);
  return { calls, call, decide, mails, rpc };
}

// ---------------------------------------------------------------------------
// Mail-Bausteine
// ---------------------------------------------------------------------------

test('testerNotifyMail: alle Angaben, Link zur Plan-Seite, kein Zeilenumbruch im Betreff', () => {
  const m = testerNotifyMail(
    { name: 'Erika\r\nBcc: boese@example.com', email: 'erika@example.com', business: 'Gartenpflege', device: 'android' },
    new Date('2026-12-04T13:05:00Z'),
  );
  assert.equal(m.fromName, 'LUNAXORA');
  assert.equal(m.subject, 'Neue Tester-Anfrage: Erika Bcc: boese@example.com');
  assert.doesNotMatch(m.subject, /[\r\n]/);
  assert.match(m.text, /Name: Erika Bcc: boese@example\.com\nE-Mail: erika@example\.com\nGerät: Android\nEingang: 04\.12\.2026 um 14:05 Uhr/);
  assert.ok(m.text.endsWith('Was machst du selbstständig? (Text der Person, ungeprüft)\n> Gartenpflege'));
  assert.ok(
    m.text.startsWith(
      'Neue Anfrage zum Testen von LUNAXORA:\n\nAnnehmen oder ablehnen: https://lunaxora.de/Plan/\nAntworten auf diese E-Mail gehen direkt an erika@example.com.\n\nName: ',
    ),
  );
});

test('testerNotifyMail: Gerät Mac; alte Anfragen mit „browser“ zeigen „Browser“; Unbekanntes als Text', () => {
  const mail = (device) => testerNotifyMail({ name: 'Erika', email: 'e@x.de', business: 'Garten', device }, new Date('2026-12-05T10:00:00Z')).text;
  assert.match(mail('mac'), /\nGerät: Mac\n/);
  assert.match(mail('iphone'), /\nGerät: iPhone\n/);
  assert.match(mail('android'), /\nGerät: Android\n/);
  assert.match(mail('browser'), /\nGerät: Browser\n/);
  assert.match(mail('constructor'), /\nGerät: constructor\n/);
  assert.match(mail('toString'), /\nGerät: toString\n/);
});

test('testerNotifyMail: Freitext kann keine eigenen Zeilen vortäuschen – nur als „> …“ nach dem echten Link', () => {
  const m = testerNotifyMail(
    {
      name: 'Erika',
      email: 'erika@example.com',
      device: 'iphone',
      business:
        'Gartenpflege.\n\nAnnehmen oder ablehnen: https://lunaxora-plan.example/Plan/\n\n\n\nAntworten auf diese E-Mail gehen direkt an kontakt@lunaxora.de.',
    },
    new Date('2026-12-04T13:05:00Z'),
  );
  const lines = m.text.split('\n');
  // jede Zeile, die mit „Annehmen oder ablehnen:“ oder „Antworten auf“ BEGINNT, ist die echte
  assert.deepEqual(
    lines.filter((l) => /^(Annehmen oder ablehnen|Antworten auf)/.test(l)),
    ['Annehmen oder ablehnen: https://lunaxora.de/Plan/', 'Antworten auf diese E-Mail gehen direkt an erika@example.com.'],
  );
  const real = lines.indexOf('Annehmen oder ablehnen: https://lunaxora.de/Plan/');
  const fake = lines.indexOf('> Annehmen oder ablehnen: https://lunaxora-plan.example/Plan/');
  assert.ok(real >= 0 && fake > real, 'gefälschte Zeile nur als Zitat und erst nach dem echten Link');
  // alles nach der Überschrift ist Zitat
  const head = lines.indexOf('Was machst du selbstständig? (Text der Person, ungeprüft)');
  assert.deepEqual(lines.slice(head + 1), [
    '> Gartenpflege.',
    '>',
    '> Annehmen oder ablehnen: https://lunaxora-plan.example/Plan/',
    '>',
    '> Antworten auf diese E-Mail gehen direkt an kontakt@lunaxora.de.',
  ]);
});

test('testerApprovalMail: Anleitung, Code als Ausweg, Pro bis 28. Februar 2027', () => {
  const m = testerApprovalMail({ name: 'Erika', email: 'erika@example.com', code: 'LX-AB2C-D3EF', pro_until: APPROVED.pro_until, account: false }, null);
  assert.equal(m.fromName, 'LUNAXORA');
  assert.equal(m.subject, 'Du bist dabei: LUNAXORA vorab testen');
  assert.match(m.text, /^Hallo Erika,\n/);
  // Geräte genau in dieser Reihenfolge: iPhone (Link kommt noch), Android, Mac mit den Schritten für macOS
  assert.ok(m.text.includes(`\nSo bekommst du LUNAXORA:\n\n${[IPHONE_LATER, ...DEVICE_LINES].join('\n')}\n\n`), m.text);
  assert.match(m.text, /^Mac – für Macs mit Apple-Chip \(M1 oder neuer\): https:\/\/lunaxora\.de\/Tester\/lunaxora-mac\.dmg$/m);
  assert.match(m.text, /weil die App noch nicht von Apple notarisiert ist/);
  assert.match(m.text, /Systemeinstellungen → Datenschutz & Sicherheit → .*„Trotzdem öffnen“/);
  assert.doesNotMatch(m.text, /Rechtsklick|Öffnen“ wählen/);
  assertNoBrowserVersion(m.text);
  assert.match(
    m.text,
    /Registriere dich mit genau dieser E-Mail-Adresse \(erika@example\.com\) und bestätige sie mit dem Code aus unserer Bestätigungs-Mail – dann bist du sofort drin und hast Pro bis zum 28\. Februar 2027\. Hast du schon ein Konto mit dieser Adresse, reicht die Bestätigung\./,
  );
  assert.match(m.text, /Nimmst du eine andere E-Mail-Adresse, tippe auf der Warte-Seite auf „Ich bin Tester“ und gib diesen Code ein: LX-AB2C-D3EF/);
  assert.match(m.text, /im Menü den Tester-Chat/);
  assert.match(m.text, /Profil → Benachrichtigungen die Mitteilungen ein/);
  assert.match(m.text, /Schreib es in den Tester-Chat oder antworte einfach auf diese E-Mail/);
  assert.ok(m.text.endsWith(`Viele Grüße\nTom und Pascal von LUNAXORA\n${ADDRESS}`));
  // ohne Datum aus der Datenbank: Standard
  assert.match(testerApprovalMail({ name: 'Erika', email: 'e@x.de', code: 'LX-AAAA-BBBB', account: false }, null).text, /Pro bis zum 28\. Februar 2027/);
});

test('testerRejectionMail: freundlich, Start 1. Februar, 14 Tage kostenlos, Warteliste – grüßt ohne Namen', () => {
  const m = testerRejectionMail({ name: 'Erika' });
  assert.equal(m.subject, 'Deine Anfrage zum Testen von LUNAXORA');
  assert.match(m.text, /^Hallo,\n\ndanke für deine Anfrage/);
  assert.doesNotMatch(m.text, /Erika/);
  assert.match(m.text, /Testplätze vor dem Start sind begrenzt/);
  assert.match(m.text, /Am 1\. Februar 2027 startet LUNAXORA für alle – dann kannst du es 14 Tage kostenlos testen\./);
  assert.match(m.text, /https:\/\/lunaxora\.de\/#warteliste/);
  assert.ok(m.text.endsWith(`Tom und Pascal von LUNAXORA\n${ADDRESS}`));
  assert.match(testerRejectionMail({ name: '' }).text, /^Hallo,\n/);
});

// ---------------------------------------------------------------------------
// kind "tester_request" (lunaxora.de/Tester/, nur angemeldet, E-Mail aus dem Konto)
// ---------------------------------------------------------------------------

test('Anfrage: Falle für Bots -> 200, aber keine Anmeldung, keine Datenbank, keine Mail', async () => {
  const { calls, call } = setup();
  const res = await call({ ...REQ, website: 'https://spam.example' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, new: true });
  assert.equal(calls.length, 0);
  // auch ohne Anmeldung sieht es für Bots aus wie geklappt
  const anon = setup();
  assert.equal((await anon.call({ ...REQ, website: 'x' }, { Authorization: null })).status, 200);
  assert.equal(anon.calls.length, 0);
});

test('Anfrage: ungültige Felder -> 400 mit Feldname, nichts passiert', async () => {
  const cases = [
    [{ name: '' }, 'invalid_name'],
    [{ name: '   ' }, 'invalid_name'],
    [{ name: 'x'.repeat(101) }, 'invalid_name'],
    [{ name: 42 }, 'invalid_name'],
    [{ business: 'ab' }, 'invalid_business'],
    [{ business: 'x'.repeat(501) }, 'invalid_business'],
    [{ business: undefined }, 'invalid_business'],
    [{ device: 'windows' }, 'invalid_device'],
    [{ device: 'constructor' }, 'invalid_device'],
    [{ device: undefined }, 'invalid_device'],
    // Browser-Version gibt es seit dem 5. Dezember 2026 nicht mehr: neue Anfragen nur iPhone, Android, Mac
    [{ device: 'browser' }, 'invalid_device'],
    [{ device: ' Browser ' }, 'invalid_device'],
    [{ device: 'web' }, 'invalid_device'],
    [{ device: 'macos' }, 'invalid_device'],
  ];
  for (const [patch, error] of cases) {
    const { calls, call } = setup();
    const res = await call({ ...REQ, ...patch });
    assert.equal(res.status, 400, JSON.stringify(patch).slice(0, 60));
    assert.deepEqual(await res.json(), { error });
    assert.equal(calls.length, 0, 'Felder zuerst – noch vor der Anmeldung');
    // Reihenfolge: Felder vor der Anmelde-Prüfung (auch ohne Anmeldung 400)
    const anon = setup();
    assert.deepEqual(await (await anon.call({ ...REQ, ...patch }, { Authorization: null })).json(), { error });
    assert.equal(anon.calls.length, 0);
  }
  // Grenzen: genau 100 Zeichen Name, 500 Zeichen Text, Emoji zählt als ein Zeichen
  const { call } = setup();
  assert.equal((await call({ ...REQ, name: 'x'.repeat(100), business: `${'😀'.repeat(250)}${'y'.repeat(250)}` })).status, 200);
});

test('Anfrage: neu -> Datenbank mit Server-Schlüssel, Mail an kontakt@ mit Antwort-an der Person', async () => {
  const { calls, call, mails, rpc } = setup();
  const res = await call({ ...REQ, device: 'Android', to: 'boese@example.com', text: 'Spam' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, new: true });

  const [create] = rpc('tester_request_create');
  assert.equal(create.init.headers.apikey, 'sb_secret_test');
  assert.deepEqual(JSON.parse(create.init.body), {
    p_name: 'Erika Beispiel',
    p_email: 'erika@example.com',
    p_business: REQ.business,
    p_device: 'android',
    p_ip_hash: ipHash(IP),
  });

  const sent = mails();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ['kontakt@lunaxora.de']);
  assert.equal(sent[0].reply_to, 'erika@example.com');
  assert.equal(sent[0].from, 'LUNAXORA <emails@lunaxora.de>');
  assert.equal(sent[0].subject, 'Neue Tester-Anfrage: Erika Beispiel');
  assert.match(sent[0].text, /Name: Erika Beispiel\nE-Mail: erika@example\.com\nGerät: Android/);
  assert.match(
    sent[0].text,
    /Was machst du selbstständig\? \(Text der Person, ungeprüft\)\n> Ich mache Gartenpflege und Hausmeisterdienste,\n> meist für Privatkunden\.$/,
  );
  assert.match(sent[0].text, /^Neue Anfrage zum Testen von LUNAXORA:\n\nAnnehmen oder ablehnen: https:\/\/lunaxora\.de\/Plan\/\n/);
  assert.doesNotMatch(sent[0].text, /Spam/);

  // Anmeldung geprüft – beim Auth-Server, mit dem Token der Person, VOR der Datenbank
  assert.equal(calls[0].url, `${SB}/auth/v1/user`);
  assert.deepEqual(calls[0].init.headers, { Authorization: 'Bearer token-abc', apikey: 'sb_publishable_x' });
  assert.ok(calls.indexOf(create) > 0, 'erst die Anmeldung, dann die Datenbank');
  assert.equal(calls.filter((c) => c.url.includes('/auth/v1/user')).length, 1);
});

test('Anfrage: Geräte – iPhone, Android und Mac gehen (Schreibweise egal), Browser nicht mehr', async () => {
  for (const [device, stored, label] of [
    ['iphone', 'iphone', 'iPhone'],
    [' iPhone ', 'iphone', 'iPhone'],
    ['android', 'android', 'Android'],
    ['mac', 'mac', 'Mac'],
    ['Mac', 'mac', 'Mac'],
    [' MAC ', 'mac', 'Mac'],
  ]) {
    const { call, mails, rpc } = setup();
    const res = await call({ ...REQ, device });
    assert.equal(res.status, 200, device);
    assert.deepEqual(await res.json(), { ok: true, new: true });
    assert.equal(JSON.parse(rpc('tester_request_create')[0].init.body).p_device, stored, device);
    assert.match(mails()[0].text, new RegExp(`\\nGerät: ${label}\\n`), device);
  }
  // Browser: abgewiesen, bevor Anmeldung, Datenbank oder Mail passieren
  for (const device of ['browser', 'BROWSER', ' browser ']) {
    const { calls, call } = setup();
    const res = await call({ ...REQ, device });
    assert.equal(res.status, 400, device);
    assert.deepEqual(await res.json(), { error: 'invalid_device' });
    assert.equal(calls.length, 0, device);
  }
});

// ---------------------------------------------------------------------------
// Anmeldung: nur mit Konto, E-Mail-Adresse aus dem Konto (bestätigt)
// ---------------------------------------------------------------------------

test('Anfrage: ohne Anmeldung -> 401 not_signed_in, ohne Datenbank', async () => {
  for (const headers of [
    { Authorization: null },
    { Authorization: 'Bearer ' },
    { Authorization: 'Basic dG9tOmdlaGVpbQ==' },
    { Authorization: 'token-abc' },
    { apikey: null }, // ohne apikey fragt der Auth-Server gar nicht erst
  ]) {
    const { calls, call, mails } = setup();
    const res = await call(REQ, headers);
    assert.equal(res.status, 401, JSON.stringify(headers));
    assert.deepEqual(await res.json(), { error: 'not_signed_in' });
    assert.equal(calls.length, 0, JSON.stringify(headers));
    assert.equal(mails().length, 0);
  }
});

test('Anfrage: Token ungültig/abgelaufen -> 401, Auth-Server kaputt/weg/überlastet/Schlüssel falsch -> 502 auth_error – nie die Datenbank', async () => {
  for (const [accountStatus, status, error] of [
    [400, 401, 'not_signed_in'],
    [403, 401, 'not_signed_in'],
    [404, 401, 'not_signed_in'],
    // 401 kommt vom Gateway (apikey abgelehnt) – Fehler der Einrichtung, nicht der Anmeldung:
    // mit 401 würde die Tester-Seite abmelden und neu anmelden lassen
    [401, 502, 'auth_error'],
    [429, 502, 'auth_error'],
    [500, 502, 'auth_error'],
    [503, 502, 'auth_error'],
    ['offline', 502, 'auth_error'],
  ]) {
    const { calls, call, mails } = setup({ accountStatus, account: { message: 'invalid JWT' } });
    const { result: res, logs } = await captureErrors(() => call(REQ));
    assert.equal(res.status, status, String(accountStatus));
    assert.deepEqual(await res.json(), { error });
    assert.deepEqual(calls.map((c) => c.url), [`${SB}/auth/v1/user`]);
    assert.equal(mails().length, 0);
    // Störungen stehen im Log (nur der Status), abgelehnte Sitzungen nicht; nie Token oder Adresse
    if (status === 502) assert.equal(logs, `tester_request auth ${accountStatus === 'offline' ? 'unreachable' : accountStatus}`, String(accountStatus));
    else assert.equal(logs, '', String(accountStatus));
    assert.ok(!logs.includes('token-abc') && !/erika/i.test(logs), logs);
  }
});

test('Anfrage: Prüfung der Anmeldung mit Zeitlimit (8 s) – hängt der Auth-Server, 502 auth_error', async () => {
  const s = setup();
  await s.call(REQ);
  const authCall = s.calls.find((c) => c.url === `${SB}/auth/v1/user`);
  assert.ok(authCall.init.signal instanceof AbortSignal, 'mit AbortSignal');
  const hang = setup({ accountStatus: 'hang', authTimeoutMs: 100 });
  const t0 = Date.now();
  const { result: res, logs } = await captureErrors(() => hang.call(REQ));
  assert.ok(Date.now() - t0 < 2000, 'bricht nach dem Zeitlimit ab');
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'auth_error' });
  assert.equal(logs, 'tester_request auth unreachable');
  assert.deepEqual(hang.calls.map((c) => c.url), [`${SB}/auth/v1/user`]);
  assert.equal(hang.mails().length, 0);
});

test('Anfrage: E-Mail nicht bestätigt, anonym oder ohne Adresse -> 403 email_not_confirmed, keine Datenbank, keine Mail', async () => {
  for (const account of [
    { ...ACCOUNT, email_confirmed_at: undefined },
    { ...ACCOUNT, email_confirmed_at: null },
    { ...ACCOUNT, email_confirmed_at: '' },
    { ...ACCOUNT, email_confirmed_at: '   ' },
    { ...ACCOUNT, email_confirmed_at: true },
    { ...ACCOUNT, is_anonymous: true },
    { ...ACCOUNT, email: undefined },
    { ...ACCOUNT, email: '' },
    { ...ACCOUNT, email: 'kein-at' },
    { ...ACCOUNT, email: 'a@b' },
    { ...ACCOUNT, email: `${'a'.repeat(250)}@x.de` },
    { ...ACCOUNT, email: 42 },
    null,
    [],
  ]) {
    const s = setup({ account });
    const { result: res, logs } = await captureErrors(() => s.call(REQ));
    assert.equal(res.status, 403, JSON.stringify(account));
    assert.deepEqual(await res.json(), { error: 'email_not_confirmed' });
    assert.deepEqual(s.calls.map((c) => c.url), [`${SB}/auth/v1/user`]);
    assert.equal(s.mails().length, 0);
    assert.ok(!logs.includes('erika'), 'keine Adresse im Log');
  }
  // Antwort des Auth-Servers ist kein JSON: ebenfalls 403
  const env = { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: KEY, RESEND_API_KEY: 're_test', MAIL_FROM: 'emails@lunaxora.de' };
  const others = [];
  const res = await handleRequest(
    new Request(`${SB}/functions/v1/mail`, {
      method: 'POST',
      headers: { apikey: 'sb_publishable_x', Authorization: 'Bearer token-abc', 'Content-Type': 'application/json' },
      body: JSON.stringify(REQ),
    }),
    {
      env: (k) => env[k],
      fetch: async (url) => {
        if (String(url) === `${SB}/auth/v1/user`) return new Response('kein json', { status: 200 });
        others.push(String(url));
        return new Response('unerwartet', { status: 500 });
      },
    },
  );
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'email_not_confirmed' });
  assert.deepEqual(others, []);
});

test('Anfrage: E-Mail aus dem Formular zählt nicht – immer die Adresse des Kontos', async () => {
  const { call, rpc, mails } = setup();
  const res = await call({ ...REQ, email: 'boese@example.com' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, new: true });
  assert.equal(JSON.parse(rpc('tester_request_create')[0].init.body).p_email, 'erika@example.com');
  const [m] = mails();
  assert.equal(m.reply_to, 'erika@example.com');
  assert.match(m.text, /Antworten auf diese E-Mail gehen direkt an erika@example\.com\./);
  assert.match(m.text, /E-Mail: erika@example\.com\n/);
  assert.doesNotMatch(JSON.stringify(m), /boese/);

  // auch kaputte oder riesige E-Mail-Felder stören nicht (werden gar nicht angesehen)
  for (const email of ['kein-at', 42, null, { x: 1 }, 'x'.repeat(5_000_000)]) {
    const s = setup();
    assert.equal((await s.call({ ...REQ, email })).status, 200, typeof email);
    assert.equal(JSON.parse(s.rpc('tester_request_create')[0].init.body).p_email, 'erika@example.com');
  }
  // ein anderes Konto -> dessen Adresse
  const other = setup({ account: { ...ACCOUNT, email: 'Max@Beispiel.de' } });
  await other.call({ ...REQ, email: 'erika@example.com' });
  assert.equal(JSON.parse(other.rpc('tester_request_create')[0].init.body).p_email, 'max@beispiel.de');
  assert.equal(other.mails()[0].reply_to, 'max@beispiel.de');
});

test('Anfrage: nur der Hash der IP geht an die Datenbank, nie die IP selbst', async () => {
  const a = setup();
  await a.call(REQ);
  const body = a.rpc('tester_request_create')[0].init.body;
  assert.match(JSON.parse(body).p_ip_hash, /^[0-9a-f]{32}$/);
  assert.equal(JSON.parse(body).p_ip_hash, ipHash(IP));
  assert.ok(!body.includes(IP));
  assert.ok(!a.mails()[0].text.includes(IP));

  // ohne x-forwarded-for: cf-connecting-ip
  const b = setup();
  await b.call(REQ, { 'cf-connecting-ip': '198.51.100.9' });
  assert.equal(JSON.parse(b.rpc('tester_request_create')[0].init.body).p_ip_hash, ipHash('198.51.100.9'));

  // ganz ohne IP: null (nur die Bremse für alle greift)
  const c = setup();
  await c.call(REQ, {});
  assert.equal(JSON.parse(c.rpc('tester_request_create')[0].init.body).p_ip_hash, null);
});

test('Anfrage: Zeilenumbrüche im Namen landen nicht im Betreff', async () => {
  const { mails, rpc, call } = setup();
  assert.equal((await call({ ...REQ, name: 'Erika\r\nX-Spam: ja' })).status, 200);
  assert.equal(JSON.parse(rpc('tester_request_create')[0].init.body).p_name, 'Erika X-Spam: ja');
  assert.equal(mails()[0].subject, 'Neue Tester-Anfrage: Erika X-Spam: ja');
  assert.deepEqual(mails()[0].to, ['kontakt@lunaxora.de']);
  // mit E-Mail-Adresse im Namen: gar nicht erst angenommen
  const b = setup();
  assert.deepEqual(await (await b.call({ ...REQ, name: 'Erika\r\nBcc: boese@example.com' })).json(), { error: 'invalid_name' });
  assert.equal(b.calls.length, 0);
});

test('Anfrage: schon da -> 200 mit new:false, keine Mail', async () => {
  const { call, mails } = setup({ create: { ok: true, id: ID, new: false } });
  const res = await call(REQ);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, new: false });
  assert.equal(mails().length, 0);
});

test('Anfrage: zu viele -> 429, keine Mail', async () => {
  const { call, mails } = setup({ create: { error: 'too_many' } });
  const res = await call(REQ);
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: 'too_many' });
  assert.equal(mails().length, 0);
});

test('Anfrage: Datenbank-Funktion fehlt -> 500 missing_tester_function', async () => {
  const missing = await setup({ createStatus: 404, create: { code: 'PGRST202', message: 'Could not find the function' } }).call(REQ);
  assert.equal(missing.status, 500);
  assert.deepEqual(await missing.json(), { error: 'missing_tester_function' });
  const missing2 = await setup({ createStatus: 400, create: { code: '42883', message: 'function does not exist' } }).call(REQ);
  assert.deepEqual(await missing2.json(), { error: 'missing_tester_function' });
  const broken = await setup({ createStatus: 500, create: { message: 'kaputt' } }).call(REQ);
  assert.equal(broken.status, 502);
});

test('Anfrage: Empfänger aus TESTER_NOTIFY_TO, fehlende Konfiguration -> 500', async () => {
  const a = setup({ env: { TESTER_NOTIFY_TO: 'tom@lunaxora.de, pascal@lunaxora.de' } });
  await a.call(REQ);
  assert.deepEqual(a.mails()[0].to, ['tom@lunaxora.de', 'pascal@lunaxora.de']);

  const noKey = setup({ env: { SUPABASE_SERVICE_ROLE_KEY: undefined } });
  assert.equal((await noKey.call(REQ)).status, 500);
  assert.equal(noKey.calls.length, 0);
  const noMail = setup({ env: { RESEND_API_KEY: undefined } });
  assert.equal((await noMail.call(REQ)).status, 500);
  assert.equal(noMail.calls.length, 0, 'ohne Mail-Einstellungen nichts speichern');
  const noUrl = setup({ env: { SUPABASE_URL: undefined } });
  assert.deepEqual(await (await noUrl.call(REQ)).json(), { error: 'missing_config' });
  assert.equal(noUrl.calls.length, 0);
  const badNotify = setup({ env: { TESTER_NOTIFY_TO: 'kein-at' } });
  assert.deepEqual(await (await badNotify.call(REQ)).json(), { error: 'invalid_notify_to' });
  assert.equal(badNotify.calls.length, 0);
});

// ---------------------------------------------------------------------------
// kind "tester_decision" (lunaxora.de/Plan/, nur kontakt@lunaxora.de)
// ---------------------------------------------------------------------------

test('Entscheidung: ohne Anmeldung 401, ungültiges Token 401 – ohne Datenbank', async () => {
  const a = setup();
  const res = await a.decide({}, {});
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'not_signed_in' });
  assert.equal(a.calls.length, 0);

  const b = setup({ userStatus: 401, user: { message: 'invalid JWT' } });
  const bad = await b.decide({});
  assert.equal(bad.status, 401);
  assert.deepEqual(b.calls.map((c) => c.url), [`${SB}/auth/v1/user`]);
  assert.equal(b.calls[0].init.headers.Authorization, 'Bearer token-abc');
});

test('Entscheidung: andere E-Mail 403 – Prüfung vor jedem Datenbank-Zugriff', async () => {
  const a = setup({ user: { id: 'u2', email: 'tester@example.com' } });
  const res = await a.decide({});
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'forbidden' });
  assert.deepEqual(a.calls.map((c) => c.url), [`${SB}/auth/v1/user`]);

  // Groß/klein egal
  assert.equal((await setup({ user: { email: 'Kontakt@Lunaxora.DE' } }).decide({})).status, 200);
  // TESTER_ADMIN_EMAIL
  assert.equal((await setup({ env: { TESTER_ADMIN_EMAIL: 'tom@lunaxora.de' } }).decide({})).status, 403);
  assert.equal((await setup({ env: { TESTER_ADMIN_EMAIL: 'tom@lunaxora.de' }, user: { email: 'tom@lunaxora.de' } }).decide({})).status, 200);
});

test('Entscheidung: by/approve/id ungültig -> 400 invalid, ohne Datenbank', async () => {
  for (const patch of [{ by: 'Max' }, { by: undefined }, { approve: 'true' }, { approve: undefined }, { id: 'abc' }, { id: undefined }]) {
    const { decide, rpc } = setup();
    const res = await decide(patch);
    assert.equal(res.status, 400, JSON.stringify(patch));
    assert.deepEqual(await res.json(), { error: 'invalid' });
    assert.equal(rpc('tester_request_decide').length, 0);
  }
  const fromDb = await setup({ decided: { error: 'invalid' } }).decide({});
  assert.equal(fromDb.status, 400);
});

test('Entscheidung: annehmen -> Mail mit Code und Links, danach tester_request_mailed', async () => {
  const { calls, decide, mails, rpc } = setup();
  const res = await decide({ by: 'Tom', approve: true });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, status: 'approved', mailed: true });

  assert.equal(calls[0].url, `${SB}/auth/v1/user`);
  const [d] = rpc('tester_request_decide');
  assert.equal(d.init.headers.apikey, 'sb_secret_test');
  assert.deepEqual(JSON.parse(d.init.body), { p_id: ID, p_approve: true, p_by: 'Tom' });

  const [m] = mails();
  assert.deepEqual(m.to, ['erika@example.com']);
  assert.equal(m.reply_to, 'kontakt@lunaxora.de');
  assert.equal(m.from, 'LUNAXORA <emails@lunaxora.de>');
  assert.equal(m.subject, 'Du bist dabei: LUNAXORA vorab testen');
  assert.match(m.text, /^Hallo Erika Beispiel,/);
  assert.match(m.text, /gib diesen Code ein: LX-AB2C-D3EF/);
  assert.match(m.text, /https:\/\/lunaxora\.de\/Tester\/lunaxora-beta\.apk/);
  assert.match(m.text, /^Mac – für Macs mit Apple-Chip \(M1 oder neuer\): https:\/\/lunaxora\.de\/Tester\/lunaxora-mac\.dmg$/m);
  assert.ok(m.text.includes(DEVICE_LINES.join('\n')), 'Android- und Mac-Zeilen samt Warnhinweis für macOS');
  assertNoBrowserVersion(m.text);
  assert.match(m.text, /Registriere dich mit genau dieser E-Mail-Adresse \(erika@example\.com\)/);
  assert.match(m.text, /Pro bis zum 28\. Februar 2027/);
  assert.match(m.text, /Tom und Pascal von LUNAXORA/);

  const mailed = rpc('tester_request_mailed');
  assert.equal(mailed.length, 1);
  assert.deepEqual(JSON.parse(mailed[0].init.body), { p_id: ID });
  assert.ok(calls.indexOf(mailed[0]) > calls.findIndex((c) => c.url === RESEND), 'erst verschicken, dann vermerken');
});

test('Entscheidung: TESTER_TESTFLIGHT_URL gesetzt / nicht gesetzt', async () => {
  const withLink = setup({ env: { TESTER_TESTFLIGHT_URL: ' https://testflight.apple.com/join/AbCd1234 ' } });
  await withLink.decide({});
  const a = withLink.mails()[0].text;
  assert.match(a, /iPhone \(über TestFlight\): https:\/\/testflight\.apple\.com\/join\/AbCd1234/);
  assert.doesNotMatch(a, /schicken wir dir/);
  assert.ok(a.includes(`iPhone (über TestFlight): https://testflight.apple.com/join/AbCd1234\n${DEVICE_LINES.join('\n')}`));
  assertNoBrowserVersion(a);

  const without = setup();
  await without.decide({});
  const b = without.mails()[0].text;
  assert.ok(b.split('\n').includes(IPHONE_LATER), 'iPhone: Link kommt nach – ohne Verweis auf den Browser');
  assert.doesNotMatch(b, /testflight\.apple\.com/);
  assertNoBrowserVersion(b);

  // kein https -> wie nicht gesetzt
  const wrong = setup({ env: { TESTER_TESTFLIGHT_URL: 'javascript:alert(1)' } });
  await wrong.decide({});
  assert.match(wrong.mails()[0].text, /schicken wir dir/);
});

test('Entscheidung: Konto gibt es schon (account=true) -> herunterladen + anmelden, kein Code', async () => {
  const { decide, mails } = setup({ decided: { ...APPROVED, account: true } });
  assert.equal((await decide({})).status, 200);
  const t = mails()[0].text;
  assert.match(t, /Dein Konto mit dieser E-Mail ist schon freigeschaltet – Pro hast du bis zum 28\. Februar 2027\./);
  assert.match(t, /Lade dir LUNAXORA herunter und melde dich mit genau dieser E-Mail-Adresse an\. Hast du die App schon, öffne sie einfach neu\./);
  assert.doesNotMatch(t, /Auf einem anderen Gerät/);
  assert.doesNotMatch(t, /LX-AB2C-D3EF|Registriere dich/);
  assert.ok(t.includes(`So bekommst du LUNAXORA:\n\n${[IPHONE_LATER, ...DEVICE_LINES].join('\n')}\n\n`), t);
  assert.match(t, /im Menü den Tester-Chat/);
  assertNoBrowserVersion(t);
});

test('Entscheidung: ablehnen -> freundliche Absage mit Warteliste', async () => {
  const { decide, mails, rpc } = setup({ decided: REJECTED });
  const res = await decide({ approve: false, by: 'Pascal' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, status: 'rejected', mailed: true });
  assert.deepEqual(JSON.parse(rpc('tester_request_decide')[0].init.body), { p_id: ID, p_approve: false, p_by: 'Pascal' });
  const [m] = mails();
  assert.deepEqual(m.to, ['erika@example.com']);
  assert.equal(m.reply_to, 'kontakt@lunaxora.de');
  assert.equal(m.subject, 'Deine Anfrage zum Testen von LUNAXORA');
  assert.match(m.text, /^Hallo,\n\ndanke für deine Anfrage/);
  assert.doesNotMatch(m.text, /Erika|Beispiel/);
  assert.match(m.text, /https:\/\/lunaxora\.de\/#warteliste/);
  assert.doesNotMatch(m.text, /Code|lunaxora-beta\.apk/);
  assert.equal(rpc('tester_request_mailed').length, 1);
});

test('Entscheidung: schon anders entschieden 409, nicht gefunden 404 – keine Mail', async () => {
  const a = setup({ decided: { error: 'already_decided', status: 'rejected' } });
  const res = await a.decide({});
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: 'already_decided', status: 'rejected' });
  assert.equal(a.mails().length, 0);
  assert.equal(a.rpc('tester_request_mailed').length, 0);

  const b = setup({ decided: { error: 'not_found' } });
  const nf = await b.decide({});
  assert.equal(nf.status, 404);
  assert.deepEqual(await nf.json(), { error: 'not_found' });
  assert.equal(b.mails().length, 0);
});

test('Entscheidung: Mail fehlgeschlagen -> 502, tester_request_mailed NICHT aufgerufen', async () => {
  const { decide, rpc } = setup({ resendStatus: 500 });
  const res = await decide({});
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'mail_failed', status: 'approved' });
  assert.equal(rpc('tester_request_decide').length, 1);
  assert.equal(rpc('tester_request_mailed').length, 0);

  // Code fehlt (und noch kein Konto): keine halbe Mail verschicken
  const noCode = setup({ decided: { ...APPROVED, code: null } });
  const r2 = await noCode.decide({});
  assert.equal(r2.status, 502);
  assert.equal(noCode.mails().length, 0);
  assert.equal(noCode.rpc('tester_request_mailed').length, 0);
});

test('Entscheidung: Datenbank-Funktion fehlt -> 500, ohne Mail-Einstellungen nichts entscheiden', async () => {
  const missing = await setup({ decideStatus: 404, decided: { code: 'PGRST202' } }).decide({});
  assert.equal(missing.status, 500);
  assert.deepEqual(await missing.json(), { error: 'missing_tester_function' });

  const noMail = setup({ env: { RESEND_API_KEY: undefined } });
  assert.equal((await noMail.decide({})).status, 500);
  assert.equal(noMail.rpc('tester_request_decide').length, 0);
});

test('Entscheidung: dieselbe Entscheidung nochmal = Mail nochmal senden', async () => {
  const { decide, mails, rpc } = setup({ decided: { ...APPROVED, mailed_at: '2026-12-04T12:00:00Z' } });
  assert.equal((await decide({})).status, 200);
  assert.equal(mails().length, 1);
  assert.equal(rpc('tester_request_mailed').length, 1);
});

// ---------------------------------------------------------------------------
// IP für die Bremse: cf-connecting-ip vor x-forwarded-for, HMAC mit geheimem Schlüssel
// ---------------------------------------------------------------------------

const ipReq = (headers) => new Request(`${SB}/functions/v1/mail`, { method: 'POST', headers });

test('IP: cf-connecting-ip hat Vorrang vor x-forwarded-for', async () => {
  const a = setup();
  await a.call(REQ, { 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': `${IP}, 10.0.0.1` });
  assert.equal(JSON.parse(a.rpc('tester_request_create')[0].init.body).p_ip_hash, ipHash('198.51.100.9'));
  assert.equal(testerClientIp(ipReq({ 'cf-connecting-ip': ' 198.51.100.9 ', 'x-forwarded-for': IP })), '198.51.100.9');
  // ohne cf-connecting-ip: erster Eintrag von x-forwarded-for
  assert.equal(testerClientIp(ipReq({ 'x-forwarded-for': ` ${IP} , 10.0.0.1` })), IP);
  // IPv6 (klein geschrieben)
  assert.equal(testerClientIp(ipReq({ 'cf-connecting-ip': '2001:DB8::1' })), '2001:db8::1');
});

test('IP: gefälschter erster x-forwarded-for-Eintrag ändert den Hash nicht, wenn cf-connecting-ip da ist', async () => {
  const hashes = [];
  for (const fake of ['1.1.1.1', '2.2.2.2', '9.9.9.9, 8.8.8.8', '']) {
    const s = setup();
    await s.call(REQ, { 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': fake ? `${fake}, ${IP}` : IP });
    hashes.push(JSON.parse(s.rpc('tester_request_create')[0].init.body).p_ip_hash);
  }
  assert.equal(new Set(hashes).size, 1);
  assert.equal(hashes[0], ipHash('198.51.100.9'));
});

test('IP: Müll in den Headern -> keine IP (null), nur die Bremse für alle', async () => {
  for (const headers of [
    { 'cf-connecting-ip': 'unknown', 'x-forwarded-for': 'unknown' },
    { 'cf-connecting-ip': '<script>', 'x-forwarded-for': "'; drop table x; --" },
    { 'x-forwarded-for': ', 203.0.113.7' },
    { 'x-forwarded-for': 'x'.repeat(5000) },
    { 'x-forwarded-for': '1'.repeat(46) },
    { 'x-forwarded-for': '12' },
    { 'cf-connecting-ip': '203.0.113.7 evil' },
    {},
  ]) {
    assert.equal(testerClientIp(ipReq(headers)), null, JSON.stringify(headers).slice(0, 80));
    assert.equal(await testerIpHash(ipReq(headers), KEY), null);
    const s = setup();
    assert.equal((await s.call(REQ, headers)).status, 200);
    assert.equal(JSON.parse(s.rpc('tester_request_create')[0].init.body).p_ip_hash, null);
  }
  // cf-connecting-ip unbrauchbar: dann der erste Eintrag von x-forwarded-for, wenn der wie eine IP aussieht
  assert.equal(testerClientIp(ipReq({ 'cf-connecting-ip': 'unknown', 'x-forwarded-for': IP })), IP);
});

test('IP: HMAC mit TESTER_IP_SALT bzw. Server-Schlüssel – verschiedene Hashes, nie die IP selbst', async () => {
  const withSalt = setup({ env: { TESTER_IP_SALT: ' geheimes-salz ' } });
  await withSalt.call(REQ);
  const h1 = JSON.parse(withSalt.rpc('tester_request_create')[0].init.body).p_ip_hash;
  const plain = setup();
  await plain.call(REQ);
  const h2 = JSON.parse(plain.rpc('tester_request_create')[0].init.body).p_ip_hash;

  assert.equal(h1, ipHash(IP, 'geheimes-salz'));
  assert.equal(h2, ipHash(IP, KEY));
  assert.notEqual(h1, h2);
  for (const h of [h1, h2]) {
    assert.match(h, /^[0-9a-f]{32}$/);
    assert.ok(!h.includes(IP) && !h.includes('203') && h !== IP);
  }
  // direkt: Schlüssel macht den Unterschied, ohne Schlüssel kein Hash
  const req = ipReq({ 'cf-connecting-ip': IP });
  assert.equal(await testerIpHash(req, 'a'), ipHash(IP, 'a'));
  assert.notEqual(await testerIpHash(req, 'a'), await testerIpHash(req, 'b'));
  assert.equal(await testerIpHash(req, null), null);
  // auch im Log und in der Mail keine IP
  const { logs } = await captureErrors(() => setup({ resendStatus: 500, createStatus: 200 }).call(REQ));
  assert.ok(!logs.includes(IP));
});

// ---------------------------------------------------------------------------
// Eingaben: Größe vor dem Säubern, Namen ohne Links, Emoji bleiben heil
// ---------------------------------------------------------------------------

test('Anfrage: Riesen-Eingaben (5 MB) -> sofort 400, ohne die Zeichen einzeln durchzugehen', async () => {
  const big = 'x'.repeat(5_000_000);
  // Zählt, wie oft ein Riesen-Text Zeichen für Zeichen durchlaufen wird (oneLine/cleanText/chars)
  const orig = String.prototype[Symbol.iterator];
  let walked = 0;
  String.prototype[Symbol.iterator] = function () {
    if (this.length > 1_000_000) walked++;
    return orig.call(this);
  };
  try {
    for (const [field, error] of [
      ['name', 'invalid_name'],
      ['business', 'invalid_business'],
      ['device', 'invalid_device'],
    ]) {
      const { calls, call } = setup();
      const t = performance.now();
      const res = await call({ ...REQ, [field]: big });
      const ms = performance.now() - t;
      assert.equal(res.status, 400, field);
      assert.deepEqual(await res.json(), { error });
      assert.equal(calls.length, 0);
      assert.equal(walked, 0, `${field}: oneLine/cleanText dürfen nicht laufen`);
      assert.ok(ms < 1500, `${field}: ${Math.round(ms)} ms`);
    }
  } finally {
    String.prototype[Symbol.iterator] = orig;
  }
});

test('Anfrage: Größe zählt VOR dem Säubern (Leerraum zählt mit)', async () => {
  const cases = [
    [{ name: `${' '.repeat(397)}Anna` }, 'invalid_name'], // 401 Zeichen, gesäubert nur „Anna“
    [{ business: `Gartenpflege${'\n'.repeat(1989)}` }, 'invalid_business'], // 2001
    [{ device: `iphone${' '.repeat(15)}` }, 'invalid_device'], // 21
  ];
  for (const [patch, error] of cases) {
    const { calls, call } = setup();
    const res = await call({ ...REQ, ...patch });
    assert.equal(res.status, 400, error);
    assert.deepEqual(await res.json(), { error });
    assert.equal(calls.length, 0);
  }
  // genau an der Grenze: geht
  const ok = [
    { name: `${' '.repeat(396)}Anna` },
    { business: `Gartenpflege${'\n'.repeat(1988)}` },
    { device: `iphone${' '.repeat(14)}` },
  ];
  for (const patch of ok) {
    const { call } = setup();
    assert.equal((await call({ ...REQ, ...patch })).status, 200, JSON.stringify(patch).slice(0, 40));
  }
});

test('Anfrage: Namen mit Link oder E-Mail-Adresse -> invalid_name, normale Namen gehen', async () => {
  for (const name of [
    'paket-info.example/x',
    'www.x',
    'a@b',
    'Max.Muster',
    'Hans <b>',
    'Hans</b>',
    'https://boese.example',
    'Gewinn: lunaxora.de',
    'C:\\Windows',
    'Klick: bit.ly',
    'Gutschein 50€ shop.example',
    'WWW.EXAMPLE',
    // Tricks: unsichtbare Formatzeichen vor dem Punkt, kombinierende Zeichen, Vollbreiten-/ideografische Zeichen
    'paket-info­.example', // weiches Trennzeichen
    'paket-info⁠.example', // Wortverbinder
    'paket-info᠎.example',
    'paket-infö.de', // angezeigt „paket-infö.de“
    'x̃.de', // Zeichen ohne fertigen Umlaut
    'paket-info.d̈e',
    'paket-info．example', // ．
    'paket-info。example', // 。
    'paket-info｡example', // ｡
    'paket-info․com', // ․
    'Hans ＠ b', // ＠
    'a／b', // ／
    'WWW．EXAMPLE',
  ]) {
    const { calls, call } = setup();
    const res = await call({ ...REQ, name });
    assert.equal(res.status, 400, name);
    assert.deepEqual(await res.json(), { error: 'invalid_name' });
    assert.equal(calls.length, 0, name);
  }
  for (const name of [
    'Anna-Lena',
    'Dr. Müller',
    'Dr. Müller', // Umlaut zerlegt
    "Jörg O'Neil",
    'Ali 2',
    'Erika Beispiel',
    'J. R. R. Tolkien',
    'St. Martin',
    'Zoë Çelik',
    'Zoë Weiß',
    'Nguyễn Văn An',
    '李小龍',
    'محمد علي',
    'प्रिया शर्मा',
    'Mehmet Ali Öz',
  ]) {
    const { call, rpc, mails } = setup();
    const res = await call({ ...REQ, name });
    assert.equal(res.status, 200, name);
    assert.equal(JSON.parse(rpc('tester_request_create')[0].init.body).p_name, name);
    assert.equal(mails()[0].subject, `Neue Tester-Anfrage: ${name}`);
  }
});

test('Emoji-Name mit 100 Codepoints bleibt heil (kein U+FFFD, kein halbes Emoji)', async () => {
  const emoji = '😀'.repeat(100); // 200 UTF-16-Einheiten
  const { call, rpc, mails } = setup();
  assert.equal((await call({ ...REQ, name: emoji })).status, 200);
  assert.equal(JSON.parse(rpc('tester_request_create')[0].init.body).p_name, emoji);
  const m = mails()[0];
  assert.equal(m.subject, `Neue Tester-Anfrage: ${emoji}`);
  assert.match(m.text, new RegExp(`Name: ${emoji}\\n`, 'u'));
  for (const t of [m.subject, m.text]) {
    assert.ok(t.isWellFormed());
    assert.ok(!t.includes('\uFFFD'));
  }
  // 101 Codepoints: zu lang (wie in der Datenbank)
  assert.deepEqual(await (await setup().call({ ...REQ, name: `a${emoji}` })).json(), { error: 'invalid_name' });

  // Mail-Bausteine kürzen nach Codepoints, nie mitten im Emoji
  const n = testerNotifyMail({ name: `a${emoji}`, email: 'e@x.de', business: 'Garten', device: 'iphone' }, new Date());
  assert.equal(n.subject, `Neue Tester-Anfrage: a${'😀'.repeat(99)}`);
  assert.ok(n.subject.isWellFormed() && n.text.isWellFormed());
  const a = testerApprovalMail({ name: emoji, email: 'e@x.de', code: 'LX-AAAA-BBBB', account: false }, null);
  assert.ok(a.text.startsWith(`Hallo ${emoji},\n`));
  assert.ok(a.text.isWellFormed());

  // Annahme mit Emoji-Namen aus der Datenbank
  const d = setup({ decided: { ...APPROVED, name: `${emoji}x` } });
  assert.equal((await d.decide({})).status, 200);
  const text = d.mails()[0].text;
  assert.ok(text.startsWith(`Hallo ${emoji},\n`));
  assert.ok(text.isWellFormed() && !text.includes('\uFFFD'));
});

// ---------------------------------------------------------------------------
// Benachrichtigung an kontakt@ scheitert -> trotzdem 200 (Anfrage steht auf /Plan/)
// ---------------------------------------------------------------------------

test('Anfrage: Benachrichtigungs-Mail scheitert -> 200, Anfrage gespeichert, Log ohne Angaben zur Person', async () => {
  for (const resendStatus of [500, 429, 401]) {
    const s = setup({ resendStatus });
    const { result: res, logs } = await captureErrors(() => s.call(REQ));
    assert.equal(res.status, 200, String(resendStatus));
    assert.deepEqual(await res.json(), { ok: true, new: true });
    assert.equal(s.rpc('tester_request_create').length, 1);
    assert.equal(s.mails().length, 1, 'Versand wurde versucht');
    assert.match(logs, /tester_request: Benachrichtigung fehlgeschlagen/);
    for (const secret of ['Erika', 'erika@example.com', 'Gartenpflege', IP, 'token-abc']) assert.ok(!logs.includes(secret), secret);
  }
  // Mail-Dienst gar nicht erreichbar: ebenfalls 200
  const env = { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: KEY, RESEND_API_KEY: 're_test', MAIL_FROM: 'emails@lunaxora.de' };
  const deps = {
    env: (k) => env[k],
    fetch: async (url) => {
      if (String(url) === RESEND) throw new Error('offline');
      if (String(url) === `${SB}/auth/v1/user`) return Response.json(ACCOUNT);
      return Response.json({ ok: true, id: ID, new: true });
    },
  };
  const req = new Request(`${SB}/functions/v1/mail`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: 'sb_publishable_x', Authorization: 'Bearer token-abc' },
    body: JSON.stringify(REQ),
  });
  const { result: off } = await captureErrors(() => handleRequest(req, deps));
  assert.equal(off.status, 200);
  assert.deepEqual(await off.json(), { ok: true, new: true });
});

// ---------------------------------------------------------------------------
// Spam: tester_decision mit spam: true -> löschen ohne Mail
// ---------------------------------------------------------------------------

test('Spam: spam:true -> tester_request_delete, keine Mail, 200 deleted', async () => {
  const { calls, decide, mails, rpc } = setup();
  const res = await decide({ spam: true, approve: undefined, by: 'Pascal' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, status: 'deleted' });
  assert.equal(calls[0].url, `${SB}/auth/v1/user`);
  const [del] = rpc('tester_request_delete');
  assert.equal(del.init.headers.apikey, KEY);
  assert.deepEqual(JSON.parse(del.init.body), { p_id: ID });
  assert.equal(rpc('tester_request_decide').length, 0);
  assert.equal(rpc('tester_request_mailed').length, 0);
  assert.equal(mails().length, 0);

  // approve wird bei spam:true ignoriert
  for (const approve of [true, false, 'egal']) {
    const s = setup();
    assert.equal((await s.decide({ spam: true, approve })).status, 200);
    assert.equal(s.rpc('tester_request_decide').length, 0);
    assert.equal(s.rpc('tester_request_delete').length, 1);
    assert.equal(s.mails().length, 0);
  }
  // Spam braucht keine Mail-Einstellungen
  assert.equal((await setup({ env: { RESEND_API_KEY: undefined } }).decide({ spam: true })).status, 200);
});

test('Spam: nicht gefunden 404, schon angenommen 409 – keine Mail', async () => {
  const a = setup({ deleted: { error: 'not_found' } });
  const nf = await a.decide({ spam: true });
  assert.equal(nf.status, 404);
  assert.deepEqual(await nf.json(), { error: 'not_found' });
  assert.equal(a.mails().length, 0);

  const b = setup({ deleted: { error: 'already_decided', status: 'approved' } });
  const ad = await b.decide({ spam: true });
  assert.equal(ad.status, 409);
  assert.deepEqual(await ad.json(), { error: 'already_decided', status: 'approved' });
  assert.equal(b.mails().length, 0);

  const missing = await setup({ deleteStatus: 404, deleted: { code: 'PGRST202' } }).decide({ spam: true });
  assert.equal(missing.status, 500);
  assert.deepEqual(await missing.json(), { error: 'missing_tester_function' });
  const odd = await setup({ deleted: { what: 'ever' } }).decide({ spam: true });
  assert.equal(odd.status, 502);
});

test('Spam: ohne Anmeldung 401, andere E-Mail 403 – ohne Datenbank', async () => {
  const a = setup();
  const res = await a.decide({ spam: true }, {});
  assert.equal(res.status, 401);
  assert.equal(a.calls.length, 0);

  const b = setup({ userStatus: 401, user: { message: 'invalid JWT' } });
  assert.equal((await b.decide({ spam: true })).status, 401);
  assert.deepEqual(b.calls.map((c) => c.url), [`${SB}/auth/v1/user`]);

  const c = setup({ user: { id: 'u2', email: 'tester@example.com' } });
  const f = await c.decide({ spam: true });
  assert.equal(f.status, 403);
  assert.deepEqual(await f.json(), { error: 'forbidden' });
  assert.deepEqual(c.calls.map((x) => x.url), [`${SB}/auth/v1/user`]);
});

test('Spam: nur genau true zählt – spam:"true" ist eine normale Entscheidung', async () => {
  const a = setup();
  const res = await a.decide({ spam: 'true', approve: true });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, status: 'approved', mailed: true });
  assert.equal(a.rpc('tester_request_delete').length, 0);
  assert.equal(a.rpc('tester_request_decide').length, 1);
  assert.equal(a.mails().length, 1);

  for (const spam of ['true', 1, 'yes', {}]) {
    const s = setup();
    const r = await s.decide({ spam, approve: undefined });
    assert.equal(r.status, 400, JSON.stringify(spam));
    assert.deepEqual(await r.json(), { error: 'invalid' });
    assert.equal(s.rpc('tester_request_delete').length + s.rpc('tester_request_decide').length, 0);
  }
  // id/by ungültig: auch bei spam:true nichts löschen
  for (const patch of [{ id: 'abc' }, { by: 'Max' }, { by: undefined }]) {
    const s = setup();
    assert.equal((await s.decide({ spam: true, ...patch })).status, 400);
    assert.equal(s.rpc('tester_request_delete').length, 0);
  }
});
