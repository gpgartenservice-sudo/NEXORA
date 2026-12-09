// Unit-Tests für die Logik des Bereichs Werbung (Google Ads). Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ADS_BROWSER_WAIT,
  ADS_COMPANY_FORBIDDEN,
  ADS_CONNECT_ON_PHONE,
  ADS_READ_ONLY,
  ADS_RECONNECT_ON_PHONE,
  adsAccessError,
  adsCanConnect,
  adsConnectedMeanwhile,
  adsConnectedMeanwhileText,
  adsConnectMode,
  adsDigest,
  adsDisconnectedText,
  adsReadOnly,
  campaignLines,
  channelLabel,
  dailySeries,
  formatCustomerId,
  money,
  needsSync,
  percent,
  rangeStart,
  readAdsReturnUrl,
  statusLabel,
  summarize,
  todayIn,
} from '../../src/features/ads/ads-logic.ts';

const plain = (s) => s.replace(/ | /g, ' ');
const stat = (campaign_id, day, x = {}) => ({
  account_id: 'k',
  campaign_id,
  day,
  impressions: 0,
  clicks: 0,
  cost_micros: 0,
  conversions: 0,
  conversions_value: 0,
  ...x,
});
const STATS = [
  stat('1', '2026-12-01', { impressions: 1000, clicks: 50, cost_micros: 25_000_000, conversions: 2, conversions_value: 300 }),
  stat('1', '2026-12-03', { impressions: 500, clicks: 10, cost_micros: 5_000_000 }),
  stat('2', '2026-12-02', { impressions: 200, clicks: 5, cost_micros: 10_000_000, conversions: 0.5 }),
  stat('2', '2026-10-01', { impressions: 999, clicks: 99, cost_micros: 99_000_000 }),
];
const CAMPAIGNS = [
  { account_id: 'k', campaign_id: '1', name: 'Rasen', status: 'ENABLED', channel: 'SEARCH', budget_micros: 10_000_000 },
  { account_id: 'k', campaign_id: '2', name: 'Hecke', status: 'PAUSED', channel: 'PERFORMANCE_MAX', budget_micros: null },
  { account_id: 'k', campaign_id: '3', name: 'Neu', status: 'ENABLED', channel: 'DISPLAY', budget_micros: 5_000_000 },
  { account_id: 'k', campaign_id: '4', name: 'Alt', status: 'PAUSED', channel: 'VIDEO', budget_micros: null },
];

test('Summen und Kennzahlen im Zeitraum', () => {
  const s = summarize(STATS, '2026-11-05', '2026-12-04');
  assert.equal(s.impressions, 1700);
  assert.equal(s.clicks, 65);
  assert.equal(s.costMicros, 40_000_000);
  assert.equal(s.conversions, 2.5);
  assert.equal(s.value, 300);
  assert.equal(s.ctr, 65 / 1700);
  assert.equal(s.cpcMicros, 40_000_000 / 65);
  assert.equal(s.cpaMicros, 16_000_000);
  assert.equal(s.roas, 7.5);
  const empty = summarize([], '2026-11-05', '2026-12-04');
  assert.deepEqual([empty.ctr, empty.cpcMicros, empty.cpaMicros, empty.roas], [null, null, null, null]);
});

test('Tagesverlauf ist lückenlos', () => {
  const days = dailySeries(STATS, '2026-11-30', '2026-12-04');
  assert.deepEqual(
    days.map((d) => [d.day, d.costMicros, d.clicks]),
    [
      ['2026-11-30', 0, 0],
      ['2026-12-01', 25_000_000, 50],
      ['2026-12-02', 10_000_000, 5],
      ['2026-12-03', 5_000_000, 10],
      ['2026-12-04', 0, 0],
    ],
  );
  assert.equal(dailySeries([], rangeStart('2026-12-04', 90), '2026-12-04').length, 90);
});

test('Kampagnen: teuerste zuerst, aktive ohne Ausgaben sichtbar, pausierte ohne Ausgaben nicht', () => {
  const lines = campaignLines(CAMPAIGNS, STATS, '2026-11-05', '2026-12-04');
  assert.deepEqual(
    lines.map((l) => [l.campaign_id, l.name, l.costMicros]),
    [
      ['1', 'Rasen', 30_000_000],
      ['2', 'Hecke', 10_000_000],
      ['3', 'Neu', 0],
    ],
  );
  // Zahlen ohne bekannte Kampagne (z. B. gerade gelöscht) bekommen einen Namen
  assert.equal(campaignLines([], [stat('9', '2026-12-01', { clicks: 1 })], '2026-12-01', '2026-12-01')[0].name, 'Kampagne 9');
});

