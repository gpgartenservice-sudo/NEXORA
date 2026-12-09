import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAccess } from '@/features/team/team-provider';
import { supabase } from '@/lib/supabase';

import { adsSetup, chooseAds, disconnectAds, finishAds, syncAds, type AdsSetup, type ConnectReply } from './ads-api';
import {
  ADS_COMPANY_FORBIDDEN,
  ADS_CONNECT_ON_PHONE,
  ADS_READ_ONLY,
  adsConnectedMeanwhile,
  adsConnectedMeanwhileText,
  adsDisconnectedText,
  adsReadOnly,
  dayBefore,
  needsSync,
  todayIn,
  type AdsAccount,
  type AdsCampaign,
  type AdsStat,
} from './ads-logic';
import { authorizeAds, readAdsReturn, type AdsAuthOutcome, type AdsReturnParams } from './ads-oauth';

export type AdsMessage = { tone: 'error' | 'success' | 'info'; text: string; setup?: boolean };
export type AdsBusy = 'connect' | 'choose' | 'sync' | 'disconnect' | null;

type State = {
  account: AdsAccount | null;
  campaigns: AdsCampaign[];
  stats: AdsStat[];
  loading: boolean;
  /** Datenbank-Skript für den Bereich Werbung fehlt */
  tablesMissing: boolean;
  /** Ist Google Ads in Supabase eingerichtet und für dieses Konto freigegeben? (null = noch nicht gefragt) */
  setup: AdsSetup | null;
  setupError: string | null;
  /** Verbinden, Werbekonto wählen, Aktualisieren, Trennen erlaubt (Social Media „bearbeiten“) */
  canManage: boolean;
  /** Warum nur ansehen: role = Recht fehlt, company = Server-Funktion sieht eine andere Firma */
  readOnly: 'role' | 'company' | null;
  busy: AdsBusy;
  message: AdsMessage | null;
  clearMessage: () => void;
  loadSetup: () => Promise<void>;
  connect: () => Promise<void>;
  /** Rückkehr von Google (Browser). true = es war eine Rückkehr */
  finishReturn: (params: AdsReturnParams) => Promise<boolean>;
  choose: (customerId: string) => Promise<void>;
  sync: (quiet?: boolean) => Promise<void>;
  /** Zahlen holen, wenn sie älter als ein paar Stunden sind (einmal pro Sitzung) */
  autoSync: () => void;
  disconnect: () => Promise<void>;
  /** Daten neu aus der Datenbank laden (z. B. in der Mac-App, nachdem auf dem Handy verbunden wurde) */
  reload: () => Promise<void>;
};

const Ctx = createContext<State | null>(null);
const MISSING = ['PGRST205', '42P01', 'PGRST106'];
const ACCOUNT_COLUMNS =
  'id,provider,customer_id,login_customer_id,name,currency_code,time_zone,test_account,choices,status,last_error,last_synced_at,created_at,updated_at';
const PAGE = 1000;
const MAX_PAGES = 20;

type Loaded = { account: AdsAccount | null; campaigns: AdsCampaign[]; stats: AdsStat[] } | { missing: true } | { failed: true };

/** Nur die Verbindung der Firma (ohne Kampagnen und Zahlen) – undefined bei Fehler */
async function fetchAccount(companyId: string): Promise<AdsAccount | null | undefined> {
  const a = await supabase
    .from('ads_accounts')
    .select(ACCOUNT_COLUMNS)
    .eq('user_id', companyId)
    .eq('provider', 'google_ads')
    .maybeSingle();
  return a.error ? undefined : ((a.data ?? null) as AdsAccount | null);
}

/**
 * Werbekonto, Kampagnen und Zahlen der letzten 120 Tage der Firma laden (Zahlen seitenweise –
 * max. 1000 Zeilen je Abfrage). user_id = Firma (Skript 20261222090000_konten_pro_firma.sql).
 */
