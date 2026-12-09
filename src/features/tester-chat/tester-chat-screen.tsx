import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Clock3,
  Copy,
  CornerUpLeft,
  Lock,
  MessageCircleHeart,
  RotateCw,
  ShieldAlert,
  Trash2,
  UserX,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react-native';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type TextInputInstance,
  type TextInputKeyPressEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Screen } from '@/components/layout/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { GlassBackdrop, glassSurface } from '@/components/ui/glass';
import { Notice } from '@/components/ui/notice';
import { Colors, Spacing, accentAlpha } from '@/constants/theme';
import { AppBackdrop, useDesign, useWideBackdrop } from '@/features/design/backgrounds';
import { designActive } from '@/features/design/design-logic';
import { SIDEBAR_BREAKPOINT } from '@/features/navigation/nav-items';
import { useScreenTop } from '@/features/navigation/use-screen-top';
import { askNotifyPermissionOnce } from '@/features/notifications/notify-permission';
import { clearOpenChat, setOpenChat } from '@/features/notifications/open-chat';
import { playSound } from '@/features/sound/ui-sound';
import { GateNotice } from '@/features/team/area-gate';
import { PersonDot } from '@/features/team/chat-list';
import { dayDivider, linkParts, personColor, quoteText } from '@/features/team/staff-logic';
import { appInFront } from '@/features/team/team-hub-provider';
import { useHover } from '@/hooks/use-hover';
import { supabase } from '@/lib/supabase';
import { useProfile } from '@/providers/profile-provider';
import { clipUnits } from '@/lib/text';

import {
  chatSubtitle,
  firstUnreadId,
  gateText,
  isTooFast,
  layoutTester,
  MAX_BODY,
  mergeTester,
  MESSAGE_FIELDS,
  MESSAGE_LIMIT,
  moderationText,
  parseMessages,
  testerErrorText,
  testerName,
  writeHint,
  type ModAction,
  type TesterMessage,
  type TesterPerson,
} from './tester-chat-logic';
import { loadPeople, useTesterChat } from './tester-chat-provider';

const OPEN_ID = 'tester';
const RELOAD_EVERY = 30_000;
const INPUT_MIN = 38;
const INPUT_MAX = 140;
/** Ab so vielen Zeichen zeigt die App, wie viel noch geht */
const COUNT_FROM = MAX_BODY - 200;
const TOAST_MS = 3200;

/** Nachricht in der App: noch unterwegs oder nicht angekommen */
type Msg = TesterMessage & { state?: 'sending' | 'failed' };
type Icon = typeof Copy;
/** Knöpfe einer Nachricht; „mod“ = Moderieren aufklappen (Mac) */
type ActionKey = 'retry' | 'reply' | 'copy' | 'delete' | 'mute' | 'unmute' | 'ban' | 'mod';
type ActionItem = { key: ActionKey; icon: Icon; label: string; danger?: boolean };
/** Zitat in einer Antwort; id null = Original ist nicht (mehr) geladen */
type Quote = { id: string | null; name: string; color: string; text: string };

/** Angefangene Nachricht (Seite wechseln verliert nichts) */
let draft = '';
let tempId = 0;

const clock = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Menü → Tester-Chat: ein Chat für alle Tester und das LUNAXORA-Team (bis 30 Tage nach dem Start) */
export function TesterChatScreen() {
  const chat = useTesterChat();
  // Erster Abruf klappt nicht (kein Netz): ruhiger Hinweis statt „nur für Tester“ – die App versucht es weiter
  if (!chat.ready && chat.offline) return <Offline onRetry={() => void chat.refresh()} />;
  if (!chat.ready)
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={Colors.textMuted} />
      </View>
    );
  if (!chat.member) {
    const gate = gateText(chat, new Date());
    return <GateNotice title={gate.title} text={gate.text} />;
  }
  return <TesterChat />;
}

/** Noch keine Verbindung zum Tester-Chat (der erste Abruf hat nicht geklappt) */
function Offline({ onRetry }: { onRetry: () => void }) {
  return (
    <Screen maxWidth={560}>
      <Card>
        <View style={styles.offline}>
          <View style={styles.offlineIcon}>
            <WifiOff size={22} color={Colors.textMuted} strokeWidth={1.8} />
          </View>
          <Text style={styles.offlineTitle}>Gerade keine Verbindung</Text>
          <Text style={styles.offlineText}>Der Tester-Chat lädt, sobald du wieder online bist. Lunaxora versucht es von selbst weiter.</Text>
          <Button label="Nochmal versuchen" variant="secondary" onPress={onRetry} />
        </View>
      </Card>
    </Screen>
  );
}

