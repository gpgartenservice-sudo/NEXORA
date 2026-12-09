/**
 * Server-Funktion "account": das eigene Konto in der App löschen
 * (App Store Richtlinie 5.1.1(v), Art. 17 DSGVO). Konten in auth.users löschen geht nur mit
 * dem Service-Schlüssel – deshalb hier und nicht in der App.
 *
 *   POST { mode: "check" }
 *        -> was beim Löschen passiert (für die Warnungen in der App):
 *           { email, blocked, subscription, companies, team_people, memberships }
 *   POST { mode: "delete", confirm: "<E-Mail des Kontos>" }
 *        1. prüfen: angemeldet, E-Mail richtig abgetippt, kein laufendes Stripe-Abo
 *           (sonst 409 subscription_active – erst kündigen, sonst bucht Stripe weiter ab)
 *        2. account_delete_prepare: Abo noch einmal prüfen, Missbrauchsschutz, Kündigung
 *           „ganzes Konto“ erledigt, Kalender-Links fremder Teams neu, Besitz an Dateien lösen
 *        3. TikTok-Zugang auch bei TikTok zurückziehen (über die Funktion "social") und
 *           Google-Ads-Zugang bei Google zurückziehen (über die Funktion "ads") – je EIGENER Firma mit
 *           Verbindung einmal, mit Header x-lunaxora-company = Firmen-ID (Verbindungen gehören seit
 *           20261222090000_konten_pro_firma.sql der Firma). Nie ohne Header und nie für Firmen, in denen
 *           man nur Teammitglied ist – das würde die Verbindung des Arbeitgebers trennen.
 *        4. Belege ("receipts") und Dokumente ("business-files") aller eigenen Firmen im Speicher
 *           löschen (Ordner = Firmen-ID)
 *        5. Von der Warteliste der Website austragen (Funktion "waitlist" im eigenen Supabase-Projekt
 *           der Website, mit der Anmeldung des Nutzers – die Warteliste prüft sie beim Auth-Server der
 *           App). Nur „best effort“: klappt es nicht, wird das Konto trotzdem gelöscht; dann steht im Log
 *           "waitlist_ref" (16 Zeichen SHA-256 der Adresse, nie die Adresse) – austragen von Hand, README
 *           Abschnitt 18.
 *        6. Konto löschen (Auth-Admin-API) – alles Weitere löscht die Datenbank mit
 *           (on delete cascade, siehe 20261206090000_konto_loeschen.sql; Tester-Anfrage, Türchen und
 *           Sprache der Website: 20261217090000_website_konto.sql; Social-/Werbe-Verbindungen hängen an
 *           der Firma und gehen mit ihr: 20261222090000_konten_pro_firma.sql)
 *        -> { deleted: true }
 *
 * Unsere eigenen Rechnungen an den Kunden liegen bei Stripe und bleiben dort (Aufbewahrungspflicht).
 *
 * Einrichtung: supabase/README.md, Abschnitt 18. Vorher das Skript 20261206090000_konto_loeschen.sql
 * ausführen. „Verify JWT“ ausschalten – die Funktion prüft die Anmeldung selbst.
 * Keine eigenen Geheimnisse: SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY stellt Supabase bereit.
 *   WAITLIST_FUNCTION_URL  (optional) Adresse der Funktion "waitlist", Standard
 *                          https://foqjsghohiykixqtruwq.supabase.co/functions/v1/waitlist;
 *                          „aus“ (alles ohne https://) = nicht von der Warteliste austragen
 */

type Deps = {
  env: (key: string) => string | undefined;
  fetch: typeof fetch;
};

type User = { id: string; email: string | null };

export type DeletionInfo = {
  subscription: {
    status: string;
    source: string;
    tier: string | null;
    current_period_end: string | null;
    /** Stripe-Abo läuft und ist nicht gekündigt */
    running: boolean;
    /** Abo über App Store / Google Play */
    store: boolean;
    /** Kündigung über lunaxora.de/kuendigen/ ist eingegangen, aber noch nicht eingetragen */
    cancel_pending: boolean;
  } | null;
  companies: { id: string; name: string | null; primary: boolean; members: number }[];
  team_people: number;
  memberships: { company_id: string; name: string | null }[];
};

