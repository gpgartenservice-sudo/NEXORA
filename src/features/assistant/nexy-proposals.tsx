import { router } from 'expo-router';
import {
  ArrowUpRight,
  Ban,
  Briefcase,
  Building,
  CalendarClock,
  CalendarPlus,
  CalendarX,
  Check,
  CircleCheck,
  Clock,
  Download,
  Euro,
  FileCog,
  FileText,
  FileX,
  Goal as GoalIcon,
  Hash,
  HeartPulse,
  KeyRound,
  ListChecks,
  MailPlus,
  Megaphone,
  MessageCircle,
  Pencil,
  Receipt,
  RotateCcw,
  Trash,
  UserCog,
  UserRound,
  UserX,
  Wallet,
  NotebookPen,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { TextLink } from '@/components/ui/text-link';
import { Colors, Radius, Spacing, accentAlpha } from '@/constants/theme';
import { GlassBackdrop, glassSurface } from '@/components/ui/glass';
import { clashes, DEFAULT_MINUTES, timeLabel, type CalendarEvent } from '@/features/appointments/appointment-logic';
import { useCalendarEvents } from '@/features/appointments/use-calendar-events';
import { useCrm } from '@/features/crm/crm-provider';
import { documentChangeRows } from '@/features/documents/document-change';
import { formatMoney } from '@/features/documents/document-logic';
import { useDocuments } from '@/features/documents/documents-provider';
import { formatEuro } from '@/features/crm/order-logic';
import { NOTE_KIND_LABEL } from '@/features/crm/notes-logic';
import { categoryLabel, incomeProofMonths, monthLabel } from '@/features/finance/finance-logic';
import { shortDateTime } from '@/features/social/post-card';
import { FORMATS, platformLabel } from '@/features/social/social-logic';
import { PERIOD_LABEL } from '@/features/goals/goals-logic';
import { AREA_LABEL, AREAS, ROLE_LABEL, type Area, type Level } from '@/features/team/roles';
import { CATEGORY_LABEL } from '@/features/vault/vault-logic';
import { toDate, toMs } from '@/lib/dates';

import {
  COMPANY_FIELD_LABEL,
  goalLabel,
  partiesFor,
  proposalLabel,
  whenLabel,
  type CompanyChange,
  type Proposal,
} from './assistant-logic';
import { useRunProposals } from './nexy-guide';
import { useNexy, type NexyMessage } from './nexy-provider';
import { CONFIRM_HINT, confirmationNeeded } from './safety-logic';

const REPEAT = { once: 'einmalig', monthly: 'monatlich', yearly: 'jährlich' } as const;
const METRIC_LABEL = { views: 'Aufrufe', likes: 'Likes', comments: 'Kommentare', shares: 'Geteilt', saves: 'Gespeichert' } as const;
/** "2026-11-07" -> "07.11.2026" */
const day = (d: string) => d.split('-').reverse().join('.');

function head(p: Proposal): { icon: LucideIcon; kind: string; title: string } {
  switch (p.kind) {
    case 'customer':
      return { icon: UserRound, kind: 'Neuer Kunde', title: p.data.name };
    case 'customer_delete':
      return { icon: UserX, kind: 'Kunde löschen', title: p.data.name };
    case 'order_delete':
      return { icon: Trash, kind: 'Auftrag löschen', title: p.order.title ?? 'Auftrag wählen' };
    case 'order':
      return { icon: Briefcase, kind: 'Auftrag', title: p.data.title };
    case 'expense':
      return { icon: Wallet, kind: 'Ausgabe', title: p.data.title };
    case 'post':
      return { icon: Megaphone, kind: 'Post-Idee', title: p.data.title };
    case 'document':
      return {
        icon: p.data.docKind === 'invoice' ? Receipt : FileText,
        kind: p.data.docKind === 'invoice' ? 'Rechnung als PDF' : 'Angebot als PDF',
        title: p.order.title ?? 'Auftrag wählen',
      };
    case 'income_proof':
      return { icon: FileText, kind: 'PDF', title: 'Einkommensnachweis' };
    case 'existing_pdf':
      return { icon: Download, kind: 'PDF erneut speichern', title: p.data.number };
    case 'mark_paid':
      return p.data.paid
        ? { icon: CircleCheck, kind: 'Rechnung bezahlt', title: p.data.number }
        : { icon: RotateCcw, kind: 'Rechnung wieder offen', title: p.data.number };
    case 'document_change':
      return { icon: FileCog, kind: p.document.kind === 'invoice' ? 'Rechnung ändern' : 'Angebot ändern', title: p.document.number };
    case 'document_delete':
      return { icon: FileX, kind: p.document.kind === 'invoice' ? 'Rechnung löschen' : 'Angebot löschen', title: p.document.number };
    case 'vault_change':
      return { icon: p.data.remove ? Trash : FileCog, kind: p.data.remove ? 'Dokument löschen' : 'Dokument ändern', title: p.file.title };
    case 'number_new':
      return { icon: Hash, kind: 'Neue Nummer', title: p.data.title };
    case 'number_change':
      return { icon: p.data.remove ? Trash : Hash, kind: p.data.remove ? 'Nummer löschen' : 'Nummer ändern', title: p.number.title };
    case 'customer_change':
      return { icon: Pencil, kind: 'Kunde ändern', title: p.customer.name };
    case 'customer_note':
      return { icon: NotebookPen, kind: `${NOTE_KIND_LABEL[p.data.noteKind]} im Verlauf`, title: p.customer.name };
    case 'order_change':
      return {
        icon: p.data.cancelled === true ? Ban : p.data.completed === true ? CircleCheck : Pencil,
        kind:
          p.data.cancelled === true
            ? 'Auftrag stornieren'
            : p.data.completed === true
              ? 'Auftrag abschließen'
              : 'Auftrag ändern',
        title: p.order.title ?? 'Auftrag wählen',
      };
    case 'expense_change':
      return { icon: p.data.remove ? Trash : Wallet, kind: p.data.remove ? 'Ausgabe löschen' : 'Ausgabe ändern', title: p.expense.title };
    case 'post_change':
      return { icon: p.data.remove ? Trash : Megaphone, kind: p.data.remove ? 'Post löschen' : 'Post ändern', title: p.post.title };
    case 'goal_change':
      return {
        icon: p.data.remove ? Trash : GoalIcon,
        kind: p.data.remove ? 'Ziel löschen' : p.data.archived === true ? 'Ziel archivieren' : 'Ziel ändern',
        title: p.goal.title ?? goalLabel(p.goal),
      };
    case 'company_change':
      return { icon: Building, kind: 'Firmendaten ändern', title: 'Firma' };
    case 'open':
      return { icon: ArrowUpRight, kind: 'Öffnen', title: p.data.label };
    case 'appointment':
      return { icon: CalendarPlus, kind: 'Neuer Termin', title: p.data.title };
    case 'order_date':
      return {
        icon: CalendarClock,
        kind: p.data.field === 'meeting' ? 'Erstgespräch im Auftrag' : 'Ausführung im Auftrag',
        title: p.order.title ?? 'Auftrag wählen',
      };
    case 'order_price':
      return { icon: Euro, kind: 'Preis im Auftrag', title: p.order.title ?? 'Auftrag wählen' };
    case 'todo':
      return { icon: ListChecks, kind: p.assignee?.id ? `To-do für ${p.assignee.name}` : 'Neues To-do', title: p.data.title };
    case 'team_message':
      return { icon: MessageCircle, kind: 'Nachricht im Team', title: p.data.label };
    case 'team_member':
      return { icon: p.data.remove ? UserX : UserCog, kind: p.data.remove ? 'Aus dem Team entfernen' : 'Person im Team ändern', title: p.data.name };
    case 'team_invite':
      return { icon: MailPlus, kind: 'Ins Team einladen', title: p.data.email };
    case 'team_access':
      return { icon: KeyRound, kind: 'Rechte ändern', title: 'Mitarbeiter' };
    case 'absence':
      return {
        icon: p.data.kind === 'krank' ? HeartPulse : CalendarPlus,
        kind: p.data.kind === 'krank' ? 'Krank melden' : p.data.kind === 'urlaub' ? 'Urlaub' : 'Frei',
        title: p.data.name ?? 'Du',
      };
    case 'absence_decide':
      return {
        icon: p.data.decision === 'reject' ? Ban : CircleCheck,
        kind: p.data.decision === 'seen' ? 'Krankmeldung bestätigen' : p.data.decision === 'approve' ? 'Antrag genehmigen' : 'Antrag ablehnen',
        title: p.data.who,
      };
    case 'hours':
      return { icon: Clock, kind: 'Stunden eintragen', title: p.data.name ?? 'Du' };
    case 'todo_change':
      return {
        icon: ListChecks,
        kind: p.data.remove ? 'To-do löschen' : p.data.done === true ? 'To-do abhaken' : 'To-do ändern',
        title: p.todo.title,
      };
    case 'goal':
      return { icon: GoalIcon, kind: 'Neues Ziel', title: goalLabel(p.data) };
    case 'appointment_change': {
      const what = p.event.kind === 'meeting' ? 'Erstgespräch' : p.event.kind === 'execution' ? 'Ausführung' : 'Termin';
      return p.data.remove
        ? {
            icon: CalendarX,
            kind: `${what} ${p.event.kind === 'appointment' ? 'löschen' : 'absagen'}`,
            title: p.event.title,
          }
        : { icon: CalendarClock, kind: `${what} ändern`, title: p.event.title };
    }
  }
}

const MIN = 60 * 1000;

const GOAL_COUNTS = {
  revenue: 'automatisch aus abgeschlossenen Aufträgen',
  customers: 'automatisch: neu angelegte Kunden',
  orders: 'automatisch: abgeschlossene Aufträge',
  posts: 'automatisch: veröffentlichte Posts',
} as const;

/** "14:30" (leer bei ungültigem Zeitpunkt) */
const clock = (iso: string) => toDate(iso)?.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) ?? '';

