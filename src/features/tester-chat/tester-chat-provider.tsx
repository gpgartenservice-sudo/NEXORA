import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { notifyNow } from '@/features/notifications/notify-platform';
import { loadNotifyPrefs } from '@/features/notifications/notify-prefs';
import { getOpenChat } from '@/features/notifications/open-chat';
import { pushActive } from '@/features/notifications/push';
import { playSound } from '@/features/sound/ui-sound';
import { appInFront } from '@/features/team/team-hub-provider';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

import {
  chatOver,
  isFresh,
  isMissing,
  MESSAGE_FIELDS,
  NO_CHAT,
  notifyText,
  parseChatState,
  parseMessages,
  parsePeople,
  pollDelay,
  refreshOnActive,
  sameState,
  type TesterChatState,
  type TesterMessage,
  type TesterPerson,
} from './tester-chat-logic';

/**
 * Tester-Chat (Skript 20261220090000_tester_chat.sql): ein Gruppen-Chat für alle Tester und das
 * LUNAXORA-Team – unabhängig von Abo, Team und Firma. Hier: Mitgliedschaft, Ungelesene (Menü-Abzeichen),
 * live neue/gelöschte Nachrichten und – nur ohne (bestätigten) Push auf diesem Gerät – eine Mitteilung.
 * Antippen der Mitteilung öffnet den Chat über NotificationTaps (notifications/push-registrar.tsx).
 * Luna liest und schreibt hier nicht mit.
 *
 * Nachgefragt wird (pollDelay): Mitglieder alle 30 Sekunden und zurück in der App, alle anderen alle
 * 15 Minuten und zurück in der App (höchstens einmal pro Minute). Ist der Chat vorbei (read_until
 * erreicht), fragt die App nicht mehr nach und hört nicht mehr live mit. Klappt der erste Abruf nicht
 * (kein Netz), bleibt der Stand „unbekannt“ (offline) und die App versucht es nach 5 Sekunden wieder,
 * dann mit wachsender Pause – spätere Fehlschläge behalten den zuletzt bekannten Stand.
 */

/** Live aus der Datenbank: neue oder gelöschte Nachricht */
export type TesterEvent = { type: 'insert'; message: TesterMessage } | { type: 'delete'; id: string };

export type TesterChat = TesterChatState & {
  /** Erster Abruf fertig (vorher weiß die App nicht, ob man dabei ist) */
  ready: boolean;
  /** Erster Abruf hat nicht geklappt (z. B. kein Netz) – die App versucht es gleich wieder */
  offline: boolean;
  me: string;
  refresh: () => Promise<void>;
  /** Alles gelesen (Abzeichen sofort weg) */
  markRead: () => Promise<void>;
  /** Neue/gelöschte Nachricht (live): Rückgabe = abmelden */
  onEvent: (fn: (e: TesterEvent) => void) => () => void;
};

const noop = async () => {};
const OUTSIDE: TesterChat = { ...NO_CHAT, ready: false, offline: false, me: '', refresh: noop, markRead: noop, onEvent: () => () => {} };

const Ctx = createContext<TesterChat | null>(null);

// Namen sind für alle gleich („Jonas M.“) – einmal geladen, gemerkt, solange dasselbe Konto angemeldet ist
const people = new Map<string, TesterPerson>();
/** Konto, für das die gemerkten Namen gelten */
let peopleUser = '';

/** Anderes Konto (oder abgemeldet): gemerkte Namen vergessen */
function keepPeopleFor(user: string): void {
  if (peopleUser === user) return;
  people.clear();
  peopleUser = user;
}

/** Jede Live-Verbindung bekommt ein eigenes Thema – ein neues Einhängen erwischt nie die alte, die gerade geht */
let channelSeq = 0;

/** Namen (und ob LUNAXORA-Team) für diese Absender – fehlende werden nachgeladen */
export async function loadPeople(ids: string[], force = false): Promise<ReadonlyMap<string, TesterPerson>> {
  const want = [...new Set(ids.filter(Boolean))].filter((id) => force || !people.has(id));
  if (want.length) {
    const { data, error } = await supabase.rpc('tester_chat_people', { p_ids: want });
    if (error) {
      if (!isMissing(error)) console.warn('[Tester-Chat]', error);
    } else for (const p of parsePeople(data)) people.set(p.id, p);
  }
  return people;
}

export const personOf = (id: string): TesterPerson | undefined => people.get(id);

