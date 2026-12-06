import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { desktop } from '@/lib/desktop';

import { startAds } from './ads-api';
import { adsConnectMode, type AdsConnectMode } from './ads-logic';

/**
 * Anmeldung bei Google (Google Ads):
 * - Handy: Anmeldefenster des Systems; die Server-Funktion leitet am Ende auf
 *   nexora://werbung um, das Fenster fängt das ab und schließt sich.
 * - Webseite: Seite wechselt zu Google und kommt danach auf diese Seite zurück.
 * - Mac-App: Google lässt die Anmeldung in eingebetteten Fenstern nicht zu, eine Browser-Version
 *   gibt es nicht mehr – verbunden wird in der Handy-App (outcome „phone“, die Mac-App zeigt
 *   dann nur den Hinweis). Danach sind die Zahlen auch auf dem Mac.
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

/** Wie wird hier verbunden? phone = Mac-App (verbunden wird in der Handy-App) */
export function connectMode(): AdsConnectMode {
  return adsConnectMode({ desktop: !!desktop(), os: Platform.OS, hasWindow: typeof window !== 'undefined' });
}

function denied(error: string, description?: string | null): string {
  if (error === 'access_denied') return 'Du hast die Anmeldung bei Google abgebrochen.';
  return `Google hat die Anmeldung abgelehnt.\n\nTechnische Details: ${error}${description ? ` – ${description}` : ''}`;
}

export async function authorizeAds(): Promise<AdsAuthOutcome> {
  const mode = connectMode();

  // Mac-App: nichts öffnen – verbunden wird in der Handy-App
  if (mode === 'phone') return { kind: 'phone' };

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