test('Formatierung: Geld aus Micros, Prozent, Kunden-ID, Status und Typ', () => {
  assert.equal(plain(money(23_456_789, 'EUR')), '23,46 €');
  assert.equal(plain(money(0, null)), '0,00 €');
  assert.match(plain(money(1_500_000, 'USD')), /1,50 \$/);
  assert.match(plain(money(1_000_000, 'KEINE')), /1,00/);
  assert.equal(plain(percent(0.0423)), '4,2 %');
  assert.equal(percent(null), '–');
  assert.equal(formatCustomerId('1234567890'), '123-456-7890');
  assert.equal(formatCustomerId('123'), '123');
  assert.equal(statusLabel('ENABLED'), 'Aktiv');
  assert.equal(statusLabel('PAUSED'), 'Pausiert');
  assert.equal(channelLabel('PERFORMANCE_MAX'), 'Performance Max');
  assert.equal(channelLabel('NEU_VON_GOOGLE'), 'Sonstige');
  assert.equal(channelLabel(null), '');
});

test('Heute in der Zeitzone des Werbekontos', () => {
  const late = Date.parse('2026-12-04T23:30:00Z');
  assert.equal(todayIn('Europe/Berlin', late), '2026-12-05');
  assert.equal(todayIn('America/New_York', late), '2026-12-04');
  assert.equal(todayIn('Kaputt/Zone', late), '2026-12-05');
  assert.equal(todayIn(null, late), '2026-12-05');
});

test('Automatisch auffrischen nur, wenn verbunden, Konto gewählt und älter als 3 Stunden', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  const base = { status: 'ok', customer_id: '1', last_synced_at: '2026-12-04T10:00:00Z' };
  assert.equal(needsSync(base, now), false);
  assert.equal(needsSync({ ...base, last_synced_at: '2026-12-04T08:00:00Z' }, now), true);
  assert.equal(needsSync({ ...base, last_synced_at: null }, now), true);
  assert.equal(needsSync({ ...base, status: 'reconnect', last_synced_at: null }, now), false);
  assert.equal(needsSync({ ...base, status: 'choose', last_synced_at: null }, now), false);
  assert.equal(needsSync(null, now), false);
});

test('Kurzfassung für Luna: 30 Tage, Beträge in der Kontowährung, nichts ohne gewähltes Konto', () => {
  const account = {
    id: 'k',
    name: 'Gartenservice',
    customer_id: '1234567890',
    currency_code: 'EUR',
    status: 'ok',
    last_synced_at: '2026-12-04T10:00:00Z',
  };
  const d = adsDigest(account, CAMPAIGNS, STATS, '2026-12-04');
  assert.equal(d.konto, 'Gartenservice');
  assert.equal(plain(d.ausgaben), '40,00 €');
  assert.equal(d.klicks, 65);
  assert.equal(d.kampagnen[0].name, 'Rasen');
  assert.equal(plain(d.kampagnen[0].ausgaben), '30,00 €');
  assert.equal(adsDigest({ ...account, status: 'choose' }, CAMPAIGNS, STATS, '2026-12-04'), null);
  assert.equal(adsDigest(null, [], [], '2026-12-04'), null);
});

test('Verbinden: Mac-App im Standard-Browser (ältere Mac-App: Hinweis aufs Handy), Handy und Webseite selbst', () => {
  // Mac-App (Electron: Platform.OS ist dort 'web', die Brücke ist da) mit Browser-Anmeldung
  assert.equal(adsConnectMode({ desktop: true, browserLogin: true, os: 'web', hasWindow: true }), 'browser');
  // ältere Mac-App ohne Browser-Anmeldung -> Hinweis aufs Handy
  assert.equal(adsConnectMode({ desktop: true, os: 'web', hasWindow: true }), 'phone');
  assert.equal(adsConnectMode({ desktop: true, browserLogin: false, os: 'web', hasWindow: true }), 'phone');
  assert.equal(adsConnectMode({ desktop: false, os: 'ios', hasWindow: false }), 'native');
  assert.equal(adsConnectMode({ desktop: false, os: 'android', hasWindow: false }), 'native');
  assert.equal(adsConnectMode({ desktop: false, os: 'web', hasWindow: true }), 'web');
  // im normalen Browser zählt browserLogin nicht (die Brücke gibt es dort nicht)
  assert.equal(adsConnectMode({ desktop: false, browserLogin: true, os: 'web', hasWindow: true }), 'web');
  assert.equal(adsConnectMode({ desktop: false, os: 'web', hasWindow: false }), null);
  assert.equal(adsConnectMode({ desktop: false, os: 'windows', hasWindow: true }), null);
  assert.equal(adsCanConnect('native'), true);
  assert.equal(adsCanConnect('web'), true);
  assert.equal(adsCanConnect('browser'), true);
  assert.equal(adsCanConnect('phone'), false);
  assert.equal(adsCanConnect(null), false);
});

