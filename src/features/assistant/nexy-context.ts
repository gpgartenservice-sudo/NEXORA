/**
 * Was Luna über das Business des Nutzers weiß: eine kompakte Übersicht,
 * die mit jeder Nachricht mitgeschickt wird. Bewusst sparsam – keine
 * Telefonnummern, E-Mails oder Anschriften von Kunden.
 *
 * Was Kunden selbst eintragen (Formular auf lunaxora.de/Kunde/: Name, Firma,
 * Anschrift), steht markiert zwischen <<<KUNDENDATEN>>> und <<<ENDE>>> –
 * mit dem Hinweis, dass das nur Daten sind (safety-logic.ts).
 */
import { localStamp } from '../appointments/appointment-logic';
import { computeStatus, STATUS_LABEL } from '../crm/order-logic';
import { missingSellerFields, sellerName, type DocumentData, type Seller } from '../documents/document-logic';
import {
  addMonths,
  categoryLabel,
  fixedCostsPerMonth,
  monthKey,
  monthRange,
  profitExpenses,
  summarize,
  sumUp,
  type ExpenseFacts,
  type OrderMoney,
} from '../finance/finance-logic';
import {
  computePostStatus,
  dayKey,
  engagementRate,
  FORMATS,
  platformLabel,
  postPerformance,
  startOfWeek,
  statusLabel,
  type GroupPerformance,
  type PostFacts,
} from '../social/social-logic';
import {
  DEFAULT_RESERVE_PERCENT,
  SMALL_BUSINESS_LIMIT,
  smallBusinessCheck,
  taxReserve,
  vatSummary,
  yearTotals,
} from '../finance/tax-logic';
import { customersMentioned, NOTE_KIND_LABEL, type Briefing, type CustomerNote } from '../crm/notes-logic';
import type { BusinessNumber } from '../vault/numbers-logic';
import { CATEGORY_LABEL, dueFiles, type VaultFile } from '../vault/vault-logic';
import { customerText, neutralize, UNTRUSTED_NOTE } from './safety-logic';
import { clipWithEllipsis } from '../../lib/text';

type CustomerLike = { id: string; name: string; company: string | null };
type OrderLike = OrderMoney & {
  id: string;
  title: string;
  customer_id: string;
  price: number | null;
  billing: 'once' | 'monthly';
  updated_at: string;
};
type DocLike = {
  id: string;
  order_id: string | null;
  kind: 'offer' | 'invoice';
  number: string;
  issued_on: string;
  due_on: string | null;
  total: number;
  paid_at: string | null;
  data: DocumentData;
  customer_id?: string | null;
  accepted_at?: string | null;
  declined_at?: string | null;
  changed_at?: string | null;
};
type PostLike = PostFacts & {
  title: string;
  planned_for: string | null;
  published_at: string | null;
  views: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  saves?: number | null;
  platforms?: readonly string[] | null;
};

const groupForNexy = (g: GroupPerformance) => ({
  name: g.label,
  posts_mit_zahlen: g.posts,
  aufrufe_pro_post: g.avgViews,
  interaktionsrate_prozent: g.rate,
});

/** Für „Was lief am besten?“: Formate, Plattformen, stärkste und schwächste Posts (nur mit Zahlen). */
export function socialAnalysis(posts: PostLike[]) {
  const perf = postPerformance(posts);
  const row = (p: PostLike) => ({
    titel: plainTitle(p.title),
    format: FORMATS.find((f) => f.key === p.format)?.label ?? p.format,
    plattformen: (p.platforms ?? []).map(platformLabel),
    aufrufe: p.views ?? 0,
    likes: p.likes ?? 0,
    kommentare: p.comments ?? 0,
    geteilt: p.shares ?? 0,
    gespeichert: p.saves ?? 0,
    interaktionsrate_prozent: engagementRate(p),
    veroeffentlicht: p.published_at ? dayKey(p.published_at) : null,
  });
  const top = perf.ranked.slice(0, 5);
  return {
    posts_mit_zahlen: perf.posts,
    hinweis: 'Interaktionsrate = (Likes + Kommentare + Geteilt + Gespeichert) ÷ Aufrufe',
    formate: perf.byFormat.map(groupForNexy),
    plattformen: perf.byPlatform.map(groupForNexy),
    staerkste_posts: top.map(row),
    schwaechste_posts: perf.ranked.slice(Math.max(top.length, perf.ranked.length - 3)).reverse().map(row),
  };
}

