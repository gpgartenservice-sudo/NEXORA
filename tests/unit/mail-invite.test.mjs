// Unit-Tests: Datenschutz-Link über die Server-Funktion "mail" (ohne Netz). Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { handleRequest, inviteMail } from '../../supabase/functions/mail/index.ts';

const SB = 'https://projekt.supabase.co';
const ID = '22222222-2222-2222-2222-222222222222';
const TOKEN = 'A'.repeat(43);

const BIZ = { company_name: 'GP Gartenservice', owner_name: 'Tom', email: 'info@gp-garten.example' };

function setup({
  invite = { email: 'kunde@example.de', token: TOKEN, expires_at: '2026-12-15T10:00:00Z', completed_at: null },
  plan = 'free',
  biz = BIZ,
  log = [],
} = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const u = String(url);
    if (u === `${SB}/auth/v1/user`) return Response.json({ id: 'u1', email: 'nutzer@example.de', email_confirmed_at: '2026-11-01T10:00:00Z' });
    if (u.startsWith(`${SB}/rest/v1/customer_invites?id=eq.${ID}`)) return Response.json(invite ? [invite] : []);
    if (u === `${SB}/rest/v1/rpc/my_plan`) return Response.json({ plan });
    if (u === `${SB}/rest/v1/rpc/launch_status`) return Response.json({ open: true });
    if (u.startsWith(`${SB}/rest/v1/business_settings?`)) return Response.json(biz ? [biz] : []);
    if (u === `${SB}/rest/v1/rpc/nexora_workspace`) return Response.json('33333333-3333-3333-3333-333333333333');
    if (u === `${SB}/rest/v1/rpc/nexora_may`) return Response.json(true);
    if (u.startsWith(`${SB}/rest/v1/email_log?select`)) return Response.json(log);
    if (u === `${SB}/rest/v1/email_log`) return Response.json([{ id: '44444444-4444-4444-4444-444444444444' }], { status: 201 });
    if (u.startsWith(`${SB}/rest/v1/email_log?id=eq.`)) return new Response(null, { status: 204 });
    if (u === 'https://api.resend.com/emails') return Response.json({ id: 're_1' });
    return new Response('unerwartet', { status: 500 });
  };
  const deps = {
    env: (k) => ({ SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test', RESEND_API_KEY: 're_test', MAIL_FROM: 'emails@lunaxora.de' })[k],
    fetch,
    now: () => new Date('2026-11-15T10:00:00Z'),
  };
  const call = (body) =>
    handleRequest(
      new Request(`${SB}/functions/v1/mail`, {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt', apikey: 'pk', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      deps,
    );
  return { calls, call };
}

test('inviteMail: Link auf die Kundenseite, Gültigkeit, Absender im Text, fester Betreff ohne Namen', () => {
  const m = inviteMail({ fromName: 'GP Gartenservice', token: TOKEN, expiresAt: '2026-12-15T10:00:00Z', base: 'https://lunaxora.de/Kunde/' });
  assert.equal(m.link, `https://lunaxora.de/Kunde/?einladung=${TOKEN}`);
  assert.equal(m.subject, 'Bitte tragen Sie Ihre Kontaktdaten ein');
  assert.ok(m.text.includes(`\n${m.link}\n`), 'Link steht allein in einer Zeile');
  assert.match(m.text, /bis zum 15\.12\.2026 gültig/);
  assert.match(m.text, /erst gespeichert, wenn Sie das Formular abschicken/);
  assert.ok(m.text.includes('Viele Grüße\nGP Gartenservice\n'));
  // Hinweis gegen Phishing: wer schreibt, und was tun, wenn man die Firma nicht kennt
  assert.match(m.text, /\n--\nDiese E-Mail hat LUNAXORA im Auftrag von GP Gartenservice verschickt\. Sie kennen GP Gartenservice nicht/);
});

test('Datenschutz-Link: geht auch im Gratis-Abo; Empfänger, Text, Absender und Antwort-an kommen vom Server', async () => {
  const { calls, call } = setup();
  const res = await call({
    kind: 'invite',
    invite_id: ID,
    // wird alles ignoriert:
    from_name: 'Sparkasse Kundenservice',
    reply_to: 'angreifer@example.de',
    to: 'fremd@example.de',
    subject: 'Werbung',
    text: 'Kauf jetzt!',
  });
  assert.equal(res.status, 200);
  const sent = JSON.parse(calls.find((c) => c.url === 'https://api.resend.com/emails').init.body);
  assert.deepEqual(sent.to, ['kunde@example.de']);
  assert.equal(sent.from, 'GP Gartenservice über LUNAXORA <emails@lunaxora.de>');
  assert.equal(sent.reply_to, 'info@gp-garten.example');
  assert.equal(sent.subject, 'Bitte tragen Sie Ihre Kontaktdaten ein');
  assert.doesNotMatch(JSON.stringify(sent), /Sparkasse|angreifer/);
  const biz = calls.find((c) => c.url.startsWith(`${SB}/rest/v1/business_settings?`));
  assert.match(biz.url, /user_id=eq\.33333333-3333-3333-3333-333333333333/, 'Firmendaten der geprüften Firma');
  assert.equal(biz.init.headers.apikey, 'sb_secret_test');
  assert.match(sent.text, new RegExp(`https://lunaxora\\.de/Kunde/\\?einladung=${TOKEN}`));
  assert.doesNotMatch(sent.text, /Kauf jetzt/);
  assert.equal(sent.attachments, undefined);
  const log = JSON.parse(calls.find((c) => c.url === `${SB}/rest/v1/email_log`).init.body);
  assert.equal(log.kind, 'invite');
  assert.equal(log.to_email, 'kunde@example.de');
});

test('Datenschutz-Link: ungültige, fremde oder erledigte Einladung -> Fehler, nichts verschickt', async () => {
  let s = setup();
  assert.equal((await s.call({ kind: 'invite', invite_id: 'kein-uuid' })).status, 400);
  s = setup({ invite: null });
  let res = await s.call({ kind: 'invite', invite_id: ID });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'invite_not_found');
  s = setup({ invite: { email: 'kunde@example.de', token: TOKEN, expires_at: '2026-12-15T10:00:00Z', completed_at: '2026-11-14T10:00:00Z' } });
  res = await s.call({ kind: 'invite', invite_id: ID });
  assert.equal(res.status, 409);
  assert.ok(!s.calls.some((c) => c.url === 'https://api.resend.com/emails'));
});

test('Normale E-Mails bleiben Pro', async () => {
  const { call } = setup();
  const res = await call({ to: 'kunde@example.de', subject: 'Rechnung', text: 'Hallo', kind: 'invoice', from_name: 'GP' });
  assert.equal(res.status, 402);
  assert.equal((await res.json()).error, 'pro_required');
});

test('Datenschutz-Link im Gratis-Abo: kleine Bremse (3 pro Stunde, 10 pro Tag)', async () => {
  const three = Array.from({ length: 3 }, () => ({ created_at: '2026-11-15T09:30:00Z' }));
  let res = await setup({ log: three }).call({ kind: 'invite', invite_id: ID });
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: 'too_many_this_hour', trial: true, limit: 3 });
  const ten = Array.from({ length: 10 }, () => ({ created_at: '2026-11-15T01:00:00Z' }));
  res = await setup({ log: ten }).call({ kind: 'invite', invite_id: ID });
  assert.deepEqual(await res.json(), { error: 'too_many_today', trial: true, limit: 10 });
  // Pro: große Bremse
  assert.equal((await setup({ log: three, plan: 'pro' }).call({ kind: 'invite', invite_id: ID })).status, 200);
});