export function TesterChatProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const me = user?.id ?? '';
  const [state, setState] = useState<TesterChatState>(NO_CHAT);
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(false);
  const [over, setOver] = useState(false);
  const listeners = useRef(new Set<(e: TesterEvent) => void>());
  // zuletzt gesehene Nachricht (undefined = noch nie abgerufen → nichts nachträglich melden)
  const seenAt = useRef<string | null | undefined>(undefined);
  // Für das Nachfragen: zuletzt bekannter Stand, schon einmal eine Antwort, Fehlschläge davor, letzter Abruf
  const known = useRef<TesterChatState>(NO_CHAT);
  const answered = useRef(false);
  const failures = useRef(0);
  const lastCall = useRef(0);
  /** Abrufe eines früheren Kontos/Einhängens zählen nicht mehr */
  const generation = useRef(0);
  /** Nächsten Abruf neu planen (vom Abfrage-Takt gesetzt) */
  const replan = useRef<() => void>(() => {});

  /** Mitteilung für eine neue Nachricht – nur wenn kein Push vom Server kommt */
  const notify = useCallback(
    async (s: TesterChatState, since: string | null) => {
      // Chat offen und man schaut gerade hin: keine Mitteilung
      if (getOpenChat() === 'tester' && appInFront()) return;
      // Schalter „Tester-Chat“ / „Nachrichtentext zeigen“ (Profil → Benachrichtigungen), Standard an
      const prefs = await loadNotifyPrefs();
      if (!prefs.tester) return;
      if (await pushActive()) return;
      const { data } = await supabase
        .from('tester_messages')
        .select(MESSAGE_FIELDS)
        .neq('sender_id', me)
        .order('created_at', { ascending: false })
        .limit(1);
      const m = parseMessages(data)[0];
      // nur, wenn die neueste Nachricht anderer wirklich neu ist (nicht die eigene gerade gesendete)
      if (!m || (since && Date.parse(m.created_at) <= Date.parse(since))) return;
      const name = (await loadPeople([m.sender_id])).get(m.sender_id)?.name ?? 'Tester';
      const text = notifyText({ name, body: m.body, unread: s.unread, preview: prefs.preview });
      void notifyNow(text.title, text.body, { kind: 'tester', chat: 'tester' });
    },
    [me],
  );

  /** Ein Abruf von tester_chat_state – true = Antwort bekommen (auch „Skript fehlt“ = kein Chat) */
  const load = useCallback(async (): Promise<boolean> => {
    if (!me) return false;
    const gen = generation.current;
    lastCall.current = Date.now();
    let res: { data: unknown; error: { code?: string; message?: string } | null };
    try {
      res = await supabase.rpc('tester_chat_state');
    } catch (e) {
      res = { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
    }
    if (gen !== generation.current) return false;
    const { data, error } = res;
    if (error && !isMissing(error)) {
      console.warn('[Tester-Chat]', error);
      // noch nie eine Antwort: Stand unbekannt (nicht „nur für Tester“) – gleich noch mal versuchen;
      // sonst bleibt der zuletzt bekannte Stand
      if (!answered.current) {
        failures.current += 1;
        setOffline(true);
      }
      return false;
    }
    // Skript fehlt noch: dann gibt es den Chat einfach nicht
    const next = error ? NO_CHAT : parseChatState(data);
    known.current = next;
    answered.current = true;
    failures.current = 0;
    setState((prev) => (sameState(prev, next) ? prev : next));
    setReady(true);
    setOffline(false);
    setOver(chatOver(next, Date.now()));
    const before = seenAt.current;
    if (before === undefined || (next.lastAt ?? '') > (before ?? '')) seenAt.current = next.lastAt;
    if (isFresh(before, next)) void notify(next, before ?? null);
    return true;
  }, [me, notify]);

  const refresh = useCallback(async () => {
    await load();
    replan.current();
  }, [load]);

  const markRead = useCallback(async () => {
    setState((prev) => (prev.unread ? { ...prev, unread: 0 } : prev));
    const { error } = await supabase.rpc('tester_chat_read');
    if (error && !isMissing(error)) console.warn('[Tester-Chat]', error);
  }, []);

  const onEvent = useCallback((fn: (e: TesterEvent) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  // Abfragen: beim Start, dann im Takt von pollDelay und zurück in der App (refreshOnActive)
  useEffect(() => {
    seenAt.current = undefined;
    // anderes Konto: Namen des vorigen nicht behalten
    keepPeopleFor(me);
    if (!me) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const plan = () => {
      clearTimeout(timer);
      if (!alive) return;
      const ms = pollDelay(known.current, { known: answered.current, failures: failures.current, now: Date.now() });
      if (ms !== null) timer = setTimeout(() => void tick(), ms);
    };
    const tick = async () => {
      await load();
      plan();
    };
    replan.current = plan;
    timer = setTimeout(() => void tick(), 0);
    const onActive = () => {
      if (refreshOnActive(known.current, { known: answered.current, lastAt: lastCall.current, now: Date.now() })) void tick();
    };
    const sub = AppState.addEventListener('change', (s) => s === 'active' && onActive());
    const web = Platform.OS === 'web' && typeof window !== 'undefined';
    if (web) window.addEventListener('focus', onActive);
    return () => {
      alive = false;
      generation.current += 1;
      clearTimeout(timer);
      replan.current = () => {};
      sub.remove();
      if (web) window.removeEventListener('focus', onActive);
      known.current = NO_CHAT;
      answered.current = false;
      failures.current = 0;
      lastCall.current = 0;
      setState(NO_CHAT);
      setReady(false);
      setOffline(false);
      setOver(false);
    };
  }, [me, load]);

  // Live: neue und gelöschte Nachrichten (die Datenbank schickt neue nur an Mitglieder) – nach dem Ende nicht mehr
  const member = state.member;
  useEffect(() => {
    if (!me || !member || over) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 300);
    };
    const channel = supabase
      .channel(`tester-chat-${me}-${++channelSeq}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tester_messages' }, (payload) => {
        const m = parseMessages([payload.new])[0];
        if (!m) return;
        for (const fn of listeners.current) fn({ type: 'insert', message: m });
        if (m.sender_id !== me && getOpenChat() === 'tester' && appInFront()) playSound('tick');
        later();
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'tester_messages' }, (payload) => {
        const id = (payload.old as { id?: unknown } | null)?.id;
        if (typeof id !== 'string') return;
        for (const fn of listeners.current) fn({ type: 'delete', id });
        later();
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [me, member, over, refresh]);

  const value = useMemo<TesterChat>(
    () => ({ ...state, ready, offline, me, refresh, markRead, onEvent }),
    [state, ready, offline, me, refresh, markRead, onEvent],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Tester-Chat: außerhalb des Providers einfach „nicht dabei“ */
export function useTesterChat(): TesterChat {
  return useContext(Ctx) ?? OUTSIDE;
}
