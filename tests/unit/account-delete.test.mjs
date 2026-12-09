// Unit-Tests für die Server-Funktion "account" (Konto löschen, ohne Netz). Start: npm run test:unit
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { blockedReason, confirmMatches, handleRequest, purgeFolder, WAITLIST_API, waitlistRef } from '../../supabase/functions/account/index.ts';

const SB = 'https://projekt.supabase.co';
const USER = '11111111-1111-4111-8111-111111111111';
const EXTRA = '22222222-2222-4222-8222-222222222222';
/** Firma eines anderen Kontos, in der USER nur Teammitglied ist */
const EMPLOYER = '33333333-3333-4333-8333-333333333333';
const ENV = { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x' };

const INFO = {
  subscription: { status: 'canceled', source: 'stripe', tier: 'pro', current_period_end: '2026-12-20T10:00:00Z', running: false, store: false, cancel_pending: false },
  companies: [
    { id: USER, name: 'Grau Gartenservice', primary: true, members: 2 },
    { id: EXTRA, name: 'Zweitfirma', primary: false, members: 0 },
  ],
  team_people: 2,
  memberships: [],
};

/** Fake-Netz: routes = [[Prüfung(url, init), Antwort]], merkt sich jeden Aufruf */
function fakeNet(routes, env = ENV) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    const hit = routes.find(([match]) => match(String(url), init));
    if (!hit) throw new Error(`unerwarteter Aufruf: ${init.method ?? 'GET'} ${url}`);
    const [status, body] = typeof hit[1] === 'function' ? hit[1](String(url), init, calls) : hit[1];
    return new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
  return { calls, deps: { env: (k) => env[k], fetch } };
}
const is = (method, part) => (url, init) => (init.method ?? 'GET') === method && url.includes(part);
const signedIn = [is('GET', '/auth/v1/user'), [200, { id: USER, email: 'Tom@Example.de' }]];
const info = (over = {}) => [is('POST', '/rpc/account_deletion_info'), [200, { ...INFO, ...over }]];
/** Warteliste der Website (eigenes Projekt): Antwort auf action account_leave – wird nie wirklich aufgerufen */
const leave = (status = 200, body = { ok: true, removed: true }, url = WAITLIST_API) => [
  (u, init) => init.method === 'POST' && u === url,
  typeof body === 'function' ? body : [status, body],
];
const waitlistCalls = (calls) => calls.filter((c) => c.url.includes('/functions/v1/waitlist'));
/** Firmen aus dem Filter user_id=in.(…) einer Abfrage */
const inList = (url) => /user_id=in\.\(([^)]*)\)/.exec(decodeURIComponent(url))?.[1]?.split(',') ?? null;
/**
 * Verbindungen (social_accounts / ads_accounts, user_id = Firma) – filtert wie PostgREST nach
 * user_id=in.(…); everything = Filter ignorieren (kaputte Antwort, liefert auch fremde Firmen)
 */
