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
  assert.match(ds, /Stand: 6\. Dezember 2026/);
});

test('Datenschutz der App: Push direkt über Apple und Google (ohne Expo), Tester-Chat beschrieben', () => {
  const ds = text(read('web-recht/datenschutz.html'));
  assert.doesNotMatch(ds, /\bExpo\b|650 Industries|exp\.host/);
  assert.match(ds, /Apple Push Notification service \(APNs\) der Apple Inc\./);
  assert.match(ds, /Firebase Cloud Messaging \(FCM\) der Google Ireland Limited/);
  assert.match(ds, /Nachrichtentext in Mitteilungen zeigen/);
  assert.match(ds, /Vornamen und den ersten Buchstaben deines Nachnamens/);
  assert.match(ds, /am 3\. März 2027/);
  // Push nur für Chats und Angebote – Urlaub, Krank, Arbeitsplan, Aufgaben zeigt die App nur selbst
  assert.match(ds, /Nur dafür gibt es Push-Mitteilungen\./);
  assert.match(ds, /Urlaubsanträgen, Krankmeldungen, dem Arbeitsplan oder zugewiesenen Aufgaben, kommen nicht als Push-Mitteilung/);
});

test('Datenschutz der App: Abschnittsnummern bleiben stabil (Links von außen)', () => {
  const html = read('web-recht/datenschutz.html');
  const heads = [...html.matchAll(/<h2 id="s(\d+)">(\d+)\. ([^<]+)<\/h2>/g)].map((m) => [Number(m[1]), Number(m[2]), m[3]]);
  // Nummern fortlaufend, Inhaltsverzeichnis passt
  assert.deepEqual(heads.map(([id]) => id), heads.map((_, i) => i + 1));
  assert.deepEqual(heads.map(([, n]) => n), heads.map((_, i) => i + 1));
  const toc = [...html.matchAll(/<li><a href="#s(\d+)">/g)].map((m) => Number(m[1]));
  assert.deepEqual(toc, heads.map(([id]) => id));
  // Die Website verlinkt #s4 und #s19, die AGB nennen Abschnitt 7, die AVV Abschnitt 17,
  // „Konto löschen“ in der App nennt „Datenschutz § 19“ – diese Nummern dürfen nicht wandern.
  const title = (n) => heads.find(([id]) => id === n)?.[2] ?? '';
  assert.equal(heads.length, 23);
  assert.match(title(4), /^Konto, Anmeldung und Geräte/);
  assert.match(title(6), /^Team-Funktionen/);
  assert.match(title(7), /^Luna/);
  assert.match(title(10), /^Push-Mitteilungen/);
  assert.match(title(17), /^Empfänger im Überblick/);
  assert.match(title(19), /^Speicherdauer und Löschung/);
  assert.match(title(23), /^Änderungen/);
  // Tester-Chat ist ein Unterabschnitt von 6 mit eigenem Anker, keine eigene Nummer
  const s6 = html.slice(html.indexOf('<h2 id="s6">'), html.indexOf('<h2 id="s7">'));
  assert.match(s6, /<h3 id="tester-chat">/);
  assert.doesNotMatch(html, /<h2 id="s\d+">\d+\. Tester-Chat/);
  assert.match(read('web-recht/avv.html'), /datenschutz\.html \(Abschnitt 17\)/);
  assert.match(text(read('web-recht/agb.html')), /Datenschutzerklärung \(Abschnitt 7\)/);
  assert.match(read('src/features/account/delete-account-screen.tsx'), /\(Datenschutz § 19\)/);
});

test('AVV Anlage 2: Apple und Google statt Expo', () => {
  const avv = text(read('web-recht/avv.html'));
  assert.doesNotMatch(avv, /\bExpo\b|650 Industries/);
  assert.match(avv, /Apple Inc\., USA \(Apple Push Notification service\) Zustellung der Push-Mitteilungen aufs iPhone USA nur wenn Push-Mitteilungen erlaubt sind/);
  assert.match(avv, /Google Ireland Limited, Irland, und Google LLC, USA \(Firebase Cloud Messaging\) Zustellung der Push-Mitteilungen auf Android/);
  assert.match(avv, /Stand: 6\. Dezember 2026/);
});
