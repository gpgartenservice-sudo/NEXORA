/**
 * Lunaxora für den Mac (Electron).
 *
 * Die App selbst ist dieselbe Expo-App wie auf iPhone/Android – für den Mac
 * wird ihre Web-Version (Ordner dist/, erzeugt mit `expo export`) in einem
 * eigenen Fenster geöffnet.
 *
 * Start:  npm run mac
 * Mit Live-Neuladen beim Entwickeln: erst `npm run web`, dann in einem
 * zweiten Terminal `npm run mac:dev`.
 */
const { app, BrowserWindow, ipcMain, net, protocol, session, shell, ShareMenu, systemPreferences } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { createBrowserLogin, isGoogleLoginUrl } = require('./browser-login');
const { isSafeExternalUrl } = require('./external-url');

const DIST_DIR = path.join(__dirname, '..', 'dist');
const DEV_URL = process.env.NEXORA_DEV_URL; // z. B. http://localhost:8081
const APP_URL = 'app://nexora/';
const isMac = process.platform === 'darwin';

// Windows: gleiche Kennung wie im Installer (electron-builder appId), sonst zeigt
// Windows Mitteilungen nicht als „Lunaxora“ bzw. gar nicht an
if (process.platform === 'win32') app.setAppUserModelId('de.lunaxora.app');

// App ist deutsch: Datums- und Zahlenformate (z. B. im Kalender) auf Deutsch
app.commandLine.appendSwitch('lang', 'de-DE');

// Eigene Adresse "app://" statt file://, damit die Web-App ihre Dateien
// über normale Pfade (/_expo/...) laden kann.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function serveDist(request) {
  const { pathname } = new URL(request.url);
  let filePath = path.normalize(path.join(DIST_DIR, decodeURIComponent(pathname)));
  // Nur Dateien aus dist/ ausliefern
  if (!filePath.startsWith(DIST_DIR)) {
    return new Response('Not found', { status: 404 });
  }
  // Unbekannte Pfade (z. B. /login) -> App-Startseite, die Navigation übernimmt die App
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  return net.fetch(pathToFileURL(filePath).toString());
}

// ---------------------------------------------------------------------------
// Angebote/Rechnungen verschicken: PDF in Downloads/Lunaxora ablegen, dann
// - E-Mail ("mail"): neue E-Mail in Apple Mail mit Empfänger, Betreff, Text
//   und dem PDF als Anhang. Klappt das nicht (anderes Mail-Programm, keine
//   Erlaubnis), wie "open": mailto: öffnen und das PDF im Finder zeigen.
// - WhatsApp ("open"): Link öffnen, PDF im Finder zeigen (zum Reinziehen).
// - "share": Teilen-Menü des Mac mit dem PDF als Anhang.
// ---------------------------------------------------------------------------
const MAX_PDF_BYTES = 20 * 1024 * 1024;

// Werte kommen als Argumente (argv) – nie in den Skript-Text eingesetzt.
const MAIL_SCRIPT = `
on run argv
  set theRecipients to item 1 of argv
  set theSubject to item 2 of argv
  set theBody to item 3 of argv
  set theFile to (POSIX file (item 4 of argv)) as alias
  set theSender to item 5 of argv
  tell application "Mail"
    -- Absender: nur wenn ein Konto in Mail diese Adresse hat (sonst Standard-Konto)
    set senderOk to false
    if theSender is not "" then
      repeat with acc in every account
        if (email addresses of acc) contains theSender then set senderOk to true
      end repeat
    end if
    set newMessage to make new outgoing message with properties {subject:theSubject, content:theBody & return & return}
    tell newMessage
      if senderOk then set sender to theSender
      set visible to true
      set AppleScript's text item delimiters to ","
      repeat with addr in (text items of theRecipients)
        if (contents of addr) is not "" then make new to recipient at end of to recipients with properties {address:(contents of addr)}
      end repeat
      set AppleScript's text item delimiters to ""
      make new attachment with properties {file name:theFile} at after the last paragraph
    end tell
    activate
  end tell
  if theSender is not "" and not senderOk then return "ok-nosender"
  return "ok"
end run
`;