const connections = (table, rows, { everything = false } = {}) => [
  is('GET', `/rest/v1/${table}`),
  (url) => [200, everything ? rows : rows.filter((r) => (inList(url) ?? []).includes(r.user_id))],
];
const fnCalls = (calls, fn) => calls.filter((c) => c.url.endsWith(`/functions/v1/${fn}`));
const post = (body, headers = {}) =>
  new Request(`${SB}/functions/v1/account`, {
    method: 'POST',
    headers: { Authorization: 'Bearer user-jwt', apikey: 'sb_publishable_x', 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

/** Speicher: je Ordner eine Liste, die nach dem Löschen leer ist (Belege; docs = Dokumente) */
function storage(files, docs = {}) {
  const left = { receipts: new Map(Object.entries(files)), 'business-files': new Map(Object.entries(docs)) };
  const bucketOf = (url) => decodeURIComponent(new URL(url).pathname.split('/').pop());
  return [
    [
      (url, init) => (init.method ?? 'GET') === 'POST' && /\/storage\/v1\/object\/list\/(receipts|business-files)$/.test(new URL(url).pathname),
      (url, init) => {
        const { prefix, limit } = JSON.parse(init.body);
        return [200, (left[bucketOf(url)].get(prefix) ?? []).slice(0, limit).map((name) => ({ name, id: `id-${name}` }))];
      },
    ],
    [
      (url, init) => init.method === 'DELETE' && /\/storage\/v1\/object\/(receipts|business-files)$/.test(new URL(url).pathname),
      (url, init) => {
        const bucket = left[bucketOf(url)];
        for (const p of JSON.parse(init.body).prefixes) {
          const [folder, name] = p.split('/');
          bucket.set(folder, (bucket.get(folder) ?? []).filter((n) => n !== name));
        }
        return [200, []];
      },
    ],
  ];
}

// ---------------------------------------------------------------------------

test('Bestätigung: E-Mail des Kontos, Groß-/Kleinschreibung und Leerzeichen egal', () => {
  assert.equal(confirmMatches(' tom@example.de ', 'Tom@Example.de'), true);
  assert.equal(confirmMatches('tom@example.com', 'Tom@Example.de'), false);
  assert.equal(confirmMatches('', 'Tom@Example.de'), false);
  assert.equal(confirmMatches(undefined, 'Tom@Example.de'), false);
  assert.equal(confirmMatches(42, 'Tom@Example.de'), false);
  // Konto ohne E-Mail: das Wort LÖSCHEN (auch in zerlegter Unicode-Form)
  assert.equal(confirmMatches('löschen', null), true);
  assert.equal(confirmMatches('LÖSCHEN', ''), true);
  assert.equal(confirmMatches('', null), false);
});

test('blockedReason: nur ein laufendes, ungekündigtes Stripe-Abo hält auf', () => {
  assert.equal(blockedReason(null), null);
  assert.equal(blockedReason({ subscription: null }), null);
  assert.equal(blockedReason({ subscription: { ...INFO.subscription, running: true } }), 'subscription_active');
  assert.equal(blockedReason({ subscription: { ...INFO.subscription, store: true } }), null);
});

test('ohne Anmeldung, falsche Methode, ohne Einrichtung', async () => {
  const anon = fakeNet([[is('GET', '/auth/v1/user'), [401, { msg: 'invalid JWT' }]]]);
  const res = await handleRequest(post({ mode: 'check' }), anon.deps);
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'not_signed_in' });
  assert.equal(anon.calls.length, 1);

  const noHeader = fakeNet([]);
  const r2 = await handleRequest(new Request(`${SB}/functions/v1/account`, { method: 'POST', body: '{}' }), noHeader.deps);
  assert.equal(r2.status, 401);
  assert.equal(noHeader.calls.length, 0, 'ohne Anmeldung kein Aufruf');

  assert.equal((await handleRequest(new Request(`${SB}/functions/v1/account`), fakeNet([]).deps)).status, 405);
  assert.equal((await handleRequest(new Request(`${SB}/functions/v1/account`, { method: 'OPTIONS' }), fakeNet([]).deps)).status, 200);
  const unconfigured = await handleRequest(post({ mode: 'check' }), fakeNet([], { SUPABASE_URL: SB }).deps);
  assert.deepEqual(await unconfigured.json(), { error: 'not_configured' });
});

test('check: Infos für die Warnungen, mit Service-Schlüssel für das angemeldete Konto', async () => {
  const { calls, deps } = fakeNet([signedIn, info()]);
  const res = await handleRequest(post({ mode: 'check', p_user: 'fremd' }), deps);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.email, 'Tom@Example.de');
  assert.equal(body.blocked, null);
  assert.equal(body.companies.length, 2);
  assert.equal(body.team_people, 2);
  const rpc = calls.find((c) => c.url.endsWith('/rpc/account_deletion_info'));
  assert.deepEqual(JSON.parse(rpc.body), { p_user: USER }, 'immer das eigene Konto, nie eine ID aus der Anfrage');
  assert.equal(rpc.headers.apikey, 'sb_secret_x');
  assert.equal(rpc.headers.Authorization, undefined, 'neuer Secret Key nur als apikey');
  // Prüfen löscht nichts – auch nicht von der Warteliste
  assert.equal(calls.some((c) => c.method === 'DELETE'), false);
  assert.equal(waitlistCalls(calls).length, 0);
});

test('check: laufendes Abo -> blocked, fehlendes Skript -> setup_missing', async () => {
  const running = fakeNet([signedIn, info({ subscription: { ...INFO.subscription, status: 'active', running: true } })]);
  assert.equal((await (await handleRequest(post({ mode: 'check' }), running.deps)).json()).blocked, 'subscription_active');

  const missing = fakeNet([signedIn, [is('POST', '/rpc/account_deletion_info'), [404, { code: 'PGRST202' }]]]);
  const res = await handleRequest(post({ mode: 'check' }), missing.deps);
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'setup_missing');
});

