// Unit-Tests für die Server-Funktion "push" (Push-Mitteilungen direkt an Apple APNs und Google FCM,
// Warteschlange public.push_outbox aus 20261219090000_push_mitteilungen.sql) – ohne Netz.
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { beforeEach, test } from 'node:test';

import {
  apnsCacheKey,
  apnsHeaders,
  apnsJwt,
  apnsPayload,
  apnsSharedJwt,
  b64url,
  b64urlBytes,
  classifyApns,
  classifyFcm,
  deviceQueues,
  fcmMessage,
  handleRequest,
  parseServiceAccount,
  pemToDer,
  pickText,
  pool,
  resetPushCache,
  rowDone,
  runOutbox,
  serviceAccountAssertion,
  shouldTrySandbox,
  stringData,
  wantsKind,
} from '../../supabase/functions/push/logic.ts';

const NOW = Date.parse('2026-12-06T10:00:00Z');
const SB = 'https://projekt.supabase.co';
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const IOS_TOKEN = 'a1b2c3d4e5f6'.padEnd(64, '0');
const IOS_TOKEN_2 = 'f0e1d2c3b4a5'.padEnd(64, '9');
const ANDROID_TOKEN = 'cXyZ12345:APA91b' + 'Q'.repeat(140);
const SECRET_TEXT = 'Treffen um 7 bei Familie Brandt, Schlüssel unter der Matte';

// ---------------------------------------------------------------------------
// Testschlüssel (WebCrypto) als PEM
// ---------------------------------------------------------------------------

const toPem = (der, label = 'PRIVATE KEY') => {
  const b64 = Buffer.from(der).toString('base64').replace(/(.{64})/g, '$1\n');
  return `-----BEGIN ${label}-----\n${b64.trim()}\n-----END ${label}-----\n`;
};
const ec = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const rsa = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
);
const EC_PEM = toPem(await crypto.subtle.exportKey('pkcs8', ec.privateKey));
const RSA_PEM = toPem(await crypto.subtle.exportKey('pkcs8', rsa.privateKey));
const ACCOUNT = { project_id: 'lunaxora-app', client_email: 'push@lunaxora-app.iam.gserviceaccount.com', private_key: RSA_PEM };

const ENV = {
  SUPABASE_URL: SB,
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x',
  APNS_KEY_ID: 'KEY1234567',
  // so landet der Schlüssel oft im Secret-Feld: Zeilenumbrüche als „\n“
  APNS_PRIVATE_KEY: EC_PEM.replace(/\n/g, '\\n'),
  FCM_SERVICE_ACCOUNT: JSON.stringify(ACCOUNT),
};

const decodePart = (part) => JSON.parse(new TextDecoder().decode(b64urlBytes(part)));
async function verifyJwt(jwt, alg) {
  const [h, p, s] = jwt.split('.');
  const sig = b64urlBytes(s);
  const data = new TextEncoder().encode(`${h}.${p}`);
  const ok =
    alg === 'ES256'
      ? await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, ec.publicKey, sig, data)
      : await crypto.subtle.verify('RSASSA-PKCS1-v1_5', rsa.publicKey, sig, data);
  return { ok, header: decodePart(h), claims: decodePart(p), sigLength: sig.length };
}

const row = (extra = {}) => ({
  id: 1,
  user_id: USER,
  kind: 'team',
  title: 'Alle im Team',
  body: `Anna B.: ${SECRET_TEXT}`,
  title_private: 'LUNAXORA',
  body_private: 'Neue Nachricht im Team-Chat',
  data: { kind: 'team', chat: 'alle', company: '33333333-3333-4333-8333-333333333333' },
  thread: 'team:33333333-3333-4333-8333-333333333333:alle',
  ...extra,
});
const device = (extra = {}) => ({
  token: IOS_TOKEN,
  user_id: USER,
  provider: 'apns',
  platform: 'ios',
  apns_env: null,
  notify_team: true,
  notify_tester: true,
  notify_offers: true,
  preview: true,
  ...extra,
});

beforeEach(() => resetPushCache());

// ---------------------------------------------------------------------------
// Base64url, PEM, JWT
// ---------------------------------------------------------------------------

test('base64url hin und zurück, PEM auch mit „\\n“ als Text und ohne Kopfzeilen', () => {
  const bytes = new Uint8Array([0, 250, 251, 252, 253, 254, 255, 62, 63]);
  assert.deepEqual(b64urlBytes(b64url(bytes)), bytes);
  assert.equal(b64url('ä?>'), Buffer.from('ä?>').toString('base64url'));
  const der = pemToDer(EC_PEM);
  assert.deepEqual(pemToDer(EC_PEM.replace(/\n/g, '\\n')), der);
  assert.deepEqual(pemToDer(EC_PEM.replace(/-----[^-]+-----/g, '')), der);
  assert.deepEqual(pemToDer(EC_PEM.replace(/\n/g, '\r\n')), der);
});

test('Apple-Token: ES256 mit kid, iss = Team, iat – Signatur prüfbar (JWS-Format, 64 Bytes)', async () => {
  const cfg = { keyId: 'KEY1234567', teamId: '6K2MJVWZ7A', bundleId: 'de.lunaxora.ios', privateKey: ENV.APNS_PRIVATE_KEY };
  const jwt = await apnsJwt(cfg, NOW);
  const { ok, header, claims, sigLength } = await verifyJwt(jwt, 'ES256');
  assert.equal(ok, true);
  assert.equal(sigLength, 64);
  assert.deepEqual(header, { alg: 'ES256', kid: 'KEY1234567' });
  assert.deepEqual(claims, { iss: '6K2MJVWZ7A', iat: Math.floor(NOW / 1000) });
});

test('Apple-Token wird 50 Minuten wiederverwendet, danach neu signiert', async () => {
  const cfg = { keyId: 'K', teamId: 'T', bundleId: 'b', privateKey: EC_PEM };
  const a = await apnsJwt(cfg, NOW);
  assert.equal(await apnsJwt(cfg, NOW + 49 * 60_000), a);
  const b = await apnsJwt(cfg, NOW + 51 * 60_000);
  assert.notEqual(b, a);
  assert.equal((await verifyJwt(b, 'ES256')).claims.iat, Math.floor((NOW + 51 * 60_000) / 1000));
});

test('Kaputter Apple-Schlüssel: Fehler, und der Zwischenspeicher behält ihn nicht', async () => {
  const bad = { keyId: 'K', teamId: 'T', bundleId: 'b', privateKey: 'kein schlüssel' };
  await assert.rejects(apnsJwt(bad, NOW));
  const good = await apnsJwt({ ...bad, privateKey: EC_PEM }, NOW);
  assert.equal((await verifyJwt(good, 'ES256')).ok, true);
});

test('Google-Dienstkonto: RS256-Anmeldung für Firebase Messaging – Signatur prüfbar', async () => {
  const jwt = await serviceAccountAssertion(ACCOUNT, NOW);
  const { ok, header, claims } = await verifyJwt(jwt, 'RS256');
  assert.equal(ok, true);
  assert.deepEqual(header, { alg: 'RS256', typ: 'JWT' });
  const iat = Math.floor(NOW / 1000);
  assert.deepEqual(claims, {
    iss: ACCOUNT.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat,
    exp: iat + 3600,
  });
});

