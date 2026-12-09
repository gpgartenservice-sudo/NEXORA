/**
 * Mehrere Firmen in einem Konto – reine Logik (ohne App/Netz, mit Unit-Tests).
 * Die Datenbank (Skript 20261127090000_mehrere_firmen.sql) entscheidet, wer welche Firma sehen
 * darf; die App merkt sich nur, welche gerade offen ist.
 */

export type Company = {
  id: string;
  name: string;
  /** erste Firma des Inhabers (gibt es seit der Anmeldung) */
  primary: boolean;
  role: 'owner' | 'member';
};

export type Companies = {
  /** Firma, die ohne Auswahl offen ist */
  defaultId: string;
  /** so viele weitere Firmen hat das Konto gebucht */
  extraAllowed: number;
  extraUsed: number;
  /**
   * Bleibt die eigene erste Firma unter Firmen, auch nach dem Beitritt zu einem Team? (eigene Einträge,
   * eigenes Team, weitere Firmen oder bezahltes Abo – 20261223090000_mehrere_teams.sql). Ohne das Skript: true.
   */
  ownKept: boolean;
  list: Company[];
};

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Antwort von my_companies() prüfen; null = unbrauchbar */
export function parseCompanies(raw: unknown): Companies | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.default_id !== 'string' || !Array.isArray(r.companies)) return null;
  const list: Company[] = [];
  for (const c of r.companies as Record<string, unknown>[]) {
    if (!c || typeof c.id !== 'string') continue;
    list.push({
      id: c.id,
      name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : 'Firma ohne Namen',
      primary: c.primary === true,
      role: c.role === 'member' ? 'member' : 'owner',
    });
  }
  return {
    defaultId: r.default_id,
    extraAllowed: count(r.extra_allowed),
    extraUsed: count(r.extra_used),
    ownKept: r.own_kept !== false,
    list,
  };
}

/**
 * Welche Firma ist offen? Die gewünschte, solange man dazugehört – sonst die Standard-Firma.
 * Die Kopfzeile nennt die offene Firma IMMER, auch die Standard-Firma: Wer in mehreren Teams ist,
 * dessen Standard-Firma kann sich auf dem Server ändern (z. B. aus dem ersten Team entfernt) – ohne
 * Kopfzeile landeten Einträge dann still in einem anderen Team. Mit Kopfzeile weist der Server eine
 * Firma ohne Zugriff ab (Skript 20261223090000_mehrere_teams.sql). Ohne Liste (offline): die
 * gewünschte, die Datenbank prüft ohnehin.
 */
export function chooseCompany(
  companies: Companies | null,
  wanted: string | null,
  fallback: string,
): { id: string; header: string | null } {
  if (!companies) return { id: wanted ?? fallback, header: wanted };
  const id = wanted && companies.list.some((c) => c.id === wanted) ? wanted : companies.defaultId;
  return { id, header: id };
}

/** Noch eine gebuchte Firma frei? */
export const canAddCompany = (c: Companies | null) => !!c && c.extraUsed < c.extraAllowed;

/**
 * Welche Antwort von my_companies() zählt? Nur die der zuletzt gestarteten Abfrage – sonst könnte eine
 * ältere, langsame Antwort (z. B. vom Minuten-Nachsehen, vor einem Beitritt abgeschickt) den gerade
 * geöffneten Firmenwechsel rückgängig machen. Eine gewünschte Firma (reload(open)) gilt auch, wenn eine
 * neuere Abfrage antwortet. Nachsehen im Hintergrund erst nach dem ersten Laden; nach Abmelden/
 * Kontowechsel zählt keine Antwort mehr.
 */
export class CompanyLoads {
  private latest = 0;
  private opening: string | null = null;
  private ready = false;
  private alive = true;

  /** (Neues) Konto: alle noch laufenden Abfragen gelten nicht mehr, Hintergrund wartet aufs erste Laden */
  reset() {
    this.latest += 1;
    this.opening = null;
    this.ready = false;
    this.alive = true;
  }

  /** Erstes Laden fertig */
  setReady(ready: boolean) {
    this.ready = ready;
  }

