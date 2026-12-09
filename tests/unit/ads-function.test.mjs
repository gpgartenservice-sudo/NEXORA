// Unit-Tests für die Server-Funktion "ads" (Google Ads, Bereich Werbung) – ohne Netz. Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  adsError,
  allowedReturn,
  dayIn,
  daysBefore,
  handleRequest,
  openTokens,
  readState,
  sealTokens,
  signState,
  toRows,
} from '../../supabase/functions/ads/index.ts';

const SB = 'https://projekt.supabase.co';
const BASE = `${SB}/functions/v1/ads`;
const SECRET = 'google-geheimnis';
const ENV = {
  SUPABASE_URL: SB,
  GOOGLE_ADS_CLIENT_ID: 'client-id.apps.googleusercontent.com',
  GOOGLE_ADS_CLIENT_SECRET: SECRET,
};
const env = (extra = {}) => (k) => ({ ...ENV, ...extra })[k];
const NOW = Date.parse('2026-12-04T10:00:00Z');

/** Inhaber: seine Hauptfirma hat dieselbe ID wie er selbst */
const CHEF = '0b6f3c1e-1111-4a5b-8c9d-000000000001';
/** zweite Firma des Inhabers */
const FIRMA2 = '0b6f3c1e-2222-4a5b-8c9d-000000000002';
/** Firma, auf die der Nutzer keinen Zugriff hat */
const FREMD = '0b6f3c1e-9999-4a5b-8c9d-000000000009';
/** Mitarbeiter im Team des Inhabers (eigene Nutzer-ID ≠ Firma) */
const MITARBEITER = '0b6f3c1e-3333-4a5b-8c9d-000000000003';

/** Antwort mit JSON */
const reply = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Nachgebaute Gegenseite: Supabase (Nutzer, Firmen, Rechte, Tabellen im Speicher) und Google.
 * - companies: Firmen, auf die der Nutzer Zugriff hat; die erste ist die Standard-Firma
 *   (nexora_workspace nimmt sie still, wenn die Kopfzeile fehlt oder nicht passt).
 * - write: Recht „Social Media: bearbeiten“ – true/false, Funktion (firma) => …, 'missing' (Team-Skript fehlt) oder 'error'
 * - shared: Antwort von ads_account_shared – true/false oder 'missing' (Skript noch nicht eingespielt)
 * - guard: die Datenbank lehnt jedes Schreiben ab (nexora_guard_write, PT403)
 * Tabellen zeigen nur Zeilen der offenen Firma (Row Level Security). Alle Aufrufe landen in calls.
 */
function fakeWorld(
  google,
  { email = 'chef@firma.de', user = CHEF, companies = [CHEF, FIRMA2], write = true, shared = false, guard = false, accounts = [] } = {},
) {
  const db = {
    accounts: accounts.map((a) => ({ ...a })),
    campaigns: [],
    stats: [],
    /** die (erste) Verbindung – für Tests mit nur einer Firma */
    get account() {
      return this.accounts[0] ?? null;
    },
  };
  const calls = [];
  const workspace = (headers) => {
    const h = headers['x-lunaxora-company'];
    return h && companies.includes(h) ? h : companies[0];
  };
  const fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const headers = init.headers ?? {};
    const body = typeof init.body === 'string' ? JSON.parse(init.body || 'null') : init.body;
    calls.push({ url, method, body, headers });
    if (url === `${SB}/auth/v1/user`) return reply(200, { id: user, email });
    if (url.startsWith(`${SB}/rest/v1/`)) {
      const ws = workspace(headers);
      const u = new URL(url);
      const eq = (k) => u.searchParams.get(k)?.replace(/^eq\./, '');
      const table = u.pathname.replace('/rest/v1/', '');
      if (table === 'rpc/nexora_workspace') return reply(200, ws);
      if (table === 'rpc/nexora_may') {
        const ok = typeof write === 'function' ? write(ws, body) : write;
        if (ok === 'missing') return reply(404, { code: 'PGRST202', message: 'Could not find the function' });
        if (ok === 'error') return reply(500, { code: 'XX000', message: 'kaputt' });
        return reply(200, ok);
      }
      if (table === 'rpc/ads_account_shared') {
        return shared === 'missing' ? reply(404, { code: 'PGRST202', message: 'Could not find the function' }) : reply(200, shared);
      }
      if (guard && method !== 'GET') return reply(403, { code: 'PT403', message: 'role_forbidden:social' });
      if (table === 'ads_accounts') {
        // Row Level Security: nur die offene Firma
        const hit = db.accounts.filter(
          (a) =>
            a.user_id === ws &&
            (!eq('id') || a.id === eq('id')) &&
            (!eq('user_id') || a.user_id === eq('user_id')) &&
            (!eq('provider') || a.provider === eq('provider')),
        );
        if (method === 'GET') return reply(200, hit.map((a) => ({ ...a })));
        if (method === 'POST') {
          // Standardwert der Spalte user_id: nexora_workspace()
          const row = { user_id: ws, ...body };
          if (row.user_id !== ws) return reply(403, { code: '42501', message: 'new row violates row-level security policy' });
          let a = db.accounts.find((x) => x.user_id === row.user_id && x.provider === row.provider);
          if (!a) {
            a = { id: `konto-${db.accounts.length + 1}`, customer_id: null, login_customer_id: null, time_zone: null };
            db.accounts.push(a);
          }
          Object.assign(a, row);
          return reply(201, [{ ...a }]);
        }
        if (method === 'PATCH') {
          for (const a of hit) Object.assign(a, body);
          return reply(200, hit.map((a) => ({ ...a })));
        }
        if (method === 'DELETE') {
          const gone = new Set(hit.map((a) => a.id));
          db.accounts = db.accounts.filter((a) => !gone.has(a.id));
          db.campaigns = db.campaigns.filter((c) => !gone.has(c.account_id));
          db.stats = db.stats.filter((c) => !gone.has(c.account_id));
          return reply(204);
        }
      }
      if (table === 'ads_campaigns' || table === 'ads_campaign_stats') {
        const list = table === 'ads_campaigns' ? 'campaigns' : 'stats';
        if (method === 'DELETE') {
          const from = u.searchParams.get('day')?.replace(/^gte\./, '');
          db[list] = db[list].filter((r) => r.account_id !== eq('account_id') || (from && r.day < from));
        }
        if (method === 'POST') db[list].push(...body.map((r) => ({ user_id: ws, ...r })));
        return reply(method === 'POST' ? 201 : 204);
      }
      return reply(404, { code: 'PGRST205', message: `unbekannt: ${table}` });
    }
    return google(url, init, body);
  };
  /** Aufrufe an die Datenbank (Tabellen und rpc) */
  const rest = () => calls.filter((c) => c.url.startsWith(`${SB}/rest/v1/`));
  /** Aufrufe an Google */
  const googleCalls = () => calls.filter((c) => !c.url.startsWith(SB));
  return { db, calls, rest, googleCalls, fetch };
}

