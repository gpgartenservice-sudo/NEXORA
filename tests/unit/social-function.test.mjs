// Unit-Tests für die Server-Funktion "social" (ohne Netz). Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  allowedReturn,
  handleRequest,
  openTokens,
  readState,
  sealTokens,
  signState,
} from '../../supabase/functions/social/index.ts';

const SB = 'https://projekt.supabase.co';
const BASE = `${SB}/functions/v1/social`;
const deps = { env: () => undefined, fetch: () => Promise.reject(new Error('kein Netz im Test')) };
const get = (path) => handleRequest(new Request(`${BASE}${path}`), deps);

// Firmen (Firmen-ID der Hauptfirma = Nutzer-ID)
const CHEF = '11111111-1111-4111-8111-111111111111';
const ZWEITE = '22222222-2222-4222-8222-222222222222';
const FREMD = '33333333-3333-4333-8333-333333333333';
const MITARBEITER = '44444444-4444-4444-8444-444444444444';

test('TikTok-Bestätigungsdatei wird unter der Rückleitungs-Adresse ausgeliefert', async () => {
  const content = 'tiktok-developers-site-verification=8dNMQMbxTA4JNvPNsbsLdmVIDnjddSwV';
  for (const path of ['/callback/tiktok8dNMQMbxTA4JNvPNsbsLdmVIDnjddSwV.txt', '/tiktok8dNMQMbxTA4JNvPNsbsLdmVIDnjddSwV.txt']) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), content, path);
  }
});

