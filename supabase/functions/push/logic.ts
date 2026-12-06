/**
 * Server-Funktion "push" – der eigentliche Ablauf (index.ts startet nur den Server).
 *
 * Hier steht alles, was sich ohne Netz testen lässt (tests/unit/push-function.test.mjs):
 * Texte wählen, Inhalte für Apple (APNs) und Google (FCM) bauen, Anmeldungen (JWT) signieren,
 * Fehler von Apple/Google einordnen – und der Ablauf selbst, mit fetch/env/Uhr von außen.
 *
 * Datenschutz: In den Logs stehen nie ganze Geräte-Kennzeichen (nur die ersten 8 Zeichen)
 * und nie Titel oder Text einer Mitteilung. Wer die Funktion aufruft, bekommt nur { ok: true } –
 * die Zahlen stehen im Log.
 */

export type Deps = {
  env: (key: string) => string | undefined;
  fetch: typeof fetch;
  now?: () => number;
};

export type Kind = 'team' | 'tester' | 'offer';
export type Provider = 'apns' | 'fcm';
export type ApnsEnv = 'production' | 'sandbox';

/** Eine Zeile aus public.push_outbox (Texte schon gekürzt, data nur mit Text-Werten) */
export type OutboxRow = {
  id: number;
  user_id: string;
  kind: string;
  title: string;
  body: string;
  title_private: string;
  body_private: string;
  data: Record<string, unknown> | null;
  thread: string | null;
  /** Chat-Nachricht und Absender (nur Datenbank: gelöscht/entfernt → Zeile weg) */
  source_id?: string | null;
  sender_id?: string | null;
};

/** Ein Gerät aus public.push_tokens */
export type Device = {
  token: string;
  user_id: string;
  provider: string;
  platform?: string | null;
  apns_env: ApnsEnv | null;
  notify_team: boolean;
  notify_tester: boolean;
  notify_offers: boolean;
  preview: boolean;
  /** zuletzt erfolgreich zugestellt (ISO-Zeit); leer = noch nie – dann verlässt sich die App noch nicht auf Push */
  last_ok_at?: string | null;
  /** nur im Speicher: Kennzeichen wurde in diesem Lauf gelöscht */
  gone?: boolean;
};

/** Ergebnis je Gerät und Mitteilung */
export type DeviceResult = 'sent' | 'removed' | 'skipped' | 'retry' | 'dropped';

export type Summary = { rows: number; sent: number; failed: number; skipped: number; removed: number };

export const APNS_HOSTS: Record<ApnsEnv, string> = {
  production: 'https://api.push.apple.com',
  sandbox: 'https://api.sandbox.push.apple.com',
};
export const FCM_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const FCM_SEND = (project: string) => `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`;

const DEFAULT_TEAM_ID = '6K2MJVWZ7A';
const DEFAULT_BUNDLE_ID = 'de.lunaxora.ios';
/** Anmeldungen bei Apple/Google so lange wiederverwenden (Apple: höchstens alle 20 Min neu, gültig 60 Min) */
export const TOKEN_TTL_MS = 50 * 60_000;
/** push_tokens.last_ok_at höchstens so oft neu schreiben (die App fragt nur „in den letzten 30 Tagen?“) */
export const OK_REFRESH_MS = 60 * 60_000;
/** Mitteilungen gelten 24 Stunden – danach lohnt sich die Zustellung nicht mehr */
const EXPIRE_S = 24 * 60 * 60;
const BATCH = 200;
const BUDGET_MS = 20_000;
const PARALLEL = 10;
const REQUEST_TIMEOUT_MS = 10_000;
export const TITLE_MAX = 120;
export const BODY_MAX = 240;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// Base64url, PEM, JWT
// ---------------------------------------------------------------------------

export function b64urlBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** PEM (auch mit „\n“ als Text, wie beim Einfügen ins Secret-Feld, oder ohne Kopfzeilen) -> DER-Bytes */
export function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/\\r/g, '')
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END)[^-]+-----/g, '')
    .replace(/\s+/g, '');
  return b64urlBytes(body.replace(/\+/g, '-').replace(/\//g, '_'));
}

/**
 * JWT signieren: ES256 (Apple, .p8-Schlüssel) oder RS256 (Google-Dienstkonto), beides PKCS8.
 * WebCrypto liefert ECDSA-Signaturen schon im JWS-Format (r||s, 64 Bytes).
 */
export async function signJwt(
  alg: 'ES256' | 'RS256',
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  pem: string,
): Promise<string> {
  const input = `${b64url(JSON.stringify({ alg, ...header }))}.${b64url(JSON.stringify(claims))}`;
  const params = alg === 'ES256' ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(pem), params, false, ['sign']);
  const algo = alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5' };
  const sig = new Uint8Array(await crypto.subtle.sign(algo, key, new TextEncoder().encode(input)));
  return `${input}.${b64url(sig)}`;
}

export type ApnsConfig = { keyId: string; teamId: string; bundleId: string; privateKey: string };

/** Apple-Zugang aus den Secrets; null = (noch) nicht eingerichtet */
export function apnsConfig(env: Deps['env']): ApnsConfig | null {
  const keyId = (env('APNS_KEY_ID') ?? '').trim();
  const privateKey = env('APNS_PRIVATE_KEY') ?? '';
  if (!keyId || !privateKey.trim()) return null;
  return {
    keyId,
    privateKey,
    teamId: (env('APNS_TEAM_ID') ?? '').trim() || DEFAULT_TEAM_ID,
    bundleId: (env('APNS_BUNDLE_ID') ?? '').trim() || DEFAULT_BUNDLE_ID,
  };
}

