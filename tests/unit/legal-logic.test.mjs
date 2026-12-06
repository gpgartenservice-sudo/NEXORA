// Unit-Tests: Links zu Rechtstexten und Kündigungsseite. Start: npm run test:unit
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { LEGAL_URLS, TERMS_VERSION, cancelPageUrl, termsAcceptance } from '../../src/features/legal/legal-logic.ts';

test('cancelPageUrl: E-Mail und Name nur im Fragment, nie in der Abfrage', () => {
  const url = cancelPageUrl(' erika+test@example.com ', 'Erika Beispiel');
  assert.equal(url, 'https://lunaxora.de/kuendigen/#email=erika%2Btest%40example.com&name=Erika+Beispiel&src=app');
  assert.ok(!url.includes('?'));
  const parsed = new URL(url);
  assert.equal(parsed.search, '');
  const hash = new URLSearchParams(parsed.hash.slice(1));
  assert.equal(hash.get('email'), 'erika+test@example.com');
  assert.equal(hash.get('name'), 'Erika Beispiel');
});

test('cancelPageUrl: ohne Angaben nur die Herkunft', () => {
  assert.equal(cancelPageUrl(null, undefined), 'https://lunaxora.de/kuendigen/#src=app');
});

test('cancelPageUrl: Widerrufsfunktion auf derselben Seite', () => {
  assert.equal(cancelPageUrl('a@b.de', null, 'widerrufen'), 'https://lunaxora.de/kuendigen/?widerrufen#email=a%40b.de&src=app');
});

test('termsAcceptance + Adressen', () => {
  assert.deepEqual(termsAcceptance(new Date('2026-11-23T10:00:00Z')), {
    terms_version: TERMS_VERSION,
    terms_accepted_at: '2026-11-23T10:00:00.000Z',
  });
  for (const url of Object.values(LEGAL_URLS)) assert.match(url, /^https:\/\/lunaxora\.de\//);
});

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

test('TERMS_VERSION = Stand der AGB (web-recht/agb.html)', () => {
  const m = read('web-recht/agb.html').match(/<p>Stand: (\d{1,2})\. (\S+) (\d{4})<\/p>/);
  assert.ok(m, 'Stand fehlt in der AGB');
  const iso = `${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  assert.equal(TERMS_VERSION, iso);
  assert.equal(TERMS_VERSION, '2026-12-05');
});

test('AGB und Datenschutz der App: keine Browser-Version mehr, Stripe nur in der Mac-App', () => {
  const agb = text(read('web-recht/agb.html'));
  const ds = text(read('web-recht/datenschutz.html'));
  for (const t of [agb, ds]) {
    assert.doesNotMatch(t, /im Browser|Web-Version|Browser-Version|lunaxora\.de\/Web/);
  }
  assert.match(agb, /LUNAXORA – auf dem iPhone, auf Android und als Mac-App – in allen Tarifen/);
  assert.match(agb, /Ein bezahltes Abo schließt du in der Mac-App über die Bezahlseite von Stripe ab\./);
  assert.match(ds, /wenn du LUNAXORA nutzt – auf dem iPhone, auf Android oder als Mac-App –/);
  assert.match(ds, /gilt für die App LUNAXORA – iPhone, Android und Mac-App – mit allen Funktionen\./);
  assert.match(ds, /Ein Abo schließt du in der Mac-App über Stripe ab/);
  // Website-Konto bleibt beschrieben
  assert.match(ds, /Dein LUNAXORA-Konto nutzt du auch auf lunaxora\.de/);
  assert.match(ds, /Stand: 5\. Dezember 2026/);
});