const post = (deps, body, company) =>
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
    { now: () => NOW, ...deps },
  );

/** Status wie von "start" (Firma c) */
const stateFor = (c = CHEF, extra = {}) => signState({ u: CHEF, c, n: 'n', t: NOW, ...extra }, SECRET);

/** Google: Token, Kontenliste, Abfragen (GAQL) */
function googleWith({ accessible = ['customers/1234567890'], customers = {}, clients = [], campaigns = [], stats = [], failSearch } = {}) {
  return async (url, init, body) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      const p = new URLSearchParams(init.body);
      if (p.get('grant_type') === 'refresh_token') return reply(400, { error: 'invalid_grant' });
      return reply(200, { access_token: 'ya29.zugang', expires_in: 3599, refresh_token: '1//dauer', scope: 'https://www.googleapis.com/auth/adwords' });
    }
    if (url === 'https://oauth2.googleapis.com/revoke') return reply(200, {});
    if (url.endsWith('/customers:listAccessibleCustomers')) return reply(200, { resourceNames: accessible });
    const m = url.match(/\/v26\/customers\/(\d+)\/googleAds:search$/);
    if (m) {
      if (failSearch) return failSearch();
      const q = body.query;
      if (q.includes('FROM customer_client')) return reply(200, { results: clients });
      if (q.includes('FROM customer ')) return reply(200, { results: [{ customer: customers[m[1]] }] });
      if (q.includes('segments.date')) return reply(200, { results: stats });
      if (q.includes('FROM campaign')) return reply(200, { results: campaigns });
    }
    return reply(404, { error: 'unbekannt', url });
  };
}

test('Rückleitung: Handy-App, lunaxora.de, eingetragene Adressen und localhost – sonst nichts', () => {
  const e = (k) => (k === 'ADS_APP_ORIGINS' ? 'https://app.example.de' : undefined);
  assert.equal(allowedReturn('nexora://werbung', e), true);
  assert.equal(allowedReturn('nexora://social', e), false);
  assert.equal(allowedReturn('nexora://werbung?x=1', e), false);
  assert.equal(allowedReturn('https://lunaxora.de/Web/werbung', e), true);
  assert.equal(allowedReturn('https://www.lunaxora.de/Web/werbung', e), true);
  assert.equal(allowedReturn('https://app.example.de/werbung', e), true);
  assert.equal(allowedReturn('https://boese.example/werbung', e), false);
  assert.equal(allowedReturn('http://lunaxora.de/Web/werbung', e), false);
  assert.equal(allowedReturn('https://nutzer:pw@lunaxora.de/Web/werbung', e), false);
  assert.equal(allowedReturn('http://localhost:8081/werbung', e), true);
  assert.equal(allowedReturn(undefined, e), false);
  // ohne ADS_APP_ORIGINS gelten die Adressen von TikTok/Instagram
  assert.equal(allowedReturn('https://app.social.de/werbung', (k) => (k === 'SOCIAL_APP_ORIGINS' ? 'https://app.social.de' : undefined)), true);
});

test('Rückleitung von Google trägt Code und Status zur App (auch mit Unterordner /Web)', async () => {
  const state = await signState({ u: CHEF, c: CHEF, n: 'abc', t: NOW, r: 'https://lunaxora.de/Web/werbung' }, SECRET);
  const res = await handleRequest(new Request(`${BASE}/callback?code=4%2F0CODE&scope=x&state=${encodeURIComponent(state)}`), {
    env: env(),
    fetch: () => Promise.reject(new Error('kein Netz')),
    now: () => NOW,
  });
  assert.equal(res.status, 302);
  const back = new URL(res.headers.get('Location'));
  assert.equal(back.origin + back.pathname, 'https://lunaxora.de/Web/werbung');
  assert.equal(back.searchParams.get('ads_code'), '4/0CODE');
  assert.equal(back.searchParams.get('ads_state'), state);
  assert.equal(back.searchParams.get('scope'), null);
});

test('Rückleitung ohne gültigen Status zeigt nur einen Hinweis, fremde Pfade sind unbekannt', async () => {
  const deps = { env: env(), fetch: () => Promise.reject(new Error('kein Netz')), now: () => NOW };
  const res = await handleRequest(new Request(`${BASE}/callback?code=x&state=gefaelscht.sig`), deps);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Anmeldung bei Google ist abgeschlossen/);
  assert.equal((await handleRequest(new Request(`${BASE}/anderes`), deps)).status, 404);
});

test('Status: ohne Geheimnisse nicht eingerichtet; mit Testerliste nur für eingetragene Konten', async () => {
  const none = fakeWorld(googleWith());
  assert.deepEqual(await (await post({ env: (k) => (k === 'SUPABASE_URL' ? SB : undefined), fetch: none.fetch }, { action: 'status' })).json(), {
    configured: false,
    available: false,
    redirect_uri: `${SB}/functions/v1/ads/callback`,
    canManage: true,
    company: CHEF,
  });
  const listed = fakeWorld(googleWith(), { email: 'Chef@Firma.de' });
  const ok = await (await post({ env: env({ GOOGLE_ADS_TESTERS: 'chef@firma.de, test@x.de' }), fetch: listed.fetch }, { action: 'status' })).json();
  assert.equal(ok.available, true);
  const other = fakeWorld(googleWith(), { email: 'kunde@beispiel.de' });
  const soon = await (await post({ env: env({ GOOGLE_ADS_TESTERS: 'chef@firma.de' }), fetch: other.fetch }, { action: 'status' })).json();
  assert.equal(soon.configured, true);
  assert.equal(soon.available, false);
  const start = await post({ env: env({ GOOGLE_ADS_TESTERS: 'chef@firma.de' }), fetch: other.fetch }, { action: 'start' });
  assert.equal(start.status, 403);
});

