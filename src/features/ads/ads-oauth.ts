import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { desktop } from '@/lib/desktop';

import { startAds } from './ads-api';
import { adsConnectMode, readAdsReturnUrl, type AdsConnectMode } from './ads-logic';

/**
 * Anmeldung bei Google (Google Ads):
 * - Handy: Anmeldefenster des Systems; die Server-Funktion leitet am Ende auf
 *   nexora://werbung um, das Fenster fängt das ab und schließt sich.
 * - Webseite: Seite wechselt zu Google und kommt danach auf diese Seite zurück.
 * - Mac-App: Google lässt die Anmeldung in eingebetteten Fenstern nicht zu – die Anmeldung
 *   läuft im Standard-Browser des Mac, die Server-Funktion leitet am Ende zu einem kleinen
 *   Empfänger der Mac-App auf diesem Mac zurück (desktop/browser-login.js).
 *   Ältere Mac-Apps ohne das: outcome „phone“ (Hinweis, in der Handy-App zu verbinden).
 */
export type AdsAuthOutcome =
  | { kind: 'code'; code: string; state: string }
  | { kind: 'redirecting' }
  | { kind: 'phone' }
  | { kind: 'cancelled' }
  | { kind: 'error'; error: string; setup?: boolean };

const PENDING_KEY = 'nexora.ads.pending';

/** Rückleitung in die Handy-App (muss die Server-Funktion „ads“ erlauben) */
export const ADS_APP_RETURN = 'nexora://werbung';

/** Wie wird hier verbunden? browser = Mac-App, phone = ältere Mac-App (verbunden wird in der Handy-App) */
export function connectMode(): AdsConnectMode {
  const bridge = desktop();
  return adsConnectMode({
    desktop: !!bridge,
    browserLogin: !!bridge?.startBrowserLogin && !!bridge.openBrowserLogin,
    os: Platform.OS,
    hasWindow: typeof window !== 'undefined',
  });
}

/** Mac-App: Warten auf die Anmeldung im Browser abbrechen (Knopf „Abbrechen“) */
export function cancelBrowserLogin() {
  void desktop()
    ?.cancelBrowserLogin?.()
    .catch(() => {});
}

/** Mac-App: Anmeldung im Standard-Browser, Rückleitung zum Empfänger der Mac-App */
async function authorizeInBrowser(): Promise<AdsAuthOutcome> {
  const bridge = desktop();
  if (!bridge?.startBrowserLogin || !bridge.openBrowserLogin) return { kind: 'phone' };
  let login: { id: string; returnUrl: string };
  try {
    login = await bridge.startBrowserLogin();
  } catch (e) {
    return { kind: 'error', error: `Die Anmeldung ließ sich nicht vorbereiten.\n\nTechnische Details: ${String(e)}` };
  }
  const start = await startAds(login.returnUrl);
  if (!start.data) {
    cancelBrowserLogin();
    return { kind: 'error', error: start.error ?? 'Unbekannter Fehler', setup: start.setup };
  }
  let result: { url?: string; cancelled?: boolean; timeout?: boolean };
  try {
    result = await bridge.openBrowserLogin({ id: login.id, url: start.data.url });
  } catch (e) {
    cancelBrowserLogin();
    return { kind: 'error', error: `Der Browser ließ sich nicht öffnen.\n\nTechnische Details: ${String(e)}` };
  }
  if (!result?.url) {
    if (result?.timeout) return { kind: 'error', error: 'Die Anmeldung bei Google hat zu lange gedauert. Bitte verbinde noch einmal.' };
    return { kind: 'cancelled' };
  }
  const back = readAdsReturnUrl(result.url, start.data.state);
  if (back.kind === 'denied') return { kind: 'error', error: denied(back.error, back.description) };
  if (back.kind === 'mismatch') return { kind: 'error', error: 'Die Anmeldung passt nicht zusammen. Bitte verbinde noch einmal.' };
  return back;
}

function denied(error: string, description?: string | null): string {
  if (error === 'access_denied') return 'Du hast die Anmeldung bei Google abgebrochen.';
  return `Google hat die Anmeldung abgelehnt.\n\nTechnische Details: ${error}${description ? ` – ${description}` : ''}`;
}

export async function authorizeAds(): Promise<AdsAuthOutcome> {
  const mode = connectMode();

  // ältere Mac-App: nichts öffnen – verbunden wird in der Handy-App
  if (mode === 'phone') return { kind: 'phone' };

  // Mac-App: im Standard-Browser
  if (mode === 'browser') return authorizeInBrowser();

  if (mode === 'native') {
    const start = await startAds(ADS_APP_RETURN);
    if (!start.data) return { kind: 'error', error: start.error ?? 'Unbekannter Fehler', setup: start.setup };
    let result: WebBrowser.WebBrowserAuthSessionResult;
    try {
      result = await WebBrowser.openAuthSessionAsync(start.data.url, ADS_APP_RETURN);
    } catch (e) {
      return { kind: 'error', error: `Das Anmeldefenster ließ sich nicht öffnen.\n\nTechnische Details: ${String(e)}` };
    }
    if (result.type !== 'success') return { kind: 'cancelled' };
    const query = Linking.parse(result.url).queryParams ?? {};
    const param = (key: string) => {
      const value = query[key];
      return typeof value === 'string' && value ? value : undefined;
    };
    const error = param('ads_error');
    if (error) return { kind: 'error', error: denied(error, param('ads_error_description')) };
    const code = param('ads_code');
    const state = param('ads_state');
    if (!code || state !== start.data.state)
      return { kind: 'error', error: 'Die Anmeldung passt nicht zusammen. Bitte verbinde noch einmal.' };
    return { kind: 'code', code, state };
  }

  if (mode !== 'web') return { kind: 'error', error: 'Verbinden geht hier leider nicht.' };
  // zurück auf genau diese Seite
  const back = `${window.location.origin}${window.location.pathname}`.replace(/\/+$/, '');
  const start = await startAds(back);
  if (!start.data) return { kind: 'error', error: start.error ?? 'Unbekannter Fehler', setup: start.setup };
  try {
    sessionStorage.setItem(PENDING_KEY, start.data.state);
  } catch {
    return { kind: 'error', error: 'Dein Browser blockiert den Zwischenspeicher. Bitte erlaube ihn für Lunaxora.' };
  }
  window.location.assign(start.data.url);
  return { kind: 'redirecting' };
}

export type AdsReturnParams = {
  ads_code?: string;
  ads_state?: string;
  ads_error?: string;
  ads_error_description?: string;
};

/** Rückkehr von Google (Browser): gehört sie zu dieser Sitzung? */
export function readAdsReturn(params: AdsReturnParams): AdsAuthOutcome | null {
  if (!params.ads_state && !params.ads_error) return null;
  let pending: string | null = null;
  try {
    pending = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    pending = null;
  }
  if (params.ads_error) return { kind: 'error', error: denied(params.ads_error, params.ads_error_description) };
  if (!pending || pending !== params.ads_state)
    return { kind: 'error', error: 'Diese Anmeldung gehört nicht zu dieser Sitzung. Bitte verbinde noch einmal.' };
  if (!params.ads_code) return { kind: 'error', error: 'Google hat keinen Code geliefert. Bitte noch einmal.' };
  return { kind: 'code', code: params.ads_code, state: params.ads_state! };
}
