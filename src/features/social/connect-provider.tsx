import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAccess } from '@/features/team/team-provider';
import { supabase } from '@/lib/supabase';

import { disconnectAccount, finishConnect, setupStatus, syncAccounts, type SetupStatus } from './connect-api';
import {
  connectedElsewhere,
  connectedLabel,
  connectedMeanwhile,
  connectedMeanwhileText,
  dayBefore,
  dedupeVideos,
  linkRepairs,
  matchVideos,
  needsSync,
  planImport,
  planPostMerge,
  postFromVideo,
  postPatchFromVideos,
  sameVideoIds,
  socialWriteDenied,
  type AccountStat,
  type ConnectedPlatform,
  type SocialAccount,
  type SocialVideo,
} from './connect-logic';
import { authorize, readReturn, type AuthOutcome, type ReturnParams } from './oauth';
import { useSocial } from './social-provider';

export type ConnectMessage = { tone: 'error' | 'success' | 'info'; text: string; setup?: boolean };
export type ConnectBusy = { action: 'connect' | 'sync' | 'disconnect'; platform?: ConnectedPlatform } | null;

type State = {
  accounts: SocialAccount[];
  stats: AccountStat[];
  /** Pro Video eine Zeile (Kopien desselben Videos zusammengefasst) */
  videos: SocialVideo[];
  /** Alle gespeicherten Zeilen, auch Kopien – nur zum Erkennen doppelter Posts */
  videoRows: SocialVideo[];
  loading: boolean;
  /** Datenbank-Skript für verbundene Konten fehlt */
  tablesMissing: boolean;
  /** Welche Plattformen in Supabase eingerichtet sind (null = noch nicht gefragt) */
  setup: SetupStatus | null;
  setupError: string | null;
  busy: ConnectBusy;
  /** Team-Recht „Social Media bearbeiten“: verbinden, aktualisieren, trennen, zuordnen, übernehmen */
  canManage: boolean;
  message: ConnectMessage | null;
  clearMessage: () => void;
  loadSetup: () => Promise<void>;
  connect: (platform: ConnectedPlatform) => Promise<void>;
  /** Rückkehr von der Anmeldeseite (Browser). true = es war eine Rückkehr */
  finishReturn: (params: ReturnParams) => Promise<boolean>;
  sync: (platform?: ConnectedPlatform, quiet?: boolean) => Promise<void>;
  /** Zahlen holen, wenn sie älter als ein paar Stunden sind (einmal pro Sitzung) */
  autoSync: () => void;
  disconnect: (platform: ConnectedPlatform) => Promise<void>;
  linkVideo: (videoId: string, postId: string | null) => Promise<string | undefined>;
  importVideo: (videoId: string) => Promise<{ postId?: string; error?: string }>;
  /** Alle noch nicht zugeordneten Videos/Beiträge als Posts übernehmen */
  importAll: () => Promise<{ count: number; error?: string }>;
  /** Konten, Verlauf und Videos der offenen Firma neu laden (z. B. beim Öffnen der Seite) */
  refresh: () => Promise<void>;
};

const Ctx = createContext<State | null>(null);
const MISSING = ['PGRST205', '42P01', 'PGRST106'];
const ACCOUNT_COLUMNS =
  'id,platform,external_id,username,display_name,avatar_url,profile_url,followers,following,likes,media_count,status,last_error,last_synced_at,created_at,updated_at';
const VIDEO_COLUMNS =
  'id,account_id,platform,external_id,caption,url,thumbnail_url,media_type,published_at,views,likes,comments,shares,saves,post_id,auto_link,synced_at';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;

type Loaded =
  | { accounts: SocialAccount[]; stats: AccountStat[]; videos: SocialVideo[] }
  | { missing: true }
  | { failed: true };

/** Nur die verbundenen Konten der Firma (ohne Verlauf und Videos) – null bei Fehler */
async function fetchAccounts(companyId: string): Promise<SocialAccount[] | null> {
  const a = await supabase.from('social_accounts').select(ACCOUNT_COLUMNS).eq('user_id', companyId);
  return a.error ? null : ((a.data ?? []) as SocialAccount[]);
}

/** Nur die Videos der Firma (frischer Stand vor dem Aufräumen) – null bei Fehler */
async function fetchRows(companyId: string): Promise<SocialVideo[] | null> {
  const v = await supabase
    .from('social_videos')
    .select(VIDEO_COLUMNS)
    .eq('user_id', companyId)
    .order('published_at', { ascending: false })
    .limit(300);
  return v.error ? null : ((v.data ?? []) as SocialVideo[]);
}