/** Zeitraum eines Termin-Vorschlags (für Überschneidungen); null = keiner */
function slotOf(p: Proposal): { start: string; end: string; allDay: boolean; ignore: string | null } | null {
  // ungültiger Zeitpunkt: unverändert lassen statt abzustürzen
  const plus = (iso: string, minutes: number) => {
    const ms = toMs(iso);
    return Number.isNaN(ms) ? iso : new Date(ms + minutes * MIN).toISOString();
  };
  if (p.kind === 'appointment')
    return {
      start: p.data.starts_at,
      end: p.data.ends_at ?? plus(p.data.starts_at, DEFAULT_MINUTES.appointment),
      allDay: p.data.all_day,
      ignore: null,
    };
  if (p.kind === 'order_date')
    return {
      start: p.data.at,
      end: plus(p.data.at, DEFAULT_MINUTES[p.data.field]),
      allDay: false,
      ignore: p.order.existingId ? `${p.data.field}-${p.order.existingId}` : null,
    };
  if (p.kind === 'appointment_change' && !p.data.remove && (p.data.starts_at || p.data.ends_at)) {
    const e = p.event;
    const start = p.data.starts_at ?? e.start;
    const length = (toMs(e.end) - toMs(e.start)) / MIN || 0;
    return {
      start,
      end: p.data.ends_at ?? plus(start, length),
      allDay: p.data.all_day ?? e.allDay,
      ignore: e.key,
    };
  }
  return null;
}

