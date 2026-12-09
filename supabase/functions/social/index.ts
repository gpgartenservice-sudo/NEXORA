/**
 * Lunaxora – TikTok & Instagram verbinden (Supabase Edge Function "social")
 *
 * - Anmeldung über die offiziellen Login-Seiten von TikTok bzw. Instagram (OAuth).
 *   Lunaxora bekommt nur Lese-Rechte: Profil, Follower, Videos/Posts und deren Zahlen.
 * - Die Zugangsdaten (Tokens) werden verschlüsselt in der Datenbank gespeichert;
 *   entschlüsseln kann sie nur diese Funktion (Schlüssel aus dem App-Secret der Plattform).
 * - "sync" holt Profilzahlen und die neuesten Videos/Posts und speichert sie mit den
 *   Rechten des angemeldeten Nutzers (Row Level Security bleibt aktiv).
 * - Verbindungen gehören der FIRMA (Spalte user_id = Firmen-ID, Skript 20261222090000_konten_pro_firma.sql):
 *   je Firma ein TikTok- und ein Instagram-Konto. Die offene Firma kommt mit der Kopfzeile
 *   x-lunaxora-company und wird bei jeder Datenbank-Anfrage mitgeschickt; die Datenbank prüft sie
 *   (nexora_workspace). Beim Abschluss der Anmeldung gilt die Firma aus dem signierten Status,
 *   nicht die gerade offene.
 * - Verbinden, Aktualisieren und Trennen nur mit dem Team-Recht Social Media „bearbeiten“
 *   (Inhaber und Mitgründer immer) – sonst 403 role_forbidden, bevor TikTok/Instagram etwas merkt.
 *   Nennt die Kopfzeile eine Firma, auf die man keinen Zugriff (mehr) hat, antworten start, sync und
 *   disconnect mit 403 company_forbidden – statt still in der Standard-Firma zu arbeiten.
 * - Nur der Schreibschutz der Datenbank (role_forbidden:…, Code PT403) wird 403 role_forbidden;
 *   andere Ablehnungen (z. B. Row Level Security 42501) bleiben db_error.
 * - "disconnect" meldet revoked: true nur, wenn TikTok das Zurückziehen des Zugangs bestätigt hat;
 *   false, wenn nicht zurückgezogen wurde (Instagram, dasselbe Konto noch in einer anderen Firma,
 *   Zugang nicht lesbar, nichts verbunden) oder TikTok abgelehnt bzw. nicht geantwortet hat.
 * - Die Tokens sind an die Firma gebunden (AAD „<Firmen-ID>:<Plattform>“). Bestehende Verbindungen
 *   liegen in der Hauptfirma (Firmen-ID = Nutzer-ID) und bleiben dadurch unverändert lesbar.
 * - Läuft auch noch mit der alten Datenbank (vor dem Skript): Hauptfirma wie bisher; fehlt die
 *   Funktion social_account_shared, wird beim Trennen wie bisher bei TikTok zurückgezogen.
 *
 * Einrichtung: siehe supabase/README.md (Abschnitt "TikTok & Instagram verbinden").
 * Geheimnisse (Supabase -> Edge Functions -> Secrets):
 *   TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET      (für TikTok)
 *   INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET       (für Instagram)
 *   SOCIAL_APP_ORIGINS   (optional) Web-Adressen der App für die Rückleitung, mit Komma getrennt
 *   TIKTOK_SCOPES / INSTAGRAM_SCOPES (optional) abweichende Berechtigungen
 *   INSTAGRAM_API_VERSION (optional) z. B. v25.0 – Standard: Version der Meta-App
 */

type Platform = 'tiktok' | 'instagram';
type Deps = {
  env: (key: string) => string | undefined;
  fetch: typeof fetch;
  now?: () => number;
};

const PLATFORMS: Platform[] = ['tiktok', 'instagram'];
const TIKTOK_SCOPES = 'user.info.basic,user.info.profile,user.info.stats,video.list';
const INSTAGRAM_SCOPES = 'instagram_business_basic,instagram_business_manage_insights';
const TIKTOK_PROFILE_FIELDS =
  'open_id,avatar_url,display_name,username,profile_deep_link,follower_count,following_count,likes_count,video_count';
const TIKTOK_BASIC_FIELDS = 'open_id,avatar_url,display_name';
/**
 * Bestätigungsdateien von TikTok (Developer-Portal › URL properties): TikTok prüft damit, dass die
 * Rückleitungs-Adresse uns gehört. Dateiname → Inhalt, genau wie in der heruntergeladenen Datei.
 * Nicht geheim – die Datei ist absichtlich öffentlich abrufbar.
 */
const TIKTOK_VERIFICATION = new Map<string, string>([
  ['tiktok8dNMQMbxTA4JNvPNsbsLdmVIDnjddSwV.txt', 'tiktok-developers-site-verification=8dNMQMbxTA4JNvPNsbsLdmVIDnjddSwV'],
]);
const TIKTOK_VIDEO_FIELDS =
  'id,title,video_description,create_time,cover_image_url,share_url,view_count,like_count,comment_count,share_count';
