-- Lunaxora: Kundenverlauf (Kunden → Kundenakte → Verlauf)
-- Notizen, Anrufe und Gespräche mit einem Kunden – für das Briefing vor dem nächsten Termin.
--
-- Im Supabase-Dashboard -> SQL Editor einfügen und ausführen. Darf mehrfach laufen.
-- Voraussetzung: alle bisherigen Skripte bis 20261211090000_nummern.sql.
--
-- * Tabelle customer_notes: ein Eintrag je Notiz, gehört zur Firma (user_id = Firmen-ID)
--   und zu einem Kunden derselben Firma, optional zu einem Termin derselben Firma.
-- * Art: notiz, anruf oder gespraech. Text 1–2000 Zeichen.
-- * Lesen mit Recht „Kunden lesen“, anlegen mit „Kunden bearbeiten“ (wie die Kunden selbst).
-- * Ändern und löschen: wer die Notiz geschrieben hat – oder Inhaber/Mitgründer.
-- * Höchstens 20.000 Einträge je Firma.
-- * Kunde, Konto oder Firma gelöscht: der Verlauf geht mit (on delete cascade),
--   Termin gelöscht: die Notiz bleibt, nur die Verbindung zum Termin fällt weg.
--   Die Funktion "account" muss dafür nicht neu eingespielt werden.
--
-- Läuft als eine Transaktion: Klappt etwas nicht, bleibt alles wie vorher.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tabelle
-- ---------------------------------------------------------------------------
create table if not exists public.customer_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.nexora_workspace() references public.companies (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  appointment_id uuid references public.appointments (id) on delete set null,
  kind text not null default 'notiz',
  body text not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_notes_customer_idx on public.customer_notes (customer_id, created_at desc);
create index if not exists customer_notes_user_idx on public.customer_notes (user_id, created_at desc);

alter table public.customer_notes drop constraint if exists customer_notes_kind_check;
alter table public.customer_notes add constraint customer_notes_kind_check
  check (kind in ('notiz', 'anruf', 'gespraech'));
alter table public.customer_notes drop constraint if exists customer_notes_body_check;
alter table public.customer_notes add constraint customer_notes_body_check
  check (char_length(btrim(body)) between 1 and 2000);

drop trigger if exists customer_notes_updated_at on public.customer_notes;
create trigger customer_notes_updated_at before update on public.customer_notes
  for each row execute function public.set_updated_at();

-- höchstens 20.000 Einträge je Firma
create or replace function public.nexora_customer_notes_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('customer_notes:' || new.user_id::text));
  if (select count(*) from public.customer_notes where user_id = new.user_id) >= 20000 then
    raise exception 'notes_limit' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.nexora_customer_notes_limit() from public, anon, authenticated;
drop trigger if exists customer_notes_limit on public.customer_notes;
create trigger customer_notes_limit before insert on public.customer_notes
  for each row execute function public.nexora_customer_notes_limit();

-- Schreiben nur mit Recht „Kunden bearbeiten“ (klare Fehlermeldung role_forbidden:kunden)
drop trigger if exists nexora_guard_write on public.customer_notes;
create trigger nexora_guard_write before insert or update or delete on public.customer_notes
  for each row execute function public.nexora_guard_write('kunden');

-- ---------------------------------------------------------------------------
-- 2. Wer darf was (gerade offene Firma)
-- ---------------------------------------------------------------------------
alter table public.customer_notes enable row level security;

drop policy if exists "customer_notes_select" on public.customer_notes;
create policy "customer_notes_select" on public.customer_notes
  for select to authenticated
  using (
    user_id = (select public.nexora_workspace())
    and (select public.nexora_may('kunden', 'read'))
  );

-- Kunde (und Termin) müssen zur selben Firma gehören
drop policy if exists "customer_notes_insert" on public.customer_notes;
create policy "customer_notes_insert" on public.customer_notes
  for insert to authenticated
  with check (
    user_id = (select public.nexora_workspace())
    and exists (select 1 from public.customers c where c.id = customer_notes.customer_id and c.user_id = customer_notes.user_id)
    and (customer_notes.appointment_id is null
         or exists (select 1 from public.appointments a where a.id = customer_notes.appointment_id and a.user_id = customer_notes.user_id))
  );

drop policy if exists "customer_notes_update" on public.customer_notes;
create policy "customer_notes_update" on public.customer_notes
  for update to authenticated
  using (
    user_id = (select public.nexora_workspace())
    and (created_by = (select auth.uid()) or public.nexora_is_employer(user_id))
  )
  with check (user_id = (select public.nexora_workspace()));

drop policy if exists "customer_notes_delete" on public.customer_notes;
create policy "customer_notes_delete" on public.customer_notes
  for delete to authenticated
  using (
    user_id = (select public.nexora_workspace())
    and (created_by = (select auth.uid()) or public.nexora_is_employer(user_id))
  );

-- Ändern: nur Art und Text – Firma, Kunde, Termin und Verfasser bleiben
revoke all on public.customer_notes from anon, authenticated;
grant select, delete on public.customer_notes to authenticated;
grant insert (user_id, customer_id, appointment_id, kind, body) on public.customer_notes to authenticated;
grant update (kind, body) on public.customer_notes to authenticated;

notify pgrst, 'reload schema';

commit;
