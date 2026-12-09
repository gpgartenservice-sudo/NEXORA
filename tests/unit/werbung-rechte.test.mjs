// Werbung (Google Ads) pro Firma und mit dem Recht „Social Media“ (statt nur Inhaber/Mitgründer).
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { AREAS } from '../../src/features/team/roles.ts';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('Sichtbar mit Social Media „ansehen“: Menü, Seite und Luna', () => {
  const gate = read('src/features/team/area-gate.tsx');
  assert.match(gate, /if \(name === 'werbung'\) return access\.can\('social'\);/);
  assert.doesNotMatch(gate, /'werbung'\) return access\.employer/);

  const layout = read('src/app/(app)/(tabs)/werbung/_layout.tsx');
  assert.match(layout, /if \(!access\.can\('social'\)\)/);
  assert.doesNotMatch(layout, /employer/);
  assert.match(layout, /Kein Zugriff auf „Werbung“/);

  const nexy = read('src/features/assistant/nexy-provider.tsx');
  assert.match(nexy, /ads: access\.can\('social'\)\s+\? adsDigest\(/);
});

test('Daten der offenen Firma, verwalten nur mit „bearbeiten“', () => {
  const provider = read('src/features/ads/ads-provider.tsx');
  // alle drei Tabellen nach der Firma gefiltert (dazu die Verbindung allein, vor dem Verbinden)
  assert.equal(provider.match(/\.eq\('user_id', companyId\)/g)?.length, 4);
  assert.match(provider, /access\.can\('social', 'write'\)/);
  // Verbinden, Wählen, Aktualisieren, Trennen und Rückkehr von Google prüfen das Recht
  assert.equal(provider.match(/if \(!canManage\)/g)?.length, 5);
  assert.match(provider, /if \(!canManage \|\| autoSynced\.current/);
  // späte Antworten nach einem Firmenwechsel werden ignoriert
  assert.match(provider, /alive\.current && company\.current === id/);

  const screen = read('src/features/ads/ads-screen.tsx');
  assert.match(screen, /if \(!loading && canManage\) autoSync\(\);/);
  assert.match(screen, /useCompanyName\(\)/);
  assert.match(read('src/features/ads/ads-api.ts'), /adsAccessError\(code\)/);
});

test('Recht „Social Media“ nennt jetzt auch Werbung (Google Ads)', () => {
  const social = AREAS.find((a) => a.key === 'social');
  assert.equal(social.label, 'Social Media');
  assert.equal(social.hint, 'Beiträge, Zahlen und Werbung (Google Ads)');
  // es gibt keinen eigenen Bereich für Werbung
  assert.ok(!AREAS.some((a) => a.key === 'werbung'));
});

test('Nach dem Trennen sagt die App „bei Google zurückgezogen“ nur mit revoked der Server-Funktion', () => {
  const provider = read('src/features/ads/ads-provider.tsx');
  assert.match(provider, /adsDisconnectedText\(r\.data\.revoked\)/);
  assert.doesNotMatch(provider, /Der Zugang wurde auch bei Google zurückgezogen/);
  // TikTok/Instagram: die Meldung behauptet kein Zurückziehen
  const social = read('src/features/social/connect-provider.tsx');
  assert.match(social, /ist getrennt\. Deine Posts und ihre Zahlen bleiben erhalten\./);
  assert.doesNotMatch(social, /zurückgezogen/);
});

test('Kein alter Stand: neu laden bei neuem Recht und beim Öffnen, vor dem Verbinden frisch nachsehen', () => {
  // Werbung: Recht „ansehen“ geändert (z. B. gerade freigegeben) → neu laden
  const ads = read('src/features/ads/ads-provider.tsx');
  assert.match(ads, /const read = useMemo\(\(\) => access\.can\('social'\), \[access\]\);/);
  assert.match(ads, /fetchAll\(userId\)\.then[\s\S]*?\}, \[userId, read, apply\]\);/);
  // Verbinden: erst die Verbindung der Firma frisch holen – ist schon eine da, nicht über Google ersetzen
  assert.match(
    ads,
    /const fresh = await fetchAccount\(id\);[\s\S]*?if \(fresh && adsConnectedMeanwhile\(accountRef\.current, fresh\)\) \{[\s\S]*?return;\s*\}\s*await finishOutcome\(await authorizeAds\(\), id\);/,
  );
  const adsScreen = read('src/features/ads/ads-screen.tsx');
  assert.match(adsScreen, /useFocusEffect\(\s*useCallback\(\(\) => \{\s*void loadSetup\(\);\s*void reload\(\);/);

  // TikTok/Instagram genauso
  const social = read('src/features/social/connect-provider.tsx');
  assert.match(social, /const canRead = access\.can\('social'\);/);
  assert.match(social, /fetchAll\(userId\)\.then[\s\S]*?\}, \[userId, canRead, apply, current\]\);/);
  assert.match(
    social,
    /const fresh = await fetchAccounts\(id\);[\s\S]*?connectedMeanwhile\(live\.current\.accounts, fresh, platform\)[\s\S]*?if \(already\) \{[\s\S]*?return;\s*\}\s*const outcome = await authorize\(platform\);/,
  );
  const socialScreen = read('src/features/social/social-screen.tsx');
  assert.match(socialScreen, /useFocusEffect\(\s*useCallback\(\(\) => \{\s*void refresh\(\);/);
});

test('Mac: Firma gewechselt, während Google im Browser offen war – der Abschluss geht nicht verloren', () => {
  const ads = read('src/features/ads/ads-provider.tsx');
  const outcome = ads.slice(ads.indexOf('const finishOutcome'), ads.indexOf('const refuse'));
  // Code von Google: immer abschließen (der Server speichert in der Firma aus dem state), erst danach
  // nur die Anzeige an die noch offene Firma binden
  assert.match(outcome, /if \(outcome\.kind === 'code'\) \{[\s\S]*?await afterConnect\(await finishAds\(outcome\.code, outcome\.state\), id\);\s*return;\s*\}\s*if \(!current\(id\)\) return;/);
  assert.doesNotMatch(outcome, /outcome\.kind === 'redirecting' \|\| !current\(id\)/);
  // afterConnect zeigt nichts mehr an, wenn die Firma nicht mehr offen ist
  const after = ads.slice(ads.indexOf('const afterConnect'), ads.indexOf('const finishOutcome'));
  assert.match(after, /^const afterConnect = useCallback\(\s*async \(reply[^)]*, id: string\) => \{\s*if \(!current\(id\)\) return;/);
  // gespeichert in einer anderen Firma (Rückkehr im Browser, andere Firma offen): sagen, wo
  assert.match(after, /if \(savedIn && savedIn !== id\)/);
});
