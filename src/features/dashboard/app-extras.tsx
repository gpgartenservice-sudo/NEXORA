import { router, usePathname } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';

import { MoneyBurstHost } from '@/components/motion/money-burst';
import { useGuide } from '@/features/assistant/nexy-guide';
import { useCrm } from '@/features/crm/crm-provider';
import { useDocuments } from '@/features/documents/documents-provider';
import { profitExpenses } from '@/features/finance/finance-logic';
import { useFinance } from '@/features/finance/finance-provider';
import { NotificationScheduler } from '@/features/notifications/notification-scheduler';
import { OfferReplyWatcher } from '@/features/notifications/offer-reply-watcher';
import { NotificationTaps, PushRegistrar } from '@/features/notifications/push-registrar';
import { preloadSounds } from '@/features/sound/ui-sound';
import { GoalCheer } from '@/features/goals/goal-cheer';
import { useAccess } from '@/features/team/team-provider';

import { LunaGreeting } from './luna-greeting';
import { allTimeIncome, monthNumbers, queueCelebration, takeStartCelebration } from './money';
import { MoneyCelebrationHost } from './money-celebration';

/**
 * Was über allen Seiten läuft: fliegende Geldscheine, das Erkennen neuer Einnahmen,
 * Lunas Jubel bei erreichten Zielen, das Planen der Benachrichtigungen, Push und das Antippen von Mitteilungen.
 */
export function AppExtras() {
  useEffect(() => preloadSounds(), []);
  // Im Team: Geld-Feiern nur mit Finanzen, Luna-Begrüßung nur mit Luna
  const access = useAccess();
  const money = access.can('finanzen');
  return (
    <>
      {money && <IncomeWatcher />}
      <NotificationScheduler />
      <OfferReplyWatcher />
      <PushRegistrar />
      <NotificationTaps />
      {access.can('luna') && <LunaGreeting />}
      {access.can('luna') && <GoalCheer />}
      {money && <MoneyCelebrationHost />}
      <MoneyBurstHost />
    </>
  );
}

/**
 * Neue Einnahme in der App (Auftrag abgeschlossen oder Rechnung als bezahlt markiert):
 * zur Startseite und dort feiern. Beim App-Start einmal feiern, sobald es Einnahmen gibt.
 */
function IncomeWatcher() {
  const { orders, loading: crmLoading } = useCrm();
  const { documents, seller, loading: docsLoading } = useDocuments();
  const { expenses: allExpenses, loading: financeLoading } = useFinance();
  // wie auf der Startseite: bei Regelbesteuerung Ausgaben ohne Vorsteuer
  const expenses = useMemo(() => profitExpenses(allExpenses, seller.small_business), [allExpenses, seller.small_business]);
  const loading = crmLoading || docsLoading || financeLoading;
  const guide = useGuide();
  const pathname = usePathname();
  const seen = useRef<{ income: number; paid: number } | null>(null);
  const before = useRef(monthNumbers(orders, expenses));
  const navTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(navTimer.current), []);

  const income = allTimeIncome(orders);
  const paid = Math.round(documents.filter((d) => d.kind === 'invoice' && d.paid_at).reduce((s, d) => s + d.total, 0) * 100) / 100;

  useEffect(() => {
    if (loading) return;
    const now = monthNumbers(orders, expenses);
    if (!seen.current) {
      seen.current = { income, paid };
      before.current = now;
      if (income > 0 && takeStartCelebration()) queueCelebration('start', { income: 0, expenses: 0, profit: 0 });
      return;
    }
    const gained = Math.max(income - seen.current.income, paid - seen.current.paid);
    const from = before.current;
    seen.current = { income, paid };
    before.current = now;
    if (gained < 0.005) return;
    queueCelebration('income', from, Math.round(gained * 100) / 100);
    // Während Luna gerade live etwas vorführt, nicht dazwischenfunken – sie kehrt danach selbst zurück
    if (pathname !== '/home' && !guide?.running) {
      clearTimeout(navTimer.current);
      navTimer.current = setTimeout(() => router.navigate('/home'), 650);
    }
  }, [loading, income, paid, orders, expenses, pathname, guide?.running]);

  return null;
}
