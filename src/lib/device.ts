import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import { randomUUID } from 'expo-crypto';
import { Dimensions, Platform } from 'react-native';

import { unregisterPush } from '@/features/notifications/push';

import { forgetAccount, switchToNextAccount } from './accounts';
import {
  KIND_LABEL,
  kindFromNative,
  kindFromUserAgent,
  nameFromUserAgent,
  OPEN_DEVICE_STATUS,
  parseDeviceStatus,
  type DeviceKind,
  type DeviceStatus,
} from './device-logic';
import { supabase } from './supabase';

export * from './device-logic';

/**
 * Dieses Gerät für die fünf Geräteplätze je Konto (Skripte 20261120090000_feinschliff.sql,
 * 20261124090000_zwei_geraete.sql, 20261210090000_geraet_abmelden.sql, 20261226090000_fuenf_geraete.sql):
 * eine zufällige, dauerhafte Kennung pro Installation,
 * ein lesbarer Name und die Art (Handy, iPad, Android-Tablet, Mac oder Windows-PC).
 */

const KEY = 'nexora.device-id';
let cached: string | null = null;

export async function deviceId(): Promise<string> {
  if (cached) return cached;
  try {
    const stored = await AsyncStorage.getItem(KEY);
    if (stored && stored.length >= 8) {
      cached = stored;
      return stored;
    }
  } catch {
    // Speicher nicht verfügbar (z. B. privates Fenster) – dann eben neu
  }
  const id = randomUUID();
  cached = id;
  try {
    await AsyncStorage.setItem(KEY, id);
  } catch {
    // egal
  }
  return id;
}

/** User-Agent und Zahl der Touchpunkte (Web-Version und Desktop-App; beim Vorab-Rendern ohne Browser leer) */
function browser(): [ua: string, touchPoints: number] {
  if (typeof navigator === 'undefined') return ['', 0];
  return [navigator.userAgent ?? '', navigator.maxTouchPoints ?? 0];
}

export function deviceName(): string {
  if (Platform.OS === 'web') return nameFromUserAgent(...browser());
  const kind = deviceKind();
  return Device.deviceName || Device.modelName || (kind === 'phone' && Platform.OS === 'ios' ? 'iPhone' : KIND_LABEL[kind]);
}

/**
 * Handy (iPhone/Android), iPad, Android-Tablet – jeweils App oder Browser –, Windows-PC (Windows-App,
 * Browser unter Windows) oder Mac (Mac-App, sonstiger Browser am Computer)
 */
export function deviceKind(): DeviceKind {
  if (Platform.OS === 'web') return kindFromUserAgent(...browser());
  const { width, height } = Dimensions.get('screen');
  return kindFromNative({
    os: Platform.OS,
    isPad: Platform.OS === 'ios' && Platform.isPad,
    tablet: Device.deviceType === Device.DeviceType.TABLET,
    shortSide: Math.min(width, height),
  });
}

/** Nach dem Anmelden: dieses Gerät eintragen (klappt nur, wenn sein Platz frei ist – sonst zeigt die Sperre den Hinweis). */
export async function claimThisDevice(): Promise<void> {
  try {
    const { error } = await supabase.rpc('device_claim', {
      p_device: await deviceId(),
      p_name: deviceName(),
      p_kind: deviceKind(),
    });
    if (error && !['PGRST202', '42883'].includes(String(error.code))) console.warn('[Gerät]', error);
  } catch (e) {
    console.warn('[Gerät]', e);
  }
}

/** Vor dem Abmelden: Platz dieses Geräts freigeben, damit sich ein anderes Gerät anmelden kann */
export async function releaseThisDevice(): Promise<void> {
  try {
    const { error } = await supabase.rpc('device_release', { p_device: await deviceId() });
    if (error && !['PGRST202', '42883'].includes(String(error.code))) console.warn('[Gerät]', error);
  } catch (e) {
    console.warn('[Gerät]', e);
  }
}

/**
 * Abmelden auf diesem Gerät: erst den Platz freigeben, dann nur hier abmelden (das andere Gerät
 * bleibt angemeldet). Ist hier noch ein weiteres Konto angemeldet, geht es mit dem weiter.
 */
export async function signOutHere(): Promise<'switched' | 'signed-out'> {
  await releaseThisDevice();
  // keine Push-Mitteilungen mehr für dieses Konto auf dieses Gerät
  await unregisterPush();
  const { data } = await supabase.auth.getSession();
  const current = data.session;
  if (current) await forgetAccount(current.user.id);
  if (await switchToNextAccount(current?.user.id)) {
    // die alte Sitzung beim Server beenden (nur diese – andere Geräte bleiben angemeldet)
    if (current) await supabase.auth.admin.signOut(current.access_token, 'local').catch(() => null);
    return 'switched';
  }
  await supabase.auth.signOut({ scope: 'local' });
  return 'signed-out';
}

/** Darf dieses Gerät gerade? Fehlt das Skript oder ist das Netz weg: ja (nicht aussperren). */
export async function checkThisDevice(): Promise<DeviceStatus> {
  try {
    const { data, error } = await supabase.rpc('device_status', {
      p_device: await deviceId(),
      p_kind: deviceKind(),
      p_name: deviceName(),
    });
    if (error || !data) return OPEN_DEVICE_STATUS;
    return parseDeviceStatus(data);
  } catch {
    return OPEN_DEVICE_STATUS;
  }
}

export type SignOutOtherResult = 'done' | 'none' | 'failed';

/**
 * Das andere Gerät des Kontos abmelden (z. B. vom Mac aus das iPhone). Es merkt das bei seiner
 * nächsten Prüfung (spätestens nach einer Minute) und meldet sich selbst ab.
 * 'none' = dort war gar kein Gerät mehr angemeldet.
 */
export async function signOutOtherDevice(kind: DeviceKind): Promise<SignOutOtherResult> {
  try {
    const { data, error } = await supabase.rpc('device_sign_out_other', { p_device: await deviceId(), p_kind: kind });
    if (error) {
      console.warn('[Gerät]', error);
      return 'failed';
    }
    return data === true ? 'done' : 'none';
  } catch (e) {
    console.warn('[Gerät]', e);
    return 'failed';
  }
}

const NOTICE_KEY = 'nexora.signed-out-notice';

/** Hinweis für die Anmeldeseite merken („Du wurdest von einem anderen Gerät abgemeldet …“) */
export async function rememberSignedOutNotice(text: string): Promise<void> {
  try {
    await AsyncStorage.setItem(NOTICE_KEY, text);
  } catch {
    // dann eben ohne Hinweis
  }
}

/** Gemerkten Hinweis einmal abholen (danach ist er weg) */
export async function takeSignedOutNotice(): Promise<string | null> {
  try {
    const text = await AsyncStorage.getItem(NOTICE_KEY);
    if (text) await AsyncStorage.removeItem(NOTICE_KEY);
    return text || null;
  } catch {
    return null;
  }
}