test('Mac-App: Hinweis, solange Google im Browser offen ist', () => {
  assert.match(ADS_BROWSER_WAIT, /Browser/);
  assert.match(ADS_BROWSER_WAIT, /automatisch weiter\.$/);
  assert.doesNotMatch(ADS_BROWSER_WAIT, /https?:|lunaxora\.de|iPhone/i);
});

test('Rückleitung lesen: Code nur mit passendem ads_state, Ablehnung mit Grund', () => {
  const base = 'http://127.0.0.1:54321/lunaxora/abc';
  assert.deepEqual(readAdsReturnUrl(`${base}?ads_code=4%2F0Ab&ads_state=s1.x`, 's1.x'), {
    kind: 'code',
    code: '4/0Ab',
    state: 's1.x',
  });
  // falscher, fehlender oder leerer State
  assert.deepEqual(readAdsReturnUrl(`${base}?ads_code=c&ads_state=fremd`, 's1.x'), { kind: 'mismatch' });
  assert.deepEqual(readAdsReturnUrl(`${base}?ads_code=c`, 's1.x'), { kind: 'mismatch' });
  assert.deepEqual(readAdsReturnUrl(`${base}?ads_code=c&ads_state=`, ''), { kind: 'mismatch' });
  // kein Code
  assert.deepEqual(readAdsReturnUrl(`${base}?ads_state=s1.x`, 's1.x'), { kind: 'mismatch' });
  // kaputte Adresse
  assert.deepEqual(readAdsReturnUrl('kein link', 's1.x'), { kind: 'mismatch' });
  // Google abgelehnt / abgebrochen
  assert.deepEqual(readAdsReturnUrl(`${base}?ads_error=access_denied&ads_state=s1.x`, 's1.x'), {
    kind: 'denied',
    error: 'access_denied',
    description: undefined,
  });
  assert.deepEqual(readAdsReturnUrl(`${base}?ads_error=invalid_scope&ads_error_description=Bad+scope`, 's1.x'), {
    kind: 'denied',
    error: 'invalid_scope',
    description: 'Bad scope',
  });
});

test('Hinweise in der Mac-App: aufs Handy verweisen, keine Adresse, kein Browser', () => {
  assert.equal(
    ADS_CONNECT_ON_PHONE,
    'Google Ads verbindest du in der LUNAXORA-App auf deinem iPhone oder Android-Handy. Danach siehst du die Zahlen auch hier.',
  );
  for (const text of [ADS_CONNECT_ON_PHONE, ADS_RECONNECT_ON_PHONE]) {
    assert.match(text, /iPhone oder Android-Handy/);
    assert.match(text, /Danach siehst du die Zahlen auch hier\.$/);
    assert.doesNotMatch(text, /Browser|https?:|lunaxora\.de/i);
  }
});

test('Rechte: Werbung verwalten nur mit Social Media „bearbeiten“ und in der richtigen Firma', () => {
  const firma = 'c0ffee00-0000-4000-8000-000000000001';
  // ältere Server-Funktion (kein canManage/company): die App entscheidet
  assert.equal(adsReadOnly({ write: true, companyId: firma, status: null }), null);
  assert.equal(adsReadOnly({ write: true, companyId: firma, status: { configured: true } }), null);
  assert.equal(adsReadOnly({ write: false, companyId: firma, status: null }), 'role');
  // neuere Server-Funktion
  assert.equal(adsReadOnly({ write: true, companyId: firma, status: { canManage: true, company: firma } }), null);
  assert.equal(adsReadOnly({ write: true, companyId: firma, status: { canManage: false, company: firma } }), 'role', 'Server weiß es besser');
  assert.equal(adsReadOnly({ write: false, companyId: firma, status: { canManage: true, company: firma } }), 'role');
  // Abfrage beim Server gestört (keine Firma) → die App entscheidet, der Server prüft beim Verwalten
  assert.equal(adsReadOnly({ write: true, companyId: firma, status: { canManage: false, company: null } }), null);
  // nur die Rechte-Abfrage gestört: Server lässt canManage weg (oder null) → das Recht der App zählt,
  // der Inhaber bleibt nicht für die ganze Sitzung auf „nur ansehen“
  assert.equal(adsReadOnly({ write: true, companyId: firma, status: { company: firma } }), null);
  assert.equal(adsReadOnly({ write: true, companyId: firma, status: { canManage: null, company: firma } }), null);
  assert.equal(adsReadOnly({ write: false, companyId: firma, status: { company: firma } }), 'role');
  // Server sieht eine andere Firma (z. B. aus dem Team entfernt) → nichts ändern
  assert.equal(adsReadOnly({ write: true, companyId: firma, status: { canManage: true, company: 'andere' } }), 'company');
});