  setAlive(alive: boolean) {
    this.alive = alive;
  }

  isAlive() {
    return this.alive;
  }

  /** Neue Abfrage: ihre Nummer – oder null, wenn sie entfällt (Hintergrund vor dem ersten Laden) */
  start(open?: string): number | null {
    if (!open && !this.ready) return null;
    if (open) this.opening = open;
    this.latest += 1;
    return this.latest;
  }

  /** Antwort da: null = veraltet (ignorieren), sonst { want } = zu öffnende Firma (null = die offene bleibt) */
  finish(seq: number): { want: string | null } | null {
    if (!this.alive || seq !== this.latest) return null;
    const want = this.opening;
    this.opening = null;
    return { want };
  }
}

/**
 * Firmendaten (Firma-Seite) aus dem Profil vorschlagen? Nur in der eigenen ersten Firma – und nicht,
 * wenn der Profil-Firmenname der eines Teams ist: Wer bei der Anmeldung mit Code beigetreten ist, hat
 * Name und Rechtsform der einladenden Firma im Profil; die gehören nicht in die eigene Firma.
 */
export function profilePrefillAllowed(
  companies: Companies | null,
  currentId: string,
  businessName: string | null | undefined,
  ownId: string | null | undefined,
) {
  // Liste (noch) nicht da: nur in der eigenen ersten Firma (ihre ID = Konto-ID)
  if (!companies) return !ownId || currentId === ownId;
  const current = companies.list.find((c) => c.id === currentId);
  if (!current || current.role !== 'owner' || !current.primary) return false;
  const name = (businessName ?? '').trim().toLowerCase();
  return !name || !companies.list.some((c) => c.role === 'member' && c.name.trim().toLowerCase() === name);
}

/**
 * Warnung vor dem Beitreten: Die eigene erste Firma ist noch ungenutzt und wird unter Firmen
 * ausgeblendet, solange man in einem Team ist (nur wenn sie gerade sichtbar ist).
 */
export function joinHidesOwnCompany(companies: Companies | null): boolean {
  return !!companies && !companies.ownKept && companies.list.some((c) => c.role === 'owner' && c.primary);
}

export const JOIN_HIDE_WARNING =
  'Deine eigene Firma hat noch keine Einträge (z. B. Kunden, Termine oder Aufgaben). Solange du in einem Team bist, wird sie unter Firmen ausgeblendet – deine Einstellungen bleiben gespeichert, und sie ist wieder da, sobald du das Team verlässt.';

/** Profil → Firmen → Team beitreten: was dabei passiert */
export const JOIN_TEAM_POINTS = [
  'Den Code bekommst du von der Firma, die dich einlädt (dort unter Profil → Team → Einladen).',
  'Deine bisherigen Teams und Daten bleiben – die neue Firma kommt unter Firmen dazu.',
  'Im Team siehst und bearbeitest du, was die Firma für dich freigibt.',
  'Wechseln jederzeit unter Profil → Firmen. Erinnerungen an Termine und Aufgaben bekommst du für die Firma, die gerade offen ist.',
];

/** Einladungscode wie die Datenbank (team_join): Großbuchstaben, ohne Leerzeichen und Striche */
export const normalizeJoinCode = (v: string) => v.toUpperCase().replace(/[\s-]/g, '');

/**
 * Lang genug zum Abschicken (neue Codes haben 12 Zeichen, ältere 8). Das Feld lässt 20 Zeichen zu,
 * damit ein eingefügter Code mit Leerzeichen oder Strichen nicht abgeschnitten wird.
 */
export const joinCodeReady = (v: string) => normalizeJoinCode(v).length >= 6;

const ERRORS: Record<string, string> = {
  invalid_name: 'Bitte gib der Firma einen Namen (höchstens 120 Zeichen).',
  company_limit: 'Für eine weitere Firma muss sie zuerst zu deinem Abo dazugebucht werden.',
};

export function companyErrorText(message: string): string {
  const key = Object.keys(ERRORS).find((k) => message.includes(k));
  return key ? ERRORS[key] : `Das hat nicht geklappt. Bitte versuch es noch einmal.\n\nTechnische Details: ${message}`;
}
