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

/** Antwort mit JSON */
const reply = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Nachgebaute Gegenseite: Supabase (Nutzer + Tabellen im Speicher) und Google.
 * google(url, init) liefert die Antworten von Google; alle Aufrufe landen in calls.
 */
function fakeWorld(google, { email = 'chef@firma.de', account = null } = {}) {
  const db = { account, campaigns: [], stats: [] };
  const calls = [];
  const fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body || 'null') : init.body;
    calls.push({ url, method, body, headers: init.headers ?? {} });
    if (url === `${SB}/auth/v1/user`) return reply(200, { id: 'nutzer-1', email });
    if (url.startsWith(`${SB}/rest/v1/ads_accounts`)) {
      if (method === 'GET') return reply(200, db.account ? [{ ...db.account }] : []);
      if (method === 'POST') {
        db.account = { id: 'konto-1', customer_id: null, login_customer_id: null, time_zone: null, ...(db.account ?? {}), ...body };
        return reply(201, [{ ...db.account }]);
      }
      if (method === 'PATCH') {
        db.account = { ...db.account, ...body };
        return reply(200, [{ ...db.account }]);
      }
      if (method === 'DELETE') {
        db.account = null;
        db.campaigns = [];
        db.stats = [];
        return reply(204);
      }
    }
    if (url.startsWith(`${SB}/rest/v1/ads_campaigns`)) {
      if (method === 'DELETE') db.campaigns = [];
      if (method === 'POST') db.campaigns.push(...body);
      return reply(method === 'POST' ? 201 : 204);
    }
    if (url.startsWith(`${SB}/rest/v1/ads_campaign_stats`)) {
      if (method === 'DELETE') db.stats = [];
      if (method === 'POST') db.stats.push(...body);
      return reply(method === 'POST' ? 201 : 204);
    }
    return google(url, init, body);
  };
  return { db, calls, fetch };
}

const post = (deps, body) =>
  handleRequest(
    new Request(BASE, {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', apikey: 'anon', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { now: () => NOW, ...deps },
  );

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
  const state = await signState({ u: 'nutzer-1', n: 'abc', t: NOW, r: 'https://lunaxora.de/Web/werbung' }, SECRET);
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
  assert.equal(u.searchParams.get('prompt'), 'consent');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('redirect_uri'), `${SB}/functions/v1/ads/callback`);
  assert.equal(u.searchParams.get('client_id'), ENV.GOOGLE_ADS_CLIENT_ID);
  const payload = await readState(state, SECRET, NOW);
  assert.equal(payload.u, 'nutzer-1');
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
  const state = await signState({ u: 'nutzer-1', n: 'n', t: NOW }, SECRET);
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state });
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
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
  const tokens = await openTokens(w.db.account.token_data, SECRET, 'nutzer-1:google_ads');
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
  const state = await signState({ u: 'nutzer-1', n: 'n', t: NOW }, SECRET);
  const out = await (await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state })).json();
  assert.equal(out.choose, true);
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

test('Google-Projekt nur für Testkonten freigegeben: verständliche Meldung, Zugang wird zurückgegeben', async () => {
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
  const state = await signState({ u: 'nutzer-1', n: 'n', t: NOW }, SECRET);
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state });
  assert.equal(res.status, 502);
  assert.match((await res.json()).detail, /Explorer- oder Basic-Zugang/);
  assert.ok(w.calls.some((c) => c.url === 'https://oauth2.googleapis.com/revoke'));
  assert.equal(w.db.account, null);
});

test('Status eines anderen Nutzers wird beim Abschluss abgelehnt', async () => {
  const w = fakeWorld(googleWith());
  const state = await signState({ u: 'jemand-anders', n: 'n', t: NOW }, SECRET);
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_state');
  assert.ok(!w.calls.some((c) => c.url.includes('oauth2.googleapis.com/token')));
});

test('Abgleich mit entzogenem Zugang: Konto steht auf „Neu verbinden“', async () => {
  const state = await signState({ u: 'nutzer-1', n: 'n', t: NOW }, SECRET);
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
  const state = await signState({ u: 'nutzer-1', n: 'n', t: NOW }, SECRET);
  await post({ env: env(), fetch: w.fetch }, { action: 'finish', code: 'CODE', state });
  const res = await post({ env: env(), fetch: w.fetch }, { action: 'disconnect' });
  assert.equal(res.status, 200);
  const revoke = w.calls.filter((c) => c.url === 'https://oauth2.googleapis.com/revoke').pop();
  assert.equal(new URLSearchParams(revoke.body).get('token'), '1//dauer');
  assert.equal(w.db.account, null);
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