const TIKTOK_PAGES = 3; // je 20 Videos
const INSTAGRAM_MEDIA_LIMIT = 50;
const INSTAGRAM_INSIGHTS_FOR = 25; // Zahlen (Aufrufe, Gespeichert, Geteilt) für die neuesten Posts
const STATE_MAX_AGE = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-lunaxora-company',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const text = (status: number, body: string) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
/** Kein Recht „bearbeiten“ für Social Media in dieser Firma */
const forbidden = () => json(403, { error: 'role_forbidden', area: 'social' });

/**
 * Offene Firma der App (mehrere Firmen pro Konto, Skript 20261127090000_mehrere_firmen.sql)
 * an die Datenbank weiterreichen – sonst sieht die Datenbank nur die Standard-Firma.
 */
const COMPANY_HEADER = 'x-lunaxora-company';
const COMPANY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function companyHeader(req: Request): Record<string, string> {
  const id = req.headers.get(COMPANY_HEADER)?.trim();
  return id && COMPANY_ID.test(id) ? { [COMPANY_HEADER]: id } : {};
}

/**
 * Schreibschutz der Datenbank (Trigger nexora_guard_write: „role_forbidden:<Bereich>“, Code PT403)?
 * Nur das wird 403 role_forbidden. Andere Ablehnungen – Row Level Security (42501, z. B. Zeile einer
 * anderen Firma) oder PT403 mit anderer Meldung – sind kein fehlendes Team-Recht und bleiben db_error.
 */
const roleDenied = (code: string, message: string) => message.startsWith('role_forbidden') || (code === 'PT403' && !message);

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
  const params = { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('nexora-social-v1'), info: enc.encode(purpose) };
  return purpose === 'state'
    ? crypto.subtle.deriveKey(params, base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify'])
    : crypto.subtle.deriveKey(params, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** u = Nutzer, c = Firma (aus nexora_workspace beim Start), p = Plattform, n = Zufall, t = Zeit, r = Rückleitung */
type StatePayload = { u: string; c: string; p: Platform; n: string; t: number; r?: string };

export async function signState(payload: StatePayload, secret: string): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await derive(secret, 'state'), enc.encode(body));
  return `${body}.${b64u(new Uint8Array(sig))}`;
}

export async function readState(
  state: string,
  secretFor: (p: Platform) => string | undefined,
  now: number,
): Promise<StatePayload | null> {
  const [body, sig, extra] = state.split('.');
  if (!body || !sig || extra !== undefined) return null;
  let payload: StatePayload;
  try {
    payload = JSON.parse(dec.decode(fromB64u(body)));
  } catch {
    return null;
  }
  if (!payload || !PLATFORMS.includes(payload.p) || typeof payload.u !== 'string' || typeof payload.t !== 'number')
    return null;
  // ohne Firma (Status von vor den Verbindungen pro Firma, höchstens 15 Minuten alt): ungültig
  if (typeof payload.c !== 'string' || !COMPANY_ID.test(payload.c)) return null;
  const secret = secretFor(payload.p);
  if (!secret) return null;
  let valid = false;
  try {
    valid = await crypto.subtle.verify('HMAC', await derive(secret, 'state'), fromB64u(sig), enc.encode(body));
  } catch {
    return null;
  }
  if (!valid || now - payload.t > STATE_MAX_AGE || payload.t > now + 60_000) return null;
  return payload;
}

export type Tokens = { access_token: string; refresh_token?: string; expires_at: number; refresh_expires_at?: number };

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
    return JSON.parse(dec.decode(plain));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Konfiguration
// ---------------------------------------------------------------------------
type Config = { id: string; secret: string; scopes: string };

function config(platform: Platform, env: Deps['env']): Config | null {
  const [id, secret] =
    platform === 'tiktok'
      ? [env('TIKTOK_CLIENT_KEY'), env('TIKTOK_CLIENT_SECRET')]
      : [env('INSTAGRAM_APP_ID'), env('INSTAGRAM_APP_SECRET')];
  if (!id?.trim() || !secret?.trim()) return null;
  const scopes = (platform === 'tiktok' ? env('TIKTOK_SCOPES') : env('INSTAGRAM_SCOPES'))?.trim();
  return {
    id: id.trim(),
    secret: secret.trim(),
    scopes: scopes || (platform === 'tiktok' ? TIKTOK_SCOPES : INSTAGRAM_SCOPES),
  };
}

const redirectUri = (env: Deps['env']) => `${(env('SUPABASE_URL') ?? '').replace(/\/+$/, '')}/functions/v1/social/callback`;

/** Rückleitung in die Handy-App (das Anmeldefenster des iPhones fängt sie ab) */
const APP_RETURN = 'nexora://social';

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
  const allowed = (env('SOCIAL_APP_ORIGINS') ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return url.protocol === 'https:' && allowed.includes(url.origin);
}

/** Datum in Deutschland (für den Follower-Verlauf: ein Eintrag pro Tag) */
export function berlinDay(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null;
/** Höchstens `max` UTF-16-Einheiten, aber nie ein halbes Emoji am Ende (das lehnen Datenbank/APIs ab) */
const clipUnits = (s: string, max: number): string => {
  if (s.length <= max) return s;
  const cut = s.slice(0, Math.max(0, max));
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
};
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? clipUnits(v.trim(), max) : null);

