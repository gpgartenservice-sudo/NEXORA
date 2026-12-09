import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { companyHeader, setCompanyHeader } from '@/lib/company-header';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useProfile } from '@/providers/profile-provider';

import {
  canAddCompany,
  chooseCompany,
  type Companies,
  type Company,
  CompanyLoads,
  companyErrorText,
  parseCompanies,
} from './company-logic';

/**
 * Mehrere Firmen in einem Konto (Skript 20261127090000_mehrere_firmen.sql): welche Firma gerade
 * offen ist, Wechseln und Anlegen. Steht über allen Daten der App – wechselt die Firma, wird
 * alles darunter neu geladen (TabsLayout: key = Firma).
 */

type State = {
  companies: Companies | null;
  /** ID der offenen Firma (= unter ihr gespeicherte Daten) */
  currentId: string;
  current: Company | null;
  /** Skript fehlt noch in der Datenbank */
  missing: boolean;
  /** noch eine gebuchte Firma frei */
  canAdd: boolean;
  switchTo: (id: string) => void;
  /** neu laden; mit ID danach diese Firma öffnen (z. B. nach dem Beitreten) */
  reload: (open?: string) => Promise<void>;
  create: (name: string) => Promise<{ id?: string; error?: string; limit?: boolean }>;
};

const Ctx = createContext<State | null>(null);
const MISSING = ['PGRST202', 'PGRST205', '42883', '42P01'];
const storeKey = (userId: string) => `nexora.company.${userId}`;

async function readStored(userId: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(storeKey(userId));
  } catch {
    return null;
  }
}

async function writeStored(userId: string, id: string | null) {
  try {
    if (id) await AsyncStorage.setItem(storeKey(userId), id);
    else await AsyncStorage.removeItem(storeKey(userId));
  } catch {
    // nur Komfort – beim nächsten Start gilt dann die Standard-Firma
  }
}

type Loaded = { companies: Companies | null; missing: boolean; failed: boolean };

async function fetchCompanies(): Promise<Loaded> {
  const { data, error } = await supabase.rpc('my_companies');
  if (!error) return { companies: parseCompanies(data), missing: false, failed: false };
  // Nur „Funktion/Tabelle gibt es nicht“ heißt: Skript fehlt. Alles andere – auch „permission denied“
  // bei abgelaufener Anmeldung (Anfrage läuft dann als anon) – ist ein Fehler, der beim nächsten Mal
  // wiederholt wird; sonst würde die App die gewählte Firma vergessen und ohne Kopfzeile weiterarbeiten.
  if (MISSING.includes(String(error.code)) || /could not find the function[\s\S]*my_companies/i.test(error.message ?? '')) {
    return { companies: null, missing: true, failed: false };
  }
  console.warn('[Firmen]', error);
  return { companies: null, missing: false, failed: true };
}

const CHECK_EVERY_MS = 60_000;
const RETRY_MS = 3_000;

