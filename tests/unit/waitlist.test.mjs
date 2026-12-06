// Unit-Tests: Warteliste auf der Website (Server-Funktion "waitlist"). Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  APP_KEY,
  APP_URL,
  CONSENT_ACCOUNT,
  TOKEN,
  buildMime,
  handleRequest,
  normEmail,
  readConfig,
  scrub,
  welcomeMail,
} from '../../supabase/functions/waitlist/index.ts';

const URL_ = 'https://ref.supabase.co';
const FN = `${URL_}/functions/v1/waitlist`;
const BASE_ENV = {
  SUPABASE_URL: URL_,
  SUPABASE_SERVICE_ROLE_KEY: 'eyJservice',
  WAITLIST_SMTP_HOST: 's179.goserver.host',
  WAITLIST_SMTP_USER: 'emails@lunaxora.de',
  WAITLIST_SMTP_PASS: 'geheim',
  WAITLIST_IMPRINT: 'Lunaxora · Musterstraße 1 · 12345 Musterstadt',
};
const TOK = 'A'.repeat(43);
/** Schlüssel eines Eintrags aus der Datenbank (anders als der neu erzeugte, damit man sieht, welcher benutzt wird) */
const ROW_TOK = 'B'.repeat(43);
/** Zugangstoken des LUNAXORA-Kontos (App-Projekt) */
const BEARER = 'eyJhbGciOiJFUzI1NiJ9.geheimes-token.sig';
const AUTH = { Authorization: `Bearer ${BEARER}` };
/** Antwort des Auth-Servers der App für ein Konto mit bestätigter E-Mail */
const USER = { id: 'u1', email: ' Lea@Beispiel.DE ', email_confirmed_at: '2026-12-05T10:00:00Z', is_anonymous: false };

/** Nachgebauter Mailserver: antwortet auf jeden Befehl, merkt sich die Nachricht */
function fakeSmtp({ failAuth = false, rcpt = '250 ok\r\n' } = {}) {
  const sent = [];
  const connect = async () => {
    const queue = ['220 mail.example ESMTP\r\n'];
    let waiters = [];
    let inbuf = '';
    let inData = false;
    let data = '';
    const push = (s) => {
      queue.push(s);
      waiters.splice(0).forEach((w) => w());
    };
    return {
      async read(p) {
        while (!queue.length) await new Promise((r) => waiters.push(r));
        const bytes = new TextEncoder().encode(queue.shift());
        p.set(bytes);
        return bytes.length;
      },
      async write(p) {
        inbuf += new TextDecoder().decode(p);
        for (;;) {
          if (inData) {
            const end = inbuf.indexOf('\r\n.\r\n');
            if (end < 0) break;
            data += inbuf.slice(0, end);
            inbuf = inbuf.slice(end + 5);
            inData = false;
            sent.push(data);
            push('250 queued\r\n');
            continue;
          }
          const i = inbuf.indexOf('\r\n');
          if (i < 0) break;
          const line = inbuf.slice(0, i);
          inbuf = inbuf.slice(i + 2);
          if (/^EHLO/.test(line)) push('250-mail.example\r\n250 AUTH PLAIN LOGIN\r\n');
          else if (/^AUTH PLAIN/.test(line)) push(failAuth ? '535 auth failed\r\n' : '235 ok\r\n');
          else if (/^MAIL FROM/.test(line)) push('250 ok\r\n');
          else if (/^RCPT TO/.test(line)) push(rcpt);
          else if (line === 'DATA') {
            inData = true;
            data = '';
            push('354 go\r\n');
          } else if (line === 'QUIT') push('221 bye\r\n');
        }
        return p.length;
      },
      close() {},
    };
  };
  return { sent, connect };
}

/**
 * Nachgebaute Datenbank: Antworten je RPC-Name, merkt sich die Aufrufe. Dazu der Auth-Server der App
 * (GET …/auth/v1/user): auth = Antwort (Objekt = 200 mit JSON, Response, Funktion oder Fehler zum Werfen).
 */
function fakeDb(answers, { auth = USER } = {}) {
  const calls = [];
  const authCalls = [];
  const fetch = async (url, init = {}) => {
    if (String(url).endsWith('/auth/v1/user')) {
      authCalls.push({ url: String(url), headers: init.headers, method: init.method ?? 'GET', signal: init.signal });
      const a = typeof auth === 'function' ? await auth(init) : auth;
      if (a instanceof Error) throw a;
      if (a instanceof Response) return a;
      return new Response(JSON.stringify(a), { status: 200 });
    }
    const name = String(url).split('/rpc/')[1];
    calls.push({ name, url: String(url), body: JSON.parse(init.body), headers: init.headers });
    const a = typeof answers[name] === 'function' ? answers[name](JSON.parse(init.body)) : answers[name];
    if (a === undefined) return new Response('{"code":"PGRST202"}', { status: 404 });
    if (a instanceof Response) return a;
    return new Response(JSON.stringify(a), { status: 200 });
  };
  return { calls, authCalls, fetch };
}

const deps = (db, smtp, env = BASE_ENV) => ({
  env: (k) => env[k],
  fetch: db.fetch,
  connectTls: smtp?.connect,
  smtpTimeoutMs: 500,
  randomBytes: (n) => new Uint8Array(n).fill(0),
  now: () => new Date('2026-11-07T12:00:00Z'),
});
const post = (body, q = '', headers = {}) =>
  new Request(FN + q, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8', ...headers },
    body: JSON.stringify(body),
  });
/** Fängt console.log/warn/error ab (für "keine personenbezogenen Daten im Log") */
async function captureLogs(fn) {
  const lines = [];
  const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(orig)) console[k] = (...a) => lines.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  try {
    await fn();
  } finally {
    Object.assign(console, orig);
  }
  return lines;
}
const decodeParts = (mime) =>
  [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)(?:\r\n--)/g)].map((m) =>
    Buffer.from(m[1].replace(/\r\n/g, ''), 'base64').toString('utf8'),
  );

