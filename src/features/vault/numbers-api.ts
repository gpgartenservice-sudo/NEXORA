import { useCallback, useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

import { cleanNumber, numberErrorText, parseNumber, sortNumbers, type BusinessNumber, type NumberMeta } from './numbers-logic';

/**
 * Wichtige Nummern der Firma: Liste, anlegen, ändern, löschen – gleich für Mac/Browser und
 * Handy. Einträge in business_numbers, Zugriff nur für Inhaber und Mitgründer (prüft die Datenbank).
 */

const TABLE = 'business_numbers';

type Result<T = undefined> = { data?: T; error?: string };

/** Wer die Liste anzeigt, zieht nach, wenn anderswo (z. B. von Luna) etwas gespeichert oder gelöscht wird */
type NumberEvent = { saved: BusinessNumber } | { removed: string };
const listeners = new Set<(e: NumberEvent) => void>();
const changed = (e: NumberEvent) => listeners.forEach((l) => l(e));

const queryNumbers = (companyId: string) => supabase.from(TABLE).select('*').eq('user_id', companyId);

/** Nummern der Firma einmal laden (für Luna); null = geht nicht (kein Recht, Skript fehlt, offline) */
export async function fetchNumbers(companyId: string): Promise<BusinessNumber[] | null> {
  const { data, error } = await queryNumbers(companyId);
  return error ? null : sortNumbers((data ?? []).map((r) => parseNumber(r as Record<string, unknown>)));
}

export async function addNumber(companyId: string, meta: NumberMeta): Promise<Result<BusinessNumber>> {
  const clean = cleanNumber(meta);
  if (!clean.meta) return { error: clean.error };
  const { data, error: err } = await supabase
    .from(TABLE)
    .insert({ user_id: companyId, ...clean.meta })
    .select()
    .single();
  if (err || !data) {
    console.warn('[Nummer speichern]', err);
    return { error: numberErrorText(err) };
  }
  const saved = parseNumber(data as Record<string, unknown>);
  changed({ saved });
  return { data: saved };
}

export async function updateNumber(id: string, meta: NumberMeta): Promise<Result<BusinessNumber>> {
  const clean = cleanNumber(meta);
  if (!clean.meta) return { error: clean.error };
  const { data, error: err } = await supabase.from(TABLE).update(clean.meta).eq('id', id).select().single();
  if (err || !data) {
    console.warn('[Nummer ändern]', err);
    return { error: numberErrorText(err) };
  }
  const saved = parseNumber(data as Record<string, unknown>);
  changed({ saved });
  return { data: saved };
}

export async function removeNumber(id: string): Promise<Result> {
  const { error: err } = await supabase.from(TABLE).delete().eq('id', id);
  if (err) {
    console.warn('[Nummer löschen]', err);
    return { error: numberErrorText(err) };
  }
  changed({ removed: id });
  return {};
}

/** Nummern der offenen Firma laden und ändern */
export function useNumbers(companyId: string) {
  const [numbers, setNumbers] = useState<BusinessNumber[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => queryNumbers(companyId), [companyId]);
  const apply = useCallback(({ data, error: err }: Awaited<ReturnType<typeof load>>) => {
    if (err) {
      console.warn('[Nummern]', err);
      setError(numberErrorText(err));
    } else {
      setError(null);
      setNumbers(sortNumbers((data ?? []).map((r) => parseNumber(r as Record<string, unknown>))));
    }
    setLoading(false);
  }, []);

  // Firma gewechselt: die ganze App lädt neu (key im Tabs-Layout), daher reicht der Startwert „lädt“
  useEffect(() => {
    let active = true;
    load().then((r) => {
      if (active) apply(r);
    });
    const listener = (e: NumberEvent) =>
      setNumbers((list) =>
        'removed' in e
          ? list.filter((n) => n.id !== e.removed)
          : e.saved.user_id === companyId
            ? sortNumbers([e.saved, ...list.filter((n) => n.id !== e.saved.id)])
            : list,
      );
    listeners.add(listener);
    return () => {
      active = false;
      listeners.delete(listener);
    };
  }, [load, apply, companyId]);

  const reload = useCallback(async () => apply(await load()), [load, apply]);

  // speichern und löschen: die Liste zieht über den listener nach
  const add = useCallback((meta: NumberMeta) => addNumber(companyId, meta), [companyId]);

  return { numbers, loading, error, reload, add, update: updateNumber, remove: removeNumber };
}
