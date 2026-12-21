import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { dayIso, msUntilNextDay, sameDay } from './today-logic';

/**
 * Zeitpunkt für „heute“, der sich beim Tageswechsel selbst erneuert.
 * Die Tab-Seiten bleiben dauerhaft geladen (die Mac-App oft tagelang) –
 * ein einmal festgehaltenes Datum würde sonst auf dem alten Tag stehen bleiben.
 * Innerhalb eines Tages bleibt der Wert gleich (Darstellung bleibt stabil);
 * neu gesetzt wird er kurz nach Mitternacht und beim Zurückkommen in die App
 * bzw. ins Fenster (z. B. nach dem Ruhezustand, wenn der Zeitgeber zu spät kam).
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // nur bei neuem Tag ersetzen – sonst bleibt derselbe Wert (keine unnötigen Neuberechnungen)
    const check = () =>
      setNow((prev) => {
        const current = new Date();
        return sameDay(prev, current) ? prev : current;
      });
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        check();
        schedule();
      }, msUntilNextDay(new Date()));
    };
    const wake = () => {
      check();
      schedule();
    };

    schedule();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && wake());
    // Mac-App/Browser: Fensterfokus meldet AppState nicht immer (Fenster bleibt sichtbar)
    const web = Platform.OS === 'web' && typeof window !== 'undefined';
    if (web) window.addEventListener('focus', wake);
    return () => {
      if (timer) clearTimeout(timer);
      sub.remove();
      if (web) window.removeEventListener('focus', wake);
    };
  }, []);

  return now;
}

/** Heutiger Tag als „JJJJ-MM-TT“ – erneuert sich beim Tageswechsel (siehe useNow) */
export function useToday(): string {
  return dayIso(useNow());
}
