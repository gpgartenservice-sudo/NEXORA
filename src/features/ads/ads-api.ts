import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

import { adsAccessError, type AdsAccount, type AdsCompanyStatus } from './ads-logic';

/**
 * Server-Funktion "ads" (Google Ads verbinden, Bereich Werbung).
 * Fehler kommen als verständlicher Text zurück; `setup` = in Supabase fehlt noch etwas.
 */
export type Reply<T> = { data?: T; error?: string; setup?: boolean };

/**
 * configured = Geheimnisse da; available = dieses Konto darf verbinden (sonst „Kommt bald“).
 * canManage/company (neuere Server-Funktion): darf man in der offenen Firma verwalten, und welche
 * Firma hat die Server-Funktion gesehen?
 */
export type AdsSetup = { configured: boolean; available: boolean; redirect_uri: string } & AdsCompanyStatus;
export type StartReply = { url: string; state: string; redirect_uri: string };
/** company (neuere Server-Funktion): Firma, in der gespeichert wurde (die, in der das Verbinden begann) */
export type ConnectReply = { account: AdsAccount | null; campaigns?: number; warning?: string; choose?: boolean; company?: string };
export type SyncReply = { account: AdsAccount | null; campaigns?: number; days?: number; error?: string };

const MISSING_FUNCTION =
  'Die Server-Funktion „ads“ fehlt noch in Supabase. Anleitung: supabase/README.md, Abschnitt „Google Ads verbinden“.';

async function invoke<T>(body: Record<string, unknown>): Promise<Reply<T>> {
  const { data, error } = await supabase.functions.invoke('ads', { body });
  if (!error) return { data: data as T };

  if (error instanceof FunctionsHttpError) {
    const res = error.context as Response;
    let code: string | undefined;
    let detail: string | undefined;
    try {
      const b = await res.json();
      code = b?.error;
      detail = typeof b?.detail === 'string' ? b.detail : undefined;
    } catch {
      // keine JSON-Antwort
    }
    if (res.status === 404 && !code) return { error: MISSING_FUNCTION, setup: true };
    // Recht „Social Media bearbeiten“ fehlt oder die offene Firma ist nicht (mehr) erreichbar
    const access = adsAccessError(code);
    if (access) return { error: access };
    if (code === 'not_configured')
      return {
        error: 'Google Ads ist noch nicht eingerichtet: In Supabase fehlen die Geheimnisse GOOGLE_ADS_CLIENT_ID und GOOGLE_ADS_CLIENT_SECRET.',
        setup: true,
      };
    if (code === 'not_available') return { error: 'Google Ads verbinden kommt bald – Google prüft die Anbindung gerade.' };
    if (code === 'missing_tables')
      return {
        error: 'Das Datenbank-Skript für den Bereich Werbung fehlt noch (20261215090000_werbung_google_ads.sql, siehe supabase/README.md).',
        setup: true,
      };
    if (code === 'return_not_allowed')
      return {
        error:
          Platform.OS === 'web'
            ? 'Diese Web-Adresse ist für die Rückleitung nicht freigegeben. Trag sie in Supabase als Geheimnis ADS_APP_ORIGINS ein.'
            : 'In Supabase läuft noch eine alte Version der Server-Funktion „ads“. Bitte den neuen Code einspielen.',
        setup: true,
      };
    if (code === 'invalid_state') return { error: 'Die Anmeldung ist abgelaufen. Bitte verbinde noch einmal.' };
    if (code === 'not_connected') return { error: 'Google Ads ist nicht (mehr) verbunden.' };
    if (code === 'unknown_customer') return { error: 'Dieses Werbekonto gibt es in der Auswahl nicht mehr. Bitte verbinde neu.' };
    if (code === 'google_error') return { error: detail ?? 'Google hat die Anmeldung abgelehnt.' };
    if (res.status === 401) return { error: 'Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.' };
    return {
      error:
        `Das hat gerade nicht geklappt. Versuch es noch einmal.\n\nTechnische Details: ${res.status} ${code ?? ''}${detail ? ` – ${detail}` : ''}`.trim(),
    };
  }
  if (error instanceof FunctionsFetchError) return { error: 'Keine Verbindung zum Server. Prüfe deine Internetverbindung.' };
  return { error: `Das hat gerade nicht geklappt.\n\nTechnische Details: ${String(error.message ?? error)}` };
}

export const adsSetup = () => invoke<AdsSetup>({ action: 'status' });
export const startAds = (returnTo?: string) => invoke<StartReply>({ action: 'start', ...(returnTo ? { return_to: returnTo } : {}) });
export const finishAds = (code: string, state: string) => invoke<ConnectReply>({ action: 'finish', code, state });
export const chooseAds = (customerId: string) => invoke<ConnectReply>({ action: 'choose', customer_id: customerId });
export const syncAds = () => invoke<SyncReply>({ action: 'sync' });
/** revoked (neuere Server-Funktion): true = bei Google zurückgezogen, false = nicht (fehlt bei älteren) */
export type DisconnectReply = { ok: true; revoked?: boolean };
export const disconnectAds = () => invoke<DisconnectReply>({ action: 'disconnect' });
