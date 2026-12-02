import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import type { BillingInterval } from './billing-api';
import { paidSince } from './plan-logic';
import { usePlan } from './plan-provider';

/**
 * Zurück aus dem Browser (Bezahlseite/Kundenportal): Abo neu laden – und nach ein paar
 * Sekunden noch einmal, falls Stripes Meldung an den Server gerade erst unterwegs ist.
 */
export function useRefreshOnReturn(refresh: () => Promise<void>) {
  const last = useRef(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      if (Date.now() - last.current < 1500) return;
      last.current = Date.now();
      void refresh();
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 5000);
    };
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      const onVisible = () => document.visibilityState === 'visible' && again();
      window.addEventListener('focus', again);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
        window.removeEventListener('focus', again);
        document.removeEventListener('visibilitychange', onVisible);
        clearTimeout(timer);
      };
    }
    const sub = AppState.addEventListener('change', (state) => state === 'active' && again());
    return () => {
      sub.remove();
      clearTimeout(timer);
    };
  }, [refresh]);
}

/** Nach der Zahlung kann Stripes Meldung an den Server ein paar Sekunden dauern – so oft nachsehen */
export const POLL_AFTER_PAYMENT_MS = [0, 1500, 3000, 5000, 8000, 12000, 20000];

/**
 * Kauf beobachten (Abo-Seite und Onboarding): `expect()` beim Öffnen der Bezahlseite bzw.
 * des Store-Kaufs, `poll()` nach der Rückkehr aus dem Bezahlfenster. Sobald das Abo als
 * bezahlt ankommt, steht es in `paid` – dann die „Kauf abgeschlossen“-Animation zeigen
 * und danach `reset()`. Braucht den PlanProvider.
 */
export function usePurchaseWatch() {
  const { info, refresh } = usePlan();
  const [pending, setPending] = useState<{ before: string | null; interval: BillingInterval } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const plan = info?.plan ?? null;
  const paid = paidSince(pending, plan);
  const done = !!paid;

  const stopPolling = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);
  useEffect(() => {
    if (done) stopPolling();
  }, [done, stopPolling]);
  useEffect(() => stopPolling, [stopPolling]);

  const expect = useCallback((interval: BillingInterval) => setPending({ before: plan, interval }), [plan]);
  const reset = useCallback(() => {
    stopPolling();
    setPending(null);
  }, [stopPolling]);
  const poll = useCallback(() => {
    stopPolling();
    timers.current = POLL_AFTER_PAYMENT_MS.map((ms) => setTimeout(() => void refresh(), ms));
  }, [refresh, stopPolling]);

  return { paid, waiting: !!pending && !paid, expect, reset, poll, refresh };
}