type AccountLike = {
  platform: string;
  username: string | null;
  followers: number | null;
  likes: number | null;
  media_count: number | null;
  /** Follower-Zuwachs der letzten 7 Tage (falls bekannt) */
  growth7?: number | null;
};

export type ContextInput = {
  seller: Seller;
  customers: CustomerLike[];
  orders: OrderLike[];
  documents: DocLike[];
  expenses: (ExpenseFacts & { vat_amount?: number | null })[];
  posts: PostLike[];
  /** verbundene TikTok-/Instagram-Konten */
  accounts?: AccountLike[];
  /** Termine (schon kurz aufbereitet, mit Kurzzeichen T1, T2 … zum Ändern) */
  upcoming?: Record<string, unknown>[];
  /** verschickte Zahlungserinnerungen/Mahnungen */
  followups?: { document_id: string; kind: string; sent_on: string; new_due_on: string | null }[];
  /** offene To-dos (kurz, mit Kurzzeichen A1, A2 … zum Ändern) und ihre Gesamtzahl */
  todos?: { entries: Record<string, unknown>[]; open: number };
  /** aktive Ziele mit Stand (mit Kurzzeichen Z1, Z2 … zum Ändern) */
  goals?: Record<string, unknown>[];
  /** Ausgaben (mit Kurzzeichen E1 …) und Posts (P1 …) zum Ändern/Löschen – siehe nexyExpenses/nexyPosts */
  expenseList?: Record<string, unknown>[];
  postList?: Record<string, unknown>[];
  /** Kundenakten (Briefing, Verlauf) – siehe nexyCustomerFiles */
  customerFiles?: Record<string, unknown>[];
  /** Inhalt einzelner Angebote/Rechnungen (Positionen …) zum Ändern – siehe nexyDocuments */
  documentDetails?: Record<string, unknown>[];
  /** Dokumente (D1 …) und Nummern (N1 …) der Firma – nur Inhaber/Mitgründer, siehe nexyVault/nexyNumbers */
  vaultList?: Record<string, unknown>[] | null;
  numberList?: Record<string, unknown>[] | null;
  /** Steuer-Topf: % vom Gewinn (Firmendaten) */
  taxPercent?: number;
  today?: Date;
  /** Bereich Werbung: Kurzfassung der Google-Ads-Zahlen (adsDigest), null = nicht verbunden */
  ads?: Record<string, unknown> | null;
};

const MAX_CHARS = 26000;

/**
 * Titel (Aufträge, Termine, To-dos, Ziele, Posts, Ausgaben) können auch Kollegen geschrieben haben:
 * ohne nachgebaute Markierungen und ohne Zeilenumbrüche, damit daraus keine „neue Nachricht“ wird
 * (Sicherheitsprüfung 6.12.2026). Andere Werte bleiben, wie sie sind.
 */
const plainTitle = (v: string) => neutralize(v);
function withPlainTitle(entry: Record<string, unknown>): Record<string, unknown> {
  return typeof entry.titel === 'string' ? { ...entry, titel: plainTitle(entry.titel) } : entry;
}

/** Felder mit Angaben von Kunden (Name, Anschrift) in fertigen Einträgen markieren */
function markCustomerFields(entry: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out = { ...entry };
  for (const k of keys) if (typeof out[k] === 'string') out[k] = customerText(out[k] as string);
  return out;
}

