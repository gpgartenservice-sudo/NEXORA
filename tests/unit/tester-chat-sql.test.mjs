// Unit-Tests: Skript für den Tester-Chat (20261220090000_tester_chat.sql), ohne Datenbank – prüft den SQL-Text.
// Ausprobiert gegen eine echte Datenbank (PGlite, alle Migrationen, zweimal ausgeführt) wurde es beim Bauen und bei
// den Nachbesserungen (Tempo-Zähler, Demo-Konto, Mitteilungen gelöschter Nachrichten).
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

const ROOT = new URL('../../', import.meta.url);
const MIG = new URL('supabase/migrations/', ROOT);
const read = (f) => readFileSync(new URL(f, MIG), 'utf8');
const FILE = '20261220090000_tester_chat.sql';
const sql = read(FILE);
const code = sql.replace(/--.*$/gm, '');
const fn = (name) => {
  const m = code.match(new RegExp(`create or replace function public\\.${name}\\(([\\s\\S]*?)\\n\\$\\$;`));
  assert.ok(m, `Funktion ${name} fehlt`);
  return m[0];
};
const APP_RPCS = [
  ['tester_chat_state', ''],
  ['tester_chat_people', 'uuid\\[\\]'],
  ['tester_chat_read', ''],
  ['tester_chat_delete', 'uuid'],
  ['tester_chat_moderate', 'uuid, text, integer'],
];
const INTERNAL = [
  ['nexora_is_tester', 'uuid'],
  ['nexora_tester_chat_admin', 'uuid'],
  ['nexora_tester_chat_members', ''],
  ['nexora_tester_chat_name', 'uuid'],
  ['nexora_tester_chat_cleanup', ''],
  ['nexora_tester_message_before', ''],
  ['nexora_tester_message_push', ''],
];

test('Tester-Chat-Skript: Reihenfolge, Transaktion, Voraussetzungen', () => {
  const files = readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(files.indexOf(FILE) > files.indexOf('20261219090000_push_mitteilungen.sql'), 'nach dem Push-Skript');
  assert.match(code, /^begin;$/m);
  assert.match(code, /^commit;$/m);
  assert.match(code, /notify pgrst, 'reload schema';/);
  assert.match(code, /to_regprocedure\('public\.nexora_push_enqueue\(uuid\[\], text, text, text, text, text, jsonb, text, uuid, uuid\)'\) is null/);
  assert.match(code, /to_regprocedure\('public\.nexora_push_forget_source\(\)'\) is null/);
  for (const t of ['app_launch', 'launch_early_access', 'tester_redemptions', 'tester_requests'])
    assert.match(code, new RegExp(`to_regclass\\('public\\.${t}'\\) is null`), t);
});

test('Tester-Chat-Skript: Tabellen, Rechte, Löschen mit dem Konto', () => {
  for (const t of ['tester_chat_admins', 'tester_messages', 'tester_chat_state']) {
    assert.match(code, new RegExp(`create table if not exists public\\.${t} \\(`), t);
    assert.match(code, new RegExp(`alter table public\\.${t} enable row level security;`), t);
    assert.match(code, new RegExp(`revoke all on public\\.${t} from public, anon, authenticated;`), t);
  }
  // App: nur lesen und schreiben – ändern/löschen nur über Funktionen; Stände und Admins gar nicht
  assert.match(code, /grant select, insert on public\.tester_messages to authenticated;/);
  assert.doesNotMatch(code, /grant [^;]*(update|delete|all)[^;]* on public\.tester_messages/);
  assert.doesNotMatch(code, /grant [^;]* on public\.(tester_chat_state|tester_chat_admins) to/);
  assert.doesNotMatch(code, /for (update|delete|all) to authenticated/);
  // Konto gelöscht → alles weg; Antworten bleiben ohne Zitat
  assert.match(code, /sender_id uuid not null default auth\.uid\(\) references auth\.users \(id\) on delete cascade/);
  assert.match(code, /reply_to uuid references public\.tester_messages \(id\) on delete set null/);
  assert.equal((code.match(/user_id uuid primary key references auth\.users \(id\) on delete cascade/g) ?? []).length, 2);
  assert.match(code, /check \(char_length\(btrim\(body\)\) between 1 and 2000\)/);
  // keine Direktnachrichten: kein Empfänger
  assert.doesNotMatch(code.match(/create table if not exists public\.tester_messages \(([\s\S]*?)\n\);/)[1], /recipient/);
  // Konto löschen (20261206090000) nimmt den Tester-Chat nicht aus dem Löschen heraus
  assert.doesNotMatch(read('20261206090000_konto_loeschen.sql'), /tester_messages/);
});

