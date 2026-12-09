/**
 * Bereich „Werbung“ (Google Ads) – reine Logik mit Unit-Tests: Summen, Tagesverlauf,
 * Kampagnenliste und Formatierung. Die Zahlen kommen von der Server-Funktion „ads“.
 *
 * Jede Firma hat ihre eigene Google-Ads-Verbindung (Skript 20261222090000_konten_pro_firma.sql).
 * Sehen darf sie, wer im Team Social Media sehen darf; verbinden, aktualisieren, wechseln und
 * trennen nur mit Social Media „bearbeiten“ (Inhaber und Mitgründer dürfen immer).
 */

import { roleErrorText } from '../team/roles';

/** Werbekonto zur Auswahl nach der Anmeldung. login = Konto, über das zugegriffen wird */
export type AdsChoice = { id: string; name: string | null; login: string; manager_name?: string | null; test?: boolean };

export type AdsAccount = {
  id: string;
  provider: 'google_ads';
  customer_id: string | null;
  login_customer_id: string | null;
  name: string | null;
  currency_code: string | null;
  time_zone: string | null;
  test_account: boolean;
  choices: AdsChoice[] | null;
  /** choose = noch kein Werbekonto gewählt; reconnect = Zugang abgelaufen */
  status: 'ok' | 'choose' | 'reconnect';
  last_error: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AdsCampaign = {
  account_id: string;
  campaign_id: string;
  name: string | null;
  status: string | null;
  channel: string | null;
  budget_micros: number | null;
};

export type AdsStat = {
  account_id: string;
  campaign_id: string;
  day: string;
  impressions: number;
  clicks: number;
  cost_micros: number;
  conversions: number;
  conversions_value: number;
};

export type AdsRange = '7' | '30' | '90';
export const RANGES: { value: AdsRange; label: string }[] = [
  { value: '7', label: '7 Tage' },
  { value: '30', label: '30 Tage' },
  { value: '90', label: '90 Tage' },
];

const MICROS = 1_000_000;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** Tag minus `days` Tage (JJJJ-MM-TT) */
export function dayBefore(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
}

/** Heute (JJJJ-MM-TT) in der Zeitzone des Werbekontos – ungültig/leer: Deutschland */
export function todayIn(timeZone: string | null | undefined, now = Date.now()): string {
  const format = (tz: string) => new Date(now).toLocaleDateString('en-CA', { timeZone: tz });
  try {
    return format(timeZone || 'Europe/Berlin');
  } catch {
    return format('Europe/Berlin');
  }
}

/** Erster Tag eines Zeitraums von `days` Tagen bis einschließlich `today` */
export const rangeStart = (today: string, days: number) => dayBefore(today, days - 1);

/** Kunden-ID wie in Google Ads: 123-456-7890 */
export function formatCustomerId(id: string | null | undefined): string {
  if (!id) return '';
  return /^\d{10}$/.test(id) ? `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}` : id;
}

/** Betrag aus Micros (1 € = 1.000.000) in der Währung des Kontos */
export function money(micros: number, currency: string | null | undefined, digits = 2): string {
  const value = n(micros) / MICROS;
  try {
    return value.toLocaleString('de-DE', {
      style: 'currency',
      currency: currency || 'EUR',
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  } catch {
    return `${value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${currency ?? ''}`.trim();
  }
}

/** Ganze Zahl mit Tausenderpunkten */
export const count = (v: number) => Math.round(n(v)).toLocaleString('de-DE');

/** Conversions können Kommazahlen sein (z. B. 3,5) */
export const conversionsText = (v: number) => n(v).toLocaleString('de-DE', { maximumFractionDigits: 1 });

/** Anteil als Prozent (0.0423 → „4,2 %“) */
export const percent = (v: number | null) =>
  v === null ? '–' : `${(v * 100).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

export type AdsSummary = {
  impressions: number;
  clicks: number;
  costMicros: number;
  conversions: number;
  value: number;
  /** Klickrate (Klicks / Impressionen) */
  ctr: number | null;
  /** Kosten pro Klick in Micros */
  cpcMicros: number | null;
  /** Kosten pro Conversion in Micros */
  cpaMicros: number | null;
  /** Umsatz pro ausgegebenem Euro (Conversion-Wert / Kosten) */
  roas: number | null;
};

/** Summen und Kennzahlen für den Zeitraum from…to (einschließlich) */
export function summarize(stats: AdsStat[], from: string, to: string, campaignId?: string): AdsSummary {
  let impressions = 0;
  let clicks = 0;
  let costMicros = 0;
  let conversions = 0;
  let value = 0;
  for (const s of stats) {
    if (s.day < from || s.day > to || (campaignId && s.campaign_id !== campaignId)) continue;
    impressions += n(s.impressions);
    clicks += n(s.clicks);
    costMicros += n(s.cost_micros);
    conversions += n(s.conversions);
    value += n(s.conversions_value);
  }
  conversions = Math.round(conversions * 100) / 100;
  value = Math.round(value * 100) / 100;
  return {
    impressions,
    clicks,
    costMicros,
    conversions,
    value,
    ctr: impressions > 0 ? clicks / impressions : null,
    cpcMicros: clicks > 0 ? costMicros / clicks : null,
    cpaMicros: conversions > 0 ? costMicros / conversions : null,
    roas: costMicros > 0 && value > 0 ? value / (costMicros / MICROS) : null,
  };
}

/** Kosten und Klicks je Tag (lückenlos, Tage ohne Werbung = 0) */
export function dailySeries(stats: AdsStat[], from: string, to: string) {
  const byDay = new Map<string, { costMicros: number; clicks: number; conversions: number }>();
  for (const s of stats) {
    if (s.day < from || s.day > to) continue;
    const d = byDay.get(s.day) ?? { costMicros: 0, clicks: 0, conversions: 0 };
    d.costMicros += n(s.cost_micros);
    d.clicks += n(s.clicks);
    d.conversions += n(s.conversions);
    byDay.set(s.day, d);
  }
  const days: { day: string; costMicros: number; clicks: number; conversions: number }[] = [];
  for (let day = from, guard = 0; day <= to && guard < 400; day = dayBefore(day, -1), guard++) {
    days.push({ day, ...(byDay.get(day) ?? { costMicros: 0, clicks: 0, conversions: 0 }) });
  }
  return days;
}

export type CampaignLine = AdsSummary & {
  campaign_id: string;
  name: string;
  status: string | null;
  channel: string | null;
  budget_micros: number | null;
};

/**
 * Kampagnen mit ihren Zahlen im Zeitraum, teuerste zuerst. Kampagnen ohne Ausspielung im Zeitraum
 * erscheinen nur, wenn sie aktiv sind (dann sieht man, dass sie nichts ausgeben).
 */
export function campaignLines(campaigns: AdsCampaign[], stats: AdsStat[], from: string, to: string): CampaignLine[] {
  const known = new Map(campaigns.map((c) => [c.campaign_id, c]));
  const ids = new Set<string>();
  for (const s of stats) if (s.day >= from && s.day <= to) ids.add(s.campaign_id);
  for (const c of campaigns) if (c.status === 'ENABLED') ids.add(c.campaign_id);
  return [...ids]
    .map((id) => {
      const c = known.get(id);
      return {
        ...summarize(stats, from, to, id),
        campaign_id: id,
        name: c?.name ?? `Kampagne ${id}`,
        status: c?.status ?? null,
        channel: c?.channel ?? null,
        budget_micros: c?.budget_micros ?? null,
      };
    })
    .sort((a, b) => b.costMicros - a.costMicros || b.clicks - a.clicks || a.name.localeCompare(b.name, 'de'));
}

/** Status einer Kampagne auf Deutsch */
export function statusLabel(status: string | null | undefined): string {
  if (status === 'ENABLED') return 'Aktiv';
  if (status === 'PAUSED') return 'Pausiert';
  if (status === 'REMOVED') return 'Entfernt';
  return 'Unbekannt';
}

const CHANNEL: Record<string, string> = {
  SEARCH: 'Suche',
  DISPLAY: 'Display',
  SHOPPING: 'Shopping',
  VIDEO: 'Video',
  PERFORMANCE_MAX: 'Performance Max',
  DEMAND_GEN: 'Demand Gen',
  MULTI_CHANNEL: 'App',
  SMART: 'Smart',
  LOCAL: 'Lokal',
  LOCAL_SERVICES: 'Lokale Dienstleistungen',
  HOTEL: 'Hotel',
  TRAVEL: 'Reisen',
};

/** Kampagnentyp auf Deutsch */
export const channelLabel = (channel: string | null | undefined) => (channel ? (CHANNEL[channel] ?? 'Sonstige') : '');

/**
 * Wie wird hier mit Google verbunden?
 * - native: Handy-App (Anmeldefenster des Systems)
 * - web: die App läuft als normale Webseite (Seite wechselt zu Google und kommt zurück)
 * - browser: Mac-App. Google lässt die Anmeldung in eingebetteten Fenstern nicht zu – die
 *   Anmeldung läuft im Standard-Browser des Mac und kommt danach in die Mac-App zurück.
 * - phone: ältere Mac-App ohne Browser-Anmeldung – verbunden wird in der Handy-App. Ein verbundenes
 *   Konto zeigt seine Zahlen auch auf dem Mac (Aktualisieren, Konto wechseln, Trennen laufen über den Server).
 * - null: hier geht es nicht
 */
export type AdsConnectMode = 'native' | 'web' | 'browser' | 'phone' | null;

export function adsConnectMode(env: {
  desktop: boolean;
  /** Mac-App kann die Anmeldung im Standard-Browser öffnen */
  browserLogin?: boolean;
  os: string;
  hasWindow: boolean;
}): AdsConnectMode {
  if (env.desktop) return env.browserLogin ? 'browser' : 'phone';
  if (env.os === 'ios' || env.os === 'android') return 'native';
  return env.os === 'web' && env.hasWindow ? 'web' : null;
}

/** Kann hier selbst verbunden werden (Knopf „Mit Google verbinden“ / „Neu verbinden“)? */
export const adsCanConnect = (mode: AdsConnectMode) => mode === 'native' || mode === 'web' || mode === 'browser';

/** Hinweis in der Mac-App, solange Google im Browser offen ist */
export const ADS_BROWSER_WAIT =
  'Google ist jetzt in deinem Browser offen. Melde dich dort an und gib den Zugriff frei – danach geht es hier automatisch weiter.';

export type AdsReturnUrl =
  | { kind: 'code'; code: string; state: string }
  | { kind: 'denied'; error: string; description?: string }
  | { kind: 'mismatch' };

/**
 * Rückleitung der Server-Funktion nach der Anmeldung lesen (…?ads_code=…&ads_state=… oder
 * ads_error=…). Der Code zählt nur, wenn ads_state genau zu dieser Anmeldung gehört.
 */
export function readAdsReturnUrl(url: string, expectedState: string): AdsReturnUrl {
  let params: URLSearchParams;
  try {
    params = new URL(url).searchParams;
  } catch {
    return { kind: 'mismatch' };
  }
  const error = params.get('ads_error');
  if (error) return { kind: 'denied', error, description: params.get('ads_error_description') ?? undefined };
  const code = params.get('ads_code');
  const state = params.get('ads_state');
  if (!code || !state || !expectedState || state !== expectedState) return { kind: 'mismatch' };
  return { kind: 'code', code, state };
}

/** Hinweis in einer älteren Mac-App (ohne Browser-Anmeldung) statt des Knopfs „Mit Google verbinden“ */
export const ADS_CONNECT_ON_PHONE =
  'Google Ads verbindest du in der LUNAXORA-App auf deinem iPhone oder Android-Handy. Danach siehst du die Zahlen auch hier.';
/** Hinweis in der Mac-App, wenn der Zugang abgelaufen ist (statt „Neu verbinden“) */
export const ADS_RECONNECT_ON_PHONE =
  'Neu verbinden kannst du Google Ads in der LUNAXORA-App auf deinem iPhone oder Android-Handy. Danach siehst du die Zahlen auch hier.';

/** Hinweis für Teammitglieder, die Werbung nur ansehen dürfen */
export const ADS_READ_ONLY = 'Du kannst die Zahlen ansehen. Verbinden und aktualisieren darf, wer bei Social Media „bearbeiten“ hat.';
/** Die offene Firma ist für die Server-Funktion nicht (mehr) erreichbar */
export const ADS_COMPANY_FORBIDDEN = 'Du hast keinen Zugriff mehr auf diese Firma. Wechsle die Firma und versuch es nochmal.';

/** Fehler der Server-Funktion „ads“ zu Rechten und Firma → Text, sonst null */
export function adsAccessError(code: string | null | undefined): string | null {
  if (code === 'company_forbidden') return ADS_COMPANY_FORBIDDEN;
  // Werbung hängt am Recht „Social Media“
  if (code && code.startsWith('role_forbidden')) return roleErrorText(code.includes(':') ? code : 'role_forbidden:social');
  return null;
}

/**
 * Meldung nach dem Trennen. revoked kommt von der Server-Funktion: true = Google hat das Zurückziehen
 * bestätigt; false = nicht zurückgezogen (z. B. steckt dieselbe Google-Anmeldung noch in einer anderen
 * Firma – Google nähme sonst auch dort den Zugang weg) – dann nicht behaupten, der Zugang sei bei Google
 * weg. Ältere Server-Funktion (ohne Feld): Text wie bisher.
 */
export function adsDisconnectedText(revoked: boolean | null | undefined): string {
  if (revoked === false)
    return 'Google Ads ist getrennt. Bei Google wurde der Zugang nicht zurückgezogen – zum Beispiel, weil dasselbe Google-Konto noch in einer anderen Firma verbunden ist.';
  return 'Google Ads ist getrennt. Der Zugang wurde auch bei Google zurückgezogen.';
}

/**
 * Vor dem Verbinden frisch nachgesehen: Ist für die Firma inzwischen schon Google Ads verbunden
 * (anderes Gerät, Teammitglied – oder die Ansicht zeigte noch den Stand von vor dem Recht „ansehen“)?
 * Dann nicht über die Anmeldung still ersetzen, sondern die Verbindung zeigen.
 * shown = was die Ansicht gezeigt hat, fresh = Stand der Datenbank. „Neu verbinden“ (Zugang abgelaufen,
 * so auch angezeigt) bleibt erlaubt.
 */
export function adsConnectedMeanwhile(shown: AdsAccount | null | undefined, fresh: AdsAccount | null | undefined): boolean {
  if (!fresh) return false;
  return !(fresh.status === 'reconnect' && shown?.status === 'reconnect');
}

/** Meldung dazu: was schon verbunden ist und wie man wechselt */
export function adsConnectedMeanwhileText(account: AdsAccount): string {
  if (account.status === 'choose')
    return 'Für diese Firma wurde Google Ads gerade verbunden – es fehlt nur noch die Wahl des Werbekontos.';
  if (account.status === 'reconnect')
    return `Für diese Firma ist Google Ads schon verbunden${account.name ? ` (${account.name})` : ''}, der Zugang ist aber abgelaufen. Mit „Neu verbinden“ erneuerst du ihn.`;
  return `Für diese Firma ist Google Ads schon verbunden${account.name ? `: ${account.name}` : ''}. Willst du ein anderes Google-Konto verbinden, trenne zuerst die bisherige Verbindung.`;
}

/**
 * Was die Server-Funktion bei „status“ über die offene Firma sagt (ältere Version: nichts).
 * canManage fehlt (oder null), wenn die Rechte-Abfrage gestört war – dann gilt das Recht der App.
 */
export type AdsCompanyStatus = { canManage?: boolean | null; company?: string | null };

/**
 * Darf man hier verwalten (verbinden, Werbekonto wählen, aktualisieren, trennen)?
 * null = ja; 'role' = nur ansehen; 'company' = die Server-Funktion sieht eine andere Firma
 * (z. B. gerade aus dem Team entfernt) – dann lieber nichts ändern.
 * canManage = false zählt nur, wenn der Server auch die Firma nennt; fehlt canManage (Rechte-Abfrage
 * gestört) oder die Firma, entscheidet das Recht der App – prüfen muss die Server-Funktion beim
 * Verwalten ohnehin selbst.
 */
export function adsReadOnly(p: { write: boolean; companyId: string; status?: AdsCompanyStatus | null }): 'role' | 'company' | null {
  const company = p.status?.company;
  if (company && p.companyId && company !== p.companyId) return 'company';
  if (!p.write || (!!company && p.status?.canManage === false)) return 'role';
  return null;
}

/** Zahlen auffrischen? (verbunden, Konto gewählt und letzter Abgleich älter als `hours`) */
export function needsSync(account: AdsAccount | null | undefined, now: number, hours = 3): boolean {
  if (!account || account.status !== 'ok' || !account.customer_id) return false;
  const at = account.last_synced_at ? Date.parse(account.last_synced_at) : NaN;
  return !(now - at <= hours * 60 * 60 * 1000);
}

/** Kurzfassung für Luna: letzte 30 Tage und die stärksten Kampagnen */
export function adsDigest(account: AdsAccount | null, campaigns: AdsCampaign[], stats: AdsStat[], today: string) {
  if (!account || account.status === 'choose' || !account.customer_id) return null;
  const from = rangeStart(today, 30);
  const s = summarize(stats, from, today);
  const cur = account.currency_code;
  const fmt = (micros: number | null) => (micros === null ? null : money(micros, cur));
  return {
    konto: account.name ?? formatCustomerId(account.customer_id),
    zeitraum: `${from} bis ${today}`,
    ausgaben: money(s.costMicros, cur),
    impressionen: s.impressions,
    klicks: s.clicks,
    klickrate: percent(s.ctr),
    kosten_pro_klick: fmt(s.cpcMicros),
    conversions: s.conversions,
    kosten_pro_conversion: fmt(s.cpaMicros),
    conversion_wert: s.value > 0 ? money(s.value * MICROS, cur) : null,
    kampagnen: campaignLines(campaigns, stats, from, today)
      .slice(0, 10)
      .map((c) => ({
        name: c.name,
        status: statusLabel(c.status),
        typ: channelLabel(c.channel),
        ausgaben: money(c.costMicros, cur),
        klicks: c.clicks,
        impressionen: c.impressions,
        conversions: c.conversions,
        kosten_pro_conversion: fmt(c.cpaMicros),
      })),
    stand: account.last_synced_at,
  };
}
