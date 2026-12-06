import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { permission, requestPermission, type Permission } from './notify-platform';

/**
 * Erlaubnis für Mitteilungen im passenden Moment: beim ersten Öffnen eines Chats (Team-Chat,
 * Tester-Chat) – nur iPhone/Android, nur solange noch nie gefragt wurde (iOS zeigt die Frage ohnehin
 * nur einmal). Danach: Profil → Benachrichtigungen.
 */
const KEY = 'nexora.notify-asked';
let asking: Promise<Permission> | null = null;
const granted = new Set<() => void>();

/** Erlaubnis gerade erteilt (Chat oder Profil → Benachrichtigungen) → Push anmelden, Erinnerungen planen */
export function onNotifyPermissionGranted(fn: () => void): () => void {
  granted.add(fn);
  return () => {
    granted.delete(fn);
  };
}

export function notifyPermissionGranted(): void {
  granted.forEach((fn) => fn());
}

export function askNotifyPermissionOnce(): Promise<Permission> {
  if (Platform.OS === 'web') return permission();
  asking ??= (async () => {
    const now = await permission();
    if (now !== 'undetermined') return now;
    try {
      if (await AsyncStorage.getItem(KEY)) return now;
      await AsyncStorage.setItem(KEY, new Date().toISOString());
    } catch {
      // Speicher klemmt: dann eben fragen (iOS fragt trotzdem nur einmal)
    }
    const next = await requestPermission();
    if (next === 'granted') notifyPermissionGranted();
    return next;
  })().finally(() => {
    asking = null;
  });
  return asking;
}
