// Am iPhone bricht eine Zeile mit flexWrap nicht um, wenn darin ein Kind mit flexBasis UND flexShrink steht
// und davor später noch eines dazukommt (Startseite, 25.12.2026: „Dein Geld“ war rechts abgeschnitten).
// Am Mac fällt das nicht auf – deshalb hier als Prüfung über den ganzen Code.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const SRC = new URL('../../src/', import.meta.url);
const FILES = readdirSync(SRC, { recursive: true }).filter((f) => f.endsWith('.tsx'));

/** Stile (`name: { … }`), die feste flexBasis und flexShrink zusammen setzen */
function shrinkingBasis(code) {
  return [...code.matchAll(/(\w+): \{([^{}]*)\}/g)]
    .filter(([, , body]) => /flexBasis: \d+/.test(body) && /flexShrink: [1-9]/.test(body))
    .map(([, name]) => name);
}

test('Die Suche findet das alte Muster', () => {
  assert.deepEqual(shrinkingBasis('moneyCol: { flexGrow: 3, flexShrink: 1, flexBasis: 440 },'), ['moneyCol']);
  assert.deepEqual(shrinkingBasis("column: { flexGrow: 1, flexBasis: 340, maxWidth: '100%' },"), []);
});

test('Keine umbrechende Zeile mit flexBasis und flexShrink im selben Bildschirm', () => {
  assert.ok(FILES.length > 100);
  const bad = FILES.flatMap((f) => {
    const code = readFileSync(new URL(f.split('/').map(encodeURIComponent).join('/'), SRC), 'utf8');
    return code.includes("flexWrap: 'wrap'") ? shrinkingBasis(code).map((name) => `${f}: ${name}`) : [];
  });
  assert.deepEqual(bad, []);
});
