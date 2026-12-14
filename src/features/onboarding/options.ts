/** Antwortmöglichkeiten im Onboarding. Die Schlüssel müssen zur Datenbank passen (supabase/migrations). */

export type Stage = 'idea' | 'started' | 'stuck' | 'growing';
export type Industry = 'craft_service' | 'ecommerce' | 'creator' | 'agency_freelance' | 'gastro' | 'consulting' | 'other';
export type Goal =
  | 'first_customers'
  | 'more_revenue'
  | 'organization'
  | 'social_growth'
  | 'finances'
  | 'motivation'
  | 'team';

/** Rechtsformen in Deutschland (Schlüssel = Datenbank, Skript 20261224090000_rechtsformen_wachstum.sql) */
export type LegalForm =
  | 'none'
  | 'sole'
  | 'freelance'
  | 'ek'
  | 'gbr'
  | 'egbr'
  | 'ohg'
  | 'kg'
  | 'gmbh_co_kg'
  | 'ug_co_kg'
  | 'partg'
  | 'partg_mbb'
  | 'ug'
  | 'gmbh'
  | 'ggmbh'
  | 'ag'
  | 'kgaa'
  | 'se'
  | 'eg'
  | 'ev'
  | 'stiftung'
  | 'foreign';

export const MAX_GOALS = 3;

export const STAGES: { key: Stage; emoji: string; title: string; description: string }[] = [
  { key: 'idea', emoji: '💡', title: 'Ich will gründen', description: 'Ich habe eine Idee, weiß aber nicht, wie ich anfange.' },
  { key: 'started', emoji: '🚀', title: 'Ich habe gerade angefangen', description: 'Die ersten Schritte sind gemacht, jetzt soll es richtig losgehen.' },
  { key: 'stuck', emoji: '🧗', title: 'Ich stecke fest', description: 'Es läuft nicht so, wie ich es mir vorgestellt habe.' },
  { key: 'growing', emoji: '📈', title: 'Mein Business läuft', description: 'Ich will wachsen und mich besser organisieren.' },
];

export const INDUSTRIES: { key: Industry; emoji: string; title: string }[] = [
  { key: 'craft_service', emoji: '🛠️', title: 'Handwerk & Dienstleistung' },
  { key: 'ecommerce', emoji: '🛍️', title: 'Online-Shop' },
  { key: 'creator', emoji: '🎥', title: 'Content Creator' },
  { key: 'agency_freelance', emoji: '💻', title: 'Agentur & Freelance' },
  { key: 'gastro', emoji: '🍽️', title: 'Gastronomie' },
  { key: 'consulting', emoji: '🧠', title: 'Beratung & Coaching' },
  { key: 'other', emoji: '✨', title: 'Etwas anderes' },
];

/** Wie die Firma Steuern zahlt: Inhaber privat, Gesellschafter anteilig, die Firma selbst oder (meist) steuerbegünstigt */
export type LegalTax = 'personal' | 'partnership' | 'corporate' | 'nonprofit' | 'none';

export type LegalFormInfo = {
  key: LegalForm;
  emoji: string;
  title: string;
  /** Kurzform, z. B. „OHG“ */
  short: string;
  description: string;
  /** Weitere Suchwörter für das Eingabefeld */
  aliases?: string[];
  tax: LegalTax;
  /** Immer mehrere Personen (Personengesellschaft) → Business-Abo mit Team passt */
  team?: boolean;
  /** Feld „Gesellschafter/innen“ (Personengesellschaften) */
  partners?: { label: string; footer: string };
  /** Register: Name, Nummern-Beispiel und ob es auf Geschäftsbriefe muss */
  register?: { name: string; example: string; required: boolean };
  /** Wer die Firma vertritt – steht auf Geschäftsbriefen */
  managers?: { label: string; footer: string; placeholder: string; required: boolean };
  /** Pflichtzusatz im Firmennamen */
  nameSuffix?: { test: RegExp; hint: string; example: string };
};

const HRA = { name: 'Handelsregister', example: 'HRA 12345', required: true };
const HRB = { name: 'Handelsregister', example: 'HRB 12345', required: true };
const GF = { label: 'Geschäftsführer/in', footer: 'Geschäftsführung', placeholder: 'Vor- und Nachname (bei mehreren kommagetrennt)', required: true };
const PARTNERS = { label: 'Gesellschafter/innen', footer: 'Gesellschafter' };