test('Fehler der Server-Funktion: Recht fehlt, Firma nicht mehr erreichbar', () => {
  assert.equal(ADS_COMPANY_FORBIDDEN, 'Du hast keinen Zugriff mehr auf diese Firma. Wechsle die Firma und versuch es nochmal.');
  assert.equal(adsAccessError('company_forbidden'), ADS_COMPANY_FORBIDDEN);
  assert.match(adsAccessError('role_forbidden'), /„Social Media“ zu bearbeiten/);
  assert.match(adsAccessError('role_forbidden'), /Profil → Team freischalten/);
  assert.match(adsAccessError('role_forbidden:social'), /„Social Media“ zu bearbeiten/);
  assert.equal(adsAccessError('not_connected'), null);
  assert.equal(adsAccessError(undefined), null);
  assert.match(ADS_READ_ONLY, /^Du kannst die Zahlen ansehen\./);
  assert.match(ADS_READ_ONLY, /Social Media „bearbeiten“/);
});

test('Nach dem Trennen: „bei Google zurückgezogen“ nur, wenn der Server es bestätigt', () => {
  const before = 'Google Ads ist getrennt. Der Zugang wurde auch bei Google zurückgezogen.';
  assert.equal(adsDisconnectedText(true), before);
  // ältere Server-Funktion ohne Feld: Text wie bisher
  assert.equal(adsDisconnectedText(undefined), before);
  assert.equal(adsDisconnectedText(null), before);
  const kept = adsDisconnectedText(false);
  assert.match(kept, /^Google Ads ist getrennt\./);
  assert.doesNotMatch(kept, /wurde auch bei Google zurückgezogen/);
  assert.match(kept, /nicht zurückgezogen/);
  // Google zieht den Zugang der ganzen Google-Anmeldung zurück – Grund ist dieselbe Anmeldung, nicht dasselbe Werbekonto
  assert.match(kept, /dasselbe Google-Konto noch in einer anderen Firma verbunden ist/);
  assert.doesNotMatch(kept, /dasselbe Werbekonto/);
});

test('Vor dem Verbinden frisch nachsehen: eine bestehende Verbindung der Firma nicht still ersetzen', () => {
  const acc = (o) => ({ id: 'k1', provider: 'google_ads', customer_id: '1234567890', name: 'Gartenservice', status: 'ok', ...o });
  // Ansicht zeigte „noch kein Google-Ads-Konto verbunden“, die Firma ist aber verbunden (oder gerade beim Auswählen)
  assert.equal(adsConnectedMeanwhile(null, acc()), true);
  assert.equal(adsConnectedMeanwhile(null, acc({ status: 'choose', customer_id: null })), true);
  assert.equal(adsConnectedMeanwhile(undefined, acc({ status: 'reconnect' })), true);
  // „Neu verbinden“ (Zugang abgelaufen, so auch angezeigt): erlaubt
  assert.equal(adsConnectedMeanwhile(acc({ status: 'reconnect' }), acc({ status: 'reconnect' })), false);
  // inzwischen von jemand anderem neu verbunden: nicht noch einmal ersetzen
  assert.equal(adsConnectedMeanwhile(acc({ status: 'reconnect' }), acc()), true);
  // nichts verbunden: verbinden
  assert.equal(adsConnectedMeanwhile(null, null), false);
  assert.equal(
    adsConnectedMeanwhileText(acc()),
    'Für diese Firma ist Google Ads schon verbunden: Gartenservice. Willst du ein anderes Google-Konto verbinden, trenne zuerst die bisherige Verbindung.',
  );
  assert.match(adsConnectedMeanwhileText(acc({ status: 'choose', name: null })), /fehlt nur noch die Wahl des Werbekontos/);
  assert.match(adsConnectedMeanwhileText(acc({ status: 'reconnect' })), /\(Gartenservice\), der Zugang ist aber abgelaufen\. Mit „Neu verbinden“/);
});