/** Speicher mit Ordnern je Firma: Belege und Dokumente (Gewerbe, ELSTER, Verträge …) */
export const BUCKETS = ['receipts', 'business-files'] as const;
const PAGE = 1000;
/** höchstens so viele Seiten je Firma (= 50.000 Belege) */
const MAX_PAGES = 50;
const SOCIAL_TIMEOUT_MS = 8000;
/** Offene Firma für die Funktionen "social"/"ads" (wie in der App, Skript 20261127090000_mehrere_firmen.sql) */
const COMPANY_HEADER = 'x-lunaxora-company';
const COMPANY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Warteliste der Website: eigenes Supabase-Projekt (anderes Konto), Funktion "waitlist" */
export const WAITLIST_API = 'https://foqjsghohiykixqtruwq.supabase.co/functions/v1/waitlist';
/** Wer keine E-Mail-Adresse hat, tippt dieses Wort */
export const CONFIRM_WORD = 'LÖSCHEN';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-lunaxora-company',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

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
// Reine Helfer (mit Unit-Tests)
// ---------------------------------------------------------------------------

/** Hat der Nutzer die E-Mail seines Kontos richtig abgetippt? (Groß/klein und Leerzeichen egal) */
export function confirmMatches(typed: unknown, email: string | null): boolean {
  if (typeof typed !== 'string') return false;
  const t = typed.normalize('NFC').trim().toLowerCase();
  const expected = ((email ?? '').trim() || CONFIRM_WORD).normalize('NFC').toLowerCase();
  return t.length > 0 && t === expected;
}