/** Apple-Token im Speicher dieser Instanz (erste Stufe; zweite Stufe: Tabelle push_provider_cache) */
type ApnsEntry = { key: string; until: number; jwt: Promise<string>; value?: string };
let apnsCache: ApnsEntry | null = null;
let fcmCache: { key: string; until: number; token: Promise<string> } | null = null;

/** Nur für Tests: zwischengespeicherte Anmeldungen vergessen (wie eine frisch gestartete Instanz) */
export function resetPushCache() {
  apnsCache = null;
  fcmCache = null;
}

/** Schlüssel in push_provider_cache: neues Team oder neuer Schlüssel = neues Token */
export const apnsCacheKey = (cfg: Pick<ApnsConfig, 'teamId' | 'keyId'>) => `apns:${cfg.teamId}:${cfg.keyId}`;

/** Apple-Token signieren: ES256, Kopf {alg, kid}, Inhalt {iss: Team-ID, iat} */
function signApns(cfg: ApnsConfig, now: number): Promise<string> {
  return signJwt('ES256', { kid: cfg.keyId }, { iss: cfg.teamId, iat: Math.floor(now / 1000) }, cfg.privateKey);
}

function rememberApns(entry: ApnsEntry): ApnsEntry {
  apnsCache = entry;
  entry.jwt.then(
    (v) => {
      entry.value = v;
    },
    () => {
      if (apnsCache === entry) apnsCache = null;
    },
  );
  return entry;
}

/** Anmeldung bei Apple nur in dieser Instanz signieren (50 Min wiederverwendet) – Rückfall ohne Datenbank */
export function apnsJwt(cfg: ApnsConfig, now: number): Promise<string> {
  const key = apnsCacheKey(cfg);
  if (apnsCache && apnsCache.key === key && apnsCache.until > now) return apnsCache.jwt;
  return rememberApns({ key, until: now + TOKEN_TTL_MS, jwt: signApns(cfg, now) }).jwt;
}

type StoredToken = { token: string; issued_at: string };

/** Gespeichertes Apple-Token lesen (null = keins; Fehler = Datenbank nicht erreichbar) */
async function readProviderToken(deps: Deps, key: string): Promise<StoredToken | null> {
  const res = await timedFetch(deps, `${base(deps)}/rest/v1/push_provider_cache?select=token,issued_at&provider=eq.${encodeURIComponent(key)}`, {
    headers: serviceHeaders(deps),
  });
  if (!res.ok) throw new Error(`push_provider_cache lesen: ${res.status}`);
  const rows = (await res.json()) as StoredToken[];
  const row = Array.isArray(rows) ? rows[0] : null;
  return row && typeof row.token === 'string' && typeof row.issued_at === 'string' ? row : null;
}

/** Abgelehntes Token löschen – nur wenn es noch das gespeicherte ist (ein anderes hat vielleicht schon eins erneuert) */
async function deleteProviderToken(deps: Deps, key: string, token: string) {
  const res = await timedFetch(
    deps,
    `${base(deps)}/rest/v1/push_provider_cache?provider=eq.${encodeURIComponent(key)}&token=eq.${encodeURIComponent(token)}`,
    { method: 'DELETE', headers: { ...serviceHeaders(deps), Prefer: 'return=minimal' } },
  );
  if (!res.ok) throw new Error(`push_provider_cache löschen: ${res.status}`);
}

/**
 * Neues Token ablegen (push_provider_token_put): ersetzt das gespeicherte nur, wenn es älter als 50 Minuten
 * ist. Antwort: das Token, das jetzt gilt – haben zwei Instanzen gleichzeitig signiert, nehmen beide dasselbe.
 */
async function putProviderToken(deps: Deps, key: string, token: string, now: number): Promise<StoredToken | null> {
  const iat = new Date(Math.floor(now / 1000) * 1000).toISOString();
  const data = await rpc(deps, 'push_provider_token_put', { p_provider: key, p_token: token, p_issued_at: iat });
  const row = (Array.isArray(data) ? data[0] : data) as StoredToken | null;
  return row && typeof row.token === 'string' && typeof row.issued_at === 'string' ? row : null;
}

/**
 * Anmeldung bei Apple (Provider-Token), für alle Instanzen gemeinsam: Apple nimmt ein neues Token
 * höchstens alle 20 Minuten an (sonst 429 TooManyProviderTokenUpdates) – jede frisch gestartete Instanz
 * würde aber ein eigenes signieren. Darum:
 *   1. Speicher dieser Instanz (bis 50 Min nach dem Signieren),
 *   2. sonst das gespeicherte aus push_provider_cache, wenn jünger als 50 Minuten,
 *   3. sonst neu signieren und ablegen; gilt danach das einer anderen Instanz, wird das genommen.
 * `bad` = Tokens, die Apple in diesem Lauf abgelehnt hat (abgelaufen/ungültig): die werden nie mehr
 * genommen, das gespeicherte wird dann gelöscht und ersetzt. Ist die Datenbank nicht erreichbar, gilt ein
 * nur hier signiertes Token.
 */