/** mailto:adresse?subject=…&body=… -> Teile */
function parseMailto(url) {
  const m = /^mailto:([^?]*)(?:\?(.*))?$/i.exec(String(url));
  if (!m) return null;
  const params = new URLSearchParams((m[2] ?? '').replace(/\+/g, '%2B'));
  const to = decodeURIComponent(m[1])
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[^\s@<>"]+@[^\s@<>"]+$/.test(s));
  return { to, subject: params.get('subject') ?? '', body: (params.get('body') ?? '').replace(/\r\n/g, '\n') };
}

/**
 * Neue E-Mail in Apple Mail mit Anhang, wenn möglich vom Konto mit der
 * Absender-Adresse `from`. Ergebnis: { ok, senderMissing } oder { problem }.
 */
function composeInAppleMail(mail, filePath, from) {
  if (process.platform !== 'darwin') return Promise.resolve({ problem: 'not_mac' });
  return new Promise((resolve) => {
    execFile(
      'osascript',
      ['-e', MAIL_SCRIPT, mail.to.join(','), mail.subject, mail.body, filePath, from],
      // Beim ersten Mal fragt der Mac, ob Lunaxora Mail steuern darf – Zeit lassen
      { timeout: 120000 },
      (error, stdout, stderr) => {
        const out = String(stdout).trim();
        if (!error && (out === 'ok' || out === 'ok-nosender')) return resolve({ ok: true, senderMissing: out === 'ok-nosender' });
        const detail = `${error?.message ?? ''} ${stderr ?? ''}`;
        console.warn('[Mail]', detail);
        resolve({ problem: /-1743|not allowed|nicht erlaubt/i.test(detail) ? 'not_allowed' : 'failed' });
      },
    );
  });
}

function fromApp(event) {
  const url = event.senderFrame?.url ?? '';
  return url.startsWith(APP_URL) || (!!DEV_URL && url.startsWith(DEV_URL));
}

function safeFileName(name) {
  const base = path.basename(String(name || 'Dokument')).replace(/[^\w.\-äöüÄÖÜß ]+/g, '_').slice(0, 120);
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

const allowedUrl = (url) => typeof url === 'string' && (url.startsWith('mailto:') || url.startsWith('https://wa.me/'));

/**
 * Link im Standard-Programm öffnen – nur http(s), mailto, tel und Kalender-Abos
 * (external-url.js). Alles andere (file:, smb:, javascript:, fremde Schemata) wird ignoriert.
 */
function openExternalSafe(url) {
  if (!isSafeExternalUrl(url)) {
    console.warn('[Link] nicht geöffnet:', String(url).slice(0, 200));
    return Promise.resolve(false);
  }
  return shell.openExternal(url).then(
    () => true,
    (error) => {
      console.warn('[Link]', error?.message ?? error);
      return false;
    },
  );
}

ipcMain.handle('nexora:send-file', async (event, payload) => {
  if (!fromApp(event)) throw new Error('Nicht erlaubt');
  const { bytes, fileName, via, url, text, from } = payload ?? {};
  if (!ArrayBuffer.isView(bytes) || bytes.byteLength === 0 || bytes.byteLength > MAX_PDF_BYTES) {
    throw new Error('Ungültige Datei');
  }
  if (via === 'open' && !(allowedUrl(url) && isSafeExternalUrl(url))) throw new Error('Ungültiger Link');
  if (via === 'mail' && !(typeof url === 'string' && url.startsWith('mailto:') && isSafeExternalUrl(url))) {
    throw new Error('Ungültiger Link');
  }
  if (via !== 'open' && via !== 'share' && via !== 'mail') throw new Error('Unbekannte Aktion');

  const dir = path.join(app.getPath('downloads'), 'Lunaxora');
  await fs.promises.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, safeFileName(fileName));
  await fs.promises.writeFile(filePath, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));

  if (via === 'share') {
    if (process.platform !== 'darwin' || !ShareMenu) throw new Error('Teilen gibt es nur auf dem Mac');
    const item = { filePaths: [filePath] };
    if (text) item.texts = [String(text)];
    const menu = new ShareMenu(item);
    menu.popup({ window: BrowserWindow.fromWebContents(event.sender) ?? undefined });
    return { filePath };
  }
  if (via === 'mail') {
    const mail = parseMailto(url);
    const sender = typeof from === 'string' && /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/.test(from.trim()) ? from.trim() : '';
    const result = mail ? await composeInAppleMail(mail, filePath, sender) : { problem: 'failed' };
    if (result.ok) return { filePath, attached: true, senderMissing: result.senderMissing };
    // Link oben geprüft (mailto: + isSafeExternalUrl); Fehler gehen an die App zurück
    await shell.openExternal(url);
    shell.showItemInFolder(filePath);
    return { filePath, attached: false, reason: result.problem };
  }
  // Link oben geprüft (mailto:/wa.me + isSafeExternalUrl)
  await shell.openExternal(url);
  shell.showItemInFolder(filePath);
  return { filePath };
});

