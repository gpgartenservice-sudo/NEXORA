import { router } from 'expo-router';
import { CalendarClock, CalendarOff, CheckCircle2, MessagesSquare, UserCheck } from 'lucide-react-native';
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Card } from '@/components/ui/card';
import { Colors, Spacing, accentAlpha } from '@/constants/theme';
import { useAppointments } from '@/features/appointments/appointments-provider';
import { useHover } from '@/hooks/use-hover';
import { supabase } from '@/lib/supabase';

import {
  addDays,
  dayIso,
  dayLabel,
  groupJobs,
  KIND_LABEL,
  myPlanJobs,
  parsePlanSnapshot,
  planTimeLabel,
  SHIFT_COLUMNS,
  terminJobs,
  weekStart,
  type Shift,
  type TeamAbsence,
} from './staff-logic';

import { useTeamHub } from './team-hub-provider';
import { useAccess, useTeam } from './team-provider';

/** Eigener Einsatz oder Termin (aus dem Plan – Mitarbeiter: aus dem fertigen Plan) */
type MyJob = {
  day: string;
  starts_at: string;
  ends_at: string;
  site: string | null;
  note: string | null;
  lead: boolean;
  crew: number;
  order_id?: string | null;
  kind?: 'termin';
  title?: string;
  all_day?: boolean;
};

const when = (j: MyJob) => (j.kind === 'termin' ? `Termin ${planTimeLabel(j)}` : planTimeLabel(j));
const byTime = (a: MyJob, b: MyJob) =>
  a.day.localeCompare(b.day) || (a.all_day ? '' : a.starts_at).localeCompare(b.all_day ? '' : b.starts_at);

type Icon = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** Dein Tag im Team – für die kleine Kachel und die Hinweise darunter */
export type TeamDay = {
  /** z. B. „Heute 08:00–16:00“, „Heute: Urlaub“ */
  headline: string;
  /** Ort, Teamleiter, Notiz – oder ohne Einsatz: der nächste */
  sub: string;
  /** Heute weder Einsatz noch Urlaub/Krank */
  free: boolean;
  /** Teamleiter mit Auftrag heute: zum Abhaken in den Plan */
  leadOrder: boolean;
  /** Wer außer dir heute fehlt */
  others: TeamAbsence[];
};

const toPlan = () => router.navigate({ pathname: '/team', params: { tab: 'plan' } });

/**
 * Startseite im Team: deine Schicht heute (oder die nächste) und wer heute fehlt.
 * Null, solange man in keinem Team ist oder noch lädt.
 */