export function buildNexyContext({
  seller,
  customers,
  orders,
  documents,
  expenses,
  posts,
  accounts = [],
  upcoming = [],
  followups = [],
  todos = { entries: [], open: 0 },
  goals = [],
  expenseList = [],
  postList = [],
  customerFiles = [],
  documentDetails = [],
  vaultList = null,
  numberList = null,
  taxPercent = DEFAULT_RESERVE_PERCENT,
  today = new Date(),
  ads = null,
}: ContextInput) {
  const customerName = new Map(customers.map((c) => [c.id, c.name]));
  const todayKey = dayKey(today);
  const thisMonth = monthKey(today);
  const lastMonth = addMonths(thisMonth, -1);
  const year = thisMonth.slice(0, 4);
  // netto gegen netto: bei Regelbesteuerung Ausgaben ohne Vorsteuer (wie Finanzen/Startseite)
  const costs = profitExpenses(expenses, seller.small_business);
  const money = (months: string[]) => sumUp(summarize(orders, costs, months, today));
  const missing = missingSellerFields(seller, 'invoice');

  /** grobe Steuer-Orientierung (wie Seite Finanzen → Steuern) */
  const steuern = () => {
    const y = today.getFullYear();
    const totals = yearTotals(orders, costs, y, today);
    const vat = vatSummary(documents, expenses, y, today);
    const reserve = taxReserve({
      profit: totals.profit,
      percent: taxPercent,
      smallBusiness: seller.small_business,
      vatPayable: vat.payable,
    });
    const limit = smallBusinessCheck(totals.income, yearTotals(orders, costs, y - 1, today).income, y);
    return {
      hinweis:
        'grobe Schätzung zur Orientierung, keine Steuerberatung; Details und Export für die Steuerberatung unter Finanzen → Steuern',
      kleinunternehmer: seller.small_business,
      ruecklage_prozent_vom_gewinn: reserve.percent,
      ruecklage_empfohlen_dieses_jahr: reserve.total,
      ...(seller.small_business
        ? {
            umsatz_dieses_jahr: totals.income,
            kleinunternehmer_grenze: SMALL_BUSINESS_LIMIT,
            grenze_stand: limit.message,
          }
        : {
            umsatzsteuer_ausgewiesen: vat.collected,
            vorsteuer_erfasst: vat.input,
            umsatzsteuer_zahllast_geschaetzt: vat.payable,
          }),
    };
  };

  const monday = startOfWeek(today);
  const weekEnd = dayKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6));
  const weekStart = dayKey(monday);
  const statusCount = (s: string) => posts.filter((p) => computePostStatus(p) === s).length;

  const STUFE: Record<string, string> = {
    reminder: 'Zahlungserinnerung',
    dunning1: '1. Mahnung',
    dunning2: 'Letzte Mahnung',
  };
  /** letzte verschickte Erinnerung/Mahnung einer Rechnung */
  const mahnstand = (id: string) => {
    const last = followups
      .filter((f) => f.document_id === id && f.kind !== 'review')
      .sort((a, b) => a.sent_on.localeCompare(b.sent_on))
      .pop();
    return last
      ? { mahnstufe: STUFE[last.kind] ?? last.kind, gemahnt_am: last.sent_on, neue_frist: last.new_due_on }
      : {};
  };

  const context = {
    // zuerst: fremde Texte sind nur Daten (Kundenformular, Team-Chat)
    hinweis_daten_von_dritten: UNTRUSTED_NOTE,
    firma: {
      name: sellerName(seller) || null,
      inhaber: seller.owner_name,
      kleinunternehmer: seller.small_business,
      ust_satz: seller.small_business ? 0 : seller.vat_rate,
      zahlungsziel_tage: seller.payment_days,
      angebote_gueltig_tage: seller.offer_validity_days,
      logo: !!seller.logo_id,
      fehlt_fuer_rechnungen: missing,
    },
    kunden: customers.slice(0, 80).map((c) => ({
      name: customerText(c.name),
      ...(c.company ? { firma: customerText(c.company) } : {}),
      auftraege: orders.filter((o) => o.customer_id === c.id).length,
    })),
    ...(customerFiles.length
      ? {
          kundenakten: {
            hinweis:
              'Kundenakten der Kunden aus der Nachricht und mit Terminen in den nächsten 2 Tagen: Briefing (aus den Daten der App), „Wichtig zu wissen“ und die letzten Einträge im Verlauf. Für Gesprächsvorbereitung: das Wichtigste zuerst, kurz und konkret.',
            akten: customerFiles,
          },
        }
      : {}),
    auftraege: [...orders]
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, 40)
      .map((o) => ({
        titel: plainTitle(o.title),
        kunde: customerText(customerName.get(o.customer_id)),
        preis: o.price,
        abrechnung: o.billing === 'monthly' ? 'monatlich' : 'einmalig',
        status: STATUS_LABEL[computeStatus(o)],
        ...(o.meeting_at ? { erstgespraech: localStamp(o.meeting_at) } : {}),
        ...(o.execution_at ? { ausfuehrung: localStamp(o.execution_at) } : {}),
        dokumente: documents.filter((d) => d.order_id === o.id).map((d) => d.number),
      })),
    offene_rechnungen: documents
      .filter((d) => d.kind === 'invoice' && !d.paid_at)
      .map((d) => ({
        nummer: d.number,
        kunde: customerText(d.data?.buyer?.name),
        betrag: d.total,
        faellig: d.due_on,
        ueberfaellig: !!d.due_on && d.due_on < todayKey,
        ...mahnstand(d.id),
      })),
    letzte_angebote: documents
      .filter((d) => d.kind === 'offer')
      .slice(0, 10)
      .map((d) => ({ nummer: d.number, kunde: customerText(d.data?.buyer?.name), betrag: d.total, datum: d.issued_on })),
    bezahlte_rechnungen_anzahl: documents.filter((d) => d.kind === 'invoice' && d.paid_at).length,
    // die zuletzt bezahlten (z. B. um eine versehentlich bezahlt markierte wieder auf offen zu setzen)
    bezahlte_rechnungen: documents
      .filter((d) => d.kind === 'invoice' && d.paid_at)
      .sort((a, b) => (b.paid_at ?? '').localeCompare(a.paid_at ?? ''))
      .slice(0, 8)
      .map((d) => ({
        nummer: d.number,
        kunde: customerText(d.data?.buyer?.name),
        betrag: d.total,
        bezahlt_am: (d.paid_at ?? '').slice(0, 10),
      })),
    ...(documentDetails.length ? { dokument_details: documentDetails } : {}),
    ...(vaultList ? { unterlagen: vaultList } : {}),
    ...(numberList ? { nummern: numberList } : {}),
    finanzen: {
      hinweis:
        'Einnahmen = abgeschlossene Aufträge (monatliche anteilig), Ausgaben = Auftrags- und allgemeine Ausgaben',
      dieser_monat: money([thisMonth]),
      letzter_monat: money([lastMonth]),
      dieses_jahr: money(monthRange(`${year}-01`, thisMonth)),
      fixkosten_pro_monat: fixedCostsPerMonth(costs, today),
    },
    steuern: steuern(),
    // Kunde und Ort (oft die Anschrift aus dem Kundenformular) markiert
    termine: upcoming.slice(0, 40).map((e) => markCustomerFields(withPlainTitle(e), ['kunde', 'ort'])),
    aufgaben: todos.entries.slice(0, 30).map((t) => markCustomerFields(withPlainTitle(t), ['kunde'])),
    aufgaben_offen_gesamt: todos.open,
    ziele: goals.slice(0, 10).map(withPlainTitle),
    ausgaben: expenseList.map(withPlainTitle),
    posts: postList.map(withPlainTitle),
    social: {
      ideen: statusCount('idea'),
      in_arbeit: statusCount('in_progress'),
      bereit: statusCount('ready'),
      veroeffentlicht: statusCount('published'),
      diese_woche_geplant: posts
        .filter((p) => p.planned_for && dayKey(p.planned_for) >= weekStart && dayKey(p.planned_for) <= weekEnd)
        .slice(0, 10)
        .map((p) => plainTitle(p.title)),
      zuletzt_veroeffentlicht: posts
        .filter((p) => p.published_at)
        .sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))
        .slice(0, 5)
        .map((p) => ({ titel: plainTitle(p.title), aufrufe: p.views })),
      auswertung: socialAnalysis(posts),
      verbundene_konten: accounts.map((a) => ({
        plattform: a.platform === 'tiktok' ? 'TikTok' : a.platform === 'instagram' ? 'Instagram' : a.platform,
        name: a.username,
        follower: a.followers,
        follower_plus_7_tage: a.growth7 ?? null,
        likes_gesamt: a.likes,
        beitraege: a.media_count,
      })),
    },
    // Google Ads (Bereich Werbung): letzte 30 Tage – Beträge schon in der Währung des Werbekontos
    werbung: ads,
  };

  // Notbremse für sehr große Konten: Listen kürzen, bis es passt
  for (const key of ['posts', 'ausgaben', 'kunden', 'auftraege', 'offene_rechnungen', 'aufgaben', 'termine'] as const) {
    while (JSON.stringify(context).length > MAX_CHARS && context[key].length > 10) {
      (context[key] as unknown[]).splice(Math.floor(context[key].length / 2));
    }
  }
  return context;
}