// ---------------------------------------------------------------------------
// Termin in den Kalender: .ics-Datei in Downloads/Lunaxora ablegen und mit dem
// Kalender des Mac öffnen (der fragt dann, in welchen Kalender).
// ---------------------------------------------------------------------------
const MAX_ICS_BYTES = 1024 * 1024;

function safeIcsName(name) {
  const base = path.basename(String(name || 'Termin')).replace(/[^\w.\-äöüÄÖÜß ]+/g, '_').slice(0, 120);
  return base.toLowerCase().endsWith('.ics') ? base : `${base}.ics`;
}

ipcMain.handle('nexora:open-calendar-file', async (event, payload) => {
  if (!fromApp(event)) throw new Error('Nicht erlaubt');
  const { text, fileName } = payload ?? {};
  if (typeof text !== 'string' || !text.startsWith('BEGIN:VCALENDAR') || Buffer.byteLength(text, 'utf8') > MAX_ICS_BYTES) {
    throw new Error('Ungültige Kalender-Datei');
  }
  const dir = path.join(app.getPath('downloads'), 'Lunaxora');
  await fs.promises.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, safeIcsName(fileName));
  await fs.promises.writeFile(filePath, text, 'utf8');
  const problem = await shell.openPath(filePath);
  if (problem) throw new Error(problem);
  return { filePath };
});

// ---------------------------------------------------------------------------
// Mikrofon (Sprachmodus von Luna): nur für die App selbst und nur Ton.
// Auf dem Mac fragt das System beim ersten Mal nach der Erlaubnis.
// ---------------------------------------------------------------------------
function isAppUrl(url) {
  return typeof url === 'string' && (url.startsWith(APP_URL) || (!!DEV_URL && url.startsWith(DEV_URL)));
}

ipcMain.handle('nexora:ask-microphone', async (event) => {
  if (!fromApp(event)) throw new Error('Nicht erlaubt');
  if (process.platform !== 'darwin') return true;
  const status = systemPreferences.getMediaAccessStatus('microphone');
  if (status === 'granted') return true;
  if (status === 'denied' || status === 'restricted') return false;
  return systemPreferences.askForMediaAccess('microphone');
});

function allowPermission(permission, url, details = {}) {
  if (!isAppUrl(url)) return false;
  if (permission === 'media') {
    // nur Mikrofon, keine Kamera
    if (Array.isArray(details.mediaTypes)) return details.mediaTypes.length > 0 && details.mediaTypes.every((t) => t === 'audio');
    return details.mediaType !== 'video';
  }
  return true;
}

// ---------------------------------------------------------------------------
// TikTok/Instagram verbinden: Anmeldung in einem eigenen Fenster (ohne Zugriff
// auf die App). Sobald die Anmeldeseite zur Rückleitungs-Adresse der
// Server-Funktion "social" weiterleitet, wird das Fenster geschlossen und die
// Adresse (mit Code) an die App gegeben.
// ---------------------------------------------------------------------------
const AUTH_HOSTS = ['www.tiktok.com', 'www.instagram.com'];
// Ohne "persist:" = nur im Arbeitsspeicher, und vor jeder Anmeldung wird es geleert: Jede Firma
// verbindet ihr eigenes Konto, also darf sich das Fenster kein TikTok-/Instagram-Konto merken –
// sonst nähme TikTok still das zuletzt angemeldete und man könnte kein anderes aussuchen.
const AUTH_PARTITION = 'nexora-social-login';
// Frühere Versionen haben die Anmeldung dauerhaft gespeichert – wird beim Start einmal geleert
const OLD_AUTH_PARTITION = 'persist:nexora-social-login';
let authWindow = null;

function validAuthUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && AUTH_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

function validCallbackUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.search && !u.hash && u.pathname === '/functions/v1/social/callback';
  } catch {
    return false;
  }
}

/** Vollbild verlassen und warten, bis macOS mit der Animation fertig ist. */
function leaveFullScreen(win) {
  if (!win || win.isDestroyed() || !win.isFullScreen()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      win.removeListener('leave-full-screen', done);
      resolve();
    };
    // falls macOS das Ereignis nicht schickt, trotzdem weitermachen
    const timer = setTimeout(done, 2000);
    win.once('leave-full-screen', done);
    win.setFullScreen(false);
  });
}

ipcMain.handle('nexora:open-auth-window', async (event, options) => {
  if (!fromApp(event)) throw new Error('Nicht erlaubt');
  const { url, callbackUrl } = options ?? {};
  if (!validAuthUrl(url)) throw new Error('Ungültige Anmeldeseite');
  if (!validCallbackUrl(callbackUrl)) throw new Error('Ungültige Rückleitung');
  if (authWindow && !authWindow.isDestroyed()) authWindow.close();

  const ses = session.fromPartition(AUTH_PARTITION);
  // Frisch anfangen: keine Anmeldung, keine Cookies von der letzten Verbindung (anderes Konto wählbar)
  await ses.clearData().catch(() => {});
  // Die Anmeldeseite braucht weder Mikrofon noch Kamera noch sonstige Rechte
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

  const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
  // Im Vollbild ginge das Anmeldefenster in einem eigenen Vollbild-Bereich auf –
  // deshalb vorher zurück aufs normale Fenster, dann liegt die Anmeldung sichtbar davor.
  await leaveFullScreen(parent);

  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 520,
      height: 760,
      parent,
      title: 'Anmelden',
      backgroundColor: '#ffffff',
      autoHideMenuBar: true,
      webPreferences: { partition: AUTH_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    authWindow = win;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      ses.webRequest.onBeforeRequest(null);
      if (authWindow === win) authWindow = null;
      resolve(result);
      if (!win.isDestroyed()) win.close();
    };
    const isCallback = (target) => typeof target === 'string' && target.startsWith(callbackUrl);
    // Rückleitung abfangen – egal ob per Weiterleitung, Link oder Skript
    ses.webRequest.onBeforeRequest({ urls: [`${callbackUrl}*`] }, (details, callback) => {
      callback({ cancel: true });
      finish({ url: details.url });
    });
    const onNavigate = (e, legacyUrl) => {
      const target = e?.url ?? legacyUrl;
      if (isCallback(target)) {
        e.preventDefault();
        finish({ url: target });
      }
    };
    win.webContents.on('will-redirect', onNavigate);
    win.webContents.on('will-navigate', onNavigate);
    // z. B. "Mit Google anmelden" öffnet ein eigenes Fenster – ebenfalls ohne Zugriff auf die App
    win.webContents.setWindowOpenHandler(() => ({
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: win,
        webPreferences: { partition: AUTH_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
      },
    }));
    win.on('closed', () => finish({ cancelled: true }));
    win.loadURL(url).catch(() => {
      // Laden abgebrochen (z. B. weil die Rückleitung abgefangen wurde) – nichts zu tun
    });
  });
});

// ---------------------------------------------------------------------------
// Google Ads verbinden: Google lässt die Anmeldung in eingebetteten Fenstern nicht
// zu – deshalb im Standard-Browser des Mac. Die Rückleitung landet bei einem kleinen
// Empfänger nur auf diesem Mac (browser-login.js), danach kommt das Fenster wieder
// nach vorn und die App prüft und speichert den Code.
// ---------------------------------------------------------------------------
const browserLogin = createBrowserLogin({ onReturn: () => showMainWindow() });

