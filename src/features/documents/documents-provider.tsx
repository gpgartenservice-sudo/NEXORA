import { getRandomBytes } from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Customer, Order } from '@/features/crm/crm-provider';
import { isProRequired, proRequiredText } from '@/features/plan/plan-logic';
import { supabase } from '@/lib/supabase';
import { roleErrorText } from '@/features/team/roles';

import {
  addDays,
  computeTotals,
  EMPTY_SELLER,
  isPrivateBuyer,
  lastPropertyChoice,
  propertyNoteApplies,
  todayIso,
  type DocumentData,
  type DocumentKind,
  type LineItem,
  type Seller,
} from './document-logic';
import { applyDocumentChange, documentChangeError, type DocumentChange } from './document-change';
import type { LogoImage } from './logo-logic';
import { offerToken } from './offer-link';

export type StoredDocument = {
  id: string;
  order_id: string | null;
  customer_id: string | null;
  kind: DocumentKind;
  number: string;
  issued_on: string;
  due_on: string | null;
  total: number;
  data: DocumentData;
  paid_at: string | null;
  created_at: string;
  /** Angebot: geheimer Link zum Online-Annehmen */
  public_token?: string | null;
  accepted_at?: string | null;
  accepted_name?: string | null;
  declined_at?: string | null;
  decline_note?: string | null;
  /** Online widerrufen (Privatkunde, § 356a BGB) – der Auftrag ist dann storniert */
  withdrawn_at?: string | null;
  withdrawal?: { name?: string; contract?: string; email?: string } | null;
  withdrawal_mailed_at?: string | null;
  /** zuletzt geändert (Skript 20261227090000_dokumente_aendern.sql), null = noch wie erstellt */
  changed_at?: string | null;
};

export type ServiceInfo = {
  date: string | null;
  period: { from: string; to: string } | null;
  /** Arbeit an Haus oder Grundstück (nur Rechnungen mit USt an Privatkunden); fehlt = wie bei der letzten Rechnung */
  property?: boolean;
};

/** Ein Dokument in einer bestimmten Fassung */
export type DocumentVersion = { id: string; changed_at?: string | null };

export type StoredLogo = LogoImage & { id: string };

type State = {
  seller: Seller;
  /** true, sobald schon einmal Firmendaten gespeichert wurden */
  hasSettings: boolean;
  documents: StoredDocument[];
  loading: boolean;
  error: 'setup' | 'failed' | null;
  saveSeller: (values: Partial<Seller>) => Promise<{ error?: string }>;
  issue: (kind: DocumentKind, order: Order, customer: Customer, service?: ServiceInfo) => Promise<{ data?: StoredDocument; error?: string }>;
  setPaid: (id: string, paid: boolean) => Promise<{ error?: string }>;
  /**
   * Inhalt ändern (Luna): Die Nummer bleibt, die bisherige Fassung hebt die Datenbank auf.
   * version = Fassung, die der Nutzer gesehen hat (hat sie sich geändert, passiert nichts);
   * customer = aktueller Kunde, falls seine Daten neu übernommen werden sollen.
   */
  changeDocument: (
    version: DocumentVersion,
    change: DocumentChange,
    customer?: Customer | null,
  ) => Promise<{ data?: StoredDocument; error?: string }>;
  /** Löschen (Luna): Die Nummer wird nicht neu vergeben, die Fassung hebt die Datenbank auf. */
  deleteDocument: (version: DocumentVersion) => Promise<{ error?: string }>;
  documentsFor: (orderId: string) => StoredDocument[];
  /** Aktuelles Firmenlogo */
  logo: StoredLogo | null;
  uploadLogo: (image: LogoImage) => Promise<{ error?: string }>;
  removeLogo: () => Promise<{ error?: string }>;
  /** Logo, das beim Erstellen eines Dokuments galt (für dessen PDF) */
  logoFor: (doc: { data: DocumentData }) => Promise<LogoImage | null>;
  /** Angebot: geheimen Link zum Online-Annehmen anlegen (bleibt danach gleich) */
  shareOffer: (id: string) => Promise<{ token?: string; error?: string }>;
  /** Dokumente neu laden (z. B. um eine Online-Annahme zu sehen) */
  reload: () => Promise<void>;
};