test('Einstellungen: Postfach, Absender, Website, fehlende Angaben', () => {
  const cfg = readConfig((k) => BASE_ENV[k]);
  assert.equal(cfg.mode, 'smtp');
  assert.equal(cfg.from, 'emails@lunaxora.de');
  assert.equal(cfg.port, 465);
  assert.equal(cfg.page, 'https://lunaxora.de/');
  assert.equal(cfg.leaveUrl, FN);
  // SMTP_HOST der Funktion "mail" reicht als Server
  const shared = { ...BASE_ENV, WAITLIST_SMTP_HOST: undefined, SMTP_HOST: 'smtp.example' };
  assert.equal(readConfig((k) => shared[k]).host, 'smtp.example');
  assert.deepEqual(readConfig((k) => ({ ...BASE_ENV, SUPABASE_SERVICE_ROLE_KEY: undefined })[k]), { error: 'db_key' });
  assert.deepEqual(readConfig((k) => ({ ...BASE_ENV, WAITLIST_SMTP_PASS: undefined })[k]), {
    error: 'missing_mail_login',
  });
  assert.deepEqual(readConfig((k) => ({ ...BASE_ENV, WAITLIST_SMTP_PORT: '587' })[k]), { error: 'smtp_port' });
  // Resend statt SMTP
  const resend = { SUPABASE_URL: URL_, WAITLIST_SECRET_KEY: 'sb_secret_x', RESEND_API_KEY: 're_x', WAITLIST_FROM: 'emails@lunaxora.de' };
  const r = readConfig((k) => resend[k]);
  assert.equal(r.mode, 'resend');
  assert.equal(r.dbKey, 'sb_secret_x');
  assert.deepEqual(readConfig((k) => ({ ...resend, WAITLIST_FROM: undefined })[k]), { error: 'missing_mail_from' });
  assert.equal(readConfig((k) => ({ ...BASE_ENV, WAITLIST_PAGE_URL: 'https://lunaxora.de/start#x' })[k]).page, 'https://lunaxora.de/start');
});

test('Bestätigen: Platz, Bonus und Willkommens-E-Mail (nur beim ersten Klick)', async () => {
  const smtp = fakeSmtp();
  let db = fakeDb({
    waitlist_confirm: [{ o_email: 'lea@beispiel.de', o_place: 7, o_bonus: true, o_new: true, o_slots: 20 }],
  });
  let res = await handleRequest(post({ action: 'confirm', token: TOK }), deps(db, smtp));
  assert.deepEqual(await res.json(), { ok: true, place: 7, bonus: true, slots: 20, new: true });
  assert.equal(db.calls[0].body.p_token, TOK);
  assert.equal(smtp.sent.length, 1);
  const [text] = decodeParts(smtp.sent[0]);
  assert.match(smtp.sent[0], /^To: lea@beispiel\.de/m);
  assert.match(text, /auf Platz 7/);
  assert.match(text, /Registrier dich zum Start einfach mit dieser E-Mail-Adresse/);

  db = fakeDb({ waitlist_confirm: [{ o_email: 'lea@beispiel.de', o_place: 7, o_bonus: true, o_new: false, o_slots: 20 }] });
  res = await handleRequest(post({ action: 'confirm', token: TOK }), deps(db, smtp));
  // new: false – Link schon einmal geklickt: die Website zählt keine neue Anmeldung (Conversion)
  assert.deepEqual(await res.json(), { ok: true, place: 7, bonus: true, slots: 20, new: false });
  assert.equal(smtp.sent.length, 1, 'kein zweites Mal');

  // Mailserver kaputt: Platz steht trotzdem
  db = fakeDb({ waitlist_confirm: [{ o_email: 'b@c.de', o_place: 25, o_bonus: false, o_new: true, o_slots: 20 }] });
  res = await handleRequest(post({ action: 'confirm', token: TOK }), deps(db, fakeSmtp({ failAuth: true })));
  assert.deepEqual(await res.json(), { ok: true, place: 25, bonus: false, slots: 20, new: true });

  db = fakeDb({ waitlist_confirm: [] });
  res = await handleRequest(post({ action: 'confirm', token: TOK }), deps(db, smtp));
  assert.equal(res.status, 404);
  res = await handleRequest(post({ action: 'confirm', token: 'kurz' }), deps(db, smtp));
  assert.equal(res.status, 400);
});

test('Willkommens-E-Mail ohne Bonus nennt den normalen Pro-Test', () => {
  const m = welcomeMail({ place: 31, bonus: false, slots: 20, leave: 'https://x/#austragen=t', imprint: '' });
  assert.equal(m.subject, 'Willkommen auf der Lunaxora-Warteliste');
  assert.match(m.text, /du stehst jetzt auf der Warteliste von LUNAXORA, auf Platz 31\./);
  assert.match(m.text, /speichere diese Absenderadresse am besten in deinen Kontakten/);
  assert.doesNotMatch(m.text, /geschafft|reserviert/);
  assert.match(m.text, /schon vergeben\. Zum Start kannst du trotzdem 14 Tage alle Pro-Funktionen kostenlos testen/);
  // mit Konto: gleicher Hinweis ohne Bonus, kein Versprechen
  const k = welcomeMail({ place: 31, bonus: false, slots: 20, leave: 'https://x/#austragen=t', imprint: '', account: true });
  assert.match(k.text, /schon vergeben\. Zum Start kannst du trotzdem 14 Tage alle Pro-Funktionen kostenlos testen/);
  assert.doesNotMatch(k.text, /3 Monate Pro kostenlos|reserviert/);
});