async function fetchAll(companyId: string): Promise<Loaded> {
  if (!companyId) return { account: null, campaigns: [], stats: [] };
  const a = await supabase
    .from('ads_accounts')
    .select(ACCOUNT_COLUMNS)
    .eq('user_id', companyId)
    .eq('provider', 'google_ads')
    .maybeSingle();
  if (a.error) {
    if (MISSING.includes(a.error.code)) return { missing: true };
    console.warn('[Werbung]', a.error);
    return { failed: true };
  }
  const account = (a.data ?? null) as AdsAccount | null;
  if (!account) return { account: null, campaigns: [], stats: [] };
  const since = dayBefore(todayIn(account.time_zone), 120);
  const c = await supabase
    .from('ads_campaigns')
    .select('account_id,campaign_id,name,status,channel,budget_micros')
    .eq('user_id', companyId)
    .eq('account_id', account.id);
  if (c.error) {
    console.warn('[Werbung]', c.error);
    return { failed: true };
  }
  const stats: AdsStat[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const s = await supabase
      .from('ads_campaign_stats')
      .select('account_id,campaign_id,day,impressions,clicks,cost_micros,conversions,conversions_value')
      .eq('user_id', companyId)
      .eq('account_id', account.id)
      .gte('day', since)
      .order('day')
      .order('campaign_id')
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (s.error) {
      console.warn('[Werbung]', s.error);
      return { failed: true };
    }
    stats.push(...((s.data ?? []) as AdsStat[]));
    if ((s.data ?? []).length < PAGE) break;
  }
  return { account, campaigns: (c.data ?? []) as AdsCampaign[], stats };
}

/**
 * Bereich Werbung: verbundenes Google-Ads-Konto, Kampagnen und ihre Zahlen der offenen Firma.
 * userId = ID der Firma. Sehen darf es, wer Social Media sehen darf; verwalten nur mit
 * Social Media „bearbeiten“ (prüft auch die Server-Funktion).
 */
