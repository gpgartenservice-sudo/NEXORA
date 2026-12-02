/**
 * Kundenverlauf laden und speichern (Tabelle customer_notes,
 * Skript supabase/migrations/20261212090000_kunden_verlauf.sql).
 */
import { useCallback, useEffect, useState } from 'react';

import { roleErrorText } from '@/features/team/roles';
import { supabase } from '@/lib/supabase';

import { cleanNote, NOTE_MAX, parseNoteKind, sortNotes, type CustomerNote, type NoteKind } from './notes-logic';

const MISSING_TABLE = ['PGRST205', '42P01', 'PGRST106'];
const COLUMNS = 'id, customer_id, appointment_id, kind, body, created_by, created_at, updated_at';

type Result<T = undefined> = { data?: T; error?: string };

/** Wer den Verlauf eines Kunden anzeigt, lädt neu, wenn anderswo (z. B. von Luna) etwas dazukommt */
const listeners = new Set<(customerId: string) => void>();
function notesChanged(customerId: string) {
  for (const l of listeners) l(customerId);
}

function toNote(row: Record<string, unknown>): CustomerNote {
  return {
    id: String(row.id),
    customer_id: String(row.customer_id),
    appointment_id: (row.appointment_id as string | null) ?? null,
    kind: parseNoteKind(row.kind),
    body: String(row.body ?? ''),
    created_by: (row.created_by as string | null) ?? null,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

const SETUP_TEXT =
  'Für den Kundenverlauf fehlt noch das Datenbank-Skript 20261212090000_kunden_verlauf.sql (siehe supabase/README.md).';
const NOT_YOURS = 'Diese Notiz kann nur ändern, wer sie geschrieben hat – oder Inhaber und Mitgründer.';

function errorText(error: { code?: string; message?: string }, fallback: string): string {
  if (error.code && MISSING_TABLE.includes(error.code)) return SETUP_TEXT;
  if (error.code === 'PGRST116') return NOT_YOURS;
  if (error.code === '23514')
    return (error.message ?? '').includes('notes_limit')
      ? 'Der Verlauf ist voll (20.000 Einträge). Lösche alte Einträge, um neue zu schreiben.'
      : `Bitte schreib etwas (höchstens ${NOTE_MAX} Zeichen).`;
  return roleErrorText(error.message) ?? `${fallback}\n\nTechnische Details: ${error.message ?? 'unbekannt'}`;
}

type Loaded = { customerId: string | null; notes: CustomerNote[]; ready: boolean; error: string | null };

async function fetchNotes(customerId: string | null): Promise<Loaded> {
  if (!customerId) return { customerId, notes: [], ready: true, error: null };
  const { data, error } = await supabase
    .from('customer_notes')
    .select(COLUMNS)
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) {
    const missing = !!error.code && MISSING_TABLE.includes(error.code);
    return {
      customerId,
      notes: [],
      ready: !missing,
      error: missing ? null : errorText(error, 'Der Verlauf konnte nicht geladen werden.'),
    };
  }
  return { customerId, notes: sortNotes((data ?? []).map((r) => toNote(r as Record<string, unknown>))), ready: true, error: null };
}

/** Verlauf eines Kunden: neueste zuerst */
export function useCustomerNotes(customerId: string | null | undefined) {
  const id = customerId ?? null;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // lädt noch, solange die Daten nicht zu diesem Kunden gehören
  const current = loaded?.customerId === id ? loaded : null;
  const notes = current?.notes ?? [];
  const setNotes = useCallback(
    (change: (list: CustomerNote[]) => CustomerNote[]) =>
      setLoaded((l) => (l && l.customerId === id ? { ...l, notes: change(l.notes) } : l)),
    [id],
  );

  const load = useCallback(async () => {
    setLoaded(await fetchNotes(id));
  }, [id]);

  useEffect(() => {
    let active = true;
    fetchNotes(id).then((result) => {
      if (active) setLoaded(result);
    });
    // neu laden, wenn anderswo (z. B. von Luna) etwas dazukommt
    const listener = (changed: string) => {
      if (changed === id) fetchNotes(id).then((result) => active && setLoaded(result));
    };
    listeners.add(listener);
    return () => {
      active = false;
      listeners.delete(listener);
    };
  }, [id]);

  const add = useCallback(
    async (kind: NoteKind, text: string, appointmentId?: string | null): Promise<Result<CustomerNote>> => {
      const body = cleanNote(text);
      if (!id) return { error: 'Kein Kunde gewählt.' };
      if (!body) return { error: 'Bitte schreib etwas.' };
      const { data, error: err } = await supabase
        .from('customer_notes')
        .insert({ customer_id: id, kind, body, appointment_id: appointmentId ?? null })
        .select(COLUMNS)
        .single();
      if (err || !data) return { error: errorText(err ?? {}, 'Die Notiz konnte nicht gespeichert werden.') };
      const note = toNote(data as Record<string, unknown>);
      setNotes((list) => sortNotes([note, ...list.filter((n) => n.id !== note.id)]));
      return { data: note };
    },
    [id, setNotes],
  );

  const update = useCallback(async (noteId: string, kind: NoteKind, text: string): Promise<Result<CustomerNote>> => {
    const body = cleanNote(text);
    if (!body) return { error: 'Bitte schreib etwas – oder lösche den Eintrag.' };
    const { data, error: err } = await supabase
      .from('customer_notes')
      .update({ kind, body })
      .eq('id', noteId)
      .select(COLUMNS)
      .single();
    if (err || !data) return { error: errorText(err ?? {}, 'Die Änderung konnte nicht gespeichert werden.') };
    const note = toNote(data as Record<string, unknown>);
    setNotes((list) => sortNotes(list.map((n) => (n.id === noteId ? note : n))));
    return { data: note };
  }, [setNotes]);

  const remove = useCallback(async (noteId: string): Promise<Result> => {
    const { data, error: err } = await supabase.from('customer_notes').delete().eq('id', noteId).select('id');
    if (err) return { error: errorText(err, 'Der Eintrag konnte nicht gelöscht werden.') };
    if (!data?.length) return { error: NOT_YOURS };
    setNotes((list) => list.filter((n) => n.id !== noteId));
    return {};
  }, [setNotes]);

  return {
    notes,
    loading: !current,
    /** false = Datenbank-Skript fehlt noch */
    ready: current?.ready ?? true,
    error: current?.error ?? null,
    reload: load,
    add,
    update,
    remove,
  };
}

/** Eintrag anlegen ohne offene Kundenakte (z. B. Luna) – eine offene Akte lädt danach neu */
export async function addCustomerNote(customerId: string, kind: NoteKind, text: string): Promise<Result<CustomerNote>> {
  const body = cleanNote(text);
  if (!body) return { error: 'Bitte schreib etwas.' };
  const { data, error } = await supabase
    .from('customer_notes')
    .insert({ customer_id: customerId, kind, body })
    .select(COLUMNS)
    .single();
  if (error || !data) return { error: errorText(error ?? {}, 'Die Notiz konnte nicht gespeichert werden.') };
  notesChanged(customerId);
  return { data: toNote(data as Record<string, unknown>) };
}

/**
 * Für Luna: die neuesten Einträge mehrerer Kunden (je Kunde höchstens `perCustomer`).
 * Fehlt das Skript oder klappt es nicht, kommt einfach nichts zurück.
 */
export async function fetchRecentNotes(customerIds: string[], perCustomer = 5): Promise<Map<string, CustomerNote[]>> {
  const out = new Map<string, CustomerNote[]>();
  const ids = [...new Set(customerIds)].slice(0, 10);
  if (!ids.length) return out;
  const { data, error } = await supabase
    .from('customer_notes')
    .select(COLUMNS)
    .in('customer_id', ids)
    .order('created_at', { ascending: false })
    .limit(ids.length * perCustomer * 4);
  if (error || !data) return out;
  for (const row of data) {
    const n = toNote(row as Record<string, unknown>);
    const list = out.get(n.customer_id) ?? [];
    if (list.length < perCustomer) list.push(n);
    out.set(n.customer_id, list);
  }
  return out;
}