export function CompanyProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [companies, setCompanies] = useState<Companies | null>(null);
  const [missing, setMissing] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(null);
  // Welche Antwort zählt (nur die neueste; Hintergrund erst nach dem ersten Laden; nicht nach Abmelden)
  const [loads] = useState(() => new CompanyLoads());

  // Die Kopfzeile ist zugleich die gemerkte Auswahl (die offene Firma, auch die Standard-Firma)
  const select = useCallback(
    (list: Companies | null, wanted: string | null) => {
      const { id, header } = chooseCompany(list, wanted, userId);
      const before = companyHeader();
      setCompanyHeader(header);
      if (header !== before) void writeStored(userId, header);
      setCurrentId(id);
    },
    [userId],
  );

  const apply = useCallback(
    (r: Loaded, wanted: string | null) => {
      if (r.failed) return false;
      setMissing(r.missing);
      // unverändert → altes Objekt behalten (sonst zeichnet sich die App bei jedem Nachsehen neu)
      setCompanies((prev) => (JSON.stringify(prev) === JSON.stringify(r.companies) ? prev : r.companies));
      select(r.companies, r.missing ? null : wanted);
      return true;
    },
    [select],
  );

  useEffect(() => {
    if (!userId) return;
    let active = true;
    loads.reset();
    void (async () => {
      // Erst die gemerkte Firma als Kopfzeile setzen, dann die Liste holen: Der Server zeigt die
      // eigene (sonst ausgeblendete) Firma, solange sie ausdrücklich offen ist – auch nach einem Neustart.
      const stored = await readStored(userId);
      if (!active) return;
      setCompanyHeader(stored);
      const r = await fetchCompanies();
      if (!active) return;
      loads.setReady(true);
      // Netzfehler: die gemerkte Firma (oder die Standard-Firma) – beim nächsten Mal wird geprüft
      if (!apply(r, stored)) select(null, r.missing ? null : stored);
    })();
    return () => {
      active = false;
      loads.setAlive(false);
      loads.setReady(false);
      setCompanyHeader(null);
    };
  }, [userId, apply, select, loads]);

  const reload = useCallback(
    (open?: string) => {
      // Hinweis: reload(open) kann zurückkehren, bevor die Firma offen ist (eine neuere Abfrage öffnet sie
      // dann). Wer direkt danach Daten genau dieser Firma braucht, nennt sie selbst (Kopfzeile).
      const run = async (o?: string, retried = false): Promise<void> => {
        const seq = loads.start(o);
        if (seq === null) return;
        const r = await fetchCompanies();
        // anderes Konto oder schon eine neuere Abfrage unterwegs (die übernimmt auch die gewünschte Firma)
        const done = loads.finish(seq);
        if (!done) return;
        const want = done.want;
        if (apply(r, want ?? companyHeader())) return;
        // Netzfehler: die gewünschte Firma (z. B. gerade beigetretenes Team) trotzdem öffnen – die
        // Datenbank prüft ohnehin, ob man dazugehört – und die Liste einmal kurz danach noch einmal holen
        if (want) select(null, want);
        if (!retried) {
          setTimeout(() => {
            if (loads.isAlive()) void run(undefined, true);
          }, RETRY_MS);
        }
      };
      return run(open);
    },
    [apply, select, loads],
  );

  // Aus einem Team entfernt, auf einem anderen Gerät einem Team beigetreten o. Ä.: beim Zurückkommen
  // und jede Minute nachsehen (auch wenn die App die ganze Zeit offen ist, z. B. am Mac). Ist die offene
  // Firma nicht mehr in der Liste, wechselt die App in die Standard-Firma; ein Netzfehler wird beim
  // nächsten Mal wiederholt.
  useEffect(() => {
    if (!userId) return;
    const timer = setInterval(() => void reload(), CHECK_EVERY_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void reload());
    const web = Platform.OS === 'web' && typeof window !== 'undefined';
    const onFocus = () => void reload();
    if (web) window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      sub.remove();
      if (web) window.removeEventListener('focus', onFocus);
    };
  }, [userId, reload]);

  const switchTo = useCallback((id: string) => select(companies, id), [companies, select]);

  const create = useCallback(
    async (name: string) => {
      const { data, error } = await supabase.rpc('company_create', { p_name: name.trim() });
      if (error) return { error: companyErrorText(error.message ?? ''), limit: /company_limit/.test(error.message ?? '') };
      const id = String(data);
      await reload(id);
      return { id };
    },
    [reload],
  );

  const value = useMemo<State | null>(() => {
    if (!currentId) return null;
    return {
      companies,
      currentId,
      current: companies?.list.find((c) => c.id === currentId) ?? null,
      missing,
      canAdd: canAddCompany(companies),
      switchTo,
      reload,
      create,
    };
  }, [companies, currentId, missing, switchTo, reload, create]);

  // Erst wenn klar ist, welche Firma offen ist, Daten laden lassen
  if (!value) return <View style={styles.blank} />;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCompanies(): State {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useCompanies muss innerhalb von CompanyProvider verwendet werden');
  return ctx;
}

/** Name der offenen Firma (eigene erste Firma: aus dem Profil, wie bisher) */
export function useCompanyName(): string | null {
  const { current, currentId } = useCompanies();
  const { profile } = useProfile();
  const { user } = useAuth();
  if (current && !(current.primary && current.role === 'owner')) return current.name;
  // offene Firma (noch) nicht in der Liste, z. B. gerade beigetreten und Liste nicht geladen: nicht
  // den Namen der eigenen Firma zeigen
  if (!current && user && currentId !== user.id) return null;
  return profile?.business_name ?? null;
}

const styles = StyleSheet.create({
  blank: { flex: 1, backgroundColor: Colors.background },
});
