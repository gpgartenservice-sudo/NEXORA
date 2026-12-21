// Unit-Tests: Darf Luna nebenbei laut sprechen (Vorführung, Anstupsen)? Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadReadAloud, saveReadAloud, setVoiceModeActive, voiceAllowed } from '../../src/features/assistant/read-aloud.ts';

test('Vorlesen: ohne Schalter und ohne Sprachmodus spricht Luna nicht laut', () => {
  assert.equal(loadReadAloud(), false);
  assert.equal(voiceAllowed(), false);
});

test('Vorlesen: mit Schalter oder im Sprachmodus spricht Luna laut', () => {
  setVoiceModeActive(true);
  assert.equal(voiceAllowed(), true, 'Sprachmodus');
  setVoiceModeActive(false);
  assert.equal(voiceAllowed(), false);
  saveReadAloud(true); // ohne Speicher (wie am Handy): gilt bis zum Neustart
  assert.equal(loadReadAloud(), true);
  assert.equal(voiceAllowed(), true, 'Vorlesen an');
  saveReadAloud(false);
  assert.equal(voiceAllowed(), false);
});
