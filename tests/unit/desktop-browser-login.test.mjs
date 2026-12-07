// Unit-Tests: Google-Anmeldung der Mac-App im Standard-Browser (desktop/browser-login.js). Start: npm run test:unit
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { createBrowserLogin, donePage, isGoogleLoginUrl } = require('../../desktop/browser-login.js');

test('Nur Googles Anmeldeseite über https wird im Browser geöffnet', () => {
  assert.equal(isGoogleLoginUrl('https://accounts.google.com/o/oauth2/v2/auth?client_id=x&scope=y'), true);
  for (const url of [
    'http://accounts.google.com/o/oauth2/v2/auth',
    'https://accounts.google.com.evil.example/o/oauth2/v2/auth',
    'https://evil.example/?accounts.google.com',
    'https://user:pw@accounts.google.com/o/oauth2/v2/auth',
    'file:///etc/passwd',
    'javascript:alert(1)',
    '',
    null,
    `https://accounts.google.com/${'a'.repeat(9000)}`,
  ]) {
    assert.equal(isGoogleLoginUrl(url), false, String(url).slice(0, 60));
  }
});

test('Rückleitung: Empfänger nur auf 127.0.0.1 mit zufälligem Pfad, liefert die komplette Adresse', async () => {
  let returned = 0;
  const login = createBrowserLogin({ onReturn: () => returned++ });
  const { id, returnUrl } = await login.start();
  assert.match(returnUrl, /^http:\/\/127\.0\.0\.1:\d+\/lunaxora\/[0-9a-f]{32}$/);
  const waiting = login.wait(id);

  // falscher Pfad -> 404, Anmeldung läuft weiter
  const origin = new URL(returnUrl).origin;
  const wrong = await fetch(`${origin}/lunaxora/falsch?ads_code=x`);
  assert.equal(wrong.status, 404);
  await wrong.text();

  const res = await fetch(`${returnUrl}?ads_code=4%2F0Ab&ads_state=s1`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await res.text(), /Fertig – zurück zu LUNAXORA/);

  assert.deepEqual(await waiting, { url: `${returnUrl}?ads_code=4%2F0Ab&ads_state=s1` });
  assert.equal(returned, 1);
  // danach ist der Empfänger zu
  await assert.rejects(fetch(`${returnUrl}?ads_code=nochmal`));
  // wait() nach der Rückleitung bekommt dasselbe Ergebnis
  assert.deepEqual(await login.wait(id), { url: `${returnUrl}?ads_code=4%2F0Ab&ads_state=s1` });
});

test('Ablehnung bei Google: Seite sagt „abgebrochen“, App bekommt die Adresse mit ads_error', async () => {
  const login = createBrowserLogin();
  const { id, returnUrl } = await login.start();
  const waiting = login.wait(id);
  const res = await fetch(`${returnUrl}?ads_error=access_denied&ads_state=s1`);
  assert.match(await res.text(), /Anmeldung abgebrochen/);
  assert.deepEqual(await waiting, { url: `${returnUrl}?ads_error=access_denied&ads_state=s1` });
});

test('Abbrechen, neue Anmeldung und Zeitablauf beenden das Warten', async () => {
  const login = createBrowserLogin({ timeoutMs: 50 });

  const first = await login.start();
  const firstWait = login.wait(first.id);
  login.cancel();
  assert.deepEqual(await firstWait, { cancelled: true });
  await assert.rejects(fetch(first.returnUrl));

  // neue Anmeldung bricht die vorige ab
  const second = await login.start();
  const secondWait = login.wait(second.id);
  const third = await login.start();
  assert.deepEqual(await secondWait, { cancelled: true });
  assert.notEqual(third.returnUrl, second.returnUrl);

  // Zeitablauf
  assert.deepEqual(await login.wait(third.id), { cancelled: true, timeout: true });

  // unbekannte Anmeldung
  assert.deepEqual(await login.wait('gibt-es-nicht'), { cancelled: true });
});

test('Fertig-Seite: kein Skript, keine fremden Inhalte', () => {
  for (const ok of [true, false]) {
    const html = donePage(ok);
    assert.doesNotMatch(html, /<script|https?:\/\//i);
    assert.match(html, /<html lang="de">/);
  }
});