// ---------------------------------------------------------------------------
// Supabase: Nutzer + Datenbank (mit den Rechten des Nutzers)
// ---------------------------------------------------------------------------
type DbInit = { method?: string; body?: unknown; prefer?: string };
type Db = (path: string, init?: DbInit) => Promise<unknown>;
/** Antwort einer Datenbank-Funktion (rpc) – Fehler werden zurückgegeben, nicht geworfen */
type RpcResult = { ok: boolean; status: number; code: string; data: unknown };
type User = {
  id: string;
  db: Db;
  rpc: (name: string, args?: Record<string, unknown>) => Promise<RpcResult>;
  /** dieselbe Anmeldung, aber fest für diese Firma (Kopfzeile x-lunaxora-company statt der aus der Anfrage) */
  inCompany: (company: string) => User;
};

async function currentUser(req: Request, deps: Deps): Promise<User | null> {
  const auth = req.headers.get('Authorization');
  const apikey = req.headers.get('apikey');
  const base = deps.env('SUPABASE_URL');
  if (!auth?.startsWith('Bearer ') || !apikey || !base) return null;
  const res = await deps.fetch(`${base}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  if (!user?.id) return null;

  const make = (company: Record<string, string>): User => {
    // jede Anfrage an die Datenbank trägt die Firma mit (rest/v1 und rpc)
    const send = async (path: string, init: DbInit) => {
      const r = await deps.fetch(`${base}/rest/v1/${path}`, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: auth,
          apikey,
          'Content-Type': 'application/json',
          ...company,
          ...(init.prefer ? { Prefer: init.prefer } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
      const raw = await r.text();
      let code = '';
      let message = '';
      if (!r.ok) {
        try {
          const err = JSON.parse(raw);
          code = typeof err?.code === 'string' ? err.code : '';
          message = typeof err?.message === 'string' ? err.message : '';
        } catch {
          // keine JSON-Antwort
        }
      }
      return { ok: r.ok, status: r.status, raw, code, message };
    };
    const db: Db = async (path, init = {}) => {
      const r = await send(path, init);
      if (!r.ok) {
        // Schreibschutz der Datenbank (Trigger nexora_guard_write): kein Recht „bearbeiten“
        if (roleDenied(r.code, r.message)) throw new Failure(403, 'role_forbidden');
        if (['PGRST205', '42P01', 'PGRST106'].includes(r.code)) throw new Failure(500, 'missing_tables');
        throw new Failure(500, 'db_error', `${r.status} ${r.raw.slice(0, 200)}`);
      }
      return r.raw ? JSON.parse(r.raw) : null;
    };
    const rpc: User['rpc'] = async (name, args = {}) => {
      const r = await send(`rpc/${name}`, { method: 'POST', body: args }).catch(() => null);
      if (!r) return { ok: false, status: 0, code: '', data: null };
      let data: unknown = null;
      if (r.ok && r.raw) {
        try {
          data = JSON.parse(r.raw);
        } catch {
          return { ok: false, status: r.status, code: 'invalid_json', data: null };
        }
      }
      return { ok: r.ok, status: r.status, code: r.code, data };
    };
    return { id: user.id, db, rpc, inCompany: (id) => make({ [COMPANY_HEADER]: id }) };
  };
  return make(companyHeader(req));
}

/** Für welche Firma? (Kopfzeile x-lunaxora-company, geprüft in der Datenbank – ohne gültige Kopfzeile: Standard-Firma) */
async function workspaceOf(user: User): Promise<string> {
  const r = await user.rpc('nexora_workspace');
  if (!r.ok || typeof r.data !== 'string' || !COMPANY_ID.test(r.data)) {
    console.error('nexora_workspace', r.status, r.code);
    throw new Failure(502, 'workspace_error');
  }
  return r.data.toLowerCase();
}

/** Recht im Team: Social Media „bearbeiten“ (Verbinden, Aktualisieren, Trennen) */
async function mayWrite(user: User): Promise<boolean> {
  const r = await user.rpc('nexora_may', { p_area: 'social', p_level: 'write' });
  if (r.ok) return r.data === true;
  // 404 = Team-Skript fehlt (dann gibt es auch keine Rollen)
  if (r.status === 404) return true;
  console.error('nexora_may', r.status, r.code);
  throw new Failure(502, 'role_check_error');
}

/**
 * Ist dasselbe Konto (Plattform + Konto-ID) noch in einer anderen Firma verbunden? Dann den Zugang
 * bei TikTok nicht zurückziehen – sonst wäre er auch dort weg. Fehlt die Funktion (Skript
 * 20261222090000_konten_pro_firma.sql noch nicht ausgeführt) oder klappt die Abfrage nicht: wie bisher
 * zurückziehen.
 */
async function accountShared(user: User, id: string): Promise<boolean> {
  const r = await user.rpc('social_account_shared', { p_account: id });
  return r.ok && r.data === true;
}

const ACCOUNT_COLUMNS =
  'id,platform,external_id,username,display_name,avatar_url,profile_url,followers,following,likes,media_count,status,last_error,last_synced_at,created_at,updated_at';
/** Spalten für Konten, deren Tokens gebraucht werden (user_id = Firma, Teil des AAD) */
const TOKEN_COLUMNS = 'id,user_id,platform,token_data';

type AccountRow = { id: string; user_id: string; platform: Platform; token_data: string | null } & Record<string, unknown>;

// ---------------------------------------------------------------------------
// Plattformen
// ---------------------------------------------------------------------------
type Profile = {
  external_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  profile_url: string | null;
  followers: number | null;
  following: number | null;
  likes: number | null;
  media_count: number | null;
};

export type Video = {
  external_id: string;
  caption: string | null;
  url: string | null;
  thumbnail_url: string | null;
  media_type: 'video' | 'carousel' | 'image' | 'story';
  published_at: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
};

/** Fehler der Plattform. reconnect = Zugang ungültig/entzogen */
class PlatformError extends Error {
  reconnect: boolean;
  code?: string;
  constructor(reconnect: boolean, message: string, code?: string) {
    super(message);
    this.reconnect = reconnect;
    this.code = code;
  }
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) ?? {};
  } catch {
    return {};
  }
}

// --- TikTok -----------------------------------------------------------------
const TIKTOK_API = 'https://open.tiktokapis.com';

async function tiktokToken(deps: Deps, cfg: Config, params: Record<string, string>, now: number): Promise<{ tokens: Tokens; openId?: string }> {
  const res = await deps.fetch(`${TIKTOK_API}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams({ client_key: cfg.id, client_secret: cfg.secret, ...params }),
  });
  const body = await readJson(res);
  if (!res.ok || typeof body.access_token !== 'string') {
    const reason = String(body.error_description ?? body.error ?? res.status);
    throw new PlatformError(params.grant_type === 'refresh_token', clipUnits(`TikTok: ${reason}`, 300));
  }
  return {
    openId: typeof body.open_id === 'string' ? body.open_id : undefined,
    tokens: {
      access_token: body.access_token,
      refresh_token: typeof body.refresh_token === 'string' ? body.refresh_token : undefined,
      expires_at: now + (num(body.expires_in) ?? 86400) * 1000,
      refresh_expires_at: num(body.refresh_expires_in) ? now + num(body.refresh_expires_in)! * 1000 : undefined,
    },
  };
}