test('delete: falsche Bestätigung -> nichts passiert', async () => {
  const { calls, deps } = fakeNet([signedIn]);
  const res = await handleRequest(post({ mode: 'delete', confirm: 'jemand@anders.de' }), deps);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'confirm_mismatch' });
  assert.equal(calls.length, 1, 'nur die Anmeldung geprüft');
});

test('delete: laufendes Stripe-Abo -> 409, nichts gelöscht', async () => {
  const sub = { ...INFO.subscription, status: 'active', running: true };
  const { calls, deps } = fakeNet([signedIn, info({ subscription: sub })]);
  const res = await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), deps);
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.error, 'subscription_active');
  assert.equal(body.subscription.running, true);
  assert.equal(calls.some((c) => c.url.includes('account_delete_prepare') || c.method === 'DELETE'), false);
  assert.equal(waitlistCalls(calls).length, 0);
});

test('delete: Abo in der Datenbank doch noch aktiv (zweite Sicherung) -> 409 vor dem Löschen der Dateien', async () => {
  const { calls, deps } = fakeNet([
    signedIn,
    info(),
    [is('POST', '/rpc/account_delete_prepare'), [400, { code: 'PT409', message: 'subscription_active' }]],
  ]);
  const res = await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), deps);
  assert.equal(res.status, 409);
  assert.equal(calls.some((c) => c.url.includes('/storage/') || c.url.includes('/admin/users')), false);
  assert.equal(waitlistCalls(calls).length, 0);
});

test('delete: alles in der richtigen Reihenfolge – Vorbereitung, TikTok, Belege aller Firmen, Warteliste, Konto', async () => {
  const { calls, deps } = fakeNet([
    signedIn,
    info(),
    [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER, EXTRA], files_released: 1 }]],
    connections('social_accounts', [{ user_id: USER }]),
    connections('ads_accounts', []),
    [is('POST', '/functions/v1/social'), [200, { ok: true }]],
    ...storage({ [USER]: ['a.pdf', 'b.jpg'], [EXTRA]: ['c.png'] }, { [USER]: ['elster.pfx'], [EXTRA]: ['gewerbe.pdf'] }),
    leave(),
    [is('DELETE', `/auth/v1/admin/users/${USER}`), [200, {}]],
  ]);
  const res = await handleRequest(post({ mode: 'delete', confirm: 'TOM@example.de' }), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { deleted: true, files: 5 });

  const order = calls.map((c) => `${c.method} ${new URL(c.url).pathname}`);
  const at = (part) => order.findIndex((o) => o.includes(part));
  assert.ok(at('account_delete_prepare') < at('/functions/v1/social'), 'erst prüfen/vorbereiten');
  assert.ok(at('/functions/v1/social') < at('/storage/v1/object/list'), 'dann TikTok');
  assert.ok(order.lastIndexOf(`DELETE /storage/v1/object/business-files`) < at('/functions/v1/waitlist'), 'Warteliste nach den Dateien');
  assert.ok(at('/functions/v1/waitlist') < at('/auth/v1/admin/users'), 'Warteliste vor dem Konto (danach gilt die Anmeldung nicht mehr)');
  assert.ok(order.lastIndexOf(`DELETE /storage/v1/object/receipts`) < at('/auth/v1/admin/users'), 'Konto zuletzt');

  // Vorab-Prüfung mit dem Service-Schlüssel über alle eigenen Firmen auf einmal
  const check = calls.find((c) => c.url.includes('/rest/v1/social_accounts'));
  assert.deepEqual(inList(check.url), [USER, EXTRA]);
  assert.match(check.url, /platform=eq\.tiktok/);
  assert.equal(check.headers.apikey, 'sb_secret_x');
  // TikTok trennen mit der Anmeldung des Nutzers (die Funktion "social" kennt den Token-Schlüssel),
  // nur in der Firma mit Verbindung und mit deren ID im Header
  const [social, ...more] = fnCalls(calls, 'social');
  assert.equal(more.length, 0, 'nur die Firma mit TikTok');
  assert.equal(social.headers.Authorization, 'Bearer user-jwt');
  assert.equal(social.headers['x-lunaxora-company'], USER);
  assert.deepEqual(JSON.parse(social.body), { action: 'disconnect', platform: 'tiktok' });
  assert.ok(!JSON.stringify(social.headers).includes('sb_secret_x'), 'nie der Server-Schlüssel');
  assert.equal(fnCalls(calls, 'ads').length, 0, 'ohne Google Ads kein Aufruf von "ads"');
  // Belege beider Firmen
  const deleted = calls.filter((c) => c.method === 'DELETE' && c.url.endsWith('/object/receipts')).flatMap((c) => JSON.parse(c.body).prefixes);
  assert.deepEqual(deleted.sort(), [`${USER}/a.pdf`, `${USER}/b.jpg`, `${EXTRA}/c.png`].sort());
  // Dokumente (Gewerbe, ELSTER …) beider Firmen – auch vor dem Konto
  const docs = calls.filter((c) => c.method === 'DELETE' && c.url.endsWith('/object/business-files')).flatMap((c) => JSON.parse(c.body).prefixes);
  assert.deepEqual(docs.sort(), [`${USER}/elster.pfx`, `${EXTRA}/gewerbe.pdf`].sort());
  assert.ok(order.lastIndexOf(`DELETE /storage/v1/object/business-files`) < at('/auth/v1/admin/users'), 'Dokumente vor dem Konto');
  // Warteliste: Standard-Adresse, Anmeldung des Nutzers (prüft die Warteliste beim Auth-Server der App),
  // kein Server-Schlüssel und kein apikey der App an das fremde Projekt, mit Zeitlimit
  const [wl] = waitlistCalls(calls);
  assert.equal(wl.url, 'https://foqjsghohiykixqtruwq.supabase.co/functions/v1/waitlist');
  assert.deepEqual(wl.headers, { Authorization: 'Bearer user-jwt', 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(wl.body), { action: 'account_leave' });
  assert.ok(!JSON.stringify(wl).includes('sb_secret_x'), 'nie der Server-Schlüssel');
  assert.equal(waitlistCalls(calls).length, 1);
  // Konto über die Admin-API, endgültig
  const del = calls.find((c) => c.url.includes('/auth/v1/admin/users/'));
  assert.equal(del.headers.apikey, 'sb_secret_x');
  assert.deepEqual(JSON.parse(del.body), { should_soft_delete: false });
});