test('Start: Google-Anmeldung mit Scope adwords, Offline-Zugang und signiertem Status', async () => {
  const w = fakeWorld(googleWith());
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'start', return_to: 'nexora://werbung' });
  assert.equal(res.status, 200);
  const { url, state } = await res.json();
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('scope'), 'https://www.googleapis.com/auth/adwords');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  // Kontoauswahl jedes Mal (jede Firma ihr eigenes Google-Konto) + Zustimmung (neuer Refresh-Token)
  assert.equal(u.searchParams.get('prompt'), 'select_account consent');
  assert.match(url, /[?&]prompt=select_account(\+|%20)consent(&|$)/);
  // login_hint / hd würden die Kontoauswahl unterdrücken
  assert.equal(u.searchParams.get('login_hint'), null);
  assert.equal(u.searchParams.get('hd'), null);
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('redirect_uri'), `${SB}/functions/v1/ads/callback`);
  assert.equal(u.searchParams.get('client_id'), ENV.GOOGLE_ADS_CLIENT_ID);
  const payload = await readState(state, SECRET, NOW);
  assert.equal(payload.u, CHEF);
  // ohne Kopfzeile: Standard-Firma laut nexora_workspace()
  assert.equal(payload.c, CHEF);
  assert.equal(payload.r, 'nexora://werbung');
  // fremde Rückleitung abgelehnt
  assert.equal((await post({ env: env(), fetch: w.fetch }, { action: 'start', return_to: 'https://boese.example' })).status, 400);
});

test('Verbinden mit genau einem Werbekonto: wählt es aus und speichert Kampagnen und Tageszahlen', async () => {
  const google = googleWith({
    customers: {
      1234567890: { id: '1234567890', descriptiveName: 'Gartenservice', currencyCode: 'EUR', timeZone: 'Europe/Berlin', status: 'ENABLED' },
    },
    campaigns: [
      { campaign: { id: '11', name: 'Rasen mähen', status: 'ENABLED', advertisingChannelType: 'SEARCH' }, campaignBudget: { amountMicros: '15000000' } },
      { campaign: { id: '12', name: 'Hecke', status: 'PAUSED', advertisingChannelType: 'PERFORMANCE_MAX' }, campaignBudget: {} },
    ],
    stats: [
      { campaign: { id: '11', name: 'Rasen mähen' }, segments: { date: '2026-12-01' }, metrics: { impressions: '1200', clicks: '48', costMicros: '23450000', conversions: 3, conversionsValue: 240.5 } },
      // Nullwerte lässt Google im JSON weg
      { campaign: { id: '13', name: 'Alte Aktion', status: 'REMOVED' }, segments: { date: '2026-11-02' }, metrics: { impressions: '10' } },
    ],
  });
  const w = fakeWorld(google);
  const state = await stateFor(CHEF);
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state }, CHEF);
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.equal(out.company, CHEF);
  assert.equal(w.db.account.user_id, CHEF);
  assert.equal(out.warning, undefined);
  assert.equal(out.campaigns, 3);
  assert.equal(out.account.token_data, undefined);
  assert.equal(w.db.account.customer_id, '1234567890');
  assert.equal(w.db.account.login_customer_id, '1234567890');
  assert.equal(w.db.account.name, 'Gartenservice');
  assert.equal(w.db.account.currency_code, 'EUR');
  assert.equal(w.db.account.status, 'ok');
  assert.ok(w.db.account.last_synced_at);
  // Zugang verschlüsselt – der Refresh-Token steht nicht im Klartext in der Datenbank
  assert.ok(!w.db.account.token_data.includes('1//dauer'));
  // Hauptfirma = Nutzer-ID: derselbe Schlüssel-Zusatz wie vor den Firmen-Verbindungen
  const tokens = await openTokens(w.db.account.token_data, SECRET, `${CHEF}:google_ads`);
  assert.equal(tokens.refresh_token, '1//dauer');
  // kein Developer Token mehr nötig; login-customer-id bei jeder Abfrage
  const searches = w.calls.filter((c) => c.url.includes('googleAds:search'));
  assert.ok(searches.length >= 3);
  for (const c of searches) {
    assert.equal(c.headers['developer-token'], undefined);
    assert.equal(c.headers['login-customer-id'], '1234567890');
    assert.equal(c.headers.Authorization, 'Bearer ya29.zugang');
  }
  // Zahlenabfrage über 90 Tage bis heute (Zeitzone des Kontos)
  const statsQuery = searches.map((c) => c.body.query).find((q) => q.includes('segments.date'));
  assert.match(statsQuery, /BETWEEN '2026-09-06' AND '2026-12-04'/);
  assert.deepEqual(
    w.db.campaigns.map((c) => [c.campaign_id, c.name, c.status, c.channel, c.budget_micros]),
    [
      ['11', 'Rasen mähen', 'ENABLED', 'SEARCH', 15000000],
      ['12', 'Hecke', 'PAUSED', 'PERFORMANCE_MAX', null],
      ['13', 'Alte Aktion', 'REMOVED', null, null],
    ],
  );
  assert.deepEqual(w.db.stats.find((s) => s.campaign_id === '11'), {
    user_id: CHEF,
    account_id: 'konto-1',
    campaign_id: '11',
    day: '2026-12-01',
    impressions: 1200,
    clicks: 48,
    cost_micros: 23450000,
    conversions: 3,
    conversions_value: 240.5,
  });
  assert.equal(w.db.stats.find((s) => s.campaign_id === '13').clicks, 0);
});