/** Text kürzen (für Luna) */
const cut = (s: string, max: number) => clipWithEllipsis(s, max);

/** Grenze der Server-Funktion für die Übersicht (supabase/functions/assistant/index.ts: MAX_CONTEXT) */
export const CONTEXT_LIMIT = 30000;

/**
 * Länge der Übersicht so, wie der Server sie misst: JSON-Text, in dem escapeWrapperTags aus
 * „<daten“, „</verlauf“ usw. „\u003c…“ macht (je 5 Zeichen mehr).
 */
export function contextLength(context: unknown): number {
  return JSON.stringify(context).replace(/<(?=\s*\/?\s*(?:daten|verlauf|firma|bereiche)\b)/gi, '\\u003c').length;
}

/** Markierten Text (<<<KUNDENDATEN>>>…<<<ENDE>>>) kürzen, ohne die Markierungen abzuschneiden */
function cutMarked(value: unknown, max: number): unknown {
  if (typeof value !== 'string') return value;
  const m = /^(<<<[A-Z]+>>>)([\s\S]*)(<<<ENDE>>>)$/.exec(value);
  return m ? `${m[1]}${cut(m[2], max)}${m[3]}` : cut(value, max);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);

/** Listen, die beim Kürzen kleiner werden dürfen – Unwichtiges zuerst */
const TRIM_LISTS = [
  'posts',
  'ausgaben',
  'unterlagen',
  'nummern',
  'bezahlte_rechnungen',
  'letzte_angebote',
  'dokument_details',
  'kunden',
  'auftraege',
  'offene_rechnungen',
  'aufgaben',
  'termine',
] as const;

