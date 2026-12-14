// Unit-Tests: dasselbe TikTok-Video nur einmal – Kopien nach neuem Verbinden, doppelte Posts, Zahlen.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  contentKey,
  dedupeVideos,
  linkRepairs,
  matchVideos,
  planImport,
  planPostMerge,
  postFromVideo,
  postPatchFromVideos,
  sameVideoIds,
  withoutDuplicatePosts,
} from '../../src/features/social/connect-logic.ts';
import { summarizeMetrics } from '../../src/features/social/social-logic.ts';

const post = (o) => ({
  id: 'p1',
  title: 'Idee',
  caption: null,
  script: null,
  hashtags: null,
  url: null,
  format: 'video',
  platforms: [],
  planned_for: null,
  published_at: null,
  views: null,
  likes: null,
  comments: null,
  shares: null,
  saves: null,
  followers: null,
  step_concept: false,
  step_produced: false,
  step_edited: false,
  step_caption: false,
  created_at: '2026-11-01T10:00:00Z',
  ...o,
});
const video = (o) => ({
  id: 'v1',
  account_id: 'a1',
  platform: 'tiktok',
  external_id: '7441',
  caption: 'Komm JETZT in die Warteliste #lunaxora',
  url: 'https://www.tiktok.com/@lunaxora/video/7441?is_from_webapp=1',
  thumbnail_url: null,
  media_type: 'video',
  published_at: '2026-11-10T17:00:00.000Z',
  views: 5130,
  likes: 200,
  comments: 10,
  shares: 5,
  saves: 3,
  post_id: null,
  auto_link: true,
  synced_at: '2026-12-14T08:00:00Z',
  ...o,
});

test('Video-Kennung: gleiche TikTok-ID trotz anderem Nutzernamen, Abfrage oder www', () => {
  assert.equal(contentKey('https://www.tiktok.com/@lunaxora/video/7441?lang=de'), 'tiktok:7441');
  assert.equal(contentKey('https://tiktok.com/@nexora/video/7441/'), 'tiktok:7441');
  assert.equal(contentKey('https://m.tiktok.com/v/7441'), 'm.tiktok.com/v/7441', 'unbekanntes Muster: bereinigter Link');
  assert.equal(contentKey('https://www.instagram.com/reel/AbC_1/?igsh=x'), 'instagram:AbC_1');
  assert.equal(contentKey('https://instagram.com/lunaxora/p/AbC_1'), 'instagram:AbC_1');
  assert.equal(contentKey('https://lunaxora.de/'), 'lunaxora.de');
  assert.equal(contentKey(null), null);
  assert.equal(contentKey('kein Link'), null);
});

test('Kopien desselben Videos (neu verbunden): eine Zeile, aktuelle Zahlen, Zuordnung bleibt', () => {
  const old = video({ id: 'old', account_id: 'a-alt', views: 451, post_id: 'p1', synced_at: '2026-11-20T08:00:00Z' });
  const fresh = video({ id: 'new', account_id: 'a-neu', views: 5130 });
  const other = video({ id: 'x', external_id: '9999', url: 'https://www.tiktok.com/@lunaxora/video/9999' });
  const list = dedupeVideos([fresh, other, old]);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 'new');
  assert.equal(list[0].views, 5130);
  assert.equal(list[0].post_id, 'p1', 'Zuordnung der Kopie übernommen');
  assert.deepEqual(sameVideoIds(fresh, [fresh, other, old]).sort(), ['new', 'old']);
  assert.deepEqual(linkRepairs([fresh, other, old]), [{ ids: ['new'], postId: 'p1' }]);
  // von Hand gelöst bleibt gelöst
  assert.deepEqual(linkRepairs([{ ...fresh, auto_link: false }, old]), []);
});

test('Zahlen: zwei Kopien am selben Post zählen einmal', () => {
  const old = video({ id: 'old', views: 451, likes: 20, post_id: 'p1', synced_at: '2026-11-20T08:00:00Z' });
  const fresh = video({ id: 'new', views: 5130, likes: 200, post_id: 'p1' });
  const patch = postPatchFromVideos(post({ platforms: ['tiktok'] }), [old, fresh]);
  assert.equal(patch.views, 5130);
  assert.equal(patch.likes, 200);
});