const Ctx = createContext<State | null>(null);
const MISSING = ['PGRST205', '42P01', 'PGRST106', 'PGRST202'];

const SELLER_KEYS = Object.keys(EMPTY_SELLER) as (keyof Seller)[];

function toSeller(row: Record<string, unknown> | null): Seller {
  if (!row) return { ...EMPTY_SELLER };
  const s = { ...EMPTY_SELLER } as Record<string, unknown>;
  for (const k of SELLER_KEYS) if (row[k] !== undefined && row[k] !== null) s[k] = row[k];
  s.vat_rate = Number(s.vat_rate);
  return s as Seller;
}

function toDocument(row: Record<string, unknown>): StoredDocument {
  return { ...(row as unknown as StoredDocument), total: Number(row.total) };
}

const LOGO_MISSING = [...MISSING, 'PGRST204', '42703'];

function logoErrorText(error: { code?: string; message?: string }, fallback: string): string {
  if (error.code && LOGO_MISSING.includes(error.code)) {
    return 'Das Logo kann noch nicht gespeichert werden: Das Datenbank-Skript fürs Firmenlogo fehlt (20261105090000_business_logo.sql, siehe supabase/README.md).';
  }
  return roleErrorText(error.message) ?? `${fallback}\n\nTechnische Details: ${error.message ?? 'unbekannt'}`;
}

async function fetchLogo(id: string): Promise<LogoImage | null> {
  const { data, error } = await supabase.from('business_logos').select('mime, data, width, height').eq('id', id).maybeSingle();
  if (error) console.warn('[Logo]', error);
  return (data as LogoImage | null) ?? null;
}

function errorText(error: { code?: string; message?: string }, fallback: string): string {
  if (error.code && MISSING.includes(error.code)) {
    return 'Angebote und Rechnungen sind noch nicht eingerichtet: Das Datenbank-Skript dafür fehlt (siehe supabase/README.md).';
  }
  return roleErrorText(error.message) ?? `${fallback}\n\nTechnische Details: ${error.message ?? 'unbekannt'}`;
}

/** Die Positionen eines Dokuments – aus dem Auftrag übernommen. */
export function itemsFromOrder(order: Order): LineItem[] {
  return [
    {
      description: order.title,
      details: order.description,
      quantity: 1,
      unit: order.billing === 'monthly' ? 'Monat' : 'pauschal',
      unit_price: order.price ?? 0,
    },
  ];
}

export function buildDocumentData(kind: DocumentKind, seller: Seller, order: Order, customer: Customer, service?: ServiceInfo): DocumentData {
  const items = itemsFromOrder(order);
  const buyer = { name: customer.name, company: customer.company, address: customer.address, email: customer.email };
  const invoice = kind === 'invoice';
  return {
    kind,
    seller,
    buyer,
    items,
    totals: computeTotals(items, order.discount_percent, seller.small_business, seller.vat_rate),
    small_business: seller.small_business,
    service_date: kind === 'invoice' ? (service?.date ?? null) : null,
    service_period: kind === 'invoice' ? (service?.period ?? null) : null,
    monthly: order.billing === 'monthly',
    property_work: invoice && propertyNoteApplies(seller, buyer) && !!service?.property,
    late_notice: invoice && isPrivateBuyer(buyer),
  };
}

async function fetchAll() {
  const [s, d] = await Promise.all([
    supabase.from('business_settings').select('*').maybeSingle(),
    supabase.from('documents').select('*').order('created_at', { ascending: false }),
  ]);
  return { settings: s.data as Record<string, unknown> | null, documents: (d.data ?? []).map(toDocument), error: s.error ?? d.error };
}