test('Andere Dateien bleiben unbekannt', async () => {
  for (const path of ['/callback/tiktokFALSCH.txt', '/toString', '/constructor', '/']) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test('Rückleitung ohne Anmeldedaten zeigt weiter den Hinweis', async () => {
  const res = await get('/callback');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Anmeldung ist abgeschlossen/);
});

test('Rückleitung: Handy-App, eigene Web-Adressen und localhost – sonst nichts', () => {
  const env = (k) => (k === 'SOCIAL_APP_ORIGINS' ? 'https://app.lunaxora.de' : undefined);
  assert.equal(allowedReturn('nexora://social', env), true);
  assert.equal(allowedReturn('nexora://anderes', env), false);
  assert.equal(allowedReturn('nexora://social?x=1', env), false);
  assert.equal(allowedReturn('fremd://social', env), false);
  assert.equal(allowedReturn('https://app.lunaxora.de/social', env), true);
  assert.equal(allowedReturn('https://boese.example/social', env), false);
  assert.equal(allowedReturn('http://localhost:8081/social', env), true);
  assert.equal(allowedReturn(undefined, env), false);
});

test('Rückleitung in die Handy-App trägt Code und Status mit', async () => {
  const secret = 'test-geheimnis';
  const env = (k) => ({ TIKTOK_CLIENT_KEY: 'key', TIKTOK_CLIENT_SECRET: secret })[k];
  const state = await signState({ u: 'nutzer-1', c: CHEF, p: 'tiktok', n: 'abc', t: Date.now(), r: 'nexora://social' }, secret);
  const res = await handleRequest(
    new Request(`${BASE}/callback?code=CODE123&state=${encodeURIComponent(state)}`),
    { ...deps, env },
  );
  assert.equal(res.status, 302);
  const back = new URL(res.headers.get('Location'));
  assert.equal(`${back.protocol}//${back.host}`, 'nexora://social');
  assert.equal(back.searchParams.get('social_platform'), 'tiktok');
  assert.equal(back.searchParams.get('social_code'), 'CODE123');
  assert.equal(back.searchParams.get('social_state'), state);
});

// ---------------------------------------------------------------------------
// Verbindungen pro Firma: nachgebaute Datenbank (PostgREST) und TikTok
// ---------------------------------------------------------------------------
const SECRET = 'tiktok-geheimnis';
const ENV = {
  SUPABASE_URL: SB,
  TIKTOK_CLIENT_KEY: 'tt-key',
  TIKTOK_CLIENT_SECRET: SECRET,
  INSTAGRAM_APP_ID: 'ig-id',
  INSTAGRAM_APP_SECRET: 'ig-geheimnis',
};
const env = (k) => ENV[k];
const NOW = Date.parse('2026-12-08T10:00:00Z');
const TT = 'https://open.tiktokapis.com';
const secretFor = () => SECRET;

/** Antwort mit JSON */
const reply = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** TikTok: Code einlösen, Profil, Videos, Zurückziehen */
function tiktok(url) {
  if (url === `${TT}/v2/oauth/token/`)
    return reply(200, {
      access_token: 'act.neu',
      refresh_token: 'rft.neu',
      expires_in: 86400,
      refresh_expires_in: 31536000,
      open_id: 'open-1',
    });
  if (url.startsWith(`${TT}/v2/user/info/`))
    return reply(200, {
      data: {
        user: {
          open_id: 'open-1',
          username: 'gartenprofi',
          display_name: 'Garten Profi',
          follower_count: 120,
          following_count: 3,
          likes_count: 900,
          video_count: 1,
        },
      },
      error: { code: 'ok', message: '' },
    });
  if (url.startsWith(`${TT}/v2/video/list/`))
    return reply(200, {
      data: { videos: [{ id: 'v1', title: 'Hecke schneiden', create_time: 1764000000, view_count: 500, like_count: 20 }], has_more: false },
      error: { code: 'ok', message: '' },
    });
  if (url === `${TT}/v2/oauth/revoke/`) return reply(200, {});
  return reply(404, { error: { code: 'unbekannt' } });
}

/**
 * Nachgebaute Gegenseite. Die Datenbank fällt wie nexora_workspace() still auf die Standard-Firma
 * zurück, wenn die Kopfzeile fehlt oder die Firma nicht zugänglich ist. Ohne Row Level Security –
 * so zeigt sich, ob die Funktion selbst nach Firma filtert.
 * may: true/false, 'missing' (alte Datenbank ohne Team-Skript) oder 'error'
 * shared: true/false, 'missing' (Skript 20261222090000 noch nicht ausgeführt) oder 'error'
 * guard(method, table): true = Trigger nexora_guard_write lehnt ab (PT403)
 * fail(method, table): eigene Fehlerantwort der Datenbank (z. B. Row Level Security 42501), sonst undefined
 * revoke: eigene Antwort von TikTok auf das Zurückziehen (Standard: 200 {})
 */
function fakeWorld({
  userId = CHEF,
  companies = [CHEF, ZWEITE],
  defaultCompany,
  may = true,
  shared = false,
  accounts = [],
  guard,
  fail,
  revoke,
} = {}) {
  const db = { accounts: accounts.map((a) => ({ ...a })), stats: [], videos: [] };
  const calls = [];
  let next = 1;
  const workspace = (h) => {
    const id = h.get('x-lunaxora-company')?.toLowerCase();
    return id && companies.includes(id) ? id : (defaultCompany ?? userId);
  };
  const fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body || 'null') : init.body;
    const h = new Headers(init.headers ?? {});
    calls.push({ url, method, body, company: h.get('x-lunaxora-company'), auth: h.get('Authorization') });
    if (url === `${SB}/auth/v1/user`) return reply(200, { id: userId });
    if (revoke && url === `${TT}/v2/oauth/revoke/`) return revoke();
    if (url.startsWith(TT)) return tiktok(url);
    if (!url.startsWith(`${SB}/rest/v1/`)) return reply(404, { error: 'unbekannt', url });

    const u = new URL(url);
    const table = u.pathname.replace('/rest/v1/', '');
    const params = [...u.searchParams].filter(([k]) => k !== 'select' && k !== 'on_conflict');
    const matches = (row) => params.every(([k, v]) => !v.startsWith('eq.') || String(row[k]) === v.slice(3));
    const pick = (row) => {
      const select = u.searchParams.get('select');
      return select ? Object.fromEntries(select.split(',').filter((c) => c in row).map((c) => [c, row[c]])) : { ...row };
    };

    if (table === 'rpc/nexora_workspace') return reply(200, workspace(h));
    if (table === 'rpc/nexora_may' || table === 'rpc/social_account_shared') {
      const value = table === 'rpc/nexora_may' ? may : shared;
      if (value === 'missing') return reply(404, { code: 'PGRST202', message: `Could not find the function public.${table.slice(4)}` });
      if (value === 'error') return reply(500, { code: 'XX000', message: 'kaputt' });
      return reply(200, value);
    }
    if (guard?.(method, table)) return reply(403, { code: 'PT403', message: 'role_forbidden:social', details: null, hint: null });
    const failed = fail?.(method, table);
    if (failed) return failed;

    if (table === 'social_accounts') {
      if (method === 'GET') return reply(200, db.accounts.filter(matches).map(pick));
      if (method === 'POST') {
        // Standardwert der alten Datenbank: auth.uid()
        const row = { user_id: userId, ...body };
        const i = db.accounts.findIndex((a) => a.user_id === row.user_id && a.platform === row.platform);
        if (i >= 0) db.accounts[i] = { ...db.accounts[i], ...row };
        else db.accounts.push({ id: `konto-${next++}`, ...row });
        return reply(201, [pick(db.accounts[i >= 0 ? i : db.accounts.length - 1])]);
      }
      if (method === 'PATCH') {
        const rows = db.accounts.filter(matches);
        for (const row of rows) Object.assign(row, body);
        return reply(200, rows.map(pick));
      }
      if (method === 'DELETE') {
        db.accounts = db.accounts.filter((a) => !matches(a));
        return reply(204);
      }
    }
    if (table === 'social_account_stats' && method === 'POST') {
      db.stats.push(body);
      return reply(201);
    }
    if (table === 'social_videos' && method === 'POST') {
      db.videos.push(...body);
      return reply(201);
    }
    return reply(404, { code: 'PGRST205', message: `unbekannt: ${method} ${table}` });
  };
  return {
    db,
    calls,
    fetch,
    rest: () => calls.filter((c) => c.url.startsWith(`${SB}/rest/v1/`)),
    tiktok: () => calls.filter((c) => c.url.startsWith(TT)),
  };
}

