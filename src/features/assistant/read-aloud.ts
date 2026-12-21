/**
 * „Vorlesen“ (Schalter im Luna-Chat) und ob Luna nebenbei laut sprechen darf.
 * Jeder gesprochene Satz zählt aufs Kontingent „Luna liest vor“ – deshalb sprechen
 * die Vorführung („Luna macht es vor“) und die Ausrufe beim Anstupsen nur, wenn
 * „Vorlesen“ an ist oder der Sprachmodus läuft. Sonst reicht die Sprechblase.
 */
const READ_ALOUD_KEY = 'nexora.nexy.readAloud';

/** zuletzt gewählt (ohne Speicher, z. B. am Handy, gilt es bis zum Neustart) */
let chosen: boolean | null = null;

/** „Vorlesen“ an? (im Browser gespeichert; sonst bis zum Neustart, anfangs aus) */
export function loadReadAloud(): boolean {
  if (chosen !== null) return chosen;
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(READ_ALOUD_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveReadAloud(on: boolean) {
  chosen = on;
  try {
    localStorage.setItem(READ_ALOUD_KEY, on ? '1' : '0');
  } catch {
    // nicht schlimm – gilt dann nur bis zum Neuladen
  }
}

/** Sprachmodus läuft gerade (setzt use-voice-mode) */
let voiceModeOn = false;

export function setVoiceModeActive(on: boolean) {
  voiceModeOn = on;
}

/** Darf Luna nebenbei laut sprechen (Vorführung, Anstupsen)? Nur mit „Vorlesen“ oder im Sprachmodus. */
export function voiceAllowed(): boolean {
  return voiceModeOn || loadReadAloud();
}