test('Dienstkonto-JSON lesen: fehlt oder unvollständig -> null', () => {
  assert.deepEqual(parseServiceAccount(JSON.stringify({ ...ACCOUNT, type: 'service_account' })), ACCOUNT);
  assert.equal(parseServiceAccount(undefined), null);
  assert.equal(parseServiceAccount('  '), null);
  assert.equal(parseServiceAccount('{kaputt'), null);
  assert.equal(parseServiceAccount(JSON.stringify({ client_email: 'x', private_key: 'y' })), null);
});

// ---------------------------------------------------------------------------
// Texte und Inhalte
// ---------------------------------------------------------------------------

test('Vorschau an: voller Text – Vorschau aus: neutrale Fassung, nie der Nachrichtentext', () => {
  assert.deepEqual(pickText(row(), true), { title: 'Alle im Team', body: `Anna B.: ${SECRET_TEXT}` });
  const priv = pickText(row(), false);
  assert.deepEqual(priv, { title: 'LUNAXORA', body: 'Neue Nachricht im Team-Chat' });
  // fehlt die neutrale Fassung, kommt trotzdem nie der volle Text
  const bare = pickText(row({ title_private: '', body_private: null }), false);
  assert.deepEqual(bare, { title: 'LUNAXORA', body: 'Neue Mitteilung' });
  assert.ok(!JSON.stringify(bare).includes('Brandt'));
});

test('Texte werden auf 120/240 Zeichen gekürzt (ganze Zeichen)', () => {
  const t = pickText(row({ title: 'T'.repeat(300), body: '😀'.repeat(300) }), true);
  assert.equal(Array.from(t.title).length, 120);
  assert.equal(Array.from(t.body).length, 240);
  assert.ok(t.body.endsWith('…'));
});

test('Zusatzdaten: nur Text-Werte, reservierte Keys raus, kind aus der Zeile', () => {
  const d = stringData(
    { chat: 'alle', count: 3, ok: true, nested: { a: 1 }, nix: null, aps: 'x', body: 'y', from: 'z', google_x: '1', gcm: '2', title: 't', 'bad key': 'v' },
    'team',
  );
  assert.deepEqual(d, { kind: 'team', chat: 'alle', count: '3', ok: 'true' });
  assert.deepEqual(stringData(null, 'offer'), { kind: 'offer' });
  assert.equal(stringData({ kind: 'offer', order_id: 'o-1' }, 'offer').order_id, 'o-1');
});

test('Apple-Inhalt: alert, Ton, thread-id, Daten flach und unter „body“ (expo-notifications content.data)', () => {
  const p = apnsPayload(row(), device());
  assert.deepEqual(p.aps, {
    alert: { title: 'Alle im Team', body: `Anna B.: ${SECRET_TEXT}` },
    sound: 'default',
    'thread-id': 'team:33333333-3333-4333-8333-333333333333:alle',
  });
  const data = { kind: 'team', chat: 'alle', company: '33333333-3333-4333-8333-333333333333' };
  assert.deepEqual(p.body, data);
  assert.equal(p.chat, 'alle');
  assert.equal(p.company, data.company);
  // ohne Faden kein thread-id; ohne Vorschau die neutrale Fassung
  const q = apnsPayload(row({ thread: null }), device({ preview: false }));
  assert.equal('thread-id' in q.aps, false);
  assert.deepEqual(q.aps.alert, { title: 'LUNAXORA', body: 'Neue Nachricht im Team-Chat' });
  assert.ok(!JSON.stringify(q).includes(SECRET_TEXT));
});

test('Apple-Kopfzeilen: bearer, Thema = Bundle, alert, Priorität 10, gültig 24 h', () => {
  assert.deepEqual(apnsHeaders('jwt.x.y', 'de.lunaxora.ios', NOW), {
    authorization: 'bearer jwt.x.y',
    'apns-topic': 'de.lunaxora.ios',
    'apns-push-type': 'alert',
    'apns-priority': '10',
    'apns-expiration': String(Math.floor(NOW / 1000) + 86400),
    'content-type': 'application/json',
  });
});

test('Google-Nachricht: Kanal chat/default, kein tag bei Chats, HIGH, Daten nur als Text (+ body als JSON)', () => {
  const m = fcmMessage(row(), device({ provider: 'fcm', token: ANDROID_TOKEN })).message;
  assert.equal(m.token, ANDROID_TOKEN);
  assert.deepEqual(m.notification, { title: 'Alle im Team', body: `Anna B.: ${SECRET_TEXT}` });
  assert.equal(m.android.priority, 'HIGH');
  assert.equal(m.android.ttl, '86400s');
  // Team-Chat: jede Nachricht bleibt sichtbar (kein tag – Android fasst selbst zusammen)
  assert.deepEqual(m.android.notification, { channel_id: 'chat' });
  for (const v of Object.values(m.data)) assert.equal(typeof v, 'string');
  assert.deepEqual(JSON.parse(m.data.body), { kind: 'team', chat: 'alle', company: '33333333-3333-4333-8333-333333333333' });
  assert.equal(m.data.chat, 'alle');

  const offer = fcmMessage(
    row({ kind: 'offer', thread: null, data: { kind: 'offer', order_id: 'o-1' } }),
    device({ provider: 'fcm', token: ANDROID_TOKEN, preview: false }),
  ).message;
  assert.deepEqual(offer.android.notification, { channel_id: 'default' });
  assert.deepEqual(offer.notification, { title: 'LUNAXORA', body: 'Neue Nachricht im Team-Chat' });
  assert.equal(offer.data.order_id, 'o-1');
});

test('Android-tag nur bei Angeboten: Tester-Chat ohne tag, Angebot mit Faden = tag (neue Antwort ersetzt die alte)', () => {
  const fcm = device({ provider: 'fcm', token: ANDROID_TOKEN });
  const tester = fcmMessage(row({ kind: 'tester', thread: 'tester', data: { kind: 'tester', chat: 'tester' } }), fcm).message;
  assert.deepEqual(tester.android.notification, { channel_id: 'chat' });
  const direct = fcmMessage(row({ thread: 'team:33333333-3333-4333-8333-333333333333:direkt:x' }), fcm).message;
  assert.equal('tag' in direct.android.notification, false);
  const offer = fcmMessage(
    row({ kind: 'offer', thread: 'offer:d-1', data: { kind: 'offer', document_id: 'd-1', company: '33333333-3333-4333-8333-333333333333' } }),
    fcm,
  ).message;
  assert.deepEqual(offer.android.notification, { channel_id: 'default', tag: 'offer:d-1' });
  // (c4) company kommt als Text bei der App an
  assert.equal(offer.data.company, '33333333-3333-4333-8333-333333333333');
  assert.equal(JSON.parse(offer.data.body).company, '33333333-3333-4333-8333-333333333333');
  // Apple gruppiert weiter per thread-id (alle bleiben sichtbar)
  assert.equal(apnsPayload(row({ kind: 'tester', thread: 'tester' }), device()).aps['thread-id'], 'tester');
});