test('Zuordnung über die Video-ID – auch wenn eine alte Kopie den Post schon belegt', () => {
  const p = post({ url: 'https://www.tiktok.com/@nexora/video/7441' });
  const fresh = video({ id: 'new' });
  assert.deepEqual(matchVideos([fresh], [p]), [{ videoId: 'new', postId: 'p1', reason: 'url' }]);
  // ein anderes TikTok-Video am Post blockiert weiterhin
  const otherLinked = video({ id: 'o', external_id: '1', url: 'https://www.tiktok.com/@x/video/1', post_id: 'p1' });
  assert.deepEqual(matchVideos([fresh, otherLinked], [p]), []);
});

test('Übernehmen: zu einem Video mit Post wird nur verknüpft, kein zweiter Post', () => {
  const p = post({ id: 'p-alt', url: 'https://www.tiktok.com/@lunaxora/video/7441' });
  const fresh = video({ id: 'new' });
  const neu = video({ id: 'n2', external_id: '8000', url: 'https://www.tiktok.com/@lunaxora/video/8000' });
  const plan = planImport(dedupeVideos([fresh, neu]), [p]);
  assert.deepEqual(plan.link, [{ videoId: 'new', postId: 'p-alt' }]);
  assert.deepEqual(plan.create.map((v) => v.id), ['n2']);
});

test('Doppelte Posts zusammenführen: ältester bleibt, höchste Zahlen, Video wird umgehängt', () => {
  const fresh = video({ id: 'new', post_id: 'p-neu' });
  const imported = postFromVideo(fresh);
  const alt = post({
    id: 'p-alt',
    title: 'Komm JETZT in die Warteliste',
    url: 'https://www.tiktok.com/@lunaxora/video/7441',
    views: 451,
    platforms: ['tiktok'],
    published_at: '2026-11-10T17:00:00.000Z',
    created_at: '2026-11-10T18:00:00Z',
    planned_for: '2026-11-10',
  });
  const neu = post({ ...imported, id: 'p-neu', created_at: '2026-12-13T09:00:00Z', views: 5130 });
  const [merge, ...more] = planPostMerge([neu, alt], [fresh]);
  assert.equal(more.length, 0);
  assert.equal(merge.keep, 'p-alt');
  assert.deepEqual(merge.drop, ['p-neu']);
  assert.deepEqual(merge.relink, ['new']);
  assert.equal(merge.patch.views, 5130);
  assert.equal(merge.patch.caption, imported.caption, 'leere Beschreibung aus der Kopie ergänzt');
  assert.equal(merge.patch.step_concept, true);
  assert.equal(merge.patch.planned_for, undefined, 'eigene Planung bleibt');
});

test('Zusammenführen: eigene Texte der Kopie → nicht löschen; Website-Link ist kein Video', () => {
  const fresh = video({ id: 'new', post_id: 'p-neu' });
  const alt = post({ id: 'p-alt', title: 'Warteliste', url: 'https://www.tiktok.com/@lunaxora/video/7441' });
  const eigen = post({ id: 'p-neu', title: 'Warteliste', caption: 'Mein eigener Text, den es nirgends sonst gibt', created_at: '2026-12-13T09:00:00Z' });
  assert.deepEqual(planPostMerge([alt, eigen], [fresh]), []);

  const a = post({ id: 'a', title: 'Reel', url: 'https://lunaxora.de' });
  const b = post({ id: 'b', title: 'Reel', url: 'https://www.lunaxora.de/', created_at: '2026-12-01T10:00:00Z' });
  assert.deepEqual(planPostMerge([a, b], []), []);
  assert.equal(withoutDuplicatePosts([a, b], []).length, 2);
});

test('Zahlen-Ansicht: Posts zum selben Video zählen einmal (der mit den meisten Aufrufen)', () => {
  const a = post({ id: 'a', views: 451, url: 'https://www.tiktok.com/@lunaxora/video/7441' });
  const b = post({ id: 'b', views: 5130, created_at: '2026-12-13T09:00:00Z' });
  const c = post({ id: 'c', views: 100, url: 'https://www.tiktok.com/@lunaxora/video/1' });
  const rows = [video({ id: 'new', post_id: 'b' })];
  const shown = withoutDuplicatePosts([a, b, c], rows);
  assert.deepEqual(shown.map((p) => p.id), ['b', 'c']);
  assert.equal(summarizeMetrics(shown).views, 5230);
  assert.equal(summarizeMetrics([a, b, c]).views, 5681, 'vorher doppelt gezählt');
});
