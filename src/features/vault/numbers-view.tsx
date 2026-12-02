import { AlertTriangle, Check, Copy, Hash, Pencil } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { TextField } from '@/components/auth/text-field';
import { Reveal } from '@/components/motion/reveal';
import { ActionChip } from '@/components/ui/action-chip';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDelete } from '@/components/ui/confirm-delete';
import { Notice } from '@/components/ui/notice';
import { Colors, Spacing, accentAlpha } from '@/constants/theme';
import { copyText } from '@/features/social/copy-text';
import { playSound } from '@/features/sound/ui-sound';

import type { useNumbers } from './numbers-api';
import {
  MAX_NUMBERS,
  MAX_NUMBER_NOTE,
  MAX_NUMBER_TITLE,
  MAX_NUMBER_VALUE,
  NUMBER_SUGGESTIONS,
  emptyNumber,
  filterNumbers,
  type BusinessNumber,
  type NumberMeta,
} from './numbers-logic';
import { secretWarning } from './vault-logic';

/** Welches Formular offen ist: neue Nummer (optional mit Bezeichnung) oder eine bearbeiten */
export type NumberFormState = { kind: 'new'; title?: string } | { kind: 'edit'; id: string } | null;

type Message = { tone: 'success' | 'error'; text: string } | null;

/**
 * Dokumente -> Nummern: Steuernummer, USt-IdNr., Kundennummern bei Lieferanten, Versicherungs-
 * und Vertragsnummern – anlegen, bearbeiten, löschen und mit einem Klick kopieren.
 */
export function NumbersView({
  store,
  form,
  setForm,
}: {
  store: ReturnType<typeof useNumbers>;
  form: NumberFormState;
  setForm: (f: NumberFormState) => void;
}) {
  const { numbers, loading } = store;
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<Message>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const shown = useMemo(() => filterNumbers(numbers, query), [numbers, query]);
  const full = numbers.length >= MAX_NUMBERS;

  const open = (f: NumberFormState) => {
    setMessage(null);
    setForm(f);
  };

  const copy = async (n: BusinessNumber) => {
    if (await copyText(n.value)) {
      setMessage((m) => (m?.tone === 'error' ? null : m));
      setCopied(n.id);
      setTimeout(() => setCopied((c) => (c === n.id ? null : c)), 2000);
    } else {
      setMessage({ tone: 'error', text: 'Kopieren ging nicht – bitte die Nummer markieren und von Hand kopieren.' });
    }
  };

  const saveNew = async (meta: NumberMeta) => {
    const r = await store.add(meta);
    if (r.error) return r.error;
    playSound('check');
    setForm(null);
    setMessage({ tone: 'success', text: `„${r.data?.title}“ ist gespeichert.` });
    return null;
  };

  return (
    <>
      {!!message && <Notice tone={message.tone}>{message.text}</Notice>}
      {!!store.error && <Notice tone="error">{store.error}</Notice>}
      {full && form?.kind !== 'new' && (
        <Notice>Ihr habt {MAX_NUMBERS} Nummern gespeichert – mehr geht nicht. Lösch alte, um Platz zu machen.</Notice>
      )}

      {form?.kind === 'new' && (
        <Reveal>
          <NumberForm
            title="Neue Nummer"
            initial={{ ...emptyNumber(), title: form.title ?? '' }}
            suggestions
            onSave={saveNew}
            onCancel={() => setForm(null)}
          />
        </Reveal>
      )}

      {loading ? (
        <ActivityIndicator color={Colors.accent} style={styles.loading} />
      ) : numbers.length === 0 ? (
        !form && !store.error && <EmptyState onAdd={(title) => open({ kind: 'new', title })} />
      ) : (
        <>
          {numbers.length > 8 && (
            <TextField label="Suchen" value={query} onChangeText={setQuery} placeholder="Bezeichnung, Nummer oder Notiz" autoCorrect={false} />
          )}
          {shown.length === 0 && <Text style={styles.empty}>Nichts gefunden.</Text>}
          {shown.length > 0 && (
            <Reveal delay={100}>
              <Card style={styles.list}>
                {shown.map((n, i) =>
                  form?.kind === 'edit' && form.id === n.id ? (
                    <NumberForm
                      key={n.id}
                      title="Nummer bearbeiten"
                      initial={{ title: n.title, value: n.value, note: n.note }}
                      saved={n}
                      onSave={async (meta) => {
                        const r = await store.update(n.id, meta);
                        if (r.error) return r.error;
                        playSound('check');
                        setForm(null);
                        return null;
                      }}
                      onDelete={async () => {
                        const r = await store.remove(n.id);
                        if (r.error) return setMessage({ tone: 'error', text: r.error });
                        setForm(null);
                        setMessage({ tone: 'success', text: `„${n.title}“ ist gelöscht.` });
                      }}
                      onCancel={() => setForm(null)}
                      embedded
                    />
                  ) : (
                    <NumberRow
                      key={n.id}
                      item={n}
                      first={i === 0}
                      copied={copied === n.id}
                      onCopy={() => void copy(n)}
                      onEdit={() => open({ kind: 'edit', id: n.id })}
                    />
                  ),
                )}
              </Card>
            </Reveal>
          )}
        </>
      )}
    </>
  );
}