/** Konten, Follower-Verlauf (120 Tage) und Videos der Firma laden */
async function fetchAll(companyId: string): Promise<Loaded> {
  const [a, s, v] = await Promise.all([
    supabase.from('social_accounts').select(ACCOUNT_COLUMNS).eq('user_id', companyId).order('platform'),
    supabase
      .from('social_account_stats')
      .select('account_id,day,followers,following,likes,media_count')
      .eq('user_id', companyId)
      .gte('day', dayBefore(today(), 120))
      .order('day'),
    supabase
      .from('social_videos')
      .select(VIDEO_COLUMNS)
      .eq('user_id', companyId)
      .order('published_at', { ascending: false })
      .limit(300),
  ]);
  const err = a.error ?? s.error ?? v.error;
  if (err) {
    if (MISSING.includes(err.code)) return { missing: true };
    console.warn('[Social-Konten]', err);
    return { failed: true };
  }
  return {
    accounts: (a.data ?? []) as SocialAccount[],
    stats: (s.data ?? []) as AccountStat[],
    videos: (v.data ?? []) as SocialVideo[],
  };
}

/**
 * Verbundene Konten (TikTok, Instagram), Follower-Verlauf und Videos – samt Zuordnung zu den Ideen.
 * Konten pro Firma (Skript 20261222090000_konten_pro_firma.sql): `userId` = ID der offenen Firma
 * (useWorkspaceId). Ansehen = Team-Recht „Social Media“ lesen; verbinden, aktualisieren, trennen und
 * zuordnen nur mit „bearbeiten“ (prüft auch der Server). Antworten, die nach einem Firmenwechsel
 * ankommen, werden verworfen – sonst landeten Videos der alten Firma in der Ansicht der neuen.
 */
