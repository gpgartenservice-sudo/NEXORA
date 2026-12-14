/**
 * TikTok & Instagram verbinden – reine Logik (ohne App/Netz, mit Unit-Tests):
 * Videos den Ideen im Content-Board zuordnen, Zahlen übernehmen,
 * Video als neuen Post übernehmen, Follower-Verlauf.
 */
import { toDate, toMs } from '../../lib/dates';
import { charCount, clipChars } from '../../lib/text';
import { roleErrorText } from '../team/roles';

import { stepsFor, type Platform, type PostFormat } from './social-logic';

export type ConnectedPlatform = 'tiktok' | 'instagram';
export const CONNECTED_PLATFORMS: { key: ConnectedPlatform; label: string }[] = [
  { key: 'tiktok', label: 'TikTok' },
  { key: 'instagram', label: 'Instagram' },
];
export const connectedLabel = (p: ConnectedPlatform) => (p === 'tiktok' ? 'TikTok' : 'Instagram');

export type SocialAccount = {
  id: string;
  platform: ConnectedPlatform;
  external_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  profile_url: string | null;
  followers: number | null;
  following: number | null;
  likes: number | null;
  media_count: number | null;
  status: 'ok' | 'reconnect';
  last_error: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AccountStat = {
  account_id: string;
  day: string;
  followers: number | null;
  following: number | null;
  likes: number | null;
  media_count: number | null;
};

export type SocialVideo = {
  id: string;
  account_id: string;
  platform: ConnectedPlatform;
  external_id: string;
  caption: string | null;
  url: string | null;
  thumbnail_url: string | null;
  media_type: 'video' | 'carousel' | 'image' | 'story' | null;
  published_at: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  post_id: string | null;
  auto_link: boolean;
  synced_at: string;
};

/** Was die Zuordnung von einem Post braucht */
export type LinkablePost = {
  id: string;
  title: string;
  caption: string | null;
  hashtags: string | null;
  url: string | null;
  format: PostFormat;
  platforms: Platform[];
  planned_for: string | null;
  published_at: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
};

const DAY = 24 * 60 * 60 * 1000;
const INT_MAX = 2_147_483_647;

// ---------------------------------------------------------------------------
// Ähnlichkeit
// ---------------------------------------------------------------------------

/** Links vergleichbar machen: ohne www, Abfrage, Anker und Schrägstrich am Ende */
export function normalizeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

/**
 * Woran man dasselbe Video erkennt – auch wenn der Link anders aussieht (anderer Nutzername,
 * Abfrage-Teil, www): TikTok-Video-ID, Instagram-Kürzel, sonst der bereinigte Link.
 */
export function contentKey(url: string | null | undefined): string | null {
  const link = normalizeUrl(url);
  if (!link) return null;
  const tiktok = link.match(/^(?:[a-z]+\.)?tiktok\.com\/(?:@[^/]+\/)?(?:video|photo)\/(\d+)/);
  if (tiktok) return `tiktok:${tiktok[1]}`;
  const insta = link.match(/^instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
  if (insta) return `instagram:${insta[1]}`;
  return link;
}

/** Schlüssel eines Videos: aus dem Link, sonst Plattform + ID der Plattform */
export const videoKey = (v: Pick<SocialVideo, 'url' | 'platform' | 'external_id'>): string =>
  contentKey(v.url) ?? `${v.platform}:${v.external_id}`;

/** Schlüssel eines Posts (nur über seinen Link) */
export const postKey = (p: { url: string | null }): string | null => contentKey(p.url);

const syncedMs = (v: SocialVideo) => {
  const ms = toMs(v.synced_at);
  return Number.isNaN(ms) ? 0 : ms;
};

/**
 * Dasselbe Video kann mehrfach gespeichert sein (z. B. nach neuem Verbinden: neues Konto, neue
 * Zeilen). Pro Video bleibt eine Zeile – die zuletzt abgeglichene (aktuelle Zahlen); ihre
 * Zuordnung zur Idee übernimmt sie von einer Kopie, falls sie selbst noch keine hat.
 */
export function dedupeVideos(videos: SocialVideo[]): SocialVideo[] {
  const groups = new Map<string, SocialVideo[]>();
  for (const v of videos) {
    const key = videoKey(v);
    const list = groups.get(key);
    if (list) list.push(v);
    else groups.set(key, [v]);
  }
  const out: SocialVideo[] = [];
  for (const list of groups.values()) {
    if (list.length === 1) {
      out.push(list[0]);
      continue;
    }
    const fresh = [...list].sort((a, b) => syncedMs(b) - syncedMs(a))[0];
    const linked = fresh.post_id ? null : list.find((v) => v.post_id);
    out.push(linked ? { ...fresh, post_id: linked.post_id, auto_link: true } : fresh);
  }
  // Reihenfolge wie geladen (neueste Veröffentlichung zuerst)
  const order = new Map(videos.map((v, i) => [v.id, i]));
  return out.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

/** Alle gespeicherten Zeilen desselben Videos (für Zuordnen/Lösen – sonst käme die Kopie zurück) */
export function sameVideoIds(video: SocialVideo, rows: SocialVideo[]): string[] {
  const key = videoKey(video);
  return [...new Set([video.id, ...rows.filter((v) => videoKey(v) === key).map((v) => v.id)])];
}

/**
 * Zeilen desselben Videos, die noch nicht an „ihrer“ Idee hängen: Hängt eine Kopie an genau
 * einer Idee, sollen alle Kopien dorthin (in der Datenbank). Von Hand gelöste bleiben gelöst.
 */
export function linkRepairs(rows: SocialVideo[]): { ids: string[]; postId: string }[] {
  const groups = new Map<string, SocialVideo[]>();
  for (const v of rows) groups.set(videoKey(v), [...(groups.get(videoKey(v)) ?? []), v]);
  const out: { ids: string[]; postId: string }[] = [];
  for (const list of groups.values()) {
    const postIds = [...new Set(list.map((v) => v.post_id).filter((id): id is string => !!id))];
    if (postIds.length !== 1) continue;
    const ids = list.filter((v) => !v.post_id && v.auto_link).map((v) => v.id);
    if (ids.length) out.push({ ids, postId: postIds[0] });
  }
  return out;
}

const STOP = new Set(
  'und oder aber der die das den dem des ein eine einen einem einer eines ich du er sie es wir ihr mit für von vom zum zur auf aus bei bis nach über unter vor im in am an als auch wie was wer wo so noch nur mal mein meine dein deine sein ist sind war hat habe hast nicht kein keine ganz sehr mehr dass dann denn doch schon jetzt heute hier the and for you your this that with from'.split(
    ' ',
  ),
);

/** Wichtige Wörter eines Textes (klein, ohne Füllwörter, mind. 3 Buchstaben; Hashtags zählen mit) */
export function keywords(text: string | null | undefined): Set<string> {
  const words = (text ?? '')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 3 && !STOP.has(w));
  return new Set(words);
}

/** Übereinstimmung zweier Wortmengen: gemeinsame Wörter und Anteil (bezogen auf die kleinere Menge) */
export function overlap(a: Set<string>, b: Set<string>): { shared: number; score: number } {
  if (!a.size || !b.size) return { shared: 0, score: 0 };
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return { shared, score: shared / Math.min(a.size, b.size) };
}

const postWords = (p: LinkablePost) => keywords(`${p.title} ${p.caption ?? ''} ${p.hashtags ?? ''}`);

// ---------------------------------------------------------------------------
// Zuordnung Video -> Idee
// ---------------------------------------------------------------------------

export type Match = { videoId: string; postId: string; reason: 'url' | 'text' };

/** Welche Plattformen sind je Post schon belegt – und von welchem Video (Schlüssel) */
type Used = Map<string, Map<ConnectedPlatform, string>>;

function usedPlatforms(videos: SocialVideo[]): Used {
  const used: Used = new Map();
  for (const v of videos) {
    if (!v.post_id) continue;
    if (!used.has(v.post_id)) used.set(v.post_id, new Map());
    used.get(v.post_id)!.set(v.platform, videoKey(v));
  }
  return used;
}

/** Hat der Post für diese Plattform schon ein ANDERES Video? (eine Kopie desselben Videos zählt nicht) */
function taken(used: Used, postId: string, video: SocialVideo): boolean {
  const key = used.get(postId)?.get(video.platform);
  return key !== undefined && key !== videoKey(video);
}

function dateOf(p: LinkablePost): number | null {
  const d = p.published_at ?? p.planned_for;
  const ms = toMs(d);
  return Number.isNaN(ms) ? null : ms;
}

type Scored = { post: LinkablePost; shared: number; score: number };

function candidates(video: SocialVideo, posts: LinkablePost[], used: Used): Scored[] {
  const words = keywords(video.caption);
  return posts
    .filter((p) => !taken(used, p.id, video))
    .map((post) => ({ post, ...overlap(words, postWords(post)) }))
    .filter((c) => c.shared > 0)
    .sort((a, b) => b.score - a.score || b.shared - a.shared);
}

/**
 * Neue Videos automatisch der passenden Idee zuordnen – vorsichtig:
 * 1. dasselbe Video (TikTok-Video-ID, Instagram-Kürzel oder gleicher Link), oder
 * 2. Text passt deutlich (mind. 2 gemeinsame Wörter, 60 % Übereinstimmung),
 *    Datum der Idee höchstens 14 Tage entfernt und eindeutig der beste Treffer.
 * Je Idee höchstens ein Video pro Plattform. Von Hand gelöste Zuordnungen bleiben gelöst.
 */
export function matchVideos(videos: SocialVideo[], posts: LinkablePost[]): Match[] {
  const used = usedPlatforms(videos);
  const matches: Match[] = [];
  const open = videos
    .filter((v) => !v.post_id && v.auto_link)
    .sort((a, b) => (a.published_at ?? '').localeCompare(b.published_at ?? ''));
  const take = (video: SocialVideo, post: LinkablePost, reason: Match['reason']) => {
    matches.push({ videoId: video.id, postId: post.id, reason });
    if (!used.has(post.id)) used.set(post.id, new Map());
    used.get(post.id)!.set(video.platform, videoKey(video));
  };
  for (const video of open) {
    const key = videoKey(video);
    const byUrl = posts.find((p) => postKey(p) === key && !taken(used, p.id, video));
    if (byUrl) {
      take(video, byUrl, 'url');
      continue;
    }
    const ms = toMs(video.published_at);
    const when = Number.isNaN(ms) ? null : ms;
    const list = candidates(video, posts, used).filter((c) => {
      if (c.shared < 2 || c.score < 0.6) return false;
      const d = dateOf(c.post);
      return d === null || when === null || Math.abs(d - when) <= 14 * DAY;
    });
    if (!list.length) continue;
    // nicht eindeutig -> lieber nichts zuordnen
    if (list[1] && list[1].score === list[0].score && list[1].shared === list[0].shared) continue;
    take(video, list[0].post, 'text');
  }
  return matches;
}

/** Vorschlag für ein nicht zugeordnetes Video: "Passt zu „…“?" */
export function suggestPost(video: SocialVideo, videos: SocialVideo[], posts: LinkablePost[]): LinkablePost | null {
  const best = candidates(video, posts, usedPlatforms(videos))[0];
  return best && best.score >= 0.34 ? best.post : null;
}

// ---------------------------------------------------------------------------
// Zahlen übernehmen
// ---------------------------------------------------------------------------

export type PostPatch = Partial<
  Pick<LinkablePost, 'views' | 'likes' | 'comments' | 'shares' | 'saves' | 'published_at' | 'url' | 'platforms'>
>;

const sum = (values: (number | null)[]): number | null => {
  const real = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return real.length
    ? Math.min(
        INT_MAX,
        real.reduce((a, b) => a + Number(b), 0),
      )
    : null;
};

/**
 * Zahlen der zugeordneten Videos in den Post übernehmen (bei TikTok + Instagram
 * zusammengezählt). Nur was sich ändert; null = nichts zu tun.
 * Eigene Zahlen werden nur überschrieben, wenn die Plattform einen Wert liefert.
 */
export function postPatchFromVideos(post: LinkablePost, rows: SocialVideo[]): PostPatch | null {
  // dasselbe Video doppelt gespeichert: nur einmal zählen
  const linked = dedupeVideos(rows);
  if (!linked.length) return null;
  const sorted = [...linked].sort((a, b) => (a.published_at ?? '').localeCompare(b.published_at ?? ''));
  const patch: PostPatch = {};
  for (const key of ['views', 'likes', 'comments', 'shares', 'saves'] as const) {
    const total = sum(linked.map((v) => (v[key] === null || v[key] === undefined ? null : Number(v[key]))));
    if (total !== null && total !== post[key]) patch[key] = total;
  }
  const first = sorted.find((v) => v.published_at)?.published_at ?? null;
  if (!post.published_at && first) patch.published_at = first;
  const url = sorted.find((v) => v.url)?.url ?? null;
  if (!post.url && url) patch.url = url;
  const platforms = [...new Set<Platform>([...post.platforms, ...linked.map((v) => v.platform)])];
  if (platforms.length !== post.platforms.length) patch.platforms = platforms;
  return Object.keys(patch).length ? patch : null;
}

// ---------------------------------------------------------------------------
// Video als neuen Post übernehmen
// ---------------------------------------------------------------------------

/** #hashtags aus einem Text */
export function extractHashtags(text: string | null | undefined): string[] {
  return [...new Set((text ?? '').match(/#[\p{L}\p{N}_]+/gu) ?? [])];
}

/** Titel aus der Beschreibung: erste Zeile ohne Hashtags, höchstens 80 Zeichen */
export function captionTitle(
  caption: string | null | undefined,
  platform: ConnectedPlatform,
  publishedAt: string | null,
): string {
  const line =
    (caption ?? '')
      .split('\n')
      .map((l) =>
        l
          .replace(/#[\p{L}\p{N}_]+/gu, '')
          .replace(/\s+/g, ' ')
          .trim(),
      )
      .find((l) => l.length > 0) ?? '';
  // ganze Zeichen zählen – slice() könnte ein Emoji halbieren, das lehnt die Datenbank ab
  if (line) return charCount(line) > 80 ? `${clipChars(line, 77).trimEnd()} …` : line;
  const date =
    toDate(publishedAt)?.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) ?? null;
  return `${connectedLabel(platform)}-${platform === 'tiktok' ? 'Video' : 'Post'}${date ? ` vom ${date}` : ''}`;
}

export const formatOf = (video: SocialVideo): PostFormat =>
  video.media_type === 'carousel'
    ? 'carousel'
    : video.media_type === 'image'
      ? 'image'
      : video.media_type === 'story'
        ? 'story'
        : 'video';

/** Neuer Post (veröffentlicht, alle Schritte erledigt) aus einem Video */
export function postFromVideo(video: SocialVideo) {
  const format = formatOf(video);
  const tags = extractHashtags(video.caption);
  const caption = (video.caption ?? '')
    .replace(/#[\p{L}\p{N}_]+/gu, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  const steps = Object.fromEntries(stepsFor(format).map((s) => [s.key, true]));
  const clamp = (v: number | null) => (v === null || v === undefined ? null : Math.min(INT_MAX, Number(v)));
  return {
    title: captionTitle(video.caption, video.platform, video.published_at),
    format,
    platforms: [video.platform] as Platform[],
    caption: caption || null,
    hashtags: tags.length ? tags.join(' ') : null,
    published_at: video.published_at ?? new Date().toISOString(),
    url: video.url,
    views: clamp(video.views),
    likes: clamp(video.likes),
    comments: clamp(video.comments),
    shares: clamp(video.shares),
    saves: clamp(video.saves),
    ...steps,
  };
}

/** Was beim Übernehmen passiert: Videos, zu denen es schon einen Post gibt, werden nur verknüpft */
export type ImportPlan = { link: { videoId: string; postId: string }[]; create: SocialVideo[] };

/**
 * „Übernehmen“ ohne Doppelte: Gibt es zum Video schon einen Post (gleiches Video im Link),
 * wird es mit diesem verknüpft statt einen zweiten anzulegen. `videos` = ohne Kopien (dedupeVideos).
 */
export function planImport(videos: SocialVideo[], posts: LinkablePost[]): ImportPlan {
  const used = usedPlatforms(videos);
  const plan: ImportPlan = { link: [], create: [] };
  const seen = new Set<string>();
  const open = videos
    .filter((v) => !v.post_id)
    .sort((a, b) => (a.published_at ?? '').localeCompare(b.published_at ?? ''));
  for (const video of open) {
    const key = videoKey(video);
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = posts.find((p) => postKey(p) === key && !taken(used, p.id, video));
    if (existing) {
      plan.link.push({ videoId: video.id, postId: existing.id });
      if (!used.has(existing.id)) used.set(existing.id, new Map());
      used.get(existing.id)!.set(video.platform, key);
    } else {
      plan.create.push(video);
    }
  }
  return plan;
}

// ---------------------------------------------------------------------------
// Doppelte Posts (mehrere Posts zum selben Video)
// ---------------------------------------------------------------------------

/** Was das Zusammenführen von einem Post braucht */
export type MergeablePost = LinkablePost & {
  created_at: string;
  script: string | null;
  followers: number | null;
  step_concept: boolean;
  step_produced: boolean;
  step_edited: boolean;
  step_caption: boolean;
};

/** Nur echte Video-Kennungen machen zwei Posts zu „demselben Video“ – nicht z. B. die eigene Website als Link */
const isVideoId = (key: string | null): key is string => !!key && /^(?:tiktok|instagram):/.test(key);

/**
 * Posts, die zum selben Video gehören (dieselbe TikTok-Video-ID bzw. dasselbe Instagram-Kürzel im
 * Link oder im verknüpften Video), als Gruppen – nur Gruppen mit mehr als einem Post, ältester zuerst.
 */
export function samePostGroups<P extends { id: string; url: string | null; created_at: string }>(
  posts: P[],
  rows: SocialVideo[],
): P[][] {
  const parent = posts.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const byKey = new Map<string, number>();
  const index = new Map(posts.map((p, i) => [p.id, i]));
  const keysOf = new Map<number, string[]>();
  posts.forEach((p, i) => {
    const k = postKey(p);
    keysOf.set(i, isVideoId(k) ? [k] : []);
  });
  for (const v of rows) {
    const i = v.post_id ? index.get(v.post_id) : undefined;
    const k = videoKey(v);
    if (i !== undefined && isVideoId(k)) keysOf.get(i)!.push(k);
  }
  for (const [i, keys] of keysOf) {
    for (const k of keys) {
      const j = byKey.get(k);
      if (j === undefined) byKey.set(k, i);
      else parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, P[]>();
  posts.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]));
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => [...g].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)));
}

type MergeText = 'title' | 'script' | 'caption' | 'hashtags';
type MergeFill = 'script' | 'caption' | 'hashtags' | 'url' | 'planned_for';
const NUMBERS = ['views', 'likes', 'comments', 'shares', 'saves', 'followers'] as const;
const STEPS = ['step_concept', 'step_produced', 'step_edited', 'step_caption'] as const;
const same = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

export type PostMergePatch = Partial<
  Pick<MergeablePost, MergeFill | 'published_at' | 'platforms' | (typeof NUMBERS)[number] | (typeof STEPS)[number]>
>;
export type PostMerge = {
  /** bleibt (der älteste – meist die eigene Idee) */
  keep: string;
  /** wird gelöscht – nur, wenn dabei nichts Eigenes verloren geht */
  drop: string[];
  /** Ergänzungen für den bleibenden Post */
  patch: PostMergePatch;
  /** Videos, die an einem gelöschten Post hingen und an den bleibenden kommen */
  relink: string[];
};

/**
 * Doppelte Posts zum selben Video zusammenführen – vorsichtig: Der älteste bleibt, leere Felder
 * füllt er aus den Kopien, Zahlen nimmt er jeweils die höchsten (sie wachsen nur). Eine Kopie wird
 * nur gelöscht, wenn ihre Texte nichts Eigenes enthalten (leer, gleich oder genau das, was beim
 * Übernehmen aus dem Video entstanden wäre). Sonst bleibt sie stehen.
 */
export function planPostMerge(posts: MergeablePost[], rows: SocialVideo[]): PostMerge[] {
  const merges: PostMerge[] = [];
  for (const group of samePostGroups(posts, rows)) {
    const [keep, ...rest] = group;
    const ids = new Set(group.map((p) => p.id));
    // Texte, die beim Übernehmen aus einem dieser Videos entstehen
    const imported: Record<MergeText, Set<string>> = { title: new Set(), script: new Set(), caption: new Set(), hashtags: new Set() };
    for (const v of rows) {
      if (!v.post_id || !ids.has(v.post_id)) continue;
      const p = postFromVideo(v);
      imported.title.add(same(p.title));
      imported.caption.add(same(p.caption));
      imported.hashtags.add(same(p.hashtags));
    }
    const keyOfGroup = new Set(group.map((p) => postKey(p)).filter(Boolean));
    for (const v of rows) {
      if (!keyOfGroup.has(videoKey(v))) continue;
      const p = postFromVideo(v);
      imported.title.add(same(p.title));
      imported.caption.add(same(p.caption));
      imported.hashtags.add(same(p.hashtags));
    }
    const merged: MergeablePost = { ...keep };
    const drop: MergeablePost[] = [];
    for (const copy of rest) {
      const own = (['title', 'script', 'caption', 'hashtags'] as const).some((f) => {
        const v = same(copy[f]);
        return v !== '' && v !== same(merged[f]) && !imported[f].has(v);
      });
      if (own) continue;
      drop.push(copy);
      for (const f of ['script', 'caption', 'hashtags', 'url', 'planned_for'] as const) {
        if (!merged[f] && copy[f]) merged[f] = copy[f];
      }
      if (copy.published_at && (!merged.published_at || copy.published_at < merged.published_at)) {
        merged.published_at = copy.published_at;
      }
      merged.platforms = [...new Set([...merged.platforms, ...copy.platforms])];
      for (const n of NUMBERS) {
        const a = merged[n];
        const b = copy[n];
        if (typeof b === 'number' && (typeof a !== 'number' || b > a)) merged[n] = b;
      }
      for (const st of STEPS) merged[st] = merged[st] || copy[st];
    }
    if (!drop.length) continue;
    const patch: PostMergePatch = {};
    for (const f of ['script', 'caption', 'hashtags', 'url', 'planned_for', 'published_at'] as const) {
      if (merged[f] !== keep[f]) patch[f] = merged[f];
    }
    if (merged.platforms.length !== keep.platforms.length) patch.platforms = merged.platforms;
    for (const n of NUMBERS) if (merged[n] !== keep[n]) patch[n] = merged[n];
    for (const st of STEPS) if (merged[st] !== keep[st]) patch[st] = merged[st];
    const dropIds = new Set(drop.map((p) => p.id));
    merges.push({
      keep: keep.id,
      drop: [...dropIds],
      patch,
      relink: rows.filter((v) => v.post_id && dropIds.has(v.post_id)).map((v) => v.id),
    });
  }
  return merges;
}

/**
 * Für die Zahlen: Posts zum selben Video nur einmal zählen – es zählt der mit den meisten Aufrufen
 * (der aktuellste Stand). Hilft auch Lesenden, die nichts zusammenführen dürfen.
 */
export function withoutDuplicatePosts<P extends { id: string; url: string | null; created_at: string; views: number | null }>(
  posts: P[],
  rows: SocialVideo[],
): P[] {
  const hidden = new Set<string>();
  for (const group of samePostGroups(posts, rows)) {
    const best = [...group].sort((a, b) => (b.views ?? -1) - (a.views ?? -1))[0];
    for (const p of group) if (p.id !== best.id) hidden.add(p.id);
  }
  return hidden.size ? posts.filter((p) => !hidden.has(p.id)) : posts;
}

// ---------------------------------------------------------------------------
// Follower-Verlauf
// ---------------------------------------------------------------------------

/** Tag als JJJJ-MM-TT, x Tage vor `day` */
export function dayBefore(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
}

/** Follower je Tag (aufsteigend) für die letzten `days` Tage */
export function followerSeries(stats: AccountStat[], accountId: string, today: string, days = 30) {
  const from = dayBefore(today, days - 1);
  return stats
    .filter((s) => s.account_id === accountId && s.day >= from && s.day <= today && s.followers !== null)
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((s) => ({ day: s.day, followers: Number(s.followers) }));
}

/**
 * Zuwachs seit `days` Tagen: aktueller Wert minus Wert an diesem Tag (oder dem
 * letzten davor). Gibt es so alte Werte noch nicht, zählt der älteste vorhandene.
 * null, wenn es nur einen Wert gibt.
 */
export function followerGrowth(
  stats: AccountStat[],
  accountId: string,
  today: string,
  days = 7,
): { delta: number; since: string } | null {
  const mine = stats
    .filter((s) => s.account_id === accountId && s.followers !== null)
    .sort((a, b) => a.day.localeCompare(b.day));
  const latest = mine[mine.length - 1];
  if (!latest || mine.length < 2) return null;
  const cutoff = dayBefore(today, days);
  const base = [...mine].reverse().find((s) => s.day <= cutoff) ?? mine[0];
  if (base === latest) return null;
  return { delta: Number(latest.followers) - Number(base.followers), since: base.day };
}

/** "gerade eben", "vor 5 Min.", "vor 3 Std.", "vor 2 Tagen" */
export function syncAge(iso: string | null, now: number): string {
  if (!iso) return 'noch nie';
  const at = toMs(iso);
  if (Number.isNaN(at)) return 'noch nie';
  const mins = Math.max(0, Math.round((now - at) / 60000));
  if (mins < 1) return 'gerade eben';
  if (mins < 60) return `vor ${mins} Min.`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `vor ${hours} Std.`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'vor 1 Tag' : `vor ${days} Tagen`;
}

/** Sollten die Zahlen neu geholt werden? (ältester Stand älter als `hours`) */
export function needsSync(accounts: SocialAccount[], now: number, hours = 6): boolean {
  return accounts.some((a) => a.status === 'ok' && !(now - toMs(a.last_synced_at) <= hours * 60 * 60 * 1000));
}

// ---------------------------------------------------------------------------
// Konten pro Firma (Skript 20261222090000_konten_pro_firma.sql): Jede Firma hat ihre eigenen
// verbundenen Konten. Ansehen = Team-Recht „Social Media“ lesen, alles andere = bearbeiten.
// ---------------------------------------------------------------------------

/** Hinweis für Teammitglieder, die die Zahlen nur ansehen dürfen */
export const SOCIAL_READ_ONLY =
  'Du kannst die Zahlen ansehen. Verbinden und aktualisieren darf, wer bei Social Media „bearbeiten“ hat.';
export const COMPANY_FORBIDDEN =
  'Du hast keinen Zugriff mehr auf diese Firma. Wechsle die Firma und versuch es nochmal.';

/** Verbinden, Aktualisieren, Zuordnen … ohne das Recht „Social Media bearbeiten“ */
export function socialWriteDenied(): string {
  return roleErrorText('role_forbidden:social') ?? 'Dafür fehlt dir in deiner Rolle im Team das Recht.';
}

/** Fehlercode der Server-Funktion (403 role_forbidden / company_forbidden) → Text, sonst null */
export function accessErrorText(code: string | null | undefined): string | null {
  if (code === 'company_forbidden') return COMPANY_FORBIDDEN;
  if (code && code.startsWith('role_forbidden')) return socialWriteDenied();
  return null;
}

/** Hat der Server das Konto in einer anderen Firma gespeichert als der gerade offenen? */
export function connectedElsewhere(company: string | null | undefined, open: string): boolean {
  return !!company && company !== open;
}

/**
 * Hinweis unter „Mit TikTok verbinden“, wo das Anmeldefenster die Anmeldung des Browsers teilt
 * (Android: Custom Tab im Standard-Browser; Webseite). iPhone (privates Fenster) und Mac-App
 * (frisches Fenster) brauchen ihn nicht. TikTok zeigt dank disable_auto_auth=1 zwar immer die
 * Anmeldeseite, ein Kontowechsel dort ist aber nicht zugesichert. Instagram verlangt ohnehin die
 * Anmeldung (force_reauth) – dort kein Hinweis.
 */
export function switchAccountHint(platform: ConnectedPlatform, sharedBrowserLogin: boolean): string | null {
  if (!sharedBrowserLogin || platform !== 'tiktok') return null;
  return 'Kommt bei TikTok das falsche Konto? Im Browser des Handys (z. B. Chrome oder Samsung Internet) bei TikTok abmelden und noch einmal verbinden.';
}

/** Einleitung über den Konto-Karten: wem die Verbindung gehört (Firmenname, falls bekannt) */
export function accountsIntro(companyName: string | null | undefined, canManage: boolean): string {
  const name = companyName?.trim();
  if (!canManage)
    return `Hier siehst du die TikTok-Zahlen ${name ? `der Firma „${name}“` : 'dieser Firma'} – Follower, Aufrufe und Likes kommen automatisch.`;
  return `Verbinde TikTok – Follower, Aufrufe und Likes kommen dann automatisch. Die Verbindung gehört ${name ? `zur Firma „${name}“` : 'zu dieser Firma'}. Lunaxora liest nur und postet nichts. Instagram folgt.`;
}

/**
 * Vor dem Verbinden frisch nachgesehen: Hat inzwischen jemand anderes (anderes Gerät, Teammitglied)
 * diese Plattform für die Firma verbunden – oder zeigte die Ansicht noch einen alten Stand (z. B. von
 * vor dem Recht „ansehen“)? Dann nicht über die Anmeldung still ersetzen, sondern das Konto zeigen.
 * shown = was die Ansicht gezeigt hat, fresh = Stand der Datenbank. Liefert das schon verbundene Konto
 * oder null (verbinden ist in Ordnung). „Neu verbinden“ (Zugang abgelaufen, so auch angezeigt) bleibt erlaubt.
 */
export function connectedMeanwhile(
  shown: SocialAccount[],
  fresh: SocialAccount[],
  platform: ConnectedPlatform,
): SocialAccount | null {
  const now = fresh.find((a) => a.platform === platform);
  if (!now) return null;
  const before = shown.find((a) => a.platform === platform);
  if (now.status === 'reconnect' && before?.status === 'reconnect') return null;
  return now;
}

/** Meldung dazu: wer schon verbunden ist und wie man wechselt */
export function connectedMeanwhileText(account: SocialAccount): string {
  const label = connectedLabel(account.platform);
  const who = account.username ? `@${account.username}` : (account.display_name ?? '');
  if (account.status === 'reconnect')
    return `${label} ist für diese Firma schon verbunden${who ? ` (${who})` : ''}, der Zugang ist aber abgelaufen. Mit „Neu verbinden“ erneuerst du ihn.`;
  return `${label} ist für diese Firma schon verbunden${who ? `: ${who}` : ''}. Willst du ein anderes Konto verbinden, trenne zuerst das bisherige.`;
}