test('delete: ohne TikTok kein Aufruf von "social"; TikTok-Fehler hält nicht auf', async () => {
  const none = fakeNet([
    signedIn,
    info({ companies: [{ id: USER, name: null, primary: true, members: 0 }], team_people: 0 }),
    [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER], files_released: 0 }]],
    [is('GET', '/rest/v1/social_accounts'), [200, []]],
    ...storage({}),
    leave(200, { ok: true, removed: false }),
    [is('DELETE', '/auth/v1/admin/users/'), [200, {}]],
  ]);
  assert.equal((await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), none.deps)).status, 200);
  assert.equal(none.calls.some((c) => c.url.includes('/functions/v1/social')), false);

  const broken = fakeNet([
    signedIn,
    info({ companies: [{ id: USER, name: null, primary: true, members: 0 }] }),
    [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER] }]],
    connections('social_accounts', [{ user_id: USER }]),
    [is('POST', '/functions/v1/social'), () => { throw new Error('timeout'); }],
    ...storage({ [USER]: ['a.pdf'] }),
    leave(),
    [is('DELETE', '/auth/v1/admin/users/'), [200, {}]],
  ]);
  const res = await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), broken.deps);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).files, 1);
  assert.equal(fnCalls(broken.calls, 'social').length, 1, 'versucht, dann weiter');
});