test('Schalter je Art: notify_team / notify_tester / notify_offers, nur apns und fcm', () => {
  assert.equal(wantsKind(device(), 'team'), true);
  assert.equal(wantsKind(device({ notify_team: false }), 'team'), false);
  assert.equal(wantsKind(device({ notify_tester: false }), 'tester'), false);
  assert.equal(wantsKind(device({ notify_tester: false }), 'team'), true);
  assert.equal(wantsKind(device({ notify_offers: false }), 'offer'), false);
  assert.equal(wantsKind(device({ provider: 'expo' }), 'team'), false);
  assert.equal(wantsKind(device(), 'unbekannt'), false);
  assert.equal(wantsKind(device({ gone: true }), 'team'), false);
});

// ---------------------------------------------------------------------------
// Fehler einordnen
// ---------------------------------------------------------------------------

test('Apple-Antworten einordnen', () => {
  assert.equal(classifyApns(200, '', 'production', false), 'sent');
  // Umgebung unbekannt: BadDeviceToken in Produktion -> Sandbox versuchen
  assert.equal(classifyApns(400, 'BadDeviceToken', 'production', false), 'try_sandbox');
  assert.equal(shouldTrySandbox(400, 'BadDeviceToken', 'production', false), true);
  // in der Sandbox auch ungültig, oder Umgebung schon bekannt -> löschen
  assert.equal(classifyApns(400, 'BadDeviceToken', 'sandbox', false), 'remove');
  assert.equal(classifyApns(400, 'BadDeviceToken', 'production', true), 'remove');
  assert.equal(shouldTrySandbox(400, 'BadDeviceToken', 'production', true), false);
  // nur BadDeviceToken führt zur Sandbox
  assert.equal(shouldTrySandbox(400, 'DeviceTokenNotForTopic', 'production', false), false);
  assert.equal(classifyApns(400, 'DeviceTokenNotForTopic', 'production', false), 'drop');
  assert.equal(classifyApns(410, 'Unregistered', 'production', true), 'remove');
  assert.equal(classifyApns(410, 'ExpiredToken', 'sandbox', true), 'remove');
  // Token abgelehnt: gespeichertes löschen, einmal neu signieren (zweites Mal = Einstellung falsch)
  assert.equal(classifyApns(403, 'InvalidProviderToken', 'production', true), 'new_jwt');
  assert.equal(classifyApns(403, 'ExpiredProviderToken', 'production', true), 'new_jwt');
  // zu oft erneuert: kein neues Token, später noch einmal
  assert.equal(classifyApns(429, 'TooManyProviderTokenUpdates', 'production', true), 'throttled');
  assert.equal(classifyApns(403, 'Forbidden', 'production', true), 'config');
  assert.equal(classifyApns(403, 'BadEnvironmentKeyInToken', 'sandbox', true), 'config');
  assert.equal(classifyApns(400, 'BadTopic', 'production', true), 'config');
  assert.equal(classifyApns(429, 'TooManyRequests', 'production', true), 'retry');
  assert.equal(classifyApns(500, 'InternalServerError', 'production', true), 'retry');
  assert.equal(classifyApns(503, 'ServiceUnavailable', 'production', true), 'retry');
  assert.equal(classifyApns(0, '', 'production', true), 'retry');
  assert.equal(classifyApns(413, 'PayloadTooLarge', 'production', true), 'drop');
});

test('Google-Antworten einordnen', () => {
  const err = (status, code, extra = {}) => ({
    error: { code: status, status, message: '', details: code ? [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: code }] : [], ...extra },
  });
  assert.equal(classifyFcm(200, null), 'sent');
  assert.equal(classifyFcm(404, err('NOT_FOUND', 'UNREGISTERED')), 'remove');
  assert.equal(classifyFcm(404, null), 'remove');
  // ungültiges Kennzeichen -> löschen
  assert.equal(
    classifyFcm(400, {
      error: {
        status: 'INVALID_ARGUMENT',
        message: 'The registration token is not a valid FCM registration token',
        details: [
          { '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'INVALID_ARGUMENT' },
          { '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field: 'message.token', description: 'Invalid registration token' }] },
        ],
      },
    }),
    'remove',
  );
  // INVALID_ARGUMENT, aber wegen des Inhalts (nicht des Kennzeichens) -> Kennzeichen bleibt
  assert.equal(
    classifyFcm(400, err('INVALID_ARGUMENT', 'INVALID_ARGUMENT', { message: 'Invalid value at message.data[0].value' })),
    'drop',
  );
  assert.equal(classifyFcm(403, err('PERMISSION_DENIED', 'SENDER_ID_MISMATCH')), 'drop');
  assert.equal(classifyFcm(401, err('UNAUTHENTICATED', '')), 'new_token');
  assert.equal(classifyFcm(403, err('PERMISSION_DENIED', '')), 'config');
  assert.equal(classifyFcm(429, err('RESOURCE_EXHAUSTED', 'QUOTA_EXCEEDED')), 'retry');
  assert.equal(classifyFcm(503, err('UNAVAILABLE', 'UNAVAILABLE')), 'retry');
  assert.equal(classifyFcm(500, null), 'retry');
  assert.equal(classifyFcm(0, null), 'retry');
});

test('Zeile erledigt? Ja bei Erfolg oder wenn nichts zu wiederholen ist', () => {
  assert.equal(rowDone([]), true);
  assert.equal(rowDone(['sent']), true);
  assert.equal(rowDone(['sent', 'retry']), true); // kein Doppel aufs erfolgreiche Gerät
  assert.equal(rowDone(['removed']), true);
  assert.equal(rowDone(['skipped']), true);
  assert.equal(rowDone(['dropped']), true);
  assert.equal(rowDone(['retry']), false);
  assert.equal(rowDone(['retry', 'dropped', 'skipped']), false);
});

test('Je Gerät eine Schlange: älteste zuerst, nur gewünschte Arten, Expo-Geräte nie', () => {
  const ios = device();
  const android = device({ token: ANDROID_TOKEN, provider: 'fcm', notify_tester: false });
  const other = device({ token: IOS_TOKEN_2, user_id: OTHER });
  const old = device({ token: 'ExponentPushToken[x]', provider: 'expo' });
  const map = new Map([
    [USER, [ios, android, old]],
    [OTHER, [other]],
  ]);
  const q = deviceQueues([row({ id: 3 }), row({ id: 1, kind: 'tester' }), row({ id: 2, user_id: OTHER })], map);
  const ids = Object.fromEntries(q.map((e) => [e.device.token, e.rows.map((r) => r.id)]));
  assert.deepEqual(ids, { [IOS_TOKEN]: [1, 3], [ANDROID_TOKEN]: [3], [IOS_TOKEN_2]: [2] });
});

test('Höchstens 10 gleichzeitig', async () => {
  let running = 0;
  let max = 0;
  const seen = [];
  await pool(Array.from({ length: 35 }, (_, i) => i), 10, async (i) => {
    running++;
    max = Math.max(max, running);
    await new Promise((r) => setTimeout(r, 1));
    seen.push(i);
    running--;
  });
  assert.equal(max, 10);
  assert.equal(seen.length, 35);
  await pool([], 10, async () => assert.fail('nie'));
});

// ---------------------------------------------------------------------------
// Ablauf mit nachgebautem Supabase, Apple und Google
// ---------------------------------------------------------------------------

const reply = (status, body) =>
  new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status });

