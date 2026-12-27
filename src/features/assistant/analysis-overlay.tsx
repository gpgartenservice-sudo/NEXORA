import { useAds } from '@/features/ads/ads-provider';
import { useAppointments } from '@/features/appointments/appointments-provider';
import { useCrm } from '@/features/crm/crm-provider';
import { sellerName } from '@/features/documents/document-logic';
import { useDocuments } from '@/features/documents/documents-provider';
import { useFinance } from '@/features/finance/finance-provider';
import { useGoals } from '@/features/goals/goals-provider';
import { useSocial } from '@/features/social/social-provider';
import { useAccess } from '@/features/team/team-provider';

import { allowedAnalysisAreas, type AnalysisAreaKey, type BusinessAnalysis } from './analysis-logic';
import { sourceLine, type AnalysisCounts } from './analysis-map-logic';
import { AnalysisScreen, type AnalysisPhase, type AnalysisTexts } from './analysis-screen';

export type { AnalysisPhase };

const CHAT_TEXTS: AnalysisTexts = {
  title: 'Unternehmens-Analyse',
  running: 'Luna vergibt für jeden Bereich 1 bis 10 Punkte.',
  done: 'Lunas Antwort steht im Chat.',
  failed: 'Die Analyse hat nicht geklappt',
  hide: 'Du kannst das schließen, Luna rechnet im Chat weiter.',
  back: 'Zurück zum Chat',
};

const GROWTH_TEXTS: AnalysisTexts = {
  title: 'Wachstums-Fahrplan',
  running: 'Luna plant auf Grundlage dessen, was du eingetragen hast.',
  done: 'Dein neuer Fahrplan ist fertig.',
  failed: 'Der Fahrplan wurde nicht fertig',
  hide: 'Du kannst das schließen, Luna rechnet weiter.',
  back: 'Zurück zum Fahrplan',
};

/** Was der Wachstums-Fahrplan auswertet (growthSnapshot) – mehr Bereiche bekommt Luna dort nicht */
const GROWTH_AREAS: readonly AnalysisAreaKey[] = ['kunden', 'auftraege', 'finanzen', 'social'];

function useCompanyName(): string {
  const { seller } = useDocuments();
  return sellerName(seller) || 'Dein Unternehmen';
}

function useCounts(): AnalysisCounts {
  const { customers, orders } = useCrm();
  const { documents } = useDocuments();
  const { expenses } = useFinance();
  const { appointments } = useAppointments();
  const { todos } = useGoals();
  const { posts } = useSocial();
  const { campaigns } = useAds();
  return {
    customers: customers.length,
    orders: orders.length,
    invoices: documents.filter((d) => d.kind === 'invoice').length,
    expenses: expenses.length,
    appointments: appointments.length,
    todos: todos.length,
    posts: posts.length,
    campaigns: campaigns.length,
  };
}

/** Vollbild, während Luna rechnet, und danach das Ergebnis (`growth`: für den Wachstums-Fahrplan, ohne Punkte) */
export function AnalysisOverlay({
  phase,
  onClose,
  growth = false,
  analysis,
  summary,
  error,
  onRetry,
  onAsk,
}: {
  phase: AnalysisPhase;
  onClose: () => void;
  growth?: boolean;
  analysis?: BusinessAnalysis | null;
  summary?: string;
  error?: string;
  onRetry?: () => void;
  onAsk?: (text: string) => void;
}) {
  const access = useAccess();
  const counts = useCounts();
  const company = useCompanyName();
  // dieselben Bereiche, die auch an Luna gehen (nexy-provider bzw. growthSnapshot)
  const allowed = allowedAnalysisAreas((area) => access.can(area));
  const keys = growth ? allowed.filter((k) => GROWTH_AREAS.includes(k)) : allowed;
  // unter zwei Bereichen antwortet Luna nur im Chat, ohne Punkte
  const scored = !growth && keys.length >= 2;
  const sources = Object.fromEntries(keys.map((k) => [k, sourceLine(k, counts)])) as Partial<Record<AnalysisAreaKey, string>>;
  return (
    <AnalysisScreen
      phase={phase}
      keys={keys}
      company={company}
      sources={sources}
      analysis={analysis}
      summary={summary}
      scored={scored}
      texts={growth ? GROWTH_TEXTS : scored ? CHAT_TEXTS : { ...CHAT_TEXTS, running: 'Luna sieht sich deine Einträge an.' }}
      error={error}
      autoClose={growth}
      onRetry={onRetry}
      onClose={onClose}
      onAsk={onAsk}
    />
  );
}

/** Ergebnis aus dem Chat erneut geöffnet */
export function AnalysisMindmapModal({
  analysis,
  summary,
  onClose,
  onAsk,
}: {
  analysis: BusinessAnalysis;
  summary?: string;
  onClose: () => void;
  onAsk?: (text: string) => void;
}) {
  const company = useCompanyName();
  return (
    <AnalysisScreen
      phase="done"
      reopened
      keys={analysis.areas.map((a) => a.key)}
      company={company}
      analysis={analysis}
      summary={summary}
      texts={CHAT_TEXTS}
      onClose={onClose}
      onAsk={onAsk}
    />
  );
}
