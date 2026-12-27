/**
 * Vorhandene Angebote und Rechnungen ändern – reine Logik ohne App/Netz
 * (tests/unit/document-change.test.mjs). Gespeichert wird über change_document() bzw.
 * delete_document() (Skript 20261227090000_dokumente_aendern.sql): Die bisherige Fassung
 * bleibt dort in document_history, die Nummer bleibt immer gleich.
 */
import {
  addDays,
  computeTotals,
  formatDay,
  formatMoney,
  isPrivateBuyer,
  missingBuyerFields,
  propertyNoteApplies,
  type Buyer,
  type DocumentData,
  type DocumentKind,
  type LineItem,
  type Seller,
} from './document-logic';

/** Änderung an einer Position: nr = vorhandene (ab 1), null = neue Position; null-Felder bleiben */
export type PositionChange = {
  nr: number | null;
  remove: boolean;
  description: string | null;
  /** '' = leeren */
  details: string | null;
  quantity: number | null;
  unit: string | null;
  unit_price: number | null;
};

/** Was sich an einem Dokument ändern soll: null = bleibt, '' = leeren */
export type DocumentChange = {
  positions: PositionChange[];
  discount_percent: number | null;
  vat_rate: number | null;
  issued_on: string | null;
  /** Rechnung: zahlbar bis · Angebot: gültig bis */
  due_on: string | null;
  service_date: string | null;
  service_period: { from: string; to: string } | null;
  buyer_name: string | null;
  buyer_company: string | null;
  buyer_address: string | null;
  buyer_email: string | null;
  /** Empfänger aus der Kundenakte neu übernehmen */
  customer_data: boolean;
  /** Absender (Firmendaten, Bank, Logo, Kleinunternehmer) neu übernehmen */
  company_data: boolean;
};

export const NO_CHANGE: DocumentChange = {
  positions: [],
  discount_percent: null,
  vat_rate: null,
  issued_on: null,
  due_on: null,
  service_date: null,
  service_period: null,
  buyer_name: null,
  buyer_company: null,
  buyer_address: null,
  buyer_email: null,
  customer_data: false,
  company_data: false,
};

/** Was von einem gespeicherten Dokument gebraucht wird */
export type ChangeableDocument = {
  kind: DocumentKind;
  number: string;
  issued_on: string;
  due_on: string | null;
  total: number;
  data: DocumentData;
};

/** Aktueller Stand von Firma und Kunde (für „neu übernehmen“) */
export type CurrentParties = { seller?: Seller | null; customer?: Buyer | null };

export type ChangedDocument = Pick<ChangeableDocument, 'issued_on' | 'due_on' | 'total' | 'data'>;

/** Umsatzsteuersätze, die man in den Firmendaten wählen kann */
export const VAT_RATES = [19, 7] as const;

const dayDiff = (from: string, to: string) =>
  Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

function changeItems(items: LineItem[], changes: PositionChange[], monthly: boolean): LineItem[] {
  const list: (LineItem | null)[] = items.map((i) => ({ ...i }));
  const added: LineItem[] = [];
  for (const c of changes) {
    if (c.nr === null) {
      if (c.remove) continue;
      added.push({
        description: c.description ?? '',
        details: c.details || null,
        quantity: c.quantity ?? 1,
        unit: c.unit ?? (monthly ? 'Monat' : 'pauschal'),
        unit_price: c.unit_price ?? 0,
      });
      continue;
    }
    const item = list[c.nr - 1];
    if (!item) continue;
    if (c.remove) {
      list[c.nr - 1] = null;
      continue;
    }
    if (c.description) item.description = c.description;
    if (c.details !== null) item.details = c.details || null;
    if (c.quantity !== null) item.quantity = c.quantity;
    if (c.unit) item.unit = c.unit;
    if (c.unit_price !== null) item.unit_price = c.unit_price;
  }
  return [...list.filter((i): i is LineItem => !!i), ...added];
}