test('delete: TikTok/Google Ads je EIGENER Firma einmal getrennt, mit Firmen-Header – nie in der Firma des Arbeitgebers', async () => {
  const { calls, deps } = fakeNet([
    signedIn,
    // USER ist zusätzlich Teammitglied bei EMPLOYER (dort hat der Arbeitgeber TikTok + Google Ads verbunden)
    info({ memberships: [{ company_id: EMPLOYER, name: 'Arbeitgeber GmbH' }] }),
    [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER, EXTRA] }]],
    connections('social_accounts', [{ user_id: USER }, { user_id: EXTRA }, { user_id: EMPLOYER }]),
    connections('ads_accounts', [{ user_id: EXTRA }, { user_id: EMPLOYER }]),
    [is('POST', '/functions/v1/social'), [200, { ok: true }]],
    [is('POST', '/functions/v1/ads'), [200, { ok: true }]],
    ...storage({}),
    leave(),
    [is('DELETE', '/auth/v1/admin/users/'), [200, {}]],
  ]);
  const { result: res, logs } = await captureLogs(() => handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), deps));
  assert.equal(res.status, 200);

  // Vorab-Prüfung nur über die eigenen Firmen (Ads: nur Google Ads)
  for (const table of ['social_accounts', 'ads_accounts']) {
    const q = calls.filter((c) => c.url.includes(`/rest/v1/${table}`));
    assert.equal(q.length, 1, `${table}: eine Abfrage für alle Firmen`);
    assert.deepEqual(inList(q[0].url), [USER, EXTRA], table);
  }
  assert.match(calls.find((c) => c.url.includes('/rest/v1/ads_accounts')).url, /provider=eq\.google_ads/);

  // social: einmal je eigener Firma mit TikTok, jeweils mit deren ID im Header
  const social = fnCalls(calls, 'social');
  assert.deepEqual(social.map((c) => c.headers['x-lunaxora-company']), [USER, EXTRA]);
  for (const c of social) assert.deepEqual(JSON.parse(c.body), { action: 'disconnect', platform: 'tiktok' });
  // ads: nur die eigene Firma mit Google Ads
  const ads = fnCalls(calls, 'ads');
  assert.deepEqual(ads.map((c) => c.headers['x-lunaxora-company']), [EXTRA]);
  assert.deepEqual(JSON.parse(ads[0].body), { action: 'disconnect' });
  for (const c of [...social, ...ads]) {
    assert.equal(c.headers.Authorization, 'Bearer user-jwt');
    assert.equal(c.headers.apikey, 'sb_publishable_x');
  }
  // nie für die Firma des Arbeitgebers, nie ohne Header
  assert.equal(calls.some((c) => JSON.stringify(c).includes(EMPLOYER)), false, 'Arbeitgeber taucht nirgends auf');
  assert.equal([...social, ...ads].some((c) => !c.headers['x-lunaxora-company']), false);

  // Log: nur Anzahlen, keine Firmen-IDs
  const line = logs.split('\n').find((l) => l.startsWith('account: Konto gelöscht'));
  const summary = JSON.parse(line.slice('account: Konto gelöscht '.length));
  assert.equal(summary.tiktok, 2);
  assert.equal(summary.google_ads, 1);
  assert.equal('tiktok_failed' in summary, false);
  for (const id of [USER, EXTRA, EMPLOYER]) assert.ok(!logs.includes(id), id);
});

test('delete: Antwort mit fremder Firma (Filter kaputt) -> trotzdem nur eigene Firmen getrennt', async () => {
  const { calls, deps } = fakeNet([
    signedIn,
    info({ memberships: [{ company_id: EMPLOYER, name: 'Arbeitgeber GmbH' }] }),
    [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER, EXTRA] }]],
    connections('social_accounts', [{ user_id: EMPLOYER }, { user_id: EXTRA }, { user_id: EXTRA }], { everything: true }),
    connections('ads_accounts', [{ user_id: EMPLOYER }], { everything: true }),
    [is('POST', '/functions/v1/social'), [200, { ok: true }]],
    ...storage({}),
    leave(),
    [is('DELETE', '/auth/v1/admin/users/'), [200, {}]],
  ]);
  assert.equal((await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), deps)).status, 200);
  assert.deepEqual(fnCalls(calls, 'social').map((c) => c.headers['x-lunaxora-company']), [EXTRA], 'EXTRA nur einmal, EMPLOYER nie');
  assert.equal(fnCalls(calls, 'ads').length, 0);
});