/**
 * Fertige Übersicht (mit Team-Teil und „nicht_freigegeben“) sicher unter die Grenze des Servers
 * bringen – sonst lehnt er jede Nachricht mit context_too_large ab. buildNexyContext kürzt nur die
 * großen Listen; Kundenakten und Team kommen hier dazu. Schrittweise, bis es passt:
 * erst kürzere Kundenakten und Team-Chats, dann kürzere Listen, dann weniger Akten, zuletzt ganze
 * Bereiche weglassen. Hinweis, Firma, Rechte im Team und „nicht_freigegeben“ bleiben immer.
 * Was fehlt, steht in „hinweis_gekuerzt“. Das Original bleibt unverändert.
 */
export function fitNexyContext(context: Obj, max = CONTEXT_LIMIT - 500): Obj {
  if (contextLength(context) <= max) return context;
  const out = JSON.parse(JSON.stringify(context)) as Obj;
  // Was gekürzt oder weggelassen ist, erfährt Luna (sonst hielte sie z. B. 5 von 30 offenen
  // Rechnungen für alle oder eine geleerte Liste für „keine“) – der Hinweis zählt beim Messen mit
  const trimmed = new Set<string>();
  const note = () =>
    trimmed.size
      ? `Zu viele Daten – nicht vollständig mitgeschickt: ${[...trimmed].join(', ')}. Nenn daraus keine Gesamtzahlen oder Summen und sag nicht, dass etwas fehlt oder leer ist – sag stattdessen, dass du nur einen Teil siehst.`
      : undefined;
  const fits = () => contextLength({ ...out, hinweis_gekuerzt: note() }) <= max;
  const done = () => {
    const n = note();
    if (n) out.hinweis_gekuerzt = n;
    return out;
  };
  const akten = () => (isObj(out.kundenakten) ? list(out.kundenakten.akten) : []);
  const team = () => (isObj(out.team) ? out.team : null);
  /** Akten kürzen: höchstens n Verlaufseinträge mit je höchstens len Zeichen */
  const shortenFiles = (n: number, len: number, important: number) => {
    const before = JSON.stringify(akten());
    for (const a of akten()) {
      if (a.wichtig_zu_wissen) a.wichtig_zu_wissen = cutMarked(a.wichtig_zu_wissen, important);
      a.verlauf = list(a.verlauf)
        .slice(0, n)
        .map((v) => ({ ...v, text: cutMarked(v.text, len) }));
    }
    if (JSON.stringify(akten()) !== before) trimmed.add('kundenakten');
  };
  /** Listen halbieren, bis es passt (nicht unter min Einträge) */
  const shortenLists = (min: number) => {
    for (const key of TRIM_LISTS) {
      while (!fits() && Array.isArray(out[key]) && (out[key] as unknown[]).length > min) {
        const arr = out[key] as unknown[];
        arr.splice(Math.max(min, Math.floor(arr.length / 2)));
        trimmed.add(key);
      }
    }
  };
  const steps: (() => void)[] = [
    () => shortenFiles(3, 200, 300),
    () => {
      const t = team();
      if (!t) return;
      if (list(t.chats).length > 5) {
        t.chats = list(t.chats).slice(0, 5);
        trimmed.add('team.chats');
      }
      // nur, wenn es Anträge gibt (ohne Recht „Personal“ fehlt der Bereich – nicht als leere Liste anlegen)
      if (Array.isArray(t.offene_antraege))
        t.offene_antraege = list(t.offene_antraege).map(({ notiz: _notiz, ...rest }) => rest);
    },
    () => shortenLists(5),
    () => {
      shortenFiles(1, 120, 150);
      if (akten().length > 2) {
        akten().splice(2);
        trimmed.add('kundenakten');
      }
    },
    () => {
      if (isObj(out.social) && 'auswertung' in out.social) {
        delete out.social.auswertung;
        trimmed.add('social.auswertung');
      }
      const t = team();
      if (t && list(t.offene_antraege).length > 5) {
        t.offene_antraege = list(t.offene_antraege).slice(0, 5);
        trimmed.add('team.offene_antraege');
      }
    },
    () => shortenLists(0),
  ];
  for (const step of steps) {
    if (fits()) return done();
    step();
  }
  // Notfall: ganze Bereiche weglassen – zuerst, was Luna am wenigsten braucht
  const DROP = ['social', 'werbung', 'posts', 'ausgaben', 'ziele', 'kundenakten', 'steuern', 'finanzen', 'kunden'];
  for (const key of DROP) {
    if (fits()) return done();
    if (out[key] == null) continue;
    delete out[key];
    trimmed.add(key);
  }
  const t = team();
  for (const key of ['chats', 'offene_antraege', 'neue_krankmeldungen', 'einladungen_offen', 'mitglieder']) {
    if (fits() || !t) break;
    if (t[key] == null) continue;
    delete t[key];
    trimmed.add(`team.${key}`);
  }
  return done();
}