const post = (w, body, company) =>
  handleRequest(
    new Request(BASE, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt',
        apikey: 'anon',
        'Content-Type': 'application/json',
        ...(company ? { 'x-lunaxora-company': company } : {}),
      },
      body: JSON.stringify(body),
    }),
    { env, fetch: w.fetch, now: () => NOW },
  );

/** Zugang, mit dem ein verbundenes Konto einer Firma bei TikTok fragt */
const accessOf = (company) => `act.${company.slice(0, 4)}`;

/** Verbundenes TikTok-Konto einer Firma (Token mit AAD „<Firma>:tiktok“) */
async function connected(company, extra = {}) {
  const tokens = { access_token: accessOf(company), refresh_token: 'rft.alt', expires_at: NOW + 86400000, refresh_expires_at: NOW + 300 * 86400000 };
  return {
    id: `konto-${company.slice(0, 4)}`,
    user_id: company,
    platform: 'tiktok',
    external_id: 'open-1',
    username: 'gartenprofi',
    status: 'ok',
    token_data: await sealTokens(tokens, SECRET, `${company}:tiktok`),
    ...extra,
  };
}

const stateFor = (payload) => signState({ u: CHEF, p: 'tiktok', n: 'n', t: NOW, ...payload }, SECRET);

test('Start: Status trägt die Firma aus nexora_workspace, die Kopfzeile geht an jede Datenbank-Anfrage', async () => {
  const w = fakeWorld();
  const res = await post(w, { action: 'start', platform: 'tiktok', return_to: 'nexora://social' }, ZWEITE);
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.equal(out.company, ZWEITE);
  assert.ok(out.url.startsWith('https://www.tiktok.com/v2/auth/authorize/'));
  const payload = await readState(out.state, secretFor, NOW);
  assert.equal(payload.u, CHEF);
  assert.equal(payload.c, ZWEITE);
  assert.equal(payload.p, 'tiktok');
  assert.equal(payload.r, 'nexora://social');
  // Recht „bearbeiten“ für Social Media geprüft, Firma aus der Datenbank
  const may = w.rest().find((c) => c.url.endsWith('/rpc/nexora_may'));
  assert.deepEqual(may.body, { p_area: 'social', p_level: 'write' });
  assert.ok(w.rest().some((c) => c.url.endsWith('/rpc/nexora_workspace')));
  for (const c of w.rest()) assert.equal(c.company, ZWEITE, c.url);

  // ohne Kopfzeile: Standard-Firma; eine ungültige Kopfzeile wird nicht weitergereicht
  for (const header of [undefined, 'keine-uuid']) {
    const v = fakeWorld();
    const r = await (await post(v, { action: 'start', platform: 'instagram' }, header)).json();
    assert.equal((await readState(r.state, () => ENV.INSTAGRAM_APP_SECRET, NOW)).c, CHEF);
    for (const c of v.rest()) assert.equal(c.company, null, c.url);
  }
});