async function tiktokApi(deps: Deps, token: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await deps.fetch(`${TIKTOK_API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await readJson(res);
  const error = (data.error ?? {}) as { code?: string; message?: string };
  if (!res.ok || (error.code && error.code !== 'ok')) {
    const reconnect = res.status === 401 || error.code === 'access_token_invalid' || error.code === 'scope_not_authorized';
    throw new PlatformError(
      reconnect,
      clipUnits(`TikTok: ${error.code ?? res.status} ${error.message ?? ''}`.trim(), 300),
      error.code,
    );
  }
  return (data.data ?? {}) as Record<string, unknown>;
}

/**
 * Zugang bei TikTok zurückziehen (best effort). true nur, wenn TikTok es bestätigt hat (2xx ohne
 * Fehler – TikTok meldet Fehler teils mit Status 200 im Feld error); sonst false, nie ein Abbruch.
 */
async function tiktokRevoke(deps: Deps, cfg: Config, token: string): Promise<boolean> {
  const res = await deps
    .fetch(`${TIKTOK_API}/v2/oauth/revoke/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_key: cfg.id, client_secret: cfg.secret, token }),
    })
    .catch(() => null);
  if (!res?.ok) return false;
  const error = (await readJson(res)).error;
  return !error || (typeof error === 'object' && (error as { code?: unknown }).code === 'ok');
}

async function tiktokProfile(deps: Deps, token: string): Promise<Profile> {
  let user: Record<string, unknown>;
  try {
    user = (await tiktokApi(deps, token, `/v2/user/info/?fields=${TIKTOK_PROFILE_FIELDS}`)).user as Record<string, unknown>;
  } catch (e) {
    // ohne Freigabe für Profil/Zahlen: wenigstens Name und Bild
    if ((e as PlatformError).code !== 'scope_not_authorized') throw e;
    user = (await tiktokApi(deps, token, `/v2/user/info/?fields=${TIKTOK_BASIC_FIELDS}`)).user as Record<string, unknown>;
  }
  user = user ?? {};
  const username = str(user.username, 200);
  return {
    external_id: String(user.open_id ?? ''),
    username,
    display_name: str(user.display_name, 200),
    avatar_url: str(user.avatar_url, 4000),
    profile_url: str(user.profile_deep_link, 1000) ?? (username ? `https://www.tiktok.com/@${username}` : null),
    followers: num(user.follower_count),
    following: num(user.following_count),
    likes: num(user.likes_count),
    media_count: num(user.video_count),
  };
}