const APNS_KEY = apnsCacheKey({ teamId: '6K2MJVWZ7A', keyId: ENV.APNS_KEY_ID });
const iso = (ms) => new Date(ms).toISOString();

/**
 * rows: Warteschlange; devices: push_tokens; apple(env, token, init) / google(token, msg) liefern [status, body].
 * cache: push_provider_cache (Schlüssel -> { token, issued_at }); cacheDown: Tabelle nicht erreichbar;
 * beforePut(db): läuft vor push_provider_token_put (z. B. eine andere Instanz war schneller).
 */
function fakeWorld({
  rows = [],
  devices = [],
  apple = () => [200],
  google = () => [200, { name: 'projects/x/messages/1' }],
  env = ENV,
  cache = {},
  cacheDown = false,
  beforePut = null,
} = {}) {
  const db = {
    rows: rows.map((r) => ({ ...r })),
    devices: devices.map((d) => ({ ...d })),
    done: [],
    claims: 0,
    cache: new Map(Object.entries(cache).map(([k, v]) => [k, { ...v }])),
    cacheReads: 0,
    puts: 0,
    cacheDeletes: 0,
    patches: [],
  };
  const calls = [];
  const fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    calls.push({ url, method, headers: init.headers ?? {}, body: init.body });
    if (url === `${SB}/rest/v1/rpc/push_claim`) {
      db.claims++;
      const limit = JSON.parse(init.body).p_limit;
      const batch = db.rows.filter((r) => !r.claimed).slice(0, limit);
      for (const r of batch) r.claimed = true;
      return reply(200, batch.map(({ claimed, ...r }) => r));
    }
    if (url === `${SB}/rest/v1/rpc/push_done`) {
      db.done.push(...JSON.parse(init.body).p_ids);
      return reply(204);
    }
    if (url === `${SB}/rest/v1/rpc/push_provider_token_put`) {
      // wie in SQL: nur ersetzen, wenn das gespeicherte älter als 50 Minuten ist; Antwort = was jetzt gilt
      if (cacheDown) return reply(500, { message: 'down' });
      beforePut?.(db);
      db.puts++;
      const { p_provider, p_token, p_issued_at } = JSON.parse(init.body);
      const cur = db.cache.get(p_provider);
      if (!cur || Date.parse(cur.issued_at) < NOW - 50 * 60_000) db.cache.set(p_provider, { token: p_token, issued_at: iso(Math.min(Date.parse(p_issued_at), NOW)) });
      return reply(200, [db.cache.get(p_provider)]);
    }
    if (url.startsWith(`${SB}/rest/v1/push_provider_cache`)) {
      if (cacheDown) return reply(500, { message: 'down' });
      const u = new URL(url);
      const key = u.searchParams.get('provider').replace(/^eq\./, '');
      if (method === 'GET') {
        db.cacheReads++;
        assert.equal(u.searchParams.get('select'), 'token,issued_at');
        const cur = db.cache.get(key);
        return reply(200, cur ? [cur] : []);
      }
      if (method === 'DELETE') {
        db.cacheDeletes++;
        const token = u.searchParams.get('token').replace(/^eq\./, '');
        if (db.cache.get(key)?.token === token) db.cache.delete(key);
        return reply(204);
      }
    }
    if (url.startsWith(`${SB}/rest/v1/push_tokens`)) {
      const u = new URL(url);
      if (method === 'GET') {
        const ids = u.searchParams.get('user_id').replace(/^in\.\(|\)$/g, '').split(',');
        assert.equal(u.searchParams.get('provider'), 'in.(apns,fcm)');
        assert.ok(u.searchParams.get('select').split(',').includes('last_ok_at'), 'last_ok_at wird mitgeladen');
        return reply(200, db.devices.filter((d) => ids.includes(d.user_id) && ['apns', 'fcm'].includes(d.provider)));
      }
      const token = u.searchParams.get('token').replace(/^eq\./, '');
      if (method === 'DELETE') {
        db.devices = db.devices.filter((d) => d.token !== token);
        return reply(204);
      }
      if (method === 'PATCH') {
        // nur, solange das Kennzeichen noch zu diesem Konto gehört
        const user = u.searchParams.get('user_id')?.replace(/^eq\./, '');
        assert.ok(user, 'PATCH mit user_id');
        const patch = JSON.parse(init.body);
        db.patches.push({ token, user, ...patch });
        const d = db.devices.find((x) => x.token === token && x.user_id === user);
        if (d) Object.assign(d, patch);
        return reply(204);
      }
    }
    const apns = url.match(/^https:\/\/api\.(sandbox\.)?push\.apple\.com\/3\/device\/(.+)$/);
    if (apns) {
      const [status, body] = apple(apns[1] ? 'sandbox' : 'production', decodeURIComponent(apns[2]), init);
      return reply(status, body);
    }
    if (url === 'https://oauth2.googleapis.com/token') return reply(200, { access_token: 'ya29.test', expires_in: 3599 });
    if (url === `https://fcm.googleapis.com/v1/projects/${ACCOUNT.project_id}/messages:send`) {
      const msg = JSON.parse(init.body).message;
      const [status, body] = google(msg.token, msg, init);
      return reply(status, body);
    }
    throw new Error(`unerwarteter Aufruf: ${method} ${url}`);
  };
  return { db, calls, deps: { env: (k) => env[k], fetch, now: () => NOW } };
}

/** über den Server-Eingang (Antwort an den Aufrufer) */
const run = (world) => handleRequest(new Request(`${SB}/functions/v1/push`, { method: 'POST', body: '{}' }), world.deps);
const result = async (res) => ({ status: res.status, body: await res.json() });
/** direkt der Ablauf (Zahlen, die sonst nur im Log stehen) */
const work = (world) => runOutbox(world.deps);

/** Alles mitschreiben, was ins Log geht (darf weder Kennzeichen noch Texte enthalten) */
function captureLogs(t) {
  const lines = [];
  for (const level of ['log', 'warn', 'error', 'info']) {
    t.mock.method(console, level, (...args) => lines.push(args.map(String).join(' ')));
  }
  return lines;
}
function assertCleanLogs(lines) {
  const all = lines.join('\n');
  for (const secret of [IOS_TOKEN, IOS_TOKEN_2, ANDROID_TOKEN, SECRET_TEXT, 'Anna B.']) assert.ok(!all.includes(secret), `Log enthält ${secret.slice(0, 12)}`);
}
const bearer = (init) => init.headers.authorization.replace(/^bearer /, '');
const recently = iso(NOW - 10 * 60_000);