test('Verwaltungskonto (MCC): Unterkonten stehen zur Auswahl, Zugriff über die ID des Verwaltungskontos', async () => {
  const google = googleWith({
    accessible: ['customers/9990001111'],
    customers: { 9990001111: { id: '9990001111', descriptiveName: 'Agentur', manager: true, status: 'ENABLED' } },
    clients: [
      { customerClient: { id: '1112223333', descriptiveName: 'Kunde A', manager: false, level: '1' } },
      { customerClient: { id: '4445556666', descriptiveName: 'Kunde B', manager: false, testAccount: true, level: '2' } },
    ],
  });
  const w = fakeWorld(google);
  const state = await stateFor(CHEF);
  const out = await (await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state })).json();
  assert.equal(out.choose, true);
  assert.equal(out.company, CHEF);
  assert.equal(w.db.account.status, 'choose');
  assert.deepEqual(
    w.db.account.choices.map((c) => [c.id, c.name, c.login, c.manager_name, c.test]),
    [
      ['1112223333', 'Kunde A', '9990001111', 'Agentur', false],
      ['4445556666', 'Kunde B', '9990001111', 'Agentur', true],
    ],
  );

  // Auswahl: nur Konten aus der Liste
  assert.equal((await post({ env: env(), fetch: w.fetch }, { action: 'choose', customer_id: '5555555555' })).status, 400);
});

test('Google-Projekt nur für Testkonten freigegeben: verständliche Meldung, Zugang bleibt bei Google (womöglich nur gestört)', async () => {
  const google = googleWith({
    failSearch: () =>
      reply(403, {
        error: {
          code: 403,
          status: 'PERMISSION_DENIED',
          message: 'The caller does not have permission',
          details: [
            {
              '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
              errors: [{ errorCode: { authorizationError: 'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION' }, message: 'only test accounts' }],
            },
          ],
        },
      }),
  });
  const w = fakeWorld(google);
  const state = await stateFor(CHEF);
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state });
  assert.equal(res.status, 502);
  assert.match((await res.json()).detail, /Explorer- oder Basic-Zugang/);
  // Fehler beim Abfragen: kein Widerruf – Google nähme sonst den ganzen Zugang dieser Google-Anmeldung
  // weg, auch in einer anderen Firma, in der sie verbunden ist. Gespeichert wird nichts.
  assert.ok(!w.calls.some((c) => c.url === 'https://oauth2.googleapis.com/revoke'));
  assert.equal(w.db.account, null);
});

test('Abschluss: Google gestört (Kontenliste klappt nicht) – kein Widerruf, nichts gespeichert', async () => {
  const google = googleWith();
  const w = fakeWorld(async (url, init, body) =>
    url.endsWith('/customers:listAccessibleCustomers')
      ? reply(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'Backend Error' } })
      : google(url, init, body),
  );
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state: await stateFor(CHEF) }, CHEF);
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, 'google_error');
  assert.deepEqual(w.googleCalls().filter((c) => c.url === 'https://oauth2.googleapis.com/revoke'), []);
  assert.equal(w.db.account, null);
});

test('Abschluss: Google sagt klar „kein Werbekonto“ – dann geht der Zugang zurück', async () => {
  const notAdsUser = reply(403, {
    error: {
      code: 403,
      status: 'PERMISSION_DENIED',
      details: [
        {
          '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
          errors: [{ errorCode: { authorizationError: 'NOT_ADS_USER' }, message: 'not an ads user' }],
        },
      ],
    },
  });
  const google = googleWith();
  for (const [name, fake] of [
    // keine Werbekonten erreichbar, ohne Fehler
    ['leer', googleWith({ accessible: [] })],
    // Google: zu diesem Google-Konto gibt es gar kein Google Ads
    ['NOT_ADS_USER', (url, init, body) => (url.endsWith('/customers:listAccessibleCustomers') ? notAdsUser.clone() : google(url, init, body))],
  ]) {
    const w = fakeWorld(fake);
    const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state: await stateFor(CHEF) }, CHEF);
    assert.equal(res.status, 502, name);
    assert.match((await res.json()).detail, /kein (aktives )?Google-Ads-Konto/, name);
    const revokes = w.googleCalls().filter((c) => c.url === 'https://oauth2.googleapis.com/revoke');
    assert.deepEqual(revokes.map((c) => new URLSearchParams(c.body).get('token')), ['1//dauer'], name);
    assert.equal(w.db.account, null, name);
  }
});

test('Status eines anderen Nutzers wird beim Abschluss abgelehnt', async () => {
  const w = fakeWorld(googleWith());
  const state = await signState({ u: MITARBEITER, c: CHEF, n: 'n', t: NOW }, SECRET);
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_state');
  assert.ok(!w.calls.some((c) => c.url.includes('oauth2.googleapis.com/token')));
});

test('Abgleich mit entzogenem Zugang: Konto steht auf „Neu verbinden“', async () => {
  const state = await stateFor(CHEF);
  // erst verbinden (ein Konto) …
  const google = googleWith({ customers: { 1234567890: { id: '1234567890', descriptiveName: 'Firma', status: 'ENABLED' } } });
  const w = fakeWorld(google);
  await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state });
  assert.equal(w.db.account.status, 'ok');
  // … 2 Stunden später ist der Zugang abgelaufen und Google lehnt die Verlängerung ab
  const later = await handleRequest(
    new Request(BASE, {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', apikey: 'anon' },
      body: JSON.stringify({ action: 'sync' }),
    }),
    { env: env(), fetch: w.fetch, now: () => NOW + 2 * 60 * 60 * 1000 },
  );
  const out = await later.json();
  assert.match(out.error, /abgelaufen oder wurde entzogen/);
  assert.equal(w.db.account.status, 'reconnect');
});

test('Trennen: Zugang bei Google zurückziehen und Konto löschen', async () => {
  const google = googleWith({ customers: { 1234567890: { id: '1234567890', status: 'ENABLED' } } });
  const w = fakeWorld(google);
  const state = await stateFor(CHEF);
  await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state });
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'disconnect' });
  assert.equal(res.status, 200);
  // Google hat das Zurückziehen bestätigt
  assert.deepEqual(await res.json(), { ok: true, revoked: true });
  const revoke = w.calls.filter((c) => c.url === 'https://oauth2.googleapis.com/revoke').pop();
  assert.equal(new URLSearchParams(revoke.body).get('token'), '1//dauer');
  assert.equal(w.db.account, null);
});