export function apnsSharedJwt(deps: Deps, cfg: ApnsConfig, now: number, bad: ReadonlySet<string> = new Set()): Promise<string> {
  const key = apnsCacheKey(cfg);
  const hit = apnsCache;
  if (hit && hit.key === key && hit.until > now && !(hit.value && bad.has(hit.value))) return hit.jwt;
  const entry: ApnsEntry = { key, until: now + TOKEN_TTL_MS, jwt: Promise.resolve('') };
  entry.jwt = (async () => {
    let stored: StoredToken | null = null;
    let dbOk = true;
    try {
      stored = await readProviderToken(deps, key);
    } catch (e) {
      dbOk = false;
      console.warn('push: gemeinsames Apple-Token nicht lesbar – signiere nur für diese Instanz:', String((e as Error)?.message ?? e).slice(0, 200));
    }
    if (stored && !bad.has(stored.token)) {
      const issued = Date.parse(stored.issued_at);
      if (issued > now - TOKEN_TTL_MS) {
        entry.until = issued + TOKEN_TTL_MS;
        return stored.token;
      }
    }
    if (stored && bad.has(stored.token)) {
      await deleteProviderToken(deps, key, stored.token).catch((e: unknown) =>
        console.warn('push: abgelehntes Apple-Token nicht gelöscht:', String((e as Error)?.message ?? e).slice(0, 200)),
      );
    }
    const minted = await signApns(cfg, now);
    if (!dbOk) return minted;
    try {
      const saved = await putProviderToken(deps, key, minted, now);
      if (saved && !bad.has(saved.token)) {
        const issued = Date.parse(saved.issued_at);
        if (Number.isFinite(issued)) entry.until = Math.min(issued + TOKEN_TTL_MS, now + TOKEN_TTL_MS);
        return saved.token;
      }
    } catch (e) {
      console.warn('push: Apple-Token nicht gespeichert:', String((e as Error)?.message ?? e).slice(0, 200));
    }
    return minted;
  })();
  return rememberApns(entry).jwt;
}

export type ServiceAccount = { project_id: string; client_email: string; private_key: string };

/** Secret FCM_SERVICE_ACCOUNT (die ganze JSON-Datei aus Firebase) lesen; null = fehlt/kaputt */
export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw?.trim()) return null;
  try {
    const a = JSON.parse(raw) as Partial<ServiceAccount>;
    if (typeof a.project_id !== 'string' || typeof a.client_email !== 'string' || typeof a.private_key !== 'string') return null;
    if (!a.project_id || !a.client_email || !a.private_key) return null;
    return { project_id: a.project_id, client_email: a.client_email, private_key: a.private_key };
  } catch {
    return null;
  }
}

/** Anmeldung bei Google: JWT (RS256) des Dienstkontos – wird gegen einen Zugriffs-Token getauscht */
export function serviceAccountAssertion(account: ServiceAccount, now: number): Promise<string> {
  const iat = Math.floor(now / 1000);
  return signJwt(
    'RS256',
    { typ: 'JWT' },
    { iss: account.client_email, scope: FCM_SCOPE, aud: FCM_TOKEN_URL, iat, exp: iat + 3600 },
    account.private_key,
  );
}

/** Zugriffs-Token für FCM holen (50 Min wiederverwendet, parallele Aufrufe teilen sich eine Anfrage) */
export function fcmAccessToken(deps: Deps, account: ServiceAccount, now: number): Promise<string> {
  const key = account.client_email;
  if (fcmCache && fcmCache.key === key && fcmCache.until > now) return fcmCache.token;
  const token = (async () => {
    const assertion = await serviceAccountAssertion(account, now);
    const res = await timedFetch(deps, FCM_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    });
    const data = (await res.json().catch(() => null)) as { access_token?: string; error?: string } | null;
    if (!res.ok || !data?.access_token) throw new Error(`Google-Anmeldung: ${res.status} ${data?.error ?? ''}`.trim());
    return data.access_token;
  })();
  const entry = { key, until: now + TOKEN_TTL_MS, token };
  fcmCache = entry;
  token.catch(() => {
    if (fcmCache === entry) fcmCache = null;
  });
  return token;
}

export function forgetFcmToken() {
  fcmCache = null;
}

// ---------------------------------------------------------------------------
// Texte und Inhalte
// ---------------------------------------------------------------------------

/** Spalte in push_tokens, mit der das Gerät diese Art Mitteilung an- oder abschaltet */
export function prefColumn(kind: string): 'notify_team' | 'notify_tester' | 'notify_offers' | null {
  if (kind === 'team') return 'notify_team';
  if (kind === 'tester') return 'notify_tester';
  if (kind === 'offer') return 'notify_offers';
  return null;
}

/** Will dieses Gerät die Mitteilung? (nur APNs/FCM, Schalter an) */
export function wantsKind(device: Device, kind: string): boolean {
  const col = prefColumn(kind);
  if (!col || device.gone) return false;
  if (device.provider !== 'apns' && device.provider !== 'fcm') return false;
  return device[col] !== false;
}

/** Text kürzen (ganze Zeichen, auch Emojis) */
export function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}

/**
 * Titel und Text fürs Gerät: mit Vorschau der volle Text („Anna B.: Bin gleich da“),
 * ohne Vorschau die neutrale Fassung („Neue Nachricht im Team-Chat“). Fehlt die neutrale
 * Fassung, kommt nie der volle Text, sondern ein allgemeiner Satz.
 */
export function pickText(row: OutboxRow, preview: boolean): { title: string; body: string } {
  const neutralTitle = (row.title_private ?? '').trim() || 'LUNAXORA';
  const neutralBody = (row.body_private ?? '').trim() || 'Neue Mitteilung';
  const title = preview ? (row.title ?? '').trim() || neutralTitle : neutralTitle;
  const body = preview ? (row.body ?? '').trim() || neutralBody : neutralBody;
  return { title: clip(title, TITLE_MAX), body: clip(body, BODY_MAX) };
}

/**
 * Keys, die in den Zusatzdaten nicht vorkommen dürfen: bei Google reserviert (from, notification,
 * message_type, google…, gcm…), bei Apple „aps“, und Keys, die expo-notifications auf Android als
 * Darstellung liest (title, message, sound …). „body“ belegen wir selbst (siehe unten).
 */
