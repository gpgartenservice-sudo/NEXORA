// Unit-Tests: Beim Verbinden von TikTok/Instagram soll man das Konto jedes Mal selbst aussuchen können
// (jede Firma ihr eigenes Konto) – die Anmeldefenster dürfen sich keine Anmeldung merken.
// Prüft den Quelltext von Handy-Anmeldung und Mac-App (die Server-Parameter prüfen
// social-function.test.mjs und ads-function.test.mjs).
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('Handy: TikTok/Instagram öffnen ein privates Anmeldefenster (iPhone ohne Safari-Anmeldung)', () => {
  const src = read('src/features/social/oauth.ts');
  const calls = src.match(/openAuthSessionAsync\([^;]*\)/g) ?? [];
  assert.equal(calls.length, 1, 'genau ein Anmeldefenster für TikTok/Instagram');
  assert.match(calls[0], /preferEphemeralSession:\s*true/);
  // Android kennt kein privates Fenster → dort zeigt die App den Hinweis (switchAccountHint)
  assert.match(src, /export function sharedBrowserLogin\(\): boolean \{\s*return Platform\.OS === 'android';\s*\}/);
  const view = read('src/features/social/accounts-view.tsx');
  assert.match(view, /switchAccountHint\(platform, sharedBrowserLogin\(\)\)/);
});

test('Handy: Google Ads behält die Google-Sitzung (Kontoauswahl kommt von prompt=select_account)', () => {
  const src = read('src/features/ads/ads-oauth.ts');
  // privat wäre bei Google jedes Mal volle Anmeldung mit Passkey/2FA – die Auswahl macht Google selbst
  assert.doesNotMatch(src, /preferEphemeralSession/);
});

test('Mac-App: Anmeldefenster nur im Arbeitsspeicher und vor jeder Anmeldung geleert', () => {
  const src = read('desktop/main.js');
  const partition = src.match(/const AUTH_PARTITION = '([^']+)'/);
  assert.ok(partition, 'AUTH_PARTITION fehlt');
  assert.ok(!partition[1].startsWith('persist:'), 'Anmeldung darf nicht dauerhaft gespeichert werden');

  // im Handler: erst leeren, dann das Fenster öffnen
  const handler = src.slice(src.indexOf("ipcMain.handle('nexora:open-auth-window'"));
  const end = handler.indexOf('ipcMain.handle(', 10);
  const body = end > 0 ? handler.slice(0, end) : handler;
  const cleared = body.indexOf('session.fromPartition(AUTH_PARTITION)');
  const clearData = body.indexOf('.clearData()');
  const window = body.indexOf('new BrowserWindow(');
  assert.ok(cleared >= 0 && clearData > cleared && window > clearData, 'clearData() vor dem Anmeldefenster');
  assert.match(body.slice(clearData - 20, clearData + 15), /await\s+ses\.clearData\(\)/);
  // auch Pop-ups (z. B. „Mit Google anmelden“ bei TikTok) im selben, frischen Bereich
  assert.equal((body.match(/partition:\s*AUTH_PARTITION/g) ?? []).length, 2);
  assert.doesNotMatch(body, /persist:/);

  // die früher dauerhaft gespeicherte Anmeldung wird beim Start entfernt
  assert.match(src, /const OLD_AUTH_PARTITION = 'persist:nexora-social-login'/);
  assert.match(src, /fromPartition\(OLD_AUTH_PARTITION\)\s*\.clearData\(\)/);
});
