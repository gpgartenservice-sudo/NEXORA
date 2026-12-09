import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { desktop } from '@/lib/desktop';

import { startConnect } from './connect-api';
import { connectedLabel, type ConnectedPlatform } from './connect-logic';

/**
 * Anmeldung bei TikTok bzw. Instagram:
 * - Mac-App: eigenes Anmeldefenster, das bei der Rückleitung schließt.
 * - Handy: Anmeldefenster des Systems; die Server-Funktion leitet am Ende auf
 *   nexora://social um, das Fenster fängt das ab und schließt sich.
 * - Browser: Seite wechselt zur Anmeldung und kommt danach nach /social zurück.
 */
export type AuthOutcome =
  | { kind: 'code'; platform: ConnectedPlatform; code: string; state: string }
  | { kind: 'redirecting' }
  | { kind: 'cancelled' }
  | { kind: 'error'; error: string; setup?: boolean };

const PENDING_KEY = 'nexora.social.pending';

/** Rückleitung in die Handy-App (muss die Server-Funktion „social“ erlauben) */
export const APP_RETURN = 'nexora://social';

const NATIVE = Platform.OS === 'ios' || Platform.OS === 'android';

/** Kann hier verbunden werden? (Mac-App, Handy oder Browser) */
export function connectSupported(): boolean {
  return NATIVE || (Platform.OS === 'web' && typeof window !== 'undefined');
}

/**
 * Teilt das Anmeldefenster hier die Anmeldung des Browsers? Android: ja – der Custom Tab läuft im
 * Standard-Browser des Handys, eine private Variante bietet expo-web-browser nicht. Dort helfen
 * nur die Server-Parameter (TikTok zeigt immer die Anmeldeseite, ein Kontowechsel dort ist nicht
 * zugesichert) – deshalb ein Hinweis in der App (switchAccountHint).
 */
export function sharedBrowserLogin(): boolean {
  return Platform.OS === 'android';
}

/** Handy: Anmeldung im Anmeldefenster des Systems (wie „Mit Apple anmelden“) */
async function authorizeNative(platform: ConnectedPlatform): Promise<AuthOutcome> {
  const start = await startConnect(platform, APP_RETURN);
  if (!start.data) return { kind: 'error', error: start.error ?? 'Unbekannter Fehler', setup: start.setup };
  let result: WebBrowser.WebBrowserAuthSessionResult;
  try {
    // iPhone: privates Anmeldefenster ohne die Safari-Anmeldung – sonst nimmt TikTok/Instagram
    // still das Konto, das in Safari angemeldet ist, und man kann für diese Firma kein anderes
    // aussuchen. Android ignoriert die Option (siehe sharedBrowserLogin).
    result = await WebBrowser.openAuthSessionAsync(start.data.url, APP_RETURN, { preferEphemeralSession: true });
  } catch (e) {
    return { kind: 'error', error: `Das Anmeldefenster ließ sich nicht öffnen.\n\nTechnische Details: ${String(e)}` };
  }
  if (result.type !== 'success') return { kind: 'cancelled' };
  const query = Linking.parse(result.url).queryParams ?? {};
  const param = (key: string) => {
    const value = query[key];
    return typeof value === 'string' && value ? value : undefined;
  };
  const error = param('social_error');
  if (error) return { kind: 'error', error: denied(platform, error, param('social_error_description')) };
  const code = param('social_code');
  const state = param('social_state');
  if (!code || state !== start.data.state)
    return { kind: 'error', error: 'Die Anmeldung passt nicht zusammen. Bitte verbinde noch einmal.' };
  return { kind: 'code', platform, code, state };
}

function denied(platform: ConnectedPlatform, error: string, description?: string | null): string {
  const name = connectedLabel(platform);
  if (error === 'access_denied' || error === 'user_denied') return `Du hast die Anmeldung bei ${name} abgebrochen.`;
  return `${name} hat die Anmeldung abgelehnt.\n\nTechnische Details: ${error}${description ? ` – ${description}` : ''}`;
}

export async function authorize(platform: ConnectedPlatform): Promise<AuthOutcome> {
  const bridge = desktop();
  if (bridge?.openAuthWindow) {
    const start = await startConnect(platform);
    if (!start.data) return { kind: 'error', error: start.error ?? 'Unbekannter Fehler', setup: start.setup };
    let result: { url?: string; cancelled?: boolean };
    try {
      result = await bridge.openAuthWindow({ url: start.data.url, callbackUrl: start.data.redirect_uri });
    } catch (e) {
      return { kind: 'error', error: `Das Anmeldefenster ließ sich nicht öffnen.\n\nTechnische Details: ${String(e)}` };
    }
    if (result.cancelled || !result.url) return { kind: 'cancelled' };
    const params = new URL(result.url).searchParams;
    const error = params.get('error');
    if (error) return { kind: 'error', error: denied(platform, error, params.get('error_description')) };
    const code = params.get('code');
    const state = params.get('state');
    if (!code || state !== start.data.state)
      return { kind: 'error', error: 'Die Anmeldung passt nicht zusammen. Bitte verbinde noch einmal.' };
    return { kind: 'code', platform, code, state };
  }

  if (NATIVE) return authorizeNative(platform);

  if (!connectSupported()) {
    return {
      kind: 'error',
      error: 'Verbinden geht in der Mac-App und in der App auf deinem iPhone oder Android-Handy – danach siehst du deine Zahlen auch hier.',
    };
  }
  const start = await startConnect(platform, `${window.location.origin}/social`);
  if (!start.data) return { kind: 'error', error: start.error ?? 'Unbekannter Fehler', setup: start.setup };
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ platform, state: start.data.state }));
  } catch {
    // ohne Speicher klappt die Prüfung nach der Rückkehr nicht – dann lieber abbrechen
    return { kind: 'error', error: 'Dein Browser blockiert den Zwischenspeicher. Bitte verbinde über die Mac-App.' };
  }
  window.location.assign(start.data.url);
  return { kind: 'redirecting' };
}

export type ReturnParams = {
  social_platform?: string;
  social_code?: string;
  social_state?: string;
  social_error?: string;
  social_error_description?: string;
};

/** Rückkehr von der Anmeldeseite (Browser): gehört sie zu dieser Sitzung? */
export function readReturn(params: ReturnParams): AuthOutcome | null {
  if (!params.social_state && !params.social_error) return null;
  let pending: { platform?: string; state?: string } | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null');
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    pending = null;
  }
  const platform = params.social_platform;
  if (platform !== 'tiktok' && platform !== 'instagram') return { kind: 'error', error: 'Unbekannte Plattform.' };
  if (!pending || pending.platform !== platform || pending.state !== params.social_state)
    return { kind: 'error', error: 'Diese Anmeldung gehört nicht zu dieser Sitzung. Bitte verbinde noch einmal.' };
  if (params.social_error)
    return { kind: 'error', error: denied(platform, params.social_error, params.social_error_description) };
  if (!params.social_code)
    return { kind: 'error', error: 'Die Anmeldung hat keinen Code geliefert. Bitte noch einmal.' };
  return { kind: 'code', platform, code: params.social_code, state: params.social_state! };
}