export function AdsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const access = useAccess();
  // useMemo: sonst überspringt der React Compiler den ganzen Provider
  const write = useMemo(() => access.can('social', 'write'), [access]);
  const read = useMemo(() => access.can('social'), [access]);
  const [account, setAccount] = useState<AdsAccount | null>(null);
  const [campaigns, setCampaigns] = useState<AdsCampaign[]>([]);
  const [stats, setStats] = useState<AdsStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [tablesMissing, setTablesMissing] = useState(false);
  const [setup, setSetup] = useState<AdsSetup | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [busy, setBusy] = useState<AdsBusy>(null);
  const [message, setMessage] = useState<AdsMessage | null>(null);
  const autoSynced = useRef(false);
  const accountRef = useRef<AdsAccount | null>(null);
  useEffect(() => {
    accountRef.current = account;
  }, [account]);

  // Antworten, die erst nach einem Firmenwechsel (oder nach dem Schließen) ankommen, gehören
  // zur alten Firma – die werden ignoriert
  const company = useRef(userId);
  const alive = useRef(true);
  useEffect(() => {
    company.current = userId;
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, [userId]);
  const current = useCallback((id: string) => alive.current && company.current === id, []);

  const readOnly = adsReadOnly({ write, companyId: userId, status: setup });
  const canManage = readOnly === null;
  const readOnlyText = readOnly === 'company' ? ADS_COMPANY_FORBIDDEN : ADS_READ_ONLY;

  const apply = useCallback((r: Loaded) => {
    setLoading(false);
    if ('missing' in r) {
      setTablesMissing(true);
      return;
    }
    if ('failed' in r) return;
    setTablesMissing(false);
    setAccount(r.account);
    setCampaigns(r.campaigns);
    setStats(r.stats);
  }, []);

  const reload = useCallback(async () => {
    const id = userId;
    const r = await fetchAll(id);
    if (current(id)) apply(r);
  }, [userId, apply, current]);

  // Firma – oder das Recht „ansehen“ hat sich geändert (z. B. gerade freigegeben): neu laden.
  // Ohne Recht liefert die Datenbank nichts; ein alter Stand „nicht verbunden“ darf nicht stehen bleiben.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchAll(userId).then((r) => {
      if (active) apply(r);
    });
    return () => {
      active = false;
    };
  }, [userId, read, apply]);

  const loadSetup = useCallback(async () => {
    const id = userId;
    const r = await adsSetup();
    if (!current(id)) return;
    if (r.data) {
      setSetup(r.data);
      setSetupError(null);
    } else {
      setSetupError(r.error ?? 'Unbekannter Fehler');
      if (r.setup) setMessage({ tone: 'error', text: r.error ?? '', setup: true });
    }
  }, [userId, current]);

  /** Antwort von finish/choose übernehmen und Erfolg melden */
  const afterConnect = useCallback(
    async (reply: { data?: ConnectReply; error?: string; setup?: boolean }, id: string) => {
      if (!current(id)) return;
      if (!reply.data) {
        setMessage({ tone: 'error', text: reply.error ?? 'Unbekannter Fehler', setup: reply.setup });
        return;
      }
      await reload();
      if (!current(id)) return;
      const { account: acc, warning, choose, campaigns: n, company: savedIn } = reply.data;
      // gespeichert in der Firma, in der das Verbinden begann – hier ist inzwischen eine andere offen
      if (savedIn && savedIn !== id)
        setMessage({
          tone: 'info',
          text: 'Google Ads ist verbunden – bei der Firma, in der du das Verbinden gestartet hast. Wechsle dorthin, um die Zahlen zu sehen.',
        });
      else if (choose) setMessage({ tone: 'info', text: 'Fast geschafft: Wähle aus, welches Werbekonto Lunaxora anzeigen soll.' });
      else if (warning) setMessage({ tone: 'error', text: `Verbunden – aber der erste Abgleich hat nicht geklappt:\n${warning}` });
      else
        setMessage({
          tone: 'success',
          text: `${acc?.name ?? 'Google Ads'} ist verbunden${typeof n === 'number' ? ` – ${n === 1 ? '1 Kampagne' : `${n} Kampagnen`} geladen` : ''}.`,
        });
    },
    [reload, current],
  );

  const finishOutcome = useCallback(
    async (outcome: AdsAuthOutcome, id: string) => {
      if (outcome.kind === 'cancelled' || outcome.kind === 'redirecting') return;
      if (outcome.kind === 'code') {
        // Anmeldung geklappt: immer abschließen – auch wenn inzwischen eine andere Firma offen ist (Mac-App:
        // Google war im Browser offen). Der Server speichert in der Firma, in der das Verbinden begann
        // (steht im signierten state); angezeigt wird nur, solange diese Firma noch offen ist.
        await afterConnect(await finishAds(outcome.code, outcome.state), id);
        return;
      }
      if (!current(id)) return;
      if (outcome.kind === 'phone') {
        // Mac-App: verbunden wird in der Handy-App
        setMessage({ tone: 'info', text: ADS_CONNECT_ON_PHONE });
        return;
      }
      if (outcome.kind === 'error') {
        setMessage({ tone: 'error', text: outcome.error, setup: outcome.setup });
      }
    },
    [afterConnect, current],
  );

  /** Ohne Recht nichts ändern – nur freundlich sagen, warum */
  const refuse = useCallback(() => setMessage({ tone: 'info', text: readOnlyText }), [readOnlyText]);

  const connect = useCallback(async () => {
    if (!canManage) return refuse();
    const id = userId;
    setBusy('connect');
    setMessage(null);
    try {
      // Erst frisch nachsehen: Hat inzwischen jemand anderes (anderes Gerät, Teammitglied) Google Ads für
      // die Firma verbunden? Sonst ersetzte die Anmeldung diese Verbindung still durch die eigene.
      const fresh = await fetchAccount(id);
      if (!current(id)) return;
      if (fresh && adsConnectedMeanwhile(accountRef.current, fresh)) {
        await reload();
        if (current(id)) setMessage({ tone: 'info', text: adsConnectedMeanwhileText(fresh) });
        return;
      }
      await finishOutcome(await authorizeAds(), id);
    } finally {
      if (current(id)) setBusy(null);
    }
  }, [canManage, refuse, userId, finishOutcome, current, reload]);

  const finishReturn = useCallback(
    async (params: AdsReturnParams) => {
      const outcome = readAdsReturn(params);
      if (!outcome) return false;
      if (!canManage) {
        refuse();
        return true;
      }
      const id = userId;
      setBusy('connect');
      try {
        await finishOutcome(outcome, id);
      } finally {
        if (current(id)) setBusy(null);
      }
      return true;
    },
    [canManage, refuse, userId, finishOutcome, current],
  );

  const choose = useCallback(
    async (customerId: string) => {
      if (!canManage) return refuse();
      const id = userId;
      setBusy('choose');
      setMessage(null);
      try {
        await afterConnect(await chooseAds(customerId), id);
      } finally {
        if (current(id)) setBusy(null);
      }
    },
    [canManage, refuse, userId, afterConnect, current],
  );

  const sync = useCallback(
    async (quiet = false) => {
      if (!canManage) {
        if (!quiet) refuse();
        return;
      }
      const id = userId;
      setBusy('sync');
      if (!quiet) setMessage(null);
      try {
        const r = await syncAds();
        if (!current(id)) return;
        if (!r.data) {
          if (!quiet) setMessage({ tone: 'error', text: r.error ?? 'Unbekannter Fehler', setup: r.setup });
          return;
        }
        await reload();
        if (r.data.error && !quiet && current(id)) setMessage({ tone: 'error', text: r.data.error });
      } finally {
        if (current(id)) setBusy(null);
      }
    },
    [canManage, refuse, userId, reload, current],
  );

  // Nur wer verwalten darf, löst den Abgleich aus – alle anderen sehen den letzten Stand
  const autoSync = useCallback(() => {
    if (!canManage || autoSynced.current || !needsSync(accountRef.current, Date.now())) return;
    autoSynced.current = true;
    void sync(true);
  }, [canManage, sync]);

  const disconnect = useCallback(async () => {
    if (!canManage) return refuse();
    const id = userId;
    setBusy('disconnect');
    setMessage(null);
    try {
      const r = await disconnectAds();
      if (!current(id)) return;
      if (!r.data) {
        setMessage({ tone: 'error', text: r.error ?? 'Unbekannter Fehler', setup: r.setup });
        return;
      }
      setAccount(null);
      setCampaigns([]);
      setStats([]);
      // „bei Google zurückgezogen“ nur, wenn der Server es bestätigt (ältere Server-Funktion: wie bisher)
      setMessage({ tone: 'success', text: adsDisconnectedText(r.data.revoked) });
    } finally {
      if (current(id)) setBusy(null);
    }
  }, [canManage, refuse, userId, current]);

  const clearMessage = useCallback(() => setMessage(null), []);

  const value = useMemo<State>(
    () => ({
      account,
      campaigns,
      stats,
      loading,
      tablesMissing,
      setup,
      setupError,
      canManage,
      readOnly,
      busy,
      message,
      clearMessage,
      loadSetup,
      connect,
      finishReturn,
      choose,
      sync,
      autoSync,
      disconnect,
      reload,
    }),
    [
      account,
      campaigns,
      stats,
      loading,
      tablesMissing,
      setup,
      setupError,
      canManage,
      readOnly,
      busy,
      message,
      clearMessage,
      loadSetup,
      connect,
      finishReturn,
      choose,
      sync,
      autoSync,
      disconnect,
      reload,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAds(): State {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAds braucht den AdsProvider');
  return ctx;
}