/** Was verhindert das Löschen gerade? null = nichts */
export function blockedReason(info: Pick<DeletionInfo, 'subscription'> | null): 'subscription_active' | null {
  return info?.subscription?.running ? 'subscription_active' : null;
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------

async function signedInUser(req: Request, deps: Deps): Promise<User | null> {
  const auth = req.headers.get('Authorization');
  const apikey = req.headers.get('apikey');
  const url = deps.env('SUPABASE_URL');
  if (!auth?.startsWith('Bearer ') || !apikey || !url) return null;
  const res = await deps.fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
  if (!res.ok) return null;
  const u = (await res.json().catch(() => null)) as { id?: string; email?: string } | null;
  return u?.id ? { id: u.id, email: u.email ?? null } : null;
}

function serviceHeaders(deps: Deps): Record<string, string> {
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  // neue Secret Keys (sb_secret_…) nur als apikey, alte service_role-Schlüssel (JWT) zusätzlich als Bearer
  return key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

const base = (deps: Deps) => (deps.env('SUPABASE_URL') ?? '').replace(/\/+$/, '');
const short = async (res: Response) => `${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`.trim();

/** Datenbank-Funktion mit dem Service-Schlüssel aufrufen */
async function rpc<T>(deps: Deps, name: string, args: Record<string, unknown>): Promise<T> {
  const res = await deps.fetch(`${base(deps)}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: serviceHeaders(deps),
    body: JSON.stringify(args),
  });
  if (res.ok) return (await res.json()) as T;
  const text = await res.text().catch(() => '');
  // Skript 20261206090000_konto_loeschen.sql fehlt noch
  if (res.status === 404 || /PGRST202|42883/.test(text)) throw new Failure(500, 'setup_missing', name);
  if (/subscription_active/.test(text)) throw new Failure(409, 'subscription_active');
  throw new Failure(500, 'db_error', `${name}: ${res.status} ${text.slice(0, 200)}`);
}

async function loadInfo(deps: Deps, user: User): Promise<DeletionInfo> {
  const info = await rpc<DeletionInfo | null>(deps, 'account_deletion_info', { p_user: user.id });
  if (!info) throw new Failure(404, 'user_not_found');
  return {
    subscription: info.subscription ?? null,
    companies: info.companies ?? [],
    team_people: info.team_people ?? 0,
    memberships: info.memberships ?? [],
  };
}

/**
 * Alle Dateien eines Ordners im Speicher löschen: Seite für Seite auflisten und löschen,
 * bis nichts mehr übrig ist. Gibt die Anzahl gelöschter Dateien zurück.
 */
export async function purgeFolder(deps: Deps, bucket: string, folder: string): Promise<number> {
  let removed = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const list = await deps.fetch(`${base(deps)}/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: serviceHeaders(deps),
      body: JSON.stringify({ prefix: folder, limit: PAGE, offset: 0, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!list.ok) {
      const text = await list.text().catch(() => '');
      // Speicher gibt es (noch) nicht -> nichts zu löschen
      if (/bucket not found/i.test(text)) return removed;
      throw new Failure(502, 'storage_failed', `Liste ${folder}: ${list.status} ${text.slice(0, 200)}`);
    }
    const items = ((await list.json().catch(() => [])) as { name?: string; id?: string | null }[]) ?? [];
    // Unterordner (id null) gibt es hier nicht: <Firma>/<Datei>
    const paths = items.filter((i) => i?.name && i.id !== null).map((i) => `${folder}/${i.name}`);
    if (!paths.length) return removed;
    const del = await deps.fetch(`${base(deps)}/storage/v1/object/${bucket}`, {
      method: 'DELETE',
      headers: serviceHeaders(deps),
      body: JSON.stringify({ prefixes: paths }),
    });
    if (!del.ok) throw new Failure(502, 'storage_failed', `Löschen ${folder}: ${await short(del)}`);
    removed += paths.length;
    if (items.length < PAGE) return removed;
  }
  throw new Failure(502, 'storage_failed', `${folder}: zu viele Dateien`);
}

/** Ergebnis fürs Log: in wie vielen eigenen Firmen getrennt bzw. nicht geklappt (nie Firmen-IDs) */
export type RevokeResult = { ok: number; failed: number };

/**
 * Welche der EIGENEN Firmen haben eine Verbindung in dieser Tabelle? Ein Aufruf mit dem
 * Service-Schlüssel über alle eigenen Firmen (user_id = Firmen-ID, Skript
 * 20261222090000_konten_pro_firma.sql; vor dem Skript gibt es Zeilen nur in der ersten Firma,
 * deren ID die Konto-ID ist). Zurück kommen nur IDs aus `companies` – Firmen, in denen man nur
 * Teammitglied ist, stehen dort nie drin. Tabelle fehlt o. Ä. = nichts zu tun.
 */
export async function companiesWithConnection(
  deps: Deps,
  table: 'social_accounts' | 'ads_accounts',
  filter: string,
  companies: string[],
): Promise<string[]> {
  const own = companies.filter((id) => COMPANY_ID.test(id));
  if (!own.length) return [];
  const rows = await deps.fetch(
    `${base(deps)}/rest/v1/${table}?user_id=in.(${own.join(',')})&${filter}&select=user_id`,
    { headers: serviceHeaders(deps) },
  );
  if (!rows.ok) return [];
  const found = (await rows.json().catch(() => [])) as { user_id?: unknown }[];
  if (!Array.isArray(found)) return [];
  const hit = new Set(found.map((r) => r?.user_id).filter((id): id is string => typeof id === 'string'));
  // Reihenfolge der eigenen Firmen, jede höchstens einmal
  return own.filter((id) => hit.has(id));
}

/**
 * Die Funktion "social" bzw. "ads" trennt die Verbindung – je Firma EINMAL, mit der Anmeldung des
 * Nutzers und dem Header x-lunaxora-company = diese Firma (ohne Header nähme die Datenbank die
 * Standard-Firma, also womöglich die des Arbeitgebers). Nacheinander, nicht gleichzeitig: Steckt
 * dasselbe TikTok-/Google-Konto in zwei eigenen Firmen, zieht die Funktion den Zugang erst beim
 * letzten Trennen beim Anbieter zurück (vorher ist es ja noch woanders verbunden).
 */
async function disconnectEach(
  req: Request,
  deps: Deps,
  fn: 'social' | 'ads',
  body: Record<string, unknown>,
  companies: string[],
  label: string,
): Promise<RevokeResult> {
  const result: RevokeResult = { ok: 0, failed: 0 };
  for (const company of companies) {
    if (!COMPANY_ID.test(company)) continue;
    try {
      const res = await deps.fetch(`${base(deps)}/functions/v1/${fn}`, {
        method: 'POST',
        headers: {
          Authorization: req.headers.get('Authorization') ?? '',
          apikey: req.headers.get('apikey') ?? '',
          'Content-Type': 'application/json',
          [COMPANY_HEADER]: company,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SOCIAL_TIMEOUT_MS),
      });
      if (res.ok) result.ok++;
      else {
        result.failed++;
        console.warn(`account: ${label} trennen`, res.status);
      }
    } catch (e) {
      result.failed++;
      console.warn(`account: ${label} trennen`, String((e as Error)?.message ?? e).slice(0, 200));
    }
  }
  return result;
}

/**
 * TikTok: Zugang auch bei TikTok zurückziehen – über die Funktion "social" (die kennt den
 * Schlüssel der verschlüsselten Zugangsdaten), in jeder eigenen Firma mit TikTok-Verbindung.
 * Instagram: kein Zurückziehen (wie bisher), die Zeile geht mit der Firma. Nur „best effort“:
 * klappt es nicht, löscht die Datenbank die Verbindung trotzdem mit der Firma.
 */
async function revokeTikTok(req: Request, deps: Deps, companies: string[]): Promise<RevokeResult> {
  try {
    const found = await companiesWithConnection(deps, 'social_accounts', 'platform=eq.tiktok', companies);
    return await disconnectEach(req, deps, 'social', { action: 'disconnect', platform: 'tiktok' }, found, 'TikTok');
  } catch (e) {
    console.warn('account: TikTok trennen', String((e as Error)?.message ?? e).slice(0, 200));
    return { ok: 0, failed: 0 };
  }
}

/**
 * Google Ads (Bereich Werbung): Zugang auch bei Google zurückziehen – über die Funktion "ads", in
 * jeder eigenen Firma mit Google-Ads-Verbindung. Nur „best effort“ wie bei TikTok: Die Datenbank
 * löscht die Verbindung ohnehin mit der Firma.
 */
async function revokeGoogleAds(req: Request, deps: Deps, companies: string[]): Promise<RevokeResult> {
  try {
    // Tabelle fehlt (Skript noch nicht eingespielt) oder nichts verbunden: nichts zu tun
    const found = await companiesWithConnection(deps, 'ads_accounts', 'provider=eq.google_ads', companies);
    return await disconnectEach(req, deps, 'ads', { action: 'disconnect' }, found, 'Google Ads');
  } catch (e) {
    console.warn('account: Google Ads trennen', String((e as Error)?.message ?? e).slice(0, 200));
    return { ok: 0, failed: 0 };
  }
}

/** Ergebnis fürs Log: ausgetragen / stand nicht drauf / hat nicht geklappt / nicht versucht (keine E-Mail, abgeschaltet) */
export type WaitlistResult = 'removed' | 'not_listed' | 'failed' | 'skipped';

/**
 * Warteliste der Website: den Eintrag mit der E-Mail des Kontos löschen – über die Funktion "waitlist"
 * im Projekt der Website (action account_leave). Sie bekommt die Anmeldung des Nutzers aus dieser
 * Lösch-Anfrage und prüft sie selbst beim Auth-Server der App; deshalb VOR dem Löschen des Kontos und
 * ohne eigene Geheimnisse. Nur „best effort“: Fehler halten das Löschen nie auf. Im Log nur der Status.
 */
async function removeFromWaitlist(req: Request, deps: Deps, user: User): Promise<WaitlistResult> {
  // ohne E-Mail-Adresse kann das Konto nicht auf der Warteliste stehen
  if (!user.email?.trim()) return 'skipped';
  const url = deps.env('WAITLIST_FUNCTION_URL')?.trim() || WAITLIST_API;
  if (!url.startsWith('https://')) return 'skipped';
  try {
    const res = await deps.fetch(url, {
      method: 'POST',
      headers: { Authorization: req.headers.get('Authorization') ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'account_leave' }),
      signal: AbortSignal.timeout(SOCIAL_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn('account: Warteliste austragen', res.status);
      return 'failed';
    }
    const data = (await res.json().catch(() => null)) as { ok?: unknown; removed?: unknown } | null;
    if (data?.ok !== true) return 'failed';
    return data.removed === true ? 'removed' : 'not_listed';
  } catch (e) {
    console.warn('account: Warteliste austragen', String((e as Error)?.message ?? e).slice(0, 200));
    return 'failed';
  }
}

/**
 * Kennung fürs Log, wenn das Austragen nicht geklappt hat (Konto ist danach weg, die Adresse also nirgends
 * mehr zu sehen): die ersten 16 Hex-Zeichen von SHA-256(E-Mail klein, ohne Leerzeichen) – nie die Adresse
 * selbst. Domain mit Umlauten wie in der Warteliste als Punycode (münchen.de -> xn--mnchen-3ya.de).
 * Damit findet man den Eintrag im Wartelisten-Projekt und trägt ihn von Hand aus (README Abschnitt 18).
 */
export async function waitlistRef(email: string): Promise<string> {
  let e = email.trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at > 0 && /[^\x00-\x7f]/.test(e.slice(at + 1))) {
    try {
      e = `${e.slice(0, at)}@${new URL(`http://${e.slice(at + 1)}`).hostname}`;
    } catch {
      // keine gültige Domain: bleibt, wie sie ist
    }
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(e)));
  return Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function deleteAuthUser(deps: Deps, userId: string) {
  const res = await deps.fetch(`${base(deps)}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: serviceHeaders(deps),
    body: JSON.stringify({ should_soft_delete: false }),
  });
  // schon weg (z. B. doppelt getippt) -> auch gut
  if (res.ok || res.status === 404) return;
  throw new Failure(500, 'delete_failed', await short(res));
}

// ---------------------------------------------------------------------------

async function check(user: User, deps: Deps): Promise<Response> {
  const info = await loadInfo(deps, user);
  return json(200, { email: user.email, blocked: blockedReason(info), ...info });
}

async function remove(req: Request, user: User, body: Record<string, unknown>, deps: Deps): Promise<Response> {
  if (!confirmMatches(body.confirm, user.email)) return json(400, { error: 'confirm_mismatch' });

  const info = await loadInfo(deps, user);
  const blocked = blockedReason(info);
  if (blocked) return json(409, { error: blocked, subscription: info.subscription });

  // prüft das Abo noch einmal in der Datenbank, bevor irgendetwas endgültig weg ist
  const prepared = await rpc<{ companies?: string[]; files_released?: number }>(deps, 'account_delete_prepare', {
    p_user: user.id,
  });

  // alle EIGENEN Firmen (erste Firma = Konto-ID, weitere Firmen eigene IDs) – nie Firmen, in denen
  // man nur Teammitglied ist (info.memberships)
  const companies = new Set([...(prepared?.companies ?? []), ...info.companies.map((c) => c.id)]);

  // TikTok und Google Ads je eigener Firma beim Anbieter zurückziehen
  const tiktok = await revokeTikTok(req, deps, [...companies]);
  const googleAds = await revokeGoogleAds(req, deps, [...companies]);

  // Belege und Dokumente aller eigenen Firmen
  let files = 0;
  for (const bucket of BUCKETS) for (const id of companies) files += await purgeFolder(deps, bucket, id);

  // Warteliste der Website: direkt vor dem Konto (danach gilt die Anmeldung nicht mehr; scheitert
  // vorher etwas, bleibt der Eintrag stehen)
  const waitlist = await removeFromWaitlist(req, deps, user);
  // nicht geklappt: Kennung (Hash, nicht die Adresse) ins Log – damit lässt sich der Eintrag von Hand austragen
  const waitlistRefValue = waitlist === 'failed' && user.email ? await waitlistRef(user.email).catch(() => null) : null;

  await deleteAuthUser(deps, user.id);

  console.log(
    'account: Konto gelöscht',
    JSON.stringify({
      companies: info.companies.length,
      team_people: info.team_people,
      files,
      // Anzahl eigener Firmen, in denen getrennt wurde (bzw. nicht geklappt hat)
      tiktok: tiktok.ok,
      ...(tiktok.failed ? { tiktok_failed: tiktok.failed } : {}),
      google_ads: googleAds.ok,
      ...(googleAds.failed ? { google_ads_failed: googleAds.failed } : {}),
      waitlist,
      ...(waitlistRefValue ? { waitlist_ref: waitlistRefValue } : {}),
      released: prepared?.files_released ?? 0,
    }),
  );
  return json(200, { deleted: true, files });
}

export async function handleRequest(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!deps.env('SUPABASE_URL') || !deps.env('SUPABASE_SERVICE_ROLE_KEY')) return json(500, { error: 'not_configured' });

  try {
    const user = await signedInUser(req, deps);
    if (!user) return json(401, { error: 'not_signed_in' });
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json(400, { error: 'invalid_body' });
    }
    if (body?.mode === 'check') return await check(user, deps);
    if (body?.mode === 'delete') return await remove(req, user, body, deps);
    return json(400, { error: 'invalid_mode' });
  } catch (e) {
    if (e instanceof Failure) {
      if (e.status >= 500) console.error('account', e.code, e.detail ?? '');
      return json(e.status, { error: e.code, ...(e.detail ? { detail: e.detail } : {}) });
    }
    console.error('account', e);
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