const RESERVED = new Set([
  'aps',
  'body',
  'from',
  'notification',
  'message_type',
  'collapse_key',
  'title',
  'message',
  'sound',
  'vibrate',
  'color',
  'autodismiss',
  'categoryid',
  'threadidentifier',
  'subtitle',
  'badge',
  'sticky',
]);

/** Zusatzdaten nur als Text (FCM verlangt Text-Werte): kind, chat, company, order_id … */
export function stringData(data: Record<string, unknown> | null | undefined, kind?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (kind) out.kind = kind;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out;
  let n = 0;
  for (const [key, value] of Object.entries(data)) {
    if (n >= 20) break;
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) continue;
    const lower = key.toLowerCase();
    if (RESERVED.has(lower) || lower.startsWith('google') || lower.startsWith('gcm')) continue;
    if (typeof value === 'string') out[key] = value.slice(0, 200);
    else if (typeof value === 'number' || typeof value === 'boolean') out[key] = String(value);
    else continue;
    n++;
  }
  return out;
}

/**
 * Inhalt für Apple. Die Zusatzdaten stehen zweimal drin: flach (für eigene Auswertungen) und
 * unter „body“ – expo-notifications gibt bei Push-Mitteilungen genau userInfo.body als
 * content.data an die App (wie bei lokalen Mitteilungen mit notifyNow(…, data)).
 */
export function apnsPayload(row: OutboxRow, device: Pick<Device, 'preview'>): Record<string, unknown> {
  const { title, body } = pickText(row, device.preview !== false);
  const data = stringData(row.data, row.kind);
  const aps: Record<string, unknown> = { alert: { title, body }, sound: 'default' };
  if (row.thread) aps['thread-id'] = row.thread;
  return { aps, ...data, body: data };
}

/** Kopfzeilen für Apple */
export function apnsHeaders(jwt: string, topic: string, now: number): Record<string, string> {
  return {
    authorization: `bearer ${jwt}`,
    'apns-topic': topic,
    'apns-push-type': 'alert',
    'apns-priority': '10',
    'apns-expiration': String(Math.floor(now / 1000) + EXPIRE_S),
    'content-type': 'application/json',
  };
}

/**
 * Nachricht für Google (FCM HTTP v1). Kanal „chat“ (wichtig, mit Ton) für Chats, „default“
 * für Angebote. tag nur bei Angeboten (eine neue Antwort auf dasselbe Angebot ersetzt die alte) –
 * Chat-Nachrichten bleiben alle sichtbar, Android fasst sie selbst zusammen.
 * data.body = Zusatzdaten als JSON: expo-notifications macht daraus content.data (wie bei Apple).
 */
export function fcmMessage(row: OutboxRow, device: Pick<Device, 'token' | 'preview'>): { message: Record<string, unknown> } {
  const { title, body } = pickText(row, device.preview !== false);
  const data = stringData(row.data, row.kind);
  const notification: Record<string, unknown> = { channel_id: row.kind === 'offer' ? 'default' : 'chat' };
  if (row.thread && row.kind === 'offer') notification.tag = row.thread;
  return {
    message: {
      token: device.token,
      notification: { title, body },
      android: { priority: 'HIGH', ttl: `${EXPIRE_S}s`, notification },
      data: { ...data, body: JSON.stringify(data) },
    },
  };
}

// ---------------------------------------------------------------------------
// Antworten von Apple und Google einordnen
// ---------------------------------------------------------------------------

/**
 * sent         zugestellt
 * try_sandbox  Umgebung unbekannt, Produktion sagt BadDeviceToken -> Sandbox versuchen (Xcode-/Entwickler-Build)
 * remove       Kennzeichen ungültig oder App gelöscht -> Zeile in push_tokens löschen
 * new_jwt      Apple-Token abgelaufen/ungültig -> gespeichertes löschen, neu signieren, einmal wiederholen
 * throttled    429 TooManyProviderTokenUpdates: Token zu oft erneuert -> KEIN neues signieren, später noch einmal
 * config       Schlüssel/Einstellung falsch (Key ID, Team, Bundle) -> Apple in diesem Lauf nicht weiter fragen
 * retry        vorübergehend (Netz, 429, 5xx) -> Mitteilung später noch einmal
 * drop         an dieser Mitteilung liegt es (z. B. zu groß) -> nicht wiederholen, Kennzeichen bleibt
 */
export type ApnsAction = 'sent' | 'try_sandbox' | 'remove' | 'new_jwt' | 'throttled' | 'config' | 'retry' | 'drop';

const APNS_CONFIG_REASONS = new Set([
  'MissingProviderToken',
  'BadCertificate',
  'BadCertificateEnvironment',
  'BadEnvironmentKeyInToken',
  'Forbidden',
  'TopicDisallowed',
  'BadTopic',
  'MissingTopic',
]);

