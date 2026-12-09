import { Stack } from 'expo-router';

import { useStackBackground } from '@/features/design/backgrounds';
import { GateNotice } from '@/features/team/area-gate';
import { ROLE_LABEL } from '@/features/team/roles';
import { useAccess } from '@/features/team/team-provider';

// Zurück-Wischen übernimmt edge-swipe.tsx (sonst ginge es doppelt zurück)
// Werbung (Google-Ads-Ausgaben) folgt dem Recht „Social Media“: sehen mit „ansehen“,
// verbinden/aktualisieren/trennen mit „bearbeiten“ (regelt die Seite selbst)
export default function WerbungLayout() {
  const background = useStackBackground();
  const access = useAccess();
  if (!access.can('social')) {
    return (
      <GateNotice
        title="Kein Zugriff auf „Werbung“"
        text={`Werbung gehört zum Bereich „Social Media“, und der ist in deiner Rolle (${ROLE_LABEL[access.role]}) ausgeschaltet. Wenn du ihn brauchst, kann die Leitung ihn unter Profil → Team freischalten.`}
      />
    );
  }
  return (
    <Stack screenOptions={{ headerShown: false, gestureEnabled: false, animation: 'fade', contentStyle: { backgroundColor: background } }} />
  );
}

/** Fehler in diesem Bereich: Fehlerseite statt Absturz */
export { AppError as ErrorBoundary } from '@/components/app-error';