test('Start: Anmeldeseite lässt das Konto jedes Mal selbst aussuchen (kein stilles Weiterleiten)', async () => {
  const tt = new URL((await (await post(fakeWorld(), { action: 'start', platform: 'tiktok' })).json()).url);
  assert.equal(tt.origin + tt.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  // „When set to 1, always displays the authorization page“ (Login Kit for Web)
  assert.equal(tt.searchParams.get('disable_auto_auth'), '1');
  assert.equal(tt.searchParams.get('client_key'), ENV.TIKTOK_CLIENT_KEY);
  assert.equal(tt.searchParams.get('redirect_uri'), `${SB}/functions/v1/social/callback`);
  assert.ok(tt.searchParams.get('state'));

  const ig = new URL((await (await post(fakeWorld(), { action: 'start', platform: 'instagram' })).json()).url);
  assert.equal(ig.origin + ig.pathname, 'https://www.instagram.com/oauth/authorize');
  // Business Login: force_reauth=true verlangt die Anmeldung auch bei bestehender Instagram-Sitzung
  assert.equal(ig.searchParams.get('force_reauth'), 'true');
  assert.equal(ig.searchParams.get('enable_fb_login'), 'false');
  // das veraltete force_authentication nicht mehr (dokumentiert sind nur true/false)
  assert.equal(ig.searchParams.get('force_authentication'), null);
  assert.equal(ig.searchParams.get('client_id'), ENV.INSTAGRAM_APP_ID);
  assert.equal(ig.searchParams.get('response_type'), 'code');
});

test('Start ohne Recht „bearbeiten“: 403 role_forbidden, kein Status', async () => {
  const w = fakeWorld({ may: false });
  const res = await post(w, { action: 'start', platform: 'tiktok' });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'role_forbidden', area: 'social' });
  // Fehler bei der Rechteprüfung: lieber abbrechen
  const broken = await post(fakeWorld({ may: 'error' }), { action: 'start', platform: 'tiktok' });
  assert.equal(broken.status, 502);
  assert.equal((await broken.json()).error, 'role_check_error');
});

test('Abschluss gilt für die Firma aus dem Status, auch wenn die App inzwischen eine andere offen hat', async () => {
  const w = fakeWorld();
  const state = await stateFor({ c: ZWEITE });
  const res = await post(w, { action: 'finish', platform: 'tiktok', code: 'CODE', state }, CHEF);
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.equal(out.company, ZWEITE);
  assert.equal(out.videos, 1);
  assert.equal(out.warning, undefined);
  assert.equal(out.account.username, 'gartenprofi');
  assert.equal(out.account.token_data, undefined);
  // jede Datenbank-Anfrage mit der Firma aus dem Status – nie mit der aus der Anfrage
  assert.ok(w.rest().length >= 5);
  for (const c of w.rest()) assert.equal(c.company, ZWEITE, c.url);
  const upsert = w.rest().find((c) => c.method === 'POST' && c.url.includes('/social_accounts?'));
  assert.equal(upsert.body.user_id, ZWEITE);
  assert.match(upsert.url, /on_conflict=user_id,platform/);
  assert.match(upsert.url, /select=[^&]*user_id/);
  // gespeichert in der Firma, Token an die Firma gebunden
  assert.equal(w.db.accounts.length, 1);
  const row = w.db.accounts[0];
  assert.equal(row.user_id, ZWEITE);
  assert.ok(!row.token_data.includes('act.neu'));
  assert.equal((await openTokens(row.token_data, SECRET, `${ZWEITE}:tiktok`)).access_token, 'act.neu');
  assert.equal(await openTokens(row.token_data, SECRET, `${CHEF}:tiktok`), null);
  // Zahlen und Videos tragen die Firma
  assert.deepEqual(w.db.stats.map((s) => [s.user_id, s.account_id, s.followers]), [[ZWEITE, row.id, 120]]);
  assert.deepEqual(w.db.videos.map((v) => [v.user_id, v.account_id, v.external_id]), [[ZWEITE, row.id, 'v1']]);
});

