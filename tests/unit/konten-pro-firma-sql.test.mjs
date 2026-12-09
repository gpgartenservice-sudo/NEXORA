// Unit-Tests: Skript „Konten pro Firma“ (20261222090000_konten_pro_firma.sql), ohne Datenbank – prüft den SQL-Text.
// TikTok/Instagram (social_accounts, social_account_stats, social_videos) und Google Ads (ads_accounts,
// ads_campaigns, ads_campaign_stats) gehören ab jetzt der Firma (user_id = companies.id), Team-Recht „social“.
// Ausprobiert gegen eine echte Datenbank (PGlite, alle Migrationen, neues Skript zweimal ausgeführt) wurde es
// beim Bauen: alte Zeilen in der ersten Firma, weitere Firma, Rechte ansehen/bearbeiten/aus, Ideen derselben
// Firma, Löschen mit Firma und Konto, social_account_shared / ads_account_shared.
// Start: npm run test:unit
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const MIG = new URL('../../supabase/migrations/', import.meta.url);
const read = (f) => readFileSync(new URL(f, MIG), 'utf8');
const FILE = '20261222090000_konten_pro_firma.sql';
const sql = read(FILE);
// ohne Kommentare (der Kopf erklärt z. B. auth.uid() und die alten Regeln)
const code = sql.replace(/--.*$/gm, '');
const fn = (name) => {
  const m = code.match(new RegExp(`create or replace function public\\.${name}\\(([\\s\\S]*?)\\n\\$\\$;`));
  assert.ok(m, `Funktion ${name} fehlt`);
  return m[0];
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SOCIAL = ['social_accounts', 'social_account_stats', 'social_videos'];
const ADS = ['ads_accounts', 'ads_campaigns', 'ads_campaign_stats'];
const TABLES = [...SOCIAL, ...ADS];
const CHILD = { social_account_stats: 'social_accounts', social_videos: 'social_accounts', ads_campaigns: 'ads_accounts', ads_campaign_stats: 'ads_accounts' };
const WS = '(select public.nexora_workspace())';

// eine Regel aus dem Skript: create policy "<name>" on public.<t> … ;
const policy = (name, t) => {
  const m = code.match(new RegExp(`create policy "${name}" on public\\.${t}\\s+([\\s\\S]*?);\\n`));
  assert.ok(m, `Regel ${name} fehlt`);
  return m[1].replace(/\s+/g, ' ');
};

test('Konten pro Firma: Reihenfolge, Transaktion, Voraussetzungen', () => {
  const files = readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(files.includes(FILE));
  assert.ok(files.indexOf(FILE) > files.indexOf('20261221090000_missbrauch.sql'));
  assert.match(code, /^begin;$/m);
  assert.match(code, /^commit;$/m);
  assert.match(code, /^commit;\s+notify pgrst, 'reload schema';\s*$/m);
  assert.match(code, /to_regclass\('public\.companies'\) is null or to_regprocedure\('public\.nexora_workspace\(\)'\) is null/);
  assert.match(code, /to_regprocedure\('public\.nexora_may\(text, text\)'\) is null or to_regprocedure\('public\.nexora_guard_write\(\)'\) is null/);
  for (const t of TABLES) assert.match(code, new RegExp(`to_regclass\\('public\\.${t}'\\) is null`), t);
  // Tom: SQL-Editor des App-Projekts, darf mehrfach laufen; Funktionen vorher einspielen
  assert.match(sql, /App-Projekt/);
  assert.match(sql, /Darf mehrfach laufen/);
  assert.match(sql, /ZUERST die Funktionen "social", "ads" und "account" neu einspielen/);
});

test('Konten pro Firma: Firma für jede user_id, Fremdschlüssel -> companies, Default = offene Firma', () => {
  // Sicherheitsnetz wie in mehrere_firmen.sql (erste Firma = Konto-ID)
  const backfill = code.match(/insert into public\.companies \(id, owner_id\)\nselect u\.id, u\.id from auth\.users u\n([\s\S]*?)on conflict \(id\) do nothing;/);
  assert.ok(backfill, 'Backfill fehlt');
  for (const t of TABLES) assert.ok(backfill[1].includes(`exists (select 1 from public.${t} t where t.user_id = u.id)`), t);
  assert.match(read('20261127090000_mehrere_firmen.sql'), /insert into public\.companies \(id, owner_id\)\nselect id, id from auth\.users\non conflict \(id\) do nothing;/);

  const loop = code.slice(code.indexOf('do $$'), code.indexOf('$$;', code.indexOf('do $$')));
  for (const t of TABLES) assert.ok(loop.includes(`'${t}'`), t);
  assert.match(loop, /c\.confrelid = 'auth\.users'::regclass and a\.attname = 'user_id'/);
  assert.match(loop, /execute format\('alter table public\.%I drop constraint %I', t, r\.conname\);/);
  assert.match(loop, /conname = t \|\| '_company_fkey'\) then/);
  assert.match(loop, /foreign key \(user_id\) references public\.companies \(id\) on delete cascade',\s+t, t \|\| '_company_fkey'\);/);
  assert.match(loop, /alter column user_id set default public\.nexora_workspace\(\)', t\);/);
  // nichts wird verschoben oder gelöscht, Rechte bleiben
  assert.doesNotMatch(code, /\b(update|delete from|truncate)\s+public\.(social|ads)_/);
  assert.doesNotMatch(code, /drop table/);
  assert.doesNotMatch(code, /\b(grant|revoke)\b[^;]*\bon (table )?public\.(social|ads)_/);
  // Uniques bleiben (je Firma ein TikTok, ein Instagram, ein Google Ads)
  assert.doesNotMatch(code, /drop constraint[^;]*(platform|provider)_key/);
});

test('Konten pro Firma: alle 24 alten Regeln (auth.uid()) fallen weg', () => {
  const old = [
    ...read('20261108090000_social_accounts.sql').matchAll(/create policy "(\w+)" on public\.(\w+)/g),
    ...read('20261215090000_werbung_google_ads.sql').matchAll(/create policy "(\w+)" on public\.(\w+)/g),
  ].map((m) => [m[1], m[2]]);
  assert.equal(old.length, 24);
  for (const [name, t] of old) {
    assert.ok(TABLES.includes(t), t);
    assert.match(code, new RegExp(`drop policy if exists "${name}" on public\\.${t};`), name);
    assert.doesNotMatch(code, new RegExp(`create policy "${name}"`), name);
  }
  // Sicherheitsnetz: auch sonstige (von Hand angelegte) Regeln auf den 6 Tabellen fallen weg – vor den neuen
  const net = code.indexOf('from pg_policies');
  assert.ok(net > 0, 'Schleife über pg_policies fehlt');
  const loop = code.slice(net, code.indexOf('end $$;', net));
  for (const t of TABLES) assert.ok(loop.includes(`'${t}'`), t);
  assert.match(loop, /policyname not like '%\\_company'/);
  assert.match(loop, /execute format\('drop policy %I on public\.%I', r\.policyname, r\.tablename\)/);
  assert.ok(net < code.indexOf('create policy "social_accounts_select_company"'), 'Sicherheitsnetz muss vor den neuen Regeln stehen');
});

test('Konten pro Firma: neue Regeln – nur die offene Firma, Lesen mit Recht social', () => {
  const created = [...code.matchAll(/create policy "(\w+)" on public\.(\w+)/g)];
  assert.equal(created.length, 24);
  for (const t of TABLES) {
    for (const cmd of ['select', 'insert', 'update', 'delete']) {
      const name = `${t}_${cmd}_company`;
      assert.equal(created.filter((m) => m[1] === name && m[2] === t).length, 1, name);
      assert.match(code, new RegExp(`drop policy if exists "${name}" on public\\.${t};\\ncreate policy "${name}"`), `${name}: erst drop if exists`);
      const body = policy(name, t);
      assert.ok(body.startsWith(`for ${cmd} to authenticated `), `${name}: ${body}`);
      // user_id = Firma steht in JEDER Regel (nexora_may_in sagt für Fremde ja)
      assert.ok(body.includes(`user_id = ${WS}`), `${name}: ${body}`);
      assert.doesNotMatch(body, /auth\.uid\(\)/, name);
      if (cmd === 'select') assert.equal(body, `for select to authenticated using (user_id = ${WS} and (select public.nexora_may('social', 'read')))`);
      if (cmd === 'delete') assert.equal(body, `for delete to authenticated using (user_id = ${WS})`);
      if (cmd === 'update') assert.ok(body.startsWith(`for update to authenticated using (user_id = ${WS}) with check (`), name);
      if (cmd === 'insert') assert.ok(body.startsWith('for insert to authenticated with check ('), name);
      // Verlauf/Videos/Kampagnen/Zahlen nur zu Konten derselben Firma
      if (CHILD[t] && (cmd === 'insert' || cmd === 'update'))
        assert.ok(body.includes(`and exists (select 1 from public.${CHILD[t]} a where a.id = account_id and a.user_id = ${WS})`), name);
      if (!CHILD[t] && cmd === 'insert') assert.equal(body, `for insert to authenticated with check (user_id = ${WS})`);
      if (!CHILD[t] && cmd === 'update') assert.equal(body, `for update to authenticated using (user_id = ${WS}) with check (user_id = ${WS})`);
    }
  }
  // Videos: Ideen nur aus derselben Firma (auch in weiteren Firmen)
  for (const cmd of ['insert', 'update']) {
    const body = policy(`social_videos_${cmd}_company`, 'social_videos');
    assert.ok(body.includes(`and (post_id is null or exists (select 1 from public.social_posts p where p.id = post_id and p.user_id = ${WS}))`), cmd);
  }
  // auth.uid() steht nur noch in Kommentaren
  assert.doesNotMatch(code, /auth\.uid\(\)/);
});

test('Konten pro Firma: Schreiben nur mit „Social Media: bearbeiten“ (Trigger)', () => {
  const start = code.indexOf("execute format('drop trigger if exists nexora_guard_write");
  const loop = code.slice(code.lastIndexOf('do $$', start), code.indexOf('$$;', start));
  for (const t of TABLES) assert.ok(loop.includes(`'${t}'`), t);
  assert.match(loop, /execute format\('drop trigger if exists nexora_guard_write on public\.%I', t\);/);
  assert.match(loop, /create trigger nexora_guard_write before insert or update or delete on public\.%I\s+for each row execute function public\.nexora_guard_write\(%L\)', t, 'social'\);/);
  // derselbe Wächter wie bei social_posts (Fehler role_forbidden:social, PT403)
  const teams = read('20261128090000_teams.sql');
  assert.match(teams, /raise exception 'role_forbidden:%', tg_argv\[0\] using errcode = 'PT403';/);
  assert.match(teams, /\['social_posts', 'social'\]/);
  assert.doesNotMatch(code, /create or replace function public\.nexora_guard_write/, 'Wächter bleibt unverändert');
});

test('Konten pro Firma: social_account_shared / ads_account_shared (für die Funktionen social und ads)', () => {
  for (const [name, table] of [
    ['social_account_shared', 'social_accounts'],
    ['ads_account_shared', 'ads_accounts'],
  ]) {
    const f = fn(name);
    assert.match(f, new RegExp(`^create or replace function public\\.${name}\\(p_account uuid\\)\\nreturns boolean\\nlanguage plpgsql\\nstable\\nsecurity definer\\nset search_path = public\\n`));
    assert.match(f, new RegExp(`a public\\.${table};`));
    assert.match(f, new RegExp(`select \\* into a from public\\.${table} where id = p_account;`));
    // nur Verbindungen der offenen Firma und nur mit Recht „bearbeiten“, sonst false
    assert.match(f, /if not found or a\.user_id is distinct from public\.nexora_workspace\(\)\s+or not coalesce\(public\.nexora_may\('social', 'write'\), false\) then\s+return false;/);
    assert.match(code, new RegExp(`revoke all on function public\\.${name}\\(uuid\\) from public, anon;`));
    assert.match(code, new RegExp(`grant execute on function public\\.${name}\\(uuid\\) to authenticated;`));
    assert.doesNotMatch(code, new RegExp(`grant [^;]*${name}[^;]* to [^;]*anon`));
  }
  // TikTok/Instagram: Konto-ID (open_id) = die Anmeldung selbst
  const same = 'o.platform = a.platform and o.external_id = a.external_id';
  assert.match(
    fn('social_account_shared'),
    new RegExp(`return exists \\(select 1 from public\\.social_accounts o\\s+where o\\.id <> a\\.id and ${esc(same)}\\);`),
  );
  // Google zieht beim Widerrufen den ganzen Zugang der Google-Anmeldung zurück: geteilt ist schon, wer
  // ein erreichbares Werbekonto (Auswahl choices, gewähltes Konto, Verwaltungskonto) mit dieser Verbindung
  // gemeinsam hat – nicht nur dasselbe gewählte Werbekonto. Auch ohne gewähltes Konto (status choose).
  const ads = fn('ads_account_shared');
  assert.doesNotMatch(ads, /a\.customer_id is null/);
  for (const part of [
    /select a\.customer_id as x/,
    /union all select a\.login_customer_id/,
    /union all select e->>'id' from jsonb_array_elements\(coalesce\(a\.choices, '\[\]'::jsonb\)\) e/,
    /union all select e->>'login' from jsonb_array_elements\(coalesce\(a\.choices, '\[\]'::jsonb\)\) e/,
    /if cardinality\(ids\) = 0 then\s+return false;/,
    /where o\.id <> a\.id and o\.provider = a\.provider\s+and \(o\.customer_id = any \(ids\) or o\.login_customer_id = any \(ids\)/,
    /exists \(select 1 from jsonb_array_elements\(coalesce\(o\.choices, '\[\]'::jsonb\)\) e\s+where e->>'id' = any \(ids\) or e->>'login' = any \(ids\)\)/,
  ])
    assert.match(ads, part);
});

test('Konten pro Firma: Hinweis zu reinen Teammitgliedern (gleiche Regel wie my_companies)', () => {
  const info = code.slice(code.indexOf('do $info$'), code.indexOf('$info$;'));
  for (const t of ['social_accounts', 'ads_accounts']) {
    const part = info.slice(info.indexOf(`from public.${t} s`));
    assert.match(part, /where exists \(select 1 from public\.team_members m where m\.member_id = s\.user_id\)\s+and not exists \(select 1 from public\.team_members m where m\.company_id = s\.user_id\)\s+and not exists \(select 1 from public\.companies x where x\.owner_id = s\.user_id and x\.id <> s\.user_id\);/, t);
  }
  assert.match(info, /raise notice 'Konten pro Firma: % TikTok-\/Instagram-Verbindung\(en\) und % Google-Ads-Verbindung\(en\)/);
  // my_companies blendet die erste Firma genau dann aus
  const mc = read('20261127090000_mehrere_firmen.sql');
  assert.match(mc, /or not exists \(select 1 from public\.team_members m where m\.member_id = uid\)\s+or exists \(select 1 from public\.team_members m where m\.company_id = uid\)\s+or exists \(select 1 from public\.companies x where x\.owner_id = uid and x\.id <> uid\)/);
});

test('Konten pro Firma: alte Skripte unverändert (Spalte user_id + Uniques)', () => {
  const social = read('20261108090000_social_accounts.sql');
  const ads = read('20261215090000_werbung_google_ads.sql');
  assert.match(social, /unique \(user_id, platform\)/);
  assert.match(ads, /unique \(user_id, provider\)/);
  for (const t of SOCIAL) assert.match(social, new RegExp(`create table if not exists public\\.${t} \\(`));
  for (const t of ADS) assert.match(ads, new RegExp(`create table if not exists public\\.${t} \\(`));
  assert.equal((social.match(/user_id uuid not null default auth\.uid\(\) references auth\.users \(id\) on delete cascade/g) ?? []).length, 3);
  assert.equal((ads.match(/user_id uuid not null default auth\.uid\(\) references auth\.users \(id\) on delete cascade/g) ?? []).length, 3);
});