export function SocialConnectProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const social = useSocial();
  const access = useAccess();
  const canManage = access.can('social', 'write');
  const canRead = access.can('social');
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [stats, setStats] = useState<AccountStat[]>([]);
  /** Alle gespeicherten Zeilen – dasselbe Video kann mehrfach dabei sein (z. B. nach neuem Verbinden) */
  const [rows, setRows] = useState<SocialVideo[]>([]);
  /** Pro Video eine Zeile – das sehen Ansicht und Zahlen */
  const videos = useMemo(() => dedupeVideos(rows), [rows]);
  const [loading, setLoading] = useState(true);
  const [tablesMissing, setTablesMissing] = useState(false);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [busy, setBusy] = useState<ConnectBusy>(null);
  const [message, setMessage] = useState<ConnectMessage | null>(null);
  const autoSynced = useRef(false);

  // andere Firma (ohne neu aufgebaut zu werden): Stand der alten Firma sofort weg
  const [shownFor, setShownFor] = useState(userId);
  if (shownFor !== userId) {
    setShownFor(userId);
    setAccounts([]);
    setStats([]);
    setRows([]);
    setLoading(true);
    setTablesMissing(false);
    setBusy(null);
    setMessage(null);
  }

  // Für welche Firma gilt dieser Stand – und gibt es den Provider noch?
  const company = useRef(userId);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  /** Gilt ein Ablauf, der für Firma `id` begonnen hat, noch? */
  const current = useCallback((id: string) => alive.current && company.current === id, []);

  // immer der aktuelle Stand für asynchrone Abläufe
  const live = useRef({ social, accounts, videos, rows, canManage });
  useEffect(() => {
    live.current = { social, accounts, videos, rows, canManage };
  }, [social, accounts, videos, rows, canManage]);
  /** Aufräumen/Zuordnen nacheinander – nie zweimal gleichzeitig (sonst doppelte Änderungen) */
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** Geladene Daten übernehmen; liefert die Videos (null bei Fehler) */
  const apply = useCallback((r: Loaded): SocialVideo[] | null => {
    setLoading(false);
    if ('missing' in r) {
      setTablesMissing(true);
      return null;
    }
    if ('failed' in r) return null;
    setTablesMissing(false);
    setAccounts(r.accounts);
    setStats(r.stats);
    setRows(r.videos);
    return r.videos;
  }, []);

  /** Konten, Verlauf und Videos der Firma `id` (neu) laden; null = Fehler oder Firma inzwischen gewechselt */
  const reload = useCallback(
    async (id: string) => {
      const r = await fetchAll(id);
      return current(id) ? apply(r) : null;
    },
    [apply, current],
  );

  // Firma (gewechselt) – oder das Recht „ansehen“ hat sich geändert (z. B. gerade freigegeben) → ihre
  // Konten laden. Ohne Recht liefert die Datenbank nichts; ein alter Stand „nicht verbunden“ darf nicht
  // stehen bleiben (sonst ersetzte „Verbinden“ womöglich die Verbindung der Firma).
  useEffect(() => {
    company.current = userId;
    autoSynced.current = false;
    if (!userId) return;
    let active = true;
    fetchAll(userId).then((r) => {
      if (active && current(userId)) apply(r);
    });
    return () => {
      active = false;
    };
  }, [userId, canRead, apply, current]);

  const refresh = useCallback(async () => {
    if (userId) await reload(userId);
  }, [userId, reload]);

  /**
   * Aufräumen und zuordnen (nur mit Bearbeiten-Recht), immer nacheinander:
   * 1. Kopien desselben Videos an die Idee hängen, an der schon eine Kopie hängt
   * 2. doppelte Posts zum selben Video zusammenführen (nur wenn nichts Eigenes verloren geht)
   * 3. neue Videos den passenden Ideen zuordnen
   * 4. Zahlen der Videos in die Posts übernehmen (jedes Video zählt einmal)
   */
  const applyLinks = useCallback(
    (list: SocialVideo[], id: string): Promise<number> => {
      const run = async (): Promise<number> => {
        const { social: s, canManage: may } = live.current;
        if (!may || !current(id)) return 0;
        // frisch aus der Datenbank: ein vorheriger Durchgang kann inzwischen etwas geändert haben
        let next = (await fetchRows(id)) ?? list;
        if (!current(id)) return 0;
        const setPost = (ids: string[], postId: string | null) => {
          const set = new Set(ids);
          next = next.map((v) => (set.has(v.id) ? { ...v, post_id: postId, auto_link: postId !== null || v.auto_link } : v));
        };

        for (const fix of linkRepairs(next)) {
          if (!current(id)) return 0;
          const { error } = await supabase.from('social_videos').update({ post_id: fix.postId }).in('id', fix.ids).eq('user_id', id);
          if (!error) setPost(fix.ids, fix.postId);
        }

        let posts = s.posts;
        for (const merge of planPostMerge(posts, next)) {
          if (!current(id)) return 0;
          if (merge.relink.length) {
            const { error } = await supabase
              .from('social_videos')
              .update({ post_id: merge.keep })
              .in('id', merge.relink)
              .eq('user_id', id);
            // Videos nicht umhängen können → Kopie nicht löschen (sonst wären sie lose)
            if (error) continue;
            setPost(merge.relink, merge.keep);
          }
          if (Object.keys(merge.patch).length) {
            const r = await s.updatePost(merge.keep, merge.patch);
            if (r.error) continue;
            if (r.data) posts = posts.map((p) => (p.id === merge.keep ? r.data! : p));
          }
          for (const dropId of merge.drop) {
            const r = await s.deletePost(dropId);
            if (!r.error) posts = posts.filter((p) => p.id !== dropId);
          }
        }

        let linked = 0;
        for (const m of matchVideos(dedupeVideos(next), posts)) {
          if (!current(id)) return linked;
          const video = next.find((v) => v.id === m.videoId);
          const ids = video ? sameVideoIds(video, next).filter((vid) => !next.find((v) => v.id === vid)?.post_id) : [m.videoId];
          const { error } = await supabase.from('social_videos').update({ post_id: m.postId }).in('id', ids).eq('user_id', id);
          if (error) continue;
          linked++;
          setPost(ids, m.postId);
        }
        if (!current(id)) return linked;
        setRows(next);
        const byPost = new Map<string, SocialVideo[]>();
        for (const v of next) if (v.post_id) byPost.set(v.post_id, [...(byPost.get(v.post_id) ?? []), v]);
        for (const [postId, list2] of byPost) {
          if (!current(id)) break;
          const post = posts.find((p) => p.id === postId);
          if (!post) continue;
          const patch = postPatchFromVideos(post, list2);
          if (patch) await s.updatePost(postId, patch);
        }
        return linked;
      };
      const job = queue.current.then(run, run);
      queue.current = job.catch(() => undefined);
      return job;
    },
    [current],
  );

  // Einmal pro Firma nach dem Laden aufräumen (doppelte Posts/Kopien) – auch ohne neuen Abgleich
  const tidied = useRef('');
  useEffect(() => {
    if (loading || social.loading || !canManage || !userId || tidied.current === userId) return;
    tidied.current = userId;
    void applyLinks(live.current.rows, userId);
  }, [loading, social.loading, canManage, userId, applyLinks]);

  const loadSetup = useCallback(async () => {
    const r = await setupStatus();
    if (r.data) {
      setSetup(r.data);
      setSetupError(null);
    } else {
      setSetupError(r.error ?? 'Unbekannter Fehler');
    }
  }, []);

  const finish = useCallback(
    async (outcome: Extract<AuthOutcome, { kind: 'code' }>) => {
      const id = userId;
      setBusy({ action: 'connect', platform: outcome.platform });
      // Der Server speichert das Konto in der Firma, in der das Verbinden begann (steht im Anmelde-Code)
      const r = await finishConnect(outcome.platform, outcome.code, outcome.state);
      // Firma inzwischen gewechselt: Die neue Firma lädt ihre eigenen Konten – hier nichts mehr anzeigen
      if (!current(id)) return;
      if (!r.data) {
        setMessage({ tone: 'error', text: r.error ?? 'Unbekannter Fehler', setup: r.setup });
        setBusy(null);
        return;
      }
      const elsewhere = connectedElsewhere(r.data.company, id);
      const vids = await reload(id);
      if (!current(id)) return;
      if (elsewhere) {
        // z. B. im Browser in einem anderen Tab die Firma gewechselt
        setMessage({
          tone: 'info',
          text: `${connectedLabel(outcome.platform)} ist verbunden – bei der Firma, in der du das Verbinden gestartet hast. Wechsle dorthin, um die Zahlen zu sehen.`,
        });
        setBusy(null);
        return;
      }
      const linked = vids ? await applyLinks(vids, id) : 0;
      if (!current(id)) return;
      const acc = r.data.account;
      const who = acc.username ? `@${acc.username}` : (acc.display_name ?? '');
      setMessage(
        r.data.warning
          ? {
              tone: 'error',
              text: `${connectedLabel(outcome.platform)} ist verbunden, aber die Zahlen kamen nicht an.\n\n${r.data.warning}`,
            }
          : {
              tone: 'success',
              text: `${connectedLabel(outcome.platform)} verbunden${who ? `: ${who}` : ''} – ${plural(r.data.videos, outcome.platform === 'tiktok' ? 'Video' : 'Beitrag', outcome.platform === 'tiktok' ? 'Videos' : 'Beiträge')} geladen${linked ? `, ${plural(linked, 'davon einer Idee zugeordnet', 'davon Ideen zugeordnet')}` : ''}.`,
            },
      );
      setBusy(null);
    },
    [userId, current, reload, applyLinks],
  );

  const connect = useCallback(
    async (platform: ConnectedPlatform) => {
      if (!live.current.canManage) return setMessage({ tone: 'error', text: socialWriteDenied() });
      const id = userId;
      setMessage(null);
      setBusy({ action: 'connect', platform });
      // Erst frisch nachsehen: Hat inzwischen jemand anderes (anderes Gerät, Teammitglied) diese Plattform
      // für die Firma verbunden? Sonst ersetzte die Anmeldung diese Verbindung still durch die eigene.
      const fresh = await fetchAccounts(id);
      if (!current(id)) return;
      const already = fresh ? connectedMeanwhile(live.current.accounts, fresh, platform) : null;
      if (already) {
        await reload(id);
        if (!current(id)) return;
        setMessage({ tone: 'info', text: connectedMeanwhileText(already) });
        setBusy(null);
        return;
      }
      const outcome = await authorize(platform);
      if (outcome.kind === 'redirecting') return; // Seite wechselt zur Anmeldung
      // Anmeldung geklappt: immer abschließen – auch wenn inzwischen eine andere Firma offen ist
      // (finish speichert dann still in der Firma, in der das Verbinden begann)
      if (outcome.kind === 'code') return finish(outcome);
      if (!current(id)) return;
      if (outcome.kind === 'error') setMessage({ tone: 'error', text: outcome.error, setup: outcome.setup });
      setBusy(null);
    },
    [userId, current, finish, reload],
  );

  const finishReturn = useCallback(
    async (params: ReturnParams) => {
      const outcome = readReturn(params);
      if (!outcome) return false;
      if (outcome.kind === 'error') setMessage({ tone: 'error', text: outcome.error, setup: outcome.setup });
      if (outcome.kind === 'code') await finish(outcome);
      return true;
    },
    [finish],
  );

  const sync = useCallback(
    async (platform?: ConnectedPlatform, quiet = false) => {
      if (!live.current.canManage) {
        if (!quiet) setMessage({ tone: 'error', text: socialWriteDenied() });
        return;
      }
      const id = userId;
      setBusy({ action: 'sync', platform });
      if (!quiet) setMessage(null);
      const r = await syncAccounts(platform);
      if (!current(id)) return;
      if (!r.data) {
        if (!quiet || r.setup) setMessage({ tone: 'error', text: r.error ?? 'Unbekannter Fehler', setup: r.setup });
        setBusy(null);
        return;
      }
      const vids = await reload(id);
      if (!current(id)) return;
      const linked = vids ? await applyLinks(vids, id) : 0;
      if (!current(id)) return;
      const failed = r.data.results.filter((x) => x.error);
      if (failed.length) {
        setMessage({
          tone: 'error',
          text: failed
            .map(
              (f) =>
                `${connectedLabel(f.platform)}: ${f.error === 'not_configured' ? 'In Supabase fehlen die Geheimnisse für diese Plattform.' : f.error}`,
            )
            .join('\n'),
        });
      } else if (!quiet) {
        const count = r.data.results.reduce((n, x) => n + (x.videos ?? 0), 0);
        setMessage({
          tone: 'success',
          text: `Zahlen aktualisiert – ${plural(count, 'Video/Beitrag', 'Videos/Beiträge')}${linked ? `, ${plural(linked, 'neu zugeordnet', 'neu zugeordnet')}` : ''}.`,
        });
      }
      setBusy(null);
    },
    [userId, current, reload, applyLinks],
  );

  // Abgleich schreibt Zahlen – nur mit Bearbeiten-Recht (Lesende sehen den letzten Stand)
  const autoSync = useCallback(() => {
    if (autoSynced.current || loading || !live.current.canManage) return;
    autoSynced.current = true;
    if (needsSync(live.current.accounts, Date.now())) void sync(undefined, true);
  }, [loading, sync]);

  const disconnect = useCallback(
    async (platform: ConnectedPlatform) => {
      if (!live.current.canManage) return setMessage({ tone: 'error', text: socialWriteDenied() });
      const id = userId;
      setBusy({ action: 'disconnect', platform });
      setMessage(null);
      const r = await disconnectAccount(platform);
      if (!current(id)) return;
      if (!r.data) {
        setMessage({ tone: 'error', text: r.error ?? 'Unbekannter Fehler', setup: r.setup });
      } else {
        await reload(id);
        if (!current(id)) return;
        setMessage({
          tone: 'info',
          text: `${connectedLabel(platform)} ist getrennt. Deine Posts und ihre Zahlen bleiben erhalten.`,
        });
      }
      setBusy(null);
    },
    [userId, current, reload],
  );

  const linkVideo = useCallback(
    async (videoId: string, postId: string | null): Promise<string | undefined> => {
      const { videos: list, rows: all, social: s, canManage: may } = live.current;
      if (!may) return socialWriteDenied();
      const id = userId;
      const video = list.find((v) => v.id === videoId);
      if (!video) return 'Dieses Video gibt es nicht mehr.';
      // alle gespeicherten Kopien desselben Videos – sonst hinge eine Kopie noch an der alten Idee
      const ids = sameVideoIds(video, all);
      const { error } = await supabase
        .from('social_videos')
        .update({ post_id: postId, auto_link: postId !== null })
        .in('id', ids)
        .eq('user_id', id);
      if (!current(id)) return undefined;
      if (error) return `Die Zuordnung konnte nicht gespeichert werden.\n\nTechnische Details: ${error.message}`;
      const changed = new Set(ids);
      const next = all.map((v) => (changed.has(v.id) ? { ...v, post_id: postId, auto_link: postId !== null } : v));
      setRows(next);
      // Zahlen in die betroffenen Posts (beim Lösen bleiben die bisherigen Zahlen stehen)
      for (const pid of [postId, video.post_id]) {
        if (!pid || !current(id)) continue;
        const post = s.posts.find((p) => p.id === pid);
        const patch = post
          ? postPatchFromVideos(
              post,
              next.filter((v) => v.post_id === pid),
            )
          : null;
        if (patch) {
          const r = await s.updatePost(pid, patch);
          if (r.error) return r.error;
        }
      }
      return undefined;
    },
    [userId, current],
  );

  const importVideo = useCallback(
    async (videoId: string) => {
      if (!live.current.canManage) return { error: socialWriteDenied() };
      const id = userId;
      const video = live.current.videos.find((v) => v.id === videoId);
      if (!video) return { error: 'Dieses Video gibt es nicht mehr.' };
      // Gibt es zu diesem Video schon einen Post? Dann nur verknüpfen – kein zweiter Post
      const existing = planImport(live.current.videos, live.current.social.posts).link.find((l) => l.videoId === videoId);
      if (existing) {
        const error = await linkVideo(videoId, existing.postId);
        return error ? { error } : { postId: existing.postId };
      }
      const created = await live.current.social.createPost(postFromVideo(video));
      if (!current(id)) return {};
      if (!created.data) return { error: created.error };
      const error = await linkVideo(videoId, created.data.id);
      return error ? { error } : { postId: created.data.id };
    },
    [userId, current, linkVideo],
  );

  const importAll = useCallback(async (): Promise<{ count: number; error?: string }> => {
    const { videos: list, rows: all, social: s, canManage: may } = live.current;
    if (!may) return { count: 0, error: socialWriteDenied() };
    const id = userId;
    // Videos, zu denen es schon einen Post gibt, nur verknüpfen – für die übrigen Posts anlegen
    const plan = planImport(list, s.posts);
    if (!plan.link.length && !plan.create.length) return { count: 0 };
    const created = plan.create.length ? await s.createPosts(plan.create.map(postFromVideo)) : { data: [] };
    if (!current(id)) return { count: 0 };
    const posts = created.data ?? [];
    // Posts kommen in derselben Reihenfolge zurück – zur Sicherheit über den Link abgleichen
    const pairs = [
      ...plan.link.map((l) => ({ video: list.find((v) => v.id === l.videoId)!, postId: l.postId })),
      ...plan.create
        .map((v, i) => {
          const byUrl = v.url ? posts.find((p) => p.url === v.url) : undefined;
          return { video: v, postId: (byUrl ?? posts[i])?.id };
        })
        .filter((x): x is { video: SocialVideo; postId: string } => !!x.postId),
    ].filter((x) => !!x.video);
    const linked = new Map<string, string>();
    let failed = 0;
    for (let i = 0; i < pairs.length; i += 10) {
      if (!current(id)) return { count: 0 };
      const batch = pairs.slice(i, i + 10);
      const results = await Promise.all(
        batch.map(({ video, postId }) => {
          const ids = sameVideoIds(video, all);
          return supabase
            .from('social_videos')
            .update({ post_id: postId, auto_link: true })
            .in('id', ids)
            .eq('user_id', id)
            .then((r) => ({ ...r, ids, postId }));
        }),
      );
      for (const r of results) {
        if (r.error) failed++;
        else for (const vid of r.ids) linked.set(vid, r.postId);
      }
    }
    if (!current(id)) return { count: 0 };
    setRows((shown) =>
      shown.map((v) => (linked.has(v.id) ? { ...v, post_id: linked.get(v.id)!, auto_link: true } : v)),
    );
    const error =
      created.error ??
      (failed ? `${failed} ${failed === 1 ? 'Video konnte' : 'Videos konnten'} nicht verknüpft werden – versuch es gleich noch einmal.` : undefined);
    return { count: posts.length + plan.link.length, error };
  }, [userId, current]);

  const value = useMemo<State>(
    () => ({
      accounts,
      stats,
      videos,
      videoRows: rows,
      loading,
      tablesMissing,
      setup,
      setupError,
      busy,
      canManage,
      message,
      clearMessage: () => setMessage(null),
      loadSetup,
      connect,
      finishReturn,
      sync,
      autoSync,
      disconnect,
      linkVideo,
      importVideo,
      importAll,
      refresh,
    }),
    [
      accounts,
      stats,
      videos,
      rows,
      loading,
      tablesMissing,
      setup,
      setupError,
      busy,
      canManage,
      message,
      loadSetup,
      connect,
      finishReturn,
      sync,
      autoSync,
      disconnect,
      linkVideo,
      importVideo,
      importAll,
      refresh,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSocialConnect(): State {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSocialConnect muss innerhalb von SocialConnectProvider verwendet werden');
  return ctx;
}