/**
 * Kundenakten für Luna: Briefing-Zeilen und Gesprächstipps (ohne KI berechnet, siehe
 * crm/notes-logic.ts), „Wichtig zu wissen“ und die letzten Einträge im Verlauf.
 * Texte aus dem Verlauf schreibt das Team – sie stehen markiert als Daten da.
 */
export function nexyCustomerFiles(
  files: { name: string; briefing: Briefing; history: Pick<CustomerNote, 'kind' | 'body' | 'created_at'>[] }[],
): Record<string, unknown>[] {
  return files.map((f) => ({
    kunde: customerText(f.name),
    ...(f.briefing.important ? { wichtig_zu_wissen: customerText(cut(f.briefing.important, 600)) } : {}),
    ...(f.briefing.next ? { naechster_termin: `${f.briefing.next.when} – ${plainTitle(f.briefing.next.title)}` } : {}),
    briefing: f.briefing.lines.map((l) => l.text),
    gespraechstipps: f.briefing.tips,
    verlauf: f.history.slice(0, 5).map((n) => ({
      datum: n.created_at.slice(0, 10),
      art: NOTE_KIND_LABEL[n.kind],
      text: customerText(cut(n.body, 400)),
    })),
  }));
}

/**
 * Angebote und Rechnungen, um die es gerade gehen könnte: im Gespräch genannte (Nummer, „Rechnung 4“,
 * Kunde) zuerst, dann die neuesten. texts = Nachrichten, die neueste zuerst.
 */