test('Austragen: per Link (POST) und One-Click aus dem Mailprogramm', async () => {
  let db = fakeDb({ waitlist_leave: true });
  let res = await handleRequest(post({ action: 'leave', token: TOK }), deps(db));
  assert.deepEqual(await res.json(), { ok: true, removed: true });
  assert.equal(db.calls[0].body.p_token, TOK);
  // alter Link (Eintrag gibt es nicht mehr): die Website sagt das ehrlich
  db = fakeDb({ waitlist_leave: false });
  res = await handleRequest(post({ action: 'leave', token: TOK }), deps(db));
  assert.deepEqual(await res.json(), { ok: true, removed: false });

  db = fakeDb({ waitlist_leave: false });
  res = await handleRequest(
    new Request(`${FN}?leave=${TOK}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    }),
    deps(db),
  );
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(db.calls[0].name, 'waitlist_leave');
  res = await handleRequest(new Request(`${FN}?leave=x`, { method: 'POST', body: '' }), deps(db));
  assert.equal(res.status, 400);
});

test('Anzeige: freie Pro-Plätze, Cache, fehlendes SQL-Skript, falscher Schlüssel', async () => {
  let db = fakeDb({ waitlist_stats: [{ o_bonus_left: 13, o_bonus_slots: 20 }] });
  let res = await handleRequest(new Request(FN), deps(db));
  assert.deepEqual(await res.json(), { bonus_left: 13, bonus_slots: 20 });
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.match(res.headers.get('Cache-Control'), /max-age=30/);

  db = fakeDb({});
  res = await handleRequest(new Request(FN), deps(db));
  assert.deepEqual(await res.json(), { error: 'missing_sql' });

  db = fakeDb({ waitlist_stats: new Response('{"message":"Invalid API key"}', { status: 401 }) });
  res = await handleRequest(new Request(FN), deps(db));
  assert.deepEqual(await res.json(), { error: 'db_key' });

  // neuer Secret Key: nur als apikey, nicht als Bearer
  db = fakeDb({ waitlist_stats: [{ o_bonus_left: 1, o_bonus_slots: 20 }] });
  await handleRequest(new Request(FN), deps(db, null, { ...BASE_ENV, WAITLIST_SECRET_KEY: 'sb_secret_abc' }));
  assert.equal(db.calls[0].headers.apikey, 'sb_secret_abc');
  assert.equal(db.calls[0].headers.Authorization, undefined);
});

test('Sonstiges: OPTIONS, falsche Methode, kaputter Body, unbekannte Aktion, fehlende Einstellungen', async () => {
  const db = fakeDb({});
  assert.equal((await handleRequest(new Request(FN, { method: 'OPTIONS' }), deps(db))).status, 200);
  assert.equal((await handleRequest(new Request(FN, { method: 'PUT', body: '{}' }), deps(db))).status, 405);
  assert.equal((await handleRequest(new Request(FN, { method: 'POST', body: 'kein json' }), deps(db))).status, 400);
  const r = await handleRequest(post({ action: 'hack' }), deps(db));
  assert.deepEqual(await r.json(), { error: 'invalid_action' });
  // ohne Datenbank-Schlüssel: Einstellungsfehler vor allem anderen
  const m = await handleRequest(post({ action: 'me' }, '', AUTH), deps(db, null, { SUPABASE_URL: URL_ }));
  assert.equal(m.status, 500);
  assert.deepEqual(await m.json(), { error: 'db_key' });
  assert.equal(db.authCalls.length, 0);
  const big = await handleRequest(post({ action: 'me', pad: 'x'.repeat(5000) }, '', AUTH), deps(db));
  assert.equal(big.status, 413);
});

test('MIME: Betreff mit Umlauten, Text und HTML als Alternative, Punkt-Zeilen sicher', () => {
  const mail = { subject: 'Bitte bestätige deinen Platz', text: 'Zeile\n.Punkt', html: '<p>x</p>' };
  const mime = buildMime({
    from: 'emails@lunaxora.de',
    to: 'a@b.de',
    mail,
    unsubscribe: `${FN}?leave=${TOK}`,
    date: new Date('2026-11-07T12:00:00Z'),
    messageId: '<abc@lunaxora.de>',
  });
  assert.match(mime, /^Subject: =\?UTF-8\?B\?/m);
  // RFC 2047: Zeilen mit kodierten Wörtern höchstens 76 Zeichen – auch bei langem Betreff
  const long = buildMime({
    from: 'emails@lunaxora.de',
    to: 'a@b.de',
    mail: { ...mail, subject: 'Bitte bestätige deine Anmeldung zur Lunaxora-Warteliste – äöü ß € 🙂 noch mehr Text' },
    unsubscribe: `${FN}?leave=${TOK}`,
    date: new Date('2026-11-07T12:00:00Z'),
    messageId: '<abc@lunaxora.de>',
  });
  const subj = long.split('\r\n\r\n')[0].match(/^Subject: [^\r]*(?:\r\n [^\r]*)*/m)[0];
  for (const line of subj.split('\r\n')) assert.ok(line.length <= 76, line);
  const decoded = subj
    .replace(/^Subject: /, '')
    .split('\r\n ')
    .map((w) => Buffer.from(w.match(/^=\?UTF-8\?B\?(.*)\?=$/)[1], 'base64'));
  assert.equal(Buffer.concat(decoded).toString('utf8'), 'Bitte bestätige deine Anmeldung zur Lunaxora-Warteliste – äöü ß € 🙂 noch mehr Text');
  assert.match(mime, /Content-Type: multipart\/alternative; boundary="lx-abclunaxorade"/);
  assert.match(mime, /Content-Type: text\/plain; charset=UTF-8/);
  assert.match(mime, /Content-Type: text\/html; charset=UTF-8/);
  const [text, html] = decodeParts(mime);
  assert.equal(text, 'Zeile\r\n.Punkt');
  assert.equal(html, '<p>x</p>');
});

test('MIME: Bilder als cid:-Anhänge (multipart/related um Text + HTML)', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
  const mime = buildMime({
    from: 'emails@lunaxora.de',
    to: 'a@b.de',
    mail: { subject: 'x', text: 't', html: '<img src="cid:i@x">', inline: [{ cid: 'i@x', filename: 'i.png', type: 'image/png', base64: png }] },
    unsubscribe: `${FN}?leave=${TOK}`,
    date: new Date('2026-11-07T12:00:00Z'),
    messageId: '<abc@lunaxora.de>',
  });
  const head = mime.split('\r\n\r\n')[0];
  assert.match(head, /^Content-Type: multipart\/related; type="multipart\/alternative";\r\n boundary="lxr-abclunaxorade"$/m);
  assert.doesNotMatch(head, /multipart\/alternative; boundary/);
  // Reihenfolge: related -> alternative (Text, HTML) -> Bild, alles sauber geschlossen
  const order = ['--lxr-abclunaxorade', 'multipart/alternative; boundary="lx-abclunaxorade"', 'text/plain', 'text/html', '--lx-abclunaxorade--', 'Content-ID: <i@x>', '--lxr-abclunaxorade--'];
  let at = 0;
  for (const o of order) {
    const i = mime.indexOf(o, at);
    assert.ok(i >= at, `${o} fehlt oder steht falsch`);
    at = i + o.length;
  }
  assert.match(mime, /Content-Disposition: inline; filename="i\.png"/);
  const [text, html, img] = decodeParts(mime);
  assert.equal(text, 't');
  assert.equal(html, '<img src="cid:i@x">');
  assert.equal(Buffer.from(img, 'utf8').length > 0, true);
  assert.ok(mime.endsWith('--lxr-abclunaxorade--\r\n'));
});

test('E-Mails: Bilder echt (PNG), jeder Text genau einmal, kein "!" im sichtbaren Text', async () => {
  const { MAIL_IMAGES } = await import('../../supabase/functions/waitlist/index.ts');
  assert.deepEqual(MAIL_IMAGES.map((i) => i.cid), ['lx-logo@lunaxora.de', 'lx-icon@lunaxora.de']);
  for (const i of MAIL_IMAGES) {
    const b = Buffer.from(i.base64, 'base64');
    assert.equal(b.subarray(1, 4).toString('latin1'), 'PNG');
    assert.ok(b.length < 12000, `${i.filename} zu groß`);
  }
  const o = { leave: 'https://lunaxora.de/#austragen=t', imprint: 'A · B' };
  const mails = [
    welcomeMail({ ...o, place: 7, bonus: true, slots: 20 }),
    welcomeMail({ ...o, place: 27, bonus: false, slots: 20 }),
    welcomeMail({ ...o, place: 7, bonus: true, slots: 20, account: true }),
    welcomeMail({ ...o, place: 27, bonus: false, slots: 20, account: true }),
  ];
  for (const m of mails) {
    const visible = m.html.replace(/<!--[\s\S]*?-->/g, '').replace(/<!doctype html>/i, '').replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(visible, /!/);
    assert.doesNotMatch(m.text, /!/);
    assert.equal(m.html.match(/Du bekommst diese E-Mail, weil/g).length, 1);
    assert.equal(m.html.match(/>Austragen</g).length, 1);
    assert.ok(Buffer.byteLength(m.html) < 30000);
  }
  // Platz groß in der Kachel und im Satz, Willkommen ohne Bonus mit Test-Hinweis statt Geschenk
  for (const i of [0, 2]) {
    assert.match(mails[i].html, />7<\/p>/);
    assert.match(mails[i].html, /Du stehst auf Platz 7 der Warteliste\./);
  }
  for (const i of [1, 3]) {
    assert.match(mails[i].html, />14 Tage Pro testen</);
    assert.doesNotMatch(mails[i].html, />3 Monate Pro kostenlos</);
  }
});

test('HTML der E-Mails: Anbieter-Angaben werden maskiert', () => {
  const m = welcomeMail({ place: 1, bonus: true, slots: 20, leave: 'https://x/#austragen=t', imprint: '<script>x</script>' });
  assert.doesNotMatch(m.html, /<script>/);
  assert.match(m.html, /&lt;script&gt;/);
});

test('E-Mail-Adressen: Umlaut-Domains als Punycode, nur gültige Adressen', () => {
  assert.equal(normEmail(' Info@Bäckerei-Müller.DE '), 'info@xn--bckerei-mller-bfb28a.de');
  assert.equal(normEmail('lea.brandt+warteliste@beispiel.de'), 'lea.brandt+warteliste@beispiel.de');
  for (const bad of ['', 'kein-at', 'a@b', 'a b@c.de', 'jörg@beispiel.de', 'a@b..de', 'a@-x/y.de', `${'x'.repeat(250)}@b.de`, 42, null])
    assert.equal(normEmail(bad), null, String(bad));
});

test('Abmelden im Mailprogramm per GET: Weiterleitung zur Website, löscht nichts', async () => {
  const db = fakeDb({});
  let res = await handleRequest(new Request(`${FN}?leave=${TOK}`), deps(db));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('Location'), `https://lunaxora.de/#austragen=${TOK}`);
  assert.equal(db.calls.length, 0);
  res = await handleRequest(new Request(`${FN}?leave=quatsch`), deps(db));
  assert.equal(res.headers.get('Location'), 'https://lunaxora.de/');
});

test('Ohne Mail-Einstellungen: Anzeige, Austragen und Bestätigen gehen trotzdem', async () => {
  const env = { SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: 'eyJservice' };
  let db = fakeDb({ waitlist_stats: [{ o_bonus_left: 20, o_bonus_slots: 20 }] });
  assert.equal((await handleRequest(new Request(FN), deps(db, null, env))).status, 200);
  db = fakeDb({ waitlist_leave: true });
  const one = new Request(`${FN}?leave=${TOK}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' });
  assert.deepEqual(await (await handleRequest(one, deps(db, null, env))).json(), { ok: true });
  db = fakeDb({ waitlist_confirm: [{ o_email: 'a@b.de', o_place: 3, o_bonus: true, o_new: true, o_slots: 20 }] });
  const res = await handleRequest(post({ action: 'confirm', token: TOK }), deps(db, null, env));
  assert.deepEqual(await res.json(), { ok: true, place: 3, bonus: true, slots: 20, new: true });
  // mit Konto eintragen: Platz steht, nur die Willkommens-E-Mail fehlt (Hinweis im Log)
  db = fakeDb({ waitlist_account_join: [{ o_place: 4, o_bonus: true, o_new: true, o_slots: 20, o_token: ROW_TOK, o_mail: true }] });
  const logs = await captureLogs(async () => {
    const r = await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db, null, env));
    assert.deepEqual(await r.json(), { ok: true, place: 4, bonus: true, slots: 20, new: true });
  });
  assert.ok(logs.some((l) => l.includes('missing_mail_login')), logs.join('\n'));
});

test('Bestätigen: Willkommens-E-Mail läuft nach der Antwort weiter (waitUntil)', async () => {
  const smtp = fakeSmtp();
  const db = fakeDb({ waitlist_confirm: [{ o_email: 'a@b.de', o_place: 2, o_bonus: true, o_new: true, o_slots: 20 }] });
  const pending = [];
  const res = await handleRequest(post({ action: 'confirm', token: TOK }), { ...deps(db, smtp), waitUntil: (p) => pending.push(p) });
  assert.deepEqual(await res.json(), { ok: true, place: 2, bonus: true, slots: 20, new: true });
  assert.equal(pending.length, 1);
  await Promise.all(pending);
  assert.equal(smtp.sent.length, 1);
});

// ---------------------------------------------------------------------------
// Mit LUNAXORA-Konto (Website-Konten seit 5. Dezember 2026)
// ---------------------------------------------------------------------------

const JOIN_ROW = { o_place: 7, o_bonus: true, o_new: true, o_slots: 20, o_token: ROW_TOK, o_mail: true };

test('Konto: ohne gültigen Header 401 – weder Auth-Server noch Datenbank gefragt', async () => {
  const db = fakeDb({});
  for (const action of ['me', 'account_join', 'account_leave'])
    for (const headers of [{}, { Authorization: 'Basic abc' }, { Authorization: 'Bearer ' }, { Authorization: 'Bearer a b' }, { Authorization: BEARER }]) {
      const res = await handleRequest(post({ action }, '', headers), deps(db));
      assert.equal(res.status, 401, `${action} ${JSON.stringify(headers)}`);
      assert.deepEqual(await res.json(), { error: 'not_signed_in' });
      assert.equal(res.headers.get('Cache-Control'), 'no-store');
      assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
    }
  assert.equal(db.authCalls.length, 0);
  assert.equal(db.calls.length, 0);
});

test('Konto: me fragt den Auth-Server der App (Standard-Adresse + öffentlicher Schlüssel), dann die Datenbank', async () => {
  const db = fakeDb({ waitlist_account_status: [{ o_status: 'confirmed', o_place: 7, o_bonus: true, o_slots: 20, o_bonus_left: 3 }] });
  const res = await handleRequest(post({ action: 'me' }, '', { ...AUTH, 'Content-Type': 'application/json' }), deps(db));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, status: 'confirmed', place: 7, bonus: true, slots: 20, bonus_left: 3 });
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  // Auth-Server der App: GET mit apikey (öffentlich) und dem Token des Nutzers
  assert.equal(APP_URL, 'https://txifgiuxecaphmaucmdf.supabase.co');
  assert.equal(APP_KEY, 'sb_publishable_fKWujYqHb6Lha3Qs3NNWPQ_mm-Qcom_');
  assert.equal(db.authCalls.length, 1);
  assert.equal(db.authCalls[0].url, `${APP_URL}/auth/v1/user`);
  assert.equal(db.authCalls[0].method, 'GET');
  assert.equal(db.authCalls[0].headers.apikey, APP_KEY);
  assert.equal(db.authCalls[0].headers.Authorization, `Bearer ${BEARER}`);
  assert.ok(db.authCalls[0].signal instanceof AbortSignal, 'mit Zeitlimit');
  // Datenbank: nur die vereinheitlichte E-Mail, mit dem Schlüssel der Warteliste – nie das Token des Nutzers
  assert.equal(db.calls.length, 1);
  assert.equal(db.calls[0].name, 'waitlist_account_status');
  assert.deepEqual(db.calls[0].body, { p_email: 'lea@beispiel.de' });
  assert.equal(db.calls[0].headers.apikey, 'eyJservice');
  assert.ok(!JSON.stringify(db.calls).includes(BEARER), 'Token nie an die Datenbank');

  // none / pending: ohne Platz
  for (const st of ['none', 'pending']) {
    const d2 = fakeDb({ waitlist_account_status: [{ o_status: st, o_place: null, o_bonus: false, o_slots: 20, o_bonus_left: 20 }] });
    const r2 = await handleRequest(post({ action: 'me' }, '', AUTH), deps(d2));
    assert.deepEqual(await r2.json(), { ok: true, status: st, place: null, bonus: false, slots: 20, bonus_left: 20 });
  }
  // Header-Name egal wie geschrieben, "bearer" klein geht auch
  const d3 = fakeDb({ waitlist_account_status: [{ o_status: 'none', o_place: null, o_bonus: false, o_slots: 20, o_bonus_left: 20 }] });
  assert.equal((await handleRequest(post({ action: 'me' }, '', { authorization: `bearer ${BEARER}` }), deps(d3))).status, 200);
  assert.equal(d3.authCalls[0].headers.Authorization, `Bearer ${BEARER}`);
});

test('Konto: App-Projekt per Einstellung (APP_SUPABASE_URL / APP_SUPABASE_KEY)', async () => {
  const db = fakeDb({ waitlist_account_leave: true });
  const env = { ...BASE_ENV, APP_SUPABASE_URL: ' https://anders.supabase.co/ ', APP_SUPABASE_KEY: 'sb_publishable_anders' };
  const res = await handleRequest(post({ action: 'account_leave' }, '', AUTH), deps(db, null, env));
  assert.deepEqual(await res.json(), { ok: true, removed: true });
  assert.equal(db.authCalls[0].url, 'https://anders.supabase.co/auth/v1/user');
  assert.equal(db.authCalls[0].headers.apikey, 'sb_publishable_anders');
});

test('Konto: Sitzung ungültig -> 401, Auth-Server gestört -> 502, E-Mail nicht bestätigt -> 403', async () => {
  const cases = [
    // 401 kommt vom Gateway, wenn der Schlüssel (APP_SUPABASE_KEY) nicht passt – Fehler der Einrichtung,
    // nicht der Anmeldung (sonst meldet die Website ab und wieder an, im Kreis)
    [new Response('{"message":"Invalid API key"}', { status: 401 }), 502, 'auth_error'],
    [new Response('{"code":"bad_jwt"}', { status: 403 }), 401, 'not_signed_in'],
    [new Response('{"code":"session_not_found"}', { status: 403 }), 401, 'not_signed_in'],
    [new Response('{"code":"user_not_found"}', { status: 404 }), 401, 'not_signed_in'],
    [new Response('{"code":"bad_jwt"}', { status: 400 }), 401, 'not_signed_in'],
    [new Response('upstream', { status: 500 }), 502, 'auth_error'],
    [new Response('down', { status: 503 }), 502, 'auth_error'],
    [new Response('{"code":"over_request_rate_limit"}', { status: 429 }), 502, 'auth_error'],
    [new Error('fetch failed'), 502, 'auth_error'],
    [new Response('kein json', { status: 200 }), 502, 'auth_error'],
    [{ ...USER, email_confirmed_at: null }, 403, 'email_not_confirmed'],
    [{ ...USER, email_confirmed_at: undefined }, 403, 'email_not_confirmed'],
    [{ ...USER, is_anonymous: true }, 403, 'email_not_confirmed'],
    [{ ...USER, email: '' }, 403, 'email_not_confirmed'],
    [{ id: 'u1', phone: '+49151', email_confirmed_at: '2026-12-05T10:00:00Z' }, 403, 'email_not_confirmed'],
    [{ ...USER, email: 'jörg@beispiel.de' }, 400, 'invalid_email'],
  ];
  for (const [auth, status, error] of cases) {
    for (const action of ['me', 'account_join', 'account_leave']) {
      const db = fakeDb({}, { auth: auth instanceof Response ? () => auth.clone() : auth });
      const res = await handleRequest(post({ action }, '', AUTH), deps(db));
      assert.equal(res.status, status, `${action}: ${String(auth?.status ?? auth?.message ?? JSON.stringify(auth))}`);
      assert.deepEqual(await res.json(), { error });
      assert.equal(db.calls.length, 0, 'ohne gültiges Konto keine Datenbank');
    }
  }
});

test('Konto: Auth-Server-Fehler (401 falscher Schlüssel, 429, 5xx) stehen im Log, abgelehnte Sitzungen nicht', async () => {
  for (const [status, logged] of [[401, true], [429, true], [500, true], [503, true], [400, false], [403, false], [404, false]]) {
    const db = fakeDb({}, { auth: () => new Response('{"message":"x"}', { status }) });
    let res;
    const logs = await captureLogs(async () => {
      res = await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db));
    });
    assert.equal(res.status, logged ? 502 : 401, String(status));
    const line = logs.find((l) => l.startsWith('waitlist auth'));
    if (logged) assert.equal(line, `waitlist auth ${status}`, `${status}: ${logs.join('\n')}`);
    else assert.equal(line, undefined, `${status}: ${logs.join('\n')}`);
    for (const l of logs) assert.ok(!l.includes(BEARER) && !l.includes('geheimes-token') && !/beispiel/i.test(l), l);
  }
});

test('Konto: Auth-Server hängt -> 502 nach der Höchstdauer', async () => {
  const hang = (init) =>
    new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
  const db = fakeDb({}, { auth: hang });
  const t0 = Date.now();
  const res = await handleRequest(post({ action: 'me' }, '', AUTH), { ...deps(db), authTimeoutMs: 150 });
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'auth_error' });
  assert.equal(db.calls.length, 0);
});

test('Konto: account_join – neuer Platz, Willkommens-E-Mail mit Konto-Text und Austragen-Link', async () => {
  const smtp = fakeSmtp();
  const db = fakeDb({ waitlist_account_join: [JOIN_ROW] });
  const pending = [];
  const res = await handleRequest(post({ action: 'account_join', email: 'fremd@example.com' }, '', AUTH), {
    ...deps(db, smtp),
    waitUntil: (p) => pending.push(p),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, place: 7, bonus: true, slots: 20, new: true });
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  // E-Mail kommt aus dem Konto, nie aus dem Body; Nachweis = Konto; neuer Schlüssel für einen neuen Eintrag
  assert.equal(db.calls.length, 1);
  assert.equal(db.calls[0].name, 'waitlist_account_join');
  assert.equal(db.calls[0].body.p_email, 'lea@beispiel.de');
  assert.equal(db.calls[0].body.p_consent, CONSENT_ACCOUNT);
  assert.equal(CONSENT_ACCOUNT, 'konto-2026-12-05');
  assert.match(db.calls[0].body.p_token, TOKEN);
  // Willkommens-E-Mail im Hintergrund (waitUntil)
  assert.equal(pending.length, 1);
  await Promise.all(pending);
  assert.equal(smtp.sent.length, 1);
  const mime = smtp.sent[0];
  assert.match(mime, /^From: "Lunaxora" <emails@lunaxora\.de>/m);
  assert.match(mime, /^To: lea@beispiel\.de\r?$/m);
  assert.doesNotMatch(mime, /fremd@example\.com/);
  // Austragen über den Schlüssel des Eintrags aus der Datenbank (bei altem Eintrag: der alte)
  assert.match(mime, new RegExp(`^List-Unsubscribe: <${FN.replace(/[./]/g, '\\$&')}\\?leave=${ROW_TOK}>`, 'm'));
  assert.match(mime, /^List-Unsubscribe-Post: List-Unsubscribe=One-Click/m);
  assert.match(mime, /^Subject: Willkommen auf der Lunaxora-Warteliste/m);
  assert.match(mime, /^Content-ID: <lx-logo@lunaxora\.de>/m);
  const [text, html] = decodeParts(mime);
  assert.match(text, /^Du bist dabei\r\n\r\nHallo,\r\n/);
  assert.match(text, /schön, dass du dabei bist – du stehst jetzt auf der Warteliste von LUNAXORA, auf Platz 7\. Dein Platz hängt an deinem LUNAXORA-Konto\./);
  assert.match(text, /Dein Platz gehört zu den ersten 20, deshalb bekommst du 3 Monate Pro kostenlos\. Zum Start schalten wir dir Pro in deinem Konto frei\./);
  assert.match(text, /Sobald LUNAXORA für iPhone, Android und Mac erscheint, schreiben wir dir\. Dann meldest du dich einfach mit deinem Konto an\./);
  assert.doesNotMatch(text, /Registrier dich|Bestätigung|bestaetigen=/);
  assert.match(text, new RegExp(`Austragen: https://lunaxora\\.de/#austragen=${ROW_TOK}`));
  assert.match(text, /Du bekommst diese E-Mail, weil du dich auf lunaxora\.de mit deinem LUNAXORA-Konto für die Warteliste eingetragen hast\./);
  assert.doesNotMatch(text, /weil diese Adresse auf lunaxora\.de/);
  assert.match(text, /Musterstraße 1/);
  assert.match(html, new RegExp(`href="https://lunaxora\\.de/#austragen=${ROW_TOK}"`));
  assert.match(html, /<meta name="color-scheme" content="dark">/);
  assert.match(html, /src="cid:lx-icon@lunaxora\.de"/);
  assert.doesNotMatch(html, /src="https?:/);
  assert.match(html, /weil du dich auf <a href="https:\/\/lunaxora\.de"[^>]*>lunaxora\.de<\/a> mit deinem LUNAXORA-Konto für die Warteliste eingetragen hast\./);
  assert.doesNotMatch(text, /!/);
});

test('Konto: account_join – schon dabei, Bremse, Mailserver kaputt: keine (erfolgreiche) E-Mail, Platz trotzdem', async () => {
  // schon bestätigt: unverändert, keine E-Mail
  let smtp = fakeSmtp();
  let db = fakeDb({ waitlist_account_join: [{ ...JOIN_ROW, o_place: 3, o_new: false, o_mail: false }] });
  let res = await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db, smtp));
  assert.deepEqual(await res.json(), { ok: true, place: 3, bonus: true, slots: 20, new: false });
  assert.equal(smtp.sent.length, 0);

  // neu, aber über der Bremse (o_mail false: Adresse hatte in der letzten Stunde schon eine, oder 120
  // insgesamt): Platz ja, E-Mail nein, Hinweis im Log
  db = fakeDb({ waitlist_account_join: [{ ...JOIN_ROW, o_mail: false }] });
  const logs = await captureLogs(async () => {
    res = await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db, smtp));
  });
  assert.deepEqual(await res.json(), { ok: true, place: 7, bonus: true, slots: 20, new: true });
  assert.equal(smtp.sent.length, 0);
  assert.ok(logs.some((l) => /throttled/.test(l)), logs.join('\n'));

  // Mailserver lehnt die Anmeldung ab: Antwort trotzdem 200 mit Platz
  db = fakeDb({ waitlist_account_join: [JOIN_ROW] });
  await captureLogs(async () => {
    res = await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db, fakeSmtp({ failAuth: true })));
  });
  assert.deepEqual(await res.json(), { ok: true, place: 7, bonus: true, slots: 20, new: true });

  // Mailserver hängt: Abbruch nach der Höchstdauer, Platz steht
  const hang = { connect: async () => ({ read: () => new Promise(() => {}), write: async (p) => p.length, close() {} }) };
  db = fakeDb({ waitlist_account_join: [JOIN_ROW] });
  const t0 = Date.now();
  await captureLogs(async () => {
    res = await handleRequest(post({ action: 'account_join' }, '', AUTH), { ...deps(db, hang), smtpTimeoutMs: 1000, mailDeadlineMs: 200 });
  });
  assert.ok(Date.now() - t0 < 2000);
  assert.deepEqual(await res.json(), { ok: true, place: 7, bonus: true, slots: 20, new: true });

  // Datenbank-Fehler / fehlendes SQL-Skript
  db = fakeDb({});
  await captureLogs(async () => {
    res = await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db, smtp));
  });
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'missing_sql' });
  db = fakeDb({ waitlist_account_join: [] });
  res = await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db, smtp));
  assert.equal(res.status, 502);
});

