/**
 * Lunaxora – Bereich „Werbung“: Google Ads verbinden (Supabase Edge Function "ads")
 *
 * - Anmeldung über die offizielle Google-Anmeldung (OAuth, Scope „adwords“).
 *   Lunaxora liest nur: Werbekonten, Kampagnen und ihre Zahlen pro Tag. Es wird nichts geändert.
 * - Die Zugangsdaten (Refresh-Token) werden verschlüsselt in der Datenbank gespeichert;
 *   entschlüsseln kann sie nur diese Funktion (Schlüssel aus GOOGLE_ADS_CLIENT_SECRET).
 * - "sync" holt die letzten 90 Tage und speichert sie mit den Rechten des angemeldeten
 *   Nutzers (Row Level Security bleibt aktiv).
 * - Seit dem 9.9.2026 braucht die Google Ads API keinen Developer Token mehr: Der Zugang
 *   (Test, Explorer, Basic, Standard) hängt am Google-Cloud-Projekt des OAuth-Clients.
 *
 * Einrichtung: siehe supabase/README.md (Abschnitt „Google Ads verbinden“).
 * Geheimnisse (Supabase -> Edge Functions -> Secrets):
 *   GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET   OAuth-Client (Typ Webanwendung)
 *   GOOGLE_ADS_TESTERS     (optional) E-Mail-Adressen, mit Komma getrennt: Nur diese Lunaxora-Konten
 *                          können verbinden – alle anderen sehen „Kommt bald“ (bis Google die App geprüft hat)
 *   GOOGLE_ADS_API_VERSION (optional) z. B. v27 – Standard: v26
 *   ADS_APP_ORIGINS        (optional) Web-Adressen der App für die Rückleitung, mit Komma getrennt
 *                          (sonst SOCIAL_APP_ORIGINS; lunaxora.de und localhost sind immer erlaubt)
 */

type Deps = {
  env: (key: string) => string | undefined;
  fetch: typeof fetch;
  now?: () => number;
};