function TesterChat() {
  const chat = useTesterChat();
  const { me, admin, canWrite, markRead, onEvent } = chat;
  const { profile } = useProfile();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= SIDEBAR_BREAKPOINT;
  const top = useScreenTop();
  const design = useDesign();
  const shared = useWideBackdrop();
  const pad = wide ? Spacing.xxxl : Spacing.lg;
  const scroll = useRef<ScrollViewInstance>(null);
  const input = useRef<TextInputInstance>(null);

  const [messages, setMessages] = useState<Msg[]>([]);
  const [names, setNames] = useState<ReadonlyMap<string, TesterPerson>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState(() => draft);
  const [inputHeight, setInputHeight] = useState(INPUT_MIN);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [confirmBan, setConfirmBan] = useState<string | null>(null);
  /** Kurz hervorgehoben (nach Antippen eines Zitats) */
  const [flash, setFlash] = useState<string | null>(null);
  const rowY = useRef(new Map<string, number>());
  // Beim Öffnen ungelesen: darüber die Linie „Neue Nachrichten“
  const [unreadAtOpen, setUnreadAtOpen] = useState(0);
  const unreadNow = useRef(chat.unread);
  useEffect(() => {
    unreadNow.current = chat.unread;
  });
  // Weiter oben am Lesen: nicht nach unten springen, sondern „neue Nachricht“ anbieten
  const atBottom = useRef(true);
  const scrolled = useRef(false);
  const [below, setBelow] = useState(0);
  const focused = useRef(false);
  const namesLoaded = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const showToast = useCallback((msg: string) => {
    clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const updateText = (v: string) => {
    const next = clipUnits(v, MAX_BODY);
    draft = next;
    setText(next);
  };

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('tester_messages')
      .select(MESSAGE_FIELDS)
      .order('created_at', { ascending: false })
      .limit(MESSAGE_LIMIT);
    setLoading(false);
    if (err) {
      setError(testerErrorText(err, 'Der Tester-Chat konnte nicht geladen werden.'));
      return;
    }
    const fetched = parseMessages(data).reverse();
    const ids = new Set(fetched.map((m) => m.id));
    const newest = fetched.at(-1)?.created_at ?? '';
    // Behalten: was live dazukam, während geladen wurde, und eigene, die noch unterwegs sind
    setMessages((prev) => mergeTester<Msg>(fetched, prev.filter((m) => m.state || (!ids.has(m.id) && m.created_at > newest))));
    // Namen beim ersten Laden frisch holen (jemand hat seinen Namen geändert), danach nur neue
    const map = await loadPeople(
      fetched.map((m) => m.sender_id),
      !namesLoaded.current,
    );
    namesLoaded.current = true;
    setNames(new Map(map));
  }, []);

  /** Gelesen – nur wenn man hinschaut (sonst kommt eine Mitteilung) */
  const readNow = useCallback(() => {
    if (focused.current && appInFront()) void markRead();
  }, [markRead]);

  // Erlaubnis für Mitteilungen: beim ersten Öffnen eines Chats (iPhone fragt nur einmal)
  useEffect(() => {
    void askNotifyPermissionOnce();
  }, []);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      setOpenChat(OPEN_ID);
      setUnreadAtOpen(unreadNow.current);
      void load();
      readNow();
      const t = setInterval(() => void load(), RELOAD_EVERY);
      return () => {
        focused.current = false;
        clearInterval(t);
        clearOpenChat(OPEN_ID);
      };
    }, [load, readNow]),
  );

  // Live: neue und gelöschte Nachrichten
  useEffect(
    () =>
      onEvent((e) => {
        if (e.type === 'delete') {
          setMessages((prev) => prev.filter((m) => m.id !== e.id));
          return;
        }
        const m = e.message;
        setMessages((prev) => mergeTester<Msg>(prev, [m]));
        void loadPeople([m.sender_id]).then((map) => setNames((prev) => (prev.has(m.sender_id) ? prev : new Map(map))));
        if (m.sender_id === me) return;
        readNow();
        if (!atBottom.current) setBelow((n) => n + 1);
      }),
    [onEvent, readNow, me],
  );

  // Zurück in der App (Mac-Fenster wieder vorn, Handy wieder offen): jetzt gelesen
  useEffect(() => {
    const back = () => readNow();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && back());
    const web = Platform.OS === 'web' && typeof window !== 'undefined';
    if (web) window.addEventListener('focus', back);
    return () => {
      sub.remove();
      if (web) window.removeEventListener('focus', back);
    };
  }, [readNow]);

  // Mac: direkt lostippen können
  useEffect(() => {
    if (Platform.OS !== 'web' || !wide || !canWrite) return;
    const t = setTimeout(() => input.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [wide, canWrite]);

  const deliver = async (temp: Msg) => {
    const { data, error: err } = await supabase
      .from('tester_messages')
      .insert({ body: temp.body, ...(temp.reply_to ? { reply_to: temp.reply_to } : {}) })
      .select(MESSAGE_FIELDS)
      .single();
    const real = parseMessages(data ? [data] : [])[0];
    if (err || !real) {
      setMessages((prev) => prev.map((m) => (m.id === temp.id ? { ...m, state: 'failed' } : m)));
      if (isTooFast(err)) showToast(testerErrorText(err, ''));
      else {
        setError(testerErrorText(err, 'Die Nachricht ist nicht angekommen.'));
        // vielleicht inzwischen stummgeschaltet oder nur noch lesbar → Hinweis statt Eingabefeld
        void chat.refresh();
      }
      return;
    }
    // Die echte Nachricht kann live schon da sein – dann nur die vorläufige entfernen
    setMessages((prev) => mergeTester<Msg>(prev.filter((m) => m.id !== temp.id), [real]));
    void markRead();
  };

  const send = () => {
    const body = text.trim();
    if (!body || !canWrite) return;
    const temp: Msg = {
      id: `tmp-${++tempId}`,
      sender_id: me,
      body,
      reply_to: replyTo && !replyTo.state ? replyTo.id : null,
      created_at: new Date().toISOString(),
      state: 'sending',
    };
    playSound('tick');
    setError(null);
    setReplyTo(null);
    updateText('');
    setInputHeight(INPUT_MIN);
    atBottom.current = true;
    setMessages((prev) => [...prev, temp]);
    void deliver(temp);
  };

  const retry = (m: Msg) => {
    setSelected(null);
    setError(null);
    const again: Msg = { ...m, state: 'sending' };
    setMessages((prev) => prev.map((x) => (x.id === m.id ? again : x)));
    void deliver(again);
  };

  const remove = async (m: Msg) => {
    setSelected(null);
    if (replyTo?.id === m.id) setReplyTo(null);
    setMessages((prev) => prev.filter((x) => x.id !== m.id));
    if (m.state) return; // nie angekommen: nur hier weg
    const { data, error: err } = await supabase.rpc('tester_chat_delete', { p_id: m.id });
    if (err || data === false) {
      setMessages((prev) => mergeTester<Msg>(prev, [m]));
      showToast(testerErrorText(err, 'Die Nachricht konnte nicht gelöscht werden.'));
    }
  };

  const moderate = async (m: Msg, action: ModAction) => {
    setSelected(null);
    setConfirmBan(null);
    const { error: err } = await supabase.rpc('tester_chat_moderate', { p_user: m.sender_id, p_action: action, p_minutes: 1440 });
    if (err) {
      showToast(testerErrorText(err, 'Das hat nicht geklappt.'));
      return;
    }
    playSound('check');
    showToast(moderationText(action, nameOf(m.sender_id)));
  };

  const copy = async (m: Msg) => {
    setSelected(null);
    await Clipboard.setStringAsync(m.body);
    setCopied(m.id);
    setTimeout(() => setCopied((c) => (c === m.id ? null : c)), 1400);
  };

  const startReply = (m: Msg) => {
    setSelected(null);
    setReplyTo(m);
    setTimeout(() => input.current?.focus(), 30);
  };

  const toggleSelect = (id: string) => {
    setConfirmBan(null);
    setSelected((s) => (s === id ? null : id));
  };

  /** Zitat angetippt: zur Original-Nachricht springen und sie kurz hervorheben */
  const showOriginal = (id: string) => {
    const y = rowY.current.get(id);
    if (y === undefined) return;
    atBottom.current = false;
    scroll.current?.scrollTo({ y: Math.max(0, y - 80), animated: true });
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600);
  };

  const onKeyPress = (e: TextInputKeyPressEvent) => {
    const ev = e.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
    if (Platform.OS !== 'web') return;
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      e.preventDefault();
      send();
    } else if (ev.key === 'Escape' && replyTo) setReplyTo(null);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    atBottom.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 120;
    if (atBottom.current && below) setBelow(0);
  };
  const toEnd = () => {
    setBelow(0);
    atBottom.current = true;
    scroll.current?.scrollToEnd({ animated: true });
  };

  const nameOf = (id: string) => (id === me ? 'Du' : (names.get(id)?.name ?? 'Tester'));
  const isTeam = (id: string) => !!names.get(id)?.admin;

  const now = new Date();
  const layout = useMemo(() => layoutTester(messages), [messages]);
  const firstUnread = useMemo(() => firstUnreadId(messages, unreadAtOpen, me), [messages, unreadAtOpen, me]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const quoteOf = (m: Msg): Quote | null => {
    if (!m.reply_to) return null;
    const o = byId.get(m.reply_to);
    if (!o) return { id: null, name: '', color: Colors.textFaint, text: 'Ältere Nachricht' };
    return {
      id: o.id,
      name: nameOf(o.sender_id),
      color: o.sender_id === me ? Colors.accent : personColor(o.sender_id),
      text: quoteText(o.body),
    };
  };

  /** Knöpfe einer Nachricht: für alle (Antworten, Kopieren, Löschen) und fürs LUNAXORA-Team (Moderieren) */
  const actionsOf = (m: Msg, mine: boolean): { basic: ActionItem[]; mod: ActionItem[] } => {
    const basic: ActionItem[] = [];
    if (m.state === 'failed') basic.push({ key: 'retry', icon: RotateCw, label: 'Nochmal senden' });
    if (!m.state) {
      basic.push({ key: 'reply', icon: CornerUpLeft, label: 'Antworten' });
      basic.push({ key: 'copy', icon: copied === m.id ? Check : Copy, label: copied === m.id ? 'Kopiert' : 'Kopieren' });
    }
    if (mine || admin)
      basic.push({ key: 'delete', icon: Trash2, label: m.state ? 'Verwerfen' : mine ? 'Löschen' : 'Nachricht löschen', danger: true });
    const mod: ActionItem[] = [];
    if (admin && !mine && !m.state && !isTeam(m.sender_id)) {
      mod.push({ key: 'mute', icon: VolumeX, label: '24 h stummschalten' });
      mod.push({ key: 'unmute', icon: Volume2, label: 'Stummschaltung aufheben' });
      mod.push({
        key: 'ban',
        icon: UserX,
        label: confirmBan === m.id ? `${nameOf(m.sender_id)} wirklich entfernen?` : 'Aus dem Chat entfernen',
        danger: true,
      });
    }
    return { basic, mod };
  };

  const runAction = (m: Msg, key: ActionKey) => {
    switch (key) {
      case 'retry':
        return retry(m);
      case 'reply':
        return startReply(m);
      case 'copy':
        return void copy(m);
      case 'delete':
        return void remove(m);
      case 'mute':
      case 'unmute':
        return void moderate(m, key);
      case 'ban':
        // erst nachfragen, beim zweiten Tippen entfernen
        if (confirmBan === m.id) return void moderate(m, 'ban');
        return setConfirmBan(m.id);
      case 'mod':
        return toggleSelect(m.id);
    }
  };

  const hint = writeHint(chat, now);
  const canSend = canWrite && !!text.trim();
  const myName = testerName(profile?.display_name);
  const replyColor = replyTo ? (replyTo.sender_id === me ? Colors.accent : personColor(replyTo.sender_id)) : Colors.accent;

  return (
    <KeyboardAvoidingView style={[styles.root, shared && styles.clear]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {designActive(design) && !shared && <AppBackdrop />}
      <View style={[styles.head, { paddingTop: top - Spacing.md, paddingHorizontal: pad }]}>
        <View style={[styles.inner, styles.headRow]}>
          <ChatIcon size={40} />
          <View style={styles.headTexts}>
            <Text style={styles.title} numberOfLines={1}>
              Tester-Chat
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {chatSubtitle(chat, now)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.scrollWrap}>
        <ScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={{ paddingTop: Spacing.md, paddingBottom: Spacing.lg }}
          keyboardDismissMode="interactive"
          onScroll={onScroll}
          scrollEventThrottle={64}
          onContentSizeChange={() => {
            // Erstes Laden: ohne Animation ans Ende; danach nur, wenn man ohnehin unten ist
            if (!scrolled.current) {
              scroll.current?.scrollToEnd({ animated: false });
              if (messages.length) scrolled.current = true;
            } else if (atBottom.current) scroll.current?.scrollToEnd({ animated: true });
          }}>
          <View style={[styles.inner, { paddingHorizontal: pad }]}>
            <View style={[styles.intro, glassSurface]}>
              <GlassBackdrop radius={16} />
              <Text style={styles.introText}>
                Hier schreiben alle Tester und das LUNAXORA-Team. Andere sehen von dir nur Vorname und den ersten Buchstaben deines
                Nachnamens – bei dir: <Text style={styles.introName}>{myName}</Text>.
              </Text>
              <Text style={styles.introRules}>Bitte freundlich bleiben, keine Werbung und keine privaten Daten wie Adresse, Telefonnummer oder Passwörter.</Text>
              {admin && (
                <Text style={styles.introAdmin}>
                  {Platform.OS === 'web'
                    ? 'Du gehörst zum LUNAXORA-Team: Fahr mit der Maus über eine Nachricht, um sie zu löschen oder jemanden stummzuschalten.'
                    : 'Du gehörst zum LUNAXORA-Team: Halte eine Nachricht gedrückt, um sie zu löschen oder jemanden stummzuschalten.'}
                </Text>
              )}
            </View>
            {!loading && messages.length === 0 && (
              <View style={styles.empty}>
                <ChatIcon size={56} />
                <Text style={styles.emptyTitle}>Noch keine Nachrichten</Text>
                <Text style={styles.emptyText}>Sag Hallo und erzähl, was dir beim Testen auffällt – Lob, Fehler, Ideen.</Text>
              </View>
            )}
            {messages.map((m, i) => {
              const l = layout[i];
              const mine = m.sender_id === me;
              const { basic, mod } = actionsOf(m, mine);
              return (
                <Fragment key={m.id}>
                  {l.newDay && (
                    <View style={styles.dayWrap}>
                      <Text style={styles.day}>{dayDivider(m.created_at, now)}</Text>
                    </View>
                  )}
                  {m.id === firstUnread && (
                    <View style={styles.unreadLine}>
                      <View style={styles.unreadRule} />
                      <Text style={styles.unreadText}>Neue Nachrichten</Text>
                      <View style={styles.unreadRule} />
                    </View>
                  )}
                  <Bubble
                    m={m}
                    mine={mine}
                    first={l.first || m.id === firstUnread}
                    last={l.last}
                    sender={mine ? null : nameOf(m.sender_id)}
                    senderColor={personColor(m.sender_id)}
                    senderTeam={!mine && isTeam(m.sender_id)}
                    quote={quoteOf(m)}
                    flash={flash === m.id}
                    selected={selected === m.id}
                    basic={basic}
                    mod={mod}
                    onAction={(key) => runAction(m, key)}
                    onLayoutY={(y) => rowY.current.set(m.id, y)}
                    onSelect={() => toggleSelect(m.id)}
                    onQuote={showOriginal}
                    onRetry={m.state === 'failed' ? () => retry(m) : undefined}
                  />
                </Fragment>
              );
            })}
          </View>
        </ScrollView>
        {!!toast && (
          <View style={styles.toast} accessibilityLiveRegion="polite" accessibilityRole="alert" pointerEvents="none">
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        )}
        {below > 0 && (
          <Pressable onPress={toEnd} style={styles.below} accessibilityRole="button" accessibilityLabel="Zu den neuen Nachrichten">
            <ArrowDown size={15} color={Colors.onAccent} strokeWidth={2.6} />
            <Text style={styles.belowText}>{below === 1 ? 'Neue Nachricht' : `${below} neue Nachrichten`}</Text>
          </Pressable>
        )}
      </View>

      <View style={[styles.composerWrap, { paddingHorizontal: pad, paddingBottom: Spacing.md + (wide ? 0 : insets.bottom) }]}>
        {!!error && <Notice tone="error">{error}</Notice>}
        {hint ? (
          <View style={styles.locked} accessibilityRole="text">
            <Lock size={16} color={Colors.textMuted} strokeWidth={2} />
            <Text style={styles.lockedText}>{hint}</Text>
          </View>
        ) : (
          <>
            {replyTo && (
              <View style={[styles.replyBar, { borderLeftColor: replyColor }]}>
                <CornerUpLeft size={15} color={replyColor} strokeWidth={2.2} />
                <View style={styles.replyTexts}>
                  <Text style={[styles.replyName, { color: replyColor }]} numberOfLines={1}>
                    {replyTo.sender_id === me ? 'Antwort auf deine Nachricht' : `Antwort an ${nameOf(replyTo.sender_id)}`}
                  </Text>
                  <Text style={styles.replyText} numberOfLines={1}>
                    {quoteText(replyTo.body)}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setReplyTo(null)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Antwort abbrechen"
                  style={styles.replyClose}>
                  <X size={16} color={Colors.textMuted} />
                </Pressable>
              </View>
            )}
            <View style={[styles.composer, glassSurface]}>
              <GlassBackdrop radius={22} />
              <TextInput
                ref={input}
                value={text}
                onChangeText={updateText}
                placeholder="Nachricht an alle Tester"
                placeholderTextColor={Colors.textFaint}
                multiline
                maxLength={MAX_BODY}
                onKeyPress={onKeyPress}
                onContentSizeChange={(e) =>
                  setInputHeight(Math.min(INPUT_MAX, Math.max(INPUT_MIN, Math.ceil(e.nativeEvent.contentSize.height))))
                }
                accessibilityLabel="Nachricht"
                // Im Web wächst das Feld nicht von selbst mit – dort die Höhe vorgeben
                style={[styles.input, Platform.OS === 'web' && { height: inputHeight }]}
                selectionColor={Colors.text}
              />
              <Pressable
                onPress={send}
                disabled={!canSend}
                accessibilityRole="button"
                accessibilityLabel="Senden"
                style={[styles.send, !canSend && styles.sendOff]}>
                <ArrowUp size={18} color={Colors.onAccent} strokeWidth={2.6} />
              </Pressable>
            </View>
            {text.length >= COUNT_FROM && (
              <Text style={[styles.foot, text.length >= MAX_BODY && styles.footFull]}>
                {text.length} / {MAX_BODY} Zeichen
              </Text>
            )}
            {Platform.OS === 'web' && wide && text.length < COUNT_FROM && (
              <Text style={styles.foot}>
                {replyTo ? 'Enter zum Senden · Esc bricht die Antwort ab' : 'Enter zum Senden · Shift + Enter für eine neue Zeile'}
              </Text>
            )}
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

/** Bild des Tester-Chats (wie das Gruppenbild im Team-Chat) */
function ChatIcon({ size }: { size: number }) {
  return (
    <View style={[styles.chatIcon, { width: size, height: size, borderRadius: size / 2 }]}>
      <MessageCircleHeart size={size * 0.47} color={Colors.text} strokeWidth={1.9} />
    </View>
  );
}

type BubbleProps = {
  m: Msg;
  mine: boolean;
  first: boolean;
  last: boolean;
  /** Name über dem Block (nur andere) – null: eigene Nachricht */
  sender: string | null;
  senderColor: string;
  /** Absender gehört zum LUNAXORA-Team */
  senderTeam: boolean;
  quote: Quote | null;
  flash: boolean;
  selected: boolean;
  basic: ActionItem[];
  mod: ActionItem[];
  onAction: (key: ActionKey) => void;
  onLayoutY: (y: number) => void;
  onSelect: () => void;
  onQuote: (id: string) => void;
  onRetry?: () => void;
};

/** Eine Nachricht: Blase mit Text und Uhrzeit; Knöpfe beim Drüberfahren (Mac) bzw. Gedrückthalten */
function Bubble({
  m,
  mine,
  first,
  last,
  sender,
  senderColor,
  senderTeam,
  quote,
  flash,
  selected,
  basic,
  mod,
  onAction,
  onLayoutY,
  onSelect,
  onQuote,
  onRetry,
}: BubbleProps) {
  const [hovered, setHovered] = useState(false);
  const web = Platform.OS === 'web';
  const failed = m.state === 'failed';
  const parts = useMemo(() => linkParts(m.body), [m.body]);
  const showHover = web && (hovered || selected);

  // Mac: kleine Knöpfe neben der Blase; Moderieren klappt darunter auf
  const hoverRow = web ? (
    <View style={[styles.actions, !showHover && styles.actionsHidden]} pointerEvents={showHover ? 'auto' : 'none'}>
      {basic.map((a) => (
        <Action key={a.key} item={a} onPress={() => onAction(a.key)} />
      ))}
      {mod.length > 0 && <Action item={{ key: 'mod', icon: ShieldAlert, label: 'Moderieren' }} onPress={() => onAction('mod')} />}
    </View>
  ) : null;
  // Handy: alles beschriftet unter der Blase
  const panelItems = selected ? (web ? mod : [...basic, ...mod]) : [];

  const pointer = web
    ? {
        onPointerEnter: (e: { nativeEvent: { pointerType?: string } }) => {
          if (e.nativeEvent.pointerType !== 'touch') setHovered(true);
        },
        onPointerLeave: () => setHovered(false),
      }
    : {};

  return (
    // Abstand als Innenabstand: zwischen zwei Nachrichten keine Lücke, in der die Knöpfe kurz verschwinden
    <View
      {...pointer}
      onLayout={(e) => onLayoutY(e.nativeEvent.layout.y)}
      style={[styles.row, mine ? styles.rowMine : styles.rowOther, { paddingTop: first ? 10 : 2 }]}>
      <View style={styles.line}>
        {sender !== null && <View style={styles.avatarCol}>{last && <PersonDot name={sender} size={28} color={senderColor} />}</View>}
        {mine && hoverRow}
        <View style={[styles.bubbleCol, mine ? styles.colMine : styles.colOther]}>
          {sender !== null && first && (
            <View style={styles.senderRow}>
              <Text style={[styles.sender, { color: senderColor }]} numberOfLines={1}>
                {sender}
              </Text>
              {senderTeam && (
                <View style={styles.teamBadge}>
                  <Text style={styles.teamBadgeText}>LUNAXORA-Team</Text>
                </View>
              )}
            </View>
          )}
          <Pressable
            onLongPress={onSelect}
            onPress={failed ? onRetry : selected ? onSelect : undefined}
            delayLongPress={300}
            accessibilityHint={web ? undefined : 'Gedrückt halten für Antworten, Kopieren und mehr'}
            style={[
              styles.bubble,
              mine ? styles.bubbleMine : styles.bubbleOther,
              mine ? { borderTopRightRadius: first ? 18 : 6 } : { borderTopLeftRadius: first ? 18 : 6 },
              m.state === 'sending' && styles.bubbleSending,
              failed && styles.bubbleFailed,
              flash && styles.bubbleFlash,
            ]}>
            {quote && (
              <Pressable
                onPress={quote.id ? () => onQuote(quote.id as string) : undefined}
                disabled={!quote.id}
                accessibilityRole={quote.id ? 'button' : undefined}
                accessibilityLabel={`Antwort auf ${quote.name || 'eine ältere Nachricht'}: ${quote.text}`}
                style={[styles.quote, { borderLeftColor: quote.color }]}>
                {!!quote.name && (
                  <Text style={[styles.quoteName, { color: quote.color }]} numberOfLines={1}>
                    {quote.name}
                  </Text>
                )}
                <Text style={[styles.quoteText, !quote.id && styles.quoteGone]} numberOfLines={2}>
                  {quote.text}
                </Text>
              </Pressable>
            )}
            <Text style={styles.body} selectable={web}>
              {parts.map((p, i) =>
                p.url ? (
                  <Text key={i} style={styles.link} onPress={() => void Linking.openURL(p.url as string)} accessibilityRole="link">
                    {p.text}
                  </Text>
                ) : (
                  <Fragment key={i}>{p.text}</Fragment>
                ),
              )}
            </Text>
            <View style={styles.meta}>
              {m.state === 'sending' && <Clock3 size={11} color={Colors.textFaint} />}
              {failed ? (
                <>
                  <AlertCircle size={12} color={Colors.danger} />
                  <Text style={styles.failedText}>Nicht gesendet – antippen zum Wiederholen</Text>
                </>
              ) : (
                <Text style={styles.time}>{clock(m.created_at)}</Text>
              )}
            </View>
          </Pressable>
          {panelItems.length > 0 && (
            <View style={[styles.panel, mine ? styles.panelMine : styles.panelOther]}>
              {panelItems.map((a) => (
                <Action key={a.key} item={a} labeled onPress={() => onAction(a.key)} />
              ))}
            </View>
          )}
        </View>
        {!mine && hoverRow}
      </View>
    </View>
  );
}

function Action({ item, onPress, labeled = false }: { item: ActionItem; onPress: () => void; labeled?: boolean }) {
  const { hovered, hoverProps } = useHover();
  const Icon = item.icon;
  const color = item.danger ? Colors.danger : hovered ? Colors.text : Colors.textMuted;
  return (
    <Pressable
      onPress={onPress}
      {...hoverProps}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      style={[styles.action, hovered && styles.actionHover, labeled && styles.actionLabeled]}>
      <Icon size={14} color={color} strokeWidth={2} />
      {labeled && <Text style={[styles.actionText, { color }]}>{item.label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  clear: { backgroundColor: 'transparent' },

  offline: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.lg },
  offlineIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: Colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineTitle: { color: Colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  offlineText: { color: Colors.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 420 },

  head: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border, paddingBottom: Spacing.md },
  inner: { width: '100%', maxWidth: 860, alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  headTexts: { flex: 1, gap: 2 },
  title: { color: Colors.text, fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
  subtitle: { color: Colors.textMuted, fontSize: 13.5 },
  chatIcon: { backgroundColor: Colors.accentSoft, borderWidth: 1, borderColor: accentAlpha(0.35), alignItems: 'center', justifyContent: 'center' },

  scrollWrap: { flex: 1 },
  scroll: { flex: 1 },
  intro: {
    gap: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    marginBottom: Spacing.sm,
  },
  introText: { color: Colors.text, fontSize: 14, lineHeight: 20 },
  introName: { fontWeight: '700' },
  introRules: { color: Colors.textMuted, fontSize: 13, lineHeight: 18 },
  introAdmin: { color: Colors.accent, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  empty: { alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.xxl, paddingHorizontal: Spacing.xl },
  emptyTitle: { color: Colors.text, fontSize: 17, fontWeight: '700', marginTop: Spacing.sm },
  emptyText: { color: Colors.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 380 },
  dayWrap: { alignItems: 'center', marginTop: Spacing.lg, marginBottom: Spacing.xs },
  day: {
    color: Colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  unreadLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.md },
  unreadRule: { flex: 1, height: 1, backgroundColor: accentAlpha(0.35) },
  unreadText: { color: Colors.accent, fontSize: 12, fontWeight: '700' },

  row: { flexDirection: 'row', alignSelf: 'stretch' },
  rowMine: { justifyContent: 'flex-end' },
  rowOther: { justifyContent: 'flex-start' },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, maxWidth: '86%' },
  avatarCol: { width: 28 },
  bubbleCol: { flexShrink: 1, gap: 3 },
  colMine: { alignItems: 'flex-end' },
  colOther: { alignItems: 'flex-start' },
  senderRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: Spacing.sm, flexShrink: 1 },
  sender: { color: Colors.textMuted, fontSize: 12, fontWeight: '700', flexShrink: 1 },
  teamBadge: {
    borderRadius: 6,
    borderWidth: 1,
    borderColor: accentAlpha(0.45),
    backgroundColor: accentAlpha(0.12),
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  teamBadgeText: { color: Colors.accent, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.3 },
  bubble: { borderRadius: 18, paddingHorizontal: 13, paddingTop: 8, paddingBottom: 6, gap: 1 },
  bubbleMine: { backgroundColor: accentAlpha(0.16), borderWidth: 1, borderColor: accentAlpha(0.32), borderBottomRightRadius: 6 },
  bubbleOther: { backgroundColor: Colors.surfaceRaised, borderWidth: 1, borderColor: Colors.border, borderBottomLeftRadius: 6 },
  bubbleSending: { opacity: 0.6 },
  bubbleFailed: { borderColor: 'rgba(255,107,107,0.6)', backgroundColor: 'rgba(255,107,107,0.08)' },
  bubbleFlash: { borderColor: Colors.accent, backgroundColor: accentAlpha(0.26) },
  quote: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    marginTop: 1,
    marginBottom: 5,
    backgroundColor: 'rgba(0,0,0,0.22)',
    gap: 1,
  },
  quoteName: { fontSize: 12, fontWeight: '700' },
  quoteText: { color: Colors.textMuted, fontSize: 13, lineHeight: 17 },
  quoteGone: { fontStyle: 'italic' },
  body: { color: Colors.text, fontSize: 15, lineHeight: 21 },
  link: { color: Colors.accent, textDecorationLine: 'underline' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end' },
  time: { color: Colors.textFaint, fontSize: 11 },
  failedText: { color: Colors.danger, fontSize: 11.5, fontWeight: '600' },

  actions: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'center' },
  actionsHidden: { opacity: 0 },
  panel: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  panelMine: { justifyContent: 'flex-end' },
  panelOther: { justifyContent: 'flex-start' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5, padding: 6, borderRadius: 8 },
  actionHover: { backgroundColor: 'rgba(255,255,255,0.08)' },
  actionLabeled: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(255,255,255,0.06)' },
  actionText: { fontSize: 13, fontWeight: '600' },

  toast: {
    position: 'absolute',
    top: Spacing.md,
    alignSelf: 'center',
    maxWidth: 440,
    marginHorizontal: Spacing.lg,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderFocus,
    backgroundColor: Colors.surfaceRaised,
    boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
  },
  toastText: { color: Colors.text, fontSize: 13.5, lineHeight: 19, fontWeight: '600', textAlign: 'center' },
  below: {
    position: 'absolute',
    bottom: Spacing.md,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: Colors.accent,
  },
  belowText: { color: Colors.onAccent, fontSize: 13, fontWeight: '700' },

  composerWrap: { width: '100%', maxWidth: 860 + 2 * Spacing.xxxl, alignSelf: 'center', gap: 6, paddingTop: Spacing.sm },
  locked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  lockedText: { flex: 1, color: Colors.textMuted, fontSize: 13.5, lineHeight: 19 },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderLeftWidth: 3,
    borderRadius: 12,
    paddingLeft: Spacing.md,
    paddingRight: 6,
    paddingVertical: 7,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  replyTexts: { flex: 1, minWidth: 0, gap: 1 },
  replyName: { fontSize: 12.5, fontWeight: '700' },
  replyText: { color: Colors.textMuted, fontSize: 13 },
  replyClose: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Colors.borderFocus,
    paddingLeft: Spacing.lg,
    paddingRight: 6,
    paddingVertical: 6,
  },
  input: { flex: 1, minHeight: INPUT_MIN, maxHeight: INPUT_MAX, color: Colors.text, fontSize: 15.5, paddingVertical: 9 },
  send: { width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.35 },
  foot: { color: Colors.textFaint, fontSize: 11.5, textAlign: 'center' },
  footFull: { color: Colors.danger },
});
