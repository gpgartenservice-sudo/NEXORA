import { router, type Href } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useCompanies } from '@/features/companies/company-provider';
import { useTesterChat } from '@/features/tester-chat/tester-chat-provider';
import { useAuth } from '@/providers/auth-provider';

import { replanNotifications } from './notification-scheduler';
import { onNotifyPermissionGranted } from './notify-permission';
import { onNotificationOpen, takeLaunchNotification, type NotifyData } from './notify-platform';
import { useNotifyPrefs } from './notify-prefs';
import { onPushTokenChange, registerPush, unregisterPush } from './push';
import { effectivePrefs, prefsKey, resolveTap, wantsPush, type TapRoute } from './push-logic';

/** Pfad des Tester-Chats – die Routen-Typen (.expo/types) kennen ihn erst nach dem nächsten `expo start` */
const TESTER_CHAT = '/tester-chat' as unknown as Href;
/** Kaltstart/Firmenwechsel: kurz warten, bis die Seiten stehen */
const OPEN_DELAY = 400;

/**
 * iPhone/Android: für Push-Mitteilungen anmelden – für alle, die angemeldet sind, Mitteilungen erlaubt
 * haben und Team-Chat, Tester-Chat oder Angebote an haben. „Tester-Chat“ zählt nur für Mitglieder des
 * Tester-Chats (für alle anderen ist der Schalter unsichtbar) – deshalb liegt PushRegistrar innerhalb
 * von TesterChatProvider (AppExtras) und wartet, bis die Mitgliedschaft bekannt ist. Die wirksamen
 * Schalter gehen mit zum Server; ändert sich einer, meldet sich das Gerät neu an. Alle drei aus:
 * abmelden. Neu angemeldet wird beim Start, beim Anmelden, bei geänderten Schaltern, bei neuem
 * Kennzeichen und zurück in der App (dort höchstens alle 6 Stunden, s. registerPush).
 * Mac/Browser: tut nichts (push.ts).
 */
export function PushRegistrar() {
  const { user } = useAuth();
  const { prefs: raw } = useNotifyPrefs();
  const { ready: testerKnown, member } = useTesterChat();
  const userId = user?.id;
  const prefs = effectivePrefs(raw, member);
  const wanted = wantsPush(prefs);
  const latest = useRef({ prefs, testerKnown });
  useEffect(() => {
    latest.current = { prefs, testerKnown };
  });
  // nur was beim Server landet
  const sync = prefsKey(prefs);

  useEffect(() => {
    // erst wenn klar ist, ob „Tester-Chat“ zählt (sonst würde sich ein Tester kurz ohne ihn anmelden)
    if (!userId || !testerKnown) return;
    if (!wanted) {
      void unregisterPush();
      return;
    }
    const register = () => void registerPush(latest.current.prefs);
    register();
    // zurück in der App (z. B. nach dem Erlauben in den Einstellungen), neues Kennzeichen
    const sub = AppState.addEventListener('change', (s) => s === 'active' && register());
    const offToken = onPushTokenChange(register);
    return () => {
      sub.remove();
      offToken();
    };
  }, [userId, testerKnown, wanted, sync]);

  // Gerade erlaubt (beim ersten Chat oder unter Profil → Benachrichtigungen): anmelden + Erinnerungen planen
  useEffect(
    () =>
      onNotifyPermissionGranted(() => {
        replanNotifications();
        const { prefs: now, testerKnown: known } = latest.current;
        // Mitgliedschaft noch offen: die Anmeldung oben läuft, sobald sie bekannt ist
        if (known && wantsPush(now)) void registerPush(now);
      }),
    [],
  );

  return null;
}

/** Nach einem Firmenwechsel lädt alles darunter neu – das Ziel öffnet dann die neue Instanz */
let pending: { route: TapRoute; at: number } | null = null;

function go(route: TapRoute) {
  switch (route.to) {
    case 'team-chat':
      router.push({ pathname: '/team/chat/[key]', params: { key: route.key } });
      return;
    case 'team':
      router.push(route.tab ? { pathname: '/team', params: { tab: route.tab } } : '/team');
      return;
    case 'todo':
      router.push({ pathname: '/aufgaben/[id]', params: { id: route.id } });
      return;
    case 'tester-chat':
      // navigate: ist der Tester-Chat schon offen, nicht noch einmal darüberlegen
      router.navigate(TESTER_CHAT);
      return;
    case 'order':
      router.push(route.id ? { pathname: '/auftraege/[id]', params: { id: route.id } } : '/auftraege');
  }
}

/**
 * Mitteilung angetippt/angeklickt (lokal oder Push, App offen oder per Antippen gestartet): Team-Chat
 * bzw. Team-Bereich (vorher zur richtigen Firma wechseln), Tester-Chat oder den Auftrag zum Angebot.
 */
export function NotificationTaps() {
  const { currentId, companies, switchTo } = useCompanies();
  const latest = useRef({ currentId, ids: [] as string[], switchTo });
  useEffect(() => {
    latest.current = { currentId, ids: companies?.list.map((c) => c.id) ?? [], switchTo };
  });

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (route: TapRoute) => {
      clearTimeout(timer);
      timer = setTimeout(() => go(route), OPEN_DELAY);
    };
    const open = (data: NotifyData, delayed: boolean) => {
      const { currentId: company, ids, switchTo: switchCompany } = latest.current;
      const action = resolveTap(data, { company, companies: ids });
      if (!action) return;
      if (action.switchTo || !alive) {
        pending = { route: action.route, at: Date.now() };
        if (action.switchTo) switchCompany(action.switchTo);
        return;
      }
      if (delayed) later(action.route);
      else go(action.route);
    };

    // gerade die Firma gewechselt (höchstens ein paar Sekunden her): jetzt öffnen
    if (pending && Date.now() - pending.at < 10_000) later(pending.route);
    pending = null;
    const off = onNotificationOpen((data) => open(data, false));
    // Kaltstart: Lunaxora wurde durch Antippen geöffnet
    void takeLaunchNotification().then((data) => {
      if (data) open(data, true);
    });
    return () => {
      alive = false;
      off();
      clearTimeout(timer);
    };
  }, []);

  return null;
}