const SCOPE = 'https://www.googleapis.com/auth/adwords';
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE = 'https://oauth2.googleapis.com/revoke';
const ADS_API = 'https://googleads.googleapis.com';
const DEFAULT_VERSION = 'v26';
/** Rückleitung in die Handy-App (das Anmeldefenster des Systems fängt sie ab) */
export const APP_RETURN = 'nexora://werbung';
/** Eigene Web-Adressen – immer erlaubt */
const OWN_ORIGINS = ['https://lunaxora.de', 'https://www.lunaxora.de'];
const STATE_MAX_AGE = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
/** So viele Tage holt jeder Abgleich (und schreibt sie neu) */
export const SYNC_DAYS = 90;
const MAX_PAGES = 20;
const MAX_CHOICES = 50;
const MAX_ACCESSIBLE = 20;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-lunaxora-company',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const text = (status: number, body: string) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/** Fehler, die als verständliche Meldung an die App gehen */
class Failure extends Error {
  status: number;
  code: string;
  detail?: string;
  constructor(status: number, code: string, detail?: string) {
    super(code);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/** Fehler von Google. reconnect = Zugang ungültig/entzogen → neu verbinden */
export class GoogleError extends Error {
  reconnect: boolean;
  code?: string;
  constructor(reconnect: boolean, message: string, code?: string) {
    super(message);
    this.reconnect = reconnect;
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Verschlüsselung (Web Crypto): signierter "state", verschlüsselte Tokens
// ---------------------------------------------------------------------------
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64u(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64u(s: string) {
  const p = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(p + '='.repeat((4 - (p.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function derive(secret: string, purpose: 'state' | 'tokens'): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('lunaxora-ads-v1'), info: enc.encode(purpose) };
  return purpose === 'state'
    ? crypto.subtle.deriveKey(params, base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify'])
    : crypto.subtle.deriveKey(params, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

type StatePayload = { u: string; n: string; t: number; r?: string };

export async function signState(payload: StatePayload, secret: string): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await derive(secret, 'state'), enc.encode(body));
  return `${body}.${b64u(new Uint8Array(sig))}`;
}

export async function readState(state: string, secret: string | undefined, now: number): Promise<StatePayload | null> {
  const [body, sig, extra] = state.split('.');
  if (!secret || !body || !sig || extra !== undefined) return null;
  let payload: StatePayload;
  try {
    payload = JSON.parse(dec.decode(fromB64u(body)));
  } catch {
    return null;
  }
  if (!payload || typeof payload.u !== 'string' || typeof payload.t !== 'number') return null;
  let valid = false;
  try {
    valid = await crypto.subtle.verify('HMAC', await derive(secret, 'state'), fromB64u(sig), enc.encode(body));
  } catch {
    return null;
  }
  if (!valid || now - payload.t > STATE_MAX_AGE || payload.t > now + 60_000) return null;
  return payload;
}

export type Tokens = { access_token: string; refresh_token: string; expires_at: number };

export async function sealTokens(tokens: Tokens, secret: string, aad: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(aad) },
    await derive(secret, 'tokens'),
    enc.encode(JSON.stringify(tokens)),
  );
  return `v1.${b64u(iv)}.${b64u(new Uint8Array(data))}`;
}

export async function openTokens(sealed: string | null, secret: string, aad: string): Promise<Tokens | null> {
  const [version, iv, data] = (sealed ?? '').split('.');
  if (version !== 'v1' || !iv || !data) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64u(iv), additionalData: enc.encode(aad) },
      await derive(secret, 'tokens'),
      fromB64u(data),
    );
    const tokens = JSON.parse(dec.decode(plain));
    return typeof tokens?.refresh_token === 'string' ? tokens : null;
  } catch {
    return null;
  }
}

const aadFor = (userId: string) => `${userId}:google_ads`;

// ---------------------------------------------------------------------------
// Konfiguration
// ---------------------------------------------------------------------------
type Config = { id: string; secret: string; version: string; testers: string[] };

function config(env: Deps['env']): Config | null {
  const id = env('GOOGLE_ADS_CLIENT_ID')?.trim();
  const secret = env('GOOGLE_ADS_CLIENT_SECRET')?.trim();
  if (!id || !secret) return null;
  const v = env('GOOGLE_ADS_API_VERSION')?.trim().replace(/^\/+|\/+$/g, '');
  const testers = (env('GOOGLE_ADS_TESTERS') ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return { id, secret, version: v && /^v\d+$/.test(v) ? v : DEFAULT_VERSION, testers };
}

/** Darf dieser Nutzer verbinden? (Liste leer = alle) */
export function mayConnect(cfg: Config, email: string | null | undefined): boolean {
  return !cfg.testers.length || (!!email && cfg.testers.includes(email.trim().toLowerCase()));
}

const redirectUri = (env: Deps['env']) => `${(env('SUPABASE_URL') ?? '').replace(/\/+$/, '')}/functions/v1/ads/callback`;

/** Darf nach der Anmeldung dorthin zurückgeleitet werden? (Schutz vor fremden Seiten) */
export function allowedReturn(target: string | undefined, env: Deps['env']): boolean {
  if (!target) return false;
  if (target === APP_RETURN) return true;
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return true;
  const configured = env('ADS_APP_ORIGINS') ?? env('SOCIAL_APP_ORIGINS') ?? '';
  const allowed = [...OWN_ORIGINS, ...configured.split(',')].map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
  return url.protocol === 'https:' && allowed.includes(url.origin);
}

/** Datum (JJJJ-MM-TT) in einer Zeitzone – ungültige Zone: Deutschland */
export function dayIn(ms: number, timeZone: string | null | undefined): string {
  const format = (tz: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  try {
    return format(timeZone || 'Europe/Berlin');
  } catch {
    return format('Europe/Berlin');
  }
}

/** Tag minus n Tage (JJJJ-MM-TT) */
export function daysBefore(day: string, n: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) - n * DAY).toISOString().slice(0, 10);
}

const int = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : 0;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};
const dbl = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : 0;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const cid = (v: unknown): string | null => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/-/g, '').trim() : '';
  return /^\d{1,20}$/.test(s) ? s : null;
};

// ---------------------------------------------------------------------------
// Supabase: Nutzer + Datenbank (mit den Rechten des Nutzers)
// ---------------------------------------------------------------------------
type Db = (path: string, init?: { method?: string; body?: unknown; prefer?: string }) => Promise<unknown>;
type User = { id: string; email: string | null; db: Db };

async function currentUser(req: Request, deps: Deps): Promise<User | null> {
  const auth = req.headers.get('Authorization');
  const apikey = req.headers.get('apikey');
  const base = deps.env('SUPABASE_URL');
  if (!auth?.startsWith('Bearer ') || !apikey || !base) return null;
  const res = await deps.fetch(`${base}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  if (!user?.id) return null;
  const db: Db = async (path, init = {}) => {
    const r = await deps.fetch(`${base}/rest/v1/${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: auth,
        apikey,
        'Content-Type': 'application/json',
        ...(init.prefer ? { Prefer: init.prefer } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const raw = await r.text();
    if (!r.ok) {
      let code = '';
      try {
        code = JSON.parse(raw)?.code ?? '';
      } catch {
        // keine JSON-Antwort
      }
      if (['PGRST205', '42P01', 'PGRST106'].includes(code)) throw new Failure(500, 'missing_tables');
      throw new Failure(500, 'db_error', `${r.status} ${raw.slice(0, 200)}`);
    }
    return raw ? JSON.parse(raw) : null;
  };
  return { id: user.id, email: typeof user.email === 'string' ? user.email : null, db };
}

const ACCOUNT_COLUMNS =
  'id,provider,customer_id,login_customer_id,name,currency_code,time_zone,test_account,choices,status,last_error,last_synced_at,created_at,updated_at';

type AccountRow = {
  id: string;
  customer_id: string | null;
  login_customer_id: string | null;
  time_zone: string | null;
  choices: Choice[] | null;
  status: string;
  token_data: string | null;
} & Record<string, unknown>;

// ---------------------------------------------------------------------------
// Google: Anmeldung und Tokens
// ---------------------------------------------------------------------------
export function authorizeUrl(cfg: Config, state: string, env: Deps['env']): string {
  const q = new URLSearchParams({
    client_id: cfg.id,
    redirect_uri: redirectUri(env),
    response_type: 'code',
    scope: SCOPE,
    // Refresh-Token, damit Lunaxora auch später abgleichen kann
    access_type: 'offline',
    // jedes Mal fragen – sonst gibt Google beim zweiten Verbinden keinen neuen Refresh-Token
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `${GOOGLE_AUTH}?${q}`;
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return ((await res.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function tokenRequest(deps: Deps, params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await deps.fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const body = await readJson(res);
  if (!res.ok || typeof body.access_token !== 'string') {
    const error = String(body.error ?? res.status);
    const reconnect = params.grant_type === 'refresh_token' && (error === 'invalid_grant' || res.status === 400 || res.status === 401);
    throw new GoogleError(
      reconnect,
      reconnect
        ? 'Der Google-Zugang ist abgelaufen oder wurde entzogen. Bitte verbinde Google Ads neu.'
        : `Google: ${String(body.error_description ?? error)}`.slice(0, 300),
      error,
    );
  }
  return body;
}

async function exchangeCode(deps: Deps, cfg: Config, code: string, now: number): Promise<Tokens> {
  const body = await tokenRequest(deps, {
    client_id: cfg.id,
    client_secret: cfg.secret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri(deps.env),
  });
  if (typeof body.refresh_token !== 'string') {
    throw new GoogleError(false, 'Google hat keinen dauerhaften Zugang geschickt. Bitte verbinde noch einmal.', 'no_refresh_token');
  }
  return {
    access_token: body.access_token as string,
    refresh_token: body.refresh_token,
    expires_at: now + (int(body.expires_in) || 3600) * 1000,
  };
}

/** Gültigen Zugang liefern – läuft er in 5 Minuten ab, vorher verlängern */
async function freshTokens(deps: Deps, cfg: Config, tokens: Tokens, now: number): Promise<{ tokens: Tokens; refreshed: boolean }> {
  if (tokens.expires_at - now > 5 * 60 * 1000) return { tokens, refreshed: false };
  const body = await tokenRequest(deps, {
    client_id: cfg.id,
    client_secret: cfg.secret,
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token,
  });
  return {
    refreshed: true,
    tokens: {
      access_token: body.access_token as string,
      // Google schickt hier meist keinen neuen Refresh-Token – dann gilt der alte weiter
      refresh_token: typeof body.refresh_token === 'string' ? body.refresh_token : tokens.refresh_token,
      expires_at: now + (int(body.expires_in) || 3600) * 1000,
    },
  };
}

// ---------------------------------------------------------------------------
// Google Ads API (REST)
// ---------------------------------------------------------------------------

/** Fehler der Google Ads API in einen verständlichen Satz übersetzen */
export function adsError(status: number, body: Record<string, unknown>): GoogleError {
  const error = (body.error ?? {}) as { message?: string; status?: string; details?: unknown[] };
  let code = '';
  let message = typeof error.message === 'string' ? error.message : '';
  for (const d of Array.isArray(error.details) ? error.details : []) {
    const first = (d as { errors?: { errorCode?: Record<string, string>; message?: string }[] })?.errors?.[0];
    if (!first) continue;
    code = Object.values(first.errorCode ?? {})[0] ?? '';
    if (first.message) message = first.message;
    break;
  }
  const say = (reconnect: boolean, text: string) => new GoogleError(reconnect, text, code || error.status || String(status));
  if (code === 'NOT_ADS_USER')
    return say(false, 'Zu diesem Google-Konto gibt es kein Google-Ads-Konto. Melde dich mit dem Google-Konto an, mit dem du Google Ads nutzt.');
  if (code === 'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION' || code === 'DEVELOPER_TOKEN_NOT_APPROVED' || code === 'ACTION_NOT_PERMITTED')
    return say(
      false,
      'Google hat Lunaxora bisher nur für Testkonten freigegeben. In der Google Cloud Console muss noch der Explorer- oder Basic-Zugang für die Google Ads API beantragt werden.',
    );
  if (code === 'CUSTOMER_NOT_ENABLED') return say(false, 'Dieses Werbekonto ist deaktiviert oder noch nicht freigeschaltet.');
  if (code === 'USER_PERMISSION_DENIED')
    return say(false, 'Kein Zugriff (mehr) auf dieses Werbekonto. Wähle ein anderes Konto oder verbinde Google Ads neu.');
  if (code === 'OAUTH_TOKEN_REVOKED' || code === 'OAUTH_TOKEN_EXPIRED' || code === 'OAUTH_TOKEN_INVALID' || status === 401)
    return say(true, 'Der Google-Zugang ist abgelaufen oder wurde entzogen. Bitte verbinde Google Ads neu.');
  if (status === 429 || error.status === 'RESOURCE_EXHAUSTED')
    return say(false, 'Google meldet gerade zu viele Abrufe. Versuch es in ein paar Minuten noch einmal.');
  return say(false, `Google Ads: ${message || status}`.slice(0, 300));
}

type Ads = {
  /** GAQL-Abfrage, alle Seiten */
  search: (customerId: string, loginId: string, query: string) => Promise<Record<string, unknown>[]>;
  accessible: () => Promise<string[]>;
};

function adsClient(deps: Deps, cfg: Config, accessToken: string): Ads {
  const base = `${ADS_API}/${cfg.version}`;
  const headers = (loginId?: string) => ({
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    ...(loginId ? { 'login-customer-id': loginId } : {}),
  });
  return {
    async accessible() {
      const res = await deps.fetch(`${base}/customers:listAccessibleCustomers`, { headers: headers() });
      const body = await readJson(res);
      if (!res.ok) throw adsError(res.status, body);
      return ((body.resourceNames ?? []) as unknown[])
        .map((r) => cid(String(r).replace(/^customers\//, '')))
        .filter((id): id is string => !!id);
    },
    async search(customerId, loginId, query) {
      const rows: Record<string, unknown>[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const res = await deps.fetch(`${base}/customers/${customerId}/googleAds:search`, {
          method: 'POST',
          headers: headers(loginId),
          body: JSON.stringify({ query, ...(pageToken ? { pageToken } : {}) }),
        });
        const body = await readJson(res);
        if (!res.ok) throw adsError(res.status, body);
        rows.push(...((body.results ?? []) as Record<string, unknown>[]));
        pageToken = typeof body.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : undefined;
        if (!pageToken) break;
      }
      return rows;
    },
  };
}

/** Ein Werbekonto zur Auswahl. login = Konto, über das zugegriffen wird (Verwaltungskonto oder das Konto selbst) */
export type Choice = { id: string; name: string | null; login: string; manager_name?: string | null; test?: boolean };

const CUSTOMER_QUERY =
  'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager, customer.test_account, customer.status FROM customer LIMIT 1';
const CLIENTS_QUERY =
  "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.test_account, customer_client.status, customer_client.level FROM customer_client WHERE customer_client.manager = false AND customer_client.status = 'ENABLED'";

type CustomerInfo = {
  id: string;
  name: string | null;
  currency: string | null;
  time_zone: string | null;
  manager: boolean;
  test: boolean;
  status: string | null;
};

export function readCustomer(row: Record<string, unknown> | undefined): CustomerInfo | null {
  const c = (row?.customer ?? {}) as Record<string, unknown>;
  const id = cid(c.id);
  if (!id) return null;
  return {
    id,
    name: str(c.descriptiveName, 200),
    currency: str(c.currencyCode, 10),
    time_zone: str(c.timeZone, 100),
    manager: c.manager === true,
    test: c.testAccount === true,
    status: str(c.status, 30),
  };
}

/** Alle Werbekonten, die man mit diesem Google-Konto auswählen kann (Verwaltungskonten aufgelöst) */
async function listChoices(ads: Ads): Promise<{ choices: Choice[]; problem?: GoogleError }> {
  const ids = (await ads.accessible()).slice(0, MAX_ACCESSIBLE);
  const choices = new Map<string, Choice>();
  let problem: GoogleError | undefined;
  for (const id of ids) {
    try {
      const info = readCustomer((await ads.search(id, id, CUSTOMER_QUERY))[0]);
      if (!info) continue;
      if (!info.manager) {
        if (info.status && info.status !== 'ENABLED') continue;
        choices.set(info.id, { id: info.id, name: info.name, login: id, test: info.test });
        continue;
      }
      for (const row of await ads.search(id, id, CLIENTS_QUERY)) {
        const c = (row.customerClient ?? {}) as Record<string, unknown>;
        const clientId = cid(c.id);
        if (!clientId || c.manager === true || choices.has(clientId)) continue;
        choices.set(clientId, {
          id: clientId,
          name: str(c.descriptiveName, 200),
          login: id,
          manager_name: info.name,
          test: c.testAccount === true,
        });
      }
    } catch (e) {
      if (!(e instanceof GoogleError)) throw e;
      if (e.reconnect) throw e;
      // dieses Konto geht nicht (z. B. gekündigt) – die anderen trotzdem anbieten
      problem ??= e;
    }
  }
  return { choices: [...choices.values()].slice(0, MAX_CHOICES), problem };
}

const CAMPAIGNS_QUERY =
  "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros FROM campaign WHERE campaign.status != 'REMOVED'";
export const statsQuery = (from: string, to: string) =>
  'SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, segments.date, ' +
  'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value ' +
  `FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}'`;

export type CampaignRow = { campaign_id: string; name: string | null; status: string | null; channel: string | null; budget_micros: number | null };
export type StatRow = {
  campaign_id: string;
  day: string;
  impressions: number;
  clicks: number;
  cost_micros: number;
  conversions: number;
  conversions_value: number;
};

/** Antworten von Google in Zeilen für die Datenbank umwandeln (fehlende Zahlen = 0) */
export function toRows(campaignResults: Record<string, unknown>[], statResults: Record<string, unknown>[]) {
  const campaigns = new Map<string, CampaignRow>();
  const merge = (row: Record<string, unknown>, budget: boolean) => {
    const c = (row.campaign ?? {}) as Record<string, unknown>;
    const id = cid(c.id);
    if (!id) return null;
    const before = campaigns.get(id);
    const b = (row.campaignBudget ?? {}) as Record<string, unknown>;
    campaigns.set(id, {
      campaign_id: id,
      name: str(c.name, 300) ?? before?.name ?? null,
      status: str(c.status, 30) ?? before?.status ?? null,
      channel: str(c.advertisingChannelType, 40) ?? before?.channel ?? null,
      budget_micros: budget && b.amountMicros !== undefined ? int(b.amountMicros) : (before?.budget_micros ?? null),
    });
    return id;
  };
  for (const row of campaignResults) merge(row, true);
  const stats = new Map<string, StatRow>();
  for (const row of statResults) {
    const id = merge(row, false);
    const day = (row.segments as { date?: unknown } | undefined)?.date;
    if (!id || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const m = (row.metrics ?? {}) as Record<string, unknown>;
    const key = `${id}|${day}`;
    const prev = stats.get(key);
    stats.set(key, {
      campaign_id: id,
      day,
      impressions: (prev?.impressions ?? 0) + int(m.impressions),
      clicks: (prev?.clicks ?? 0) + int(m.clicks),
      cost_micros: (prev?.cost_micros ?? 0) + int(m.costMicros),
      conversions: Math.round(((prev?.conversions ?? 0) + dbl(m.conversions)) * 100) / 100,
      conversions_value: Math.round(((prev?.conversions_value ?? 0) + dbl(m.conversionsValue)) * 100) / 100,
    });
  }
  return { campaigns: [...campaigns.values()], stats: [...stats.values()] };
}

// ---------------------------------------------------------------------------
// Ablauf
// ---------------------------------------------------------------------------
const patchAccount = async (user: User, id: string, patch: Record<string, unknown>) => {
  const rows = (await user.db(`ads_accounts?id=eq.${id}&select=${ACCOUNT_COLUMNS}`, {
    method: 'PATCH',
    body: patch,
    prefer: 'return=representation',
  })) as Record<string, unknown>[];
  // Zugangsdaten nie an die App zurückgeben
  return rows?.[0] ? withoutTokens(rows[0] as AccountRow) : null;
};

async function insertChunks(user: User, table: string, rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += 1000) {
    await user.db(table, { method: 'POST', body: rows.slice(i, i + 1000), prefer: 'return=minimal' });
  }
}

/** Kampagnen und Zahlen der letzten 90 Tage holen und speichern */
async function syncAccount(
  deps: Deps,
  cfg: Config,
  user: User,
  account: AccountRow,
  now: number,
  given?: Tokens,
): Promise<{ account: Record<string, unknown> | null; campaigns: number; days: number; error?: string }> {
  const fail = async (reconnect: boolean, message: string) => ({
    account: await patchAccount(user, account.id, {
      status: reconnect ? 'reconnect' : account.status === 'choose' ? 'choose' : 'ok',
      last_error: message.slice(0, 500),
    }),
    campaigns: 0,
    days: 0,
    error: message,
  });

  const stored = given ?? (await openTokens(account.token_data, cfg.secret, aadFor(user.id)));
  if (!stored) return fail(true, 'Der Zugang ist nicht mehr gültig. Bitte verbinde Google Ads neu.');
  if (!account.customer_id || account.status === 'choose') return { account: null, campaigns: 0, days: 0 };
  const customerId = account.customer_id;
  const loginId = account.login_customer_id ?? customerId;

  try {
    const { tokens, refreshed } = await freshTokens(deps, cfg, stored, now);
    const ads = adsClient(deps, cfg, tokens.access_token);
    const to = dayIn(now, account.time_zone);
    const from = daysBefore(to, SYNC_DAYS - 1);
    const campaignResults = await ads.search(customerId, loginId, CAMPAIGNS_QUERY);
    const statResults = await ads.search(customerId, loginId, statsQuery(from, to));
    const { campaigns, stats } = toRows(campaignResults, statResults);

    // Kampagnen: aktueller Stand ersetzt den alten
    await user.db(`ads_campaigns?account_id=eq.${account.id}`, { method: 'DELETE', prefer: 'return=minimal' });
    const syncedAt = new Date(now).toISOString();
    await insertChunks(
      user,
      'ads_campaigns',
      campaigns.map((c) => ({ ...c, account_id: account.id, synced_at: syncedAt })),
    );
    // Zahlen: den ganzen Zeitraum neu schreiben (Google korrigiert Conversions nachträglich)
    await user.db(`ads_campaign_stats?account_id=eq.${account.id}&day=gte.${from}`, { method: 'DELETE', prefer: 'return=minimal' });
    await insertChunks(
      user,
      'ads_campaign_stats',
      stats.map((s) => ({ ...s, account_id: account.id })),
    );

    const saved = await patchAccount(user, account.id, {
      ...(refreshed || given ? { token_data: await sealTokens(tokens, cfg.secret, aadFor(user.id)) } : {}),
      status: 'ok',
      last_error: null,
      last_synced_at: syncedAt,
    });
    return { account: saved, campaigns: campaigns.length, days: new Set(stats.map((s) => s.day)).size };
  } catch (e) {
    if (e instanceof GoogleError) return fail(e.reconnect, e.message);
    throw e;
  }
}

/** Gewähltes Werbekonto übernehmen: Name, Währung und Zeitzone bei Google nachlesen */
async function chooseAccount(deps: Deps, cfg: Config, user: User, account: AccountRow, choice: Choice, now: number, given?: Tokens) {
  const stored = given ?? (await openTokens(account.token_data, cfg.secret, aadFor(user.id)));
  if (!stored) throw new GoogleError(true, 'Der Zugang ist nicht mehr gültig. Bitte verbinde Google Ads neu.');
  const { tokens, refreshed } = await freshTokens(deps, cfg, stored, now);
  const info = readCustomer((await adsClient(deps, cfg, tokens.access_token).search(choice.id, choice.login, CUSTOMER_QUERY))[0]);
  if (account.customer_id && account.customer_id !== choice.id) {
    // anderes Konto: alte Kampagnen und Zahlen weg
    await user.db(`ads_campaign_stats?account_id=eq.${account.id}`, { method: 'DELETE', prefer: 'return=minimal' });
    await user.db(`ads_campaigns?account_id=eq.${account.id}`, { method: 'DELETE', prefer: 'return=minimal' });
  }
  const saved = await patchAccount(user, account.id, {
    customer_id: choice.id,
    login_customer_id: choice.login,
    name: info?.name ?? choice.name,
    currency_code: info?.currency ?? null,
    time_zone: info?.time_zone ?? null,
    test_account: info?.test ?? !!choice.test,
    status: 'ok',
    last_error: null,
    ...(refreshed || given ? { token_data: await sealTokens(tokens, cfg.secret, aadFor(user.id)) } : {}),
  });
  return {
    row: {
      ...account,
      customer_id: choice.id,
      login_customer_id: choice.login,
      time_zone: info?.time_zone ?? null,
      status: 'ok',
    } as AccountRow,
    saved,
    tokens,
  };
}

function withoutTokens(account: AccountRow): Record<string, unknown> {
  const visible: Record<string, unknown> = { ...account };
  delete visible.token_data;
  return visible;
}

/** Zugang bei Google zurückziehen (best effort) */
async function revokeToken(deps: Deps, token: string): Promise<void> {
  await deps
    .fetch(GOOGLE_REVOKE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
    })
    .catch(() => null);
}

const readChoices = (raw: unknown): Choice[] =>
  (Array.isArray(raw) ? raw : []).filter((c): c is Choice => !!c && typeof c === 'object' && !!cid(c.id) && !!cid(c.login));

export async function handleRequest(req: Request, deps: Deps): Promise<Response> {
  const now = deps.now?.() ?? Date.now();
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const cfg = config(deps.env);

  // Rückleitung von Google (ohne Anmeldung – im Browserfenster der Anmeldung)
  if (req.method === 'GET') {
    const url = new URL(req.url);
    if (!url.pathname.replace(/\/+$/, '').endsWith('/callback')) return text(404, 'Nicht gefunden');
    const state = url.searchParams.get('state') ?? '';
    const payload = state ? await readState(state, cfg?.secret, now) : null;
    if (payload?.r && allowedReturn(payload.r, deps.env)) {
      const back = new URL(payload.r);
      for (const key of ['code', 'state', 'error', 'error_description']) {
        const value = url.searchParams.get(key);
        if (value) back.searchParams.set(`ads_${key}`, value);
      }
      return new Response(null, { status: 302, headers: { Location: back.toString() } });
    }
    return text(200, 'Lunaxora: Die Anmeldung bei Google ist abgeschlossen. Du kannst dieses Fenster schließen und in der App weitermachen.');
  }
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const user = await currentUser(req, deps);
  if (!user) return json(401, { error: 'not_signed_in' });

  let body: { action?: unknown; code?: unknown; state?: unknown; return_to?: unknown; customer_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'invalid_body' });
  }
  if (!body || typeof body !== 'object') return json(400, { error: 'invalid_body' });

  const loadAccount = async (): Promise<AccountRow | null> => {
    const rows = (await user.db(`ads_accounts?provider=eq.google_ads&select=${ACCOUNT_COLUMNS},token_data`)) as AccountRow[];
    return rows?.[0] ?? null;
  };

  try {
    switch (body.action) {
      case 'status':
        return json(200, {
          configured: !!cfg,
          available: !!cfg && mayConnect(cfg, user.email),
          redirect_uri: redirectUri(deps.env),
        });

      case 'start': {
        if (!cfg) return json(400, { error: 'not_configured' });
        if (!mayConnect(cfg, user.email)) return json(403, { error: 'not_available' });
        const returnTo = typeof body.return_to === 'string' ? body.return_to : undefined;
        if (returnTo && !allowedReturn(returnTo, deps.env)) return json(400, { error: 'return_not_allowed' });
        const state = await signState(
          { u: user.id, n: b64u(crypto.getRandomValues(new Uint8Array(12))), t: now, ...(returnTo ? { r: returnTo } : {}) },
          cfg.secret,
        );
        return json(200, { url: authorizeUrl(cfg, state, deps.env), state, redirect_uri: redirectUri(deps.env) });
      }

      case 'finish': {
        if (!cfg) return json(400, { error: 'not_configured' });
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        const payload = typeof body.state === 'string' ? await readState(body.state, cfg.secret, now) : null;
        if (!code || !payload || payload.u !== user.id) return json(400, { error: 'invalid_state' });

        let tokens: Tokens;
        try {
          tokens = await exchangeCode(deps, cfg, code, now);
        } catch (e) {
          if (e instanceof GoogleError) return json(502, { error: 'google_error', detail: e.message });
          throw e;
        }
        const revoke = () => revokeToken(deps, tokens.refresh_token);
        let found: { choices: Choice[]; problem?: GoogleError };
        try {
          found = await listChoices(adsClient(deps, cfg, tokens.access_token));
        } catch (e) {
          if (!(e instanceof GoogleError)) throw e;
          // Zugang gleich wieder zurückgeben – ohne Werbekonto nützt er nichts
          await revoke();
          return json(502, { error: 'google_error', detail: e.message });
        }
        if (!found.choices.length) {
          await revoke();
          return json(502, {
            error: 'google_error',
            detail: found.problem?.message ?? 'Mit diesem Google-Konto ist kein aktives Google-Ads-Konto verbunden.',
          });
        }

        const previous = await loadAccount();
        // nur leere Spalten mitschicken, die es noch nicht gibt – ein schon gewähltes Konto bleibt stehen
        const rows = (await user.db(`ads_accounts?on_conflict=user_id,provider&select=${ACCOUNT_COLUMNS},token_data`, {
          method: 'POST',
          body: {
            provider: 'google_ads',
            choices: found.choices,
            token_data: await sealTokens(tokens, cfg.secret, aadFor(user.id)),
            status: 'choose',
            last_error: null,
          },
          prefer: 'resolution=merge-duplicates,return=representation',
        })) as AccountRow[];
        const account = rows?.[0];
        if (!account) return json(500, { error: 'db_error', detail: 'Konto nicht gespeichert' });

        // nur ein Werbekonto – oder das bisher gewählte ist wieder dabei: gleich auswählen und abgleichen
        const pick =
          found.choices.length === 1 ? found.choices[0] : found.choices.find((c) => c.id === previous?.customer_id);
        if (pick) {
          try {
            const chosen = await chooseAccount(deps, cfg, user, account, pick, now, tokens);
            const synced = await syncAccount(deps, cfg, user, chosen.row, now, chosen.tokens);
            return json(200, { account: synced.account ?? chosen.saved, campaigns: synced.campaigns, warning: synced.error });
          } catch (e) {
            if (!(e instanceof GoogleError)) throw e;
            const saved = await patchAccount(user, account.id, { last_error: e.message.slice(0, 500) });
            return json(200, { account: saved, warning: e.message });
          }
        }
        return json(200, { account: withoutTokens(account), choose: true });
      }

      case 'choose': {
        if (!cfg) return json(400, { error: 'not_configured' });
        const account = await loadAccount();
        if (!account) return json(404, { error: 'not_connected' });
        const id = cid(body.customer_id);
        const choice = readChoices(account.choices).find((c) => c.id === id);
        if (!choice) return json(400, { error: 'unknown_customer' });
        try {
          const chosen = await chooseAccount(deps, cfg, user, account, choice, now);
          const synced = await syncAccount(deps, cfg, user, chosen.row, now, chosen.tokens);
          return json(200, { account: synced.account ?? chosen.saved, campaigns: synced.campaigns, warning: synced.error });
        } catch (e) {
          if (!(e instanceof GoogleError)) throw e;
          const saved = await patchAccount(user, account.id, {
            ...(e.reconnect ? { status: 'reconnect' } : {}),
            last_error: e.message.slice(0, 500),
          });
          return json(200, { account: saved, warning: e.message });
        }
      }

      case 'sync': {
        if (!cfg) return json(400, { error: 'not_configured' });
        const account = await loadAccount();
        if (!account) return json(200, { account: null });
        const r = await syncAccount(deps, cfg, user, account, now);
        return json(200, { account: r.account, campaigns: r.campaigns, days: r.days, error: r.error });
      }

      case 'disconnect': {
        const account = await loadAccount();
        // Zugang auch bei Google zurückziehen (best effort)
        if (account && cfg) {
          const tokens = await openTokens(account.token_data, cfg.secret, aadFor(user.id));
          if (tokens) await revokeToken(deps, tokens.refresh_token);
        }
        await user.db('ads_accounts?provider=eq.google_ads', { method: 'DELETE', prefer: 'return=minimal' });
        return json(200, { ok: true });
      }

      default:
        return json(400, { error: 'unknown_action' });
    }
  } catch (e) {
    if (e instanceof Failure) return json(e.status, { error: e.code, detail: e.detail });
    console.error('ads', e);
    return json(500, { error: 'unexpected', detail: String((e as Error)?.message ?? e).slice(0, 200) });
  }
}

// Im Supabase-Edge-Runtime (Deno) starten; in Tests wird nur handleRequest benutzt.
declare const Deno:
  | { serve?: (h: (req: Request) => Promise<Response>) => void; env: { get(key: string): string | undefined } }
  | undefined;
if (typeof Deno !== 'undefined' && Deno?.serve) {
  Deno.serve((req) => handleRequest(req, { env: (k) => Deno!.env.get(k), fetch }));
}
