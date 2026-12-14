import { useCallback, useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

import { normalizeGrowthPlan, type GrowthPlan } from './growth-logic';

const MISSING_TABLE = ['PGRST205', '42P01', 'PGRST106'];
const SETUP_TEXT =
  'Der neue Fahrplan kann noch nicht gespeichert werden – das Datenbank-Skript 20261224090000_rechtsformen_wachstum.sql fehlt (supabase/README.md, Abschnitt 34).';

type Status = 'loading' | 'none' | 'ready' | 'setup';

/**
 * Der Wachstums-Fahrplan (Tabelle growth_plans, einer pro Person): laden, speichern,
 * Schritte abhaken. Haken erscheinen sofort und werden im Hintergrund gespeichert.
 */
export function useGrowthPlan(userId: string | undefined) {
  const [status, setStatus] = useState<Status>('loading');
  const [plan, setPlan] = useState<GrowthPlan | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    supabase
      .from('growth_plans')
      .select('plan, done')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          // Tabelle fehlt: wie „noch kein Plan“ – beim Speichern kommt der Hinweis aufs Skript
          if (!MISSING_TABLE.includes(error.code)) console.warn('[Wachstum]', error);
          setStatus(MISSING_TABLE.includes(error.code) ? 'setup' : 'none');
          return;
        }
        const loaded = data ? normalizeGrowthPlan(data.plan) : null;
        setPlan(loaded);
        setDone(new Set((data?.done as string[] | null) ?? []));
        setStatus(loaded ? 'ready' : 'none');
      });
    return () => {
      active = false;
    };
  }, [userId]);

  /** Neuen Plan speichern (ersetzt einen alten, Haken beginnen von vorn) */
  const save = useCallback(
    async (next: GrowthPlan): Promise<{ error?: string }> => {
      if (!userId) return { error: 'Nicht angemeldet.' };
      const { error } = await supabase
        .from('growth_plans')
        .upsert({ user_id: userId, plan: next, done: [], updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      // Auch ohne Speichern anzeigen – der Plan ist ja da (beim nächsten Öffnen wäre er weg)
      setPlan(next);
      setDone(new Set());
      setStatus('ready');
      if (error) {
        console.warn('[Wachstum]', error);
        const text = MISSING_TABLE.includes(error.code) ? SETUP_TEXT : 'Der Fahrplan konnte nicht gespeichert werden. Bitte versuch es noch einmal.';
        setSaveError(text);
        return { error: text };
      }
      setSaveError(null);
      return {};
    },
    [userId],
  );

  const toggle = useCallback(
    async (key: string) => {
      if (!userId) return;
      const before = done;
      const next = new Set(before);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      setDone(next);
      setSaveError(null);
      const { error } = await supabase
        .from('growth_plans')
        .update({ done: [...next], updated_at: new Date().toISOString() })
        .eq('user_id', userId);
      if (error) {
        console.warn('[Wachstum]', error);
        setDone(before);
        setSaveError(MISSING_TABLE.includes(error.code) ? SETUP_TEXT : 'Das hat nicht geklappt. Bitte versuch es noch einmal.');
      }
    },
    [done, userId],
  );

  return { status, plan, done, saveError, save, toggle };
}
