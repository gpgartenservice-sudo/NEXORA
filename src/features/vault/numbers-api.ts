import { useCallback, useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

import { cleanNumber, numberErrorText, parseNumber, sortNumbers, type BusinessNumber, type NumberMeta } from './numbers-logic';

/**
 * Wichtige Nummern der Firma: Liste, anlegen, ändern, löschen – gleich für Mac/Browser und
 * Handy. Einträge in business_numbers, Zugriff nur für Inhaber und Mitgründer (prüft die Datenbank).
 */

const TABLE = 'business_numbers';

type Result<T = undefined> = { data?: T; error?: string };

/** Nummern der offenen Firma laden und ändern */
export function useNumbers(companyId: string) {
  const [numbers, setNumbers] = useState<BusinessNumber[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchNumbers = useCallback(() => supabase.from(TABLE).select('*').eq('user_id', companyId), [companyId]);
  const apply = useCallback(({ data, error: err }: Awaited<ReturnType<typeof fetchNumbers>>) => {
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
    fetchNumbers().then((r) => {
      if (active) apply(r);
    });
    return () => {
      active = false;
    };
  }, [fetchNumbers, apply]);

  const reload = useCallback(async () => apply(await fetchNumbers()), [fetchNumbers, apply]);

  const add = useCallback(
    async (meta: NumberMeta): Promise<Result<BusinessNumber>> => {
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
      setNumbers((list) => sortNumbers([saved, ...list]));
      return { data: saved };
    },
    [companyId],
  );

  const update = useCallback(async (id: string, meta: NumberMeta): Promise<Result<BusinessNumber>> => {
    const clean = cleanNumber(meta);
    if (!clean.meta) return { error: clean.error };
    const { data, error: err } = await supabase.from(TABLE).update(clean.meta).eq('id', id).select().single();
    if (err || !data) {
      console.warn('[Nummer ändern]', err);
      return { error: numberErrorText(err) };
    }
    const saved = parseNumber(data as Record<string, unknown>);
    setNumbers((list) => sortNumbers(list.map((n) => (n.id === id ? saved : n))));
    return { data: saved };
  }, []);

  const remove = useCallback(async (id: string): Promise<Result> => {
    const { error: err } = await supabase.from(TABLE).delete().eq('id', id);
    if (err) {
      console.warn('[Nummer löschen]', err);
      return { error: numberErrorText(err) };
    }
    setNumbers((list) => list.filter((n) => n.id !== id));
    return {};
  }, []);

  return { numbers, loading, error, reload, add, update, remove };
}