/** status 0 = keine Antwort (Netzfehler); envKnown = Umgebung steht schon in push_tokens.apns_env */
export function classifyApns(status: number, reason: string, env: ApnsEnv, envKnown: boolean): ApnsAction {
  if (status === 200) return 'sent';
  if (status === 410 || reason === 'Unregistered' || reason === 'ExpiredToken') return 'remove';
  if (reason === 'BadDeviceToken') return !envKnown && env === 'production' ? 'try_sandbox' : 'remove';
  if (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') return 'new_jwt';
  if (reason === 'TooManyProviderTokenUpdates') return 'throttled';
  if (status === 403 || APNS_CONFIG_REASONS.has(reason)) return 'config';
  if (status === 0 || status === 429 || status >= 500) return 'retry';
  // z. B. DeviceTokenNotForTopic, PayloadTooLarge, BadExpirationDate: Kennzeichen nicht löschen
  return 'drop';
}

/** Sandbox versuchen? (nur bei unbekannter Umgebung und BadDeviceToken aus der Produktion) */
export function shouldTrySandbox(status: number, reason: string, env: ApnsEnv, envKnown: boolean): boolean {
  return classifyApns(status, reason, env, envKnown) === 'try_sandbox';
}

/** new_token = Google-Anmeldung abgelaufen -> neu holen, einmal wiederholen; sonst wie bei Apple */
export type FcmAction = 'sent' | 'remove' | 'new_token' | 'config' | 'retry' | 'drop';

type FcmErrorBody = {
  error?: {
    code?: number;
    status?: string;
    message?: string;
    details?: { '@type'?: string; errorCode?: string; fieldViolations?: { field?: string; description?: string }[] }[];
  };
} | null;

/** Fehler-Code von FCM (aus den Details, sonst der allgemeine Status) */
export function fcmErrorCode(body: FcmErrorBody | undefined): string {
  const err = body?.error;
  const details = Array.isArray(err?.details) ? err!.details! : [];
  return details.find((d) => typeof d?.errorCode === 'string')?.errorCode ?? err?.status ?? '';
}

export function classifyFcm(status: number, body: FcmErrorBody | undefined): FcmAction {
  if (status >= 200 && status < 300) return 'sent';
  const err = body?.error;
  const code = fcmErrorCode(body);
  const details = Array.isArray(err?.details) ? err!.details! : [];
  const aboutToken =
    details.some((d) => Array.isArray(d?.fieldViolations) && d.fieldViolations.some((f) => /token/i.test(f?.field ?? ''))) ||
    /registration token/i.test(err?.message ?? '');
  if (code === 'UNREGISTERED' || status === 404) return 'remove';
  if (code === 'INVALID_ARGUMENT' || status === 400) return aboutToken ? 'remove' : 'drop';
  // Kennzeichen aus einem anderen Firebase-Projekt: nicht löschen (könnte auch ein Einrichtungsfehler sein)
  if (code === 'SENDER_ID_MISMATCH') return 'drop';
  if (status === 401 || code === 'UNAUTHENTICATED') return 'new_token';
  if (status === 403 || code === 'PERMISSION_DENIED' || code === 'THIRD_PARTY_AUTH_ERROR') return 'config';
  if (status === 0 || status === 429 || status >= 500 || code === 'QUOTA_EXCEEDED' || code === 'UNAVAILABLE' || code === 'INTERNAL')
    return 'retry';
  return 'drop';
}

/**
 * Mitteilung erledigt (push_done)? Ja, wenn sie auf mindestens einem Gerät ankam oder nichts mehr
 * zu wiederholen ist (kein Gerät, Schlüssel fehlen, Kennzeichen gelöscht …). Nur wenn alle Geräte
 * vorübergehend scheiterten, bleibt sie offen – push_claim holt sie nach 2 Minuten wieder (max. 5×).
 * So bekommt kein Gerät dieselbe Mitteilung doppelt.
 */
export function rowDone(results: DeviceResult[]): boolean {
  return results.includes('sent') || !results.includes('retry');
}

/** Gerät für Logs: nur die ersten 8 Zeichen */
export const short = (token: string) => `${String(token).slice(0, 8)}…`;

// ---------------------------------------------------------------------------
// Supabase (Service-Schlüssel)
// ---------------------------------------------------------------------------

function serviceHeaders(deps: Deps): Record<string, string> {
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  // neue Secret Keys (sb_secret_…) nur als apikey, alte service_role-Schlüssel (JWT) zusätzlich als Bearer
  return key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

const base = (deps: Deps) => (deps.env('SUPABASE_URL') ?? '').replace(/\/+$/, '');

function timedFetch(deps: Deps, url: string, init: RequestInit): Promise<Response> {
  const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;
  return deps.fetch(url, signal ? { ...init, signal } : init);
}

async function rpc(deps: Deps, name: string, args: Record<string, unknown>): Promise<unknown> {
  const res = await timedFetch(deps, `${base(deps)}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: serviceHeaders(deps),
    body: JSON.stringify(args),
  });
  const text = await res.text().catch(() => '');
  if (!res.ok) {
    // Skript 20261219090000_push_mitteilungen.sql fehlt noch
    if (res.status === 404 || /PGRST202|42883/.test(text)) throw new Error(`setup_missing: ${name}`);
    throw new Error(`${name}: ${res.status} ${text.slice(0, 200)}`);
  }
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

const DEVICE_COLUMNS = 'token,user_id,provider,platform,apns_env,notify_team,notify_tester,notify_offers,preview,last_ok_at';

/** Geräte (nur APNs/FCM) aller Empfänger einer Runde – in Stücken, damit die Adresse kurz bleibt */
async function loadDevices(deps: Deps, users: string[]): Promise<Map<string, Device[]>> {
  const out = new Map<string, Device[]>();
  const ids = [...new Set(users.filter((u) => UUID.test(u)))];
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    const res = await timedFetch(
      deps,
      `${base(deps)}/rest/v1/push_tokens?select=${DEVICE_COLUMNS}&provider=in.(apns,fcm)&user_id=in.(${part.join(',')})`,
      { headers: serviceHeaders(deps) },
    );
    if (!res.ok) throw new Error(`push_tokens lesen: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
    for (const d of (await res.json()) as Device[]) {
      const list = out.get(d.user_id) ?? [];
      list.push(d);
      out.set(d.user_id, list);
    }
  }
  return out;
}

async function removeDevice(deps: Deps, device: Device, why: string) {
  device.gone = true;
  const res = await timedFetch(deps, `${base(deps)}/rest/v1/push_tokens?token=eq.${encodeURIComponent(device.token)}`, {
    method: 'DELETE',
    headers: { ...serviceHeaders(deps), Prefer: 'return=minimal' },
  }).catch((e: unknown) => e as Error);
  if (res instanceof Response && res.ok) console.log(`push: Gerät ${short(device.token)} entfernt (${why})`);
  else console.warn(`push: Gerät ${short(device.token)} nicht entfernt`, res instanceof Response ? res.status : String(res));
}

/**
 * Zugestellt: last_ok_at = jetzt (daran erkennt push_register_device „Push klappt auf diesem Gerät“) und
 * bei Apple die gelernte Umgebung (Produktion oder Sandbox). last_ok_at höchstens einmal je Stunde neu.
 * Nur, solange das Kennzeichen noch zu diesem Konto gehört.
 */
async function noteDelivered(run: Run, device: Device, env?: ApnsEnv) {
  const patch: { apns_env?: ApnsEnv; last_ok_at?: string } = {};
  if (env && device.apns_env !== env) patch.apns_env = env;
  const last = device.last_ok_at ? Date.parse(device.last_ok_at) : NaN;
  if (patch.apns_env || !(last > run.now - OK_REFRESH_MS)) patch.last_ok_at = new Date(run.now).toISOString();
  if (!patch.apns_env && !patch.last_ok_at) return;
  if (patch.apns_env) device.apns_env = patch.apns_env;
  if (patch.last_ok_at) device.last_ok_at = patch.last_ok_at;
  const deps = run.deps;
  const res = await timedFetch(
    deps,
    `${base(deps)}/rest/v1/push_tokens?token=eq.${encodeURIComponent(device.token)}&user_id=eq.${encodeURIComponent(device.user_id)}`,
    { method: 'PATCH', headers: { ...serviceHeaders(deps), Prefer: 'return=minimal' }, body: JSON.stringify(patch) },
  ).catch((e: unknown) => e as Error);
  if (!(res instanceof Response && res.ok))
    console.warn(`push: Zustellung für ${short(device.token)} nicht gespeichert`, res instanceof Response ? res.status : String(res));
}

/**
 * Zustellung geht für den ganzen Anbieter gerade nicht (Geheimnis fehlt, Schlüssel abgelehnt, Google-API aus):
 * last_ok_at zurücksetzen. Dann meldet push_register_device beim nächsten Öffnen „unbestätigt“, und die App
 * zeigt ihre eigenen Mitteilungen wieder, statt sich auf Push zu verlassen, der nicht ankommt.
 */
async function noteUndelivered(run: Run, device: Device) {
  if (!device.last_ok_at) return;
  device.last_ok_at = null;
  const deps = run.deps;
  const res = await timedFetch(
    deps,
    `${base(deps)}/rest/v1/push_tokens?token=eq.${encodeURIComponent(device.token)}&user_id=eq.${encodeURIComponent(device.user_id)}`,
    { method: 'PATCH', headers: { ...serviceHeaders(deps), Prefer: 'return=minimal' }, body: JSON.stringify({ last_ok_at: null }) },
  ).catch((e: unknown) => e as Error);
  if (!(res instanceof Response && res.ok))
    console.warn(`push: „nicht zustellbar“ für ${short(device.token)} nicht gespeichert`, res instanceof Response ? res.status : String(res));
}

// ---------------------------------------------------------------------------
// Verschicken
// ---------------------------------------------------------------------------

type Run = {
  deps: Deps;
  now: number;
  apns: ApnsConfig | null;
  apnsBlocked: boolean;
  /** Apple für diesen Lauf gestoppt, weil Schlüssel/Einstellung falsch ist (nicht nur gedrosselt) */
  apnsDown: boolean;
  /** Apple-Tokens, die Apple in diesem Lauf abgelehnt hat (höchstens einmal je Lauf erneuert) */
  apnsRejected: Set<string>;
  fcm: ServiceAccount | null;
  fcmBroken: boolean;
  fcmBlocked: boolean;
  /** Google für diesen Lauf gestoppt, weil Anmeldung/Projekt falsch ist */
  fcmDown: boolean;
  said: Set<string>;
};

/** Hinweis nur einmal je Lauf ins Log */
function once(run: Run, key: string, write: () => void) {
  if (run.said.has(key)) return;
  run.said.add(key);
  write();
}

async function sendApns(run: Run, row: OutboxRow, device: Device): Promise<DeviceResult> {
  const cfg = run.apns;
  if (!cfg) {
    once(run, 'apns-missing', () => console.warn('push: APNS_KEY_ID / APNS_PRIVATE_KEY fehlen – iPhones übersprungen'));
    await noteUndelivered(run, device);
    return 'skipped';
  }
  if (run.apnsBlocked) {
    if (run.apnsDown) await noteUndelivered(run, device);
    return 'retry';
  }
  const known = device.apns_env === 'production' || device.apns_env === 'sandbox';
  let env: ApnsEnv = known ? device.apns_env! : 'production';
  for (let step = 0; step < 4; step++) {
    if (run.apnsBlocked) {
      // ein anderes Gerät hat Apple für diesen Lauf gestoppt
      if (run.apnsDown) await noteUndelivered(run, device);
      return 'retry';
    }
    let jwt: string;
    try {
      jwt = await apnsSharedJwt(run.deps, cfg, run.now, run.apnsRejected);
    } catch {
      once(run, 'apns-key', () => console.error('push: APNS_PRIVATE_KEY lässt sich nicht lesen (Inhalt der .p8-Datei?)'));
      run.apnsBlocked = true;
      run.apnsDown = true;
      await noteUndelivered(run, device);
      return 'retry';
    }
    let status = 0;
    let reason = '';
    try {
      const res = await timedFetch(run.deps, `${APNS_HOSTS[env]}/3/device/${encodeURIComponent(device.token)}`, {
        method: 'POST',
        headers: apnsHeaders(jwt, cfg.bundleId, run.now),
        body: JSON.stringify(apnsPayload(row, device)),
      });
      status = res.status;
      if (!res.ok) reason = String(((await res.json().catch(() => null)) as { reason?: string } | null)?.reason ?? '');
      else await res.body?.cancel().catch(() => {});
    } catch (e) {
      // APNs spricht nur HTTP/2 – scheitert schon die Verbindung, steht hier der Grund
      once(run, `apns-net-${env}`, () =>
        console.warn(`push: Apple (${env}) nicht erreichbar (HTTP/2?):`, String((e as Error)?.message ?? e).slice(0, 200)),
      );
    }
    const action = classifyApns(status, reason, env, known);
    switch (action) {
      case 'sent':
        await noteDelivered(run, device, env);
        return 'sent';
      case 'try_sandbox':
        env = 'sandbox';
        continue;
      case 'remove':
        await removeDevice(run.deps, device, `Apple ${env} ${status} ${reason}`.trim());
        return 'removed';
      case 'new_jwt':
        // schon erneuert (von einem anderen Gerät in diesem Lauf): mit dem neuen noch einmal
        if (run.apnsRejected.has(jwt)) continue;
        // auch das erneuerte Token abgelehnt: Schlüssel/Einstellung falsch – nicht immer neue signieren
        if (run.apnsRejected.size > 0) {
          run.apnsBlocked = true;
          run.apnsDown = true;
          once(run, 'apns-auth', () =>
            console.error(`push: Apple lehnt den Schlüssel ab (${env} ${status} ${reason}) – APNS_KEY_ID, APNS_TEAM_ID und den Schlüssel prüfen`),
          );
          await noteUndelivered(run, device);
          return 'retry';
        }
        // einmal je Lauf: gespeichertes Token löschen, neu signieren (apnsSharedJwt), wiederholen
        run.apnsRejected.add(jwt);
        continue;
      case 'throttled':
        // Token zu oft erneuert: kein neues signieren (das machte es schlimmer) – später mit demselben
        run.apnsBlocked = true;
        once(run, 'apns-throttled', () =>
          console.warn(`push: Apple ${status} ${reason} – Token wird nicht erneuert, Mitteilungen später noch einmal`),
        );
        return 'retry';
      case 'config':
        if (env === 'sandbox' && !known) {
          // Sandbox war nur ein Versuch (die Produktion kannte das Gerät nicht) – andere Geräte nicht aufhalten
          once(run, 'apns-sandbox', () =>
            console.warn(`push: Apple-Sandbox lehnt ab (${status} ${reason}) – ist der Schlüssel auch für Sandbox freigegeben?`),
          );
          return 'dropped';
        }
        run.apnsBlocked = true;
        run.apnsDown = true;
        once(run, 'apns-auth', () =>
          console.error(`push: Apple lehnt ab (${env} ${status} ${reason}) – APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID und den Schlüssel prüfen`),
        );
        await noteUndelivered(run, device);
        return 'retry';
      case 'retry':
        console.warn(`push: Apple ${env} ${status} ${reason} (${short(device.token)}) – später noch einmal`.replace(/\s+/g, ' '));
        return 'retry';
      default:
        console.warn(`push: Apple ${env} ${status} ${reason} (${short(device.token)}) – Mitteilung ${row.id} verworfen`);
        return 'dropped';
    }
  }
  return 'retry';
}

async function sendFcm(run: Run, row: OutboxRow, device: Device): Promise<DeviceResult> {
  const account = run.fcm;
  if (!account) {
    await noteUndelivered(run, device);
    if (run.fcmBroken) {
      once(run, 'fcm-broken', () => console.error('push: FCM_SERVICE_ACCOUNT ist kein gültiges Dienstkonto-JSON (project_id, client_email, private_key)'));
      return 'retry';
    }
    once(run, 'fcm-missing', () => console.warn('push: FCM_SERVICE_ACCOUNT fehlt – Android-Geräte übersprungen'));
    return 'skipped';
  }
  if (run.fcmBlocked) {
    if (run.fcmDown) await noteUndelivered(run, device);
    return 'retry';
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    let access: string;
    try {
      access = await fcmAccessToken(run.deps, account, run.now);
    } catch (e) {
      run.fcmBlocked = true;
      run.fcmDown = true;
      once(run, 'fcm-auth', () => console.error('push: Google-Anmeldung gescheitert:', String((e as Error)?.message ?? e).slice(0, 200)));
      await noteUndelivered(run, device);
      return 'retry';
    }
    let status = 0;
    let body: FcmErrorBody = null;
    try {
      const res = await timedFetch(run.deps, FCM_SEND(account.project_id), {
        method: 'POST',
        headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(fcmMessage(row, device)),
      });
      status = res.status;
      if (!res.ok) body = (await res.json().catch(() => null)) as FcmErrorBody;
      else await res.body?.cancel().catch(() => {});
    } catch (e) {
      once(run, 'fcm-net', () => console.warn('push: Google nicht erreichbar:', String((e as Error)?.message ?? e).slice(0, 200)));
    }
    const action = classifyFcm(status, body);
    const code = fcmErrorCode(body);
    switch (action) {
      case 'sent':
        await noteDelivered(run, device);
        return 'sent';
      case 'remove':
        await removeDevice(run.deps, device, `Google ${status} ${code}`.trim());
        return 'removed';
      case 'new_token':
        forgetFcmToken();
        if (attempt === 0) continue;
        run.fcmBlocked = true;
        run.fcmDown = true;
        once(run, 'fcm-auth', () => console.error(`push: Google lehnt die Anmeldung ab (${status} ${code})`));
        await noteUndelivered(run, device);
        return 'retry';
      case 'config':
        run.fcmBlocked = true;
        run.fcmDown = true;
        once(run, 'fcm-auth', () =>
          console.error(`push: Google lehnt ab (${status} ${code}) – Dienstkonto/Projekt prüfen (Firebase Cloud Messaging API an?)`),
        );
        await noteUndelivered(run, device);
        return 'retry';
      case 'retry':
        console.warn(`push: Google ${status} ${code} (${short(device.token)}) – später noch einmal`.replace(/\s+/g, ' '));
        return 'retry';
      default:
        console.warn(`push: Google ${status} ${code} (${short(device.token)}) – Mitteilung ${row.id} verworfen`);
        return 'dropped';
    }
  }
  return 'retry';
}

async function sendOne(run: Run, row: OutboxRow, device: Device): Promise<DeviceResult> {
  if (device.provider === 'apns') return sendApns(run, row, device);
  if (device.provider === 'fcm') return sendFcm(run, row, device);
  return 'skipped';
}

/** Je Gerät die Mitteilungen, die es haben will – in der Reihenfolge der Warteschlange */
export function deviceQueues(rows: OutboxRow[], devices: Map<string, Device[]>): { device: Device; rows: OutboxRow[] }[] {
  const byToken = new Map<string, { device: Device; rows: OutboxRow[] }>();
  for (const row of [...rows].sort((a, b) => Number(a.id) - Number(b.id))) {
    for (const device of devices.get(row.user_id) ?? []) {
      if (!wantsKind(device, row.kind)) continue;
      const entry = byToken.get(device.token) ?? { device, rows: [] };
      entry.rows.push(row);
      byToken.set(device.token, entry);
    }
  }
  return [...byToken.values()];
}

/** Höchstens `limit` Aufgaben gleichzeitig */
export async function pool<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.max(0, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) await work(items[next++]);
  });
  await Promise.all(runners);
}