/** Noch keine Nummer: kurz erklären, Vorschläge mit einem Klick übernehmen */
function EmptyState({ onAdd }: { onAdd: (title?: string) => void }) {
  return (
    <Reveal delay={100}>
      <Card>
        <View style={styles.emptyHead}>
          <View style={styles.bigIcon}>
            <Hash size={24} color={Colors.accent} strokeWidth={1.8} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.cardTitle}>Alle wichtigen Nummern griffbereit</Text>
            <Text style={styles.hint}>
              Steuernummer, USt-IdNr., Kundennummern bei Lieferanten, Versicherungs- und Vertragsnummern – einmal
              eintragen, mit einem Klick kopieren. Am Mac und am Handy.
            </Text>
          </View>
        </View>
        <View style={styles.chips}>
          {NUMBER_SUGGESTIONS.map((s) => (
            <ActionChip key={s} label={s} onPress={() => onAdd(s)} accessibilityLabel={`${s} hinzufügen`} />
          ))}
        </View>
        <View style={styles.emptyActions}>
          <Button label="Nummer hinzufügen" onPress={() => onAdd()} />
        </View>
      </Card>
    </Reveal>
  );
}

function NumberRow({
  item,
  first,
  copied,
  onCopy,
  onEdit,
}: {
  item: BusinessNumber;
  first: boolean;
  copied: boolean;
  onCopy: () => void;
  onEdit: () => void;
}) {
  // schmal (Handy): ohne Symbol, damit Nummer und Knöpfe Platz haben
  const narrow = useWindowDimensions().width < 480;
  return (
    <View style={[styles.row, !first && styles.divider]} testID="vault-number">
      {!narrow && (
        <View style={styles.icon}>
          <Hash size={18} color={Colors.text} strokeWidth={1.8} />
        </View>
      )}
      <View style={styles.texts}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {item.title}
        </Text>
        <Text style={styles.value} selectable>
          {item.value}
        </Text>
        {!!item.note && (
          <Text style={styles.note} numberOfLines={3}>
            {item.note}
          </Text>
        )}
        <View style={styles.chips}>
          <ActionChip
            icon={copied ? Check : Copy}
            label={copied ? 'Kopiert' : 'Kopieren'}
            active={copied}
            onPress={onCopy}
            accessibilityLabel={`${item.title} kopieren`}
          />
          <ActionChip icon={Pencil} label="Bearbeiten" onPress={onEdit} accessibilityLabel={`${item.title} bearbeiten`} />
        </View>
      </View>
    </View>
  );
}

