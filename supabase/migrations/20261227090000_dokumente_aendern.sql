-- Lunaxora: Angebote und Rechnungen ändern und löschen (auch durch Luna)
--
-- Einmalig im Supabase-Dashboard ausführen: SQL Editor -> New query ->
-- diesen kompletten Inhalt einfügen -> Run. Darf mehrfach laufen.
-- Voraussetzung: 20261104090000_business_documents.sql bis 20261204090000_sicherheit.sql.
--
-- Bisher ließ sich an einem Dokument nur „bezahlt am“ umstellen. Jetzt gibt es zwei Funktionen:
--   change_document() – neuer Inhalt für ein vorhandenes Angebot bzw. eine Rechnung
--   delete_document() – Dokument löschen
-- Beide nur in der gerade offenen Firma und mit Recht „Angebote & Rechnungen“ (bearbeiten).
-- Direkt (ohne die Funktionen) lässt sich weiterhin nichts ändern oder löschen.
--
-- Nachvollziehbar bleibt alles: Vor jeder Änderung und jedem Löschen landet der bisherige Stand
-- in document_history (nur lesbar). Nummern werden nie neu vergeben – eine Lücke lässt sich
-- darüber erklären.
--
-- Online angenommene Angebote sind ein Vertrag mit dem Kunden: die bleiben, wie sie sind.

begin;

-- ---------------------------------------------------------------------------
-- 1. Wann zuletzt geändert (null = noch nie). Dient auch als Schutz: Hat inzwischen
--    jemand anderes das Dokument geändert, wird nichts überschrieben.
-- ---------------------------------------------------------------------------
alter table public.documents add column if not exists changed_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Bisherige Fassungen
-- ---------------------------------------------------------------------------
create table if not exists public.document_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.companies (id) on delete cascade,
  -- ohne Fremdschlüssel: der Eintrag bleibt, auch wenn das Dokument gelöscht ist
  document_id uuid not null,
  kind text not null check (kind in ('offer', 'invoice')),
  number text not null,
  action text not null check (action in ('change', 'delete')),
  -- das ganze Dokument, wie es davor war (ohne den geheimen Kunden-Link)
  document jsonb not null,
  changed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists document_history_user_idx on public.document_history (user_id, created_at desc);
create index if not exists document_history_document_idx on public.document_history (document_id, created_at desc);

alter table public.document_history enable row level security;
drop policy if exists "document_history_select" on public.document_history;
create policy "document_history_select" on public.document_history
  for select to authenticated
  using ((select public.nexora_workspace()) = user_id and (select public.nexora_may('dokumente', 'read')));
-- nur lesen: Einträge schreiben nur die Funktionen unten
revoke all on public.document_history from public, anon, authenticated;
grant select on public.document_history to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Gemeinsame Prüfung: Dokument sperren, Rechte prüfen, bisherigen Stand aufheben
-- ---------------------------------------------------------------------------
create or replace function public.nexora_document_archive(p_id uuid, p_changed_at timestamptz, p_action text)
returns public.documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.documents;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  if not public.nexora_may('dokumente', 'write') then
    raise exception 'role_forbidden:dokumente' using errcode = 'PT403';
  end if;
  select * into d from public.documents x
   where x.id = p_id and x.user_id = public.nexora_workspace()
   for update;
  if not found then
    raise exception 'document_not_found' using errcode = 'PT404';
  end if;
  -- auf einem anderen Gerät bzw. von jemand anderem geändert: nicht blind überschreiben
  if d.changed_at is distinct from p_changed_at then
    raise exception 'document_changed' using errcode = 'PT409';
  end if;
  if d.accepted_at is not null then
    raise exception 'offer_accepted' using errcode = 'PT409';
  end if;
  insert into public.document_history (user_id, document_id, kind, number, action, document, changed_by)
  values (d.user_id, d.id, d.kind, d.number, p_action, to_jsonb(d) - 'public_token', auth.uid());
  return d;
end;
$$;
revoke all on function public.nexora_document_archive(uuid, timestamptz, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Ändern: Nummer, Art und Auftrag bleiben. Bei Angeboten gilt der alte Kunden-Link danach
--    nicht mehr (sonst könnte jemand eine Fassung annehmen, die er nie gesehen hat) und eine
--    Ablehnung ist aufgehoben – das neue Angebot wird neu verschickt.
-- ---------------------------------------------------------------------------
create or replace function public.change_document(
  p_id uuid,
  p_changed_at timestamptz,
  p_data jsonb,
  p_total numeric,
  p_issued_on date,
  p_due_on date
)
returns public.documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.documents;
  v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  d := public.nexora_document_archive(p_id, p_changed_at, 'change');

  if p_data is null or jsonb_typeof(p_data) <> 'object' or (p_data ->> 'kind') is distinct from d.kind
     or jsonb_typeof(p_data -> 'items') is distinct from 'array' or char_length(p_data::text) > 200000 then
    raise exception 'invalid_document' using errcode = '22023';
  end if;
  if jsonb_array_length(p_data -> 'items') not between 1 and 100 then
    raise exception 'invalid_document' using errcode = '22023';
  end if;
  -- der gespeicherte Betrag muss der auf dem Dokument sein
  if p_total is null or p_total < 0
     or round((p_data #>> '{totals,gross}')::numeric, 2) is distinct from round(p_total, 2) then
    raise exception 'invalid_total' using errcode = '22023';
  end if;
  -- das Jahr steckt in der Nummer (RE-2026-0001), und niemand schreibt Rechnungen von morgen
  if p_issued_on is null
     or (p_issued_on <> d.issued_on
         and (extract(year from p_issued_on) <> extract(year from d.issued_on) or p_issued_on > v_today))
     or p_due_on < p_issued_on then
    raise exception 'invalid_date' using errcode = '22023';
  end if;

  update public.documents x
     set data = p_data,
         total = round(p_total, 2),
         issued_on = p_issued_on,
         due_on = p_due_on,
         changed_at = now(),
         public_token = null,
         declined_at = null,
         decline_note = null
   where x.id = d.id
  returning * into d;
  return d;
end;
$$;
revoke all on function public.change_document(uuid, timestamptz, jsonb, numeric, date, date) from public, anon;
grant execute on function public.change_document(uuid, timestamptz, jsonb, numeric, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Löschen: Mahnungen dazu verschwinden mit, das Versandprotokoll bleibt (ohne Dokument).
-- ---------------------------------------------------------------------------
create or replace function public.delete_document(p_id uuid, p_changed_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.documents;
begin
  d := public.nexora_document_archive(p_id, p_changed_at, 'delete');
  delete from public.documents x where x.id = d.id;
end;
$$;
revoke all on function public.delete_document(uuid, timestamptz) from public, anon;
grant execute on function public.delete_document(uuid, timestamptz) to authenticated;

notify pgrst, 'reload schema';
commit;