// ---------------------------------------------------------------------------
// Verbindungen pro Firma (Skript 20261222090000_konten_pro_firma.sql)
// ---------------------------------------------------------------------------

/** Verbindung, wie sie in der Datenbank steht (Zugang verschlüsselt mit der Firma) */
const connected = async (id, company, refresh = '1//firma', extra = {}) => ({
  id,
  user_id: company,
  provider: 'google_ads',
  customer_id: '1234567890',
  login_customer_id: '1234567890',
  time_zone: 'Europe/Berlin',
  status: 'ok',
  choices: [{ id: '1234567890', name: 'Firma', login: '1234567890' }],
  token_data: await sealTokens({ access_token: 'ya29.firma', refresh_token: refresh, expires_at: NOW + 60 * 60 * 1000 }, SECRET, `${company}:google_ads`),
  ...extra,
});

test('Pro Firma: Start signiert die offene Firma und reicht die Kopfzeile an jede Datenbank-Abfrage weiter', async () => {
  const w = fakeWorld(googleWith());
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'start' }, FIRMA2);
  assert.equal(res.status, 200);
  const payload = await readState((await res.json()).state, SECRET, NOW);
  assert.equal(payload.u, CHEF);
  assert.equal(payload.c, FIRMA2);
  assert.ok(w.rest().length >= 2);
  for (const c of w.rest()) assert.equal(c.headers['x-lunaxora-company'], FIRMA2);
  // geprüft wird das Recht im Bereich Social Media, Stufe bearbeiten
  assert.deepEqual(w.rest().find((c) => c.url.endsWith('/rpc/nexora_may')).body, { p_area: 'social', p_level: 'write' });
  // ungültige Kopfzeile wird nicht weitergereicht – dann gilt die Standard-Firma
  const x = fakeWorld(googleWith());
  const other = await post({ env: env(), fetch: x.fetch }, { action: 'start' }, 'keine-firma');
  assert.equal((await readState((await other.json()).state, SECRET, NOW)).c, CHEF);
  for (const c of x.rest()) assert.equal(c.headers['x-lunaxora-company'], undefined);
});

test('Pro Firma (Mac über den Browser): Abschluss landet in der Firma aus dem Status, auch wenn inzwischen eine andere offen ist', async () => {
  const google = googleWith({
    customers: { 1234567890: { id: '1234567890', descriptiveName: 'Zweitfirma', currencyCode: 'EUR', status: 'ENABLED' } },
    campaigns: [{ campaign: { id: '21', name: 'Winterdienst', status: 'ENABLED' } }],
    stats: [{ campaign: { id: '21' }, segments: { date: '2026-12-01' }, metrics: { clicks: '7' } }],
  });
  const w = fakeWorld(google, { accounts: [await connected('konto-chef', CHEF, '1//chef', { customer_id: '777' })] });
  const before = { ...w.db.accounts[0] };
  // 1. Start in Firma 2 mit Rückleitung zum kleinen Empfänger auf dem Mac
  const start = await (await post({ env: env(), fetch: w.fetch }, { action: 'start', return_to: 'http://127.0.0.1:53111/r4nd0m' }, FIRMA2)).json();
  // 2. Google leitet zurück, die Funktion weiter zum Mac
  const cb = await handleRequest(new Request(`${BASE}/callback?code=CODE&state=${encodeURIComponent(start.state)}`), {
    env: env(),
    fetch: () => Promise.reject(new Error('kein Netz')),
    now: () => NOW,
  });
  assert.equal(cb.status, 302);
  const back = new URL(cb.headers.get('Location'));
  assert.equal(back.origin, 'http://127.0.0.1:53111');
  // 3. Abschluss – in der App ist inzwischen die Hauptfirma offen
  const beforeFinish = w.rest().length;
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: back.searchParams.get('ads_code'), state: back.searchParams.get('ads_state') }, CHEF);
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.equal(out.company, FIRMA2);
  assert.equal(out.campaigns, 1);
  // jede Datenbank-Abfrage des Abschlusses mit Firma 2 – nicht mit der Kopfzeile der Anfrage
  const finishCalls = w.rest().slice(beforeFinish);
  assert.ok(finishCalls.length > 3);
  for (const c of finishCalls) assert.equal(c.headers['x-lunaxora-company'], FIRMA2);
  // Firma ausdrücklich im Upsert, gleiche Konflikt-Spalten wie bisher
  const upsert = w.rest().find((c) => c.method === 'POST' && c.url.includes('/ads_accounts?'));
  assert.match(upsert.url, /on_conflict=user_id,provider/);
  assert.equal(upsert.body.user_id, FIRMA2);
  const row = w.db.accounts.find((a) => a.user_id === FIRMA2);
  assert.equal(row.customer_id, '1234567890');
  assert.equal(row.name, 'Zweitfirma');
  // verschlüsselt mit der Firma, nicht mit dem Nutzer
  assert.equal((await openTokens(row.token_data, SECRET, `${FIRMA2}:google_ads`)).refresh_token, '1//dauer');
  assert.equal(await openTokens(row.token_data, SECRET, `${CHEF}:google_ads`), null);
  // Kampagnen und Zahlen tragen die Firma ausdrücklich
  const inserts = w.rest().filter((c) => c.method === 'POST' && /\/ads_campaign/.test(c.url));
  assert.equal(inserts.length, 2);
  for (const c of inserts) for (const r of c.body) assert.equal(r.user_id, FIRMA2);
  // die Verbindung der Hauptfirma bleibt unberührt
  assert.deepEqual(w.db.accounts.find((a) => a.user_id === CHEF), before);
});

