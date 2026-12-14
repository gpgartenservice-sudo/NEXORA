import { useSyncExternalStore } from 'react';

import {
  addMonths,
  expenseByMonth,
  monthKey,
  monthRange,
  orderExpenseByMonth,
  orderIncomeByMonth,
  summarize,
  type ExpenseFacts,
  type MonthKey,
  type OrderMoney,
} from '../finance/finance-logic';

/**
 * Einnahmen-Feier auf der Startseite: Zahlen zählen hoch und Geldscheine fliegen –
 * beim App-Start (sobald es Einnahmen gibt) und einmal, wenn in der App eine
 * Einnahme dazukommt (Auftrag abgeschlossen bzw. Rechnung bezahlt). Bei Einnahmen
 * gibt es die große Show mit Betrag und Luna (money-celebration.tsx).
 */

export type MoneyNumbers = { income: number; expenses: number; profit: number };

/** Alle Einnahmen bisher (zum Erkennen neuer Einnahmen) */
export function allTimeIncome(orders: OrderMoney[], today = new Date()): number {
  let sum = 0;
  for (const o of orders) for (const v of orderIncomeByMonth(o, today).values()) sum += v;
  return Math.round(sum * 100) / 100;
}

/** Einnahmen, Ausgaben, Gewinn im laufenden Monat */
export function monthNumbers(orders: OrderMoney[], expenses: ExpenseFacts[], today = new Date()): MoneyNumbers {
  const [row] = summarize(orders, expenses, [monthKey(today)], today);
  return { income: row.income, expenses: row.expenses, profit: row.profit };
}

/** Einnahmen, Ausgaben, Gewinn insgesamt – alles bis einschließlich laufendem Monat */
export function totalNumbers(orders: OrderMoney[], expenses: ExpenseFacts[], today = new Date()): MoneyNumbers {
  const until = monthKey(today);
  let income = 0;
  let spent = 0;
  for (const o of orders) {
    for (const [k, v] of orderIncomeByMonth(o, today)) if (k <= until) income += v;
    for (const [k, v] of orderExpenseByMonth(o)) if (k <= until) spent += v;
  }
  for (const e of expenses) for (const [k, v] of expenseByMonth(e, today)) if (k <= until) spent += v;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { income: r2(income), expenses: r2(spent), profit: r2(income - spent) };
}

/** Gewinn eines Monats (für das kleine Diagramm unter dem Gewinn) */
export type MonthProfit = { month: MonthKey; profit: number };

/** Grund zur Freude: bester Monat bisher, oder mehr Gewinn als im Vormonat (percent null = Vormonat ohne Gewinn) */
export type ProfitMood = { kind: 'record' } | { kind: 'up'; percent: number | null } | null;

export type ProfitTrend = { months: MonthProfit[]; mood: ProfitMood };

/**
 * Gewinn der letzten `count` Monate bis einschließlich laufendem Monat – ohne die leeren
 * Monate vor der ersten Einnahme/Ausgabe. Dazu die Stimmung: Rekord zählt über alle Monate
 * seit Beginn (erst ab dem dritten Monat, sonst wäre schon der zweite ein „Rekord“).
 * Nur Gutes: Liegt der Monat unter dem Vormonat oder im Minus, gibt es keine Stimmung.
 */
export function profitTrend(orders: OrderMoney[], expenses: ExpenseFacts[], today = new Date(), count = 6): ProfitTrend {
  const last = monthKey(today);
  // erster Monat mit einer Einnahme oder Ausgabe
  const keys: MonthKey[] = [];
  for (const o of orders) keys.push(...orderIncomeByMonth(o, today).keys(), ...orderExpenseByMonth(o).keys());
  for (const e of expenses) keys.push(...expenseByMonth(e, today).keys());
  const first = keys.filter((k) => k <= last).sort()[0];
  if (!first) return { months: [], mood: null };

  const all = summarize(orders, expenses, monthRange(first, last), today).map((r) => ({ month: r.month, profit: r.profit }));
  const from = addMonths(last, -(count - 1));
  const months = all.filter((m) => m.month >= from);

  const current = all[all.length - 1];
  const before = all.slice(0, -1);
  const previous = before[before.length - 1];
  let mood: ProfitMood = null;
  if (current.profit > 0 && previous) {
    if (before.length >= 2 && current.profit > Math.max(...before.map((m) => m.profit))) mood = { kind: 'record' };
    else if (current.profit > previous.profit) {
      mood = {
        kind: 'up',
        percent: previous.profit > 0 ? Math.round(((current.profit - previous.profit) / previous.profit) * 100) : null,
      };
    }
  }
  return { months, mood };
}

/** Startseite: Zeitraum der Geld-Karte */
export type MoneyRange = 'month' | 'total';

export function moneyNumbers(range: MoneyRange, orders: OrderMoney[], expenses: ExpenseFacts[], today = new Date()): MoneyNumbers {
  return range === 'total' ? totalNumbers(orders, expenses, today) : monthNumbers(orders, expenses, today);
}

export type Celebration = {
  id: number;
  reason: 'start' | 'income';
  from: MoneyNumbers;
  /** wie viel neu dazukam (nur bei 'income') */
  amount: number;
};

let pending: Celebration | null = null;
let counter = 0;
/** Wann zuletzt eine Einnahme gefeiert wurde – kurz danach nicht gleich noch einmal */
let lastIncomeShow = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** So lange gilt eine zweite Meldung als Teil derselben Einnahme (z. B. Auftrag + bezahlte Rechnung) */
export const MERGE_MS = 8000;

/**
 * Feier anmelden – die Startseite spielt sie genau einmal ab, sobald sie zu sehen ist.
 * Kommen kurz hintereinander zwei Meldungen (Auftrag erledigt + Rechnung bezahlt),
 * wird daraus eine einzige Feier.
 */
export function queueCelebration(reason: Celebration['reason'], from: MoneyNumbers, amount = 0, now = Date.now()) {
  if (reason === 'income') {
    if (pending?.reason === 'income') {
      pending = { ...pending, amount: Math.max(pending.amount, amount) };
      notify();
      return;
    }
    if (now - lastIncomeShow < MERGE_MS) return;
    // eine wartende Start-Feier wird zur Einnahmen-Feier (nicht beides)
  } else if (pending) {
    return;
  }
  pending = { id: ++counter, reason, from: pending?.from ?? from, amount };
  notify();
}

/** Startseite: hat sie abgespielt – danach kommt sie nicht noch einmal */
export function celebrationDone(id: number, now = Date.now()) {
  if (pending?.id !== id) return;
  if (pending.reason === 'income') lastIncomeShow = now;
  pending = null;
  notify();
}

/** Was gerade ansteht (für Tests) */
export const peekCelebration = () => pending;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCelebration(): Celebration | null {
  return useSyncExternalStore(subscribe, () => pending, () => pending);
}

// Läuft gerade die große Einnahmen-Show? (Dann wartet z. B. Lunas Begrüßung)
let showRunning = false;

export function setMoneyShowRunning(on: boolean) {
  showRunning = on;
  notify();
}

export function useMoneyShowRunning(): boolean {
  return useSyncExternalStore(subscribe, () => showRunning, () => showRunning);
}

/** Einmal pro App-Start feiern (nicht bei jedem Wechsel auf die Startseite) */
let startCelebrated = false;
export function takeStartCelebration(): boolean {
  if (startCelebrated) return false;
  startCelebrated = true;
  return true;
}