async function tiktokVideos(deps: Deps, token: string): Promise<Video[]> {
  const videos: Video[] = [];
  let cursor: number | undefined;
  for (let page = 0; page < TIKTOK_PAGES; page++) {
    const data = await tiktokApi(deps, token, `/v2/video/list/?fields=${TIKTOK_VIDEO_FIELDS}`, {
      max_count: 20,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    for (const v of (data.videos ?? []) as Record<string, unknown>[]) {
      if (!v?.id) continue;
      const created = num(v.create_time);
      videos.push({
        external_id: String(v.id),
        caption: str(v.title, 5000) ?? str(v.video_description, 5000),
        url: str(v.share_url, 1000),
        thumbnail_url: str(v.cover_image_url, 4000),
        media_type: 'video',
        published_at: created ? new Date(created * 1000).toISOString() : null,
        views: num(v.view_count),
        likes: num(v.like_count),
        comments: num(v.comment_count),
        shares: num(v.share_count),
        saves: null,
      });
    }
    if (!data.has_more || data.cursor === undefined) break;
    cursor = Number(data.cursor);
  }
  return videos;
}

// --- Instagram ----------------------------------------------------------------
const igBase = (env: Deps['env']) => {
  const v = env('INSTAGRAM_API_VERSION')?.trim();
  return `https://graph.instagram.com${v ? `/${v.replace(/^\/+|\/+$/g, '')}` : ''}`;
};

async function igApi(deps: Deps, path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await deps.fetch(`${igBase(deps.env)}${path}?${new URLSearchParams(params)}`);
  const body = await readJson(res);
  const error = body.error as { message?: string; code?: number; type?: string } | undefined;
  if (!res.ok || error) {
    const reconnect = res.status === 401 || error?.code === 190;
    throw new PlatformError(reconnect, clipUnits(`Instagram: ${error?.message ?? res.status}`, 300));
  }
  return body;
}

async function instagramToken(deps: Deps, cfg: Config, code: string, now: number): Promise<{ tokens: Tokens; userId?: string }> {
  const res = await deps.fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.id,
      client_secret: cfg.secret,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri(deps.env),
      code: code.replace(/#_$/, ''),
    }),
  });
  const body = await readJson(res);
  // neue Antwort: { data: [{ access_token, user_id, permissions }] }, ältere: { access_token, user_id }
  const entry = (Array.isArray(body.data) ? body.data[0] : body) as Record<string, unknown> | undefined;
  if (!res.ok || typeof entry?.access_token !== 'string') {
    const reason = body.error_message ?? (body.error as { message?: string })?.message ?? res.status;
    throw new PlatformError(false, clipUnits(`Instagram: ${reason}`, 300));
  }
  // kurzlebig (1 Stunde) -> langlebig (60 Tage)
  const long = await igApi(deps, '/access_token', {
    grant_type: 'ig_exchange_token',
    client_secret: cfg.secret,
    access_token: entry.access_token,
  });
  if (typeof long.access_token !== 'string') throw new PlatformError(false, 'Instagram: kein langlebiger Zugang');
  return {
    userId: entry.user_id !== undefined ? String(entry.user_id) : undefined,
    tokens: { access_token: long.access_token, expires_at: now + (num(long.expires_in) ?? 60 * 86400) * 1000 },
  };
}

async function instagramRefresh(deps: Deps, tokens: Tokens, now: number): Promise<Tokens> {
  const body = await igApi(deps, '/refresh_access_token', {
    grant_type: 'ig_refresh_token',
    access_token: tokens.access_token,
  });
  if (typeof body.access_token !== 'string') throw new PlatformError(false, 'Instagram: Verlängern fehlgeschlagen');
  return { access_token: body.access_token, expires_at: now + (num(body.expires_in) ?? 60 * 86400) * 1000 };
}

async function instagramProfile(deps: Deps, token: string): Promise<Profile> {
  const me = await igApi(deps, '/me', {
    fields: 'user_id,username,name,profile_picture_url,followers_count,follows_count,media_count',
    access_token: token,
  });
  const username = str(me.username, 200);
  return {
    external_id: String(me.user_id ?? me.id ?? ''),
    username,
    display_name: str(me.name, 200),
    avatar_url: str(me.profile_picture_url, 4000),
    profile_url: username ? `https://www.instagram.com/${username}/` : null,
    followers: num(me.followers_count),
    following: num(me.follows_count),
    likes: null,
    media_count: num(me.media_count),
  };
}

function igMediaType(m: Record<string, unknown>): Video['media_type'] {
  if (m.media_product_type === 'STORY') return 'story';
  if (m.media_type === 'VIDEO' || m.media_product_type === 'REELS') return 'video';
  if (m.media_type === 'CAROUSEL_ALBUM') return 'carousel';
  return 'image';
}

/** Wert aus einer Insights-Antwort (alte Form: values[0].value, neue: total_value.value) */
export function insightValue(data: unknown, name: string): number | null {
  if (!Array.isArray(data)) return null;
  const entry = data.find((d) => d?.name === name);
  if (!entry) return null;
  return num(entry.total_value?.value ?? entry.values?.[0]?.value);
}

async function instagramMedia(deps: Deps, token: string): Promise<Video[]> {
  const body = await igApi(deps, '/me/media', {
    fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count',
    limit: String(INSTAGRAM_MEDIA_LIMIT),
    access_token: token,
  });
  const list = ((body.data ?? []) as Record<string, unknown>[]).filter((m) => m?.id);
  const videos: Video[] = list.map((m) => {
    const type = igMediaType(m);
    return {
      external_id: String(m.id),
      caption: str(m.caption, 5000),
      url: str(m.permalink, 1000),
      thumbnail_url: str(m.thumbnail_url, 4000) ?? (type === 'video' ? null : str(m.media_url, 4000)),
      media_type: type,
      published_at: typeof m.timestamp === 'string' ? new Date(m.timestamp).toISOString() : null,
      views: null,
      likes: num(m.like_count),
      comments: num(m.comments_count),
      shares: null,
      saves: null,
    };
  });
  // Aufrufe, Gespeichert, Geteilt – je Post eine Anfrage, nur für die neuesten
  await Promise.all(
    videos.slice(0, INSTAGRAM_INSIGHTS_FOR).map(async (v) => {
      if (v.media_type === 'story') return;
      try {
        const res = await igApi(deps, `/${v.external_id}/insights`, { metric: 'views,saved,shares', access_token: token });
        v.views = insightValue(res.data, 'views');
        v.saves = insightValue(res.data, 'saved');
        v.shares = insightValue(res.data, 'shares');
      } catch (e) {
        if ((e as PlatformError).reconnect) throw e;
        // Zahlen für diesen Post gibt es nicht (z. B. sehr alt) – dann ohne
      }
    }),
  );
  return videos;
}