test('GET -> 405, nichts wird abgearbeitet', async () => {
  const world = fakeWorld({ rows: [row()] });
  const res = await handleRequest(new Request(`${SB}/functions/v1/push`), world.deps);
  assert.equal(res.status, 405);
  assert.equal(world.calls.length, 0);
});

test('Ohne SUPABASE_URL / Service-Schlüssel -> 500 not_configured', async () => {
  const world = fakeWorld({ env: { ...ENV, SUPABASE_SERVICE_ROLE_KEY: '' } });
  assert.deepEqual(await result(await run(world)), { status: 500, body: { ok: false, error: 'not_configured' } });
});

test('Leere Warteschlange -> nur { ok: true }, nichts verschickt, nichts geloggt', async (t) => {
  const logs = captureLogs(t);
  const world = fakeWorld();
  assert.deepEqual(await result(await run(world)), { status: 200, body: { ok: true } });
  assert.equal(world.db.claims, 1);
  assert.deepEqual(logs, []);
});

test('Antwort an den Aufrufer: nur { ok: true } – die Zahlen stehen nur im Log', async (t) => {
  const logs = captureLogs(t);
  const world = fakeWorld({
    rows: [row(), row({ id: 2 })],
    devices: [device({ apns_env: 'production', last_ok_at: recently }), device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android', last_ok_at: recently })],
    google: () => [404, { error: { code: 404, status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }],
  });
  const res = await run(world);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(text, '{"ok":true}');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  const line = logs.find((l) => l.startsWith('push: 2 Mitteilungen'));
  assert.ok(line, 'Zusammenfassung im Log');
  assert.match(line, /2 zugestellt, 1 gescheitert \(1 Geräte entfernt\), 0 übersprungen/);
  assertCleanLogs(logs);
});

test('Fehler: Aufrufer bekommt nur den Fehler-Code, Details nur im Log', async (t) => {
  const logs = captureLogs(t);
  const world = fakeWorld();
  world.deps.fetch = async () => reply(500, { message: 'geheime interne Meldung' });
  const { status, body } = await result(await run(world));
  assert.equal(status, 500);
  assert.deepEqual(body, { ok: false, error: 'unexpected' });
  assert.ok(logs.some((l) => l.includes('geheime interne Meldung')));
});

test('iPhone (Umgebung unbekannt, Sandbox-Build) + Android: Sandbox wird gelernt, beide zugestellt, Zeile erledigt', async (t) => {
  const logs = captureLogs(t);
  const apple = [];
  const world = fakeWorld({
    rows: [row()],
    devices: [device(), device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android' }), device({ token: 'ExponentPushToken[x]', provider: 'expo' })],
    apple: (env, token, init) => {
      apple.push({ env, token, headers: init.headers, body: JSON.parse(init.body) });
      return env === 'production' ? [400, { reason: 'BadDeviceToken' }] : [200];
    },
  });
  const body = await work(world);
  assert.deepEqual(body, { rows: 1, sent: 2, failed: 0, skipped: 0, removed: 0 });
  assert.deepEqual(world.db.done, [1]);
  // erst Produktion, dann Sandbox; Umgebung gemerkt
  assert.deepEqual(apple.map((a) => a.env), ['production', 'sandbox']);
  assert.equal(world.db.devices.find((d) => d.token === IOS_TOKEN).apns_env, 'sandbox');
  // Kopfzeilen und Inhalt
  const h = apple[1].headers;
  assert.match(h.authorization, /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal((await verifyJwt(h.authorization.slice(7), 'ES256')).ok, true);
  assert.equal(h['apns-topic'], 'de.lunaxora.ios');
  assert.equal(h['apns-push-type'], 'alert');
  assert.equal(h['apns-priority'], '10');
  assert.equal(apple[1].body.aps.alert.body, `Anna B.: ${SECRET_TEXT}`);
  // Google: Anmeldung mit gültig signiertem JWT, dann die Nachricht
  const tokenCall = world.calls.find((c) => c.url === 'https://oauth2.googleapis.com/token');
  const form = new URLSearchParams(tokenCall.body);
  assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  assert.equal((await verifyJwt(form.get('assertion'), 'RS256')).ok, true);
  const send = world.calls.find((c) => c.url.includes('fcm.googleapis.com'));
  assert.equal(send.headers.Authorization, 'Bearer ya29.test');
  // Expo-Geräte (alt) werden nie angefasst
  assert.ok(!world.calls.some((c) => c.url.includes('exp.host')));
  assertCleanLogs(logs);
});

test('Gelernte Umgebung + kürzlich zugestellt: kein zweiter Versuch, nichts neu gespeichert', async () => {
  const envs = [];
  const world = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'sandbox', last_ok_at: recently })],
    apple: (env) => (envs.push(env), [200]),
  });
  const body = await work(world);
  assert.equal(body.sent, 1);
  assert.deepEqual(envs, ['sandbox']);
  assert.ok(!world.calls.some((c) => c.method === 'PATCH'));
});

test('Produktion klappt beim ersten Mal: apns_env = production und last_ok_at in einem Schritt gespeichert', async () => {
  const world = fakeWorld({ rows: [row(), row({ id: 2 })], devices: [device()] });
  await work(world);
  assert.equal(world.db.devices[0].apns_env, 'production');
  assert.equal(world.db.devices[0].last_ok_at, iso(NOW));
  // zwei Mitteilungen, aber nur ein PATCH (danach gilt es im Speicher)
  assert.deepEqual(world.db.patches, [{ token: IOS_TOKEN, user: USER, apns_env: 'production', last_ok_at: iso(NOW) }]);
});

test('(c2) last_ok_at nach Zustellung (Apple + Google), höchstens einmal je Stunde, nie bei Fehlern', async (t) => {
  captureLogs(t);
  const world = fakeWorld({
    rows: [row()],
    devices: [
      device({ apns_env: 'production', last_ok_at: iso(NOW - 2 * 3600_000) }), // älter als 1 h → neu
      device({ token: IOS_TOKEN_2, apns_env: 'production', last_ok_at: iso(NOW - 30 * 60_000) }), // jünger → bleibt
      device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android', last_ok_at: null }), // noch nie → neu
    ],
  });
  await work(world);
  const by = Object.fromEntries(world.db.devices.map((d) => [d.token, d.last_ok_at]));
  assert.equal(by[IOS_TOKEN], iso(NOW));
  assert.equal(by[IOS_TOKEN_2], iso(NOW - 30 * 60_000));
  assert.equal(by[ANDROID_TOKEN], iso(NOW));
  assert.deepEqual(world.db.patches.map((p) => [p.token, Object.keys(p).sort()]).sort(), [
    [ANDROID_TOKEN, ['last_ok_at', 'token', 'user']],
    [IOS_TOKEN, ['last_ok_at', 'token', 'user']],
  ].sort());

  // gescheitert (503 / Google UNAVAILABLE): kein last_ok_at
  const failing = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production' }), device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android' })],
    apple: () => [503, { reason: 'ServiceUnavailable' }],
    google: () => [503, { error: { code: 503, status: 'UNAVAILABLE' } }],
  });
  await work(failing);
  assert.deepEqual(failing.db.patches, []);
  assert.ok(failing.db.devices.every((d) => !d.last_ok_at));
});