const clashText = (list: CalendarEvent[]) =>
  `Gleichzeitig: ${list
    .slice(0, 2)
    .map((e) => `„${e.title}“ ${timeLabel(e)}`)
    .join(', ')}${list.length > 2 ? ` und ${list.length - 2} weitere` : ''}`;

function rows(p: Proposal): [string, string][] {
  const r: [string, string][] = [];
  if (p.kind === 'customer') {
    if (p.data.company) r.push(['Firma', p.data.company]);
    if (p.data.phone) r.push(['Telefon', p.data.phone]);
    if (p.data.email) r.push(['E-Mail', p.data.email]);
    if (p.data.address) r.push(['Anschrift', p.data.address]);
    if (p.data.notes) r.push(['Notiz', p.data.notes]);
  } else if (p.kind === 'order') {
    r.push(['Kunde', p.customer.name ? `${p.customer.name}${p.customer.newRef ? ' (neu)' : ''}` : '–']);
    if (p.data.price !== null)
      r.push(['Preis', `${formatEuro(p.data.price)}${p.data.billing === 'monthly' ? ' pro Monat' : ''}`]);
    if (p.data.description) r.push(['Beschreibung', p.data.description]);
    if (p.data.meeting_at) r.push(['Termin', shortDateTime(p.data.meeting_at)]);
    if (p.data.execution_at) r.push(['Ausführung', shortDateTime(p.data.execution_at)]);
  } else if (p.kind === 'expense') {
    r.push(['Betrag', `${formatEuro(p.data.amount)} · ${REPEAT[p.data.repeat]}`]);
    r.push(['Kategorie', categoryLabel(p.data.category)]);
    r.push(['Datum', p.data.spent_on.split('-').reverse().join('.')]);
  } else if (p.kind === 'post') {
    r.push(['Format', FORMATS.find((f) => f.key === p.data.format)?.label ?? p.data.format]);
    if (p.data.platforms.length) r.push(['Plattformen', p.data.platforms.map(platformLabel).join(', ')]);
    if (p.data.planned_for) r.push(['Geplant', shortDateTime(p.data.planned_for)]);
    if (p.data.script) r.push(['Notizen', p.data.script]);
  } else if (p.kind === 'document') {
    r.push(['Kunde', p.customer.name ? `${p.customer.name}${p.customer.newRef ? ' (neu)' : ''}` : '–']);
    if (p.order.newRef) r.push(['Auftrag', 'wird gerade mit angelegt']);
    if (p.data.service_date) r.push(['Leistungsdatum', p.data.service_date.split('-').reverse().join('.')]);
  } else if (p.kind === 'income_proof') {
    const m = incomeProofMonths(p.data.period);
    r.push(['Zeitraum', `${monthLabel(m[0])} bis ${monthLabel(m[m.length - 1])}`]);
  } else if (p.kind === 'mark_paid') {
    r.push(['Status', p.data.paid ? 'wird als bezahlt markiert' : 'wird wieder auf offen gesetzt']);
  } else if (p.kind === 'document_delete') {
    const d = p.document;
    if (d.data?.buyer?.name) r.push(['Kunde', d.data.buyer.name]);
    if (d.issued_on) r.push(['Datum', day(d.issued_on)]);
    if (d.total !== undefined) r.push(['Betrag', formatMoney(d.total)]);
    if (d.paid_at) r.push(['Status', 'bezahlt']);
  } else if (p.kind === 'vault_change') {
    const c = p.data;
    if (c.remove) r.push(['Bereich', CATEGORY_LABEL[p.file.category]]);
    if (c.title) r.push(['Neuer Name', c.title]);
    if (c.category) r.push(['Bereich', CATEGORY_LABEL[c.category]]);
    if (c.valid_until !== null) r.push(['Gültig bis', c.valid_until ? day(c.valid_until) : 'ohne Datum']);
    if (c.note !== null) r.push(['Notiz', c.note || 'wird geleert']);
  } else if (p.kind === 'number_new') {
    r.push(['Nummer', p.data.value]);
    if (p.data.note) r.push(['Notiz', p.data.note]);
  } else if (p.kind === 'number_change') {
    const c = p.data;
    if (c.remove) r.push(['Nummer', p.number.value]);
    if (c.title) r.push(['Neue Bezeichnung', c.title]);
    if (c.value) r.push(['Bisher', p.number.value], ['Neu', c.value]);
    if (c.note !== null) r.push(['Notiz', c.note || 'wird geleert']);
  } else if (p.kind === 'customer_change') {
    const c = p.data;
    const put = (label: string, v: string | null) => v !== null && r.push([label, v || 'wird geleert']);
    put('Neuer Name', c.name);
    put('Firma', c.company);
    put('Telefon', c.phone);
    put('E-Mail', c.email);
    put('Anschrift', c.address);
    put('Notiz', c.notes);
  } else if (p.kind === 'customer_note') {
    r.push([NOTE_KIND_LABEL[p.data.noteKind], p.data.text]);
  } else if (p.kind === 'order_change') {
    const c = p.data;
    if (p.customer.name) r.push(['Kunde', p.customer.name]);
    const yes = (v: boolean) => (v ? 'ja' : 'nein');
    if (c.title) r.push(['Neue Leistung', c.title]);
    if (c.description !== null) r.push(['Beschreibung', c.description || 'wird geleert']);
    if (c.meeting_done !== null) r.push(['Termin erledigt', yes(c.meeting_done)]);
    if (c.offer_sent !== null) r.push(['Angebot verschickt', yes(c.offer_sent)]);
    if (c.offer_accepted !== null) r.push(['Angebot angenommen', yes(c.offer_accepted)]);
    if (c.completed !== null) r.push(['Abgeschlossen', yes(c.completed)]);
    if (c.cancelled !== null) r.push(['Storniert', yes(c.cancelled)]);
    if (c.discount_percent !== null) r.push(['Rabatt', `${c.discount_percent.toLocaleString('de-DE')} %`]);
    if (c.contract_start !== null) r.push(['Vertragsstart', c.contract_start ? day(c.contract_start) : 'ohne']);
    if (c.contract_end !== null) r.push(['Vertragsende', c.contract_end ? day(c.contract_end) : 'unbefristet']);
    if (c.expenses !== null) r.push(['Ausgaben', formatEuro(c.expenses)]);
    if (c.internal_notes !== null) r.push(['Interne Notiz', c.internal_notes || 'wird geleert']);
  } else if (p.kind === 'expense_change') {
    const c = p.data;
    if (c.remove) r.push(['Bisher', `${formatEuro(p.expense.amount)} · ${REPEAT[p.expense.repeat]}`]);
    if (c.title) r.push(['Neuer Titel', c.title]);
    if (c.amount !== null) r.push(['Betrag', formatEuro(c.amount)]);
    if (c.repeat) r.push(['Wie oft', REPEAT[c.repeat]]);
    if (c.category) r.push(['Kategorie', categoryLabel(c.category)]);
    if (c.spent_on) r.push(['Datum', day(c.spent_on)]);
    if (c.ends_on !== null) r.push(['Letzte Zahlung', c.ends_on ? day(c.ends_on) : 'läuft weiter']);
    if (c.notes !== null) r.push(['Notiz', c.notes || 'wird geleert']);
  } else if (p.kind === 'post_change') {
    const c = p.data;
    if (c.title) r.push(['Neuer Titel', c.title]);
    if (c.format) r.push(['Format', FORMATS.find((f) => f.key === c.format)?.label ?? c.format]);
    if (c.platforms) r.push(['Plattformen', c.platforms.map(platformLabel).join(', ') || 'keine']);
    if (c.steps) r.push(['Schritte', c.steps === 'ready' ? 'alle erledigt' : 'zurück auf Idee']);
    if (c.planned_for !== null) r.push(['Geplant', c.planned_for ? shortDateTime(c.planned_for) : 'ohne Termin']);
    if (c.published !== null) r.push(['Veröffentlicht', c.published ? 'ja' : 'nein']);
    if (c.published_at) r.push(['Veröffentlicht am', shortDateTime(c.published_at)]);
    if (c.script !== null) r.push(['Notizen', c.script || 'werden geleert']);
    if (c.caption !== null) r.push(['Caption', c.caption || 'wird geleert']);
    if (c.hashtags !== null) r.push(['Hashtags', c.hashtags || 'werden geleert']);
    if (c.url !== null) r.push(['Link', c.url || 'wird entfernt']);
    const m = Object.entries(c.metrics);
    if (m.length) r.push(['Zahlen', m.map(([k, v]) => `${METRIC_LABEL[k as keyof typeof METRIC_LABEL]} ${v.toLocaleString('de-DE')}`).join(', ')]);
  } else if (p.kind === 'goal_change') {
    const c = p.data;
    const g = p.goal;
    if (c.title) r.push(['Neuer Name', c.title]);
    if (c.target !== null) r.push(['Neues Ziel', g.kind === 'revenue' ? formatEuro(c.target) : c.target.toLocaleString('de-DE')]);
    if (c.period && c.period !== 'once') r.push(['Zeitraum', PERIOD_LABEL[c.period]]);
    if (c.progress !== null) r.push(['Schon erreicht', c.progress.toLocaleString('de-DE')]);
    if (c.due_on !== null) r.push(['Bis', c.due_on ? day(c.due_on) : 'ohne Datum']);
    if (c.archived !== null) r.push(['Archiviert', c.archived ? 'ja' : 'nein']);
  } else if (p.kind === 'company_change') {
    for (const [k, v] of Object.entries(p.data) as [keyof CompanyChange, unknown][]) {
      r.push([
        COMPANY_FIELD_LABEL[k],
        typeof v === 'boolean'
          ? v
            ? 'ja'
            : 'nein'
          : v === null || v === ''
            ? 'wird geleert'
            : k === 'vat_rate'
              ? `${v} %`
              : k === 'payment_days' || k === 'offer_validity_days'
                ? `${v} Tage`
                : String(v),
      ]);
    }
  } else if (p.kind === 'open') {
    r.push(['Seite', p.data.label]);
  } else if (p.kind === 'appointment') {
    r.push([
      'Wann',
      p.data.all_day
        ? whenLabel(p.data.starts_at, true)
        : `${whenLabel(p.data.starts_at)}${p.data.ends_at ? `–${clock(p.data.ends_at)}` : ''}`,
    ]);
    if (p.data.location) r.push(['Ort', p.data.location]);
    if (p.customer.existingId || p.customer.newRef)
      r.push(['Kunde', `${p.customer.name}${p.customer.newRef ? ' (neu)' : ''}`]);
    else r.push(['Auftrag', 'keiner – eigener Termin']);
    if (p.data.notes) r.push(['Notiz', p.data.notes]);
  } else if (p.kind === 'order_date') {
    if (p.customer.name) r.push(['Kunde', p.customer.name]);
    r.push([p.data.before ? 'Neu' : 'Wann', whenLabel(p.data.at)]);
    if (p.data.before) r.push(['Bisher', whenLabel(p.data.before)]);
  } else if (p.kind === 'order_delete') {
    if (p.customer.name) r.push(['Kunde', p.customer.name]);
  } else if (p.kind === 'order_price') {
    if (p.customer.name) r.push(['Kunde', p.customer.name]);
    const monthly = (p.data.billing ?? p.data.beforeBilling) === 'monthly';
    r.push([p.data.before !== null ? 'Neu' : 'Preis', `${formatEuro(p.data.price)}${monthly ? ' pro Monat' : ''}`]);
    if (p.data.before !== null)
      r.push(['Bisher', `${formatEuro(p.data.before)}${p.data.beforeBilling === 'monthly' ? ' pro Monat' : ''}`]);
    if (p.data.billing) r.push(['Abrechnung', p.data.billing === 'monthly' ? 'monatlich' : 'einmalig']);
  } else if (p.kind === 'todo') {
    if (p.data.due_on) r.push(['Fällig', p.data.due_on.split('-').reverse().join('.')]);
    if (p.data.important) r.push(['Wichtig', 'ja']);
    if (p.order.title) r.push(['Auftrag', `${p.order.title}${p.order.newRef ? ' (neu)' : ''}`]);
    else if (p.customer.existingId || p.customer.newRef)
      r.push(['Kunde', `${p.customer.name}${p.customer.newRef ? ' (neu)' : ''}`]);
    if (p.data.notes) r.push(['Notiz', p.data.notes]);
    if (p.assignee) r.push(['Für', p.assignee.name]);
  } else if (p.kind === 'todo_change') {
    const c = p.data;
    if (c.assignee) r.push(['Für', c.assignee.name]);
    if (c.title) r.push(['Neuer Titel', c.title]);
    if (c.due_on !== null) r.push(['Fällig', c.due_on ? c.due_on.split('-').reverse().join('.') : 'ohne Datum']);
    if (c.important !== null) r.push(['Wichtig', c.important ? 'ja' : 'nein']);
    if (c.notes) r.push(['Notiz', c.notes]);
    if (c.done !== null) r.push(['Status', c.done ? 'erledigt' : 'wieder offen']);
  } else if (p.kind === 'team_message') {
    r.push(['Nachricht', p.data.text]);
  } else if (p.kind === 'team_member') {
    if (p.data.role) r.push(['Neue Rolle', ROLE_LABEL[p.data.role]]);
    if (p.data.title !== null) r.push(['Bezeichnung', p.data.title || 'entfernen']);
    if (p.data.vacationDays !== null) r.push(['Urlaubstage', String(p.data.vacationDays)]);
  } else if (p.kind === 'team_invite') {
    r.push(['Rolle', ROLE_LABEL[p.data.role]]);
    r.push(['Danach', 'Einladungscode weiterschicken']);
  } else if (p.kind === 'team_access') {
    for (const [area, level] of Object.entries(p.data.change) as [Area, Level][])
      r.push([AREA_LABEL[area], level === 'off' ? 'aus' : level === 'read' ? 'nur ansehen' : AREAS.find((a) => a.key === area)?.toggle ? 'an' : 'bearbeiten']);
  } else if (p.kind === 'absence') {
    r.push(['Zeitraum', p.data.starts_on === p.data.ends_on ? day(p.data.starts_on) : `${day(p.data.starts_on)} – ${day(p.data.ends_on)}`]);
    if (p.data.doctor) r.push(['Beim Arzt', 'ja']);
    if (p.data.note) r.push(['Notiz', p.data.note]);
  } else if (p.kind === 'absence_decide') {
    r.push(['Antrag', p.data.what]);
    if (p.data.note) r.push(['Antwort', p.data.note]);
  } else if (p.kind === 'hours') {
    r.push(['Tag', day(p.data.day)]);
    r.push(['Zeit', `${p.data.starts_at} – ${p.data.ends_at}`]);
    r.push(['Pause', p.data.break_minutes ? `${p.data.break_minutes} Min.` : 'keine']);
    if (p.data.note) r.push(['Notiz', p.data.note]);
  } else if (p.kind === 'goal') {
    if (p.data.kind !== 'custom') r.push(['Zählt', GOAL_COUNTS[p.data.kind]]);
    if (p.data.due_on) r.push(['Bis', p.data.due_on.split('-').reverse().join('.')]);
  } else if (p.kind === 'appointment_change') {
    const e = p.event;
    const c = p.data;
    if (e.kind !== 'appointment') r.push(['Auftrag', e.kind === 'meeting' ? 'Erstgespräch' : 'Ausführung']);
    r.push([c.remove ? 'Wann' : 'Bisher', whenLabel(e.start, e.allDay)]);
    if (c.starts_at) r.push(['Neu', whenLabel(c.starts_at, c.all_day ?? e.allDay)]);
    if (c.ends_at) r.push(['Ende', clock(c.ends_at)]);
    if (c.title) r.push(['Neuer Titel', c.title]);
    if (c.location) r.push(['Ort', c.location]);
    if (c.notes) r.push(['Notiz', c.notes]);
    if (c.done !== null)
      r.push([
        'Status',
        e.kind === 'execution'
          ? c.done
            ? 'Auftrag wird abgeschlossen'
            : 'Auftrag wieder offen'
          : c.done
            ? 'erledigt'
            : 'wieder offen',
      ]);
  }
  return r;
}