test('Tester-Chat-Skript: wer drin ist und wann', () => {
  const tester = fn('nexora_is_tester');
  assert.match(tester, /public\.tester_redemptions r where r\.user_id = p_user/);
  assert.match(tester, /public\.launch_early_access e where e\.user_id = p_user/);
  assert.match(tester, /lower\(t\.email\) = lower\(u\.email\)/);
  assert.match(tester, /u\.email_confirmed_at is not null and t\.status = 'approved'/);
  // dieselben drei Quellen in der Liste für Push
  const members = fn('nexora_tester_chat_members');
  for (const s of ['public.tester_redemptions', 'public.launch_early_access', "q.status = 'approved'", 'u.email_confirmed_at is not null', 's.banned'])
    assert.ok(members.includes(s), s);
  // Demo-Konto für die Apple-Prüfung nie drin: weder Tester noch Admin noch in der Liste für Push (mit Begründung)
  const demo = "not exists (select 1 from auth.users d where d.id = %s and lower(d.email) = 'kontakt@lunaxora.de')";
  assert.ok(tester.includes(demo.replace('%s', 'p_user')), 'nexora_is_tester');
  assert.ok(fn('nexora_tester_chat_admin').includes(demo.replace('%s', 'p_user')), 'nexora_tester_chat_admin');
  assert.ok(members.includes(demo.replace('%s', 'x.u')), 'nexora_tester_chat_members (Admins und Tester)');
  assert.match(members, /^  select x\.u\s+from \(select a\.user_id as u from public\.tester_chat_admins a/m, 'Ausschluss gilt auch für eingetragene Admins');
  assert.match(sql, /Nie das Demo-Konto kontakt@lunaxora\.de: Es ist für die Apple-Prüfung vorab freigeschaltet/);
  // Namen nur für echte Admins (Funktion statt Tabelle → nie das Demo-Konto)
  assert.match(fn('tester_chat_people'), /or public\.nexora_tester_chat_admin\(i\.id\)\);/);

  const win = fn('nexora_tester_chat_window');
  assert.match(win, /returns table \(write_until timestamptz, read_until timestamptz\)/);
  assert.match(win, /w\.t \+ interval '30 days'/);
  const fallback = win.match(/'(\d{4}-\d{2}-\d{2} [\d:]+\+\d{2})'::timestamptz/)[1];
  assert.ok(read('20261213090000_vorab_zugang.sql').includes(`'${fallback}'`), 'Rückfall = Startzeit aus vorab_zugang');

  const member = fn('nexora_tester_chat_member');
  assert.match(member, /now\(\) < \(select w\.read_until/);
  assert.match(member, /public\.nexora_tester_chat_admin\(p_user\)\s+or \(public\.nexora_is_tester\(p_user\)/);
  assert.match(member, /auth\.uid\(\) is null or auth\.uid\(\) = p_user/, 'aus der App nur für sich selbst');
  const write = fn('nexora_tester_chat_can_write');
  assert.match(write, /now\(\) < \(select w\.write_until/);
  assert.match(write, /s\.banned or s\.muted_until > now\(\)/);
});

test('Tester-Chat-Skript: Regeln (RLS), Tempo, Absender', () => {
  assert.match(code, /create policy "tester_messages_select" on public\.tester_messages\s+for select to authenticated\s+using \(\(select public\.nexora_tester_chat_member\(\(select auth\.uid\(\)\)\)\)\);/);
  assert.match(code, /create policy "tester_messages_insert" on public\.tester_messages\s+for insert to authenticated\s+with check \(sender_id = \(select auth\.uid\(\)\) and \(select public\.nexora_tester_chat_can_write\(\(select auth\.uid\(\)\)\)\)\);/);
  // in den Regeln benutzte Funktionen müssen für authenticated ausführbar sein
  for (const f of ['nexora_tester_chat_member\\(uuid\\)', 'nexora_tester_chat_can_write\\(uuid\\)', 'nexora_tester_chat_window\\(\\)'])
    assert.match(code, new RegExp(`grant execute on function public\\.${f} to authenticated;`), f);
  const before = fn('nexora_tester_message_before');
  assert.match(before, /if uid is not null then new\.sender_id := uid; end if;/);
  assert.match(before, /new\.created_at := now\(\);/);
  // Tempo: Zähler in tester_chat_state (feste Minute), nicht die gespeicherten Nachrichten – Löschen setzt nichts zurück
  assert.doesNotMatch(before, /from public\.tester_messages m\s+where m\.sender_id/, 'nicht an den Nachrichten zählen');
  assert.match(before, /insert into public\.tester_chat_state as s \(user_id, send_window_at, send_count\)\s+values \(new\.sender_id, now\(\), 1\)\s+on conflict \(user_id\) do update/);
  assert.match(before, /set send_count = case when s\.send_window_at > now\(\) - interval '60 seconds' then s\.send_count \+ 1 else 1 end/);
  assert.match(before, /send_window_at = case when s\.send_window_at > now\(\) - interval '60 seconds' then s\.send_window_at else now\(\) end/);
  assert.match(before, /returning s\.send_count into n;\s+if n > 8 then\s+raise exception 'too_fast' using errcode = 'PT429';/);
  assert.match(before, /security definer/, 'schreibt tester_chat_state (für die App gesperrt)');
  assert.match(before, /new\.reply_to := null;/);
  const state = code.match(/create table if not exists public\.tester_chat_state \(([\s\S]*?)\n\);/)[1];
  assert.match(state, /send_window_at timestamptz,/);
  assert.match(state, /send_count integer not null default 0,/);
  assert.match(code, /alter table public\.tester_chat_state add column if not exists send_window_at timestamptz;/);
  assert.match(code, /alter table public\.tester_chat_state add column if not exists send_count integer not null default 0;/);
  assert.match(code, /create trigger tester_messages_before\s+before insert on public\.tester_messages/);
});

test('Tester-Chat-Skript: Funktionen für die App (Vertrag mit dem Tester-Chat in der App)', () => {
  for (const [name, args] of APP_RPCS) {
    assert.match(fn(name), /security definer/, name);
    assert.match(code, new RegExp(`revoke all on function public\\.${name}\\(${args}\\) from public, anon;`), name);
    assert.match(code, new RegExp(`grant execute on function public\\.${name}\\(${args}\\) to authenticated;`), name);
  }
  for (const [name, args] of INTERNAL) {
    assert.match(code, new RegExp(`revoke all on function public\\.${name}\\(${args}\\) from public, anon, authenticated;`), name);
    assert.doesNotMatch(code, new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to [^;]*authenticated`), name);
  }
  const state = fn('tester_chat_state');
  assert.match(state, /returns jsonb/);
  for (const k of ['member', 'admin', 'can_write', 'muted_until', 'banned', 'unread', 'last_at', 'write_until', 'read_until'])
    assert.equal((state.match(new RegExp(`'${k}', `, 'g')) ?? []).length, 2, `Schlüssel ${k} (drin und nicht drin)`);
  assert.match(state, /limit 99/);
  const people = fn('tester_chat_people');
  assert.match(people, /tester_chat_people\(p_ids uuid\[\]\)\s+returns table \(id uuid, name text, admin boolean\)/);
  assert.match(people, /public\.nexora_tester_chat_member\(auth\.uid\(\)\)/);
  assert.match(people, /m\.sender_id = i\.id/);
  assert.match(fn('tester_chat_delete'), /tester_chat_delete\(p_id uuid\)\s+returns boolean/);
  const mod = fn('tester_chat_moderate');
  assert.match(mod, /p_user uuid, p_action text, p_minutes integer default 1440/);
  assert.match(mod, /p_action not in \('mute', 'unmute', 'ban', 'unban'\)/);
  assert.match(mod, /p_minutes not between 1 and 43200/);
  assert.match(mod, /'admin_protected'/);
  assert.match(mod, /'not_chat_admin' using errcode = 'PT403'/);
  // entfernt (ban) → noch nicht verschickte Tester-Mitteilungen zu seinen Nachrichten weg
  assert.match(mod, /if p_action = 'ban' then\s+delete from public\.push_outbox o where o\.kind = 'tester' and o\.sender_id = p_user and o\.sent_at is null;/);
});

test('Tester-Chat-Skript: Namen ohne E-Mail, Push, Live, Aufräumen', () => {
  const name = fn('nexora_tester_chat_name');
  assert.match(name, /x\.display_name from public\.profiles x/);
  assert.match(name, /strpos\(w, '@'\) = 0/, 'Wörter mit @ fallen weg');
  assert.match(name, /return 'Tester'/);
  assert.match(name, /left\(v_words\[1\], 26\) \|\| ' ' \|\| v_initial \|\| '\.'/);
  for (const s of [/email/, /business_name/, /company/]) assert.doesNotMatch(name, s);
  assert.doesNotMatch(fn('tester_chat_people'), /email/);

  const push = fn('nexora_tester_message_push');
  assert.match(push, /x\.u <> new\.sender_id/);
  assert.match(push, /limit 2000/);
  assert.match(push, /'tester', 'Tester-Chat',\s+public\.nexora_tester_chat_name\(new\.sender_id\) \|\| ': ' \|\| new\.body,\s+'LUNAXORA', 'Neue Nachricht im Tester-Chat',\s+jsonb_build_object\('kind', 'tester', 'chat', 'tester'\),\s+'tester',\s+new\.id, new\.sender_id\)/,
    '(c5) Nachricht + Absender in die Warteschlange');
  assert.match(push, /exception when others then/);
  assert.match(code, /create trigger tester_messages_push\s+after insert on public\.tester_messages/);
  // Nachricht gelöscht → ihre Mitteilungen weg (Funktion aus dem Push-Skript, je Befehl einmal)
  assert.match(code, /create trigger tester_messages_push_forget\s+after delete on public\.tester_messages\s+referencing old table as gone\s+for each statement execute function public\.nexora_push_forget_source\(\);/);

  assert.match(code, /pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tester_messages'[\s\S]*alter publication supabase_realtime add table public\.tester_messages;/);
  const clean = fn('nexora_tester_chat_cleanup');
  assert.match(clean, /if now\(\) < \(select w\.read_until from public\.nexora_tester_chat_window\(\) w\) then return 0; end if;/);
  assert.match(clean, /delete from public\.tester_messages where true;/);
  assert.match(clean, /delete from public\.tester_chat_state where true;/);
  assert.match(code, /cron\.schedule\('lunaxora-tester-chat', '30 3 \* \* \*', 'select public\.nexora_tester_chat_cleanup\(\)'\)/);
  assert.match(code, /exception when others then\s+raise notice 'pg_cron fehlt/);
});

test('Tester-Chat: Admin-Snippet (nie das Apple-Demo-Konto) und Luna bleibt draußen', () => {
  const snippet = readFileSync(new URL('supabase/website/tester-chat-admins.sql', ROOT), 'utf8');
  const insert = (s) => s.match(/insert into public\.tester_chat_admins \(user_id\)[\s\S]*?on conflict do nothing;/)[0].replace(/\s+/g, ' ');
  assert.match(snippet, /lower\('HIER-TOMS-EMAIL'\), lower\('HIER-PASCALS-EMAIL'\)/);
  assert.match(snippet, /and lower\(email\) <> 'kontakt@lunaxora\.de'/);
  assert.match(snippet, /from public\.tester_chat_admins a\s+join auth\.users u on u\.id = a\.user_id/, 'zeigt, wer Admin ist');
  // derselbe Block steht als Kommentar am Ende der Migration
  const block = sql.slice(sql.lastIndexOf('-- insert into public.tester_chat_admins')).replace(/^-- ?/gm, '');
  assert.equal(insert(block), insert(snippet));
  assert.doesNotMatch(code, /insert into public\.tester_chat_admins[^;]*kontakt@lunaxora\.de'\)/);
  assert.doesNotMatch(code, /insert into public\.tester_chat_admins[^;]*in \([^)]*kontakt@/);

  // Luna (Assistent) liest und schreibt den Tester-Chat nicht
  const files = (dir) => {
    const url = new URL(dir, ROOT);
    if (!existsSync(url)) return [];
    return readdirSync(url).flatMap((f) => (statSync(new URL(f, url)).isDirectory() ? files(`${dir}${f}/`) : [`${dir}${f}`]));
  };
  for (const f of [...files('src/features/assistant/'), ...files('supabase/functions/assistant/')].filter((f) => /\.(ts|tsx)$/.test(f)))
    assert.doesNotMatch(readFileSync(new URL(f, ROOT), 'utf8'), /tester_messages|tester_chat/, f);
});