test('Vorschau aus: neutrale Texte; Schalter aus: Gerät bekommt nichts', async (t) => {
  captureLogs(t);
  const seen = [];
  const world = fakeWorld({
    rows: [row({ kind: 'tester', title: 'Tester-Chat', body: `Jonas M.: ${SECRET_TEXT}`, title_private: 'LUNAXORA', body_private: 'Neue Nachricht im Tester-Chat', data: { kind: 'tester', chat: 'tester' }, thread: 'tester' })],
    devices: [device({ preview: false }), device({ token: IOS_TOKEN_2, notify_tester: false })],
    apple: (env, token, init) => (seen.push({ token, body: JSON.parse(init.body) }), [200]),
  });
  const body = await work(world);
  assert.equal(body.sent, 1);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].token, IOS_TOKEN);
  assert.deepEqual(seen[0].body.aps.alert, { title: 'LUNAXORA', body: 'Neue Nachricht im Tester-Chat' });
  assert.equal(seen[0].body.aps['thread-id'], 'tester');
  assert.deepEqual(seen[0].body.body, { kind: 'tester', chat: 'tester' });
  assert.ok(!JSON.stringify(seen).includes(SECRET_TEXT));
  assert.deepEqual(world.db.done, [1]);
});

test('Android im Ablauf: Team-Chat ohne tag, Angebot mit tag + company', async (t) => {
  captureLogs(t);
  const msgs = [];
  const world = fakeWorld({
    rows: [row(), row({ id: 2, kind: 'offer', thread: 'offer:d-1', data: { kind: 'offer', document_id: 'd-1', company: '44444444-4444-4444-8444-444444444444' } })],
    devices: [device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android', last_ok_at: recently })],
    google: (token, msg) => (msgs.push(msg), [200, { name: 'projects/x/messages/1' }]),
  });
  await work(world);
  assert.deepEqual(msgs.map((m) => m.android.notification), [{ channel_id: 'chat' }, { channel_id: 'default', tag: 'offer:d-1' }]);
  assert.equal(msgs[1].data.company, '44444444-4444-4444-8444-444444444444');
});

test('410 Unregistered (Apple) und UNREGISTERED / ungültig (Google): Gerät gelöscht, Zeile erledigt', async (t) => {
  const logs = captureLogs(t);
  const android2 = 'dEf67890:APA91b' + 'Z'.repeat(140);
  const world = fakeWorld({
    rows: [row(), row({ id: 2 })],
    devices: [
      device({ apns_env: 'production' }),
      device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android' }),
      device({ token: android2, provider: 'fcm', platform: 'android' }),
    ],
    apple: () => [410, { reason: 'Unregistered', timestamp: NOW }],
    google: (token) =>
      token === ANDROID_TOKEN
        ? [404, { error: { code: 404, status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }]
        : [400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' } }],
  });
  const body = await work(world);
  // jedes Gerät nur einmal versucht, danach in dieser Runde übersprungen
  assert.deepEqual(body, { rows: 2, sent: 0, failed: 3, skipped: 0, removed: 3 });
  assert.equal(world.db.devices.length, 0);
  assert.deepEqual(world.db.done.sort(), [1, 2]);
  assert.deepEqual(world.db.patches, []);
  assertCleanLogs(logs);
});

test('BadDeviceToken bei bekannter Umgebung: Gerät gelöscht, keine Sandbox', async (t) => {
  captureLogs(t);
  const envs = [];
  const world = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production' })],
    apple: (env) => (envs.push(env), [400, { reason: 'BadDeviceToken' }]),
  });
  await work(world);
  assert.deepEqual(envs, ['production']);
  assert.equal(world.db.devices.length, 0);
});

test('Apple-Schlüssel fehlen: iPhones still übersprungen (eine Warnung), Zeilen trotzdem erledigt', async (t) => {
  const logs = captureLogs(t);
  const world = fakeWorld({
    rows: [row(), row({ id: 2 })],
    devices: [device(), device({ token: IOS_TOKEN_2 })],
    env: { ...ENV, APNS_KEY_ID: '', APNS_PRIVATE_KEY: '', FCM_SERVICE_ACCOUNT: '' },
  });
  const body = await work(world);
  assert.deepEqual(body, { rows: 2, sent: 0, failed: 0, skipped: 4, removed: 0 });
  assert.deepEqual(world.db.done.sort(), [1, 2]);
  assert.ok(!world.calls.some((c) => c.url.includes('apple.com')));
  assert.equal(logs.filter((l) => l.includes('APNS_KEY_ID')).length, 1);
  // übersprungen ist nicht zugestellt: last_ok_at bleibt leer (die App behält ihre eigenen Mitteilungen)
  assert.deepEqual(world.db.patches, []);
});

test('Anbieter fällt später aus (Geheimnis weg, Schlüssel abgelehnt, Google-API aus): last_ok_at zurück auf leer', async (t) => {
  captureLogs(t);
  const okBefore = iso(NOW - 2 * 86_400_000);
  // Apple-Schlüssel gelöscht, Firebase-Dienstkonto gelöscht
  const gone = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production', last_ok_at: okBefore }), device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android', last_ok_at: okBefore })],
    env: { ...ENV, APNS_KEY_ID: '', APNS_PRIVATE_KEY: '', FCM_SERVICE_ACCOUNT: '' },
  });
  await work(gone);
  assert.deepEqual(gone.db.patches.map((p) => [p.token, p.last_ok_at]).sort(), [[ANDROID_TOKEN, null], [IOS_TOKEN, null]].sort());
  // noch nie zugestellt: nichts zu schreiben
  const fresh = fakeWorld({ rows: [row()], devices: [device()], env: { ...ENV, APNS_KEY_ID: '', APNS_PRIVATE_KEY: '' } });
  await work(fresh);
  assert.deepEqual(fresh.db.patches, []);
  // Apple lehnt den Schlüssel dauerhaft ab (403 InvalidProviderToken, auch mit neuem Token): beide iPhones zurück
  const rejected = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production', last_ok_at: okBefore }), device({ token: IOS_TOKEN_2, apns_env: 'production', last_ok_at: okBefore })],
    apple: () => [403, { reason: 'InvalidProviderToken' }],
  });
  await work(rejected);
  assert.ok(rejected.db.devices.every((d) => d.last_ok_at === null), 'alle iPhones unbestätigt');
  // nur gedrosselt (429): bleibt bestätigt
  const throttled = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production', last_ok_at: okBefore })],
    apple: () => [429, { reason: 'TooManyProviderTokenUpdates' }],
  });
  await work(throttled);
  assert.equal(throttled.db.devices[0].last_ok_at, okBefore);
  // vorübergehend gestört (503): bleibt bestätigt
  const flaky = fakeWorld({ rows: [row()], devices: [device({ apns_env: 'production', last_ok_at: okBefore })], apple: () => [503, { reason: 'ServiceUnavailable' }] });
  await work(flaky);
  assert.equal(flaky.db.devices[0].last_ok_at, okBefore);
});