/** Alle Rechtsformen – die ersten sind die häufigsten (Reihenfolge im Vorschlagsmenü ohne Eingabe) */
export const LEGAL_FORMS: LegalFormInfo[] = [
  { key: 'sole', emoji: '👤', title: 'Einzelunternehmen', short: 'Einzelunternehmen', description: 'Du allein mit Gewerbe – auch als Kleinunternehmer.', aliases: ['Einzelunternehmer', 'Kleingewerbe', 'Kleinunternehmer', 'Gewerbe', 'Selbstständig'], tax: 'personal' },
  { key: 'freelance', emoji: '✍️', title: 'Freiberufler', short: 'Freiberufler', description: 'Z. B. Design, Text, Beratung – ohne Gewerbe.', aliases: ['Freelancer', 'Freie Berufe', 'Freiberuflich'], tax: 'personal' },
  { key: 'gbr', emoji: '🤝', title: 'GbR', short: 'GbR', description: 'Gesellschaft bürgerlichen Rechts – ihr seid zu zweit oder mehr.', aliases: ['Gesellschaft bürgerlichen Rechts', 'BGB-Gesellschaft'], tax: 'partnership', team: true, partners: PARTNERS, nameSuffix: { test: /GbR|Gesellschaft bürgerlichen Rechts/i, hint: 'Tipp: Schreib „GbR“ hinter euren Namen, damit Kunden die Rechtsform erkennen.', example: 'z. B. Lena & Tom Design GbR' } },
  { key: 'ug', emoji: '🏢', title: 'UG (haftungsbeschränkt)', short: 'UG', description: 'Kapitalgesellschaft mit kleinem Startkapital.', aliases: ['Unternehmergesellschaft', 'Mini-GmbH'], tax: 'corporate', register: HRB, managers: GF, nameSuffix: { test: /UG\s*\(haftungsbeschränkt\)|Unternehmergesellschaft\s*\(haftungsbeschränkt\)/i, hint: 'Bei einer UG muss „UG (haftungsbeschränkt)“ im Firmennamen stehen.', example: 'z. B. Lena Design UG (haftungsbeschränkt)' } },
  { key: 'gmbh', emoji: '🏛️', title: 'GmbH', short: 'GmbH', description: 'Gesellschaft mit beschränkter Haftung.', aliases: ['Gesellschaft mit beschränkter Haftung'], tax: 'corporate', register: HRB, managers: GF, nameSuffix: { test: /GmbH|Gesellschaft mit beschränkter Haftung/i, hint: 'Bei einer GmbH muss „GmbH“ im Firmennamen stehen.', example: 'z. B. Lena Design GmbH' } },
  { key: 'ek', emoji: '🧾', title: 'Eingetragener Kaufmann (e.K.)', short: 'e.K.', description: 'Einzelunternehmen im Handelsregister.', aliases: ['eK', 'e.Kfm.', 'e.Kfr.', 'Eingetragene Kauffrau', 'Kaufmann', 'Kauffrau'], tax: 'personal', register: HRA, nameSuffix: { test: /e\.\s?K(fm|fr)?\.|eingetragene[rn]?\s+Kauf(mann|frau)/i, hint: 'Als e.K. gehört „e.K.“ (oder „eingetragene Kauffrau/eingetragener Kaufmann“) in den Firmennamen.', example: 'z. B. Lena Design e.K.' } },
  { key: 'none', emoji: '🌱', title: 'Noch nicht angemeldet', short: 'Noch nicht angemeldet', description: 'Kein Problem – der Fahrplan zeigt dir, wie es geht.', aliases: ['Keine', 'Weiß nicht', 'Gründung'], tax: 'none' },
  { key: 'egbr', emoji: '📜', title: 'Eingetragene GbR (eGbR)', short: 'eGbR', description: 'GbR im Gesellschaftsregister – z. B. für Immobilien.', aliases: ['Eingetragene Gesellschaft bürgerlichen Rechts', 'Gesellschaftsregister'], tax: 'partnership', team: true, partners: PARTNERS, register: { name: 'Gesellschaftsregister', example: 'GsR 123', required: true }, nameSuffix: { test: /eGbR|eingetragene Gesellschaft bürgerlichen Rechts/i, hint: 'Eine eingetragene GbR muss „eGbR“ im Namen tragen.', example: 'z. B. Lena & Tom Design eGbR' } },
  { key: 'ohg', emoji: '🤝', title: 'Offene Handelsgesellschaft (OHG)', short: 'OHG', description: 'Personengesellschaft im Handelsregister, alle haften voll.', aliases: ['oHG', 'Offene Handelsgesellschaft'], tax: 'partnership', team: true, partners: PARTNERS, register: HRA, nameSuffix: { test: /\bOHG\b|offene Handelsgesellschaft/i, hint: 'Bei einer OHG muss „OHG“ (oder „offene Handelsgesellschaft“) im Firmennamen stehen.', example: 'z. B. Lena & Tom Design OHG' } },
  { key: 'kg', emoji: '🤝', title: 'Kommanditgesellschaft (KG)', short: 'KG', description: 'Komplementäre haften voll, Kommanditisten nur mit ihrer Einlage.', aliases: ['Kommanditgesellschaft', 'Kommanditist', 'Komplementär'], tax: 'partnership', team: true, partners: { label: 'Persönlich haftende Gesellschafter/innen', footer: 'Persönlich haftend' }, register: HRA, nameSuffix: { test: /\bKG\b|Kommanditgesellschaft/i, hint: 'Bei einer KG muss „KG“ (oder „Kommanditgesellschaft“) im Firmennamen stehen.', example: 'z. B. Lena Design KG' } },
  { key: 'gmbh_co_kg', emoji: '🏗️', title: 'GmbH & Co. KG', short: 'GmbH & Co. KG', description: 'KG mit einer GmbH als voll haftender Gesellschafterin.', aliases: ['GmbH und Co KG', 'Co. KG'], tax: 'partnership', register: HRA, managers: { label: 'Komplementär-GmbH und ihre Geschäftsführung', footer: 'Persönlich haftend', placeholder: 'z. B. Lena Verwaltungs GmbH, Köln, AG Köln HRB 123 – GF: Lena Schmidt', required: true }, nameSuffix: { test: /GmbH\s*(&|und)\s*Co\.?\s*KG/i, hint: 'Der Firmenname muss „GmbH & Co. KG“ enthalten.', example: 'z. B. Lena Design GmbH & Co. KG' } },
  { key: 'ug_co_kg', emoji: '🏗️', title: 'UG (haftungsbeschränkt) & Co. KG', short: 'UG & Co. KG', description: 'KG mit einer UG als voll haftender Gesellschafterin.', aliases: ['UG und Co KG', 'UG & Co. KG'], tax: 'partnership', register: HRA, managers: { label: 'Komplementär-UG und ihre Geschäftsführung', footer: 'Persönlich haftend', placeholder: 'z. B. Lena Verwaltungs UG (haftungsbeschränkt), AG Köln HRB 123 – GF: Lena Schmidt', required: true }, nameSuffix: { test: /UG\s*\(haftungsbeschränkt\)\s*(&|und)\s*Co\.?\s*KG/i, hint: 'Der Firmenname muss „UG (haftungsbeschränkt) & Co. KG“ enthalten.', example: 'z. B. Lena Design UG (haftungsbeschränkt) & Co. KG' } },
  { key: 'partg', emoji: '⚖️', title: 'Partnerschaftsgesellschaft (PartG)', short: 'PartG', description: 'Für Freiberufler zu mehreren, z. B. Ärzte, Architekten, Berater.', aliases: ['Partnerschaft', 'Partnerschaftsgesellschaft'], tax: 'partnership', team: true, partners: { label: 'Partner/innen', footer: 'Partner' }, register: { name: 'Partnerschaftsregister', example: 'PR 123', required: true }, nameSuffix: { test: /Partnerschaft|(und|&|\+)\s*Partner/i, hint: 'Der Name muss „und Partner“ oder „Partnerschaft“ enthalten.', example: 'z. B. Schmidt und Partner' } },
  { key: 'partg_mbb', emoji: '⚖️', title: 'PartG mbB', short: 'PartG mbB', description: 'Partnerschaft mit beschränkter Berufshaftung.', aliases: ['Partnerschaft mit beschränkter Berufshaftung'], tax: 'partnership', team: true, partners: { label: 'Partner/innen', footer: 'Partner' }, register: { name: 'Partnerschaftsregister', example: 'PR 123', required: true }, nameSuffix: { test: /mbB|mit beschränkter Berufshaftung/i, hint: 'Der Name muss „mbB“ (oder „mit beschränkter Berufshaftung“) enthalten.', example: 'z. B. Schmidt und Partner mbB' } },
  { key: 'ggmbh', emoji: '💚', title: 'Gemeinnützige GmbH (gGmbH)', short: 'gGmbH', description: 'GmbH mit gemeinnützigem Zweck.', aliases: ['gemeinnützige GmbH'], tax: 'nonprofit', register: HRB, managers: GF, nameSuffix: { test: /gGmbH|gemeinnützige GmbH/i, hint: 'Der Firmenname muss „gGmbH“ enthalten.', example: 'z. B. Lena Hilft gGmbH' } },
  { key: 'ag', emoji: '📈', title: 'Aktiengesellschaft (AG)', short: 'AG', description: 'Kapitalgesellschaft mit Aktien, Vorstand und Aufsichtsrat.', aliases: ['Aktiengesellschaft', 'Aktien'], tax: 'corporate', register: HRB, managers: { label: 'Vorstand und Aufsichtsratsvorsitz', footer: 'Vorstand', placeholder: 'z. B. Vorstand: Lena Schmidt (Vors.), Tom Becker · Aufsichtsratsvorsitz: Anna Klein', required: true }, nameSuffix: { test: /\bAG\b|Aktiengesellschaft/i, hint: 'Bei einer AG muss „AG“ (oder „Aktiengesellschaft“) im Firmennamen stehen.', example: 'z. B. Lena Design AG' } },
  { key: 'kgaa', emoji: '📈', title: 'KG auf Aktien (KGaA)', short: 'KGaA', description: 'Mischform aus KG und AG.', aliases: ['Kommanditgesellschaft auf Aktien'], tax: 'corporate', register: HRB, managers: { label: 'Persönlich haftende Gesellschafter und Aufsichtsratsvorsitz', footer: 'Persönlich haftend', placeholder: 'z. B. Lena Schmidt · Aufsichtsratsvorsitz: Anna Klein', required: true }, nameSuffix: { test: /KGaA|Kommanditgesellschaft auf Aktien/i, hint: 'Der Firmenname muss „KGaA“ enthalten.', example: 'z. B. Lena Design KGaA' } },
  { key: 'se', emoji: '🇪🇺', title: 'Europäische Gesellschaft (SE)', short: 'SE', description: 'Europäische Aktiengesellschaft.', aliases: ['Societas Europaea', 'Europäische Aktiengesellschaft'], tax: 'corporate', register: HRB, managers: { label: 'Vorstand bzw. geschäftsführende Direktoren und Vorsitz', footer: 'Vertreten durch', placeholder: 'z. B. Vorstand: Lena Schmidt · Aufsichtsratsvorsitz: Anna Klein', required: true }, nameSuffix: { test: /\bSE\b/, hint: 'Der Firmenname muss „SE“ enthalten.', example: 'z. B. Lena Design SE' } },
  { key: 'eg', emoji: '🌾', title: 'Eingetragene Genossenschaft (eG)', short: 'eG', description: 'Mitglieder betreiben das Unternehmen gemeinsam.', aliases: ['Genossenschaft'], tax: 'corporate', register: { name: 'Genossenschaftsregister', example: 'GnR 123', required: true }, managers: { label: 'Vorstand und Aufsichtsratsvorsitz', footer: 'Vorstand', placeholder: 'z. B. Vorstand: Lena Schmidt, Tom Becker · Aufsichtsratsvorsitz: Anna Klein', required: true }, nameSuffix: { test: /\beG\b|eingetragene Genossenschaft/i, hint: 'Der Name muss „eG“ (oder „eingetragene Genossenschaft“) enthalten.', example: 'z. B. Grüne Gärten eG' } },
  { key: 'ev', emoji: '🫶', title: 'Eingetragener Verein (e.V.)', short: 'e.V.', description: 'Verein im Vereinsregister, oft gemeinnützig.', aliases: ['Verein', 'eV'], tax: 'nonprofit', register: { name: 'Vereinsregister', example: 'VR 1234', required: false }, managers: { label: 'Vorstand', footer: 'Vorstand', placeholder: 'z. B. Lena Schmidt (1. Vorsitzende), Tom Becker', required: false }, nameSuffix: { test: /e\.\s?V\.|eingetragener Verein/i, hint: 'Ein eingetragener Verein trägt „e.V.“ im Namen.', example: 'z. B. Grüne Stadt e.V.' } },
  { key: 'stiftung', emoji: '🏺', title: 'Stiftung', short: 'Stiftung', description: 'Vermögen für einen festen Zweck, meist gemeinnützig.', aliases: ['Stiftung bürgerlichen Rechts', 'Treuhandstiftung'], tax: 'nonprofit', managers: { label: 'Vorstand', footer: 'Vorstand', placeholder: 'z. B. Lena Schmidt (Vorsitz)', required: false } },
  { key: 'foreign', emoji: '🌍', title: 'Ausländische Rechtsform (z. B. Ltd., B.V.)', short: 'ausländische Gesellschaft', description: 'Firma nach ausländischem Recht – Pflichtangaben mit der Steuerberatung klären.', aliases: ['Ltd', 'Limited', 'B.V.', 'LLC', 'Inc', 'S.à r.l.', 'OÜ'], tax: 'corporate', register: { name: 'Register', example: 'z. B. Companies House 12345678', required: false }, managers: { label: 'Vertreten durch (Director)', footer: 'Vertreten durch', placeholder: 'Vor- und Nachname', required: false } },
];

