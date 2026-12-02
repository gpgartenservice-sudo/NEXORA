import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { setPdfBranding } from '@/features/documents/pdf-branding';
import { supabase } from '@/lib/supabase';

import { isPro, parsePlan, type PlanInfo, type ProFeature } from './plan-logic';
import { showPlanWall } from './plan-wall';
import { useStoreSync } from './store-purchase';

type State = {
  info: PlanInfo | null;
  /** Abo-Skript fehlt in der Datenbank -> alles freigeschaltet, keine Hinweise */
  missing: boolean;
  /** Pro oder Testphase (solange unbekannt: true, der Server prüft ohnehin) */
  pro: boolean;
  /** Von Hand vergebenes Abo (Herkunft „admin“): kostenlos, nichts zu kaufen oder zu verwalten */
  admin: boolean;
  /** Herkunft des Abos: trial, stripe, apple, google, voucher, admin … (null = unbekannt) */
  source: string | null;
  refresh: () => Promise<void>;
};

const Ctx = createContext<State | null>(null);
const MISSING = ['PGRST202', 'PGRST205', '42883', '42P01'];

/** Abo des angemeldeten Nutzers (Gratis / Testphase / Pro) und Verbrauch im Monat. */
export function PlanProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [info, setInfo] = useState<PlanInfo | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.rpc('my_plan');
    if (error) {
      if (MISSING.includes(String(error.code)) || /my_plan/.test(error.message ?? '')) setMissing(true);
      else console.warn('[Abo]', error);
      return;
    }
    setMissing(false);
    // Unverändert (z. B. beim Nachsehen nach einer Zahlung): kein neues Objekt – sonst zeichnet die
    // ganze App neu, auch mitten in der „Kauf abgeschlossen“-Animation
    const next = parsePlan(data);
    setInfo((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [userId]);

  useEffect(() => {
    let active = true;
    if (userId)
      supabase.rpc('my_plan').then(({ data, error }) => {
        if (!active) return;
        if (error) {
          if (MISSING.includes(String(error.code)) || /my_plan/.test(error.message ?? '')) setMissing(true);
          else console.warn('[Abo]', error);
          return;
        }
        setInfo(parsePlan(data));
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const pro = missing || !info || isPro(info.plan);

  // Herkunft des Abos (eigene Zeile; im Team gilt das Abo des Inhabers – dann nicht sichtbar)
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (userId && info)
      supabase
        .from('subscriptions')
        .select('source')
        .maybeSingle()
        .then(({ data }) => active && setSource((data as { source?: string } | null)?.source ?? null));
    return () => {
      active = false;
    };
  }, [userId, info]);
  const admin = source === 'admin';

  // Handy-Apps: Käufe aus App Store / Google Play annehmen und prüfen lassen
  useStoreSync(userId, load);

  // Gratis: „Erstellt mit Lunaxora“ unten auf den PDFs
  useEffect(() => {
    setPdfBranding(!pro);
  }, [pro]);

  const value = useMemo<State>(
    () => ({ info, missing, pro, admin, source, refresh: load }),
    [info, missing, pro, admin, source, load],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Wie usePlan, aber ohne Fehler außerhalb des PlanProviders (z. B. Luna auf der Anmeldeseite) */
export function usePlanMaybe(): State | null {
  return useContext(Ctx);
}

export function usePlan(): State {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('usePlan muss innerhalb von PlanProvider verwendet werden');
  return ctx;
}

/** Pro-Funktion nutzen: true = los; false = gesperrt, das Abo-Fenster erscheint. */
export function useProGate() {
  const { pro } = usePlan();
  return useCallback(
    (feature: ProFeature): boolean => {
      if (pro) return true;
      showPlanWall({ feature });
      return false;
    },
    [pro],
  );
}

/** Abo-Seite öffnen (z. B. nach „Grenze erreicht“) */
export function openPlanScreen(feature?: ProFeature) {
  router.push(feature ? { pathname: '/profil/abo', params: { funktion: feature } } : '/profil/abo');
}