test('Firebase fehlt: Android still übersprungen, iPhone trotzdem zugestellt', async (t) => {
  const logs = captureLogs(t);
  const world = fakeWorld({
    rows: [row()],
    devices: [device(), device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android' })],
    env: { ...ENV, FCM_SERVICE_ACCOUNT: undefined },
  });
  const body = await work(world);
  assert.deepEqual(body, { rows: 1, sent: 1, failed: 0, skipped: 1, removed: 0 });
  assert.equal(logs.filter((l) => l.includes('FCM_SERVICE_ACCOUNT')).length, 1);
  assert.ok(!world.calls.some((c) => c.url.includes('googleapis.com')));
});

test('Alle Geräte vorübergehend gestört (503): Zeile bleibt offen für den nächsten Versuch', async (t) => {
  captureLogs(t);
  const world = fakeWorld({ rows: [row()], devices: [device({ apns_env: 'production' })], apple: () => [503, { reason: 'ServiceUnavailable' }] });
  const body = await work(world);
  assert.equal(body.failed, 1);
  assert.deepEqual(world.db.done, []);
  assert.ok(!world.calls.some((c) => c.url.endsWith('/rpc/push_done')));
});

test('Netzfehler (z. B. kein HTTP/2): klar geloggt, Zeile offen', async (t) => {
  const logs = captureLogs(t);
  const world = fakeWorld({ rows: [row()], devices: [device({ apns_env: 'production' })] });
  const inner = world.deps.fetch;
  world.deps.fetch = async (url, init) => {
    if (String(url).includes('push.apple.com')) throw new TypeError('protocol error');
    return inner(url, init);
  };
  const body = await work(world);
  assert.equal(body.failed, 1);
  assert.deepEqual(world.db.done, []);
  assert.ok(logs.some((l) => l.includes('HTTP/2') && l.includes('protocol error')));
  assertCleanLogs(logs);
});

// ---------------------------------------------------------------------------
// Apple-Token für alle Instanzen gemeinsam (push_provider_cache)
// ---------------------------------------------------------------------------

test('Apple-Token: erste Instanz signiert und legt es ab, die nächste (frisch gestartet) nimmt dasselbe', async () => {
  const auths = [];
  const world = fakeWorld({ rows: [row()], devices: [device({ apns_env: 'production', last_ok_at: recently })], apple: (env, token, init) => (auths.push(bearer(init)), [200]) });
  await work(world);
  assert.equal(world.db.puts, 1);
  const stored = world.db.cache.get(APNS_KEY);
  assert.equal(stored.token, auths[0]);
  assert.equal(stored.issued_at, iso(Math.floor(NOW / 1000) * 1000));
  assert.equal((await verifyJwt(auths[0], 'ES256')).ok, true);
  // neue Instanz (Speicher leer), neue Mitteilung
  resetPushCache();
  world.db.rows.push(row({ id: 2 }));
  await work(world);
  assert.equal(auths[1], auths[0], 'dasselbe Token');
  assert.equal(world.db.puts, 1, 'nichts neu signiert');
  assert.equal(world.db.cacheReads, 2);
  // gleiche Instanz: aus dem Speicher, ohne Datenbank
  world.db.rows.push(row({ id: 3 }));
  await work(world);
  assert.equal(auths[2], auths[0]);
  assert.equal(world.db.cacheReads, 2);
});

test('Apple-Token: gespeichertes jünger als 50 Minuten wird genommen, älteres ersetzt', async () => {
  const fresh = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production', last_ok_at: recently })],
    cache: { [APNS_KEY]: { token: 'stored.jwt.token', issued_at: iso(NOW - 49 * 60_000) } },
    apple: (env, token, init) => [bearer(init) === 'stored.jwt.token' ? 200 : 403, { reason: 'InvalidProviderToken' }],
  });
  assert.equal((await work(fresh)).sent, 1);
  assert.equal(fresh.db.puts, 0, 'nicht neu signiert');

  resetPushCache();
  const auths = [];
  const stale = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production', last_ok_at: recently })],
    cache: { [APNS_KEY]: { token: 'old.jwt.token', issued_at: iso(NOW - 51 * 60_000) } },
    apple: (env, token, init) => (auths.push(bearer(init)), [200]),
  });
  assert.equal((await work(stale)).sent, 1);
  assert.notEqual(auths[0], 'old.jwt.token');
  assert.equal((await verifyJwt(auths[0], 'ES256')).claims.iat, Math.floor(NOW / 1000));
  assert.equal(stale.db.cache.get(APNS_KEY).token, auths[0], 'neues Token abgelegt');
});

test('Apple-Token: zwei Instanzen signieren gleichzeitig – beide nehmen das gespeicherte', async () => {
  const auths = [];
  const world = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production', last_ok_at: recently })],
    // eine andere Instanz war zwischen Lesen und Ablegen schneller
    beforePut: (db) => {
      if (!db.cache.has(APNS_KEY)) db.cache.set(APNS_KEY, { token: 'other.instance.jwt', issued_at: iso(NOW - 1000) });
    },
    apple: (env, token, init) => (auths.push(bearer(init)), [200]),
  });
  await work(world);
  assert.deepEqual(auths, ['other.instance.jwt']);
  assert.equal(world.db.cache.get(APNS_KEY).token, 'other.instance.jwt', 'nicht überschrieben');
  // auch der Speicher dieser Instanz hat jetzt das gemeinsame
  assert.equal(await apnsSharedJwt(world.deps, { keyId: ENV.APNS_KEY_ID, teamId: '6K2MJVWZ7A', bundleId: 'de.lunaxora.ios', privateKey: EC_PEM }, NOW), 'other.instance.jwt');
});

test('Apple-Token: Zwischenspeicher nicht erreichbar – trotzdem zugestellt (nur hier signiert)', async (t) => {
  const logs = captureLogs(t);
  const auths = [];
  const world = fakeWorld({ rows: [row()], devices: [device({ apns_env: 'production', last_ok_at: recently })], cacheDown: true, apple: (env, token, init) => (auths.push(bearer(init)), [200]) });
  const body = await work(world);
  assert.equal(body.sent, 1);
  assert.equal((await verifyJwt(auths[0], 'ES256')).ok, true);
  assert.equal(world.db.puts, 0);
  assert.equal(logs.filter((l) => l.includes('gemeinsames Apple-Token nicht lesbar')).length, 1);
});