test('Konto: account_leave – austragen über die E-Mail des Kontos', async () => {
  let db = fakeDb({ waitlist_account_leave: true });
  let res = await handleRequest(post({ action: 'account_leave', email: 'fremd@example.com' }, '', AUTH), deps(db));
  assert.deepEqual(await res.json(), { ok: true, removed: true });
  assert.deepEqual(db.calls.map((c) => [c.name, c.body]), [['waitlist_account_leave', { p_email: 'lea@beispiel.de' }]]);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  db = fakeDb({ waitlist_account_leave: false });
  res = await handleRequest(post({ action: 'account_leave' }, '', AUTH), deps(db));
  assert.deepEqual(await res.json(), { ok: true, removed: false });
});

test('Eintragen ohne Konto ist abgeschaltet: 410 account_required, keine Datenbank, keine E-Mail', async () => {
  const smtp = fakeSmtp();
  const db = fakeDb({ waitlist_join: [{ o_action: 'confirm', o_token: TOK, o_bonus_left: 5, o_slots: 20 }] });
  for (const body of [{ action: 'join', email: 'a@b.de', hp: '', ms: 5000 }, { action: 'join' }]) {
    const res = await handleRequest(post(body), deps(db, smtp));
    assert.equal(res.status, 410);
    assert.deepEqual(await res.json(), { error: 'account_required' });
  }
  // auch mit Anmeldung bleibt "join" zu (dafür gibt es account_join)
  const res = await handleRequest(post({ action: 'join', email: 'a@b.de' }, '', AUTH), deps(db, smtp));
  assert.equal(res.status, 410);
  assert.equal(db.calls.length, 0);
  assert.equal(db.authCalls.length, 0);
  assert.equal(smtp.sent.length, 0);
});