/**
 * Warteschlange abarbeiten: push_claim (bis 200) -> Geräte laden -> verschicken (max. 10 parallel)
 * -> push_done für erledigte Zeilen. Wiederholt, bis nichts mehr da ist oder ~20 s um sind.
 */
export async function runOutbox(deps: Deps): Promise<Summary> {
  const clock = () => deps.now?.() ?? Date.now();
  const started = clock();
  const fcmRaw = deps.env('FCM_SERVICE_ACCOUNT');
  const fcm = parseServiceAccount(fcmRaw);
  const run: Run = {
    deps,
    now: started,
    apns: apnsConfig(deps.env),
    apnsBlocked: false,
    apnsDown: false,
    apnsRejected: new Set(),
    fcm,
    fcmBroken: !fcm && !!fcmRaw?.trim(),
    fcmBlocked: false,
    fcmDown: false,
    said: new Set(),
  };
  const summary: Summary = { rows: 0, sent: 0, failed: 0, skipped: 0, removed: 0 };

  for (let round = 0; round < 50; round++) {
    run.now = clock();
    const rows = ((await rpc(deps, 'push_claim', { p_limit: BATCH })) ?? []) as OutboxRow[];
    if (!Array.isArray(rows) || !rows.length) break;
    summary.rows += rows.length;

    const devices = await loadDevices(deps, rows.map((r) => r.user_id));
    const results = new Map<number, DeviceResult[]>(rows.map((r) => [r.id, []]));
    const queue = deviceQueues(rows, devices);

    // Geräte parallel, je Gerät der Reihe nach (älteste zuerst): Chat-Nachrichten kommen in der
    // richtigen Reihenfolge an, und ein gelöschtes Gerät bzw. die gelernte Umgebung gilt sofort.
    await pool(queue, PARALLEL, async ({ device, rows: mine }) => {
      for (const row of mine) {
        if (device.gone) return; // in dieser Runde gelöscht
        let result: DeviceResult;
        try {
          result = await sendOne(run, row, device);
        } catch (e) {
          console.error(`push: Mitteilung ${row.id} an ${short(device.token)}:`, String((e as Error)?.message ?? e).slice(0, 200));
          result = 'retry';
        }
        results.get(row.id)!.push(result);
        if (result === 'sent') summary.sent++;
        else if (result === 'skipped') summary.skipped++;
        else {
          summary.failed++;
          if (result === 'removed') summary.removed++;
        }
      }
    });

    const done = rows.filter((r) => rowDone(results.get(r.id) ?? [])).map((r) => r.id);
    if (done.length) await rpc(deps, 'push_done', { p_ids: done });
    if (rows.length < BATCH || clock() - started > BUDGET_MS) break;
  }
  return summary;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/**
 * POST (Inhalt egal) -> Warteschlange abarbeiten; alles andere 405. Jeder darf aufrufen (pg_net meldet
 * sich nicht an) – darum bekommt der Aufrufer nur { ok: true }; Zahlen und Fehlerdetails stehen im Log.
 */
export async function handleRequest(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });
  await req.body?.cancel().catch(() => {});
  if (!deps.env('SUPABASE_URL') || !deps.env('SUPABASE_SERVICE_ROLE_KEY')) return json(500, { ok: false, error: 'not_configured' });
  try {
    const s = await runOutbox(deps);
    if (s.rows > 0)
      console.log(`push: ${s.rows} Mitteilungen – ${s.sent} zugestellt, ${s.failed} gescheitert (${s.removed} Geräte entfernt), ${s.skipped} übersprungen`);
    return json(200, { ok: true });
  } catch (e) {
    const detail = String((e as Error)?.message ?? e).slice(0, 200);
    console.error('push:', detail);
    return json(500, { ok: false, error: detail.startsWith('setup_missing') ? 'setup_missing' : 'unexpected' });
  }
}
