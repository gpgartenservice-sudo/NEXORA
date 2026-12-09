/**
 * Mehrere Firmen in einem Konto (Skript 20261127090000_mehrere_firmen.sql): Die App sagt der
 * Datenbank mit dieser Kopfzeile, welche Firma gerade offen ist – seit 20261223090000_mehrere_teams.sql
 * immer, auch für die Standard-Firma (chooseCompany). Ohne Kopfzeile (ältere Builds, bevor die
 * Firmen geladen sind) gilt die Standard-Firma.
 */
export const COMPANY_HEADER = 'x-lunaxora-company';

let current: string | null = null;

export function setCompanyHeader(id: string | null) {
  current = id;
}

export function companyHeader(): string | null {
  return current;
}

/** Nur Datenbank und Server-Funktionen brauchen die Firma (Anmeldung und Speicher nicht) */
const NEEDS_COMPANY = /\/(rest|functions)\/v1\//;

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * fetch für den Supabase-Client: hängt die offene Firma an. Eine Anfrage, die selbst eine Firma
 * nennt (z. B. das Logo einer anderen Firma in Profil → Firmen), behält ihre.
 */
export const companyFetch: typeof fetch = (input, init) => {
  const id = current;
  if (!id || !NEEDS_COMPANY.test(urlOf(input))) return fetch(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (headers.has(COMPANY_HEADER)) return fetch(input, init);
  headers.set(COMPANY_HEADER, id);
  return fetch(input, { ...init, headers });
};
