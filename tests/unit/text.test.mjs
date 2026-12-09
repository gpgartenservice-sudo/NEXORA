// Halbe Emojis: Kürzen nach ganzen Zeichen + Reparatur vor dem Senden (src/lib/text.ts).
// Anlass: „Alle bisherigen Beiträge übernehmen“ scheiterte mit
// „invalid input syntax for type json“, weil captionTitle ein Emoji halbiert hatte.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { captionTitle, postFromVideo } from '../../src/features/social/connect-logic.ts';
import { charCount, clipChars, clipWithEllipsis, repairJsonBody, wellFormed } from '../../src/lib/text.ts';

const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const hasLone = (s) => LONE.test(s);

test('clipChars: zählt ganze Zeichen, halbiert nie ein Emoji', () => {
  assert.equal(charCount('a🔥b'), 3);
  assert.equal(clipChars('a🔥b', 2), 'a🔥');
  assert.equal(clipChars('🔥🔥🔥', 1), '🔥');
  assert.equal(clipChars('kurz', 10), 'kurz');
  assert.equal(clipChars('abc', 0), '');
  // Verbinder am Ende (👨\u200D👩\u200D👧 = Mann ZWJ Frau ZWJ Mädchen) fällt weg
  assert.equal(clipChars('x👨\u200D👩\u200D👧', 3), 'x👨');
  for (const s of ['Luna🔥🔥🕸️🕸️KOMM', '👍🏽👍🏽👍🏽', '🇩🇪🇩🇪', 'ä😀ö😀ü']) {
    for (let n = 0; n <= charCount(s) + 1; n++) assert.equal(hasLone(clipChars(s, n)), false, `${s} bei ${n}`);
  }
});

test('clipWithEllipsis: höchstens max Zeichen inkl. „…“', () => {
  assert.equal(clipWithEllipsis('abcdef', 4), 'abc…');
  assert.equal(clipWithEllipsis('abcd', 4), 'abcd');
  assert.equal(clipWithEllipsis('🔥🔥🔥🔥🔥', 3), '🔥🔥…');
  assert.equal(charCount(clipWithEllipsis('x'.repeat(50) + '🔥'.repeat(50), 60)), 60);
});

test('wellFormed: nur einzelne Hälften werden zu „�“', () => {
  assert.equal(wellFormed('Luna🔥'), 'Luna🔥');
  assert.equal(wellFormed('Luna\uD83D'), 'Luna�');
  assert.equal(wellFormed('\uDD25Luna'), '�Luna');
  assert.equal(wellFormed('\uD83D🔥'), '�🔥');
  assert.equal(wellFormed(''), '');
});

test('repairJsonBody: Normalfall unverändert, halbe Emojis repariert', () => {
  const ok = JSON.stringify([{ title: 'Luna 🔥', likes: 3, tags: ['#a'], n: null }]);
  assert.equal(repairJsonBody(ok), ok, 'ohne Hälften exakt derselbe Text');
  const bad = JSON.stringify([{ title: 'Luna\uD83D', caption: 'ok 🔥', likes: 3 }]);
  assert.match(bad, /\\ud83d/, 'JSON.stringify schreibt die Hälfte als \\ud83d aus');
  const fixed = repairJsonBody(bad);
  assert.doesNotMatch(fixed, /\\ud[89a-f]/i);
  assert.deepEqual(JSON.parse(fixed), [{ title: 'Luna�', caption: 'ok 🔥', likes: 3 }]);
  // wörtlich getipptes „\ud83d“ (mit Backslash) bleibt Text
  const literal = JSON.stringify({ note: 'Code \\ud83d im Text' });
  assert.deepEqual(JSON.parse(repairJsonBody(literal)), { note: 'Code \\ud83d im Text' });
  assert.equal(repairJsonBody('kein json \\ud83d'), 'kein json \\ud83d', 'kein JSON → unverändert');
});

