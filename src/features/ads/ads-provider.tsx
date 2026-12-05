import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { supabase } from '@/lib/supabase';

import { adsSetup, chooseAds, disconnectAds, finishAds, syncAds, type AdsSetup, type ConnectReply } from './ads-api';
import { dayBefore, needsSync, todayIn, type AdsAccount, type AdsCampaign, type AdsStat } from './ads-logic';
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
  /** Daten neu aus der Datenbank laden (z. B. wenn in der Mac-App nach dem Verbinden im Browser) */
  reload: () => Promise<void>;
};

const Ctx = createContext<State | null>(null);
const MISSING = ['PGRST205', '42P01', 'PGRST106'];
const ACCOUNT_COLUMNS =
  'id,provider,customer_id,login_customer_id,name,currency_code,time_zone,test_account,choices,status,last_error,last_synced_at,created_at,updated_at';
const PAGE = 1000;
const MAX_PAGES = 20;

type Loaded = { account: AdsAccount | null; campaigns: AdsCampaign[]; stats: AdsStat[] } | { missing: true } | { failed: true };

/** Werbekonto, Kampagnen und Zahlen der letzten 120 Tage laden (Zahlen seitenweise – max. 1000 Zeilen je Abfrage) */
async function fetchAll(): Promise<Loaded> {
  const a = await supabase.from('ads_accounts').select(ACCOUNT_COLUMNS).eq('provider', 'google_ads').maybeSingle();
  if (a.error) {
    if (MISSING.includes(a.error.code)) return { missing: true };
    console.warn('[Werbung]', a.error);
    return { failed: true };
  }
  const account = (a.data ?? null) as AdsAccount | null;
  if (!account) return { account: null, campaigns: [], stats: [] };
  const since = dayBefore(todayIn(account.time_zone), 120);
  const c = await supabase.from('ads_campaigns').select('account_id,campaign_id,name,status,channel,budget_micros').eq('account_id', account.id);
  if (c.error) {
    console.warn('[Werbung]', c.error);
    return { failed: true };
  }
  const stats: AdsStat[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const s = await supabase
      .from('ads_campaign_stats')
      .select('account_id,campaign_id,day,impressions,clicks,cost_micros,conversions,conversions_value')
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

/** Bereich Werbung: verbundenes Google-Ads-Konto, Kampagnen und ihre Zahlen. */
export function AdsProvider({ userId, children }: { userId: string; children: ReactNode }) {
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

  const reload = useCallback(async () => apply(await fetchAll()), [apply]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchAll().then((r) => {
      if (active) apply(r);
    });
    return () => {
      active = false;
    };
  }, [userId, apply]);

  const loadSetup = useCallback(async () => {
    const r = await adsSetup();
    if (r.data) {
      setSetup(r.data);
      setSetupError(null);
    } else {
      setSetupError(r.error ?? 'Unbekannter Fehler');
      if (r.setup) setMessage({ tone: 'error', text: r.error ?? '', setup: true });
    }
  }, []);

  /** Antwort von finish/choose übernehmen und Erfolg melden */
  const afterConnect = useCallback(
    async (reply: { data?: ConnectReply; error?: string; setup?: boolean }) => {
      if (!reply.data) {
        setMessage({ tone: 'error', text: reply.error ?? 'Unbekannter Fehler', setup: reply.setup });
        return;
      }
      await reload();
      const { account: acc, warning, choose, campaigns: n } = reply.data;
      if (choose) setMessage({ tone: 'info', text: 'Fast geschafft: Wähle aus, welches Werbekonto Lunaxora anzeigen soll.' });
      else if (warning) setMessage({ tone: 'error', text: `Verbunden – aber der erste Abgleich hat nicht geklappt:\n${warning}` });
      else
        setMessage({
          tone: 'success',
          text: `${acc?.name ?? 'Google Ads'} ist verbunden${typeof n === 'number' ? ` – ${n === 1 ? '1 Kampagne' : `${n} Kampagnen`} geladen` : ''}.`,
        });
    },
    [reload],
  );

  const finishOutcome = useCallback(
    async (outcome: AdsAuthOutcome) => {
      if (outcome.kind === 'cancelled' || outcome.kind === 'redirecting') return;
      if (outcome.kind === 'browser') {
        setMessage({
          tone: 'info',
          text: 'Im Browser hat sich Lunaxora geöffnet: Melde dich dort an und verbinde Google Ads. Danach tippst du hier auf „Neu laden“.',
        });
        return;
      }
      if (outcome.kind === 'error') {
        setMessage({ tone: 'error', text: outcome.error, setup: outcome.setup });
        return;
      }
      await afterConnect(await finishAds(outcome.code, outcome.state));
    },
    [afterConnect],
  );

  const connect = useCallback(async () => {
    setBusy('connect');
    setMessage(null);
    try {
      await finishOutcome(await authorizeAds());
    } finally {
      setBusy(null);
    }
  }, [finishOutcome]);

  const finishReturn = useCallback(
    async (params: AdsReturnParams) => {
      const outcome = readAdsReturn(params);
      if (!outcome) return false;
      setBusy('connect');
      try {
        await finishOutcome(outcome);
      } finally {
        setBusy(null);
      }
      return true;
    },
    [finishOutcome],
  );

  const choose = useCallback(
    async (customerId: string) => {
      setBusy('choose');
      setMessage(null);
      try {
        await afterConnect(await chooseAds(customerId));
      } finally {
        setBusy(null);
      }
    },
    [afterConnect],
  );

  const sync = useCallback(
    async (quiet = false) => {
      setBusy('sync');
      if (!quiet) setMessage(null);
      try {
        const r = await syncAds();
        if (!r.data) {
          if (!quiet) setMessage({ tone: 'error', text: r.error ?? 'Unbekannter Fehler', setup: r.setup });
          return;
        }
        await reload();
        if (r.data.error && !quiet) setMessage({ tone: 'error', text: r.data.error });
      } finally {
        setBusy(null);
      }
    },
    [reload],
  );

  const autoSync = useCallback(() => {
    if (autoSynced.current || !needsSync(accountRef.current, Date.now())) return;
    autoSynced.current = true;
    void sync(true);
  }, [sync]);

  const disconnect = useCallback(async () => {
    setBusy('disconnect');
    setMessage(null);
    try {
      const r = await disconnectAds();
      if (!r.data) {
        setMessage({ tone: 'error', text: r.error ?? 'Unbekannter Fehler', setup: r.setup });
        return;
      }
      setAccount(null);
      setCampaigns([]);
      setStats([]);
      setMessage({ tone: 'success', text: 'Google Ads ist getrennt. Der Zugang wurde auch bei Google zurückgezogen.' });
    } finally {
      setBusy(null);
    }
  }, []);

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
    [account, campaigns, stats, loading, tablesMissing, setup, setupError, busy, message, clearMessage, loadSetup, connect, finishReturn, choose, sync, autoSync, disconnect, reload],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAds(): State {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAds braucht den AdsProvider');
  return ctx;
}
