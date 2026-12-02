import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

import { OPEN_LAUNCH, parseLaunchStatus, type LaunchStatus } from './launch-logic';

const CHECK_EVERY_MS = 5 * 60_000;
/** Antwortet der Server nicht so schnell, geht es offen weiter (niemanden aussperren) */
const WAIT_AT_MOST_MS = 5000;
const cacheKey = (userId: string) => `nexora.launch.${userId}`;

type LaunchValue = {
  /** null = noch nicht bekannt (kurz nach dem Öffnen) */
  status: LaunchStatus | null;
  /** neu beim Server fragen (z. B. wenn der Countdown bei null ist) */
  recheck: () => Promise<LaunchStatus>;
};

const LaunchContext = createContext<LaunchValue>({ status: OPEN_LAUNCH, recheck: async () => OPEN_LAUNCH });

/** Ist die App für dieses Konto schon offen? (Vorab-Zugang bis zum Start) */
export function useLaunch(): LaunchValue {
  return useContext(LaunchContext);
}

async function fetchStatus(userId: string): Promise<LaunchStatus> {
  try {
    const { data, error } = await supabase.rpc('launch_status');
    if (error) {
      // Skript noch nicht ausgeführt: offen
      if (['PGRST202', '42883'].includes(String(error.code))) return OPEN_LAUNCH;
      throw error;
    }
    const status = parseLaunchStatus(data, Date.now());
    AsyncStorage.setItem(cacheKey(userId), JSON.stringify(status)).catch(() => null);
    return status;
  } catch {
    // Netz weg: letzter bekannter Stand, sonst offen
    try {
      const cached = await AsyncStorage.getItem(cacheKey(userId));
      if (cached) {
        const c = JSON.parse(cached) as LaunchStatus;
        if (typeof c.open === 'boolean') return c;
      }
    } catch {
      // egal
    }
    return OPEN_LAUNCH;
  }
}

export function LaunchProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [status, setStatus] = useState<LaunchStatus | null>(null);
  const alive = useRef(true);

  const recheck = useCallback(async () => {
    const next = await fetchStatus(userId);
    if (alive.current) setStatus(next);
    return next;
  }, [userId]);

  useEffect(() => {
    alive.current = true;
    // letzter Stand sofort (kein Warten beim Öffnen), dann frisch vom Server
    AsyncStorage.getItem(cacheKey(userId))
      .then((cached) => {
        if (!cached || !alive.current) return;
        const c = JSON.parse(cached) as LaunchStatus;
        if (typeof c.open === 'boolean') setStatus((s) => s ?? c);
      })
      .catch(() => null);
    void recheck();
    // nicht ewig auf den Server warten
    const fallback = setTimeout(() => {
      if (alive.current) setStatus((s) => s ?? OPEN_LAUNCH);
    }, WAIT_AT_MOST_MS);
    const timer = setInterval(() => void recheck(), CHECK_EVERY_MS);
    let cleanup = () => {};
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') {
        const onFocus = () => void recheck();
        window.addEventListener('focus', onFocus);
        cleanup = () => window.removeEventListener('focus', onFocus);
      }
    } else {
      const sub = AppState.addEventListener('change', (s) => s === 'active' && void recheck());
      cleanup = () => sub.remove();
    }
    return () => {
      alive.current = false;
      clearTimeout(fallback);
      clearInterval(timer);
      cleanup();
    };
  }, [recheck, userId]);

  const value = useMemo(() => ({ status, recheck }), [status, recheck]);
  return <LaunchContext.Provider value={value}>{children}</LaunchContext.Provider>;
}