/** Änderung anwenden: neues Dokument mit neu gerechneten Summen (das alte bleibt, wie es ist). */
export function applyDocumentChange(doc: ChangeableDocument, c: DocumentChange, current: CurrentParties = {}): ChangedDocument {
  const old = doc.data;
  const invoice = doc.kind === 'invoice';
  const seller = c.company_data && current.seller ? current.seller : old.seller;
  const smallBusiness = c.company_data && current.seller ? current.seller.small_business : old.small_business;
  const vatRate = c.vat_rate ?? (c.company_data && current.seller ? current.seller.vat_rate : old.totals.vat_rate);

  const customer = c.customer_data ? current.customer : null;
  const buyer: Buyer = customer
    ? { name: customer.name, company: customer.company, address: customer.address, email: customer.email }
    : { ...old.buyer };
  if (c.buyer_name) buyer.name = c.buyer_name;
  if (c.buyer_company !== null) buyer.company = c.buyer_company || null;
  if (c.buyer_address !== null) buyer.address = c.buyer_address || null;
  if (c.buyer_email !== null) buyer.email = c.buyer_email || null;

  const items = changeItems(old.items, c.positions, old.monthly);
  const data: DocumentData = {
    ...old,
    seller,
    buyer,
    items,
    totals: computeTotals(items, c.discount_percent ?? old.totals.discount_percent, smallBusiness, vatRate),
    small_business: smallBusiness,
  };
  if (invoice) {
    // Datum oder Zeitraum – nie beides
    if (c.service_period) {
      data.service_period = c.service_period;
      data.service_date = null;
    } else if (c.service_date) {
      data.service_date = c.service_date;
      data.service_period = null;
    }
    // Hinweise für Privatkunden hängen am Empfänger; ältere Rechnungen ohne die Felder bleiben so
    if (old.late_notice !== undefined) data.late_notice = isPrivateBuyer(buyer);
    if (old.property_work) data.property_work = propertyNoteApplies({ small_business: smallBusiness }, buyer);
  }

  const issued = c.issued_on ?? doc.issued_on;
  // neues Datum ohne neue Frist: die Frist wandert mit (z. B. weiter 14 Tage)
  const due =
    c.due_on !== null
      ? c.due_on || null
      : c.issued_on && doc.due_on
        ? addDays(issued, Math.max(0, dayDiff(doc.issued_on, doc.due_on)))
        : doc.due_on;
  return { issued_on: issued, due_on: due, total: data.totals.gross, data };
}

/** Was der Änderung im Weg steht – leer = kann gespeichert werden (die Datenbank prüft es noch einmal). */
export function documentChangeProblems(
  doc: ChangeableDocument,
  c: DocumentChange,
  current: CurrentParties,
  today: string,
): string[] {
  const out: string[] = [];
  const invoice = doc.kind === 'invoice';
  for (const p of c.positions) {
    if (p.nr !== null || p.remove) continue;
    if (!p.description) out.push('die Leistung der neuen Position');
    else if (p.unit_price === null) out.push(`der Preis für „${p.description}“`);
  }
  if (c.customer_data && !current.customer) out.push('der Kunde (es gibt ihn nicht mehr)');
  const next = applyDocumentChange(doc, c, current);
  if (!next.data.items.length) out.push('mindestens eine Position');
  if (next.total < 0) out.push('ein Gesamtbetrag ab 0 €');
  out.push(...missingBuyerFields(next.data.buyer, doc.kind));
  if (next.issued_on !== doc.issued_on) {
    if (next.issued_on.slice(0, 4) !== doc.issued_on.slice(0, 4))
      out.push(`ein Datum im Jahr ${doc.issued_on.slice(0, 4)} (steckt in der Nummer)`);
    else if (next.issued_on > today) out.push(`ein ${invoice ? 'Rechnungsdatum' : 'Angebotsdatum'}, das nicht in der Zukunft liegt`);
  }
  if (next.due_on && next.due_on < next.issued_on)
    out.push(invoice ? 'eine Zahlungsfrist nach dem Rechnungsdatum' : 'eine Gültigkeit nach dem Angebotsdatum');
  return [...new Set(out)];
}

const quantity = (i: LineItem) => `${i.quantity.toLocaleString('de-DE')} ${i.unit}`.trim();
/** "Hecke schneiden · 2 Std × 40,00 €" */
const itemText = (i: LineItem) => `${i.description} · ${quantity(i)} × ${formatMoney(i.unit_price)}`;
const serviceText = (d: DocumentData) =>
  d.service_period ? `${formatDay(d.service_period.from)} – ${formatDay(d.service_period.to)}` : formatDay(d.service_date) || 'keine Angabe';