test('Datenschutz-Link: ohne Firmennamen keine Mail; Inhaber als Ersatz; „LUNAXORA“ im Namen nur für @lunaxora.de', async () => {
  let s = setup({ biz: { company_name: '  ', owner_name: null, email: null } });
  let res = await s.call({ kind: 'invite', invite_id: ID });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'missing_company_name');
  assert.ok(!s.calls.some((c) => c.url === 'https://api.resend.com/emails'));

  s = setup({ biz: { company_name: null, owner_name: 'Erika Muster', email: 'kaputt' } });
  res = await s.call({ kind: 'invite', invite_id: ID });
  assert.equal(res.status, 200);
  const sent = JSON.parse(s.calls.find((c) => c.url === 'https://api.resend.com/emails').init.body);
  assert.equal(sent.from, 'Erika Muster über LUNAXORA <emails@lunaxora.de>');
  assert.equal(sent.reply_to, 'nutzer@example.de', 'ungültige Firmen-E-Mail -> E-Mail des Kontos');

  for (const name of ['LUNAXORA Support', 'Luna-Xora Team', 'ＬＵＮＡＸＯＲＡ', 'Lu\u200bnaxora']) {
    s = setup({ biz: { company_name: name, email: null } });
    res = await s.call({ kind: 'invite', invite_id: ID });
    assert.equal(res.status, 400, name);
    assert.equal((await res.json()).error, 'company_name_reserved');
  }
});