/** Firmendaten, Angebote und Rechnungen des angemeldeten Nutzers. */
export function DocumentsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [seller, setSeller] = useState<Seller>({ ...EMPTY_SELLER });
  const [hasSettings, setHasSettings] = useState(false);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<State['error']>(null);
  const [logo, setLogo] = useState<StoredLogo | null>(null);
  /** Geladene Logos nach id (auch ältere Versionen für ältere Dokumente) */
  const logoCache = useRef(new Map<string, LogoImage | null>());
  // immer die neuesten Firmendaten – auch direkt nach dem Speichern (Luna ändert
  // z. B. die IBAN und schreibt gleich danach die Rechnung)
  const sellerNow = useRef(seller);
  useEffect(() => {
    sellerNow.current = seller;
  }, [seller]);
  // für den Vorschlag „Arbeit an Haus oder Grundstück“, wenn Luna die Rechnung schreibt
  const documentsNow = useRef(documents);
  useEffect(() => {
    documentsNow.current = documents;
  }, [documents]);

  useEffect(() => {
    let active = true;
    fetchAll().then(async (r) => {
      if (!active) return;
      if (r.error) {
        console.warn('[Dokumente]', r.error);
        setError(MISSING.includes(r.error.code) ? 'setup' : 'failed');
      } else {
        const s = toSeller(r.settings);
        const current = s.logo_id ? await fetchLogo(s.logo_id) : null;
        if (!active) return;
        if (s.logo_id) logoCache.current.set(s.logo_id, current);
        setLogo(s.logo_id && current ? { ...current, id: s.logo_id } : null);
        setSeller(s);
        setHasSettings(!!r.settings);
        setDocuments(r.documents);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const saveSeller = useCallback(
    async (values: Partial<Seller>) => {
      const { data, error: err } = await supabase
        .from('business_settings')
        .upsert({ user_id: userId, ...values }, { onConflict: 'user_id' })
        .select('*')
        .single();
      if (err) {
        if (['PGRST204', '42703'].includes(err.code) && /privacy_url/.test(err.message ?? ''))
          return {
            error:
              'Für den Link zur Datenschutzerklärung fehlt noch das Datenbank-Skript 20261119090000_customer_invites.sql (siehe supabase/README.md). Lass das Feld leer, um den Rest zu speichern.',
          };
        if (['PGRST204', '42703'].includes(err.code) && /legal_form|partners|managing_director|register_/.test(err.message ?? ''))
          return {
            error:
              'Für die Rechtsform fehlt noch das Datenbank-Skript 20261120090000_feinschliff.sql (siehe supabase/README.md).',
          };
        if (['PGRST204', '42703'].includes(err.code) && /review_url/.test(err.message ?? ''))
          return {
            error:
              'Für den Bewertungs-Link fehlt noch das Datenbank-Skript 20261110090000_invoice_followups.sql (siehe supabase/README.md). Lass das Feld leer, um den Rest zu speichern.',
          };
        return { error: errorText(err, 'Die Firmendaten konnten nicht gespeichert werden.') };
      }
      const next = toSeller(data as Record<string, unknown>);
      sellerNow.current = next;
      setSeller(next);
      setHasSettings(true);
      setError(null);
      return {};
    },
    [userId],
  );

  const issue = useCallback<State['issue']>(
    async (kind, order, customer, service) => {
      const seller = sellerNow.current;
      const withProperty =
        service && service.property === undefined ? { ...service, property: lastPropertyChoice(documentsNow.current) } : service;
      const data = buildDocumentData(kind, seller, order, customer, withProperty);
      const today = todayIso();
      const due = kind === 'invoice' ? addDays(today, seller.payment_days) : addDays(today, seller.offer_validity_days);
      const { data: row, error: err } = await supabase.rpc('issue_document', {
        p_order_id: order.id,
        p_kind: kind,
        p_data: data,
        p_total: data.totals.gross,
        p_due_on: due,
      });
      if (err) return { error: errorText(err, `${kind === 'invoice' ? 'Die Rechnung' : 'Das Angebot'} konnte nicht erstellt werden.`) };
      const doc = toDocument(row as Record<string, unknown>);
      setDocuments((list) => [doc, ...list]);
      return { data: doc };
    },
    [],
  );

  const setPaid = useCallback(async (id: string, paid: boolean) => {
    const { data, error: err } = await supabase
      .from('documents')
      .update({ paid_at: paid ? new Date().toISOString() : null })
      .eq('id', id)
      .select('*')
      .single();
    if (err) return { error: errorText(err, 'Das hat nicht geklappt.') };
    const doc = toDocument(data as Record<string, unknown>);
    setDocuments((list) => list.map((d) => (d.id === id ? doc : d)));
    return {};
  }, []);

  const reload = useCallback(async () => {
    const { data, error: err } = await supabase.from('documents').select('*').order('created_at', { ascending: false });
    if (!err) setDocuments((data ?? []).map(toDocument));
  }, []);

  /** Ändern/Löschen hat nicht geklappt: Text dazu; war der Stand hier veraltet, gleich neu laden */
  const changeFailed = useCallback(
    async (err: { code?: string; message?: string }, number: string, fallback: string) => {
      console.warn('[Dokument ändern]', err);
      if (/document_changed|document_not_found|offer_accepted/.test(err.message ?? '')) await reload();
      return { error: documentChangeError(err, number) ?? errorText(err, fallback) };
    },
    [reload],
  );

  const changeDocument = useCallback<State['changeDocument']>(
    async ({ id, changed_at }, change, customer) => {
      const doc = documentsNow.current.find((d) => d.id === id);
      if (!doc) return { error: 'Dieses Dokument gibt es nicht mehr.' };
      const next = applyDocumentChange(doc, change, { seller: sellerNow.current, customer });
      const { data: row, error: err } = await supabase.rpc('change_document', {
        p_id: id,
        p_changed_at: changed_at ?? null,
        p_data: next.data,
        p_total: next.total,
        p_issued_on: next.issued_on,
        p_due_on: next.due_on,
      });
      if (err) return changeFailed(err, doc.number, `${doc.number} konnte nicht geändert werden.`);
      const changed = toDocument(row as Record<string, unknown>);
      setDocuments((list) => list.map((d) => (d.id === id ? changed : d)));
      return { data: changed };
    },
    [changeFailed],
  );

  const deleteDocument = useCallback<State['deleteDocument']>(
    async ({ id, changed_at }) => {
      const doc = documentsNow.current.find((d) => d.id === id);
      if (!doc) return { error: 'Dieses Dokument gibt es nicht mehr.' };
      const { error: err } = await supabase.rpc('delete_document', { p_id: id, p_changed_at: changed_at ?? null });
      if (err) return changeFailed(err, doc.number, `${doc.number} konnte nicht gelöscht werden.`);
      setDocuments((list) => list.filter((d) => d.id !== id));
      return {};
    },
    [changeFailed],
  );

  const shareOffer = useCallback(
    async (id: string) => {
      const doc = documents.find((d) => d.id === id);
      if (doc?.public_token) return { token: doc.public_token };
      const token = offerToken((n) => getRandomBytes(n));
      const { data, error: err } = await supabase
        .from('documents')
        .update({ public_token: token })
        .eq('id', id)
        .select('*')
        .single();
      if (err) {
        if (isProRequired(err)) return { error: proRequiredText('offer_link') };
        if (err.code === 'PGRST204' || err.code === '42703' || err.code === '42501')
          return {
            error:
              'Online-Angebote brauchen noch das Datenbank-Skript 20261113090000_offer_links_mail.sql (siehe supabase/README.md).',
          };
        return { error: errorText(err, 'Der Link konnte nicht erstellt werden.') };
      }
      const updated = toDocument(data as Record<string, unknown>);
      setDocuments((list) => list.map((d) => (d.id === id ? updated : d)));
      return { token };
    },
    [documents],
  );

  const logoFor = useCallback(async (doc: { data: DocumentData }) => {
    const id = doc.data.seller?.logo_id;
    if (!id) return null;
    const cache = logoCache.current;
    if (cache.has(id)) return cache.get(id) ?? null;
    const found = await fetchLogo(id);
    cache.set(id, found);
    return found;
  }, []);

  /** Alte Logo-Version löschen – aber nur, wenn kein Dokument sie noch braucht. */
  const cleanupLogo = useCallback(
    async (id: string | null) => {
      if (!id || documents.some((d) => d.data.seller?.logo_id === id)) return;
      const { error: err } = await supabase.from('business_logos').delete().eq('id', id);
      if (!err) logoCache.current.delete(id);
    },
    [documents],
  );

  const setLogoId = useCallback(
    async (logoId: string | null) =>
      supabase.from('business_settings').upsert({ user_id: userId, logo_id: logoId }, { onConflict: 'user_id' }).select('*').single(),
    [userId],
  );

  const uploadLogo = useCallback(
    async (image: LogoImage) => {
      const previous = seller.logo_id;
      const { data: row, error: err } = await supabase
        .from('business_logos')
        .insert({ mime: image.mime, data: image.data, width: image.width, height: image.height })
        .select('id')
        .single();
      if (err || !row) return { error: logoErrorText(err ?? {}, 'Das Logo konnte nicht gespeichert werden.') };
      const id = (row as { id: string }).id;
      const { data: settings, error: err2 } = await setLogoId(id);
      if (err2) {
        await supabase.from('business_logos').delete().eq('id', id);
        return { error: logoErrorText(err2, 'Das Logo konnte nicht gespeichert werden.') };
      }
      logoCache.current.set(id, image);
      setSeller(toSeller(settings as Record<string, unknown>));
      setHasSettings(true);
      setLogo({ ...image, id });
      await cleanupLogo(previous);
      return {};
    },
    [seller.logo_id, setLogoId, cleanupLogo],
  );

  const removeLogo = useCallback(async () => {
    const previous = seller.logo_id;
    const { data: settings, error: err } = await setLogoId(null);
    if (err) return { error: logoErrorText(err, 'Das Logo konnte nicht entfernt werden.') };
    setSeller(toSeller(settings as Record<string, unknown>));
    setLogo(null);
    await cleanupLogo(previous);
    return {};
  }, [seller.logo_id, setLogoId, cleanupLogo]);

  const value = useMemo<State>(
    () => ({
      seller,
      hasSettings,
      documents,
      loading,
      error,
      saveSeller,
      issue,
      setPaid,
      changeDocument,
      deleteDocument,
      documentsFor: (orderId) => documents.filter((d) => d.order_id === orderId),
      logo,
      uploadLogo,
      removeLogo,
      logoFor,
      shareOffer,
      reload,
    }),
    [
      seller,
      hasSettings,
      documents,
      loading,
      error,
      saveSeller,
      issue,
      setPaid,
      changeDocument,
      deleteDocument,
      logo,
      uploadLogo,
      removeLogo,
      logoFor,
      shareOffer,
      reload,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDocuments(): State {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDocuments muss innerhalb von DocumentsProvider verwendet werden');
  return ctx;
}

/** Status einer Rechnung: offen, überfällig oder bezahlt. */
export function invoiceState(doc: StoredDocument, today = todayIso()): 'paid' | 'overdue' | 'open' {
  if (doc.paid_at) return 'paid';
  if (doc.due_on && doc.due_on < today) return 'overdue';
  return 'open';
}
