-- Arbeitsplan: Termine an Leute im Team geben
-- Voraussetzung: 20261109090000_appointments.sql, 20261120090000_feinschliff.sql (Termine gehören der Firma),
-- 20261128090000_teams.sql (nexora_may_in, nexora_in_company, nexora_team_plan_ok, Trigger nexora_guard_write).
--
-- * Im Arbeitsplan kann die Leitung statt eines Einsatzes (Arbeitszeit) auch einen Termin eintragen und ihn
--   Mitarbeitern oder Mitgründern geben (appointments.assignees). Es ist ein ganz normaler Termin: Er steht
--   auch im Kalender unter „Termine“.
-- * Wem ein Termin gegeben wird, bestimmt nur, wer Personal verwaltet (wie beim Arbeitsplan) – und nur Leute
--   aus derselben Firma, mit Business oder Teams. Den Termin selbst anlegen/ändern braucht wie bisher „Termine“.
-- * Termine ohne Zuweisung bleiben, wie sie sind (assignees leer).
--
-- Läuft als eine Transaktion: Klappt etwas nicht, bleibt alles wie vorher.

begin;

alter table public.appointments add column if not exists assignees uuid[] not null default '{}';
alter table public.appointments drop constraint if exists appointments_assignees_check;
alter table public.appointments add constraint appointments_assignees_check
  check (cardinality(assignees) <= 30 and array_position(assignees, null) is null);

create or replace function public.nexora_appointment_assignees()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  a uuid;
begin
  -- nur prüfen, wenn sich die Zuweisung ändert (alles andere am Termin regelt „Termine“)
  if tg_op = 'UPDATE' and new.assignees is not distinct from old.assignees and new.user_id is not distinct from old.user_id then
    return new;
  end if;
  if tg_op = 'INSERT' and cardinality(new.assignees) = 0 then
    return new;
  end if;

  -- doppelte raus, Reihenfolge bleibt
  new.assignees := coalesce(
    (select array_agg(x order by first_at)
       from (select x, min(i) as first_at from unnest(new.assignees) with ordinality as t(x, i) group by x) d),
    '{}');

  -- ohne Anmeldung (SQL-Editor, Server-Funktionen) gibt nexora_may_in true zurück
  if not public.nexora_may_in(new.user_id, 'personal', 'write') then
    raise exception 'role_forbidden:personal' using errcode = 'PT403';
  end if;
  if cardinality(new.assignees) = 0 then
    return new;
  end if;
  if not public.nexora_team_plan_ok(new.user_id) then
    raise exception 'business_required' using errcode = 'PT403';
  end if;
  foreach a in array new.assignees loop
    if not public.nexora_in_company(new.user_id, a) then
      raise exception 'assignee_not_member' using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.nexora_appointment_assignees() from public, anon, authenticated;

drop trigger if exists nexora_appointment_assignees on public.appointments;
create trigger nexora_appointment_assignees before insert or update on public.appointments
  for each row execute function public.nexora_appointment_assignees();

commit;