test('delete: Firmen nacheinander trennen (gleiches TikTok-Konto in zwei Firmen: zurückziehen erst beim letzten); Fehler in einer Firma hält nicht auf', async () => {
  const net = fakeNet([
    signedIn,
    info(),
    [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER, EXTRA] }]],
    connections('social_accounts', [{ user_id: USER }, { user_id: EXTRA }]),
    connections('ads_accounts', [{ user_id: USER }]),
    [(u, init) => init.method === 'POST' && u.endsWith('/functions/v1/social') && init.headers['x-lunaxora-company'] === USER, [500, { error: 'unexpected' }]],
    [is('POST', '/functions/v1/social'), [200, { ok: true }]],
    [is('POST', '/functions/v1/ads'), [403, { error: 'role_forbidden' }]],
    ...storage({}),
    leave(),
    [is('DELETE', '/auth/v1/admin/users/'), [200, {}]],
  ]);
  // gleichzeitige Aufrufe an die Funktionen mitzählen
  let busy = 0;
  let most = 0;
  const deps = {
    ...net.deps,
    fetch: async (url, init = {}) => {
      if (!String(url).includes('/functions/v1/')) return net.deps.fetch(url, init);
      most = Math.max(most, ++busy);
      try {
        await new Promise((r) => setTimeout(r, 5));
        return await net.deps.fetch(url, init);
      } finally {
        busy--;
      }
    },
  };
  const { result: res, logs } = await captureLogs(() => handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), deps));
  assert.equal(res.status, 200);
  assert.equal(most, 1, 'nie zwei Trenn-Aufrufe gleichzeitig');
  assert.deepEqual(fnCalls(net.calls, 'social').map((c) => c.headers['x-lunaxora-company']), [USER, EXTRA]);
  assert.equal(net.calls.filter((c) => c.url.includes('/auth/v1/admin/users/')).length, 1, 'Konto trotzdem gelöscht');
  const line = logs.split('\n').find((l) => l.startsWith('account: Konto gelöscht'));
  const summary = JSON.parse(line.slice('account: Konto gelöscht '.length));
  assert.deepEqual(
    { tiktok: summary.tiktok, tiktok_failed: summary.tiktok_failed, google_ads: summary.google_ads, google_ads_failed: summary.google_ads_failed },
    { tiktok: 1, tiktok_failed: 1, google_ads: 0, google_ads_failed: 1 },
  );
});

test('delete: Speicher kaputt -> 502, Konto bleibt (noch einmal versuchen)', async () => {
  const { calls, deps } = fakeNet([
    signedIn,
    info(),
    [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER, EXTRA] }]],
    [is('GET', '/rest/v1/social_accounts'), [200, []]],
    [is('POST', '/storage/v1/object/list/receipts'), [500, { message: 'boom' }]],
  ]);
  const res = await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), deps);
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, 'storage_failed');
  assert.equal(calls.some((c) => c.url.includes('/admin/users')), false);
  assert.equal(waitlistCalls(calls).length, 0, 'Konto bleibt -> auch der Platz auf der Warteliste');
});

test('delete: Konto-Löschen scheitert -> 500 delete_failed; schon gelöscht (404) -> ok', async () => {
  const routes = (status) => [
    signedIn,
    info({ companies: [{ id: USER, name: null, primary: true, members: 0 }] }),
    [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER] }]],
    [is('GET', '/rest/v1/social_accounts'), [404, { code: '42P01' }]],
    ...storage({}),
    leave(),
    [is('DELETE', '/auth/v1/admin/users/'), [status, { msg: 'Database error deleting user' }]],
  ];
  const failed = await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), fakeNet(routes(500)).deps);
  assert.equal(failed.status, 500);
  const body = await failed.json();
  assert.equal(body.error, 'delete_failed');
  assert.match(body.detail, /Database error deleting user/);
  assert.equal((await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), fakeNet(routes(404)).deps)).status, 200);
});

// ---------------------------------------------------------------------------
// Warteliste der Website (Funktion "waitlist" im eigenen Projekt, action account_leave)
// ---------------------------------------------------------------------------

/** Konto mit einer Firma, ohne TikTok/Google, ohne Dateien – nur die Warteliste ist interessant */
const plain = (wl, user = { id: USER, email: 'Tom@Example.de' }) => [
  [is('GET', '/auth/v1/user'), [200, user]],
  info({ companies: [{ id: USER, name: null, primary: true, members: 0 }], team_people: 0 }),
  [is('POST', '/rpc/account_delete_prepare'), [200, { companies: [USER] }]],
  [is('GET', '/rest/v1/social_accounts'), [200, []]],
  [is('GET', '/rest/v1/ads_accounts'), [200, []]],
  ...storage({}),
  ...(wl ? [wl] : []),
  [is('DELETE', '/auth/v1/admin/users/'), [200, {}]],
];

