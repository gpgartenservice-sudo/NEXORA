import { Stack } from 'expo-router';

import { useStackBackground } from '@/features/design/backgrounds';
import { GateNotice } from '@/features/team/area-gate';
import { useAccess } from '@/features/team/team-provider';

// Zurück-Wischen übernimmt edge-swipe.tsx (sonst ginge es doppelt zurück)
// Werbung (Google-Ads-Ausgaben): nur Inhaber und Mitgründer – wie die Dokumente
export default function WerbungLayout() {
  const background = useStackBackground();
  const { employer } = useAccess();
  if (!employer) {
    return (
      <GateNotice
        title="Nur für Inhaber und Mitgründer"
        text="Im Bereich Werbung stehen die Ausgaben und Ergebnisse der Google-Ads-Kampagnen. Den sehen nur Inhaber und Mitgründer."
      />
    );
  }
  return (
    <Stack screenOptions={{ headerShown: false, gestureEnabled: false, animation: 'fade', contentStyle: { backgroundColor: background } }} />
  );
}

/** Fehler in diesem Bereich: Fehlerseite statt Absturz */
export { AppError as ErrorBoundary } from '@/components/app-error';