test('Pro Firma: Abschluss ohne Zugriff auf die Firma oder ohne Schreibrecht – Google bekommt den Code nicht', async () => {
  // kein Zugriff: nexora_workspace() nimmt still die Standard-Firma → abgelehnt
  const w = fakeWorld(googleWith());
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state: await stateFor(FREMD) }, FREMD);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'company_forbidden' });
  assert.deepEqual(w.googleCalls(), []);
  assert.ok(!w.rest().some((c) => !c.url.includes('/rpc/')));
  assert.equal(w.rest()[0].headers['x-lunaxora-company'], FREMD);

  // in Firma 2 nur lesen (die offene Firma der App darf mehr – zählt nicht)
  const r = fakeWorld(googleWith(), { write: (firma) => firma !== FIRMA2 });
  const res2 = await post({ env: env(), fetch: r.fetch }, { action: 'finish', code: 'CODE', state: await stateFor(FIRMA2) }, CHEF);
  assert.equal(res2.status, 403);
  assert.deepEqual(await res2.json(), { error: 'role_forbidden', area: 'social' });
  assert.deepEqual(r.googleCalls(), []);
  assert.ok(!r.rest().some((c) => !c.url.includes('/rpc/')));
  assert.equal(r.db.accounts.length, 0);
});

test('Pro Firma: ältere Anmeldung ohne Firma gilt als abgelaufen – die Rückleitung zur App klappt trotzdem', async () => {
  const old = await signState({ u: CHEF, n: 'n', t: NOW, r: 'nexora://werbung' }, SECRET);
  assert.equal(await readState(old, SECRET, NOW), null);
  assert.equal(await readState(await signState({ u: CHEF, c: 'keine-firma', n: 'n', t: NOW }, SECRET), SECRET, NOW), null);
  const w = fakeWorld(googleWith());
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state: old });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_state');
  assert.deepEqual(w.googleCalls(), []);
  // Rückleitung: die App bekommt Code und Status und meldet dann „abgelaufen“
  const cb = await handleRequest(new Request(`${BASE}/callback?code=C&state=${encodeURIComponent(old)}`), {
    env: env(),
    fetch: () => Promise.reject(new Error('kein Netz')),
    now: () => NOW,
  });
  assert.equal(cb.status, 302);
  assert.match(cb.headers.get('Location'), /^nexora:\/\/werbung\?ads_code=C&ads_state=/);
});

test('Pro Firma: Mitarbeiter mit Recht „bearbeiten“ gleicht die Verbindung der Firma ab (Schlüssel-Zusatz = Firma)', async () => {
  const google = googleWith({
    campaigns: [{ campaign: { id: '11', name: 'Rasen', status: 'ENABLED' } }],
    stats: [{ campaign: { id: '11' }, segments: { date: '2026-12-01' }, metrics: { clicks: '4' } }],
  });
  const w = fakeWorld(google, {
    user: MITARBEITER,
    email: 'mitarbeiter@firma.de',
    companies: [CHEF],
    accounts: [await connected('konto-chef', CHEF)],
  });
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'sync' }, CHEF);
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.equal(out.error, undefined);
  assert.equal(out.campaigns, 1);
  assert.equal(w.db.account.status, 'ok');
  assert.equal(w.db.account.last_error, null);
  assert.deepEqual(w.db.stats.map((s) => [s.user_id, s.campaign_id, s.clicks]), [[CHEF, '11', 4]]);
  // Google mit dem Zugang der Firma
  assert.equal(w.googleCalls().find((c) => c.url.includes('googleAds:search')).headers.Authorization, 'Bearer ya29.firma');
  // Verbindung gezielt für die Firma geladen und geändert
  assert.ok(w.rest().some((c) => c.method === 'GET' && c.url.includes(`ads_accounts?provider=eq.google_ads&user_id=eq.${CHEF}&`)));
  assert.ok(w.rest().some((c) => c.method === 'PATCH' && c.url.includes(`&user_id=eq.${CHEF}&`)));
  for (const c of w.rest().filter((c) => c.method === 'POST' && /\/ads_campaign/.test(c.url))) {
    for (const r of c.body) assert.equal(r.user_id, CHEF);
  }
  for (const c of w.rest()) assert.equal(c.headers['x-lunaxora-company'], CHEF);
});

test('Pro Firma: nur lesen – Verbinden, Auswählen, Abgleichen und Trennen abgelehnt, bevor Google oder die Tabellen gefragt werden', async () => {
  for (const body of [{ action: 'start' }, { action: 'choose', customer_id: '1234567890' }, { action: 'sync' }, { action: 'disconnect' }]) {
    const w = fakeWorld(googleWith(), { user: MITARBEITER, companies: [CHEF], write: false, accounts: [await connected('konto-chef', CHEF)] });
    const res = await post({ env: env(), fetch: w.fetch }, body, CHEF);
    assert.equal(res.status, 403, body.action);
    assert.deepEqual(await res.json(), { error: 'role_forbidden', area: 'social' }, body.action);
    assert.deepEqual(w.googleCalls(), [], body.action);
    assert.ok(!w.rest().some((c) => !c.url.includes('/rpc/')), body.action);
    assert.equal(w.db.accounts.length, 1, body.action);
    assert.equal(w.db.account.status, 'ok', body.action);
  }
  // sehen darf er den Status: kein Verwalten
  const w = fakeWorld(googleWith(), { user: MITARBEITER, companies: [CHEF], write: false });
  const status = await (await post({ env: env(), fetch: w.fetch }, { action: 'status' }, CHEF)).json();
  assert.equal(status.canManage, false);
  assert.equal(status.company, CHEF);
});