// ---------------------------------------------------------------------------
// Ablauf
// ---------------------------------------------------------------------------
/**
 * Anmeldeseite der Plattform. Jede Firma verbindet ihr eigenes Konto – deshalb darf die Plattform
 * nie still das zuletzt angemeldete Konto nehmen, man soll es jedes Mal selbst aussuchen können:
 * - TikTok: disable_auto_auth=1 („always displays the authorization page“, Login Kit for Web).
 * - Instagram: force_reauth=true – Anmeldung mit Zugangsdaten, auch wenn man bei Instagram schon
 *   angemeldet ist (Business Login; ersetzt das veraltete force_authentication).
 */
function authorizeUrl(platform: Platform, cfg: Config, state: string, env: Deps['env']): string {
  if (platform === 'tiktok') {
    const q = new URLSearchParams({
      client_key: cfg.id,
      response_type: 'code',
      scope: cfg.scopes,
      redirect_uri: redirectUri(env),
      state,
      disable_auto_auth: '1',
    });
    return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
  }
  const q = new URLSearchParams({
    force_reauth: 'true',
    enable_fb_login: 'false',
    client_id: cfg.id,
    redirect_uri: redirectUri(env),
    response_type: 'code',
    scope: cfg.scopes,
    state,
  });
  return `https://www.instagram.com/oauth/authorize?${q}`;
}

/**
 * Zusatzdaten der Verschlüsselung: immer die FIRMA der Zeile (user_id), nie die Nutzer-ID.
 * Format unverändert – alte Verbindungen (Firma = Hauptfirma = Nutzer-ID) bleiben lesbar.
 */
const aadFor = (companyId: string, platform: Platform) => `${companyId}:${platform}`;

/** Firma einer Konto-Zeile (für das AAD) – ohne user_id lieber abbrechen als falsch ver-/entschlüsseln */
function companyOf(account: AccountRow): string {
  if (typeof account.user_id !== 'string' || !account.user_id) throw new Failure(500, 'db_error', 'Konto ohne Firma');
  return account.user_id;
}

