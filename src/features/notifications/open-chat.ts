/**
 * Welcher Chat gerade offen ist – damit für ihn keine Mitteilung aufpoppt (lokal und Push).
 * Kennungen: Team-Chat = `team:<Firma>:<Chat>` (z. B. team:…:alle, team:…:direkt:<Person>),
 * Tester-Chat = `tester`. Gesetzt beim Öffnen (Fokus), gelöscht beim Verlassen.
 */
let open: string | null = null;

export function setOpenChat(id: string | null): void {
  open = id;
}

export function getOpenChat(): string | null {
  return open;
}

/** Nur löschen, wenn noch dieser Chat offen ist (beim Wechsel kommt das Öffnen des nächsten evtl. zuerst) */
export function clearOpenChat(id: string): void {
  if (open === id) open = null;
}