test('captionTitle: an jeder Schnittstelle ganze Emojis (TikTok-Beschreibungen)', () => {
  const base =
    'Fang an richtig durchzustarten🕸️🔥, aber nicht alleine, sondern mit Luna🔥🔥🕸️🕸️KOMM JETZT KOSTENLOS IN DIE WARTELISTE: lunaxora.de #lunaxora #fyp';
  for (let pad = 0; pad < 12; pad++) {
    for (const emoji of ['🔥', '🕸️', '👍🏽', '🇩🇪', '👨\u200D👩\u200D👧']) {
      const cap = 'x'.repeat(pad) + base.replaceAll('🔥', emoji);
      const t = captionTitle(cap, 'tiktok', '2026-12-02T10:00:00Z');
      assert.equal(hasLone(t), false, `pad ${pad} ${emoji}: ${JSON.stringify(t.slice(-8))}`);
      assert.ok(t.endsWith(' …'));
      assert.ok(charCount(t) <= 80, `höchstens 80 Zeichen (${charCount(t)})`);
      const post = postFromVideo({
        caption: cap,
        platform: 'tiktok',
        published_at: '2026-12-02T10:00:00Z',
        url: 'https://www.tiktok.com/@x/video/1',
        media_type: 'video',
        views: 1,
        likes: 1,
        comments: 0,
        shares: 0,
        saves: null,
      });
      assert.doesNotMatch(JSON.stringify(post), /\\ud[89a-f][0-9a-f]{2}/i, 'nichts, was Postgres ablehnt');
    }
  }
  // kurze Titel bleiben genau so
  assert.equal(captionTitle('Kurz 🔥 #fyp', 'tiktok', null), 'Kurz 🔥');
});