/** Zeilen für die Karte: nur, was sich wirklich ändert, und am Ende immer der Gesamtbetrag. */
export function documentChangeRows(doc: ChangeableDocument, c: DocumentChange, current: CurrentParties = {}): [string, string][] {
  const next = applyDocumentChange(doc, c, current);
  const invoice = doc.kind === 'invoice';
  const rows: [string, string][] = [];
  const single = applyDocumentChange(doc, { ...NO_CHANGE, positions: c.positions.filter((p) => p.nr !== null && !p.remove) }).data.items;
  const removed = new Set(c.positions.filter((p) => p.remove).map((p) => p.nr));
  doc.data.items.forEach((item, i) => {
    if (removed.has(i + 1)) rows.push([`Position ${i + 1}`, `wird entfernt: ${item.description}`]);
    else if (JSON.stringify(single[i]) !== JSON.stringify(item)) {
      const text = itemText(single[i]);
      rows.push([`Position ${i + 1}`, text === itemText(item) ? `${text} (Beschreibung geändert)` : text]);
    }
  });
  const added = c.positions.filter((p) => p.nr === null && !p.remove).length;
  next.data.items.slice(next.data.items.length - added).forEach((item, i) => {
    if (added) rows.push([added > 1 ? `Neue Position ${i + 1}` : 'Neue Position', itemText(item)]);
  });
  const before = doc.data;
  const after = next.data;
  const changed = (label: string, a: string | null, b: string | null) => {
    if ((a ?? '') !== (b ?? '')) rows.push([label, b || 'wird geleert']);
  };
  if (after.totals.discount_percent !== before.totals.discount_percent)
    rows.push(['Rabatt', `${after.totals.discount_percent.toLocaleString('de-DE')} %`]);
  if (after.small_business !== before.small_business)
    rows.push(['Umsatzsteuer', after.small_business ? 'ohne (Kleinunternehmer)' : `${after.totals.vat_rate.toLocaleString('de-DE')} %`]);
  else if (after.totals.vat_rate !== before.totals.vat_rate)
    rows.push(['Umsatzsteuer', `${after.totals.vat_rate.toLocaleString('de-DE')} %`]);
  changed(invoice ? 'Rechnungsdatum' : 'Angebotsdatum', formatDay(doc.issued_on), formatDay(next.issued_on));
  if (next.due_on !== doc.due_on) rows.push([invoice ? 'Zahlbar bis' : 'Gültig bis', formatDay(next.due_on) || 'ohne Datum']);
  if (invoice) changed(after.service_period ? 'Leistungszeitraum' : 'Leistungsdatum', serviceText(before), serviceText(after));
  changed('Empfänger', before.buyer.name, after.buyer.name);
  changed('Firma', before.buyer.company, after.buyer.company);
  changed('Anschrift', before.buyer.address, after.buyer.address);
  changed('E-Mail', before.buyer.email, after.buyer.email);
  if (c.company_data) rows.push(['Absender', 'deine aktuellen Firmendaten']);
  rows.push([
    'Gesamt',
    next.total === doc.total ? `bleibt ${formatMoney(doc.total)}` : `${formatMoney(doc.total)} → ${formatMoney(next.total)}`,
  ]);
  return rows;
}

/** Ändert sich am Dokument überhaupt etwas? */
export function changesDocument(doc: ChangeableDocument, c: DocumentChange, current: CurrentParties = {}): boolean {
  const next = applyDocumentChange(doc, c, current);
  return (
    next.issued_on !== doc.issued_on || next.due_on !== doc.due_on || stable(next.data) !== stable(doc.data)
  );
}

/** JSON mit sortierten Schlüsseln (die Datenbank gibt sie in anderer Reihenfolge zurück) */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join()}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join()}}`;
  return JSON.stringify(v ?? null);
}

/** Online angenommen = Vertrag mit dem Kunden: weder ändern noch löschen */
export function lockedReason(doc: { kind: DocumentKind; number: string; accepted_at?: string | null }): string | null {
  return doc.kind === 'offer' && doc.accepted_at
    ? `${doc.number} hat dein Kunde online angenommen – das ist ein Vertrag und bleibt, wie es ist.`
    : null;
}

/** Fehler von change_document/delete_document -> Text für die Anzeige (null = unbekannt) */
export function documentChangeError(error: { code?: string; message?: string }, number: string): string | null {
  const msg = error.message ?? '';
  if (error.code === 'PGRST202' || error.code === '42883')
    return 'Angebote und Rechnungen lassen sich noch nicht ändern oder löschen: Das Datenbank-Skript dafür fehlt (20261227090000_dokumente_aendern.sql, siehe supabase/README.md).';
  if (/document_changed/.test(msg))
    return `${number} wurde inzwischen woanders geändert. Ich habe den neuen Stand geladen – schau bitte drüber und sag es mir dann noch einmal.`;
  if (/document_not_found/.test(msg)) return `${number} gibt es nicht mehr.`;
  if (/offer_accepted/.test(msg))
    return `${number} hat dein Kunde inzwischen online angenommen – das ist ein Vertrag und bleibt, wie es ist.`;
  if (/invalid_date/.test(msg)) return `Das Datum passt nicht zu ${number}.`;
  return null;
}
