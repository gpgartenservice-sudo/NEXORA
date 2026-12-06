// Unit-Tests: Skript für echte Push-Mitteilungen (20261219090000_push_mitteilungen.sql), ohne Datenbank –
// prüft den SQL-Text. Ausprobiert gegen eine echte Datenbank (PGlite, alle Migrationen, zweimal ausgeführt) wurde
// es beim Bauen und bei den Nachbesserungen (Gerät + verified, Abmelden, Apple-Token, Bremse, source_id).
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const MIG = new URL('../../supabase/migrations/', import.meta.url);
const read = (f) => readFileSync(new URL(f, MIG), 'utf8');
const FILE = '20261219090000_push_mitteilungen.sql';
const sql = read(FILE);
// ohne Kommentare (Texte im Kopf erwähnen z. B. exp.host)
const code = sql.replace(/--.*$/gm, '');
const fn = (name) => {
  const m = code.match(new RegExp(`create or replace function public\\.${name}\\(([\\s\\S]*?)\\n\\$\\$;`));
  assert.ok(m, `Funktion ${name} fehlt`);
  return m[0];
};
const SERVICE_ONLY = [
  ['nexora_push_enqueue', 'uuid\\[\\], text, text, text, text, text, jsonb, text, uuid, uuid'],
  ['push_provider_token_put', 'text, text, timestamptz'],
  ['push_claim', 'integer'],
  ['push_done', 'bigint\\[\\]'],
  ['nexora_push_kick', ''],
  ['nexora_push_cron', ''],
];

test('Push-Skript: Reihenfolge, Transaktion, Voraussetzungen', () => {
  const files = readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(files.includes(FILE));
  assert.ok(files.indexOf(FILE) > files.indexOf('20261218090000_tester_mac.sql'), 'nach allen bisherigen Skripten');
  assert.ok(files.indexOf(FILE) < files.indexOf('20261220090000_tester_chat.sql'), 'vor dem Tester-Chat');
  assert.match(code, /^begin;$/m);
  assert.match(code, /^commit;$/m);
  assert.match(code, /notify pgrst, 'reload schema';\s*$/);
  assert.match(code, /to_regclass\('public\.push_tokens'\) is null/);
  assert.match(code, /to_regclass\('public\.team_messages'\) is null/);
  assert.match(code, /to_regclass\('public\.account_devices'\) is null/);
  assert.match(sql, /Verify JWT AUS/);
  assert.match(sql, /Abschnitt 31/);
});