export function useTeamDay(): TeamDay | null {
  const access = useAccess();
  const { team } = useTeam();
  const hub = useTeamHub();
  const ws = team?.owner_id ?? '';
  const me = hub.me;
  const [shifts, setShifts] = useState<MyJob[] | null>(null);
  const [away, setAway] = useState<TeamAbsence[]>([]);
  const today = dayIso(new Date());
  const hr = access.hr;
  // Leitung: eigene Termine direkt aus dem Kalender (Mitarbeiter: aus dem fertigen Plan)
  const { appointments } = useAppointments();
  const myTermine = useMemo<MyJob[]>(
    () =>
      hr && me
        ? terminJobs(appointments, today, addDays(today, 13))
            .filter((t) => t.members.includes(me))
            .map((t) => ({ ...t, site: t.title, kind: 'termin' as const, lead: false, crew: t.members.length }))
        : [],
    [hr, me, appointments, today],
  );

  useEffect(() => {
    if (!access.inTeam || !ws || !me) return;
    let alive = true;
    const until = addDays(today, 13);
    // Leitung: der aktuelle Plan. Mitarbeiter: nur, was fertiggestellt ist.
    const mine = hr
      ? supabase
          .from('work_shifts')
          .select(SHIFT_COLUMNS)
          .eq('company_id', ws)
          .gte('day', today)
          .lte('day', until)
          .order('day')
          .order('starts_at')
          .then(({ data, error }) =>
            error
              ? []
              : groupJobs((data ?? []) as Shift[])
                  .filter((j) => j.members.includes(me))
                  .map<MyJob>((j) => ({ ...j, lead: j.lead === me, crew: j.members.length })),
          )
      : supabase
          .from('work_plans')
          .select('snapshot')
          .eq('company_id', ws)
          .gte('week_start', weekStart(today))
          .lte('week_start', weekStart(until))
          .then(({ data, error }) =>
            error
              ? []
              : (data ?? [])
                  .map((r) => parsePlanSnapshot(r.snapshot))
                  .flatMap((p) => (p ? myPlanJobs(p, me) : []))
                  .filter((j) => j.day >= today && j.day <= until)
                  .map<MyJob>((j) => ({ ...j, site: j.kind === 'termin' ? (j.title ?? 'Termin') : j.site, lead: j.lead === me, crew: j.members.length }))
                  .sort(byTime),
          );
    void Promise.all([mine, supabase.rpc('team_absences', { p_from: today, p_to: today })]).then(([jobs, a]) => {
      if (!alive) return;
      setShifts(jobs);
      setAway(Array.isArray(a.data) ? (a.data as TeamAbsence[]) : []);
    });
    return () => {
      alive = false;
    };
  }, [access.inTeam, ws, me, today, hr, hub.absenceVersion, hub.planVersion]);

  if (!access.inTeam || shifts === null) return null;

  const all = hr ? [...shifts, ...myTermine].sort(byTime) : shifts;
  const todays = all.filter((s) => s.day === today);
  const next = all.find((s) => s.day > today);
  const where = (j: MyJob) => [j.site, j.lead && (j.crew > 1 || j.order_id) ? 'du bist Teamleiter' : null].filter(Boolean).join(' · ');
  // Teamleiter mit Auftrag heute: zum Abhaken in den Plan
  const leadOrder = todays.some((j) => j.lead && j.order_id);
  const meAway = away.find((a) => a.member_id === me);
  const others = away.filter((a) => a.member_id !== me);

  const headline = meAway
    ? `Heute: ${KIND_LABEL[meAway.kind]}`
    : todays.length
      ? `Heute ${todays.map(when).join(' und ')}`
      : 'Heute kein Einsatz';
  const sub = [
    ...todays.map(where),
    todays.find((s) => s.note)?.note,
    !todays.length && next
      ? `${next.kind === 'termin' ? 'Nächster Termin' : 'Nächster Einsatz'}: ${dayLabel(next.day)} · ${planTimeLabel(next)}${next.site ? ` · ${next.site}` : ''}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return { headline, sub, free: !meAway && !todays.length, leadOrder, others };
}

/**
 * Kleine Kachel neben dem Geld: dein Einsatz heute in kleiner Schrift –
 * ohne Einsatz ein großes, durchgestrichenes Kalender-Symbol.
 */
export function TeamDayStatus({ day, style }: { day: TeamDay; style?: StyleProp<ViewStyle> }) {
  return (
    <Card style={style} onPress={toPlan} accessibilityLabel={[day.headline, day.sub].filter(Boolean).join('. ')}>
      <Text style={styles.eyebrow}>DEIN TAG</Text>
      {day.free ? (
        <View style={styles.free}>
          <CalendarOff size={44} color={Colors.textMuted} strokeWidth={1.6} />
          <View style={styles.freeText}>
            <Text style={styles.title}>Kein Einsatz</Text>
            {!!day.sub && (
              <Text style={styles.sub} numberOfLines={3}>
                {day.sub}
              </Text>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.job}>
          <Text style={styles.title}>{day.headline}</Text>
          {!!day.sub && (
            <Text style={styles.sub} numberOfLines={3}>
              {day.sub}
            </Text>
          )}
        </View>
      )}
    </Card>
  );
}

/** Gibt es Hinweise unter der Zeile? (Auftrag abhaken, Nachrichten, Anträge, wer fehlt) */
export function useHasTeamDayChips(day: TeamDay | null): boolean {
  const hub = useTeamHub();
  const access = useAccess();
  return !!day && (day.leadOrder || hub.unread > 0 || (access.hr && hub.openRequests > 0) || day.others.length > 0);
}

/** Hinweise zum Tag: Auftrag abhaken, neue Nachrichten, offene Anträge (Leitung), wer heute fehlt */
export function TeamDayChips({ day }: { day: TeamDay }) {
  const hub = useTeamHub();
  const access = useAccess();
  return (
    <View style={styles.chips}>
      {day.leadOrder && <Chip icon={CheckCircle2} label="Auftrag abhaken" onPress={toPlan} strong />}
      {hub.unread > 0 && (
        <Chip icon={MessagesSquare} label={`${hub.unread} ${hub.unread === 1 ? 'neue Nachricht' : 'neue Nachrichten'}`} onPress={() => router.navigate('/team')} strong />
      )}
      {access.hr && hub.openRequests > 0 && (
        <Chip
          icon={UserCheck}
          label={`${hub.openRequests} ${hub.openRequests === 1 ? 'Antrag wartet' : 'Anträge warten'}`}
          onPress={() => router.navigate({ pathname: '/team', params: { tab: 'urlaub' } })}
          strong
        />
      )}
      {day.others.length > 0 && (
        <Chip
          icon={CalendarClock}
          label={`Heute weg: ${day.others.map((a) => `${hub.nameOf(a.member_id)}${access.hr ? ` (${KIND_LABEL[a.kind]})` : ''}`).join(', ')}`}
          onPress={toPlan}
        />
      )}
    </View>
  );
}

function Chip({ icon: Icon, label, onPress, strong }: { icon: Icon; label: string; onPress: () => void; strong?: boolean }) {
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable onPress={onPress} accessibilityRole="link" {...hoverProps} style={[styles.chip, strong && styles.chipStrong, hovered && styles.chipHover]}>
      <Icon size={14} color={strong ? Colors.accent : Colors.textMuted} strokeWidth={2} />
      <Text style={[styles.chipText, strong && styles.chipTextStrong]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  eyebrow: { color: Colors.textFaint, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.2 },
  // Ohne Einsatz: Symbol und Text nebeneinander, in schmaler Kachel untereinander
  free: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', gap: Spacing.md },
  freeText: { flexShrink: 1, minWidth: 110, gap: 2 },
  job: { flex: 1, justifyContent: 'center', gap: 2 },
  title: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  sub: { color: Colors.textMuted, fontSize: 12.5, lineHeight: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceRaised,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: '100%',
  },
  chipStrong: { borderColor: accentAlpha(0.45), backgroundColor: Colors.accentSoft },
  chipHover: { borderColor: Colors.borderFocus },
  chipText: { color: Colors.textMuted, fontSize: 13.5, fontWeight: '600', flexShrink: 1 },
  chipTextStrong: { color: Colors.text },
});