test('Pro Firma: Trennen löscht nur die Verbindung der offenen Firma; geteiltes Werbekonto wird bei Google nicht zurückgezogen', async () => {
  const both = async () => [await connected('konto-chef', CHEF, '1//chef'), await connected('konto-2', FIRMA2, '1//zwei')];
  const revokes = (w) => w.googleCalls().filter((c) => c.url === 'https://oauth2.googleapis.com/revoke');

  // eine andere Firma hat dasselbe Werbekonto verbunden: kein Zurückziehen bei Google
  const shared = fakeWorld(googleWith(), { shared: true, accounts: await both() });
  const res = await post({ env: env(), fetch: shared.fetch }, { action: 'disconnect' }, FIRMA2);
  assert.equal(res.status, 200);
  // nicht zurückgezogen – die App sagt dann nicht „bei Google zurückgezogen“
  assert.deepEqual(await res.json(), { ok: true, revoked: false });
  assert.deepEqual(shared.db.accounts.map((a) => a.id), ['konto-chef']);
  assert.deepEqual(revokes(shared), []);
  assert.deepEqual(shared.rest().find((c) => c.url.endsWith('/rpc/ads_account_shared')).body, { p_account: 'konto-2' });
  const del = shared.rest().filter((c) => c.method === 'DELETE');
  assert.equal(del.length, 1);
  assert.match(del[0].url, new RegExp(`ads_accounts\\?provider=eq\\.google_ads&user_id=eq\\.${FIRMA2}$`));
  for (const c of shared.rest()) assert.equal(c.headers['x-lunaxora-company'], FIRMA2);

  // nicht geteilt: Zugang dieser Firma bei Google zurückziehen
  const alone = fakeWorld(googleWith(), { shared: false, accounts: await both() });
  const aloneRes = await post({ env: env(), fetch: alone.fetch }, { action: 'disconnect' }, FIRMA2);
  assert.deepEqual(await aloneRes.json(), { ok: true, revoked: true });
  assert.deepEqual(revokes(alone).map((c) => new URLSearchParams(c.body).get('token')), ['1//zwei']);
  assert.deepEqual(alone.db.accounts.map((a) => a.id), ['konto-chef']);

  // altes Datenbank-Skript (Funktion fehlt): wie bisher zurückziehen
  const old = fakeWorld(googleWith(), { shared: 'missing', accounts: await both() });
  const oldRes = await post({ env: env(), fetch: old.fetch }, { action: 'disconnect' }, FIRMA2);
  assert.equal(oldRes.status, 200);
  assert.equal((await oldRes.json()).revoked, true);
  assert.deepEqual(revokes(old).map((c) => new URLSearchParams(c.body).get('token')), ['1//zwei']);
  assert.deepEqual(old.db.accounts.map((a) => a.id), ['konto-chef']);
});

test('Pro Firma: kein Zugriff mehr auf die Firma der App – abgelehnt statt still in der Standard-Firma', async () => {
  for (const body of [{ action: 'start' }, { action: 'choose', customer_id: '1234567890' }, { action: 'sync' }, { action: 'disconnect' }]) {
    // FREMD ist nicht (mehr) zugänglich – nexora_workspace() nähme still die Hauptfirma
    const w = fakeWorld(googleWith(), { accounts: [await connected('konto-chef', CHEF)] });
    const res = await post({ env: env(), fetch: w.fetch }, body, FREMD);
    assert.equal(res.status, 403, body.action);
    assert.equal((await res.json()).error, 'company_forbidden', body.action);
    assert.deepEqual(w.googleCalls(), [], body.action);
    assert.ok(!w.rest().some((c) => !c.url.includes('/rpc/')), body.action);
    assert.equal(w.db.accounts.length, 1, body.action);
  }
  const w = fakeWorld(googleWith());
  const status = await (await post({ env: env(), fetch: w.fetch }, { action: 'status' }, FREMD)).json();
  assert.equal(status.canManage, false);
  assert.equal(status.company, CHEF);
  // Groß-/Kleinschreibung der Kopfzeile spielt keine Rolle
  const up = fakeWorld(googleWith(), { companies: [CHEF, FIRMA2], accounts: [await connected('konto-2', FIRMA2)] });
  const upper = FIRMA2.toUpperCase();
  const fetchUpper = (input, init = {}) => {
    const h = init.headers ?? {};
    // die Datenbank vergleicht UUIDs ohne Rücksicht auf die Schreibweise
    if (h['x-lunaxora-company'] === upper) init = { ...init, headers: { ...h, 'x-lunaxora-company': FIRMA2 } };
    return up.fetch(input, init);
  };
  assert.equal((await post({ env: env(), fetch: fetchUpper }, { action: 'sync' }, upper)).status, 200);
});

test('Pro Firma: Status meldet Firma und Schreibrecht (canManage)', async () => {
  const w = fakeWorld(googleWith(), { write: (firma) => firma === CHEF });
  const a = await (await post({ env: env(), fetch: w.fetch }, { action: 'status' }, CHEF)).json();
  assert.equal(a.canManage, true);
  assert.equal(a.company, CHEF);
  assert.equal(a.available, true);
  const b = await (await post({ env: env(), fetch: w.fetch }, { action: 'status' }, FIRMA2)).json();
  assert.equal(b.canManage, false);
  assert.equal(b.company, FIRMA2);
  // Team-Skript fehlt: keine Rollen – darf verwalten
  const m = fakeWorld(googleWith(), { write: 'missing' });
  assert.equal((await (await post({ env: env(), fetch: m.fetch }, { action: 'status' })).json()).canManage, true);
  // Prüfung klappt nicht: Status trotzdem da, canManage unbekannt (fehlt) – nicht false, sonst sähe sogar
  // der Inhaber „nur ansehen“; die App nimmt dann ihr eigenes Recht. Verbinden meldet den Fehler.
  const e = fakeWorld(googleWith(), { write: 'error' });
  const s = await post({ env: env(), fetch: e.fetch }, { action: 'status' }, CHEF);
  assert.equal(s.status, 200);
  const unknown = await s.json();
  assert.equal('canManage' in unknown, false);
  assert.equal(unknown.company, CHEF);
  const start = await post({ env: env(), fetch: e.fetch }, { action: 'start' });
  assert.equal(start.status, 502);
  assert.equal((await start.json()).error, 'role_check_error');
});

test('Pro Firma: Schutz der Datenbank (PT403 role_forbidden:social) wird 403 statt 500', async () => {
  const google = googleWith({ campaigns: [{ campaign: { id: '11', name: 'Rasen', status: 'ENABLED' } }] });
  const w = fakeWorld(google, { guard: true, accounts: [await connected('konto-chef', CHEF)] });
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'sync' }, CHEF);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'role_forbidden', area: 'social' });
});

