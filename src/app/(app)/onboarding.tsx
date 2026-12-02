import { OnboardingFlow } from '@/features/onboarding/onboarding-flow';
import { PlanProvider } from '@/features/plan/plan-provider';
import { useAuth } from '@/providers/auth-provider';

/** Abo-Stand auch im Onboarding: „Kauf abgeschlossen“ erst, wenn die Zahlung wirklich angekommen ist */
export default function OnboardingScreen() {
  const { user } = useAuth();
  return (
    <PlanProvider userId={user?.id ?? ''}>
      <OnboardingFlow />
    </PlanProvider>
  );
}
