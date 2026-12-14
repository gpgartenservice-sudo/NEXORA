/**
 * Wachstums-Fahrplan: Wenn der erste Fahrplan geschafft ist, wertet Luna die Firma aus und
 * erstellt einen zweiten, auf die Firma zugeschnittenen Fahrplan (Server-Funktion assistant,
 * Modus "growth"; gespeichert in growth_plans, Skript 20261224090000_rechtsformen_wachstum.sql).
 *
 * Luna bekommt nur Zahlen und Stichworte (z. B. Titel der häufigsten Leistungen) – keine Kundennamen,
 * Anschriften oder Kontaktdaten.
 */
import { computeStatus, finalPrice, isMonthly, statusGroup, type OrderFacts } from '../crm/order-logic';
import { addMonths, monthKey, monthRange, summarize, type ExpenseFacts, type OrderMoney } from '../finance/finance-logic';
import { goalLabel, industryLabel, legalFormLabel, stageLabel } from '../onboarding/options';

export type GrowthStep = { key: string; title: string; why: string; tips: string[] };
export type GrowthPhase = { key: string; emoji: string; title: string; goal: string; when: string; steps: GrowthStep[] };
export type GrowthPlan = {
  /** Was Luna in der Firma sieht (2–3 Sätze) */
  analysis: string;
  strengths: string[];
  levers: string[];
  phases: GrowthPhase[];
};

/** Was Luna zur Auswertung bekommt – alles zusammengezählt, ohne Personen */
export type SnapshotInput = {
  profile: {
    stage?: string | null;
    industry?: string | null;
    industry_other?: string | null;
    legal_form?: string | null;
    goals?: string[] | null;
  };
  customers: { id: string; created_at: string }[];
  orders: (OrderFacts & OrderMoney & { customer_id: string; created_at: string; title?: string })[];
  expenses: ExpenseFacts[];
  posts: { published_at: string | null; views: number | null; platforms: string[] }[];
  accounts?: { platform: string; followers: number | null }[];
  today?: Date;
};

const DAY = 24 * 60 * 60 * 1000;
const round = (v: number) => Math.round(v * 100) / 100;

export function growthSnapshot({ profile, customers, orders, expenses, posts, accounts = [], today = new Date() }: SnapshotInput) {
  const now = today.getTime();
  const since = (iso: string, days: number) => now - new Date(iso).getTime() <= days * DAY;

  const live = orders.filter((o) => !o.cancelled);
  const byCustomer = new Map<string, number>();
  for (const o of live) byCustomer.set(o.customer_id, (byCustomer.get(o.customer_id) ?? 0) + 1);
  const groups = orders.map((o) => statusGroup(computeStatus(o)));
  const completedOnce = live.filter((o) => o.completed && !isMonthly(o)).map((o) => finalPrice(o)).filter((v) => v > 0);
  const monthly = live.filter((o) => isMonthly(o) && !o.completed && (o.offer_accepted || o.contract_start));

  const current = monthKey(today);
  const months = monthRange(addMonths(current, -5), current);
  const money = summarize(orders, expenses, months, today).map((m) => ({
    monat: m.month,
    einnahmen: round(m.income),
    ausgaben: round(m.expenses),
    gewinn: round(m.profit),
  }));

  // häufigste Leistungen (nur Stichworte aus Auftragstiteln, ohne Kundennamen)
  const services = new Map<string, number>();
  for (const o of live) {
    const t = (o.title ?? '').trim().toLowerCase().slice(0, 40);
    if (t) services.set(t, (services.get(t) ?? 0) + 1);
  }

  const published = posts.filter((p) => p.published_at);
  return {
    branche: industryLabel(profile.industry, profile.industry_other) ?? 'unbekannt',
    rechtsform: legalFormLabel(profile.legal_form) ?? 'unbekannt',
    phase: stageLabel(profile.stage) ?? 'unbekannt',
    ziele: (profile.goals ?? []).map((g) => goalLabel(g)),
    kunden: {
      gesamt: customers.length,
      neu_letzte_90_tage: customers.filter((c) => since(c.created_at, 90)).length,
      stammkunden: [...byCustomer.values()].filter((n) => n >= 2).length,
    },
    auftraege: {
      gesamt: orders.length,
      neue_anfragen: groups.filter((g) => g === 'new').length,
      in_arbeit: groups.filter((g) => g === 'progress').length,
      abgeschlossen: groups.filter((g) => g === 'done').length,
      storniert: groups.filter((g) => g === 'cancelled').length,
      letzte_90_tage: orders.filter((o) => since(o.created_at, 90)).length,
      durchschnitt_eur: completedOnce.length ? round(completedOnce.reduce((s, v) => s + v, 0) / completedOnce.length) : null,
      monatliche_vertraege: monthly.length,
      monatlich_eur: round(monthly.reduce((s, o) => s + finalPrice(o), 0)),
      haeufigste_leistungen: [...services.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([titel, anzahl]) => ({ titel, anzahl })),
    },
    geld_letzte_6_monate: money,
    social: {
      posts_veroeffentlicht_30_tage: published.filter((p) => since(p.published_at!, 30)).length,
      posts_veroeffentlicht_gesamt: published.length,
      aufrufe_30_tage: published.filter((p) => since(p.published_at!, 30)).reduce((s, p) => s + (p.views ?? 0), 0),
      konten: accounts.map((a) => ({ plattform: a.platform, follower: a.followers ?? null })),
    },
  };
}

const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const texts = (v: unknown, max: number, count: number) =>
  Array.isArray(v) ? v.map((x) => clip(x, max)).filter(Boolean).slice(0, count) : [];

/**
 * Antwort der Server-Funktion prüfen und bereinigen: feste Schlüssel je Schritt (p1s1 …),
 * leere Schritte und Phasen fallen weg. null = nichts Brauchbares dabei.
 */
export function normalizeGrowthPlan(raw: unknown): GrowthPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const phases: GrowthPhase[] = (Array.isArray(r.phases) ? r.phases : [])
    .slice(0, 6)
    .map((p, i) => {
      const ph = (p ?? {}) as Record<string, unknown>;
      const steps: GrowthStep[] = (Array.isArray(ph.steps) ? ph.steps : [])
        .slice(0, 6)
        .map((s, j) => {
          const st = (s ?? {}) as Record<string, unknown>;
          return { key: `p${i + 1}s${j + 1}`, title: clip(st.title, 90), why: clip(st.why, 400), tips: texts(st.tips, 240, 4) };
        })
        .filter((s) => s.title);
      return {
        key: `p${i + 1}`,
        emoji: clip(ph.emoji, 8) || '🚀',
        title: clip(ph.title, 60),
        goal: clip(ph.goal, 300),
        when: clip(ph.when, 40),
        steps,
      };
    })
    .filter((p) => p.title && p.steps.length);
  if (!phases.length) return null;
  return {
    analysis: clip(r.analysis, 700),
    strengths: texts(r.strengths, 160, 4),
    levers: texts(r.levers, 160, 4),
    phases,
  };
}

/** Alle Schritte des Wachstums-Fahrplans in Reihenfolge */
export const growthSteps = (plan: GrowthPlan) => plan.phases.flatMap((p) => p.steps);