/** Formular: neue Nummer (mit Vorschlägen) oder bearbeiten (mit Löschen) */
function NumberForm({
  title,
  initial,
  saved,
  suggestions,
  onSave,
  onDelete,
  onCancel,
  embedded,
}: {
  title: string;
  initial: NumberMeta;
  saved?: BusinessNumber;
  suggestions?: boolean;
  /** null = gespeichert, sonst Fehlertext */
  onSave: (meta: NumberMeta) => Promise<string | null>;
  onDelete?: () => Promise<void>;
  onCancel: () => void;
  embedded?: boolean;
}) {
  const [meta, setMeta] = useState<NumberMeta>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<NumberMeta>) => setMeta((m) => ({ ...m, ...patch }));
  const warning = secretWarning(meta.note) ?? secretWarning(meta.title);

  const save = async () => {
    setBusy(true);
    setError(null);
    const e = await onSave(meta);
    setBusy(false);
    if (e) setError(e);
  };

  const body = (
    <View style={styles.form}>
      <Text style={styles.cardTitle}>{title}</Text>

      <View style={styles.field}>
        <TextField
          label="Bezeichnung"
          value={meta.title}
          onChangeText={(t) => set({ title: t })}
          placeholder="z. B. Steuernummer, Kundennummer Großhandel"
          maxLength={MAX_NUMBER_TITLE}
        />
        {suggestions && (
          <View style={styles.chips}>
            {NUMBER_SUGGESTIONS.map((s) => (
              <ActionChip key={s} label={s} active={meta.title.trim() === s} onPress={() => set({ title: s })} />
            ))}
          </View>
        )}
      </View>

      <TextField
        label="Nummer"
        value={meta.value}
        onChangeText={(t) => set({ value: t })}
        placeholder="z. B. 12/345/67890 oder DE123456789"
        maxLength={MAX_NUMBER_VALUE}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        onSubmitEditing={() => void save()}
      />

      <TextField
        label="Notiz (optional)"
        value={meta.note ?? ''}
        onChangeText={(t) => set({ note: t })}
        placeholder="z. B. Finanzamt Musterstadt, wofür die Nummer gilt, Ansprechpartner"
        multiline
        maxLength={MAX_NUMBER_NOTE}
      />
      {!!warning && (
        <View style={styles.warn}>
          <AlertTriangle size={15} color="#F5B94A" strokeWidth={2} />
          <Text style={styles.warnText}>{warning}</Text>
        </View>
      )}

      {!!error && <Notice tone="error">{error}</Notice>}
      <View style={styles.buttons}>
        <Button label="Speichern" onPress={() => void save()} loading={busy} style={styles.flex} />
        <Button label="Abbrechen" variant="secondary" onPress={onCancel} disabled={busy} style={styles.flex} />
      </View>
      {onDelete && saved && (
        <ConfirmDelete label="Nummer löschen" question={`„${saved.title}“ wirklich löschen?`} onConfirm={onDelete} />
      )}
    </View>
  );

  return embedded ? <View style={styles.embedded}>{body}</View> : <Card>{body}</Card>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  loading: { marginVertical: Spacing.xxl },
  cardTitle: { color: Colors.text, fontSize: 17, fontWeight: '700' },
  hint: { color: Colors.textMuted, fontSize: 13.5, lineHeight: 19 },
  empty: { color: Colors.textMuted, fontSize: 14, textAlign: 'center' },
  emptyHead: { flexDirection: 'row', gap: Spacing.md, alignItems: 'flex-start' },
  emptyActions: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', flexWrap: 'wrap' },
  bigIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: Colors.accentSoft,
    borderWidth: 1,
    borderColor: accentAlpha(0.3),
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { paddingVertical: Spacing.xs, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md, paddingVertical: 12 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.surfaceRaised,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: { flex: 1, minWidth: 0, gap: 4 },
  rowTitle: { color: Colors.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  value: { color: Colors.text, fontSize: 17, fontWeight: '600', letterSpacing: 0.4, fontVariant: ['tabular-nums'] },
  note: { color: Colors.textMuted, fontSize: 13.5, lineHeight: 19 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: 2 },
  form: { gap: Spacing.lg },
  embedded: { paddingVertical: Spacing.md },
  field: { gap: Spacing.sm },
  warn: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
  warnText: { flex: 1, color: '#F5B94A', fontSize: 13.5, lineHeight: 19 },
  buttons: { flexDirection: 'row', gap: Spacing.md },
});