test('Pro Firma: Trennen meldet revoked nur, wenn Google das Zurückziehen bestätigt', async () => {
  const revokes = (w) => w.googleCalls().filter((c) => c.url === 'https://oauth2.googleapis.com/revoke');
  // Google lehnt ab (z. B. Zugang schon ungültig) oder antwortet nicht: getrennt, aber revoked = false
  for (const [name, answer] of [
    ['abgelehnt', () => reply(400, { error: 'invalid_token' })],
    ['keine Antwort', () => Promise.reject(new Error('Netz weg'))],
  ]) {
    const google = googleWith();
    const w = fakeWorld((url, init, body) => (url === 'https://oauth2.googleapis.com/revoke' ? answer() : google(url, init, body)), {
      accounts: [await connected('konto-chef', CHEF)],
    });
    const res = await post({ env: env(), fetch: w.fetch }, { action: 'disconnect' }, CHEF);
    assert.equal(res.status, 200, name);
    assert.deepEqual(await res.json(), { ok: true, revoked: false }, name);
    assert.equal(revokes(w).length, 1, name);
    assert.equal(w.db.accounts.length, 0, name);
  }
  // Zugang nicht lesbar (verschlüsselt mit einer anderen Firma): nichts zurückzuziehen
  const foreign = await connected('konto-chef', CHEF, '1//x', { token_data: (await connected('x', FIRMA2)).token_data });
  const w = fakeWorld(googleWith(), { accounts: [foreign] });
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'disconnect' }, CHEF);
  assert.deepEqual(await res.json(), { ok: true, revoked: false });
  assert.deepEqual(revokes(w), []);
  // nichts verbunden
  const none = fakeWorld(googleWith());
  assert.deepEqual(await (await post({ env: env(), fetch: none.fetch }, { action: 'disconnect' }, CHEF)).json(), { ok: true, revoked: false });
});

test('Pro Firma: nur der Schreibschutz (role_forbidden) wird 403 role_forbidden – Row Level Security und andere Fehler nicht', async () => {
  const cases = [
    ['Row Level Security', () => reply(403, { code: '42501', message: 'new row violates row-level security policy for table "ads_campaigns"' })],
    ['Rechte der Tabelle', () => reply(403, { code: '42501', message: 'permission denied for table ads_campaigns' })],
    ['anderer PT403-Fehler', () => reply(403, { code: 'PT403', message: 'business_required' })],
  ];
  const google = googleWith({ campaigns: [{ campaign: { id: '11', name: 'Rasen', status: 'ENABLED' } }] });
  for (const [name, answer] of cases) {
    const w = fakeWorld(google, { accounts: [await connected('konto-chef', CHEF)] });
    // Kampagnen löschen scheitert
    const fetch = (input, init = {}) =>
      (init.method ?? 'GET') === 'DELETE' && String(input).includes('/rest/v1/ads_campaigns?') ? answer() : w.fetch(input, init);
    const res = await post({ env: env(), fetch }, { action: 'sync' }, CHEF);
    const out = await res.json();
    assert.equal(res.status, 500, name);
    assert.equal(out.error, 'db_error', name);
  }
  // Schreibschutz ohne Meldung, nur mit Code: weiterhin role_forbidden
  const w = fakeWorld(google, { accounts: [await connected('konto-chef', CHEF)] });
  const fetch = (input, init = {}) =>
    (init.method ?? 'GET') === 'DELETE' && String(input).includes('/rest/v1/ads_campaigns?') ? reply(403, { code: 'PT403' }) : w.fetch(input, init);
  const res = await post({ env: env(), fetch }, { action: 'sync' }, CHEF);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'role_forbidden', area: 'social' });
});

test('Ohne Anmeldung keine Aktionen', async () => {
  const res = await handleRequest(new Request(BASE, { method: 'POST', body: '{}' }), { env: env(), fetch: () => Promise.reject(new Error('x')) });
  assert.equal(res.status, 401);
});

test('Fehler von Google werden übersetzt', () => {
  const failure = (code) => ({
    error: { details: [{ errors: [{ errorCode: { x: code }, message: 'm' }] }] },
  });
  assert.match(adsError(403, failure('NOT_ADS_USER')).message, /kein Google-Ads-Konto/);
  assert.match(adsError(403, failure('CUSTOMER_NOT_ENABLED')).message, /deaktiviert/);
  assert.match(adsError(403, failure('USER_PERMISSION_DENIED')).message, /Kein Zugriff/);
  assert.equal(adsError(401, {}).reconnect, true);
  assert.equal(adsError(403, failure('USER_PERMISSION_DENIED')).reconnect, false);
  assert.match(adsError(429, { error: { status: 'RESOURCE_EXHAUSTED' } }).message, /zu viele Abrufe/);
  assert.match(adsError(500, { error: { message: 'Etwas anderes' } }).message, /Google Ads: Etwas anderes/);
});

test('Zeilen aus Google-Antworten: fehlende Zahlen = 0, gleiche Kampagne/Tag zusammengezählt', () => {
  const { campaigns, stats } = toRows(
    [{ campaign: { id: '1', name: 'A', status: 'ENABLED' }, campaignBudget: { amountMicros: '5000000' } }],
    [
      { campaign: { id: '1' }, segments: { date: '2026-12-01' }, metrics: { clicks: '2', costMicros: '1000000' } },
      { campaign: { id: '1' }, segments: { date: '2026-12-01' }, metrics: { clicks: '3', conversions: 0.5 } },
      { campaign: { id: 'kaputt' }, segments: { date: '2026-12-01' }, metrics: { clicks: '9' } },
      { campaign: { id: '2' }, segments: { date: 'gestern' }, metrics: { clicks: '9' } },
    ],
  );
  assert.deepEqual(campaigns.map((c) => [c.campaign_id, c.name, c.budget_micros]), [
    ['1', 'A', 5000000],
    ['2', null, null],
  ]);
  assert.deepEqual(stats, [
    { campaign_id: '1', day: '2026-12-01', impressions: 0, clicks: 5, cost_micros: 1000000, conversions: 0.5, conversions_value: 0 },
  ]);
});

test('Datum in der Zeitzone des Werbekontos', () => {
  const late = Date.parse('2026-12-04T23:30:00Z');
  assert.equal(dayIn(late, 'Europe/Berlin'), '2026-12-05');
  assert.equal(dayIn(late, 'America/Los_Angeles'), '2026-12-04');
  assert.equal(dayIn(late, 'Keine/Zone'), '2026-12-05');
  assert.equal(daysBefore('2026-03-01', 1), '2026-02-28');
  assert.equal(daysBefore('2026-12-04', 89), '2026-09-06');
});
