/**
 * Google-Anmeldung im normalen Browser des Mac (Google Ads verbinden).
 *
 * Google lässt die Anmeldung in eingebetteten Fenstern (wie dem Anmeldefenster
 * für TikTok/Instagram) nicht zu. Deshalb so:
 *  1. start(): ein kleiner Empfänger nur auf diesem Mac (127.0.0.1, zufälliger
 *     Port, zufälliger Pfad). Ergebnis: die Rückleitungs-Adresse.
 *  2. Die App holt mit dieser Adresse die Anmeldeseite von der Server-Funktion
 *     „ads“; die Mac-App öffnet sie im Standard-Browser (wait()).
 *  3. Nach der Anmeldung leitet die Server-Funktion auf die Rückleitungs-Adresse
 *     weiter (…?ads_code=…&ads_state=…). Der Browser zeigt „Fertig“, die App
 *     bekommt die komplette Adresse und prüft selbst, ob ads_state passt.
 *
 * Der Empfänger nimmt genau eine Rückleitung an und schließt sich danach (oder
 * beim Abbrechen, bei einer neuen Anmeldung bzw. nach `timeoutMs`).
 *
 * Ohne Electron, damit es sich testen lässt (tests/unit/desktop-browser-login.test.mjs).
 */
const crypto = require('node:crypto');
const http = require('node:http');

const GOOGLE_LOGIN_HOSTS = ['accounts.google.com'];

/** Darf diese Anmeldeseite im Browser geöffnet werden? (nur Googles Anmeldung über https) */
function isGoogleLoginUrl(url) {
  if (typeof url !== 'string' || url.length > 8192) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && GOOGLE_LOGIN_HOSTS.includes(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Seite im Browser nach der Rückleitung (ok = Google hat zugestimmt) */
function donePage(ok) {
  const title = ok ? 'Fertig – zurück zu LUNAXORA' : 'Anmeldung abgebrochen';
  const text = ok
    ? 'Die Anmeldung bei Google ist abgeschlossen. Du kannst diesen Tab schließen – in LUNAXORA geht es automatisch weiter.'
    : 'Google hat die Anmeldung nicht freigegeben. Du kannst diesen Tab schließen und es in LUNAXORA noch einmal versuchen.';
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LUNAXORA</title>
<style>
  html, body { margin: 0; height: 100%; background: #000; color: #fff;
    font-family: -apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif; }
  main { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: 24px; box-sizing: border-box; text-align: center; }
  .mark { width: 64px; height: 64px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
    font-size: 32px; font-weight: 700; margin-bottom: 22px;
    color: ${ok ? '#2FE39A' : '#D4D8E0'}; border: 2px solid ${ok ? 'rgba(47,227,154,.55)' : 'rgba(212,216,224,.4)'};
    background: ${ok ? 'rgba(47,227,154,.10)' : 'rgba(212,216,224,.06)'}; }
  h1 { font-size: 24px; font-weight: 600; margin: 0 0 10px; }
  p { font-size: 16px; line-height: 1.5; color: rgba(255,255,255,.75); max-width: 440px; margin: 0; }
</style>
</head>
<body>
<main>
  <div class="mark">${ok ? '&#10003;' : '&#215;'}</div>
  <h1>${title}</h1>
  <p>${text}</p>
</main>
</body>
</html>`;
}

/**
 * Eine Anmeldung zur Zeit. onReturn: wird nach einer Rückleitung aufgerufen
 * (Mac-App: Fenster wieder nach vorn holen).
 */
function createBrowserLogin(options = {}) {
  const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
  const onReturn = options.onReturn ?? (() => {});
  let current = null;
  let last = null; // zuletzt beendete Anmeldung (falls die Rückleitung vor wait() kommt)

  function finish(login, result) {
    if (login.result) return;
    login.result = result;
    clearTimeout(login.timer);
    // keine neuen Verbindungen mehr; eine laufende Antwort („Fertig“-Seite) geht noch zu Ende
    login.server.close();
    login.server.closeIdleConnections?.();
    if (current === login) current = null;
    last = login;
    for (const resolve of login.waiters.splice(0)) resolve(result);
    if (result.url) {
      try {
        onReturn();
      } catch {
        // Fenster nach vorn holen ist nur Komfort
      }
    }
  }

  async function start() {
    if (current) finish(current, { cancelled: true });
    const id = crypto.randomUUID();
    const secretPath = `/lunaxora/${crypto.randomBytes(16).toString('hex')}`;
    const login = { id, result: null, waiters: [], timer: null, server: null, returnUrl: '' };

    login.server = http.createServer((req, res) => {
      let url;
      try {
        url = new URL(req.url ?? '/', 'http://127.0.0.1');
      } catch {
        url = null;
      }
      if (!url || req.method !== 'GET' || url.pathname !== secretPath || login.result) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' });
        res.end('Nicht gefunden');
        return;
      }
      const ok = !url.searchParams.get('ads_error') && !!url.searchParams.get('ads_code');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
        'Referrer-Policy': 'no-referrer',
        Connection: 'close',
      });
      res.end(donePage(ok));
      finish(login, { url: `${login.returnUrl}${url.search}` });
    });

    current = login;
    await new Promise((resolve, reject) => {
      login.server.once('error', reject);
      login.server.listen(0, '127.0.0.1', () => {
        login.server.off('error', reject);
        resolve();
      });
    });
    login.returnUrl = `http://127.0.0.1:${login.server.address().port}${secretPath}`;
    if (login.result) return { id, returnUrl: login.returnUrl }; // inzwischen abgebrochen – wait() meldet das
    login.timer = setTimeout(() => finish(login, { cancelled: true, timeout: true }), timeoutMs);
    return { id, returnUrl: login.returnUrl };
  }

  /** Auf die Rückleitung warten: { url } oder { cancelled: true } (timeout: true nach Ablauf der Zeit) */
  function wait(id) {
    const login = current?.id === id ? current : last?.id === id ? last : null;
    if (!login) return Promise.resolve({ cancelled: true });
    if (login.result) return Promise.resolve(login.result);
    return new Promise((resolve) => login.waiters.push(resolve));
  }

  /** Laufende Anmeldung abbrechen (Knopf „Abbrechen“ in der App) */
  function cancel() {
    if (current) finish(current, { cancelled: true });
  }

  return { start, wait, cancel };
}

module.exports = { GOOGLE_LOGIN_HOSTS, createBrowserLogin, donePage, isGoogleLoginUrl };