ipcMain.handle('nexora:browser-login-start', async (event) => {
  if (!fromApp(event)) throw new Error('Nicht erlaubt');
  return browserLogin.start();
});

ipcMain.handle('nexora:browser-login-open', async (event, options) => {
  if (!fromApp(event)) throw new Error('Nicht erlaubt');
  const { id, url } = options ?? {};
  if (typeof id !== 'string' || !isGoogleLoginUrl(url)) throw new Error('Ungültige Anmeldeseite');
  const result = browserLogin.wait(id);
  if (!(await openExternalSafe(url))) {
    browserLogin.cancel();
    throw new Error('Der Browser ließ sich nicht öffnen.');
  }
  return result;
});

ipcMain.handle('nexora:browser-login-cancel', (event) => {
  if (!fromApp(event)) throw new Error('Nicht erlaubt');
  browserLogin.cancel();
});

// ---------------------------------------------------------------------------
// Bezahlen mit Stripe (Bezahlseite und Kundenportal) in einem eigenen kleinen Fenster:
// Nach der Zahlung leitet Stripe auf die Seite ".../functions/v1/billing/fertig?s=…"
// weiter. Die fangen wir ab, schließen das Fenster und melden der App, wie es ausging –
// so landet man direkt wieder in Lunaxora statt in einem Browser-Tab.
// Eigene Sitzung (nur im Speicher), ohne Zugriff auf die App.
// ---------------------------------------------------------------------------
const PAY_HOSTS = ['checkout.stripe.com', 'billing.stripe.com'];
const PAY_PARTITION = 'lunaxora-payment';
const PAY_RESULTS = ['ok', 'abbruch', 'portal'];
let payWindow = null;

function validPayUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && PAY_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

function validPayReturnUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.search && !u.hash && u.pathname === '/functions/v1/billing/fertig';
  } catch {
    return false;
  }
}

/** "…/billing/fertig?s=ok" -> "ok" (nur bekannte Werte) */
function payResult(url) {
  try {
    const s = new URL(url).searchParams.get('s');
    return PAY_RESULTS.includes(s) ? s : 'portal';
  } catch {
    return 'portal';
  }
}

ipcMain.handle('nexora:open-payment-window', async (event, options) => {
  if (!fromApp(event)) throw new Error('Nicht erlaubt');
  const { url, returnUrl } = options ?? {};
  if (!validPayUrl(url)) throw new Error('Ungültige Bezahlseite');
  if (!validPayReturnUrl(returnUrl)) throw new Error('Ungültige Rückleitung');
  if (payWindow && !payWindow.isDestroyed()) payWindow.close();

  const ses = session.fromPartition(PAY_PARTITION);
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

  const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
  await leaveFullScreen(parent);

  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 560,
      height: 840,
      parent,
      title: 'Bezahlen',
      backgroundColor: '#ffffff',
      autoHideMenuBar: true,
      webPreferences: { partition: PAY_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    payWindow = win;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      ses.webRequest.onBeforeRequest(null);
      if (payWindow === win) payWindow = null;
      resolve(result);
      if (!win.isDestroyed()) win.close();
      // Lunaxora wieder nach vorn – dort läuft gleich die Animation
      if (parent && !parent.isDestroyed()) parent.focus();
    };
    const isReturn = (target) => typeof target === 'string' && target.startsWith(`${returnUrl}?`);
    // Rückleitung abfangen – egal ob per Weiterleitung, Link oder Skript
    ses.webRequest.onBeforeRequest({ urls: [`${returnUrl}*`] }, (details, callback) => {
      callback({ cancel: true });
      finish({ result: payResult(details.url) });
    });
    const onNavigate = (e, legacyUrl) => {
      const target = e?.url ?? legacyUrl;
      if (isReturn(target)) {
        e.preventDefault();
        finish({ result: payResult(target) });
      }
    };
    win.webContents.on('will-redirect', onNavigate);
    win.webContents.on('will-navigate', onNavigate);
    // z. B. PayPal oder die Bestätigung der Bank öffnen ein eigenes Fenster – ebenfalls ohne Zugriff auf die App
    win.webContents.setWindowOpenHandler(() => ({
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: win,
        webPreferences: { partition: PAY_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
      },
    }));
    win.on('closed', () => finish({ result: 'closed' }));
    win.loadURL(url).catch(() => {
      // Laden abgebrochen (z. B. weil die Rückleitung abgefangen wurde) – nichts zu tun
    });
  });
});