test('Supabase-Client repariert Anfragen zentral', () => {
  const src = readFileSync(new URL('../../src/lib/supabase.ts', import.meta.url), 'utf8');
  assert.match(src, /global: \{ fetch: \(input, init\) => companyFetch\(input, safeBody\(init\)\) \}/);
  assert.match(src, /repairJsonBody\(init\.body\)/);
  const logic = readFileSync(new URL('../../src/features/social/connect-logic.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(logic, /line\.slice\(0, 77\)/);
});

// ---------------------------------------------------------------------------
// Runde 2: gehärtete Reparatur + alle gefundenen Schnittstellen (Prüfung 9.12.2026)
// ---------------------------------------------------------------------------
import { clipUnits, firstChar } from '../../src/lib/text.ts';
import { cleanNote, noteExcerpt } from '../../src/features/crm/notes-logic.ts';
import { quoteText } from '../../src/features/team/staff-logic.ts';
import { wrapText } from '../../src/features/team/plan-image-logic.ts';
import { downloadName, suggestTitle } from '../../src/features/vault/vault-logic.ts';

const EMOJIS = ['🔥', '🕸️', '👍🏽', '🇩🇪', '👨‍👩‍👧', 'ä'];
const samples = () => {
  const out = [];
  for (const e of EMOJIS) for (let pad = 0; pad < 4; pad++) out.push('x'.repeat(pad) + `Luna ${e}${e}${e} Text ${e} weiter `.repeat(12));
  return out;
};

test('clipUnits: nie länger als slice(), nie ein halbes Emoji', () => {
  for (const s of samples()) {
    for (let n = 0; n <= s.length + 1; n++) {
      const c = clipUnits(s, n);
      assert.ok(c.length <= n || c === s, `${n}`);
      assert.ok(s.startsWith(c));
      assert.ok(c.length >= Math.min(n, s.length) - 1, 'höchstens eine Einheit kürzer');
      assert.equal(hasLone(c), false, `bei ${n}`);
    }
  }
  assert.equal(clipUnits('ab🔥', 3), 'ab');
  assert.equal(clipUnits('ab🔥', 4), 'ab🔥');
});

test('firstChar: ganzes erstes Zeichen', () => {
  assert.equal(firstChar('🌳 Gartenbau'), '🌳');
  assert.equal(firstChar('Tom'), 'T');
  assert.equal(firstChar(''), '');
});

test('clipWithEllipsis: auch bei sehr kleinem max nie zu lang', () => {
  assert.ok(charCount(clipWithEllipsis('abcdef', 1, '...')) <= 1);
  assert.equal(clipWithEllipsis('abcdef', 0), '');
});

test('repairJsonBody: Schlüssel, rohe Hälften, kein verlustbehaftetes Neuschreiben', () => {
  // Hälfte im Schlüssel
  const keyBad = JSON.stringify({ ['a\uD83D']: 1, ok: 'x' });
  assert.deepEqual(JSON.parse(repairJsonBody(keyBad)), { ['a�']: 1, ok: 'x' });
  // rohe (nicht ausgeschriebene) Hälfte im Text
  assert.equal(repairJsonBody('{"t":"x\uD83D"}'), '{"t":"x�"}');
  // von Hand geschriebenes JSON mit GANZEM ausgeschriebenem Emoji: Byte für Byte unverändert
  const hand = '{ "id": 7441234567890123456, "t": "\\ud83d\\ude00", "f": 1.0 }';
  assert.equal(repairJsonBody(hand), hand);
  // „__proto__“ bleibt ein normales Feld
  const proto = '{"__proto__":{"a":"\\ud83d"},"b":1}';
  const fixed = JSON.parse(repairJsonBody(proto));
  assert.deepEqual(Object.keys(fixed), ['__proto__', 'b']);
  assert.equal(Object.getOwnPropertyDescriptor(fixed, '__proto__').value.a, '�');
  // Zufallsprobe: sauberer Text bleibt immer identisch
  for (const s of samples()) {
    const body = JSON.stringify([{ title: s, n: 3, list: [s.slice(0, 10)], nested: { k: s } }].map((x) => x));
    if (!hasLone(s.slice(0, 10))) assert.equal(repairJsonBody(body), body);
  }
});

test('gefundene Stellen: Notizen, Zitate, Plan-Bild, Dokumente ohne halbe Emojis', () => {
  for (const s of samples()) {
    const note = cleanNote(s.repeat(10));
    assert.equal(hasLone(note), false, 'cleanNote');
    for (let max = 5; max < 100; max += 7) {
      assert.equal(hasLone(noteExcerpt(s, max)), false, 'noteExcerpt');
      assert.ok(charCount(noteExcerpt(s, max)) <= max);
      assert.equal(hasLone(quoteText(s, max)), false, 'quoteText');
      assert.ok(charCount(quoteText(s, max)) <= max);
    }
    const word = s.replace(/\s+/g, '');
    const lines = wrapText(word, 12, 60);
    assert.equal(lines.some(hasLone), false, 'wrapText');
    assert.equal(lines.join(''), word, 'wrapText verliert nichts');
    const t = suggestTitle(`${s}.pdf`);
    assert.equal(hasLone(t), false, 'suggestTitle');
    assert.ok(t.length <= 120);
    assert.equal(hasLone(downloadName(s.repeat(5), 'pdf')), false, 'downloadName');
  }
});

test('Server-Funktionen und App-Stellen kürzen ohne halbe Emojis', () => {
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
  const ads = read('supabase/functions/ads/index.ts');
  assert.match(ads, /v\.trim\(\) \? clipUnits\(v\.trim\(\), max\) : null/);
  const assistant = read('supabase/functions/assistant/index.ts');
  assert.match(assistant, /clipUnits\(String\(h\.text\), MAX_HISTORY_ENTRY\)/);
  assert.doesNotMatch(assistant, /String\(h\.text\)\.slice\(/);
  assert.match(assistant, /\.map\(\(h\) => clipUnits\(h\.trim\(\), 60\)\)/);
  for (const src of [ads, assistant]) assert.match(src, /\/\[\\uD800-\\uDBFF\]\$\/\.test\(cut\) \? cut\.slice\(0, -1\) : cut/);
  assert.match(read('supabase/functions/mail/index.ts'), /return clipChars\(s, 80\)\.trim\(\) \|\| 'Lunaxora';/);
  // Eingaben, Tipp-Animationen und Anfangsbuchstaben
  assert.match(read('src/features/assistant/nexy-screen.tsx'), /setText\(clipUnits\(v, MAX\)\)/);
  assert.match(read('src/features/assistant/nexy-screen.tsx'), /animate \? clipUnits\(text, count\) : text/);
  assert.match(read('src/features/team/chat-screen.tsx'), /const next = clipUnits\(v, MAX\);/);
  assert.match(read('src/features/tester-chat/tester-chat-screen.tsx'), /const next = clipUnits\(v, MAX_BODY\);/);
  assert.match(read('src/features/dashboard/luna-greeting.tsx'), /const shown = clipUnits\(text, typed\);/);
  assert.match(read('src/features/dashboard/money-celebration.tsx'), /\{clipUnits\(line\.text, typed\)\}/);
  for (const p of ['src/features/team/team-screen.tsx', 'src/app/(app)/(tabs)/profil/index.tsx', 'src/features/navigation/nav-bar.tsx', 'src/features/crm/ui.tsx', 'src/features/team/chat-list.tsx']) {
    const s = read(p);
    assert.match(s, /firstChar\(/, p);
    assert.doesNotMatch(s, /\.charAt\(0\)\.toUpperCase\(\)/, p);
  }
  const al = read('src/features/assistant/assistant-logic.ts');
  assert.match(al, /return t \? clipUnits\(t, max\) : null;/);
  assert.match(al, /„\$\{clipWithEllipsis\(p\.data\.text, 60\)\}“/);
  assert.match(read('src/features/finance/receipt-logic.ts'), /clipUnits\(v\.trim\(\), max\)/);
});

test('zweite Prüfung: Mail-Protokoll, Google/TikTok/Instagram-Fehler, Luna-Anfrage, weitere Anfangsbuchstaben', () => {
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
  const mail = read('supabase/functions/mail/index.ts');
  assert.match(mail, /to_email: clipChars\(msg\.to\.join\(', '\), 320\),/);
  const ads = read('supabase/functions/ads/index.ts');
  assert.doesNotMatch(ads, /`\.slice\(0, 300\)/, 'Google-Fehlertexte');
  assert.doesNotMatch(ads, /last_error: (e\.)?message\.slice\(/);
  const social = read('supabase/functions/social/index.ts');
  assert.match(social, /v\.trim\(\) \? clipUnits\(v\.trim\(\), max\) : null/);
  assert.doesNotMatch(social, /`(\.trim\(\))?\.slice\(0, 300\)/, 'TikTok/Instagram-Fehlertexte');
  assert.doesNotMatch(social, /last_error: message\.slice\(/);
  const assistant = read('supabase/functions/assistant/index.ts');
  assert.match(assistant, /body = wellFormedDeep\(await req\.json\(\)\) as Body;/);
  for (const p of ['src/features/accounts/account-switcher.tsx', 'src/features/companies/company-logo.tsx']) {
    assert.match(read(p), /\(firstChar\(\w+\.trim\(\)\) \|\| '\?'\)\.toUpperCase\(\)/, p);
  }
});

test('wellFormedDeep der Luna-Funktion repariert die ganze Anfrage', () => {
  // Hilfsfunktion aus der Server-Datei herauslösen und hier ausführen (Deno-Importe vermeiden)
  const src = readFileSync(new URL('../../supabase/functions/assistant/index.ts', import.meta.url), 'utf8');
  const start = src.indexOf('const SURROGATES =');
  const end = src.indexOf('\n}\n', src.indexOf('function wellFormedDeep')) + 3;
  const code = src.slice(start, end).replace('function wellFormedDeep(v: unknown): unknown', 'function wellFormedDeep(v)').replace(' as string', '');
  const fn = new Function(`${code}; return wellFormedDeep;`)();
  const body = { text: 'Hallo \uD83D', history: [{ role: 'user', text: 'ok 🔥' }, { role: 'nexy', text: '\uDD25x' }], n: 3, flag: true, none: null };
  assert.deepEqual(fn(body), { text: 'Hallo �', history: [{ role: 'user', text: 'ok 🔥' }, { role: 'nexy', text: '�x' }], n: 3, flag: true, none: null });
  assert.equal(JSON.stringify(fn({ a: 'ganz 🔥' })), JSON.stringify({ a: 'ganz 🔥' }));
});