/** console.log und console.warn mitschreiben (Log ohne Angaben zur Person) */
async function captureLogs(fn) {
  const logs = [];
  const orig = { log: console.log, warn: console.warn };
  console.log = (...a) => logs.push(a.join(' '));
  console.warn = (...a) => logs.push(a.join(' '));
  try {
    return { result: await fn(), logs: logs.join('\n') };
  } finally {
    Object.assign(console, orig);
  }
}

test('Warteliste: ausgetragen bzw. stand nicht drauf – Status im Log, ohne E-Mail und ohne Token', async () => {
  for (const [body, status] of [
    [{ ok: true, removed: true }, 'removed'],
    [{ ok: true, removed: false }, 'not_listed'],
  ]) {
    const { calls, deps } = fakeNet(plain(leave(200, body)));
    const { result: res, logs } = await captureLogs(() => handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), deps));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { deleted: true, files: 0 });
    assert.equal(waitlistCalls(calls).length, 1);
    const line = logs.split('\n').find((l) => l.startsWith('account: Konto gelöscht'));
    assert.ok(line, logs);
    const summary = JSON.parse(line.slice('account: Konto gelöscht '.length));
    assert.equal(summary.waitlist, status);
    assert.equal('waitlist_ref' in summary, false, 'Kennung nur bei failed');
    for (const secret of ['tom@example.de', 'Tom@Example.de', 'user-jwt', USER]) assert.ok(!logs.includes(secret), secret);
  }
});

/** SHA-256 der Adresse klein, erste 16 Hex-Zeichen – so sucht README Abschnitt 18 den Eintrag in der Warteliste */
const TOM_REF = createHash('sha256').update('tom@example.de').digest('hex').slice(0, 16);

test('waitlistRef: 16 Hex-Zeichen SHA-256 der Adresse (klein, ohne Leerzeichen, Domain als Punycode wie in der Warteliste)', async () => {
  assert.equal(await waitlistRef('tom@example.de'), TOM_REF);
  assert.equal(await waitlistRef('  Tom@Example.DE '), TOM_REF);
  assert.match(await waitlistRef('x@y.de'), /^[0-9a-f]{16}$/);
  assert.notEqual(await waitlistRef('tom@example.com'), TOM_REF);
  // Umlaut-Domain: die Warteliste speichert sie als Punycode (normEmail) -> gleicher Hash
  const puny = createHash('sha256').update('anna@xn--mnchen-3ya.de').digest('hex').slice(0, 16);
  assert.equal(await waitlistRef('Anna@München.de'), puny);
});

test('Warteliste: Fehler halten das Löschen nie auf (Server-Fehler, abgelehnt, kein JSON, Zeitüberschreitung)', async () => {
  for (const [wl, label] of [
    [leave(500, { error: 'db_error' }), '500'],
    [leave(502, { error: 'auth_error' }), '502'],
    [leave(401, { error: 'not_signed_in' }), '401'],
    [leave(403, { error: 'email_not_confirmed' }), '403'],
    [leave(410, { error: 'account_required' }), '410 (alte Funktion)'],
    [leave(200, 'kein json'), 'kein JSON'],
    [leave(200, { ok: false }), 'ok:false'],
    [leave(200, null, WAITLIST_API), 'leer'],
    [leave(0, () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); }), 'Zeitüberschreitung'],
    [leave(0, () => { throw new TypeError('fetch failed'); }), 'offline'],
    [null, 'Adresse unbekannt (unerwarteter Aufruf)'],
  ]) {
    const { calls, deps } = fakeNet(plain(wl));
    const { result: res, logs } = await captureLogs(() => handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), deps));
    assert.equal(res.status, 200, label);
    assert.deepEqual(await res.json(), { deleted: true, files: 0 });
    assert.equal(calls.filter((c) => c.url.includes('/auth/v1/admin/users/')).length, 1, `${label}: Konto trotzdem gelöscht`);
    const line = logs.split('\n').find((l) => l.startsWith('account: Konto gelöscht'));
    const summary = JSON.parse(line.slice('account: Konto gelöscht '.length));
    assert.equal(summary.waitlist, 'failed', label);
    // Kennung zum Austragen von Hand: 16 Hex-Zeichen SHA-256 der Adresse (klein) – nie die Adresse
    assert.equal(summary.waitlist_ref, TOM_REF, label);
    assert.ok(!logs.includes('tom@example.de') && !/Tom@Example/i.test(logs) && !logs.includes('user-jwt'), label);
  }
});