test('Abschluss für eine Firma ohne Zugriff: 403 company_forbidden, der Code wird nicht eingelöst', async () => {
  const w = fakeWorld();
  const state = await stateFor({ c: FREMD });
  const res = await post(w, { action: 'finish', platform: 'tiktok', code: 'CODE', state }, FREMD);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'company_forbidden');
  assert.equal(w.tiktok().length, 0);
  assert.ok(!w.rest().some((c) => c.url.includes('/social_accounts')));
});

test('Abschluss ohne Recht „bearbeiten“: 403 role_forbidden, der Code wird nicht eingelöst', async () => {
  const w = fakeWorld({ may: false });
  const state = await stateFor({ c: CHEF });
  const res = await post(w, { action: 'finish', platform: 'tiktok', code: 'CODE', state }, CHEF);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'role_forbidden');
  assert.equal(w.tiktok().length, 0);
  assert.ok(!w.rest().some((c) => c.url.includes('/social_accounts')));
});

test('Alter Status ohne Firma wird abgelehnt – kein Einlösen, keine Rückleitung', async () => {
  const old = await signState({ u: CHEF, p: 'tiktok', n: 'n', t: NOW, r: 'nexora://social' }, SECRET);
  assert.equal(await readState(old, secretFor, NOW), null);
  assert.equal(await readState(await stateFor({ c: 'keine-uuid' }), secretFor, NOW), null);
  assert.equal((await readState(await stateFor({ c: CHEF }), secretFor, NOW)).c, CHEF);

  const w = fakeWorld();
  const res = await post(w, { action: 'finish', platform: 'tiktok', code: 'CODE', state: old });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_state');
  assert.equal(w.tiktok().length, 0);

  const back = await handleRequest(new Request(`${BASE}/callback?code=C&state=${encodeURIComponent(old)}`), {
    env,
    fetch: w.fetch,
    now: () => NOW,
  });
  assert.equal(back.status, 200);
  // Status eines anderen Nutzers bleibt ungültig
  const other = await signState({ u: MITARBEITER, c: CHEF, p: 'tiktok', n: 'n', t: NOW }, SECRET);
  assert.equal((await post(w, { action: 'finish', platform: 'tiktok', code: 'CODE', state: other })).status, 400);
  assert.equal(w.tiktok().length, 0);
});

test('Aktualisieren: nur Konten der offenen Firma, Kopfzeile und Firma in jeder Zeile', async () => {
  const w = fakeWorld({ accounts: [await connected(ZWEITE), await connected(CHEF)] });
  const res = await post(w, { action: 'sync' }, ZWEITE);
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.equal(out.company, ZWEITE);
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0].error, undefined);
  assert.equal(out.results[0].videos, 1);
  assert.equal(out.results[0].account.token_data, undefined);
  const select = w.rest().find((c) => c.method === 'GET' && c.url.includes('/social_accounts?'));
  assert.match(select.url, new RegExp(`user_id=eq\\.${ZWEITE}`));
  assert.match(select.url, /select=[^&]*user_id/);
  for (const c of w.rest()) assert.equal(c.company, ZWEITE, c.url);
  // Zugang der Firma benutzt, die Hauptfirma bleibt unberührt
  assert.equal(w.tiktok().find((c) => c.url.includes('/v2/user/info/')).auth, `Bearer ${accessOf(ZWEITE)}`);
  assert.equal(w.db.accounts.find((a) => a.user_id === ZWEITE).followers, 120);
  assert.equal(w.db.accounts.find((a) => a.user_id === CHEF).followers, undefined);
  assert.deepEqual(w.db.stats.map((s) => s.user_id), [ZWEITE]);
  assert.deepEqual(w.db.videos.map((v) => v.user_id), [ZWEITE]);
});