test('Push-Skript: Geräte-Spalten und push_register_device (Vertrag mit der App)', () => {
  for (const [col, def] of [
    ['provider', "text not null default 'expo'"],
    ['apns_env', 'text'],
    ['notify_team', 'boolean not null default true'],
    ['notify_tester', 'boolean not null default true'],
    ['notify_offers', 'boolean not null default true'],
    ['preview', 'boolean not null default true'],
    // (c2) Geräte-Kennung der App und „zuletzt zugestellt“
    ['device_id', 'text'],
    ['last_ok_at', 'timestamptz'],
  ])
    assert.match(code, new RegExp(`alter table public\\.push_tokens add column if not exists ${col} ${def};`), col);
  assert.match(code, /check \(device_id is null or char_length\(device_id\) between 8 and 80\)/, 'gleiche Grenzen wie account_devices');
  assert.match(code, /create index if not exists push_tokens_device_idx on public\.push_tokens \(user_id, device_id\) where device_id is not null;/);
  // Funktion „push“ (service_role): ausdrücklich lesen/ändern/löschen, die App nichts
  assert.match(code, /revoke all on public\.push_tokens from public, anon, authenticated;/);
  assert.match(code, /grant select, update, delete on public\.push_tokens to service_role;/);
  assert.doesNotMatch(code, /grant [^;]* on public\.push_tokens to [^;]*(anon|authenticated)/);
  assert.match(code, /drop constraint if exists push_tokens_provider_check;[\s\S]*check \(provider in \('expo', 'apns', 'fcm'\)\)/);
  assert.match(code, /drop constraint if exists push_tokens_apns_env_check;[\s\S]*check \(apns_env in \('production', 'sandbox'\)\)/);

  // genau diese Parameter ruft die App per rpc auf (c1: p_device als letzter, Antwort jsonb { verified })
  const reg = fn('push_register_device');
  const params = reg.match(/push_register_device\(([\s\S]*?)\n\)/)[1].split(',').map((x) => x.trim().split(' ').slice(0, 2).join(' '));
  assert.deepEqual(params, ['p_token text', 'p_provider text', 'p_platform text', 'p_team boolean', 'p_tester boolean', 'p_offers boolean',
    'p_preview boolean', 'p_device text']);
  assert.match(reg, /p_device text default null\n\)\nreturns jsonb/);
  assert.match(code, /drop function if exists public\.push_register_device\(text, text, text, boolean, boolean, boolean, boolean\);\s+create or replace function public\.push_register_device\(/,
    'alte Fassung (returns void) zuerst weg');
  assert.match(reg, /return jsonb_build_object\('verified', coalesce\(v_ok > now\(\) - interval '30 days', false\)\);/);
  assert.match(reg, /returning t\.last_ok_at into v_ok;/);
  // Kontowechsel: last_ok_at zurück (nur gleiches Konto behält es); Kennung nie über einen Kontowechsel hinweg
  assert.match(reg, /last_ok_at = case when t\.user_id = excluded\.user_id and t\.provider = excluded\.provider then t\.last_ok_at end/);
  assert.match(reg, /device_id = coalesce\(excluded\.device_id, case when t\.user_id = excluded\.user_id then t\.device_id end\)/);
  assert.match(reg, /char_length\(v_device\) not between 8 and 80/);
  // kein Löschen nach Geräte-Kennung (die kann per Backup auf ein zweites Handy wandern)
  assert.doesNotMatch(reg, /d\.device_id = v_device and d\.token <> p_token/);
  assert.match(reg, /security definer/);
  assert.match(reg, /auth\.uid\(\)/);
  assert.match(reg, /not between 10 and 300/);
  assert.match(reg, /p_provider = 'apns' and p_platform = 'ios'/);
  assert.match(reg, /p_provider = 'fcm' and p_platform = 'android'/);
  assert.match(reg, /on conflict \(token\) do update/);
  assert.match(reg, /user_id = excluded\.user_id/, 'Gerät wechselt das Konto');
  const sig = 'public\\.push_register_device\\(text, text, text, boolean, boolean, boolean, boolean, text\\)';
  assert.match(code, new RegExp(`revoke all on function ${sig} from public, anon;`));
  assert.match(code, new RegExp(`grant execute on function ${sig} to authenticated;`));
  // alte Wege bleiben unangetastet
  assert.doesNotMatch(code, /function public\.push_register\(/);
  assert.doesNotMatch(code, /function public\.push_unregister\(/);
});

test('Push-Skript: Warteschlange nur für Datenbank und Funktion „push“', () => {
  const table = code.match(/create table if not exists public\.push_outbox \(([\s\S]*?)\n\);/)[1];
  for (const col of ['id bigserial primary key', 'user_id uuid not null references auth.users (id) on delete cascade', 'data jsonb not null default',
    'thread text', 'source_id uuid', 'sender_id uuid', 'claimed_at timestamptz', 'attempts integer not null default 0', 'sent_at timestamptz'])
    assert.ok(table.includes(col), col);
  // (c5) auch für eine schon angelegte Warteschlange
  assert.match(code, /alter table public\.push_outbox add column if not exists source_id uuid;/);
  assert.match(code, /alter table public\.push_outbox add column if not exists sender_id uuid;/);
  assert.match(code, /create index if not exists push_outbox_source_idx on public\.push_outbox \(source_id\) where source_id is not null;/);
  assert.match(table, /kind text not null check \(kind in \('team', 'tester', 'offer'\)\)/);
  assert.match(table, /title text not null check \(char_length\(title\) <= 120\)/);
  assert.match(table, /body text not null check \(char_length\(body\) <= 240\)/);
  assert.match(table, /title_private text not null check \(char_length\(title_private\) <= 120\)/);
  assert.match(table, /body_private text not null check \(char_length\(body_private\) <= 240\)/);
  assert.match(code, /alter table public\.push_outbox enable row level security;/);
  assert.match(code, /revoke all on public\.push_outbox from public, anon, authenticated;/);
  assert.doesNotMatch(code, /grant [^;]* on public\.push_outbox to [^;]*(anon|authenticated)/);

  for (const [name, args] of SERVICE_ONLY) {
    assert.match(fn(name), /security definer/, name);
    assert.match(code, new RegExp(`revoke all on function public\\.${name}\\(${args}\\) from public, anon, authenticated;`), name);
    assert.match(code, new RegExp(`grant execute on function public\\.${name}\\(${args}\\) to service_role;`), name);
    assert.doesNotMatch(code, new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to [^;]*(anon|authenticated)`), name);
  }
});

test('Push-Skript: Apple-Token für alle Instanzen gemeinsam (push_provider_cache)', () => {
  const table = code.match(/create table if not exists public\.push_provider_cache \(([\s\S]*?)\n\);/)[1];
  assert.match(table, /provider text primary key/);
  assert.match(table, /token text not null/);
  assert.match(table, /issued_at timestamptz not null/);
  assert.match(code, /alter table public\.push_provider_cache enable row level security;/);
  assert.match(code, /revoke all on public\.push_provider_cache from public, anon, authenticated;/);
  assert.match(code, /grant select, insert, update, delete on public\.push_provider_cache to service_role;/);
  assert.doesNotMatch(code, /grant [^;]* on public\.push_provider_cache to [^;]*(anon|authenticated)/);
  const put = fn('push_provider_token_put');
  assert.match(put, /returns table \(token text, issued_at timestamptz\)/);
  // nur ersetzen, wenn das gespeicherte älter als 50 Minuten ist – zwei Instanzen nehmen so dasselbe
  assert.match(put, /on conflict \(provider\) do update\s+set token = excluded\.token, issued_at = excluded\.issued_at\s+where push_provider_cache\.issued_at < now\(\) - interval '50 minutes';/);
  assert.match(put, /return query select c\.token, c\.issued_at from public\.push_provider_cache c where c\.provider = p_provider;/);
  assert.match(put, /least\(coalesce\(p_issued_at, now\(\)\), now\(\)\)/);
  // die Funktion „push“ (logic.ts) liest denselben Schlüssel und dieselbe Gültigkeit
  const logic = readFileSync(new URL('../../supabase/functions/push/logic.ts', import.meta.url), 'utf8');
  assert.match(logic, /push_provider_token_put/);
  assert.match(logic, /push_provider_cache\?/);
  assert.match(logic, /TOKEN_TTL_MS = 50 \* 60_000/);
});

test('Push-Skript: einreihen, wecken, holen, abhaken', () => {
  const enq = fn('nexora_push_enqueue');
  assert.match(code, /drop function if exists public\.nexora_push_enqueue\(uuid\[\], text, text, text, text, text, jsonb, text\);/, 'alte Fassung weg (sonst mehrdeutig)');
  assert.match(enq, /p_thread text default null,\s+p_source uuid default null,\s+p_sender uuid default null\s+\)/, '(c5) p_source, p_sender am Ende');
  assert.match(enq, /data, thread, source_id, sender_id\)/);
  assert.match(enq, /p_source,\s+p_sender\s+from/);
  assert.match(enq, /t\.provider in \('apns', 'fcm'\)/, 'nur echte Geräte, keine alten Expo-Kennzeichen');
  assert.match(enq, /when 'team' then t\.notify_team\s+when 'tester' then t\.notify_tester\s+else t\.notify_offers/);
  assert.match(enq, /select distinct t\.user_id/);
  assert.match(enq, /nexora_push_cut\(p_body, 200\)/);
  assert.match(enq, /if v_count > 0 then perform public\.nexora_push_kick\(\)/);
  assert.match(fn('nexora_push_cut'), /left\(t, p_max\) \|\| '…'/);

  const kick = fn('nexora_push_kick');
  assert.match(kick, /url := 'https:\/\/txifgiuxecaphmaucmdf\.supabase\.co\/functions\/v1\/push'/, 'App-Projekt, nicht Warteliste');
  assert.doesNotMatch(code, /foqjsghohiykixqtruwq/);
  assert.match(kick, /exception when others then/, 'pg_net-Fehler halten nichts auf');

  const claim = fn('push_claim');
  assert.match(claim, /returns setof public\.push_outbox/);
  assert.match(claim, /p_limit integer default 200/);
  assert.match(claim, /o\.sent_at is null/);
  assert.match(claim, /o\.attempts < 5/);
  assert.match(claim, /o\.claimed_at < now\(\) - interval '2 minutes'/);
  assert.match(claim, /order by o\.created_at, o\.id/);
  assert.match(claim, /for update skip locked/);
  assert.match(claim, /set claimed_at = now\(\), attempts = o\.attempts \+ 1/);
  assert.match(fn('push_done'), /set sent_at = now\(\)/);

  const cron = fn('nexora_push_cron');
  assert.match(cron, /sent_at < now\(\) - interval '1 day'/);
  assert.match(cron, /created_at < now\(\) - interval '2 days'/);
  assert.match(code, /cron\.schedule\('lunaxora-push', '\* \* \* \* \*', 'select public\.nexora_push_cron\(\)'\)/);
  assert.match(code, /exception when others then\s+raise notice 'pg_cron fehlt/);
});

test('Push-Skript: Team-Chat – Empfänger und Texte wie in der App', () => {
  const t = fn('nexora_team_message_push');
  // Chat-Namen aus der App (CHAT_LABEL in team-hub-provider.tsx)
  const hub = readFileSync(new URL('../../src/features/team/team-hub-provider.tsx', import.meta.url), 'utf8');
  const label = hub.match(/CHAT_LABEL = \{ alle: '([^']+)', leitung: '([^']+)' \}/);
  assert.ok(label, 'CHAT_LABEL in team-hub-provider.tsx');
  assert.ok(t.includes(`case new.channel when 'alle' then '${label[1]}' else '${label[2]}' end`), 'gleiche Chat-Namen wie die App');
  assert.match(t, /v_sender \|\| ': ' \|\| v_text/, 'Gruppe: „Name: Text“');
  assert.match(t, /'Jemand'/, 'ohne Namen: Jemand (nie E-Mail)');
  assert.doesNotMatch(t, /email/);
  assert.match(t, /'LUNAXORA', 'Neue Nachricht im Team-Chat'/);
  // nie an den Absender; Leitung = Inhaber + Mitgründer (Rollen wie im neuesten Rollen-Check)
  assert.match(t, /x\.u <> new\.sender_id/);
  assert.match(t, /new\.recipient_id <> new\.sender_id/);
  assert.match(t, /new\.channel = 'alle' or m\.role = 'mitgruender'/);
  const roleChecks = readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort()
    .flatMap((f) => [...read(f).matchAll(/add constraint team_members_role_check\s+check \(role in \(([^)]*)\)\)/g)].map((m) => m[1]));
  assert.ok(roleChecks.at(-1).includes("'mitgruender'"), 'Rolle mitgruender gibt es noch');
  // (c5) Nachricht + Absender in die Warteschlange (beide Aufrufe)
  assert.equal((t.match(/new\.id, new\.sender_id\);/g) ?? []).length, 2);
  // Bremse: mehr als 20 in 60 s → keine Mitteilungen, Nachricht bleibt (return null im Trigger danach)
  assert.match(t, /m\.sender_id = new\.sender_id and m\.created_at > now\(\) - interval '60 seconds'\s+limit 21\) x\) > 20 then\s+return null;/);
  assert.match(code, /create index if not exists team_messages_sender_idx on public\.team_messages \(sender_id, created_at desc\);/);
  // Zeit aus der App = jetzt (sonst ließe sich die Bremse mit alter Zeit umgehen)
  assert.match(fn('nexora_team_message_time'), /if auth\.uid\(\) is not null then new\.created_at := now\(\); end if;/);
  assert.match(code, /create trigger team_messages_time\s+before insert on public\.team_messages\s+for each row execute function public\.nexora_team_message_time\(\);/);
  // Nachricht gelöscht → ihre Mitteilungen weg (je Befehl einmal)
  assert.match(fn('nexora_push_forget_source'), /delete from public\.push_outbox o using gone g where o\.source_id = g\.id;/);
  assert.match(code, /create trigger team_messages_push_forget\s+after delete on public\.team_messages\s+referencing old table as gone\s+for each statement execute function public\.nexora_push_forget_source\(\);/);
  assert.match(code, /revoke all on function public\.nexora_push_forget_source\(\) from public, anon, authenticated;/);
  // Daten für die App: Chat-Schlüssel aus Sicht des Empfängers
  assert.match(t, /'chat', 'direkt:' \|\| new\.sender_id::text/);
  assert.match(t, /'kind', 'team'/);
  assert.match(t, /'company', new\.company_id::text/);
  assert.match(t, /'team:' \|\| new\.company_id::text \|\| ':' \|\| new\.channel/);
  assert.match(t, /exception when others then/, 'Push-Fehler halten die Nachricht nie auf');
  assert.match(code, /create trigger team_messages_push\s+after insert on public\.team_messages\s+for each row execute function public\.nexora_team_message_push\(\);/);
});

test('Push-Skript: Angebote – gleiche Texte wie vorher, aber ohne Expo', () => {
  const t = fn('nexora_offer_reply_push');
  const before = read('20261203090000_widerruf_online.sql').match(/create or replace function public\.nexora_offer_reply_push\(\)[\s\S]*?\n\$\$;/)[0];
  const texts = before.match(/'Dein Kunde[^']*'/g);
  assert.equal(texts.length, 3);
  for (const s of texts) assert.ok(t.includes(s), `Text wie vorher: ${s}`);
  for (const s of ["' widerrufen'", "' angenommen'", "' abgelehnt'", "'Angebot ' || new.number"]) {
    assert.ok(before.includes(s), s);
    assert.ok(t.includes(s), s);
  }
  // gleiche Empfänger: Inhaber der Firma + Team der Firma
  assert.match(t, /c\.owner_id as u from public\.companies c where c\.id = new\.user_id/);
  assert.match(t, /m\.member_id from public\.team_members m where m\.company_id = new\.user_id/);
  assert.match(t, /nexora_push_enqueue\(\s*v_users, 'offer'/);
  // (c4) company = Firma des Angebots (documents.user_id = Firma, wie bei den Empfängern oben)
  assert.match(t, /jsonb_build_object\('kind', 'offer', 'document_id', new\.id::text, 'order_id', new\.order_id::text,\s+'company', new\.user_id::text\)/);
  assert.doesNotMatch(code, /exp\.host/);
  assert.doesNotMatch(t, /net\.http_post/);
  assert.match(code, /create trigger offer_reply_push\s+after update of accepted_at, declined_at, withdrawn_at on public\.documents/);
});

test('Push-Skript: Gerät abgemeldet → sein Push-Kennzeichen weg (account_devices)', () => {
  // echte Spaltennamen: account_devices (user_id, device_id) – dieselbe Kennung wie push_tokens.device_id
  assert.match(read('20261120090000_feinschliff.sql'), /create table if not exists public\.account_devices \(\s+user_id uuid[^,]*,\s+device_id text not null/);
  for (const f of ['20261210090000_geraet_abmelden.sql']) {
    const g = read(f);
    assert.match(g, /delete from public\.account_devices where user_id = uid and device_id = p_device;/, `${f}: device_release`);
    assert.match(g, /delete from public\.account_devices where user_id = uid and device_id = d\.device_id;/, `${f}: device_sign_out_other`);
    // device_claim löscht und schreibt dasselbe Gerät neu, wenn es die Art wechselt → Prüfung erst am Ende
    assert.match(g, /delete from public\.account_devices where user_id = uid and device_id = p_device and kind <> k;/, `${f}: device_claim`);
  }
  const gone = fn('nexora_push_device_gone');
  assert.match(gone, /security definer/);
  assert.match(gone, /if exists \(select 1 from public\.account_devices d where d\.user_id = old\.user_id and d\.device_id = old\.device_id\) then\s+return null;/);
  assert.match(gone, /delete from public\.push_tokens t where t\.user_id = old\.user_id and t\.device_id = old\.device_id;/);
  assert.match(code, /drop trigger if exists account_devices_push_gone on public\.account_devices;\s+create constraint trigger account_devices_push_gone\s+after delete on public\.account_devices\s+deferrable initially deferred\s+for each row execute function public\.nexora_push_device_gone\(\);/);
  assert.match(code, /revoke all on function public\.nexora_push_device_gone\(\) from public, anon, authenticated;/);
  // die App schickt dieselbe Kennung (deviceId) an account_devices
  const dev = readFileSync(new URL('../../src/lib/device.ts', import.meta.url), 'utf8');
  assert.match(dev, /rpc\('device_release', \{ p_device: await deviceId\(\) \}\)/);
});
