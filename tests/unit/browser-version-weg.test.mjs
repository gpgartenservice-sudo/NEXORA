// Unit-Test: Die Browser-Version unter lunaxora.de/Web/ gibt es nicht mehr (5.12.2026).
// Kein Text und kein Link in der App darf noch dorthin zeigen. Die Mac-App nutzt den
// Web-Export intern weiter (Platform.OS === 'web' in Electron) – das bleibt erlaubt.
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function files(dir, out = []) {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) files(rel, out);
    else if (/\.(tsx?|html)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

test('App-Code und Rechtstexte der App: kein Link auf lunaxora.de/Web/', () => {
  const all = [...files('src'), ...files('web-recht')];
  assert.ok(all.length > 100, 'zu wenige Dateien gefunden');
  const hits = all.filter((f) => /lunaxora\.de\/Web\b/.test(readFileSync(join(ROOT, f), 'utf8')));
  assert.deepEqual(hits, []);
});

test('Sichtbare Texte: kein „Im Browser verbinden“ / „im Browser bezahlen“ mehr', () => {
  const texts = [
    'src/features/ads/ads-screen.tsx',
    'src/features/ads/ads-provider.tsx',
    'src/features/ads/ads-oauth.ts',
    'src/features/social/oauth.ts',
    'src/features/social/accounts-view.tsx',
    'src/features/plan/store-purchase.ts',
  ].map((f) => [f, readFileSync(join(ROOT, f), 'utf8')]);
  for (const [f, s] of texts) {
    assert.doesNotMatch(s, /WEB_APP_WERBUNG/, f);
    assert.doesNotMatch(s, /'Im Browser[^']*'|Im Browser (neu )?verbinden|in der Mac-App oder im Browser|Im Browser und in der Mac-App/, f);
  }
});