export function relevantDocuments<T extends Pick<DocLike, 'kind' | 'number' | 'customer_id'>>(
  documents: T[],
  customers: CustomerLike[],
  texts: string[],
  max = 8,
): T[] {
  const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '');
  const hits = new Set<T>();
  const add = (list: T[]) => list.forEach((d) => hits.add(d));
  for (const text of texts) {
    const c = compact(text);
    add(documents.filter((d) => c.includes(compact(d.number))));
    for (const m of text.matchAll(/(rechnung|angebot)(?:e?s|en|e)?\s*(?:nr\.?|nummer|#)?\s*0*(\d{1,4})(?![\d.,-])/gi)) {
      const kind = m[1].toLowerCase() === 'rechnung' ? 'invoice' : 'offer';
      add(documents.filter((d) => d.kind === kind && Number(d.number.split('-').pop()) === Number(m[2])));
    }
    const named = new Set(customersMentioned(text, customers).map((x) => x.id));
    if (named.size) add(documents.filter((d) => !!d.customer_id && named.has(d.customer_id)));
  }
  add(documents);
  return [...hits].slice(0, max);
}

/** Inhalt von Angeboten/Rechnungen für Luna: Positionen (nr zum Ändern), Rabatt, Datum – ohne Anschrift und E-Mail */
export function nexyDocuments(documents: DocLike[]): Record<string, unknown>[] {
  return documents
    .filter((d) => Array.isArray(d.data?.items))
    .map((d) => {
      const { data } = d;
      const invoice = d.kind === 'invoice';
      return {
        nummer: d.number,
        art: invoice ? 'Rechnung' : 'Angebot',
        kunde: customerText(data.buyer?.name),
        datum: d.issued_on,
        [invoice ? 'faellig' : 'gueltig_bis']: d.due_on,
        ...(data.service_period
          ? { leistung: `${data.service_period.from} bis ${data.service_period.to}` }
          : data.service_date
            ? { leistung: data.service_date }
            : {}),
        positionen: data.items.slice(0, 15).map((i, n) => ({
          nr: n + 1,
          titel: plainTitle(cut(i.description, 120)),
          ...(i.details ? { beschreibung: plainTitle(cut(i.details, 160)) } : {}),
          menge: i.quantity,
          einheit: i.unit,
          preis: i.unit_price,
        })),
        ...(data.items.length > 15 ? { weitere_positionen: data.items.length - 15 } : {}),
        ...(data.totals.discount_percent ? { rabatt_prozent: data.totals.discount_percent } : {}),
        ust_satz: data.totals.vat_rate,
        gesamt: d.total,
        stand: d.accepted_at
          ? 'online angenommen – nicht änderbar'
          : d.declined_at
            ? 'abgelehnt'
            : d.paid_at
              ? 'bezahlt'
              : 'offen',
      };
    });
}

/**
 * Abgelegte Dokumente der Firma mit Kurzzeichen (D1 …): ablaufende zuerst, dann die neuesten.
 * Nur Name, Bereich und Datum – die Dateien selbst und die Notizen bekommt Luna nicht.
 */
export function nexyVault<T extends VaultFile>(files: T[], today: string, max = 30) {
  const due = dueFiles(files, today) as T[];
  const list = [...due, ...files.filter((f) => !due.includes(f))].slice(0, max);
  return {
    list,
    entries: list.map((f, i) => ({
      ref: `D${i + 1}`,
      titel: plainTitle(f.title),
      bereich: CATEGORY_LABEL[f.category],
      ...(f.valid_until ? { gueltig_bis: f.valid_until } : {}),
      ...(f.note ? { hat_notiz: true } : {}),
    })),
    refs: Object.fromEntries(list.map((f, i) => [`D${i + 1}`, f.id])) as Record<string, string>,
  };
}

/** Wichtige Nummern der Firma mit Kurzzeichen (N1 …) – nur die Bezeichnung, nie die Nummer selbst */
export function nexyNumbers<T extends BusinessNumber>(numbers: T[], max = 30) {
  const list = numbers.slice(0, max);
  return {
    list,
    entries: list.map((n, i) => ({
      ref: `N${i + 1}`,
      bezeichnung: plainTitle(n.title),
      ...(n.note ? { hat_notiz: true } : {}),
    })),
    refs: Object.fromEntries(list.map((n, i) => [`N${i + 1}`, n.id])) as Record<string, string>,
  };
}

const REPEAT_DE = { once: 'einmalig', monthly: 'monatlich', yearly: 'jährlich' } as const;

type ExpenseRow = {
  id: string;
  title: string;
  amount: number;
  category: string;
  repeat: 'once' | 'monthly' | 'yearly';
  spent_on: string;
  ends_on: string | null;
};

/**
 * Ausgaben mit Kurzzeichen (E1, E2 …), über die Luna sie ändern oder löschen
 * kann: regelmäßige zuerst, dann die neuesten. list = dieselben Einträge.
 */
export function nexyExpenses<T extends ExpenseRow>(expenses: T[], max = 25) {
  const list = [...expenses]
    .sort((a, b) => Number(b.repeat !== 'once') - Number(a.repeat !== 'once') || b.spent_on.localeCompare(a.spent_on))
    .slice(0, max);
  return {
    list,
    entries: list.map((e, i) => ({
      ref: `E${i + 1}`,
      titel: e.title,
      betrag: e.amount,
      wie_oft: REPEAT_DE[e.repeat],
      kategorie: categoryLabel(e.category),
      [e.repeat === 'once' ? 'datum' : 'seit']: e.spent_on,
      ...(e.ends_on ? { bis: e.ends_on } : {}),
    })),
    refs: Object.fromEntries(list.map((e, i) => [`E${i + 1}`, e.id])) as Record<string, string>,
  };
}

type PostRow = PostFacts & {
  id: string;
  title: string;
  planned_for: string | null;
  published_at: string | null;
  updated_at: string;
};

/** Posts mit Kurzzeichen (P1, P2 …), zuletzt bearbeitete zuerst. list = dieselben Einträge. */
export function nexyPosts<T extends PostRow>(posts: T[], max = 25) {
  const list = [...posts].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, max);
  return {
    list,
    entries: list.map((p, i) => ({
      ref: `P${i + 1}`,
      titel: p.title,
      format: FORMATS.find((f) => f.key === p.format)?.label ?? p.format,
      status: statusLabel(computePostStatus(p)),
      ...(p.planned_for ? { geplant: localStamp(p.planned_for) } : {}),
      ...(p.published_at ? { veroeffentlicht: localStamp(p.published_at) } : {}),
    })),
    refs: Object.fromEntries(list.map((p, i) => [`P${i + 1}`, p.id])) as Record<string, string>,
  };
}