test('CORS: Vorab-Anfrage erlaubt Authorization und Content-Type (Website schickt das Token)', async () => {
  const res = await handleRequest(
    new Request(FN, {
      method: 'OPTIONS',
      headers: { Origin: 'https://lunaxora.de', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type' },
    }),
    deps(fakeDb({})),
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  const allowed = res.headers.get('Access-Control-Allow-Headers').split(',').map((x) => x.trim().toLowerCase());
  for (const h of ['authorization', 'content-type', 'apikey']) assert.ok(allowed.includes(h), h);
  assert.match(res.headers.get('Access-Control-Allow-Methods'), /POST/);
  assert.ok(Number(res.headers.get('Access-Control-Max-Age')) > 0);
});

test('Logs: keine E-Mail-Adressen und kein Zugangstoken', async () => {
  assert.equal(scrub('550 5.1.1 <lea@beispiel.de>: Recipient rejected, auch a.b+c@x-y.de'), '550 5.1.1 <<E-Mail>>: Recipient rejected, auch <E-Mail>');
  const logs = await captureLogs(async () => {
    // Mailserver lehnt die Adresse ab (Antwort enthält die Adresse)
    let db = fakeDb({ waitlist_account_join: [JOIN_ROW] });
    await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db, fakeSmtp({ rcpt: '550 5.1.1 <lea@beispiel.de>: Recipient address rejected\r\n' })));
    // Datenbank-Fehler mit Zeilenwerten in "details" (E-Mail und Schlüssel des Eintrags)
    const dup = new Response(
      JSON.stringify({
        code: '23514',
        message: 'new row for relation "waitlist" violates check constraint "waitlist_check"',
        details: `Failing row contains (0b1c, lea@beispiel.de, ${ROW_TOK}, pending, null).`,
      }),
      { status: 400 },
    );
    db = fakeDb({ waitlist_account_status: dup });
    const r = await handleRequest(post({ action: 'me' }, '', AUTH), deps(db));
    assert.equal(r.status, 502);
    // Fehler ohne JSON mit Adresse im Text
    db = fakeDb({ waitlist_account_leave: new Response('Fehler bei lea@beispiel.de', { status: 500 }) });
    await handleRequest(post({ action: 'account_leave' }, '', AUTH), deps(db));
    // Netzwerkfehler zur Datenbank (Meldung geht direkt ins Log)
    db = fakeDb({
      waitlist_account_join: () => {
        throw new Error('connect failed for lea@beispiel.de');
      },
    });
    const n = await handleRequest(post({ action: 'account_join' }, '', AUTH), deps(db));
    assert.equal(n.status, 502);
    // Auth-Server gestört
    db = fakeDb({}, { auth: () => new Response('lea@beispiel.de down', { status: 503 }) });
    await handleRequest(post({ action: 'me' }, '', AUTH), deps(db));
    // alter Bestätigungs-Link, Willkommens-E-Mail scheitert
    db = fakeDb({ waitlist_confirm: [{ o_email: 'lea@beispiel.de', o_place: 2, o_bonus: true, o_new: true, o_slots: 20 }] });
    await handleRequest(post({ action: 'confirm', token: TOK }), deps(db, fakeSmtp({ rcpt: '550 <lea@beispiel.de> no\r\n' })));
  });
  assert.ok(logs.length >= 4, logs.join('\n'));
  for (const l of logs) {
    assert.doesNotMatch(l, /lea@beispiel\.de/i, l);
    assert.ok(!l.includes(BEARER) && !l.includes('geheimes-token'), l);
    assert.ok(!l.includes(ROW_TOK), l);
  }
  assert.ok(logs.some((l) => /23514/.test(l)), 'Fehlercode bleibt im Log');
  assert.ok(logs.some((l) => /connect failed for <E-Mail>/.test(l)), 'Netzwerkfehler im Log, Adresse unkenntlich');
  assert.ok(logs.some((l) => /smtp_rejected/.test(l)), 'Mail-Fehlercode bleibt im Log');
});