const UNKNOWN: LegalFormInfo = { key: 'none', emoji: '🌱', title: '', short: '', description: '', tax: 'none' };

/** Angaben zu einer Rechtsform (unbekannt/leer → wie „noch nicht angemeldet“) */
export function legalFormInfo(key?: string | null): LegalFormInfo {
  return LEGAL_FORMS.find((f) => f.key === key) ?? UNKNOWN;
}

export const isLegalForm = (key: unknown): key is LegalForm => LEGAL_FORMS.some((f) => f.key === key);

/** Mehrere Personen im Business → Business-Abo mit Team passt */
export const isTeamForm = (key?: string | null) => !!key && !!legalFormInfo(key).team;
/** Kapitalgesellschaft: Körperschaftsteuer statt Einkommensteuer */
export const isCorporation = (key?: string | null) => !!key && legalFormInfo(key).tax === 'corporate';

/** Für die Suche: klein, ohne Punkte/Klammern/Leerzeichen; „ä“, „ae“ und „a“ gelten gleich */
function fold(v: string): string {
  return v
    .toLowerCase()
    .replace(/ä|ae/g, 'a')
    .replace(/ö|oe/g, 'o')
    .replace(/ü|ue/g, 'u')
    .replace(/ß/g, 'ss')
    .replace(/&/g, 'und')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Rechtsformen passend zur Eingabe – Treffer am Wortanfang zuerst.
 * Leere Eingabe: alle, in der Reihenfolge von LEGAL_FORMS.
 */
export function searchLegalForms(query: string): LegalFormInfo[] {
  const q = fold(query);
  if (!q) return LEGAL_FORMS;
  const scored = LEGAL_FORMS.map((f, i) => {
    const words = [f.title, f.short, ...(f.aliases ?? [])];
    let score = -1;
    for (const w of words) {
      const folded = fold(w);
      if (folded === q) score = Math.max(score, 3);
      else if (folded.startsWith(q)) score = Math.max(score, 2);
      else if (w.split(/[\s(&/-]+/).some((part) => fold(part).startsWith(q))) score = Math.max(score, 1.5);
      else if (folded.includes(q)) score = Math.max(score, 1);
    }
    return { f, score, i };
  }).filter((x) => x.score >= 0);
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.f);
}

export const GOALS: { key: Goal; emoji: string; title: string }[] = [
  { key: 'first_customers', emoji: '🤝', title: 'Erste Kunden gewinnen' },
  { key: 'more_revenue', emoji: '💶', title: 'Mehr Umsatz' },
  { key: 'organization', emoji: '🗂️', title: 'Überblick & Organisation' },
  { key: 'social_growth', emoji: '📱', title: 'Social Media wachsen' },
  { key: 'finances', emoji: '🧾', title: 'Finanzen & Steuern verstehen' },
  { key: 'motivation', emoji: '🔥', title: 'Motivation & dranbleiben' },
  { key: 'team', emoji: '👥', title: 'Team aufbauen' },
];

export const stageLabel = (key?: string | null) => STAGES.find((s) => s.key === key)?.title;
export const industryLabel = (key?: string | null, other?: string | null) =>
  key === 'other' && other?.trim() ? other.trim() : INDUSTRIES.find((s) => s.key === key)?.title;
export const legalFormLabel = (key?: string | null) => LEGAL_FORMS.find((s) => s.key === key)?.title;
export const goalLabel = (key: string) => GOALS.find((g) => g.key === key)?.title ?? key;
