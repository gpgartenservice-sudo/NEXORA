import type { NotifyPrefs } from './notify-logic';

/**
 * Push-Mitteilungen vom Server gibt es nur auf iPhone und Android (push.native.ts). Mac-App und
 * Browser melden Chats und Antworten auf Angebote selbst, solange Lunaxora läuft.
 */
export async function registerPush(_prefs?: NotifyPrefs): Promise<boolean> {
  return false;
}

export async function unregisterPush(): Promise<void> {}

/** Läuft Push auf diesem Gerät? */
export function pushActive(): Promise<boolean> {
  return Promise.resolve(false);
}

/** Push an/aus hat sich geändert */
export function onPushChange(_fn: (active: boolean) => void): () => void {
  return () => {};
}

/** Neues Push-Kennzeichen */
export function onPushTokenChange(_fn: () => void): () => void {
  return () => {};
}
