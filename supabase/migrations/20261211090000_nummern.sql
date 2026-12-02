-- Lunaxora: Wichtige Nummern der Firma (Dokumente -> Nummern)
-- Steuernummer, USt-IdNr., Kundennummern bei Lieferanten, Versicherungs- und Vertragsnummern …
--
-- Im Supabase-Dashboard -> SQL Editor einfügen und ausführen. Darf mehrfach laufen.
-- Voraussetzung: alle bisherigen Skripte bis 20261207090000_dokumente.sql.
--
-- * Tabelle business_numbers: ein Eintrag je Nummer, gehört zur Firma (user_id = Firmen-ID).
-- * Bezeichnung und Nummer sind Pflicht, die Notiz ist optional.
-- * Sehen, anlegen, ändern und löschen dürfen nur Inhaber und Mitgründer der Firma –
--   Mitarbeiter nie (auch nicht mit Rechten), genau wie bei den Dokumenten.
-- * Höchstens 500 Nummern je Firma.
-- * Konto oder Firma gelöscht: die Nummern gehen mit (on delete cascade), die Funktion
--   "account" muss dafür nicht neu eingespielt werden.
--
-- Läuft als eine Transaktion: Klappt etwas nicht, bleibt alles wie vorher.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tabelle: Bezeichnung, Nummer, Notiz
-- ---------------------------------------------------------------------------
create table if not exists public.business_numbers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.nexora_workspace() references public.companies (id) on delete cascade,
  title text not null,
  value text not null,
  note text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_numbers_user_idx on public.business_numbers (user_id, title);

alter table public.business_numbers drop constraint if exists business_numbers_title_check;
alter table public.business_numbers add constraint business_numbers_title_check
  check (char_length(btrim(title)) between 1 and 80);
alter table public.business_numbers drop constraint if exists business_numbers_value_check;
alter table public.business_numbers add constraint business_numbers_value_check
  check (char_length(btrim(value)) between 1 and 120);
alter table public.business_numbers drop constraint if exists business_numbers_note_check;
alter table public.business_numbers add constraint business_numbers_note_check
  check (note is null or char_length(note) <= 1000);

drop trigger if exists business_numbers_updated_at on public.business_numbers;
create trigger business_numbers_updated_at before update on public.business_numbers
  for each row execute function public.set_updated_at();

-- höchstens 500 Nummern je Firma
create or replace function public.nexora_business_numbers_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('business_numbers:' || new.user_id::text));
  if (select count(*) from public.business_numbers where user_id = new.user_id) >= 500 then
    raise exception 'numbers_limit' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.nexora_business_numbers_limit() from public, anon, authenticated;
drop trigger if exists business_numbers_limit on public.business_numbers;
create trigger business_numbers_limit before insert on public.business_numbers
  for each row execute function public.nexora_business_numbers_limit();

-- ---------------------------------------------------------------------------
-- 2. Wer darf was: nur Inhaber und Mitgründer der gerade offenen Firma
-- ---------------------------------------------------------------------------
alter table public.business_numbers enable row level security;

drop policy if exists "business_numbers_select" on public.business_numbers;
create policy "business_numbers_select" on public.business_numbers
  for select to authenticated
  using (user_id = public.nexora_workspace() and public.nexora_is_employer(user_id));
drop policy if exists "business_numbers_insert" on public.business_numbers;
create policy "business_numbers_insert" on public.business_numbers
  for insert to authenticated
  with check (user_id = public.nexora_workspace() and public.nexora_is_employer(user_id));
drop policy if exists "business_numbers_update" on public.business_numbers;
create policy "business_numbers_update" on public.business_numbers
  for update to authenticated
  using (user_id = public.nexora_workspace() and public.nexora_is_employer(user_id))
  with check (user_id = public.nexora_workspace() and public.nexora_is_employer(user_id));
drop policy if exists "business_numbers_delete" on public.business_numbers;
create policy "business_numbers_delete" on public.business_numbers
  for delete to authenticated
  using (user_id = public.nexora_workspace() and public.nexora_is_employer(user_id));

-- Ändern: nur Bezeichnung, Nummer und Notiz – Firma und Ersteller bleiben
revoke all on public.business_numbers from anon, authenticated;
grant select, delete on public.business_numbers to authenticated;
grant insert (user_id, title, value, note) on public.business_numbers to authenticated;
grant update (title, value, note) on public.business_numbers to authenticated;

notify pgrst, 'reload schema';

commit;