test('403 InvalidProviderToken (z. B. altes gespeichertes Token): einmal gelöscht, neu signiert, zugestellt', async (t) => {
  captureLogs(t);
  const auths = [];
  const world = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production', last_ok_at: recently })],
    cache: { [APNS_KEY]: { token: 'stale.jwt.token', issued_at: iso(NOW - 5 * 60_000) } },
    apple: (env, token, init) => (auths.push(bearer(init)), bearer(init) === 'stale.jwt.token' ? [403, { reason: 'InvalidProviderToken' }] : [200]),
  });
  const body = await work(world);
  assert.equal(body.sent, 1);
  assert.equal(auths.length, 2);
  assert.equal(world.db.cacheDeletes, 1, 'gespeichertes gelöscht');
  assert.equal(world.db.puts, 1, 'ein neues abgelegt');
  assert.equal(world.db.cache.get(APNS_KEY).token, auths[1]);
  assert.equal((await verifyJwt(auths[1], 'ES256')).ok, true);
  assert.deepEqual(world.db.done, [1]);
});

test('403 bei mehreren Geräten gleichzeitig: nur ein neues Token für alle, alle zugestellt', async (t) => {
  captureLogs(t);
  const world = fakeWorld({
    rows: [row(), row({ id: 2, user_id: OTHER })],
    devices: [device({ apns_env: 'production', last_ok_at: recently }), device({ token: IOS_TOKEN_2, user_id: OTHER, apns_env: 'production', last_ok_at: recently })],
    cache: { [APNS_KEY]: { token: 'stale.jwt.token', issued_at: iso(NOW - 5 * 60_000) } },
    apple: (env, token, init) => (bearer(init) === 'stale.jwt.token' ? [403, { reason: 'ExpiredProviderToken' }] : [200]),
  });
  const body = await work(world);
  assert.equal(body.sent, 2);
  assert.equal(world.db.puts, 1);
  assert.ok(world.db.cacheDeletes <= 1);
});

test('403 InvalidProviderToken auch mit neuem Token: einmal geloggt, Apple in diesem Lauf nicht weiter gefragt, Zeilen offen', async (t) => {
  const logs = captureLogs(t);
  const auths = [];
  const world = fakeWorld({
    rows: [row(), row({ id: 2 }), row({ id: 3 })],
    devices: [device({ apns_env: 'production' })],
    apple: (env, token, init) => (auths.push(bearer(init)), [403, { reason: 'InvalidProviderToken' }]),
  });
  const body = await work(world);
  assert.equal(auths.length, 2, 'erst das alte, dann einmal ein neues');
  assert.notEqual(auths[0], auths[1]);
  assert.equal(body.failed, 3);
  assert.deepEqual(world.db.done, []);
  assert.equal(logs.filter((l) => l.includes('InvalidProviderToken')).length, 1);
  // nicht immer weiter neu signieren: das zweite bleibt gespeichert
  assert.equal(world.db.cache.get(APNS_KEY).token, auths[1]);
  assert.equal(world.db.puts, 2);
});

test('403 ExpiredProviderToken: neues Token, einmal wiederholt, dann zugestellt', async () => {
  const auths = [];
  const world = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production', last_ok_at: recently })],
    apple: (env, token, init) => {
      auths.push(init.headers.authorization);
      return auths.length === 1 ? [403, { reason: 'ExpiredProviderToken' }] : [200];
    },
  });
  // ein älteres Token liegt im Speicher dieser Instanz (gleiche Uhrzeit -> sonst identisch)
  await apnsJwt({ keyId: ENV.APNS_KEY_ID, teamId: '6K2MJVWZ7A', bundleId: 'de.lunaxora.ios', privateKey: ENV.APNS_PRIVATE_KEY }, NOW - 60_000);
  const body = await work(world);
  assert.equal(body.sent, 1);
  assert.equal(auths.length, 2);
  assert.notEqual(auths[0], auths[1]);
  assert.deepEqual(world.db.done, [1]);
});

test('429 TooManyProviderTokenUpdates: kein neues Token, Apple in diesem Lauf nicht weiter gefragt, später mit demselben', async (t) => {
  const logs = captureLogs(t);
  const auths = [];
  let throttled = true;
  const world = fakeWorld({
    rows: [row(), row({ id: 2 }), row({ id: 3 })],
    devices: [device({ apns_env: 'production', last_ok_at: recently })],
    cache: { [APNS_KEY]: { token: 'stored.jwt.token', issued_at: iso(NOW - 25 * 60_000) } },
    apple: (env, token, init) => (auths.push(bearer(init)), throttled ? [429, { reason: 'TooManyProviderTokenUpdates' }] : [200]),
  });
  const body = await work(world);
  assert.deepEqual(auths, ['stored.jwt.token'], 'einmal gefragt, dann gestoppt');
  assert.equal(body.failed, 3);
  assert.deepEqual(world.db.done, [], 'Zeilen bleiben offen (push_claim holt sie wieder)');
  assert.equal(world.db.puts, 0, 'nicht neu signiert');
  assert.equal(world.db.cacheDeletes, 0, 'gespeichertes nicht gelöscht');
  assert.equal(world.db.cache.get(APNS_KEY).token, 'stored.jwt.token');
  assert.equal(logs.filter((l) => l.includes('TooManyProviderTokenUpdates')).length, 1);
  // nächster Lauf (andere Instanz): dasselbe Token, jetzt klappt es
  throttled = false;
  resetPushCache();
  world.db.rows.forEach((r) => (r.claimed = false));
  const again = await work(world);
  assert.equal(again.sent, 3);
  assert.deepEqual(auths.slice(1), ['stored.jwt.token', 'stored.jwt.token', 'stored.jwt.token']);
  assert.equal(world.db.puts, 0);
});

test('Ein Gerät klappt, eins scheitert vorübergehend: Zeile erledigt (kein Doppel)', async (t) => {
  captureLogs(t);
  const world = fakeWorld({
    rows: [row()],
    devices: [device({ apns_env: 'production' }), device({ token: ANDROID_TOKEN, provider: 'fcm', platform: 'android' })],
    google: () => [503, { error: { code: 503, status: 'UNAVAILABLE' } }],
  });
  const body = await work(world);
  assert.equal(body.sent, 1);
  assert.equal(body.failed, 1);
  assert.deepEqual(world.db.done, [1]);
});

test('Volle Runde (200): es wird nachgeholt, bis die Warteschlange leer ist', async () => {
  const rows = Array.from({ length: 230 }, (_, i) => row({ id: i + 1, user_id: i % 2 ? USER : OTHER }));
  const world = fakeWorld({ rows, devices: [device({ apns_env: 'production' }), device({ token: IOS_TOKEN_2, user_id: OTHER, apns_env: 'production' })] });
  const body = await work(world);
  assert.equal(body.rows, 230);
  assert.equal(body.sent, 230);
  assert.equal(world.db.claims, 2);
  assert.equal(world.db.done.length, 230);
  assert.equal(world.db.puts, 1, 'ein Apple-Token für alles');
  assert.equal(world.db.patches.length, 2, 'last_ok_at je Gerät einmal');
});

test('Fehlendes SQL-Skript: 500 setup_missing (ohne Details)', async (t) => {
  captureLogs(t);
  const world = fakeWorld();
  world.deps.fetch = async () => reply(404, { code: 'PGRST202', message: 'Could not find the function public.push_claim' });
  const { status, body } = await result(await run(world));
  assert.equal(status, 500);
  assert.deepEqual(body, { ok: false, error: 'setup_missing' });
});