// Das Hauptfenster. Mac: Schließen blendet es nur aus – Lunaxora läuft weiter und meldet z. B.
// neue Team-Nachrichten. Ganz beendet wird mit Cmd+Q (oder „Beenden“ im Dock).
let mainWindow = null;
let quitting = false;
app.on('before-quit', () => {
  quitting = true;
});

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (process.platform === 'darwin') app.focus({ steal: true });
}

ipcMain.handle('nexora:show-window', () => {
  showMainWindow();
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: 'Lunaxora',
    backgroundColor: '#000000',
    ...(isMac
      ? {
          // Mac: keine graue Titelleiste, die Fensterknöpfe liegen direkt auf dem schwarzen Hintergrund
          titleBarStyle: 'hiddenInset',
          // Startet im Vollbild (grüner Knopf / Ctrl+Cmd+F schaltet zurück aufs normale Fenster)
          fullscreen: true,
        }
      : {
          // Windows: normale Titelleiste mit Minimieren/Maximieren/Schließen,
          // die Menüleiste erscheint nur mit der Alt-Taste. Startet maximiert (siehe ready-to-show).
          autoHideMenuBar: true,
        }),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Auch ausgeblendet live bleiben (Chat-Verbindung, Mitteilungen)
      backgroundThrottling: false,
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => {
    if (!isMac) win.maximize();
    win.show();
  });

  win.on('close', (e) => {
    if (process.platform !== 'darwin' || quitting) return;
    e.preventDefault();
    // Aus dem Vollbild erst heraus, sonst bliebe ein leerer schwarzer Bildschirm
    if (win.isFullScreen()) {
      win.once('leave-full-screen', () => win.hide());
      win.setFullScreen(false);
    } else win.hide();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  // Mac ohne Titelleiste: Fenster über den oberen Rand verschiebbar machen
  // (Windows hat eine normale Titelleiste – dort bliebe der Streifen sonst unklickbar)
  if (isMac) {
    win.webContents.on('did-finish-load', () => {
      win.webContents.insertCSS(
        'body::before{content:"";position:fixed;top:0;left:0;right:0;height:28px;' +
          '-webkit-app-region:drag;z-index:2147483647}',
      );
    });
  }

  // Links nach außen im normalen Browser öffnen, nicht in der App – nur sichere Links
  // (http/https, mailto, tel, webcal; kein file:, smb:, javascript: oder fremde Schemata)
  win.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalSafe(url);
    return { action: 'deny' };
  });
  // Das Fenster selbst zeigt nur die App: fremde Seiten nicht darin laden, sondern
  // (wenn sicher) im Browser öffnen
  win.webContents.on('will-navigate', (e, legacyUrl) => {
    const target = e?.url ?? legacyUrl;
    if (isAppUrl(target)) return;
    e.preventDefault();
    void openExternalSafe(target);
  });

  win.loadURL(DEV_URL || APP_URL);
}

app.whenReady().then(() => {
  if (!DEV_URL) {
    if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
      console.error('Kein Build gefunden. Bitte `npm run mac` verwenden (baut die App vorher).');
      app.quit();
      return;
    }
    protocol.handle('app', serveDist);
  }
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) =>
    callback(allowPermission(permission, details?.requestingUrl, details)),
  );
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin, details) =>
    allowPermission(permission, details?.requestingUrl || (origin ? `${origin}/` : ''), details),
  );
  createWindow();

  // Alte, dauerhaft gespeicherte TikTok-/Instagram-Anmeldung entfernen (siehe AUTH_PARTITION)
  void session
    .fromPartition(OLD_AUTH_PARTITION)
    .clearData()
    .catch(() => {});

  // Mac: Klick aufs Dock-Symbol zeigt das (ausgeblendete) Fenster wieder
  app.on('activate', () => showMainWindow());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
