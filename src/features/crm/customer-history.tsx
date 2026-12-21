import { MessagesSquare, Phone, StickyNote, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TextField } from '@/components/auth/text-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/notice';
import { Segmented } from '@/components/ui/segmented';
import { TextLink } from '@/components/ui/text-link';
import { Colors, Spacing } from '@/constants/theme';
import { useTeam, useAccess } from '@/features/team/team-provider';
import { useNow } from '@/lib/use-today';
import { useAuth } from '@/providers/auth-provider';

import type { useCustomerNotes } from './notes-api';
import { daysAgo, NOTE_KIND_LABEL, NOTE_KINDS, NOTE_MAX, relativeDays, type CustomerNote, type NoteKind } from './notes-logic';

type History = ReturnType<typeof useCustomerNotes>;

const ICON: Record<NoteKind, LucideIcon> = { notiz: StickyNote, anruf: Phone, gespraech: MessagesSquare };

const PLACEHOLDER: Record<NoteKind, string> = {
  notiz: 'Was du dir merken willst …',
  anruf: 'Worum ging es am Telefon? Was ist vereinbart?',
  gespraech: 'Was habt ihr besprochen? Was ist der nächste Schritt?',
};

const SHOWN = 8;

function stamp(iso: string, now: Date): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `${date}, ${time} · ${relativeDays(daysAgo(iso, now))}`;
}

/** Kundenakte → Verlauf: Notizen, Anrufe und Gespräche, neueste oben. */
export function CustomerHistory({ history }: { history: History }) {
  const access = useAccess();
  const canWrite = access.can('kunden', 'write');
  const [kind, setKind] = useState<NoteKind>('gespraech');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // „vor X Tagen“ erneuert sich beim Tageswechsel
  const now = useNow();

  if (!history.ready) {
    return (
      <Card>
        <Notice>
          Für den Verlauf fehlt noch das Datenbank-Skript 20261212090000_kunden_verlauf.sql (siehe supabase/README.md).
        </Notice>
      </Card>
    );
  }

  const save = async () => {
    setSaving(true);
    setFailure(null);
    const { error } = await history.add(kind, text);
    setSaving(false);
    if (error) setFailure(error);
    else setText('');
  };

  const list = all ? history.notes : history.notes.slice(0, SHOWN);

  return (
    <Card>
      {canWrite && (
        <View style={styles.composer}>
          <Segmented value={kind} options={NOTE_KINDS} onChange={setKind} />
          <TextField
            label={NOTE_KIND_LABEL[kind]}
            value={text}
            onChangeText={(v) => {
              setText(v);
              if (failure) setFailure(null);
            }}
            placeholder={PLACEHOLDER[kind]}
            multiline
            maxLength={NOTE_MAX}
            style={styles.input}
          />
          {failure && <Notice tone="error">{failure}</Notice>}
          <Button label="Im Verlauf speichern" onPress={save} loading={saving} disabled={!text.trim()} />
        </View>
      )}

      {history.error && <Notice tone="error">{history.error}</Notice>}

      {!history.loading && history.notes.length === 0 ? (
        <Text style={styles.empty}>
          Noch nichts notiert. Nach jedem Anruf oder Gespräch zwei Sätze – dann weißt du beim nächsten Mal sofort
          Bescheid.
        </Text>
      ) : (
        <View style={styles.list}>
          {list.map((n) => (
            <Entry key={n.id} note={n} history={history} now={now} />
          ))}
          {history.notes.length > SHOWN && (
            <TextLink
              label={all ? 'Weniger anzeigen' : `Alle ${history.notes.length} Einträge anzeigen`}
              onPress={() => setAll((v) => !v)}
            />
          )}
        </View>
      )}
    </Card>
  );
}

function Entry({ note, history, now }: { note: CustomerNote; history: History; now: Date }) {
  const { user } = useAuth();
  const { team } = useTeam();
  const access = useAccess();
  const me = user?.id ?? '';
  const mayEdit = access.can('kunden', 'write') && (note.created_by === me || access.employer);
  const author =
    access.inTeam && note.created_by && note.created_by !== me
      ? (team?.members.find((m) => m.id === note.created_by)?.name ?? 'Jemand aus dem Team')
      : null;
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<NoteKind>(note.kind);
  const [text, setText] = useState(note.body);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const Icon = ICON[note.kind];

  const save = async () => {
    setBusy(true);
    setFailure(null);
    const { error } = await history.update(note.id, kind, text);
    setBusy(false);
    if (error) setFailure(error);
    else setEditing(false);
  };

  const remove = async () => {
    setBusy(true);
    setFailure(null);
    const { error } = await history.remove(note.id);
    setBusy(false);
    if (error) {
      setFailure(error);
      setConfirm(false);
    }
  };

  return (
    <View style={styles.entry} testID="history-entry">
      <View style={styles.entryHead}>
        <Icon size={14} color={Colors.accent} strokeWidth={2.2} />
        <Text style={styles.kind}>{NOTE_KIND_LABEL[note.kind]}</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {stamp(note.created_at, now)}
          {author ? ` · ${author}` : ''}
        </Text>
      </View>

      {editing ? (
        <View style={styles.composer}>
          <Segmented value={kind} options={NOTE_KINDS} onChange={setKind} />
          <TextField label="Text" value={text} onChangeText={setText} multiline maxLength={NOTE_MAX} style={styles.input} />
          <View style={styles.actions}>
            <Button label="Speichern" onPress={save} loading={busy} disabled={!text.trim()} style={styles.small} />
            <TextLink
              label="Abbrechen"
              onPress={() => {
                setEditing(false);
                setKind(note.kind);
                setText(note.body);
              }}
            />
          </View>
        </View>
      ) : (
        <Text style={styles.body}>{note.body}</Text>
      )}

      {failure && <Notice tone="error">{failure}</Notice>}

      {mayEdit && !editing && (
        <View style={styles.actions}>
          {confirm ? (
            <>
              <Text style={styles.meta}>Wirklich löschen?</Text>
              <TextLink label="Ja, löschen" emphasis onPress={remove} disabled={busy} />
              <TextLink label="Nein" onPress={() => setConfirm(false)} />
            </>
          ) : (
            <>
              <TextLink label="Bearbeiten" onPress={() => setEditing(true)} />
              <TextLink label="Löschen" onPress={() => setConfirm(true)} />
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  composer: { gap: Spacing.md },
  input: { minHeight: 80, paddingVertical: Spacing.md, textAlignVertical: 'top' },
  empty: { color: Colors.textMuted, fontSize: 14.5, lineHeight: 21 },
  list: { gap: Spacing.md },
  entry: { gap: 6, paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.border },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { color: Colors.text, fontSize: 13.5, fontWeight: '700' },
  meta: { color: Colors.textFaint, fontSize: 12.5, flexShrink: 1 },
  body: { color: Colors.text, fontSize: 15, lineHeight: 21 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg, flexWrap: 'wrap' },
  small: { minWidth: 130 },
});