/** Profil + Videos holen und speichern (Tokens vorher verlängern, falls nötig) */
async function syncAccount(
  deps: Deps,
  user: User,
  account: AccountRow,
  cfg: Config,
  now: number,
  given?: Tokens,
): Promise<{ account: Record<string, unknown>; videos: number; error?: string }> {
  const company = companyOf(account);
  const aad = aadFor(company, account.platform);
  const patchAccount = async (patch: Record<string, unknown>) => {
    const rows = (await user.db(`social_accounts?id=eq.${account.id}&select=${ACCOUNT_COLUMNS}`, {
      method: 'PATCH',
      body: patch,
      prefer: 'return=representation',
    })) as Record<string, unknown>[];
    return rows?.[0] ?? { ...account, ...patch, token_data: undefined };
  };
  const fail = async (reconnect: boolean, message: string) => ({
    account: await patchAccount({ status: reconnect ? 'reconnect' : 'ok', last_error: clipUnits(message, 500) }),
    videos: 0,
    error: message,
  });

  let tokens = given ?? (await openTokens(account.token_data, cfg.secret, aad));
  if (!tokens) return fail(true, 'Der Zugang ist nicht mehr gültig. Bitte verbinde das Konto neu.');
  let refreshed = !!given;

  try {
    if (account.platform === 'tiktok' && tokens.expires_at - now < 5 * 60 * 1000) {
      if (!tokens.refresh_token || (tokens.refresh_expires_at && tokens.refresh_expires_at < now))
        return fail(true, 'Der TikTok-Zugang ist abgelaufen. Bitte verbinde das Konto neu.');
      tokens = (await tiktokToken(deps, cfg, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token }, now)).tokens;
      refreshed = true;
    }
    if (account.platform === 'instagram') {
      if (tokens.expires_at < now) return fail(true, 'Der Instagram-Zugang ist abgelaufen. Bitte verbinde das Konto neu.');
      // langlebiger Zugang (60 Tage): rechtzeitig verlängern
      if (tokens.expires_at - now < 30 * DAY) {
        try {
          tokens = await instagramRefresh(deps, tokens, now);
          refreshed = true;
        } catch (e) {
          if ((e as PlatformError).reconnect) throw e;
        }
      }
    }

    const profile =
      account.platform === 'tiktok' ? await tiktokProfile(deps, tokens.access_token) : await instagramProfile(deps, tokens.access_token);
    const videos =
      account.platform === 'tiktok' ? await tiktokVideos(deps, tokens.access_token) : await instagramMedia(deps, tokens.access_token);

    const saved = await patchAccount({
      ...(profile.external_id ? { external_id: profile.external_id } : {}),
      username: profile.username,
      display_name: profile.display_name,
      avatar_url: profile.avatar_url,
      profile_url: profile.profile_url,
      followers: profile.followers,
      following: profile.following,
      likes: profile.likes,
      media_count: profile.media_count,
      ...(refreshed ? { token_data: await sealTokens(tokens, cfg.secret, aad), token_expires_at: new Date(tokens.expires_at).toISOString() } : {}),
      status: 'ok',
      last_error: null,
      last_synced_at: new Date(now).toISOString(),
    });

    await user.db('social_account_stats?on_conflict=account_id,day', {
      method: 'POST',
      body: {
        user_id: company,
        account_id: account.id,
        day: berlinDay(now),
        followers: profile.followers,
        following: profile.following,
        likes: profile.likes,
        media_count: profile.media_count,
      },
      prefer: 'resolution=merge-duplicates,return=minimal',
    });

    if (videos.length) {
      await user.db('social_videos?on_conflict=account_id,external_id', {
        method: 'POST',
        // post_id/auto_link bleiben unberührt (nicht in den Daten)
        body: videos.map((v) => ({
          ...v,
          user_id: company,
          account_id: account.id,
          platform: account.platform,
          synced_at: new Date(now).toISOString(),
        })),
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    }
    return { account: saved, videos: videos.length };
  } catch (e) {
    if (e instanceof PlatformError) return fail(e.reconnect, e.message);
    throw e;
  }
}

export async function handleRequest(req: Request, deps: Deps): Promise<Response> {
  const now = deps.now?.() ?? Date.now();
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const secretFor = (p: Platform) => config(p, deps.env)?.secret;

  // Rückleitung von TikTok/Instagram (ohne Anmeldung – im Browserfenster der Anmeldung)
  if (req.method === 'GET') {
    const url = new URL(req.url);
    // z. B. …/social/callback/tiktok….txt oder …/social/tiktok….txt
    const verification = TIKTOK_VERIFICATION.get(url.pathname.split('/').pop() ?? '');
    if (verification) return text(200, verification);
    if (!url.pathname.replace(/\/+$/, '').endsWith('/callback')) return text(404, 'Nicht gefunden');
    const state = url.searchParams.get('state') ?? '';
    const payload = state ? await readState(state, secretFor, now) : null;
    if (payload?.r && allowedReturn(payload.r, deps.env)) {
      const back = new URL(payload.r);
      back.searchParams.set('social_platform', payload.p);
      for (const key of ['code', 'state', 'error', 'error_description']) {
        const value = url.searchParams.get(key);
        if (value) back.searchParams.set(`social_${key}`, value.replace(/#_$/, ''));
      }
      return new Response(null, { status: 302, headers: { Location: back.toString() } });
    }
    return text(200, 'Lunaxora: Die Anmeldung ist abgeschlossen. Du kannst dieses Fenster schließen und in der App weitermachen.');
  }
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const user = await currentUser(req, deps);
  if (!user) return json(401, { error: 'not_signed_in' });

  let body: { action?: unknown; platform?: unknown; code?: unknown; state?: unknown; return_to?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'invalid_body' });
  }
  if (!body || typeof body !== 'object') return json(400, { error: 'invalid_body' });
  const platform = PLATFORMS.includes(body.platform as Platform) ? (body.platform as Platform) : null;

  /** Firma aus der Kopfzeile der App (leer = Standard-Firma) */
  const wanted = companyHeader(req)[COMPANY_HEADER]?.toLowerCase();

  /**
   * Offene Firma der App – und dort das Recht Social Media „bearbeiten“ (vor TikTok/Instagram und vor
   * den Tabellen). Kein Zugriff mehr auf die Firma der Kopfzeile (nexora_workspace nähme still die
   * Standard-Firma): ablehnen, statt in einer anderen Firma zu verbinden, abzugleichen oder zu trennen.
   * Die Kontolöschung (Funktion "account") schickt nur eigene Firmen – die sind immer zugänglich.
   */
  const manage = async (): Promise<string> => {
    const company = await workspaceOf(user);
    if (wanted && wanted !== company) throw new Failure(403, 'company_forbidden');
    if (!(await mayWrite(user))) throw new Failure(403, 'role_forbidden');
    return company;
  };

  try {
    switch (body.action) {
      case 'status':
        return json(200, {
          tiktok: !!config('tiktok', deps.env),
          instagram: !!config('instagram', deps.env),
          redirect_uri: redirectUri(deps.env),
        });

      case 'start': {
        // erst Firma und Recht prüfen – ohne „bearbeiten“ geht es gar nicht erst zu TikTok/Instagram
        const company = await manage();
        if (!platform) return json(400, { error: 'unknown_platform' });
        const cfg = config(platform, deps.env);
        if (!cfg) return json(400, { error: 'not_configured', platform });
        const returnTo = typeof body.return_to === 'string' ? body.return_to : undefined;
        if (returnTo && !allowedReturn(returnTo, deps.env)) return json(400, { error: 'return_not_allowed' });
        // die Firma steht im signierten Status – der Abschluss gilt für sie, auch wenn die App inzwischen wechselt
        const state = await signState(
          {
            u: user.id,
            c: company,
            p: platform,
            n: b64u(crypto.getRandomValues(new Uint8Array(12))),
            t: now,
            ...(returnTo ? { r: returnTo } : {}),
          },
          cfg.secret,
        );
        return json(200, { url: authorizeUrl(platform, cfg, state, deps.env), state, redirect_uri: redirectUri(deps.env), company });
      }

      case 'finish': {
        if (!platform) return json(400, { error: 'unknown_platform' });
        const cfg = config(platform, deps.env);
        if (!cfg) return json(400, { error: 'not_configured', platform });
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        const payload = typeof body.state === 'string' ? await readState(body.state, secretFor, now) : null;
        if (!code || !payload || payload.u !== user.id || payload.p !== platform) return json(400, { error: 'invalid_state' });

        // Firma aus dem Status (nicht aus der Anfrage). Die Datenbank fällt bei fehlendem Zugriff still auf die
        // Standard-Firma zurück – darum muss nexora_workspace genau diese Firma liefern.
        const company = payload.c.toLowerCase();
        const scoped = user.inCompany(company);
        if ((await workspaceOf(scoped)) !== company) return json(403, { error: 'company_forbidden' });
        // Recht vor dem Einlösen des Codes prüfen
        if (!(await mayWrite(scoped))) return forbidden();

        let tokens: Tokens;
        try {
          tokens =
            platform === 'tiktok'
              ? (await tiktokToken(deps, cfg, { code, grant_type: 'authorization_code', redirect_uri: redirectUri(deps.env) }, now)).tokens
              : (await instagramToken(deps, cfg, code, now)).tokens;
        } catch (e) {
          if (e instanceof PlatformError) return json(502, { error: 'platform_error', platform, detail: e.message });
          throw e;
        }
        let profile: Profile;
        try {
          profile = platform === 'tiktok' ? await tiktokProfile(deps, tokens.access_token) : await instagramProfile(deps, tokens.access_token);
        } catch (e) {
          if (e instanceof PlatformError) return json(502, { error: 'platform_error', platform, detail: e.message });
          throw e;
        }
        if (!profile.external_id) return json(502, { error: 'platform_error', platform, detail: 'Kein Profil erhalten' });

        // user_id = Firma ausdrücklich mitschicken (alte Datenbank: Standardwert wäre die Nutzer-ID)
        const rows = (await scoped.db(`social_accounts?on_conflict=user_id,platform&select=${ACCOUNT_COLUMNS},user_id,token_data`, {
          method: 'POST',
          body: {
            user_id: company,
            platform,
            external_id: profile.external_id,
            username: profile.username,
            display_name: profile.display_name,
            avatar_url: profile.avatar_url,
            profile_url: profile.profile_url,
            token_data: await sealTokens(tokens, cfg.secret, aadFor(company, platform)),
            token_expires_at: new Date(tokens.expires_at).toISOString(),
            status: 'ok',
            last_error: null,
          },
          prefer: 'resolution=merge-duplicates,return=representation',
        })) as AccountRow[];
        const account = rows?.[0];
        if (!account) return json(500, { error: 'db_error', detail: 'Konto nicht gespeichert' });
        if (String(account.user_id).toLowerCase() !== company)
          return json(500, { error: 'db_error', detail: 'Konto in einer anderen Firma gespeichert' });
        // gleich die ersten Zahlen holen
        const synced = await syncAccount(deps, scoped, account, cfg, now, tokens);
        return json(200, { account: synced.account, videos: synced.videos, warning: synced.error, company });
      }

      case 'sync': {
        const company = await manage();
        const filter = platform ? `&platform=eq.${platform}` : '';
        const accounts = (await user.db(`social_accounts?select=${TOKEN_COLUMNS}&user_id=eq.${company}${filter}`)) as AccountRow[];
        const results = [];
        for (const account of accounts ?? []) {
          const cfg = config(account.platform, deps.env);
          if (!cfg) {
            results.push({ platform: account.platform, error: 'not_configured' });
            continue;
          }
          const r = await syncAccount(deps, user, account, cfg, now);
          results.push({ platform: account.platform, account: r.account, videos: r.videos, error: r.error });
        }
        return json(200, { results, company });
      }

      case 'disconnect': {
        if (!platform) return json(400, { error: 'unknown_platform' });
        // Firma und Recht vor allem anderen – ohne „bearbeiten“ wird weder bei TikTok zurückgezogen noch gelöscht
        const company = await manage();
        const rows = (await user.db(
          `social_accounts?select=${TOKEN_COLUMNS}&platform=eq.${platform}&user_id=eq.${company}`,
        )) as AccountRow[];
        const account = rows?.[0];
        if (!account) return json(200, { ok: true, company, revoked: false });
        const cfg = config(platform, deps.env);
        // revoked: true nur, wenn TikTok das Zurückziehen bestätigt hat (die App sagt sonst nicht „zurückgezogen“)
        let revoked = false;
        // TikTok: Zugang auch dort zurückziehen (best effort) – außer dasselbe Konto ist noch in einer anderen Firma verbunden
        if (cfg && platform === 'tiktok' && !(await accountShared(user, account.id))) {
          const tokens = await openTokens(account.token_data, cfg.secret, aadFor(companyOf(account), platform));
          if (tokens) revoked = await tiktokRevoke(deps, cfg, tokens.access_token);
        }
        await user.db(`social_accounts?id=eq.${account.id}&user_id=eq.${company}`, { method: 'DELETE', prefer: 'return=minimal' });
        return json(200, { ok: true, company, revoked });
      }

      default:
        return json(400, { error: 'unknown_action' });
    }
  } catch (e) {
    if (e instanceof Failure && e.code === 'role_forbidden') return forbidden();
    if (e instanceof Failure) return json(e.status, { error: e.code, detail: e.detail });
    console.error('social', e);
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