test('Mitglied im Team: Token der Firma lässt sich öffnen, obwohl die Nutzer-ID anders ist', async () => {
  const w = fakeWorld({ userId: MITARBEITER, companies: [ZWEITE], defaultCompany: ZWEITE, accounts: [await connected(ZWEITE)] });
  const out = await (await post(w, { action: 'sync', platform: 'tiktok' })).json();
  assert.equal(out.company, ZWEITE);
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0].error, undefined);
  assert.equal(w.tiktok().find((c) => c.url.includes('/v2/user/info/')).auth, `Bearer ${accessOf(ZWEITE)}`);
  const account = w.db.accounts[0];
  assert.equal(account.status, 'ok');
  assert.equal(account.last_error, null);
  assert.ok(account.last_synced_at);
});

test('Aktualisieren ohne Recht „bearbeiten“: 403, TikTok wird nicht gefragt', async () => {
  const w = fakeWorld({ may: false, accounts: [await connected(CHEF)] });
  const res = await post(w, { action: 'sync' });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'role_forbidden');
  assert.equal(w.tiktok().length, 0);
  assert.ok(!w.rest().some((c) => c.url.includes('/social_accounts')));
});

test('Trennen: nur in der offenen Firma, Zugang bei TikTok zurückziehen', async () => {
  const w = fakeWorld({ accounts: [await connected(ZWEITE), await connected(CHEF)] });
  const res = await post(w, { action: 'disconnect', platform: 'tiktok' }, ZWEITE);
  assert.equal(res.status, 200);
  // revoked: TikTok hat das Zurückziehen bestätigt
  assert.deepEqual(await res.json(), { ok: true, company: ZWEITE, revoked: true });
  const select = w.rest().find((c) => c.method === 'GET' && c.url.includes('/social_accounts?'));
  assert.match(select.url, new RegExp(`user_id=eq\\.${ZWEITE}`));
  const del = w.rest().find((c) => c.method === 'DELETE');
  assert.match(del.url, new RegExp(`[?&]id=eq\\.konto-${ZWEITE.slice(0, 4)}`));
  assert.match(del.url, new RegExp(`user_id=eq\\.${ZWEITE}`));
  for (const c of w.rest()) assert.equal(c.company, ZWEITE, c.url);
  // vorher gefragt, ob dasselbe Konto noch woanders verbunden ist
  const shared = w.rest().find((c) => c.url.endsWith('/rpc/social_account_shared'));
  assert.deepEqual(shared.body, { p_account: `konto-${ZWEITE.slice(0, 4)}` });
  const revoke = w.tiktok().filter((c) => c.url === `${TT}/v2/oauth/revoke/`);
  assert.equal(revoke.length, 1);
  assert.equal(new URLSearchParams(revoke[0].body).get('token'), accessOf(ZWEITE));
  assert.deepEqual(w.db.accounts.map((a) => a.user_id), [CHEF]);
  // nichts verbunden: trotzdem ok, nichts gelöscht
  const empty = fakeWorld({ accounts: [await connected(CHEF)] });
  const none = await post(empty, { action: 'disconnect', platform: 'tiktok' }, ZWEITE);
  assert.equal(none.status, 200);
  assert.deepEqual(await none.json(), { ok: true, company: ZWEITE, revoked: false });
  assert.equal(empty.db.accounts.length, 1);
  assert.ok(!empty.rest().some((c) => c.method === 'DELETE'));
});

test('Trennen ohne Recht „bearbeiten“: nichts zurückziehen, nichts löschen', async () => {
  const w = fakeWorld({ may: false, accounts: [await connected(CHEF)] });
  const res = await post(w, { action: 'disconnect', platform: 'tiktok' });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'role_forbidden');
  assert.equal(w.tiktok().length, 0);
  assert.ok(!w.rest().some((c) => c.method === 'DELETE'));
  assert.equal(w.db.accounts.length, 1);
});

test('Trennen: dasselbe TikTok-Konto ist noch in einer anderen Firma verbunden – bei TikTok nicht zurückziehen', async () => {
  const w = fakeWorld({ shared: true, accounts: [await connected(ZWEITE), await connected(CHEF)] });
  const res = await post(w, { action: 'disconnect', platform: 'tiktok' }, ZWEITE);
  assert.equal(res.status, 200);
  // nicht zurückgezogen – die App sagt dann nicht „bei TikTok zurückgezogen“
  assert.equal((await res.json()).revoked, false);
  assert.equal(w.tiktok().length, 0);
  assert.deepEqual(w.db.accounts.map((a) => a.user_id), [CHEF]);
});

