import { Check, ChevronDown } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type TextInputInstance } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { TextField } from '@/components/auth/text-field';
import { Colors, Radius, Spacing } from '@/constants/theme';

import { legalFormInfo, searchLegalForms, type LegalForm } from './options';

type Props = {
  value: LegalForm | null;
  onChange: (key: LegalForm) => void;
  label?: string;
  /** Liste beim ersten Anzeigen gleich offen (z. B. im Onboarding) */
  autoOpen?: boolean;
  hint?: string;
};

/**
 * Rechtsform als Eingabefeld: Beim Tippen klappt eine Liste mit passenden Rechtsformen auf
 * (alle, die es in Deutschland gibt). Gespeichert wird nur eine Rechtsform aus der Liste.
 * Die Liste steht unter dem Feld im Fluss der Seite – so wird sie nie von einer Karte abgeschnitten.
 */
export function LegalFormInput({ value, onChange, label = 'Rechtsform', autoOpen = false, hint }: Props) {
  const selected = value ? legalFormInfo(value) : null;
  const [text, setText] = useState(selected?.title ?? '');
  const [open, setOpen] = useState(autoOpen);
  const input = useRef<TextInputInstance>(null);
  // Tipp auf einen Vorschlag: Das Feld verliert dabei den Fokus – die Liste darf dann nicht zugehen
  const choosing = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Rechtsform von außen geändert (z. B. aus dem Profil übernommen): Text nachziehen
  const [shownFor, setShownFor] = useState(value);
  if (shownFor !== value) {
    setShownFor(value);
    setText(value ? legalFormInfo(value).title : '');
  }
  // Was beim Verlassen des Felds wieder angezeigt wird – immer die zuletzt gewählte Rechtsform
  const restore = useRef(value);
  useEffect(() => {
    restore.current = value;
  }, [value]);
  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  // Steht genau die gewählte Rechtsform im Feld, zeigt die Liste alle (zum Umentscheiden)
  const query = selected && text === selected.title ? '' : text;
  const matches = searchLegalForms(query);

  const choose = (key: LegalForm) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    choosing.current = false;
    restore.current = key;
    onChange(key);
    setText(legalFormInfo(key).title);
    setOpen(false);
    input.current?.blur();
  };

  const onBlur = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      if (choosing.current) return;
      setOpen(false);
      // nichts gewählt: wieder die gespeicherte Rechtsform anzeigen
      const key = restore.current;
      setText(key ? legalFormInfo(key).title : '');
    }, 220);
  };

  return (
    <View style={styles.wrap}>
      <TextField
        ref={input}
        label={label}
        value={text}
        placeholder="Tippen, z. B. GmbH, Einzelunternehmen, OHG …"
        hint={hint}
        autoCorrect={false}
        autoCapitalize="none"
        onChangeText={(v) => {
          setText(v);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={onBlur}
        onSubmitEditing={() => {
          if (matches[0]) choose(matches[0].key);
        }}
        accessibilityHint="Beim Tippen erscheinen passende Rechtsformen"
        trailing={
          <Pressable
            onPress={() => {
              if (open) {
                setOpen(false);
                input.current?.blur();
              } else {
                setOpen(true);
                input.current?.focus();
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={open ? 'Liste schließen' : 'Alle Rechtsformen zeigen'}
            hitSlop={10}
            style={styles.chevron}>
            <ChevronDown size={18} color={Colors.textMuted} style={open ? styles.chevronOpen : undefined} />
          </Pressable>
        }
      />
      {open && (
        <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)} style={styles.menu}>
          {matches.length === 0 ? (
            <Text style={styles.empty}>Keine Rechtsform gefunden – probier z. B. „GmbH“, „Verein“ oder „Kaufmann“.</Text>
          ) : (
            <ScrollView
              style={styles.list}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              accessibilityRole="list">
              {matches.map((f) => {
                const active = f.key === value;
                return (
                  <Pressable
                    key={f.key}
                    onPressIn={() => {
                      choosing.current = true;
                    }}
                    onPress={() => choose(f.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${f.title}: ${f.description}`}
                    style={({ pressed, hovered }) => [
                      styles.item,
                      (pressed || hovered) && styles.itemHover,
                      active && styles.itemActive,
                    ]}>
                    <Text style={styles.emoji}>{f.emoji}</Text>
                    <View style={styles.texts}>
                      <Text style={styles.title} numberOfLines={1}>
                        {f.title}
                      </Text>
                      <Text style={styles.description} numberOfLines={2}>
                        {f.description}
                      </Text>
                    </View>
                    {active && <Check size={16} color={Colors.accent} />}
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  chevron: { paddingHorizontal: Spacing.sm, alignSelf: 'stretch', justifyContent: 'center' },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  menu: {
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceRaised,
    overflow: 'hidden',
    boxShadow: '0 12px 32px rgba(0,0,0,0.35)',
  },
  list: { maxHeight: 300 },
  item: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md, paddingVertical: 9 },
  itemHover: { backgroundColor: 'rgba(255,255,255,0.05)' },
  itemActive: { backgroundColor: 'rgba(255,255,255,0.07)' },
  emoji: { fontSize: 18, width: 24, textAlign: 'center' },
  texts: { flex: 1, gap: 1 },
  title: { color: Colors.text, fontSize: 14.5, fontWeight: '600' },
  description: { color: Colors.textMuted, fontSize: 12.5, lineHeight: 17 },
  empty: { color: Colors.textMuted, fontSize: 13.5, padding: Spacing.md },
});
