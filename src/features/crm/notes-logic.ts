/**
 * Kundenverlauf und Briefing – reine Logik (ohne App/Netz, mit Unit-Tests in
 * tests/unit/kunden-briefing.test.mjs):
 *
 * - Verlauf: Notizen, Anrufe und Gespräche mit einem Kunden (Tabelle customer_notes,
 *   Skript 20261212090000_kunden_verlauf.sql).
 * - Briefing: alles Wichtige vor dem nächsten Gespräch auf einen Blick – seit wann
 *   Kunde, letzter Kontakt, nächster Termin, offenes Angebot, offene Rechnungen,
 *   Zahlverhalten – plus Gesprächstipps. Ohne KI, rechnet nur mit den eigenen Daten.
 */
import { dayLabel, KIND_LABEL, timeLabel, type EventKind } from '../appointments/appointment-logic';
import { formatDay } from '../documents/document-logic';
import { stageLabel, type FollowupKind } from '../dunning/dunning-logic';
import { formatEuro } from './order-logic';
import { clipUnits, clipWithEllipsis } from '../../lib/text';

// ---------------------------------------------------------------------------
// Verlauf
// ---------------------------------------------------------------------------

export type NoteKind = 'notiz' | 'anruf' | 'gespraech';

export type CustomerNote = {
  id: string;
  customer_id: string;
  appointment_id: string | null;
  kind: NoteKind;
  body: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export const NOTE_KINDS: { value: NoteKind; label: string }[] = [
  { value: 'notiz', label: 'Notiz' },
  { value: 'anruf', label: 'Anruf' },
  { value: 'gespraech', label: 'Gespräch' },
];

export const NOTE_KIND_LABEL: Record<NoteKind, string> = { notiz: 'Notiz', anruf: 'Anruf', gespraech: 'Gespräch' };

/** wie in der Datenbank (customer_notes_body_check) */
export const NOTE_MAX = 2000;

export function parseNoteKind(value: unknown): NoteKind {
  return value === 'anruf' || value === 'gespraech' ? value : 'notiz';
}

/** Text aufräumen: Ränder weg, höchstens eine Leerzeile am Stück, nicht länger als erlaubt. Leer → null */
export function cleanNote(text: string | null | undefined): string | null {
  const t = (text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return t ? clipUnits(t, NOTE_MAX).trim() : null;
}

/** neueste zuerst */
export function sortNotes<T extends Pick<CustomerNote, 'created_at' | 'id'>>(notes: T[]): T[] {
  return [...notes].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

/** Kurzfassung für Listen: erste Zeile, höchstens `max` Zeichen */
export function noteExcerpt(body: string, max = 80): string {
  const first = body.trim().split('\n')[0].trim();
  return clipWithEllipsis(first, max);
}

// ---------------------------------------------------------------------------
// Zeit
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

/** ganze Kalendertage zwischen zwei Zeitpunkten (lokale Zeit), positiv = `iso` liegt vor `now` */
export function daysAgo(iso: string, now: Date): number {
  const d = new Date(iso);
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((b - a) / DAY_MS);
}

/** „heute“, „gestern“, „vor 5 Tagen“, „vor 3 Wochen“, „vor 2 Monaten“, „vor über einem Jahr“ */
export function relativeDays(days: number): string {
  if (days <= 0) return 'heute';
  if (days === 1) return 'gestern';
  if (days < 14) return `vor ${days} Tagen`;
  if (days < 60) return `vor ${Math.floor(days / 7)} Wochen`;
  if (days < 365) return `vor ${Math.floor(days / 30)} Monaten`;
  return 'vor über einem Jahr';
}

function monthYear(iso: string): string {
  return new Date(iso).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
}

/** „Tag“/„Tagen“ */
const tage = (n: number) => `${n} ${n === 1 ? 'Tag' : 'Tagen'}`;

// ---------------------------------------------------------------------------
// Briefing
// ---------------------------------------------------------------------------

type BriefingCustomer = { id: string; name: string; notes: string | null; created_at: string };
type BriefingOrder = {
  id: string;
  customer_id: string;
  title: string;
  offer_sent: boolean;
  offer_accepted: boolean;
  completed: boolean;
  completed_on?: string | null;
  cancelled: boolean;
  created_at: string;
  updated_at: string;
};
type BriefingDoc = {
  id: string;
  kind: 'offer' | 'invoice';
  number: string;
  order_id: string | null;
  customer_id: string | null;
  issued_on: string;
  due_on: string | null;
  total: number;
  paid_at: string | null;
  declined_at?: string | null;
};
type BriefingFollowup = { document_id: string; kind: FollowupKind; sent_on: string };
type BriefingEvent = {
  kind: EventKind;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  done: boolean;
  customerId?: string | null;
};

export type BriefingInput = {
  customer: BriefingCustomer;
  /** alle Aufträge (die des Kunden werden herausgesucht) */
  orders: BriefingOrder[];
  documents: BriefingDoc[];
  followups: BriefingFollowup[];
  events: BriefingEvent[];
  notes: Pick<CustomerNote, 'kind' | 'body' | 'created_at' | 'id'>[];
  /** realisierter Umsatz mit dem Kunden – null = kein Recht „Finanzen“ (dann keine Beträge, keine Rechnungen) */
  revenue: number | null;
  now: Date;
};

export type BriefingTone = 'info' | 'good' | 'warn';
export type BriefingLine = { key: string; tone: BriefingTone; text: string };

export type Briefing = {
  /** „Wichtig zu wissen“ aus den Kundendaten */
  important: string | null;
  lines: BriefingLine[];
  tips: string[];
  /** nächster Termin mit dem Kunden (für die Überschrift) */
  next: { title: string; when: string; kind: EventKind } | null;
};

const MAX_TIPS = 4;
/** ab so vielen Tagen ohne Antwort ist ein Angebot „überfällig“ */
const OFFER_WAIT_DAYS = 7;
/** so lange nach dem letzten abgeschlossenen Auftrag lohnt sich ein neues Angebot */
const REPEAT_DAYS = 60;

const quote = (s: string) => `„${s}“`;

export function buildBriefing({ customer, orders, documents, followups, events, notes, revenue, now }: BriefingInput): Briefing {
  const money = revenue !== null;
  const nowIso = now.toISOString();
  const todayKey = localDayKey(now);
  const own = orders.filter((o) => o.customer_id === customer.id);
  const orderIds = new Set(own.map((o) => o.id));
  const docs = documents.filter((d) => d.customer_id === customer.id || (d.order_id !== null && orderIds.has(d.order_id)));
  const mine = events.filter((e) => e.customerId === customer.id);
  const sortedNotes = sortNotes(notes);
  const lines: BriefingLine[] = [];
  const tips: string[] = [];

  // --- Seit wann, wie viele Aufträge, Umsatz ---
  const active = own.filter((o) => !o.cancelled && !o.completed);
  const since = [customer.created_at, ...own.map((o) => o.created_at)].sort()[0];
  const parts = [`Kunde seit ${monthYear(since)}`];
  const counted = own.filter((o) => !o.cancelled);
  parts.push(
    counted.length === 0
      ? 'noch kein Auftrag'
      : `${counted.length} ${counted.length === 1 ? 'Auftrag' : 'Aufträge'}${active.length ? ` (${active.length} ${active.length === 1 ? 'läuft' : 'laufen'})` : ''}`,
  );
  if (money && revenue > 0) parts.push(`${formatEuro(revenue)} Umsatz`);
  lines.push({ key: 'since', tone: 'info', text: parts.join(' · ') });

  // --- Nächster Termin ---
  const nextEvent = mine.filter((e) => !e.done && e.end > nowIso).sort((a, b) => a.start.localeCompare(b.start))[0];
  const next = nextEvent
    ? {
        title: nextEvent.title,
        kind: nextEvent.kind,
        when: `${dayLabel(nextEvent.start, now)}${nextEvent.allDay ? '' : `, ${timeLabel(nextEvent).split('–')[0]} Uhr`}`,
      }
    : null;
  if (next) lines.push({ key: 'next', tone: 'info', text: `Nächster Termin: ${next.when} – ${KIND_LABEL[next.kind]} ${quote(next.title)}` });

  // --- Letzter Kontakt (Notiz oder erledigter Termin in der Vergangenheit) ---
  const lastNote = sortedNotes[0];
  const lastEvent = mine
    .filter((e) => e.start < nowIso && (e.done || e.end < nowIso))
    .sort((a, b) => b.start.localeCompare(a.start))[0];
  const noteAt = lastNote?.created_at ?? '';
  const eventAt = lastEvent?.start ?? '';
  if (noteAt || eventAt) {
    const fromNote = noteAt >= eventAt;
    const at = fromNote ? noteAt : eventAt;
    const days = daysAgo(at, now);
    const what = fromNote
      ? `${NOTE_KIND_LABEL[lastNote.kind]}: ${quote(noteExcerpt(lastNote.body, 70))}`
      : `${KIND_LABEL[lastEvent.kind]} ${quote(lastEvent.title)}`;
    const rel = relativeDays(days);
    lines.push({
      key: 'last',
      tone: days > 90 && active.length > 0 ? 'warn' : 'info',
      text: `Letzter Kontakt ${rel} – ${what}`,
    });
  } else {
    lines.push({ key: 'last', tone: 'info', text: 'Noch kein Kontakt notiert' });
  }

  // --- Offene Angebote (verschickt, noch nicht angenommen) ---
  const waiting = active.filter((o) => o.offer_sent && !o.offer_accepted);
  for (const o of waiting.slice(0, 2)) {
    const offer = docs
      .filter((d) => d.kind === 'offer' && d.order_id === o.id)
      .sort((a, b) => b.issued_on.localeCompare(a.issued_on))[0];
    if (offer?.declined_at) {
      lines.push({ key: `offer-${o.id}`, tone: 'warn', text: `Angebot ${quote(o.title)} wurde online abgelehnt` });
      continue;
    }
    const days = offer ? Math.max(0, daysAgo(`${offer.issued_on}T12:00:00`, now)) : null;
    const amount = money && offer ? ` (${formatEuro(offer.total)})` : '';
    lines.push({
      key: `offer-${o.id}`,
      tone: days !== null && days >= OFFER_WAIT_DAYS ? 'warn' : 'info',
      text:
        days === null
          ? `Angebot ${quote(o.title)}${amount} ist verschickt, aber noch nicht angenommen`
          : days === 0
            ? `Angebot ${quote(o.title)}${amount} ist heute rausgegangen`
            : `Angebot ${quote(o.title)}${amount} wartet seit ${tage(days)} auf Antwort`,
    });
  }
  if (waiting.length) tips.push(`Frag nach, ob zum Angebot ${quote(waiting[0].title)} noch Fragen offen sind – und wann es losgehen kann.`);

  // --- Rechnungen und Zahlverhalten (nur mit Recht „Finanzen“) ---
  if (money) {
    const open = docs
      .filter((d) => d.kind === 'invoice' && !d.paid_at)
      .sort((a, b) => (a.due_on ?? a.issued_on).localeCompare(b.due_on ?? b.issued_on));
    let overdueCount = 0;
    for (const d of open.slice(0, 3)) {
      const overdue = d.due_on && d.due_on < todayKey ? daysAgo(`${d.due_on}T12:00:00`, now) : 0;
      if (overdue > 0) {
        overdueCount++;
        const last = followups
          .filter((f) => f.document_id === d.id && f.kind !== 'review')
          .sort((a, b) => a.sent_on.localeCompare(b.sent_on))
          .pop();
        lines.push({
          key: `invoice-${d.id}`,
          tone: 'warn',
          text: `Rechnung ${d.number} über ${formatEuro(d.total)} ist seit ${tage(overdue)} überfällig${last ? ` · ${stageLabel(last.kind)} am ${formatDay(last.sent_on)}` : ''}`,
        });
      } else {
        lines.push({
          key: `invoice-${d.id}`,
          tone: 'info',
          text: `Rechnung ${d.number} über ${formatEuro(d.total)} ist offen${d.due_on ? `, fällig am ${formatDay(d.due_on)}` : ''}`,
        });
      }
    }
    if (open.length > 3) lines.push({ key: 'invoice-more', tone: 'info', text: `+ ${open.length - 3} weitere offene Rechnungen` });
    if (overdueCount) tips.push('Sprich die offene Rechnung freundlich an, bevor ihr über Neues redet.');

    // Zahlverhalten: bezahlte Rechnungen mit Frist
    const paid = docs.filter((d) => d.kind === 'invoice' && d.paid_at && d.due_on);
    if (paid.length >= 2) {
      const late = paid.map((d) => Math.max(0, daysAgo(`${d.due_on}T12:00:00`, new Date(d.paid_at!))));
      const avg = Math.round(late.reduce((s, n) => s + n, 0) / late.length);
      if (avg <= 1) lines.push({ key: 'pay', tone: 'good', text: `Zahlt pünktlich (${paid.length} Rechnungen)` });
      else {
        lines.push({
          key: 'pay',
          tone: avg > 7 ? 'warn' : 'info',
          text: `Zahlt im Schnitt ${tage(avg)} nach der Frist (${paid.length} Rechnungen)`,
        });
        if (avg > 7) tips.push('Bei neuen Aufträgen: Anzahlung oder kürzere Zahlungsfrist vereinbaren.');
      }
    }
  }

  // --- Nächster Auftrag? ---
  if (!active.length) {
    const done = own
      .filter((o) => o.completed && !o.cancelled)
      .sort((a, b) => (b.completed_on ?? b.updated_at).localeCompare(a.completed_on ?? a.updated_at))[0];
    if (done && daysAgo(done.completed_on ? `${done.completed_on}T12:00:00` : done.updated_at, now) >= REPEAT_DAYS)
      tips.push(`Biete den nächsten Auftrag an – zuletzt hast du ${quote(done.title)} gemacht.`);
  }

  if (next?.kind === 'meeting')
    tips.push('Erstgespräch: Frag nach Wunschtermin, Budget und was dem Kunden am wichtigsten ist.');
  if (!sortedNotes.length) tips.push('Schreib nach dem Gespräch eine kurze Notiz – beim nächsten Mal steht sie hier.');

  return { important: cleanNote(customer.notes), lines, tips: tips.slice(0, MAX_TIPS), next };
}

/** „JJJJ-MM-TT“ in lokaler Zeit */
function localDayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---------------------------------------------------------------------------
// Für Luna
// ---------------------------------------------------------------------------

const norm = (s: string) =>
  s
    .toLocaleLowerCase('de-DE')
    // „Müller“ = „Mueller“
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Welche Kunden meint die Nachricht? Ganzer Name oder Firma kommt vor – oder ein
 * Namensteil (ab 4 Buchstaben, z. B. der Nachname), der nur zu einem Kunden passt.
 */
export function customersMentioned<T extends { id: string; name: string; company: string | null }>(
  text: string,
  customers: T[],
  max = 3,
): T[] {
  const t = ` ${norm(text)} `;
  if (!t.trim()) return [];
  const hit = (s: string | null) => {
    const n = s ? norm(s) : '';
    return n.length >= 3 && t.includes(` ${n} `);
  };
  const found = customers.filter((c) => hit(c.name) || hit(c.company));
  if (found.length < max) {
    const words = new Map<string, T[]>();
    for (const c of customers) {
      for (const w of new Set(norm(c.name).split(' ').filter((x) => x.length >= 4))) {
        words.set(w, [...(words.get(w) ?? []), c]);
      }
    }
    for (const [w, list] of words) {
      if (list.length === 1 && t.includes(` ${w} `) && !found.includes(list[0])) found.push(list[0]);
    }
  }
  return found.slice(0, max);
}
