import { Platform } from 'react-native';

import type { PlannedNotification } from './notify-logic';
import { getOpenChat } from './open-chat';
import { isChatNote, isOpenChat, notificationData } from './push-logic';

/**
 * Handy: echte Mitteilungen über expo-notifications – lokal geplant (Erinnerungen) und als Push
 * vom Server (Chats, Angebote; push.native.ts). Fehlt das Modul in einer älteren App-Version,
 * passiert einfach nichts.
 */
type Mod = typeof import('expo-notifications');
type Response = import('expo-notifications').NotificationResponse;
let N: Mod | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  N = require('expo-notifications') as Mod;
  N.setNotificationHandler({
    // App offen: Chat-Nachrichten mit Ton (wie ein Messenger), alles andere leise.
    // Für den Chat, der gerade offen ist, gar nichts – die Nachricht steht ja schon da.
    handleNotification: async (n) => {
      const data = notificationData(n.request.content.data, n.request.trigger);
      const show = !isOpenChat(data, getOpenChat());
      return {
        shouldShowBanner: show,
        shouldShowList: show,
        shouldPlaySound: show && isChatNote(data),
        shouldSetBadge: false,
      };
    },
  });
} catch {
  N = null;
}

/**
 * Android: Kanäle für Mitteilungen (ab Android 13 kommt die Frage nach der Erlaubnis erst, wenn es
 * einen gibt). „chat“ = Chat-Nachrichten mit Banner und Ton, „default“ = Erinnerungen und Angebote.
 * Die Wichtigkeit lässt sich danach nur noch in den Android-Einstellungen ändern.
 */
let channels: Promise<void> | null = null;
export function ensureChannels(): Promise<void> {
  const mod = N;
  if (Platform.OS !== 'android' || !mod) return Promise.resolve();
  channels ??= (async () => {
    try {
      await mod.setNotificationChannelAsync('default', {
        name: 'Erinnerungen & Angebote',
        importance: mod.AndroidImportance.DEFAULT,
      });
      await mod.setNotificationChannelAsync('chat', {
        name: 'Chats',
        description: 'Neue Nachrichten im Team-Chat und im Tester-Chat',
        importance: mod.AndroidImportance.HIGH,
      });
    } catch (e) {
      console.warn('[Benachrichtigungen]', e);
    }
  })();
  return channels;
}
void ensureChannels();

export type Permission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function permission(): Promise<Permission> {
  if (!N) return 'unsupported';
  try {
    const r = await N.getPermissionsAsync();
    return r.granted ? 'granted' : r.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function requestPermission(): Promise<Permission> {
  if (!N) return 'unsupported';
  try {
    await ensureChannels();
    const r = await N.requestPermissionsAsync();
    return r.granted ? 'granted' : r.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

/** Alle geplanten Lunaxora-Mitteilungen durch die neue Liste ersetzen */
export async function schedule(list: PlannedNotification[]): Promise<void> {
  if (!N || (await permission()) !== 'granted') return;
  await N.cancelAllScheduledNotificationsAsync();
  for (const n of list) {
    await N.scheduleNotificationAsync({
      identifier: n.id,
      content: { title: n.title, body: n.body, data: { kind: n.kind } },
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: 'default' },
    });
  }
}

/** Zusatzangaben einer Mitteilung (z. B. welcher Chat) – kommen beim Antippen zurück */
export type NotifyData = Record<string, unknown>;

/** Sofort eine Mitteilung (Test, Angebot angenommen, neue Team-Nachricht …) */
export async function notifyNow(title: string, body: string, data?: NotifyData): Promise<boolean> {
  if (!N || (await permission()) !== 'granted') return false;
  const chat = !!data && isChatNote(data);
  await N.scheduleNotificationAsync({
    content: { title, body, ...(data ? { data } : {}), ...(chat ? { sound: 'default' } : {}) },
    // Android: sofort, im passenden Kanal – iPhone: einfach sofort
    trigger: Platform.OS === 'android' ? { channelId: chat ? 'chat' : 'default' } : null,
  });
  return true;
}

// Jedes Antippen nur einmal auswerten (Listener und Kaltstart können dasselbe melden)
const handled = new Set<string>();
function take(response: Response): NotifyData | null {
  const request = response.notification.request;
  const id = `${request.identifier}|${response.actionIdentifier}`;
  if (handled.has(id)) return null;
  handled.add(id);
  return notificationData(request.content.data, request.trigger);
}

// Ein Listener bei expo-notifications, verteilt an alle, die sich hier anmelden
const openers = new Set<(data: NotifyData) => void>();
let listening = false;

/** Antippen einer Mitteilung (lokal oder Push), solange die App läuft */
export function onNotificationOpen(open: (data: NotifyData) => void): () => void {
  if (!N) return () => {};
  openers.add(open);
  if (!listening) {
    listening = true;
    N.addNotificationResponseReceivedListener((response) => {
      const data = take(response);
      if (data) openers.forEach((fn) => fn(data));
    });
  }
  return () => {
    openers.delete(open);
  };
}

let launchTaken = false;
/**
 * Kaltstart: Wurde Lunaxora durch Antippen einer Mitteilung geöffnet? Liefert deren Daten nur einmal
 * pro App-Start (danach null).
 */
export async function takeLaunchNotification(): Promise<NotifyData | null> {
  if (!N || launchTaken) return null;
  launchTaken = true;
  try {
    // SDK 58: getLastNotificationResponse (die Async-Variante ist veraltet)
    const response =
      typeof N.getLastNotificationResponse === 'function'
        ? N.getLastNotificationResponse()
        : await N.getLastNotificationResponseAsync();
    if (!response) return null;
    const data = take(response);
    if (typeof N.clearLastNotificationResponse === 'function') N.clearLastNotificationResponse();
    return data;
  } catch {
    return null;
  }
}

export const sendTest = notifyNow;