test('Warteliste: mit Zeitlimit (AbortSignal), WAITLIST_FUNCTION_URL ersetzt die Adresse, „aus“ schaltet ab', async () => {
  // Das Signal steckt im init (fakeNet merkt sich nur Teile davon) -> fetch zusätzlich mitlesen
  const std = fakeNet(plain(leave()));
  const sent = [];
  const spy = { ...std.deps, fetch: async (url, init = {}) => (sent.push(init), std.deps.fetch(url, init)) };
  assert.equal((await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), spy)).status, 200);
  const wlInit = sent.find((i) => typeof i.body === 'string' && i.body.includes('account_leave'));
  assert.ok(wlInit?.signal instanceof AbortSignal, 'mit Zeitlimit');

  const other = 'https://test.example/functions/v1/waitlist';
  const custom = fakeNet(plain(leave(200, { ok: true, removed: true }, other)), { ...ENV, WAITLIST_FUNCTION_URL: ` ${other} ` });
  assert.equal((await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), custom.deps)).status, 200);
  assert.deepEqual(waitlistCalls(custom.calls).map((c) => c.url), [other]);

  for (const off of ['aus', 'http://unsicher.example/waitlist', 'javascript:alert(1)']) {
    const s = fakeNet(plain(null), { ...ENV, WAITLIST_FUNCTION_URL: off });
    const { result: res, logs } = await captureLogs(() => handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), s.deps));
    assert.equal(res.status, 200, off);
    assert.equal(waitlistCalls(s.calls).length, 0, off);
    assert.equal(s.calls.some((c) => c.url.includes('unsicher.example')), false);
    const line = logs.split('\n').find((l) => l.startsWith('account: Konto gelöscht'));
    assert.equal(JSON.parse(line.slice('account: Konto gelöscht '.length)).waitlist, 'skipped', off);
    assert.equal('waitlist_ref' in JSON.parse(line.slice('account: Konto gelöscht '.length)), false, off);
  }
  // leer = Standard-Adresse
  const empty = fakeNet(plain(leave()), { ...ENV, WAITLIST_FUNCTION_URL: '  ' });
  await handleRequest(post({ mode: 'delete', confirm: 'tom@example.de' }), empty.deps);
  assert.deepEqual(waitlistCalls(empty.calls).map((c) => c.url), [WAITLIST_API]);
});

test('Warteliste: Konto ohne E-Mail-Adresse -> kein Aufruf', async () => {
  const { calls, deps } = fakeNet(plain(null, { id: USER, email: null }));
  const { result: res, logs } = await captureLogs(() => handleRequest(post({ mode: 'delete', confirm: 'LÖSCHEN' }), deps));
  assert.equal(res.status, 200);
  assert.equal(waitlistCalls(calls).length, 0);
  const line = logs.split('\n').find((l) => l.startsWith('account: Konto gelöscht'));
  assert.equal(JSON.parse(line.slice('account: Konto gelöscht '.length)).waitlist, 'skipped');
});

test('purgeFolder: seitenweise löschen, Ordner überspringen, fehlender Speicher = nichts zu tun', async () => {
  const many = Array.from({ length: 1500 }, (_, i) => `f${i}.pdf`);
  const { calls, deps } = fakeNet(storage({ [USER]: many }));
  assert.equal(await purgeFolder(deps, 'receipts', USER), 1500);
  assert.equal(calls.filter((c) => c.method === 'DELETE').length, 2);
  assert.equal(JSON.parse(calls[0].body).prefix, USER);

  const folders = fakeNet([[is('POST', '/object/list/receipts'), [200, [{ name: 'unterordner', id: null }]]]]);
  assert.equal(await purgeFolder(folders.deps, 'receipts', USER), 0);
  assert.equal(folders.calls.some((c) => c.method === 'DELETE'), false);

  const noBucket = fakeNet([[is('POST', '/object/list/receipts'), [400, { error: 'Bucket not found', message: 'Bucket not found' }]]]);
  assert.equal(await purgeFolder(noBucket.deps, 'receipts', USER), 0);
});

test('ungültige Anfragen', async () => {
  assert.equal((await handleRequest(post('kein json'), fakeNet([signedIn]).deps)).status, 400);
  const res = await handleRequest(post({ mode: 'alles' }), fakeNet([signedIn]).deps);
  assert.deepEqual(await res.json(), { error: 'invalid_mode' });
});