test('Alte Datenbank (ohne social_account_shared und Team-Skript): Trennen wie bisher mit Zurückziehen', async () => {
  for (const shared of ['missing', 'error']) {
    const w = fakeWorld({ may: 'missing', shared, accounts: [await connected(CHEF)] });
    const res = await post(w, { action: 'disconnect', platform: 'tiktok' });
    assert.equal(res.status, 200, shared);
    assert.equal((await res.json()).revoked, true, shared);
    assert.equal(w.tiktok().filter((c) => c.url === `${TT}/v2/oauth/revoke/`).length, 1, shared);
    assert.equal(w.db.accounts.length, 0, shared);
  }
  // Instagram: nichts zurückzuziehen, die Prüfung entfällt
  const ig = fakeWorld({ accounts: [{ ...(await connected(CHEF)), platform: 'instagram' }] });
  const igRes = await post(ig, { action: 'disconnect', platform: 'instagram' });
  assert.equal(igRes.status, 200);
  assert.equal((await igRes.json()).revoked, false);
  assert.ok(!ig.rest().some((c) => c.url.endsWith('/rpc/social_account_shared')));
  assert.equal(ig.db.accounts.length, 0);
});

test('Alte Datenbank: Hauptfirma verbindet wie bisher (Firma = Nutzer-ID, gleiches AAD)', async () => {
  const w = fakeWorld({ may: 'missing' });
  const state = await stateFor({ c: CHEF });
  const res = await post(w, { action: 'finish', platform: 'tiktok', code: 'CODE', state });
  assert.equal(res.status, 200);
  const row = w.db.accounts[0];
  assert.equal(row.user_id, CHEF);
  // genau das bisherige Format „<Nutzer-ID>:<Plattform>“
  assert.equal((await openTokens(row.token_data, SECRET, `${CHEF}:tiktok`)).access_token, 'act.neu');
});

test('Schreibschutz der Datenbank (PT403) wird zu 403 role_forbidden', async () => {
  const w = fakeWorld({ guard: (method, table) => method === 'POST' && table === 'social_accounts' });
  const state = await stateFor({ c: CHEF });
  const res = await post(w, { action: 'finish', platform: 'tiktok', code: 'CODE', state });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'role_forbidden', area: 'social' });

  const s = fakeWorld({ accounts: [await connected(CHEF)], guard: (method) => method === 'PATCH' });
  const synced = await post(s, { action: 'sync' });
  assert.equal(synced.status, 403);
  assert.equal((await synced.json()).error, 'role_forbidden');
});

test('Kein Zugriff (mehr) auf die Firma der Kopfzeile: Start, Aktualisieren und Trennen mit 403 company_forbidden', async () => {
  for (const body of [{ action: 'start', platform: 'tiktok' }, { action: 'sync' }, { action: 'disconnect', platform: 'tiktok' }]) {
    // FREMD ist nicht (mehr) zugänglich – nexora_workspace() nähme still die Hauptfirma
    const w = fakeWorld({ accounts: [await connected(CHEF)] });
    const res = await post(w, body, FREMD);
    assert.equal(res.status, 403, body.action);
    assert.deepEqual(await res.json(), { error: 'company_forbidden' }, body.action);
    // weder TikTok noch die Tabellen gefragt, auch kein Recht in der falschen Firma geprüft
    assert.equal(w.tiktok().length, 0, body.action);
    assert.ok(!w.rest().some((c) => !c.url.includes('/rpc/')), body.action);
    assert.ok(!w.rest().some((c) => c.url.endsWith('/rpc/nexora_may')), body.action);
    for (const c of w.rest()) assert.equal(c.company, FREMD, body.action);
    assert.equal(w.db.accounts.length, 1, body.action);
    assert.equal(w.db.accounts[0].followers, undefined, body.action);
  }
  // auch ohne Recht „bearbeiten“: erst die Firma, dann das Recht
  const r = await post(fakeWorld({ may: false }), { action: 'sync' }, FREMD);
  assert.equal((await r.json()).error, 'company_forbidden');
  // Status bleibt ohne Datenbank-Abfrage erreichbar
  assert.equal((await post(fakeWorld(), { action: 'status' }, FREMD)).status, 200);
});