/** Was man vor dem Ändern bzw. Löschen eines Angebots/einer Rechnung wissen sollte */
function documentHint(p: Extract<Proposal, { kind: 'document_change' | 'document_delete' }>): string {
  const invoice = p.document.kind === 'invoice';
  if (p.kind === 'document_delete')
    return invoice
      ? 'Die Nummer wird nicht neu vergeben. Hat dein Kunde die Rechnung schon, reicht Löschen nicht: Dann braucht er eine Stornorechnung – frag im Zweifel deine Steuerberatung.'
      : 'Die Nummer wird nicht neu vergeben. Ein Link, den dein Kunde schon hat, geht danach nicht mehr.';
  return invoice
    ? 'Die Nummer bleibt gleich, die bisherige Fassung bleibt gesichert. Hat dein Kunde die Rechnung schon, schick ihm die neue Fassung.'
    : 'Die Nummer bleibt gleich. Ein Link, den dein Kunde schon hat, geht danach nicht mehr – schick ihm das Angebot neu.';
}

/** Vorschläge einer Luna-Nachricht: an-/abwählen, fehlende Zuordnung wählen, ausführen. */
export function NexyProposals({ message }: { message: NexyMessage }) {
  // Meist ohne Knopf: Luna legt von selbst los (nexy-screen), sobald nichts mehr fehlt.
  // Ändert etwas wichtige Daten (safety-logic), führt erst „Bestätigen“ es aus.
  const { updateProposal, executing, blockers, dismiss } = useNexy();
  const runProposals = useRunProposals();
  const { customers, orders } = useCrm();
  const { documents, seller } = useDocuments();
  const events = useCalendarEvents();
  const all = message.proposals ?? [];
  const done = new Set(message.doneIds ?? []);
  const open = message.status === 'open';
  const chosen = all.filter((p) => p.include && !done.has(p.id));
  const blocked = chosen.some((p) => blockers(p, all).length > 0);
  const issues = all.some((p) => p.kind === 'document' && p.include && !done.has(p.id));
  // Einmal nötig, bleibt der Knopf (Luna legt dann auch nach dem Abwählen nicht von selbst los)
  const needsOk = open && confirmationNeeded(all, message.doneIds);
  const [asked, setAsked] = useState(needsOk);
  if (needsOk && !asked) setAsked(true);
  const confirm = open && (needsOk || asked);
  // Nach einem Fehler startet Luna nicht noch einmal von selbst (nexy-screen: einmal pro Nachricht) –
  // dann gibt es den Knopf „Nochmal versuchen“ (bei „Bestätigen“ reicht dessen Knopf)
  const retry = open && !confirm && !!message.error && chosen.length > 0;

  return (
    <View style={styles.wrap}>
      {all.map((p) => {
        const { icon: Icon, kind, title } = head(p);
        const isDone = done.has(p.id) || (message.status === 'done' && p.include);
        const problems = open && p.include && !isDone ? blockers(p, all) : [];
        const needsCustomer = open && p.include && p.kind === 'order' && !p.customer.existingId && !p.customer.newRef;
        const needsOrder =
          open &&
          p.include &&
          (p.kind === 'document' ||
            p.kind === 'order_date' ||
            p.kind === 'order_price' ||
            p.kind === 'order_delete' ||
            p.kind === 'order_change') &&
          !p.order.existingId &&
          !p.order.newRef;
        // Angebote/Rechnungen eines Auftrags, der gelöscht wird (sie bleiben – außer Luna löscht sie gleich mit)
        const keptDocs =
          p.kind === 'order_delete' && !isDone && p.order.existingId
            ? documents
                .filter((d) => d.order_id === p.order.existingId)
                .filter((d) => !all.some((x) => x.kind === 'document_delete' && x.include && x.document.id === d.id))
                .map((d) => d.number)
            : [];
        // neuer Preis im Auftrag: Dokumente, die Luna in derselben Nachricht nicht mit ändert
        const oldPriceDocs =
          p.kind === 'order_price' && !isDone
            ? p.data.documents.filter(
                (n) =>
                  !all.some(
                    (x) => (x.kind === 'document_change' || x.kind === 'document_delete') && x.include && x.document.number === n,
                  ),
              )
            : [];
        const denied = 'denied' in p ? p.denied : undefined;
        const lines = p.kind === 'document_change' ? documentChangeRows(p.document, p.data, partiesFor(p, all, seller, customers)) : rows(p);
        const orderChoices = needsOrder
          ? orders
              .filter(
                (o) =>
                  (!p.customer.existingId || o.customer_id === p.customer.existingId) &&
                  (p.kind === 'document' || p.kind === 'order_delete' || p.kind === 'order_change' || !o.cancelled),
              )
              .slice(0, 10)
          : [];
        const slot = open && p.include && !isDone ? slotOf(p) : null;
        const clash = slot ? clashes(events, slot, slot.ignore) : [];
        const sellerIssue = problems.some((x) => !/Auftrag|Kunde|Preis|Anschrift des Kunden|Name des Kunden/.test(x));
        return (
          <View key={p.id} style={[styles.card, glassSurface, (!p.include || message.status === 'dismissed') && styles.off]}>
            <GlassBackdrop radius={Radius.lg} />
            <View style={styles.head}>
              <View style={styles.icon}>
                <Icon size={17} color={Colors.text} strokeWidth={1.8} />
              </View>
              <View style={styles.headTexts}>
                <Text style={styles.kind}>{kind}</Text>
                <Text style={styles.title}>{title}</Text>
              </View>
              {isDone ? (
                <View style={[styles.check, styles.checkOn]} accessibilityLabel={`${proposalLabel(p)} erledigt`}>
                  <Check size={15} color={Colors.onAccent} strokeWidth={3} />
                </View>
              ) : open ? (
                <Pressable
                  onPress={() => updateProposal(message.id, p.id, (x) => ({ ...x, include: !x.include }))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: p.include }}
                  accessibilityLabel={`${proposalLabel(p)} übernehmen`}
                  style={[styles.check, p.include && styles.checkOn]}>
                  {p.include && <Check size={15} color={Colors.onAccent} strokeWidth={3} />}
                </Pressable>
              ) : null}
            </View>
            {lines.map(([k, v]) => (
              <View key={k} style={styles.row}>
                <Text style={styles.rowKey}>{k}</Text>
                <Text style={styles.rowValue}>{v}</Text>
              </View>
            ))}
            {p.kind === 'customer' && p.duplicateOf && (
              <Text style={styles.small}>Diesen Kunden gibt es schon – er wird nicht doppelt angelegt.</Text>
            )}
            {p.kind === 'customer_delete' && !isDone && open && p.include && (
              <Text style={problems.length ? styles.warn : styles.small}>
                {problems.length
                  ? 'Mit Aufträgen lässt sich ein Kunde nicht löschen – lass seine Aufträge zum Löschen angehakt.'
                  : p.data.orderIds.length
                    ? `Vorher lösche ich ${p.data.orderIds.length === 1 ? 'seinen Auftrag' : `seine ${p.data.orderIds.length} Aufträge`}. Termine und To-dos bleiben, nur ohne Kunde.`
                    : 'Termine und To-dos bleiben, nur ohne Kunde.'}
              </Text>
            )}
            {keptDocs.length > 0 && (
              <Text style={styles.small}>
                {keptDocs.join(', ')} {keptDocs.length === 1 ? 'bleibt' : 'bleiben'} erhalten.
              </Text>
            )}
            {(p.kind === 'document_change' || p.kind === 'document_delete') && open && !isDone && p.include && !denied && (
              <Text style={styles.small}>{documentHint(p)}</Text>
            )}
            {p.kind === 'vault_change' && p.data.remove && open && !isDone && p.include && (
              <Text style={styles.warn}>Die Datei wird endgültig gelöscht.</Text>
            )}
            {p.kind === 'document' && p.data.docKind === 'invoice' && open && p.include && (
              <Text style={styles.small}>Bekommt eine feste, fortlaufende Rechnungsnummer.</Text>
            )}
            {needsCustomer && (
              <Picker
                label="Für welchen Kunden?"
                items={customers.slice(0, 12).map((c) => ({ id: c.id, label: c.name }))}
                empty="Du hast noch keine Kunden – nenn Luna den Namen."
                onPick={(id, label) =>
                  updateProposal(message.id, p.id, (x) =>
                    x.kind === 'order' ? { ...x, customer: { existingId: id, newRef: null, name: label } } : x,
                  )
                }
              />
            )}
            {needsOrder && (
              <Picker
                label="Zu welchem Auftrag?"
                items={orderChoices.map((o) => ({
                  id: o.id,
                  label: `${o.title} · ${customers.find((c) => c.id === o.customer_id)?.name ?? ''}`,
                }))}
                empty="Dazu gibt es noch keinen Auftrag – sag Luna, worum es geht."
                onPick={(id) => {
                  const o = orders.find((x) => x.id === id)!;
                  const c = customers.find((x) => x.id === o.customer_id);
                  updateProposal(message.id, p.id, (x) =>
                    x.kind === 'document' || x.kind === 'order_delete' || x.kind === 'order_change'
                      ? {
                          ...x,
                          order: { existingId: o.id, newRef: null, title: o.title },
                          customer: { existingId: o.customer_id, newRef: null, name: c?.name ?? null },
                        }
                      : x.kind === 'order_price'
                        ? {
                            ...x,
                            data: {
                              ...x.data,
                              before: o.price,
                              beforeBilling: o.billing,
                              billing: x.data.billing && x.data.billing !== o.billing ? x.data.billing : null,
                            },
                            order: { existingId: o.id, newRef: null, title: o.title },
                            customer: { existingId: o.customer_id, newRef: null, name: c?.name ?? null },
                          }
                        : x.kind === 'order_date'
                          ? {
                              ...x,
                              data: {
                                ...x.data,
                                before: (x.data.field === 'meeting' ? o.meeting_at : o.execution_at) ?? null,
                              },
                              order: { existingId: o.id, newRef: null, title: o.title },
                              customer: { existingId: o.customer_id, newRef: null, name: c?.name ?? null },
                            }
                          : x,
                  );
                }}
              />
            )}
            {p.kind === 'appointment_change' && p.data.remove && (
              <Text style={styles.small}>
                {p.event.kind === 'appointment'
                  ? 'Der Termin wird gelöscht.'
                  : 'Der Termin wird aus dem Auftrag entfernt – der Auftrag selbst bleibt.'}
              </Text>
            )}
            {clash.length > 0 && <Text style={styles.warn}>{clashText(clash)}</Text>}
            {oldPriceDocs.length > 0 && (
              <Text style={styles.small}>
                {oldPriceDocs.join(', ')} {oldPriceDocs.length === 1 ? 'bleibt' : 'bleiben'} unverändert – sag mir, wenn
                der neue Preis auch dort stehen soll.
              </Text>
            )}
            {problems.length > 0 && !needsCustomer && !needsOrder && p.kind !== 'customer_delete' && (
              <View style={styles.problem}>
                <Notice>{denied ?? `Dafür fehlt noch: ${problems.join(', ')}.`}</Notice>
                {sellerIssue && !denied && p.kind !== 'document_change' && (
                  <TextLink label="Firmendaten ergänzen →" emphasis onPress={() => router.push('/firma')} />
                )}
              </View>
            )}
          </View>
        );
      })}

      {open && executing === message.id && <Text style={styles.small}>Ich bin dran …</Text>}
      {open && executing !== message.id && blocked && (
        <Text style={styles.small}>
          {confirm
            ? 'Sobald das geklärt ist, kannst du bestätigen.'
            : retry
              ? 'Sobald das geklärt ist, kannst du es nochmal versuchen.'
              : 'Sobald das geklärt ist, lege ich los.'}
        </Text>
      )}
      {confirm && (
        <View style={styles.confirm}>
          <Notice>{CONFIRM_HINT}</Notice>
          <View style={styles.actions}>
            <Button
              label="Verwerfen"
              variant="secondary"
              onPress={() => dismiss(message.id)}
              disabled={executing === message.id}
              style={styles.flex}
            />
            <Button
              label={chosen.length ? `Bestätigen (${chosen.length})` : 'Nichts ausgewählt'}
              onPress={() => void runProposals(message.id)}
              loading={executing === message.id}
              disabled={!chosen.length || blocked || (executing !== null && executing !== message.id)}
              style={styles.flex}
            />
          </View>
        </View>
      )}
      {open && issues && <Text style={styles.small}>PDFs werden direkt gespeichert.</Text>}
      {message.status === 'dismissed' && <Text style={styles.small}>Verworfen.</Text>}
      {!!message.error && message.proposals && <Notice tone="error">{message.error}</Notice>}
      {retry && (
        <View style={styles.actions}>
          <Button
            label={chosen.length > 1 ? `Nochmal versuchen (${chosen.length})` : 'Nochmal versuchen'}
            onPress={() => void runProposals(message.id)}
            loading={executing === message.id}
            disabled={blocked || (executing !== null && executing !== message.id)}
            style={styles.flex}
          />
        </View>
      )}
      {!!message.results?.length && (
        <View style={styles.results}>
          {message.results.map((r, i) => (
            <View key={`${r.label}-${i}`} style={styles.resultRow}>
              <View style={styles.okDot}>
                <Check size={11} color={Colors.onAccent} strokeWidth={3.2} />
              </View>
              <Text style={styles.resultLabel}>
                {r.label}
                {r.note ? <Text style={styles.resultNote}> · {r.note}</Text> : null}
              </Text>
              {r.href && <TextLink label="Öffnen →" onPress={() => router.push(r.href as never)} />}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function Picker({
  label,
  items,
  empty,
  onPick,
}: {
  label: string;
  items: { id: string; label: string }[];
  empty: string;
  onPick: (id: string, label: string) => void;
}) {
  return (
    <View style={styles.pick}>
      <Text style={styles.small}>{label}</Text>
      {items.length === 0 ? (
        <Text style={styles.small}>{empty}</Text>
      ) : (
        <View style={styles.chips}>
          {items.map((it) => (
            <Pressable
              key={it.id}
              onPress={() => onPick(it.id, it.label)}
              accessibilityRole="button"
              style={styles.chip}>
              <Text style={styles.chipText}>{it.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.sm },
  card: {
    gap: Spacing.sm,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    padding: Spacing.md,
  },
  off: { opacity: 0.5 },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headTexts: { flex: 1, gap: 1 },
  kind: { color: Colors.textFaint, fontSize: 12, fontWeight: '600', letterSpacing: 0.3 },
  title: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  check: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: Colors.borderFocus,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  row: { flexDirection: 'row', gap: Spacing.md },
  rowKey: { color: Colors.textFaint, fontSize: 13, width: 104 },
  rowValue: { color: Colors.text, fontSize: 13, flex: 1, lineHeight: 18 },
  small: { color: Colors.textFaint, fontSize: 12.5, lineHeight: 18 },
  warn: { color: Colors.danger, fontSize: 12.5, lineHeight: 18 },
  pick: { gap: Spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: { borderRadius: 999, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { color: Colors.text, fontSize: 13 },
  problem: { gap: Spacing.xs },
  confirm: { gap: Spacing.sm, marginTop: Spacing.xs },
  actions: { flexDirection: 'row', gap: Spacing.md, flexWrap: 'wrap' },
  flex: { flex: 1, minWidth: 150 },
  results: {
    gap: Spacing.sm,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: accentAlpha(0.3),
    backgroundColor: Colors.accentSoft,
    padding: Spacing.md,
  },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  okDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultLabel: { color: Colors.text, fontSize: 13.5, flex: 1 },
  resultNote: { color: Colors.textMuted },
});