test('Kontolöschung: Trennen mit der Kopfzeile einer EIGENEN Firma klappt wie bisher (auch in Großbuchstaben)', async () => {
  // so ruft die Funktion "account" auf: Anmeldung des Nutzers, Kopfzeile = eigene Firma, einmal je Firma
  for (const header of [ZWEITE, ZWEITE.toUpperCase()]) {
    const w = fakeWorld({ accounts: [await connected(ZWEITE), await connected(CHEF)] });
    const res = await post(w, { action: 'disconnect', platform: 'tiktok' }, header);
    const out = await res.json();
    assert.equal(res.status, 200, header);
    assert.equal(out.company, ZWEITE, header);
    assert.equal(out.revoked, true, header);
    assert.deepEqual(w.db.accounts.map((a) => a.user_id), [CHEF], header);
  }
  // die Hauptfirma (Firmen-ID = Nutzer-ID) ebenso
  const main = fakeWorld({ accounts: [await connected(ZWEITE), await connected(CHEF)] });
  assert.equal((await post(main, { action: 'disconnect', platform: 'tiktok' }, CHEF)).status, 200);
  assert.deepEqual(main.db.accounts.map((a) => a.user_id), [ZWEITE]);
});

test('Trennen: revoked nur, wenn TikTok das Zurückziehen bestätigt', async () => {
  const cases = [
    ['Fehlerstatus', () => reply(500, { error: 'server_error' })],
    ['Fehler mit Status 200', () => reply(200, { error: 'invalid_request', error_description: 'token' })],
    ['keine Antwort', () => Promise.reject(new Error('Netz weg'))],
  ];
  for (const [name, revoke] of cases) {
    const w = fakeWorld({ revoke, accounts: [await connected(CHEF)] });
    const res = await post(w, { action: 'disconnect', platform: 'tiktok' });
    assert.equal(res.status, 200, name);
    assert.equal((await res.json()).revoked, false, name);
    // getrennt wird trotzdem
    assert.equal(w.db.accounts.length, 0, name);
  }
  // Zugang nicht lesbar (falsche Firma im AAD): nichts zurückzuziehen
  const broken = await connected(CHEF, { token_data: (await connected(ZWEITE)).token_data });
  const w = fakeWorld({ accounts: [broken] });
  const res = await post(w, { action: 'disconnect', platform: 'tiktok' });
  assert.equal((await res.json()).revoked, false);
  assert.equal(w.tiktok().length, 0);
  assert.equal(w.db.accounts.length, 0);
  // TikTok-Antwort im Format der API (error.code = ok) zählt als bestätigt
  const ok = fakeWorld({ revoke: () => reply(200, { error: { code: 'ok', message: '' } }), accounts: [await connected(CHEF)] });
  assert.equal((await (await post(ok, { action: 'disconnect', platform: 'tiktok' })).json()).revoked, true);
});

test('Nur der Schreibschutz (role_forbidden) wird 403 role_forbidden – Row Level Security und andere Fehler nicht', async () => {
  const cases = [
    ['Row Level Security', () => reply(403, { code: '42501', message: 'new row violates row-level security policy for table "social_accounts"' })],
    ['Rechte der Tabelle', () => reply(403, { code: '42501', message: 'permission denied for table social_accounts' })],
    ['anderer PT403-Fehler', () => reply(403, { code: 'PT403', message: 'business_required' })],
  ];
  for (const [name, answer] of cases) {
    const w = fakeWorld({ accounts: [await connected(CHEF)], fail: (method, table) => (method === 'PATCH' && table === 'social_accounts' ? answer() : undefined) });
    const res = await post(w, { action: 'sync' });
    const out = await res.json();
    assert.equal(res.status, 500, name);
    assert.equal(out.error, 'db_error', name);
    assert.notEqual(out.error, 'role_forbidden', name);
  }
  // Schreibschutz ohne Meldung, nur mit Code: weiterhin role_forbidden
  const bare = fakeWorld({ accounts: [await connected(CHEF)], fail: (method) => (method === 'PATCH' ? reply(403, { code: 'PT403' }) : undefined) });
  const res = await post(bare, { action: 'sync' });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'role_forbidden', area: 'social' });
});
