/**
 * Lunaxora – E-Mails direkt aus der App verschicken (Supabase Edge Function "mail")
 *
 * Angebote, Rechnungen, Zahlungserinnerungen und Mahnungen gehen mit PDF im
 * Anhang an den Kunden – entweder über dein eigenes Postfach (SMTP, z. B. bei
 * webgo, IONOS, Strato) oder über den E-Mail-Dienst Resend. Absender ist deine
 * Firma (Name) mit der Adresse aus MAIL_FROM; Antworten des Kunden landen bei
 * deiner eigenen E-Mail-Adresse (Antwort-an).
 *
 * Nur angemeldete Lunaxora-Nutzer mit bestätigter E-Mail-Adresse (sonst 403
 * email_not_confirmed), deren App schon offen ist (launch_status, Skript
 * 20261213090000_vorab_zugang.sql – Konten auf der Warteseite: 403 not_launched),
 * mit dem Recht „Dokumente“ (Datenschutz-Link und Bewertungen: „Kunden“);
 * höchstens 3 Empfänger je E-Mail, nur PDFs als Anhang, höchstens 20 E-Mails pro
 * Stunde und 100 pro Tag je Firma (Testphase und Datenschutz-Link im Gratis-Abo:
 * 3 und 10). Jeder Versand wird VOR dem Versand im Protokoll (Tabelle
 * email_log) vermerkt – mit dem Server-Schlüssel SUPABASE_SERVICE_ROLE_KEY, den
 * Supabase jeder Funktion selbst mitgibt (Skript 20261204090000_sicherheit.sql).
 *
 * Gegen Phishing über unsere echte Absender-Adresse (Prüfung 6.12.2026): Den
 * Absendernamen baut der Server selbst aus den Firmendaten (Firmenname, sonst
 * Inhaber) mit dem Zusatz „über LUNAXORA“ – from_name aus der App zählt nicht.
 * Ohne Namen in den Firmendaten: 400 missing_company_name; Namen mit „LUNAXORA“
 * nur für Konten mit @lunaxora.de (sonst 400 company_name_reserved). Antwort-an
 * ist immer die E-Mail aus den Firmendaten, sonst die des Kontos – reply_to aus
 * der App zählt nicht. Unter jeder E-Mail steht, dass sie über LUNAXORA im
 * Auftrag der Firma verschickt wurde.
 *
 * Einrichtung: siehe supabase/README.md (Abschnitt "E-Mails direkt verschicken").
 * Geheimnisse (Supabase -> Edge Functions -> Secrets) – Weg A ODER Weg B:
 *
 *   A) Eigenes Postfach (SMTP):
 *   SMTP_HOST       Postausgangsserver deines Anbieters (steht in dessen E-Mail-Einstellungen)
 *   SMTP_PORT       465 (verschlüsselt, SSL/TLS) – Supabase erlaubt keine Verbindungen über 25 und 587
 *   SMTP_USER       Benutzername des Postfachs (oft die E-Mail-Adresse)
 *   SMTP_PASS       Passwort des Postfachs
 *   MAIL_FROM       E-Mail-Adresse des Postfachs (optional, wenn SMTP_USER schon die Adresse ist)
 *
 *   B) Resend:
 *   RESEND_API_KEY  API-Schlüssel von resend.com
 *   MAIL_FROM       Absender-Adresse auf deiner bei Resend bestätigten Domain
 *
 * Ist SMTP_HOST gesetzt, wird Weg A benutzt.
 *
 * Datenschutz-Link für neue Kunden (kind "invite", Skript
 * 20261119090000_customer_invites.sql): Die App schickt nur invite_id –
 * Empfänger, Betreff (fest, ohne Namen) und Text baut diese Funktion selbst aus
 * der Einladung und den Firmendaten. Deshalb geht das in jedem Abo (auch Gratis,
 * dort mit kleiner Bremse), ohne dass jemand darüber beliebige E-Mails verschicken kann.
 *   INVITE_URL      (optional) Adresse der Kundenseite, Standard https://lunaxora.de/Kunde
 *
 * Online-Widerruf (kind "withdrawal", Skript 20261203090000_widerruf_online.sql):
 * Kommt von der Angebotsseite OHNE Anmeldung. Die Funktion holt Empfänger und
 * Text nur über den geheimen Angebots-Link aus der Datenbank (offer_withdrawal_mail,
 * höchstens 3 Versuche) und schickt dem Kunden die Eingangsbestätigung nach
 * § 356a Abs. 4 BGB, mit Kopie an den Selbstständigen. Geht in jedem Abo.
 *
 * Auftragsbestätigung (kind "acceptance", Skript 20261204090000_sicherheit.sql):
 * Kommt ebenfalls von der Angebotsseite ohne Anmeldung, direkt nach „Verbindlich
 * annehmen“. Bestätigung des Vertrags mit Vertragsinhalt und – bei Privatkunden –
 * Widerrufsbelehrung und Muster-Widerrufsformular auf einem dauerhaften
 * Datenträger (§ 312f Abs. 2 BGB). Empfänger: die E-Mail, die der Kunde bei der
 * Annahme angegeben hat, Kopie an die E-Mail aus den Firmendaten.
 *   OFFER_URL       (optional) Adresse der Angebotsseite, Standard https://lunaxora.de/Angebot
 *
 * Kündigungsbestätigung (kind "cancellation", Skript 20261205090000_kuendigung.sql):
 * Kommt von lunaxora.de/kuendigen/ („Verträge hier kündigen“, § 312k BGB) ohne
 * Anmeldung. Eingangsbestätigung mit Inhalt der Kündigung, Datum und Uhrzeit des
 * Eingangs und wann der Vertrag endet – an die E-Mail aus dem Formular, Kopie an
 * LUNAXORA.
 *   CANCEL_COPY_TO  (optional) Kopie an, Standard kontakt@lunaxora.de
 *
 * Alle drei Kunden-Mails holen ihre Daten nur mit dem Server-Schlüssel.
 *
 * Tester-Anfragen (Skripte 20261216090000_tester_anfragen.sql und
 * 20261218090000_tester_mac.sql):
 * kind "tester_request" kommt vom Formular auf lunaxora.de/Tester/ und geht NUR
 * angemeldet mit dem LUNAXORA-Konto (Website-Konto = App-Konto, Kopfzeile
 * Authorization: Bearer <Zugangstoken>). Die E-Mail-Adresse kommt aus dem Konto
 * (bestätigt, kein anonymes Konto – sonst 403 email_not_confirmed); ein Feld
 * „email“ in der Anfrage zählt nicht. Aus dem Formular: Name, „Was machst du
 * selbstständig?“, Gerät (iphone, android oder mac – „browser“ nicht mehr: die
 * Browser-Version lunaxora.de/Web/ gibt es seit dem 5. Dezember 2026 nicht mehr,
 * alte Anfragen mit „browser“ bleiben); Feld „website“ = Falle für Bots. Die Anfrage landet über
 * tester_request_create in der Datenbank (Bremse dort: 3 je IP in 24 h, 40
 * insgesamt pro Stunde). Gespeichert wird nur ein HMAC-Hash der IP (IP aus
 * cf-connecting-ip, sonst erster Eintrag von x-forwarded-for; Schlüssel
 * TESTER_IP_SALT bzw. der Server-Schlüssel) – die IP selbst nie, auch nicht im
 * Log. Zu lange Eingaben werden vor dem Säubern abgewiesen, Namen mit Links oder
 * E-Mail-Adressen ebenso (invalid_name). Nur bei einer NEUEN Anfrage geht eine
 * Mail an TESTER_NOTIFY_TO, mit Antwort-an der Person. Antwort { ok: true, new }
 * (new = neue Anfrage) – auch wenn die Benachrichtigung scheitert (die Anfrage
 * steht trotzdem auf lunaxora.de/Plan/).
 * kind "tester_decision" kommt von lunaxora.de/Plan/ und geht NUR angemeldet als
 * TESTER_ADMIN_EMAIL: annehmen (persönlicher Code, Anleitung für iPhone, Android
 * und Mac – Mac-App als .dmg mit den Schritten für die Warnung von macOS, weil sie
 * noch nicht notarisiert ist) oder ablehnen (freundliche Absage mit Link zur Warteliste, grüßt
 * ohne Namen) – tester_request_decide, Mail an die Person, danach
 * tester_request_mailed. Mit spam: true (genau true) stattdessen löschen ohne
 * Mail (tester_request_delete; nur offene oder abgelehnte Anfragen).
 *   TESTER_NOTIFY_TO       (optional) wer neue Anfragen bekommt, Standard kontakt@lunaxora.de
 *                          (mehrere mit Komma, höchstens 3)
 *   TESTER_ADMIN_EMAIL     (optional) wer entscheiden darf, Standard kontakt@lunaxora.de
 *   TESTER_TESTFLIGHT_URL  (optional) öffentlicher TestFlight-Link (https://testflight.apple.com/join/…);
 *                          ohne: „Link kommt, sobald Apple die Testversion freigegeben hat“
 *   TESTER_IP_SALT         (optional) geheimer Schlüssel für den Hash der IP; ohne: der Server-Schlüssel
 *                          SUPABASE_SERVICE_ROLE_KEY (Wechsel = alte Hashes zählen nicht mehr für die Bremse)
 */

const RESEND_URL = 'https://api.resend.com/emails';
const MAX_RECIPIENTS = 3;
const MAX_SUBJECT = 200;
const MAX_TEXT = 20000;
const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_BASE64 = 9_000_000; // zusammen ~6,5 MB
const PER_HOUR = 20;
const PER_DAY = 100;
// Testphase und Datenschutz-Link im Gratis-Abo: weniger, damit niemand über ein neues Konto Werbung oder Phishing verschickt
const PER_HOUR_SMALL = 3;
const PER_DAY_SMALL = 10;
/** Zusatz am Absendernamen: Der Empfänger sieht, dass nicht LUNAXORA selbst schreibt */
const VIA = 'über LUNAXORA';
const KINDS = ['offer', 'invoice', 'reminder', 'review', 'other'];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-lunaxora-company',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * Offene Firma der App (mehrere Firmen pro Konto, Skript 20261127090000_mehrere_firmen.sql)
 * an die Datenbank weiterreichen – sonst sieht die Datenbank nur die Standard-Firma.
 */
const COMPANY_HEADER = 'x-lunaxora-company';
const COMPANY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function companyHeader(req: Request): Record<string, string> {
  const id = req.headers.get(COMPANY_HEADER)?.trim();
  return id && COMPANY_ID.test(id) ? { [COMPANY_HEADER]: id } : {};
}

/** Verschlüsselte Verbindung zum Mailserver (Deno.connectTls bzw. in Tests nachgebildet) */
export type SmtpConn = {
  read(p: Uint8Array): Promise<number | null>;
  write(p: Uint8Array): Promise<number>;
  close(): void;
};

type Deps = {
  env: (key: string) => string | undefined;
  fetch: typeof fetch;
  now?: () => Date;
  connectTls?: (o: { hostname: string; port: number }) => Promise<SmtpConn>;
  /** Wartezeit je Antwort des Mailservers (Tests: kürzer) */
  smtpTimeoutMs?: number;
  /** Höchstdauer für die Prüfung der Anmeldung bei der Tester-Anfrage (Standard 8 s; Tests: kürzer) */
  authTimeoutMs?: number;
};

type Attachment = { filename?: unknown; content?: unknown };
type Body = {
  to?: unknown;
  subject?: unknown;
  text?: unknown;
  reply_to?: unknown;
  from_name?: unknown;
  attachments?: unknown;
  document_id?: unknown;
  kind?: unknown;
  invite_id?: unknown;
  /** Online-Widerruf / Auftragsbestätigung: geheimer Angebots-Link; Kündigung: Schlüssel der Kündigung */
  token?: unknown;
  /** Tester-Anfrage (lunaxora.de/Tester/); email zählt nicht mehr – die Adresse kommt aus dem Konto */
  name?: unknown;
  email?: unknown;
  business?: unknown;
  device?: unknown;
  /** Falle für Bots: Menschen lassen das versteckte Feld leer */
  website?: unknown;
  /** Tester-Entscheidung (lunaxora.de/Plan/) */
  id?: unknown;
  approve?: unknown;
  by?: unknown;
  /** Tester-Anfrage als Spam löschen, ohne Mail (nur genau true) */
  spam?: unknown;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** Server-Schlüssel (SUPABASE_SERVICE_ROLE_KEY) oder null */
function serviceKey(deps: Deps): string | null {
  return deps.env('SUPABASE_SERVICE_ROLE_KEY')?.trim() || null;
}

/** Server-Schlüssel: neue Secret Keys (sb_secret_…) nur als apikey, alte service_role-Schlüssel (JWT) zusätzlich als Bearer */
function serviceHeaders(deps: Deps): Record<string, string> | null {
  const key = serviceKey(deps);
  if (!key) return null;
  return key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Absendername ohne Zeichen, die die Kopfzeile kaputt machen könnten */
export function cleanName(v: unknown): string {
  const s =
    typeof v === 'string'
      ? v
          .replace(/[\r\n<>"\\]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  // ganze Zeichen – ein halbes Emoji würde im Absender als „�“ ankommen
  return clipChars(s, 80).trim() || 'Lunaxora';
}

/** Eingaben prüfen -> fertige Nachricht oder Fehlercode */
export function validate(body: Body) {
  const to = (Array.isArray(body.to) ? body.to : [body.to])
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter(Boolean);
  if (!to.length) return { error: 'missing_to' } as const;
  if (to.length > MAX_RECIPIENTS) return { error: 'too_many_recipients' } as const;
  if (!to.every((x) => EMAIL.test(x) && x.length <= 320)) return { error: 'invalid_to' } as const;
  const subject = typeof body.subject === 'string' ? body.subject.replace(/[\r\n]+/g, ' ').trim() : '';
  if (!subject || subject.length > MAX_SUBJECT) return { error: 'invalid_subject' } as const;
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > MAX_TEXT) return { error: 'invalid_text' } as const;
  const replyTo = typeof body.reply_to === 'string' && EMAIL.test(body.reply_to.trim()) ? body.reply_to.trim() : null;
  const kind = typeof body.kind === 'string' && KINDS.includes(body.kind) ? body.kind : 'other';
  const documentId = typeof body.document_id === 'string' && UUID.test(body.document_id) ? body.document_id : null;

  const raw = Array.isArray(body.attachments) ? (body.attachments as Attachment[]) : [];
  if (raw.length > MAX_ATTACHMENTS) return { error: 'too_many_attachments' } as const;
  let size = 0;
  const attachments: { filename: string; content: string }[] = [];
  for (const a of raw) {
    const filename = typeof a?.filename === 'string' ? a.filename.trim() : '';
    const content = typeof a?.content === 'string' ? a.content : '';
    if (!/^[\w äöüÄÖÜß.,()+-]{1,120}\.pdf$/i.test(filename)) return { error: 'invalid_attachment' } as const;
    if (!content || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) return { error: 'invalid_attachment' } as const;
    // nur echte PDFs ("%PDF" = JVBER in Base64)
    if (!content.startsWith('JVBER')) return { error: 'invalid_attachment' } as const;
    size += content.length;
    attachments.push({ filename, content });
  }
  if (size > MAX_ATTACHMENT_BASE64) return { error: 'attachment_too_large' } as const;
  return { to, subject, text, replyTo, kind, documentId, attachments, fromName: cleanName(body.from_name) } as const;
}

/** "2026-12-15T10:00:00Z" -> "15.12.2026" (deutsche Zeit) */
function dayDe(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/**
 * Name der Firma für Absender und Text – nur aus den Firmendaten (Firmenname, sonst Inhaber), nie aus der App.
 * Eine Zeile ohne Steuer- und Richtungszeichen, höchstens 60 Zeichen; leer = kein Name.
 */
export function senderName(row: { company_name?: unknown; owner_name?: unknown } | null | undefined): string {
  const pick = (v: unknown) => clipChars(oneLine(v).replace(/[<>"\\]/g, ' ').replace(/\s+/g, ' ').trim(), 60).trim();
  return pick(row?.company_name) || pick(row?.owner_name);
}

/** Enthält der Name „LUNAXORA“ (auch mit Vollbreiten- oder unsichtbaren Zeichen)? Dann sähe die Mail aus, als käme sie von uns. */
export function claimsLunaxora(name: string): boolean {
  return /lunaxora/i.test(nameLinkProbe(name).replace(/[^\p{L}\p{N}]/gu, ''));
}

/** Absendername im From: „Firma über LUNAXORA“ */
export const viaName = (name: string) => `${name} ${VIA}`;

/** Letzte Zeile jeder E-Mail eines Nutzers: wer wirklich schreibt */
export const viaFooter = (name: string) => `Diese E-Mail hat ${name} über LUNAXORA verschickt.`;

/** Betreff und Text der E-Mail mit dem Datenschutz-Link (Text kommt nie vom Client, Betreff ohne Namen) */
export function inviteMail(o: { fromName: string; token: string; expiresAt: string; base: string }) {
  const link = `${o.base.replace(/\/+$/, '')}/?einladung=${encodeURIComponent(o.token)}`;
  const until = dayDe(o.expiresAt);
  return {
    link,
    subject: 'Bitte tragen Sie Ihre Kontaktdaten ein',
    text: [
      'Guten Tag,',
      '',
      'vielen Dank für Ihre Anfrage! Bitte tragen Sie über diesen Link einmal Ihre Kontaktdaten ein und bestätigen Sie die Datenschutzerklärung:',
      '',
      link,
      '',
      `Ihre Daten werden erst gespeichert, wenn Sie das Formular abschicken.${until ? ` Der Link ist bis zum ${until} gültig.` : ''}`,
      '',
      'Viele Grüße',
      o.fromName,
      '',
      '--',
      `Diese E-Mail hat LUNAXORA im Auftrag von ${o.fromName} verschickt. Sie kennen ${o.fromName} nicht oder haben nichts angefragt? Dann ignorieren Sie diese E-Mail einfach – ohne das Formular wird nichts gespeichert.`,
    ].join('\n'),
  };
}

// ---------------------------------------------------------------------------
// E-Mail zusammenbauen (MIME) und über SMTP verschicken
// ---------------------------------------------------------------------------

const utf8 = new TextEncoder();

function base64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, '$&\r\n').replace(/\r\n$/, '');
const ascii = (s: string) => /^[\x20-\x7e]*$/.test(s);

/** Kopfzeilen-Text mit Umlauten (RFC 2047), in Stücken ≤ 75 Zeichen */
export function encodeWord(s: string): string {
  if (ascii(s)) return s;
  const words: string[] = [];
  let chunk = '';
  for (const ch of s) {
    if (utf8.encode(chunk + ch).length > 45) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${base64(utf8.encode(w))}?=`).join('\r\n ');
}

/** Dateiname ohne Umlaute (für ältere Mailprogramme) */
const asciiName = (s: string) =>
  s
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .replace(/[^\x20-\x7e]/g, '_');

export function buildMime(m: {
  fromName: string;
  from: string;
  to: string[];
  replyTo: string | null;
  subject: string;
  text: string;
  attachments: { filename: string; content: string }[];
  date: Date;
  messageId: string;
}): string {
  const boundary = `nexora-${m.messageId.replace(/[^a-z0-9]/gi, '').slice(0, 24)}`;
  const fromName = ascii(m.fromName) ? `"${m.fromName}"` : encodeWord(m.fromName);
  const head = [
    `From: ${fromName} <${m.from}>`,
    `To: ${m.to.join(', ')}`,
    ...(m.replyTo ? [`Reply-To: ${m.replyTo}`] : []),
    `Subject: ${encodeWord(m.subject)}`,
    `Date: ${m.date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: ${m.messageId}`,
    'MIME-Version: 1.0',
  ];
  const textPart = [
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(base64(utf8.encode(m.text.replace(/\r?\n/g, '\r\n')))),
  ];
  if (!m.attachments.length) return [...head, ...textPart].join('\r\n');
  const parts = [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, ...textPart];
  for (const a of m.attachments) {
    const plain = asciiName(a.filename);
    parts.push(
      `--${boundary}`,
      `Content-Type: application/pdf; name="${plain}"`,
      `Content-Disposition: attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap76(a.content),
    );
  }
  parts.push(`--${boundary}--`, '');
  return parts.join('\r\n');
}

export class SmtpError extends Error {
  code: string;
  detail: string;
  constructor(code: string, detail = '') {
    super(`${code}: ${detail}`);
    this.code = code;
    this.detail = detail;
  }
}

/** Kleines SMTP-Gespräch: EHLO, Anmelden, Absender, Empfänger, Nachricht, Tschüss. */
export async function smtpSend(
  conn: SmtpConn,
  o: { user: string; pass: string; from: string; to: string[]; data: string; helo: string; timeoutMs?: number },
): Promise<string> {
  const dec = new TextDecoder();
  const buf = new Uint8Array(16384);
  let pending = '';
  const timeoutMs = o.timeoutMs ?? 20000;

  const readChunk = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new SmtpError('smtp_timeout', 'Der Mailserver antwortet nicht.')), timeoutMs);
    });
    try {
      const n = await Promise.race([conn.read(buf), timeout]);
      if (n === null) throw new SmtpError('smtp_connect_failed', 'Verbindung vom Mailserver beendet.');
      pending += dec.decode(buf.subarray(0, n), { stream: true });
    } finally {
      clearTimeout(timer);
    }
  };
  /** Eine (evtl. mehrzeilige) Antwort lesen: "250-..." … "250 ..." */
  const reply = async (): Promise<{ code: number; text: string }> => {
    for (;;) {
      const lines = pending.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3}(?: |$)/.test(lines[i])) {
          const text = lines.slice(0, i + 1).join('\n');
          pending = lines.slice(i + 1).join('\r\n');
          return { code: Number(lines[i].slice(0, 3)), text };
        }
      }
      await readChunk();
    }
  };
  const send = async (line: string) => {
    const bytes = utf8.encode(line);
    let off = 0;
    while (off < bytes.length) off += await conn.write(bytes.subarray(off));
  };
  const expect = async (codes: number[], err: string) => {
    const r = await reply();
    if (!codes.includes(r.code))
      throw new SmtpError(r.code === 535 || r.code === 534 ? 'smtp_auth_failed' : err, r.text);
    return r;
  };
  const b64 = (s: string) => base64(utf8.encode(s));

  try {
    await expect([220], 'smtp_connect_failed');
    await send(`EHLO ${o.helo}\r\n`);
    const ehlo = await expect([250], 'smtp_connect_failed');
    const authLine = ehlo.text.split('\n').find((l) => /^250[- ]AUTH[ =]/i.test(l)) ?? '';
    if (/LOGIN/i.test(authLine) && !/PLAIN/i.test(authLine)) {
      await send('AUTH LOGIN\r\n');
      await expect([334], 'smtp_auth_failed');
      await send(`${b64(o.user)}\r\n`);
      await expect([334], 'smtp_auth_failed');
      await send(`${b64(o.pass)}\r\n`);
      await expect([235], 'smtp_auth_failed');
    } else {
      await send(`AUTH PLAIN ${b64(`\0${o.user}\0${o.pass}`)}\r\n`);
      await expect([235], 'smtp_auth_failed');
    }
    await send(`MAIL FROM:<${o.from}>\r\n`);
    await expect([250], 'smtp_rejected');
    for (const r of o.to) {
      await send(`RCPT TO:<${r}>\r\n`);
      await expect([250, 251], 'smtp_rejected');
    }
    await send('DATA\r\n');
    await expect([354], 'smtp_rejected');
    // Zeilen mit Punkt am Anfang verdoppeln, Ende mit "."
    const body = o.data.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    await send(`${body}\r\n.\r\n`);
    const done = await expect([250], 'smtp_rejected');
    await send('QUIT\r\n');
    await reply().catch(() => null);
    return done.text;
  } finally {
    try {
      conn.close();
    } catch {
      // schon zu
    }
  }
}

// ---------------------------------------------------------------------------
// Verschicken (gemeinsam für alle Arten)
// ---------------------------------------------------------------------------

type MailConfig = {
  smtpHost: string | null;
  smtpUser: string;
  smtpPass: string;
  smtpPort: number;
  key: string | undefined;
  from: string;
};

/** Weg A: eigenes Postfach (SMTP), Weg B: Resend – oder was in den Secrets fehlt */
function mailConfig(deps: Deps): MailConfig | { status: number; error: string } {
  const smtpHost = deps.env('SMTP_HOST')?.trim() || null;
  const smtpUser = deps.env('SMTP_USER')?.trim() ?? '';
  const smtpPass = deps.env('SMTP_PASS') ?? '';
  const smtpPort = Number(deps.env('SMTP_PORT')?.trim() || 465);
  const key = deps.env('RESEND_API_KEY');
  if (smtpHost) {
    if (!smtpUser || !smtpPass) return { status: 500, error: 'missing_smtp_login' };
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) return { status: 500, error: 'smtp_port' };
    // Supabase lässt keine Verbindungen über Port 25 und 587 zu
    if (smtpPort === 25 || smtpPort === 587) return { status: 500, error: 'smtp_port' };
  } else if (!key) return { status: 500, error: 'missing_resend_key' };
  const from = (deps.env('MAIL_FROM')?.trim() || (smtpHost && EMAIL.test(smtpUser) ? smtpUser : '')).trim();
  if (!from || !EMAIL.test(from)) return { status: 500, error: 'missing_mail_from' };
  return { smtpHost, smtpUser, smtpPass, smtpPort, key, from };
}

type Outgoing = {
  fromName: string;
  to: string[];
  replyTo: string | null;
  subject: string;
  text: string;
  attachments: { filename: string; content: string }[];
};

/** E-Mail verschicken -> ID beim Anbieter oder fertige Fehler-Antwort */
async function deliver(
  cfg: MailConfig,
  msg: Outgoing,
  deps: Deps,
  now: Date,
): Promise<{ id: string | null } | { response: Response }> {
  // Weg A: eigenes Postfach
  if (cfg.smtpHost) {
    if (!deps.connectTls) return { response: json(500, { error: 'smtp_unsupported' }) };
    const messageId = `<${crypto.randomUUID()}@${cfg.from.split('@')[1]}>`;
    const data = buildMime({
      fromName: msg.fromName,
      from: cfg.from,
      to: msg.to,
      replyTo: msg.replyTo,
      subject: msg.subject,
      text: msg.text,
      attachments: msg.attachments,
      date: now,
      messageId,
    });
    let conn: SmtpConn;
    try {
      conn = await deps.connectTls({ hostname: cfg.smtpHost, port: cfg.smtpPort });
    } catch (e) {
      console.error('SMTP connect', e);
      return {
        response: json(502, { error: 'smtp_connect_failed', detail: String((e as Error)?.message ?? e).slice(0, 200) }),
      };
    }
    try {
      await smtpSend(conn, {
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
        from: cfg.from,
        to: msg.to,
        data,
        helo: cfg.from.split('@')[1],
        timeoutMs: deps.smtpTimeoutMs,
      });
    } catch (e) {
      const code = e instanceof SmtpError ? e.code : 'smtp_connect_failed';
      const detail = (e instanceof SmtpError ? e.detail : String((e as Error)?.message ?? e)).slice(0, 300);
      console.error('SMTP', code, detail);
      return { response: json(code === 'smtp_auth_failed' ? 500 : 502, { error: code, detail }) };
    }
    return { id: messageId };
  }

  // Weg B: Resend
  let res: Response;
  try {
    res = await deps.fetch(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // Namen mit , ; : @ ( ) in Anführungszeichen – sonst liest der Dienst daraus womöglich eine zweite Adresse
        from: `${/[,;:@()]/.test(msg.fromName) ? `"${msg.fromName}"` : msg.fromName} <${cfg.from}>`,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
        ...(msg.attachments.length ? { attachments: msg.attachments } : {}),
      }),
    });
  } catch (error) {
    console.error('Resend', error);
    return { response: json(502, { error: 'send_error', detail: 'E-Mail-Dienst nicht erreichbar' }) };
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    console.error('Resend', res.status, detail);
    if (res.status === 401) return { response: json(500, { error: 'invalid_resend_key' }) };
    if (res.status === 403) return { response: json(500, { error: 'domain_not_verified', detail }) };
    if (res.status === 429) return { response: json(429, { error: 'rate_limited' }) };
    return { response: json(502, { error: 'send_error', status: res.status, detail }) };
  }
  return { id: ((await res.json().catch(() => ({}))) as { id?: string }).id ?? null };
}

// ---------------------------------------------------------------------------
// Online-Widerruf (Skript 20261203090000_widerruf_online.sql, § 356a BGB):
// Der Kunde hat auf der Angebotsseite „Widerruf bestätigen“ getippt. Ohne
// Lunaxora-Anmeldung – Empfänger und Text kommen aber nur aus der Datenbank
// (über den geheimen Angebots-Link), höchstens 3 Versuche je Widerruf.
// ---------------------------------------------------------------------------

const OFFER_TOKEN = /^[A-Za-z0-9_-]{32,64}$/;

type SellerInfo = {
  company_name?: string | null;
  owner_name?: string | null;
  street?: string | null;
  zip?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
};

export type WithdrawalInfo = {
  number: string;
  issued_on?: string | null;
  accepted_at?: string | null;
  withdrawn_at: string;
  withdrawal: { name?: string; contract?: string; email?: string };
  seller?: SellerInfo | null;
};

/** Wortlaut der Erklärung – gleich wie auf der Angebotsseite (web-angebot/index.html) */
export function withdrawalStatement(contract: string): string {
  return `Hiermit widerrufe ich den von mir abgeschlossenen Vertrag über die Erbringung der folgenden Dienstleistung: ${contract}`;
}

/** "2026-11-23T13:05:00Z" -> "23.11.2026 um 14:05 Uhr" (deutsche Zeit) */
function dayTimeDe(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
  return `${day} um ${time} Uhr`;
}

/**
 * Eingangsbestätigung (§ 356a Abs. 4 BGB): Inhalt der Widerrufserklärung
 * (Name, Vertrag, E-Mail) sowie Datum und Uhrzeit des Eingangs.
 */
export function withdrawalMail(w: WithdrawalInfo) {
  const s = w.seller ?? {};
  const seller = String(s.company_name || s.owner_name || '').trim() || 'Ihr Auftragnehmer';
  const name = String(w.withdrawal?.name ?? '').trim();
  const contract = String(w.withdrawal?.contract ?? '').trim();
  const email = String(w.withdrawal?.email ?? '').trim();
  const contact = [
    s.street,
    [s.zip, s.city].filter(Boolean).join(' '),
    s.phone ? `Tel. ${s.phone}` : null,
    s.email ? `E-Mail ${s.email}` : null,
  ]
    .map((v) => (v ? String(v).trim() : ''))
    .filter(Boolean)
    .join(', ');
  return {
    fromName: seller,
    subject: `Eingangsbestätigung: Ihr Widerruf (Angebot ${w.number})`,
    text: [
      `Guten Tag ${name},`,
      '',
      `Ihr Widerruf ist bei ${seller} eingegangen.`,
      '',
      `Eingang: ${dayTimeDe(w.withdrawn_at)}`,
      '',
      'Ihre Widerrufserklärung:',
      `„${withdrawalStatement(contract)}“`,
      '',
      `Name: ${name}`,
      `Vertrag: ${contract}`,
      `E-Mail für diese Bestätigung: ${email}`,
      ...(w.accepted_at ? [`Angebot ${w.number} online angenommen am ${dayDe(w.accepted_at)}`] : []),
      '',
      `Eine Kopie dieser E-Mail geht an ${seller}.`,
      '',
      'Viele Grüße',
      seller,
      ...(contact ? [contact] : []),
    ].join('\n'),
  };
}

// ---------------------------------------------------------------------------
// Auftragsbestätigung nach der Online-Annahme (§ 312f Abs. 2 BGB)
// ---------------------------------------------------------------------------

type OfferItem = { description?: unknown; details?: unknown; quantity?: unknown; unit?: unknown; unit_price?: unknown };

export type AcceptanceInfo = {
  number: string;
  issued_on?: string | null;
  valid_until?: string | null;
  accepted_at: string;
  accepted_name?: string | null;
  accepted_email: string;
  data?: {
    buyer?: { name?: string | null; company?: string | null; address?: string | null } | null;
    items?: OfferItem[] | null;
    totals?: { discount_percent?: number; discount_amount?: number; net?: number; vat_rate?: number; vat_amount?: number; gross?: number } | null;
    small_business?: boolean;
    monthly?: boolean;
  } | null;
  seller?: SellerInfo | null;
};

const money = (v: unknown) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(v) || 0);
const num = (v: unknown) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(Number(v) || 0);
/** "2026-11-22" -> "22.11.2026" */
const dateDe = (iso: string | null | undefined) => {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
};

function sellerNameOf(s: SellerInfo): string {
  return String(s.company_name || s.owner_name || '').trim();
}

/** Gleich wie sellerContactLine in src/features/documents/document-logic.ts */
function contactLineOf(s: SellerInfo, withPhone = true): string {
  return [
    sellerNameOf(s),
    s.street,
    [s.zip, s.city].filter(Boolean).join(' '),
    withPhone && s.phone ? `Tel. ${s.phone}` : null,
    s.email ? `E-Mail ${s.email}` : null,
  ]
    .map((v) => (v ? String(v).trim() : ''))
    .filter(Boolean)
    .join(', ');
}

/**
 * Widerrufsbelehrung, Hinweis zum frühen Start und Muster-Formular – Wortlaut
 * wie withdrawalNotice / earlyStartHint / withdrawalForm in
 * src/features/documents/document-logic.ts (ein Test vergleicht beides).
 */
export function withdrawalTexts(s: SellerInfo) {
  const notice = [
    {
      heading: 'Widerrufsrecht',
      paragraphs: [
        'Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen.',
        'Die Widerrufsfrist beträgt vierzehn Tage ab dem Tag des Vertragsabschlusses.',
        `Um Ihr Widerrufsrecht auszuüben, müssen Sie uns (${contactLineOf(s)}) mittels einer eindeutigen Erklärung (z. B. ein mit der Post versandter Brief oder eine E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. Sie können dafür das beigefügte Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist. Sie können Ihr Widerrufsrecht auch online unter dem Link zu diesem Angebot (Schaltfläche „Vertrag widerrufen“) ausüben. Wenn Sie diese Online-Funktion nutzen, übermitteln wir Ihnen auf einem dauerhaften Datenträger (z. B. durch eine E-Mail) unverzüglich eine Eingangsbestätigung mit Informationen zum Inhalt der Widerrufserklärung sowie dem Datum und der Uhrzeit ihres Eingangs.`,
        'Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der Widerrufsfrist absenden.',
      ],
    },
    {
      heading: 'Folgen des Widerrufs',
      paragraphs: [
        'Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, einschließlich der Lieferkosten (mit Ausnahme der zusätzlichen Kosten, die sich daraus ergeben, dass Sie eine andere Art der Lieferung als die von uns angebotene, günstigste Standardlieferung gewählt haben), unverzüglich und spätestens binnen vierzehn Tagen ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist. Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart; in keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte berechnet.',
        'Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen soll, so haben Sie uns einen angemessenen Betrag zu zahlen, der dem Anteil der bis zu dem Zeitpunkt, zu dem Sie uns von der Ausübung des Widerrufsrechts hinsichtlich dieses Vertrags unterrichten, bereits erbrachten Dienstleistungen im Vergleich zum Gesamtumfang der im Vertrag vorgesehenen Dienstleistungen entspricht.',
      ],
    },
  ];
  const who = sellerNameOf(s) || 'Ihr Auftragnehmer';
  const early = s.email
    ? `Soll ${who} schon vor Ablauf der Widerrufsfrist anfangen? Dann schreiben Sie das bitte ausdrücklich per E-Mail an ${s.email}.`
    : `Soll ${who} schon vor Ablauf der Widerrufsfrist anfangen? Dann teilen Sie das bitte ausdrücklich schriftlich mit, zum Beispiel per E-Mail.`;
  const form = [
    '(Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.)',
    `– An ${contactLineOf(s, false)}:`,
    '– Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über den Kauf der folgenden Waren (*)/die Erbringung der folgenden Dienstleistung (*)',
    '– Bestellt am (*)/erhalten am (*)',
    '– Name des/der Verbraucher(s)',
    '– Anschrift des/der Verbraucher(s)',
    '– Unterschrift des/der Verbraucher(s) (nur bei Mitteilung auf Papier)',
    '– Datum',
    '(*) Unzutreffendes streichen.',
  ];
  return { notice, early, form };
}

/** Auftragsbestätigung: Vertragsinhalt, bei Privatkunden mit Widerrufsbelehrung und Formular */
export function acceptanceMail(a: AcceptanceInfo, link: string | null) {
  const s = a.seller ?? {};
  const seller = sellerNameOf(s) || 'Ihr Auftragnehmer';
  const d = a.data ?? {};
  const b = d.buyer ?? {};
  const t = d.totals ?? {};
  const items = Array.isArray(d.items) ? d.items : [];
  const privateBuyer = !String(b.company ?? '').trim();
  const name = String(a.accepted_name || b.name || '').trim();
  const lines: string[] = [
    `Guten Tag ${name},`,
    '',
    `vielen Dank für Ihren Auftrag! Sie haben das Angebot ${a.number}${a.issued_on ? ` vom ${dateDe(a.issued_on)}` : ''} am ${dayTimeDe(a.accepted_at)} online angenommen. Damit ist der Vertrag zustande gekommen. Hier ist Ihre Bestätigung mit dem Vertragsinhalt.`,
    '',
    `Auftragnehmer: ${contactLineOf(s)}`,
    `Auftraggeber: ${[b.company, b.name, b.address].map((v) => String(v ?? '').trim()).filter(Boolean).join(', ')}`,
    '',
    'Leistungen:',
  ];
  items.forEach((it, i) => {
    const qty = Number(it.quantity) || 0;
    const price = Number(it.unit_price) || 0;
    lines.push(`${i + 1}. ${String(it.description ?? '').trim()} – ${num(qty)} ${String(it.unit ?? '').trim()} × ${money(price)} = ${money(qty * price)}`);
    if (it.details) lines.push(`   ${String(it.details).trim()}`);
  });
  lines.push('');
  if (Number(t.discount_amount) > 0) lines.push(`Rabatt ${num(t.discount_percent)} %: – ${money(t.discount_amount)}`);
  if (!d.small_business) {
    lines.push(`Netto: ${money(t.net)}`);
    lines.push(`zzgl. ${num(t.vat_rate)} % USt: ${money(t.vat_amount)}`);
  }
  lines.push(`${d.monthly ? 'Gesamt pro Monat' : 'Gesamt'}: ${money(t.gross)}`);
  if (d.small_business) lines.push('Gemäß § 19 UStG von der Umsatzsteuer befreit (Kleinunternehmerregelung).');
  if (link) lines.push('', `Das Angebot online: ${link}`);

  if (privateBuyer) {
    const w = withdrawalTexts(s);
    lines.push('', '———', '', 'WIDERRUFSBELEHRUNG');
    for (const sec of w.notice) lines.push('', sec.heading, '', ...sec.paragraphs.flatMap((p) => [p, '']).slice(0, -1));
    lines.push('', w.early, '', '———', '', 'MUSTER-WIDERRUFSFORMULAR', '', ...w.form);
  }
  const contact = contactLineOf({ ...s, company_name: null, owner_name: null });
  lines.push('', '———', '', `Eine Kopie dieser E-Mail geht an ${seller}.`, '', 'Viele Grüße', seller, ...(contact ? [contact] : []));
  return {
    fromName: seller,
    subject: `Auftragsbestätigung: Angebot ${a.number}`,
    text: lines.join('\n'),
  };
}

/**
 * Kunden-Mail ohne Anmeldung: Daten mit dem Server-Schlüssel über den geheimen
 * Angebots-Link holen (zählt einen Versuch), verschicken, als verschickt vermerken.
 */
async function sendCustomerMail(
  body: Body,
  deps: Deps,
  o: {
    claim: string;
    mailed: string;
    missing: string;
    recipient: (info: Record<string, unknown>) => string;
    /** Kopie an (Standard: E-Mail aus den Firmendaten im Angebot) */
    copy?: (info: Record<string, unknown>) => string;
    build: (info: Record<string, unknown>, token: string) => { fromName: string; subject: string; text: string };
    /** Fehler der Datenbank, die nach außen wie ein Erfolg aussehen (Mail absichtlich unterdrückt) */
    quiet?: string[];
  },
): Promise<Response> {
  const url = deps.env('SUPABASE_URL');
  const db = serviceHeaders(deps);
  if (!url || !db) return json(500, { error: 'missing_config' });
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!OFFER_TOKEN.test(token)) return json(400, { error: 'invalid_token' });
  const cfg = mailConfig(deps);
  if ('error' in cfg) return json(cfg.status, { error: cfg.error });

  const claim = await deps
    .fetch(`${url}/rest/v1/rpc/${o.claim}`, { method: 'POST', headers: db, body: JSON.stringify({ p_token: token }) })
    .catch(() => null);
  if (!claim?.ok) {
    const detail = claim ? (await claim.text().catch(() => '')).slice(0, 300) : 'unreachable';
    if (claim && (claim.status === 404 || /PGRST202|42883/.test(detail))) return json(500, { error: o.missing });
    console.error(o.claim, claim?.status, detail);
    return json(502, { error: 'claim_error', detail });
  }
  const info = (await claim.json().catch(() => null)) as (Record<string, unknown> & { error?: string; seller?: SellerInfo | null }) | null;
  if (!info) return json(502, { error: 'claim_error' });
  if (info.error && o.quiet?.includes(info.error)) return json(200, { ok: true });
  if (info.error) return json(info.error === 'not_found' ? 404 : 409, { error: info.error });

  const to = o.recipient(info).trim();
  if (!EMAIL.test(to) || to.length > 320) return json(400, { error: 'invalid_to' });
  // Kopie an die E-Mail aus den Firmendaten (nie an eine Adresse aus dem Angebot)
  const sellerMail = String((o.copy ? o.copy(info) : info.seller?.email) ?? '').trim();
  const copy = EMAIL.test(sellerMail) && sellerMail.toLowerCase() !== to.toLowerCase() ? [sellerMail] : [];
  const m = o.build(info, token);
  const sent = await deliver(
    cfg,
    { fromName: cleanName(m.fromName), to: [to, ...copy], replyTo: copy[0] ?? null, subject: m.subject, text: m.text, attachments: [] },
    deps,
    deps.now?.() ?? new Date(),
  );
  if ('response' in sent) return sent.response;

  // vermerken (Fehler hier ändern nichts mehr am Versand)
  const marked = await deps
    .fetch(`${url}/rest/v1/rpc/${o.mailed}`, { method: 'POST', headers: db, body: JSON.stringify({ p_token: token }) })
    .catch((e) => e);
  if (!(marked instanceof Response) || !marked.ok) console.error(o.mailed, marked);
  return json(200, { ok: true, id: sent.id, to: [to, ...copy] });
}

function handleWithdrawal(body: Body, deps: Deps): Promise<Response> {
  return sendCustomerMail(body, deps, {
    claim: 'offer_withdrawal_mail',
    mailed: 'offer_withdrawal_mailed',
    missing: 'missing_withdrawal_function',
    recipient: (info) => String((info as unknown as WithdrawalInfo).withdrawal?.email ?? ''),
    build: (info) => withdrawalMail(info as unknown as WithdrawalInfo),
  });
}

function handleAcceptance(body: Body, deps: Deps): Promise<Response> {
  const base = (deps.env('OFFER_URL')?.trim() || 'https://lunaxora.de/Angebot').replace(/\/+$/, '');
  return sendCustomerMail(body, deps, {
    claim: 'offer_acceptance_mail',
    mailed: 'offer_acceptance_mailed',
    missing: 'missing_acceptance_function',
    recipient: (info) => String(info.accepted_email ?? ''),
    build: (info, token) => acceptanceMail(info as unknown as AcceptanceInfo, `${base}/?angebot=${encodeURIComponent(token)}`),
  });
}

// ---------------------------------------------------------------------------
// Kündigungsbestätigung (§ 312k Abs. 4 BGB): „Verträge hier kündigen“ auf
// lunaxora.de/kuendigen/ – und Widerrufsbestätigung (§ 356a Abs. 4 BGB):
// „Vertrag widerrufen“ auf lunaxora.de/kuendigen/?widerrufen (kind 'widerruf').
// Vertragspartner ist hier LUNAXORA selbst.
// ---------------------------------------------------------------------------

export type CancellationInfo = {
  received_at: string;
  name: string;
  email: string;
  company?: string | null;
  contract: string;
  kind: string;
  reason?: string | null;
  wished_on?: string | null;
  plan?: string | null;
  period_end?: string | null;
  trial_ends_at?: string | null;
  extra_companies?: number | null;
  effect: string;
  ends_on?: string | null;
  /** Gibt es zur Adresse ein LUNAXORA-Konto? (Skript 20261221090000_missbrauch.sql; fehlt = wie mit Konto) */
  account?: boolean | null;
};

const LUNAXORA_ADDRESS = 'LUNAXORA GbR, Zu den Gärten 60, 59755 Arnsberg, kontakt@lunaxora.de';

export const CANCEL_CONTRACTS: Record<string, string> = {
  abo: 'LUNAXORA-Abo (Pro, Business oder Teams)',
  zusatzfirma: 'Zusätzliche Firma im Konto',
  konto: 'Mein ganzes LUNAXORA-Konto (Abo und Konto)',
};
const PLAN_NAMES: Record<string, string> = { pro: 'Pro', business: 'Business', teams: 'Teams' };

/**
 * Jahresabo (bezahlter Zeitraum endet mehr als einen Monat nach der Kündigung):
 * Verbraucher, deren erstes Jahr vorbei ist, kündigen mit einem Monat Frist (§ 309 Nr. 9 BGB, AGB § 5 Abs. 3).
 */
function yearlyRest(c: CancellationInfo): string {
  if (c.kind !== 'ordentlich' || !c.period_end || !c.received_at) return '';
  const month = plusMonthDe(c.received_at);
  const limit = new Date(c.received_at);
  limit.setUTCDate(limit.getUTCDate() + 31);
  if (!(new Date(c.period_end) > limit)) return '';
  return (
    `Hast du das Jahresabo als Verbraucher abgeschlossen und ist sein erstes Jahr schon vorbei, endet es früher: am ${month}, einen Monat nach Eingang deiner Kündigung. ` +
    'Was du für die Zeit danach schon bezahlt hast, bekommst du anteilig zurück.'
  );
}

/** "2027-01-31" -> "31.01.2027" (reines Datum, ohne Zeitzonen-Verschiebung) */
function dateOnlyDe(v: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

/** "2026-11-23T13:05:00Z" + 1 Monat -> "23.12.2026" (deutsche Zeit, Monatsende beachtet) */
function plusMonthDe(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const [y, m, day] = d
    .toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .split('-')
    .map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const t = new Date(Date.UTC(y, m, Math.min(day, last)));
  return t.toLocaleDateString('de-DE', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Was passiert nach einem Widerruf? (kind 'widerruf') */
export function withdrawalEnd(c: CancellationInfo): string {
  const plan = PLAN_NAMES[String(c.plan ?? '')] ?? '';
  const abo = plan ? `Dein ${plan}-Abo` : 'Dein Abo';
  switch (c.effect) {
    case 'withdrawal':
      return (
        `Lief die Widerrufsfrist noch (14 Tage ab Vertragsschluss), endet ${c.contract === 'zusatzfirma' ? 'die Buchung der zusätzlichen Firma' : abo.replace(/^Dein/, 'dein')} mit dem Eingang dieses Widerrufs ` +
        'und wir zahlen dir dein Geld unverzüglich, spätestens innerhalb von 14 Tagen, auf demselben Zahlungsweg zurück. ' +
        'Hattest du verlangt, dass wir schon während der Widerrufsfrist beginnen, ziehen wir den Anteil für die Zeit bis zum Widerruf ab. ' +
        'Danach geht es mit dem kostenlosen Tarif Gratis weiter, deine Daten bleiben erhalten. Wir melden uns, sobald die Rückzahlung unterwegs ist.'
      );
    case 'store':
      return (
        'Dein Abo hast du über den App Store oder Google Play gekauft. Für den Widerruf und die Erstattung ist dann der Store zuständig: ' +
        'bei Apple unter reportaproblem.apple.com, bei Google in Google Play unter Profil > Zahlungen und Abos > Budget und Verlauf.'
      );
    case 'trial':
      return 'Du nutzt gerade die kostenlose Testphase. Sie endet von selbst und kostet nichts, es ist also nichts zu erstatten.';
    default:
      return (
        'Zu dieser E-Mail-Adresse läuft bei uns kein bezahltes Abo, es ist also nichts zu erstatten. ' +
        'Hast du dich mit einer anderen E-Mail-Adresse angemeldet, widerrufe bitte noch einmal mit dieser Adresse oder antworte auf diese E-Mail.'
      );
  }
}

/** Wortlaut der Widerrufserklärung – gleich wie auf web-kuendigen/index.html */
export function lunaxoraWithdrawalStatement(contract: string): string {
  return `Hiermit widerrufe ich den von mir abgeschlossenen Vertrag über die Erbringung der folgenden Dienstleistung: ${CANCEL_CONTRACTS[contract] ?? contract}`;
}

/** Wann endet der Vertrag? (Pflichtangabe in der Bestätigung, § 312k Abs. 4 BGB) */
export function cancellationEnd(c: CancellationInfo): string {
  const plan = PLAN_NAMES[String(c.plan ?? '')] ?? '';
  const abo = plan ? `Dein ${plan}-Abo` : 'Dein Abo';
  const ends = dateOnlyDe(c.ends_on);
  const periodEnd = c.period_end ? dayDe(c.period_end) : '';
  const deleteAfter =
    'Dein Konto beenden und deine Daten löschen wir, sobald du uns das mit einer kurzen Antwort auf diese E-Mail bestätigst. ' +
    'Was wir aus steuerlichen Gründen aufbewahren müssen (zum Beispiel unsere Rechnungen an dich), bleibt bis zum Ende der gesetzlichen Frist gespeichert.';
  const konto = c.contract === 'konto';
  switch (c.effect) {
    case 'period_end':
      if (c.contract === 'zusatzfirma') {
        return [
          `Die Buchung der zusätzlichen Firma endet am ${ends}, zum Ende des bezahlten Zeitraums. Dein Abo selbst läuft unverändert weiter.`,
          ...(Number(c.extra_companies) > 1 ? ['Du hast mehrere zusätzliche Firmen gebucht: Antworte bitte kurz auf diese E-Mail, welche wegfallen soll.'] : []),
        ].join(' ');
      }
      return [
        konto
          ? `${abo} endet am ${ends}, zum Ende des bezahlten Zeitraums. Bis dahin kannst du alles wie gewohnt nutzen. ${deleteAfter}`
          : `${abo} endet am ${ends}, zum Ende des bezahlten Zeitraums. Bis dahin kannst du alles wie gewohnt nutzen, danach geht es mit dem kostenlosen Tarif Gratis weiter. Deine Daten bleiben erhalten.`,
        ...(yearlyRest(c) ? [yearlyRest(c)] : []),
      ].join(' ');
    case 'wished':
      return `${abo} endet zum Ende des Abrechnungszeitraums, in den dein Wunschtermin ${dateOnlyDe(c.wished_on)} fällt. Bis dahin verlängert es sich wie gewohnt.${konto ? ` ${deleteAfter}` : ''}`;
    case 'store':
      return (
        'Dein Abo hast du über den App Store oder Google Play abgeschlossen. Solche Abos kann nur der Store beenden: ' +
        'Kündige es bitte auf dem iPhone unter Einstellungen > dein Name > Abonnements oder in Google Play unter Profil > Zahlungen und Abos > Abos. ' +
        'Es endet dann zum Ende des bezahlten Zeitraums.' +
        (konto ? ` ${deleteAfter}` : '')
      );
    case 'trial':
      return `Du nutzt gerade die kostenlose Testphase. Sie endet von selbst am ${c.trial_ends_at ? dayDe(c.trial_ends_at) : ''} und kostet nichts, danach geht es mit Gratis weiter.${konto ? ` ${deleteAfter}` : ' Du musst nichts weiter tun.'}`;
    case 'no_extra':
      return 'In deinem Konto ist keine zusätzliche Firma gebucht, dafür fallen also keine Kosten an. Dein Abo läuft unverändert weiter.';
    case 'immediate':
      return (
        `Fristlose Kündigung: Sie wird mit dem Eingang am ${dayDe(c.received_at)} wirksam, wenn ein wichtiger Grund vorliegt. ` +
        'Wir prüfen deinen Grund und melden uns bei dir. Liegt kein wichtiger Grund vor, gilt deine Kündigung als ordentliche Kündigung ' +
        `zum Ende des bezahlten Zeitraums${periodEnd ? ` am ${periodEnd}` : ''}.` +
        (konto ? ` ${deleteAfter}` : '')
      );
    case 'check':
      return `${abo} wurde von Hand für dich eingerichtet. Wir beenden es zum nächstmöglichen Zeitpunkt und schreiben dir, an welchem Tag es endet.${konto ? ` ${deleteAfter}` : ''}`;
    default:
      return (
        'Zu dieser E-Mail-Adresse läuft bei uns kein bezahltes Abo, es fallen also keine Kosten an. ' +
        'Hast du dich mit einer anderen E-Mail-Adresse angemeldet, kündige bitte noch einmal mit dieser Adresse oder antworte auf diese E-Mail.' +
        (konto ? ` ${deleteAfter}` : '')
      );
  }
}

/**
 * Links, Domains und E-Mail-Adressen in Texten aus dem Kündigungsformular (ohne Anmeldung!) unschädlich machen:
 * So kann niemand über unser echtes Postfach Phishing-Links an fremde Adressen schicken. Domains nur mit
 * kleingeschriebener Endung („evil.example“, nicht „Dr.Müller“ oder „teuer.Kein“); vorher wie nameLinkProbe
 * normalisiert (Vollbreiten-Punkte, unsichtbare Zeichen).
 */
const LINKISH =
  /(?:[A-Za-z][A-Za-z0-9+.-]*:\/\/|[Ww]{3}\.)\S*|[^\s@]+@[^\s@]+|[\p{L}\p{N}][\p{L}\p{N}_-]*(?:\.[\p{L}\p{N}_-]+)*\.[a-z]{2,24}(?![\p{L}\p{N}])(?:[/?#:]\S*)?/gu;
export function withoutLinks(v: unknown): string {
  return typeof v === 'string' ? nameLinkProbe(v).replace(LINKISH, '[Link entfernt]') : '';
}

/** Text aus dem Formular als Zitat („> “) unter den festen Zeilen – ohne Links; leer = keine Zeilen */
function quoted(v: unknown): string[] {
  const t = cleanText(withoutLinks(v));
  return t ? t.split('\n').map((l) => (l ? `> ${l}` : '>')) : [];
}

/**
 * Zur Adresse gibt es kein Konto (also auch keinen Vertrag): Bestätigung OHNE Text aus dem Formular –
 * sonst ließe sich darüber Phishing an beliebige Adressen schicken.
 */
function noAccountMail(c: CancellationInfo) {
  const widerruf = c.kind === 'widerruf';
  const what = widerruf ? 'ein Widerruf' : 'eine Kündigung';
  return {
    fromName: 'LUNAXORA',
    subject: widerruf ? 'Eingangsbestätigung: dein Widerruf bei LUNAXORA' : 'Eingangsbestätigung: deine Kündigung bei LUNAXORA',
    text: [
      'Hallo,',
      '',
      `über lunaxora.de ist ${what} mit dieser E-Mail-Adresse bei uns eingegangen.`,
      '',
      `Eingang: ${dayTimeDe(c.received_at)}`,
      `Vertrag: ${CANCEL_CONTRACTS[c.contract] ?? 'LUNAXORA'}`,
      '',
      'Zu dieser E-Mail-Adresse gibt es bei uns kein LUNAXORA-Konto – es läuft also kein Vertrag, und es fallen keine Kosten an.',
      `Hast du LUNAXORA mit einer anderen E-Mail-Adresse genutzt? Dann schick ${widerruf ? 'den Widerruf' : 'die Kündigung'} bitte noch einmal mit dieser Adresse oder antworte auf diese E-Mail.`,
      'Warst du das nicht? Dann kannst du diese E-Mail einfach ignorieren.',
      '',
      'Viele Grüße',
      'LUNAXORA',
      LUNAXORA_ADDRESS,
    ].join('\n'),
  };
}

/** Eingangsbestätigung: Inhalt der Kündigung, Datum und Uhrzeit des Eingangs, Vertragsende */
export function cancellationMail(c: CancellationInfo) {
  if (c.account === false) return noAccountMail(c);
  if (c.kind === 'widerruf') return lunaxoraWithdrawalMail(c);
  const name = clipChars(oneLine(withoutLinks(c.name)), 100);
  const reason = quoted(c.reason);
  const company = clipChars(oneLine(withoutLinks(c.company)), 120);
  const fristlos = c.kind === 'ausserordentlich';
  return {
    fromName: 'LUNAXORA',
    subject: 'Eingangsbestätigung: deine Kündigung bei LUNAXORA',
    text: [
      `Hallo ${name},`,
      '',
      'deine Kündigung ist bei uns eingegangen.',
      '',
      `Eingang: ${dayTimeDe(c.received_at)}`,
      '',
      'Deine Kündigung:',
      `Name: ${name}`,
      `E-Mail: ${String(c.email ?? '').trim()}`,
      ...(company ? [`Firma: ${company}`] : []),
      `Vertrag: ${CANCEL_CONTRACTS[c.contract] ?? oneLine(c.contract)}`,
      `Art: ${fristlos ? 'Außerordentliche (fristlose) Kündigung' : 'Ordentliche Kündigung'}`,
      `Zeitpunkt: ${fristlos ? 'Sofort (fristlos)' : c.wished_on ? `Zum ${dateOnlyDe(c.wished_on)}` : 'Zum nächstmöglichen Zeitpunkt'}`,
      ...(reason.length ? ['Grund (dein Text, ohne Links):', ...reason] : []),
      '',
      'Wann endet dein Vertrag?',
      cancellationEnd(c),
      '',
      'Eine Kopie dieser E-Mail geht an LUNAXORA. Fragen? Antworte einfach auf diese E-Mail.',
      '',
      'Viele Grüße',
      'LUNAXORA',
      LUNAXORA_ADDRESS,
    ].join('\n'),
  };
}

/** Eingangsbestätigung für den Widerruf (§ 356a Abs. 4 BGB): Inhalt der Erklärung, Datum und Uhrzeit */
function lunaxoraWithdrawalMail(c: CancellationInfo) {
  const name = clipChars(oneLine(withoutLinks(c.name)), 100);
  const company = clipChars(oneLine(withoutLinks(c.company)), 120);
  return {
    fromName: 'LUNAXORA',
    subject: 'Eingangsbestätigung: dein Widerruf bei LUNAXORA',
    text: [
      `Hallo ${name},`,
      '',
      'dein Widerruf ist bei uns eingegangen.',
      '',
      `Eingang: ${dayTimeDe(c.received_at)}`,
      '',
      'Deine Widerrufserklärung:',
      `„${lunaxoraWithdrawalStatement(c.contract)}“`,
      '',
      `Name: ${name}`,
      `E-Mail für diese Bestätigung: ${String(c.email ?? '').trim()}`,
      ...(company ? [`Firma: ${company}`] : []),
      `Vertrag: ${CANCEL_CONTRACTS[c.contract] ?? oneLine(c.contract)}`,
      '',
      'Wie geht es weiter?',
      withdrawalEnd(c),
      '',
      'Eine Kopie dieser E-Mail geht an LUNAXORA. Fragen? Antworte einfach auf diese E-Mail.',
      '',
      'Viele Grüße',
      'LUNAXORA',
      LUNAXORA_ADDRESS,
    ].join('\n'),
  };
}

function handleCancellation(body: Body, deps: Deps): Promise<Response> {
  const copyTo = deps.env('CANCEL_COPY_TO')?.trim() || 'kontakt@lunaxora.de';
  return sendCustomerMail(body, deps, {
    claim: 'contract_cancel_mail',
    mailed: 'contract_cancel_mailed',
    missing: 'missing_cancellation_function',
    recipient: (info) => String(info.email ?? ''),
    copy: () => copyTo,
    build: (info) => cancellationMail(info as unknown as CancellationInfo),
    // Kündigung ohne Konto über der Grenze für alle (Skript 20261221090000_missbrauch.sql): gespeichert, keine Mail
    quiet: ['suppressed'],
  });
}

// ---------------------------------------------------------------------------
// Tester-Anfragen (Skripte 20261216090000_tester_anfragen.sql und
// 20261218090000_tester_mac.sql): Wer vor dem Start testen will, fragt auf
// lunaxora.de/Tester/ an (angemeldet mit dem LUNAXORA-Konto, E-Mail-Adresse aus
// dem Konto), Tom oder Pascal nehmen auf lunaxora.de/Plan/ an, lehnen ab oder
// löschen Spam ohne Mail (nur angemeldet als TESTER_ADMIN_EMAIL). Datenbank nur
// mit dem Server-Schlüssel. Geräte: iPhone, Android, Mac – die Browser-Version
// (lunaxora.de/Web/) gibt es seit dem 5. Dezember 2026 nicht mehr.
// ---------------------------------------------------------------------------

/** Geräte für NEUE Anfragen (wie tester_request_create in 20261218090000_tester_mac.sql) */
const TESTER_DEVICES: Record<string, string> = { iphone: 'iPhone', android: 'Android', mac: 'Mac' };
/** Anzeige gespeicherter Geräte – 'browser' nur noch bei alten Anfragen (vor dem 5. Dezember 2026) */
const TESTER_DEVICE_LABELS: Record<string, string> = { ...TESTER_DEVICES, browser: 'Browser' };
const TESTER_DECIDERS = ['Tom', 'Pascal'];
const TESTER_STATUS = ['approved', 'rejected'];
const TESTER_ADMIN = 'kontakt@lunaxora.de';
const TESTER_PLAN_URL = 'https://lunaxora.de/Plan/';
const TESTER_APK_URL = 'https://lunaxora.de/Tester/lunaxora-beta.apk';
/** Mac-App (Electron, nur Apple-Chip/arm64, ad hoc signiert, noch nicht notarisiert) */
const TESTER_MAC_URL = 'https://lunaxora.de/Tester/lunaxora-mac.dmg';
const TESTER_WAITLIST_URL = 'https://lunaxora.de/#warteliste';
const TESTER_PRO_UNTIL = '28. Februar 2027';
/** Persönlicher Code (LX-XXXX-XXXX); tester_codes erlaubt Großbuchstaben, Ziffern und Bindestriche, 4 bis 40 Zeichen */
const TESTER_CODE = /^[A-Z0-9-]{4,40}$/;
/** Höchstdauer für die Prüfung der Anmeldung beim Auth-Server (Tester-Anfrage) */
const ACCOUNT_AUTH_TIMEOUT_MS = 8000;

/** Rohe Eingaben (String.length) vor dem Säubern: alles darüber wird sofort abgewiesen (E-Mail kommt aus dem Konto) */
const TESTER_RAW_MAX = { name: 400, business: 2000, device: 20 } as const;
/** Namen mit Link oder E-Mail-Adresse (z. B. „paket-info.example/x“, „www.x“, „a@b“, „Max.Muster“, „Hans <b>“) */
const TESTER_NAME_LINK = /[@\/\\<>]|:\/\/|www\.|[\p{L}\p{N}]\.\p{L}{2,}/iu;
/**
 * So sieht der Name aus (nur für TESTER_NAME_LINK, gespeichert wird der Name selbst): Vollbreiten-Zeichen
 * wie „．“ „＠“ „／“ normal (NFKC), unsichtbare Formatzeichen (z. B. weiches Trennzeichen) und kombinierende
 * Zeichen weg, ideografische Punkte „。“ als Punkt – sonst rutscht „paket-info．example“ durch.
 */
const nameLinkProbe = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[\p{Cf}\p{M}]/gu, '')
    .replace(/[。｡]/g, '.');
/** IP aus einem Header: nur Ziffern, a–f, Doppelpunkt und Punkt (IPv4/IPv6) */
const TESTER_IP = /^[0-9a-fA-F:.]{3,45}$/;

/** Zeichen wie Postgres zählen (Emoji = 1), damit die Grenzen hier und in der Datenbank gleich sind */
const chars = (s: string) => [...s].length;

/** Höchstens n Zeichen (nach Codepoints, wie chars – zerschneidet nie ein Emoji) */
const clipChars = (s: string, n: number) => (s.length <= n ? s : [...s].slice(0, n).join(''));

/** Steuerzeichen, Zeilen-/Absatztrenner und unsichtbare Richtungszeichen */
function isControl(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  return (
    c < 0x20 || (c >= 0x7f && c <= 0x9f) || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)
  );
}

/** Eine Zeile: ohne Zeilenumbrüche (keine Tricks in Kopfzeilen wie dem Betreff), Leerraum zusammengefasst */
function oneLine(v: unknown): string {
  if (typeof v !== 'string') return '';
  return [...v]
    .map((ch) => (isControl(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Mehrzeiliger Text: Zeilenumbrüche bleiben (höchstens eine Leerzeile am Stück), sonst wie oneLine */
function cleanText(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(oneLine)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * IP der Person für die Bremse: zuerst cf-connecting-ip (setzt Cloudflare, der Client kann ihn nicht
 * fälschen), sonst der erste Eintrag von x-forwarded-for, sonst keine. Nur Werte, die wie eine IP aussehen.
 */
export function testerClientIp(req: Request): string | null {
  const cf = (req.headers.get('cf-connecting-ip') ?? '').trim();
  if (TESTER_IP.test(cf)) return cf.toLowerCase();
  const xff = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  if (TESTER_IP.test(xff)) return xff.toLowerCase();
  return null;
}

/**
 * Hash der IP für die Bremse (die IP selbst wird nie gespeichert oder geloggt): HMAC-SHA256 mit einem
 * geheimen Schlüssel (TESTER_IP_SALT, sonst der Server-Schlüssel), erste 32 Hex-Zeichen. Ohne IP oder
 * Schlüssel: null (dann greift nur die Bremse für alle).
 */
export async function testerIpHash(req: Request, key: string | null): Promise<string | null> {
  const ip = testerClientIp(req);
  if (!ip || !key) return null;
  const k = await crypto.subtle.importKey('raw', utf8.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', k, utf8.encode(ip));
  return [...new Uint8Array(mac)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

/** "2027-02-28T22:59:59+00:00" -> "28. Februar 2027" (deutsche Zeit) */
function longDayDe(v: unknown): string {
  const d = new Date(typeof v === 'string' ? v : '');
  if (Number.isNaN(d.getTime())) return TESTER_PRO_UNTIL;
  return d.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: 'numeric', month: 'long', year: 'numeric' });
}

export type TesterRequest = { name: string; email: string; business: string; device: string };

/**
 * Neue Anfrage -> Mail an LUNAXORA (Antwort-an: die Person). Die festen Zeilen (Link zur Plan-Seite) stehen
 * VOR dem Freitext, der Freitext ist als Zitat („> “) markiert: So kann er keine eigenen „Annehmen oder
 * ablehnen: …“-Zeilen vortäuschen (Phishing über unsere eigene, echte Mail).
 */
export function testerNotifyMail(r: TesterRequest, receivedAt: Date) {
  const name = clipChars(oneLine(r.name), 100);
  return {
    fromName: 'LUNAXORA',
    subject: `Neue Tester-Anfrage: ${name}`,
    text: [
      'Neue Anfrage zum Testen von LUNAXORA:',
      '',
      `Annehmen oder ablehnen: ${TESTER_PLAN_URL}`,
      `Antworten auf diese E-Mail gehen direkt an ${oneLine(r.email)}.`,
      '',
      `Name: ${name}`,
      `E-Mail: ${oneLine(r.email)}`,
      `Gerät: ${Object.hasOwn(TESTER_DEVICE_LABELS, r.device) ? TESTER_DEVICE_LABELS[r.device] : oneLine(r.device)}`,
      `Eingang: ${dayTimeDe(receivedAt.toISOString())}`,
      '',
      'Was machst du selbstständig? (Text der Person, ungeprüft)',
      ...cleanText(r.business)
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>')),
    ].join('\n'),
  };
}

export type TesterApproval = {
  name: string;
  email: string;
  /** persönlicher Code (nur nötig, wenn es noch kein Konto mit der E-Mail gibt) */
  code: string | null;
  pro_until?: unknown;
  /** Konto mit dieser E-Mail gibt es schon und ist jetzt freigeschaltet */
  account: boolean;
};

const hello = (name: string) => (oneLine(name) ? `Hallo ${clipChars(oneLine(name), 100)},` : 'Hallo,');
const TESTER_SIGNATURE = ['Viele Grüße', 'Tom und Pascal von LUNAXORA', LUNAXORA_ADDRESS];

/** Angenommen: Anleitung für iPhone, Android und Mac (mit den Schritten für die Warnung von macOS), Hinweis auf Tester-Chat + Mitteilungen, persönlicher Code als Ausweg */
export function testerApprovalMail(a: TesterApproval, testflightUrl: string | null) {
  const until = longDayDe(a.pro_until);
  const lines = [hello(a.name), '', 'schön, dass du LUNAXORA vor dem Start testen willst – du bist dabei!', ''];
  if (a.account) {
    lines.push(
      `Dein Konto mit dieser E-Mail ist schon freigeschaltet – Pro hast du bis zum ${until}. Lade dir LUNAXORA herunter und melde dich mit genau dieser E-Mail-Adresse an. Hast du die App schon, öffne sie einfach neu.`,
      '',
      'So bekommst du LUNAXORA:',
    );
  } else {
    lines.push('So bekommst du LUNAXORA:');
  }
  lines.push(
    '',
    testflightUrl
      ? `iPhone (über TestFlight): ${testflightUrl}`
      : 'iPhone: Den Link für TestFlight schicken wir dir, sobald Apple die Testversion freigegeben hat.',
    `Android: ${TESTER_APK_URL}`,
    '(Android fragt einmal, ob dein Browser Apps installieren darf – das bitte erlauben.)',
    `Mac – für Macs mit Apple-Chip (M1 oder neuer): ${TESTER_MAC_URL}`,
    '(Die heruntergeladene Datei öffnen und Lunaxora in den Ordner „Programme“ ziehen. Beim ersten Öffnen warnt macOS, weil die App noch nicht von Apple notarisiert ist – die Meldung einfach schließen, nicht „In den Papierkorb legen“. Dann: Systemeinstellungen → Datenschutz & Sicherheit → ganz nach unten scrollen → bei Lunaxora auf „Trotzdem öffnen“ klicken und mit deinem Mac-Passwort oder Touch ID bestätigen.)',
  );
  if (!a.account) {
    lines.push(
      '',
      `Registriere dich mit genau dieser E-Mail-Adresse (${oneLine(a.email)}) und bestätige sie mit dem Code aus unserer Bestätigungs-Mail – dann bist du sofort drin und hast Pro bis zum ${until}. Hast du schon ein Konto mit dieser Adresse, reicht die Bestätigung.`,
    );
    if (a.code)
      lines.push('', `Nimmst du eine andere E-Mail-Adresse, tippe auf der Warte-Seite auf „Ich bin Tester“ und gib diesen Code ein: ${a.code}`);
  }
  lines.push(
    '',
    'In der App findest du im Menü den Tester-Chat: Dort schreibst du mit allen Testern und direkt mit uns. Schalte unter Profil → Benachrichtigungen die Mitteilungen ein, damit du neue Nachrichten mitbekommst.',
    '',
    'Fehler, Ideen, was dir fehlt? Schreib es in den Tester-Chat oder antworte einfach auf diese E-Mail.',
    '',
    ...TESTER_SIGNATURE,
  );
  return { fromName: 'LUNAXORA', subject: 'Du bist dabei: LUNAXORA vorab testen', text: lines.join('\n') };
}

/**
 * Abgelehnt: freundlich, mit Start am 1. Februar und Link zur Warteliste. Grüßt ohne Namen: Der Name kommt
 * vom Formular (bei älteren Anfragen ohne Konto auch die E-Mail), so trägt eine Absage nie fremden Text an
 * eine fremde Adresse.
 */
export function testerRejectionMail() {
  return {
    fromName: 'LUNAXORA',
    subject: 'Deine Anfrage zum Testen von LUNAXORA',
    text: [
      'Hallo,',
      '',
      'danke für deine Anfrage und dein Interesse an LUNAXORA! Die Testplätze vor dem Start sind begrenzt, deshalb können wir dich diesmal leider nicht dazunehmen.',
      '',
      'Am 1. Februar 2027 startet LUNAXORA für alle – dann kannst du es 14 Tage kostenlos testen. Auf der Warteliste sagen wir dir zum Start Bescheid:',
      TESTER_WAITLIST_URL,
      '',
      ...TESTER_SIGNATURE,
    ].join('\n'),
  };
}

/** Wer bekommt neue Anfragen? (TESTER_NOTIFY_TO, mehrere mit Komma) */
function testerNotifyTo(deps: Deps): string[] | null {
  const list = (deps.env('TESTER_NOTIFY_TO')?.trim() || TESTER_ADMIN)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length && list.length <= MAX_RECIPIENTS && list.every((s) => EMAIL.test(s) && s.length <= 254) ? list : null;
}

/** Öffentlicher TestFlight-Link, nur wenn gesetzt und https */
function testerTestflightUrl(deps: Deps): string | null {
  const u = deps.env('TESTER_TESTFLIGHT_URL')?.trim() ?? '';
  return /^https:\/\/[^\s<>"]+$/.test(u) && u.length <= 300 ? u : null;
}

/** Datenbank-Funktion mit dem Server-Schlüssel -> Ergebnis oder fertige Fehler-Antwort */
async function testerRpc(
  deps: Deps,
  url: string,
  db: Record<string, string>,
  name: string,
  args: Record<string, unknown>,
): Promise<{ data: Record<string, unknown> | null } | { response: Response }> {
  const res = await deps
    .fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers: db, body: JSON.stringify(args) })
    .catch(() => null);
  if (!res?.ok) {
    const detail = res ? (await res.text().catch(() => '')).slice(0, 300) : 'unreachable';
    if (res && (res.status === 404 || /PGRST202|42883/.test(detail))) return { response: json(500, { error: 'missing_tester_function' }) };
    console.error(name, res?.status, detail);
    return { response: json(502, { error: 'db_error' }) };
  }
  const data: unknown = await res.json().catch(() => null);
  return { data: data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null };
}

/**
 * Angemeldetes Konto mit bestätigter E-Mail-Adresse (Prüfung beim Supabase-Auth-Server) -> Adresse (klein)
 * oder fertige Fehler-Antwort: ohne Anmeldung / abgelaufen 401 not_signed_in (Auth-Server 400/403/404),
 * Auth-Server weg, gestört, überlastet (429), nach 8 s ohne Antwort oder Schlüssel abgelehnt (401 vom
 * Gateway – ein Fehler der Einrichtung, nicht der Anmeldung) 502 auth_error mit Zeile im Log,
 * E-Mail nicht bestätigt, anonymes Konto oder keine brauchbare Adresse 403 email_not_confirmed.
 */
async function confirmedAccountEmail(req: Request, deps: Deps, url: string): Promise<{ email: string } | { response: Response }> {
  const auth = req.headers.get('Authorization');
  const apikey = req.headers.get('apikey');
  if (!auth?.startsWith('Bearer ') || auth.length <= 'Bearer '.length || !apikey) return { response: json(401, { error: 'not_signed_in' }) };
  const userRes = await deps
    .fetch(`${url}/auth/v1/user`, {
      headers: { Authorization: auth, apikey },
      signal: AbortSignal.timeout(deps.authTimeoutMs ?? ACCOUNT_AUTH_TIMEOUT_MS),
    })
    .catch(() => null);
  if (!userRes) {
    console.error('tester_request auth', 'unreachable');
    return { response: json(502, { error: 'auth_error' }) };
  }
  if (userRes.status >= 500 || userRes.status === 429 || userRes.status === 401) {
    console.error('tester_request auth', userRes.status);
    void userRes.body?.cancel().catch(() => null);
    return { response: json(502, { error: 'auth_error' }) };
  }
  if (!userRes.ok) {
    void userRes.body?.cancel().catch(() => null);
    return { response: json(401, { error: 'not_signed_in' }) };
  }
  const user = (await userRes.json().catch(() => ({}))) as { email?: unknown; email_confirmed_at?: unknown; is_anonymous?: unknown } | null;
  const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  const confirmed = typeof user?.email_confirmed_at === 'string' && user.email_confirmed_at.trim() !== '';
  if (!confirmed || user?.is_anonymous === true || email.length < 3 || email.length > 254 || !EMAIL.test(email))
    return { response: json(403, { error: 'email_not_confirmed' }) };
  return { email };
}

/** kind "tester_request": Anfrage vom Formular auf lunaxora.de/Tester/ (nur angemeldet, E-Mail aus dem Konto) */
async function handleTesterRequest(req: Request, body: Body, deps: Deps): Promise<Response> {
  // Falle für Bots: sieht aus wie geklappt, es passiert aber nichts
  if (body.website !== undefined && body.website !== null && String(body.website).trim() !== '')
    return json(200, { ok: true, new: true });

  // Größe zuerst, noch vor dem Säubern (Riesen-Eingaben kosten sonst Rechenzeit). body.email zählt nicht.
  for (const field of ['name', 'business', 'device'] as const) {
    const v = body[field];
    if (typeof v === 'string' && v.length > TESTER_RAW_MAX[field]) return json(400, { error: `invalid_${field}` });
  }

  // Name ohne Links und E-Mail-Adressen (er steht im Betreff und in der Mail an LUNAXORA)
  const name = oneLine(body.name);
  if (!name || chars(name) > 100 || TESTER_NAME_LINK.test(name) || TESTER_NAME_LINK.test(nameLinkProbe(name)))
    return json(400, { error: 'invalid_name' });
  const business = cleanText(body.business);
  if (chars(business) < 3 || chars(business) > 500) return json(400, { error: 'invalid_business' });
  const device = typeof body.device === 'string' ? body.device.trim().toLowerCase() : '';
  if (!Object.hasOwn(TESTER_DEVICES, device)) return json(400, { error: 'invalid_device' });

  const url = deps.env('SUPABASE_URL');
  const db = serviceHeaders(deps);
  if (!url || !db) return json(500, { error: 'missing_config' });
  const cfg = mailConfig(deps);
  if ('error' in cfg) return json(cfg.status, { error: cfg.error });
  const notifyTo = testerNotifyTo(deps);
  if (!notifyTo) return json(500, { error: 'invalid_notify_to' });

  // Wer ist angemeldet? Die E-Mail-Adresse kommt aus dem Konto (bestätigt), nie aus dem Formular.
  // Vorher kein Zugriff auf die Datenbank.
  const account = await confirmedAccountEmail(req, deps, url);
  if ('response' in account) return account.response;
  const email = account.email;

  const created = await testerRpc(deps, url, db, 'tester_request_create', {
    p_name: name,
    p_email: email,
    p_business: business,
    p_device: device,
    p_ip_hash: await testerIpHash(req, deps.env('TESTER_IP_SALT')?.trim() || serviceKey(deps)),
  });
  if ('response' in created) return created.response;
  const r = created.data;
  if (r?.error === 'too_many') return json(429, { error: 'too_many' });
  if (r?.error === 'invalid') return json(400, { error: 'invalid' });
  if (r?.ok !== true) {
    console.error('tester_request_create', JSON.stringify(r).slice(0, 300));
    return json(502, { error: 'db_error' });
  }
  // Schon angefragt (dieselbe Konto-Adresse): nichts verschicken
  if (r.new !== true) return json(200, { ok: true, new: false });

  const now = deps.now?.() ?? new Date();
  const m = testerNotifyMail({ name, email, business, device }, now);
  const sent = await deliver(
    cfg,
    { fromName: m.fromName, to: notifyTo, replyTo: email, subject: m.subject, text: m.text, attachments: [] },
    deps,
    now,
  );
  // Scheitert die Benachrichtigung: trotzdem 200 – die Anfrage ist gespeichert und steht auf lunaxora.de/Plan/
  // (im Log nur der Status, keine Angaben zur Person)
  if ('response' in sent) console.error('tester_request: Benachrichtigung fehlgeschlagen', sent.response.status);
  return json(200, { ok: true, new: true });
}

/** Spam auf lunaxora.de/Plan/: offene oder abgelehnte Anfrage löschen, ohne Mail (angenommene bleiben) */
async function deleteTesterSpam(deps: Deps, url: string, db: Record<string, string>, id: string): Promise<Response> {
  const deleted = await testerRpc(deps, url, db, 'tester_request_delete', { p_id: id });
  if ('response' in deleted) return deleted.response;
  const d = deleted.data;
  if (d?.ok === true) return json(200, { ok: true, status: 'deleted' });
  if (d?.error === 'not_found') return json(404, { error: 'not_found' });
  if (d?.error === 'already_decided') return json(409, { error: 'already_decided', status: d.status ?? null });
  console.error('tester_request_delete', JSON.stringify({ ok: d?.ok ?? null, error: d?.error ?? null }).slice(0, 300));
  return json(502, { error: 'db_error' });
}

/** kind "tester_decision": annehmen oder ablehnen (oder mit spam: true ohne Mail löschen) auf lunaxora.de/Plan/ (nur TESTER_ADMIN_EMAIL) */
async function handleTesterDecision(req: Request, body: Body, deps: Deps): Promise<Response> {
  const url = deps.env('SUPABASE_URL');
  if (!url) return json(500, { error: 'missing_config' });

  // Zuerst: Wer ist angemeldet? Vorher kein Zugriff auf die Datenbank.
  const auth = req.headers.get('Authorization');
  const apikey = req.headers.get('apikey');
  if (!auth?.startsWith('Bearer ') || auth.length <= 'Bearer '.length || !apikey) return json(401, { error: 'not_signed_in' });
  const userRes = await deps.fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey } }).catch(() => null);
  if (!userRes) return json(502, { error: 'auth_error' });
  if (!userRes.ok) return json(userRes.status >= 500 ? 502 : 401, { error: userRes.status >= 500 ? 'auth_error' : 'not_signed_in' });
  const user = (await userRes.json().catch(() => ({}))) as { email?: unknown };
  const admin = (deps.env('TESTER_ADMIN_EMAIL')?.trim() || TESTER_ADMIN).toLowerCase();
  const who = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!who || who !== admin) return json(403, { error: 'forbidden' });

  const id = typeof body.id === 'string' && UUID.test(body.id.trim()) ? body.id.trim().toLowerCase() : null;
  const by = typeof body.by === 'string' ? body.by.trim() : '';
  // Spam: nur genau true (nicht "true"); dann zählt approve nicht
  const spam = body.spam === true;
  if (!id || (!spam && typeof body.approve !== 'boolean') || !TESTER_DECIDERS.includes(by)) return json(400, { error: 'invalid' });

  const db = serviceHeaders(deps);
  if (!db) return json(500, { error: 'missing_config' });
  if (spam) return deleteTesterSpam(deps, url, db, id);
  // Ohne Mail-Einstellungen gar nicht erst entscheiden (sonst gespeichert, aber keine Mail)
  const cfg = mailConfig(deps);
  if ('error' in cfg) return json(cfg.status, { error: cfg.error });

  const decided = await testerRpc(deps, url, db, 'tester_request_decide', { p_id: id, p_approve: body.approve, p_by: by });
  if ('response' in decided) return decided.response;
  const d = decided.data;
  if (d?.error === 'not_found') return json(404, { error: 'not_found' });
  if (d?.error === 'invalid') return json(400, { error: 'invalid' });
  if (d?.error === 'already_decided') return json(409, { error: 'already_decided', status: d.status ?? null });
  const status = d?.ok === true && typeof d.status === 'string' && TESTER_STATUS.includes(d.status) ? d.status : null;
  if (!d || !status) {
    // ohne Name und E-Mail im Log
    console.error('tester_request_decide', JSON.stringify({ ok: d?.ok ?? null, status: d?.status ?? null, error: d?.error ?? null }).slice(0, 300));
    return json(502, { error: 'db_error' });
  }

  // Entscheidung ist gespeichert – ab hier heißt jeder Fehler: „Mail nochmal senden“
  const to = typeof d.email === 'string' ? d.email.trim().toLowerCase() : '';
  const name = clipChars(oneLine(d.name), 100);
  const account = d.account === true;
  const code = typeof d.code === 'string' && TESTER_CODE.test(d.code.trim()) ? d.code.trim() : null;
  if (!EMAIL.test(to) || to.length > 254 || (status === 'approved' && !account && !code)) {
    console.error('tester_request_decide: E-Mail oder Code unbrauchbar', id);
    return json(502, { error: 'mail_failed', status });
  }
  const m =
    status === 'approved'
      ? testerApprovalMail({ name, email: to, code, pro_until: d.pro_until, account }, testerTestflightUrl(deps))
      : testerRejectionMail();
  const now = deps.now?.() ?? new Date();
  const sent = await deliver(
    cfg,
    { fromName: m.fromName, to: [to], replyTo: TESTER_ADMIN, subject: m.subject, text: m.text, attachments: [] },
    deps,
    now,
  );
  if ('response' in sent) {
    console.error('tester_decision Mail', sent.response.status);
    return json(502, { error: 'mail_failed', status });
  }

  // vermerken (Fehler hier ändern nichts mehr am Versand)
  const marked = await deps
    .fetch(`${url}/rest/v1/rpc/tester_request_mailed`, { method: 'POST', headers: db, body: JSON.stringify({ p_id: id }) })
    .catch((e) => e);
  if (!(marked instanceof Response) || !marked.ok) console.error('tester_request_mailed', marked);
  return json(200, { ok: true, status, mailed: true });
}

export async function handleRequest(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  let parsed: Body | null;
  try {
    parsed = await req.json();
  } catch {
    parsed = null;
  }
  // Eingangsbestätigung für den Online-Widerruf: kommt vom Kunden, ohne Lunaxora-Anmeldung
  if (parsed && typeof parsed === 'object' && parsed.kind === 'withdrawal') return handleWithdrawal(parsed, deps);
  // Auftragsbestätigung nach der Online-Annahme: ebenfalls vom Kunden
  if (parsed && typeof parsed === 'object' && parsed.kind === 'acceptance') return handleAcceptance(parsed, deps);
  // Kündigungsbestätigung („Verträge hier kündigen“): ebenfalls ohne Anmeldung
  if (parsed && typeof parsed === 'object' && parsed.kind === 'cancellation') return handleCancellation(parsed, deps);
  // Tester-Anfrage von lunaxora.de/Tester/: nur angemeldet mit bestätigter E-Mail (prüft die Funktion selbst), Mail nur an LUNAXORA
  if (parsed && typeof parsed === 'object' && parsed.kind === 'tester_request') return handleTesterRequest(req, parsed, deps);
  // Tester annehmen/ablehnen/als Spam löschen von lunaxora.de/Plan/: nur angemeldet als TESTER_ADMIN_EMAIL (prüft die Funktion selbst)
  if (parsed && typeof parsed === 'object' && parsed.kind === 'tester_decision') return handleTesterDecision(req, parsed, deps);

  // Angemeldet? (Prüfung beim Supabase-Auth-Server)
  const auth = req.headers.get('Authorization');
  const apikey = req.headers.get('apikey');
  const url = deps.env('SUPABASE_URL');
  if (!auth?.startsWith('Bearer ') || !apikey || !url) return json(401, { error: 'not_signed_in' });
  const userRes = await deps.fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
  if (!userRes.ok) return json(401, { error: 'not_signed_in' });
  const user = (await userRes.json().catch(() => ({}))) as {
    id?: string;
    email?: string;
    email_confirmed_at?: unknown;
    is_anonymous?: unknown;
  };

  if (!parsed || typeof parsed !== 'object') return json(400, { error: 'invalid_body' });
  const body: Body = parsed;

  // Nur mit bestätigter E-Mail-Adresse und ohne anonymes Konto (sonst ließen sich Wegwerf-Konten zum Verschicken nutzen)
  const accountEmail = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  const confirmed = typeof user.email_confirmed_at === 'string' && user.email_confirmed_at.trim() !== '';
  if (!confirmed || user.is_anonymous === true || !EMAIL.test(accountEmail)) return json(403, { error: 'email_not_confirmed' });

  const isInvite = body.kind === 'invite';
  const db = { Authorization: auth, apikey, 'Content-Type': 'application/json', ...companyHeader(req) };

  // Datenschutz-Link: Empfänger und Text aus der Einladung des Nutzers (RLS)
  let invite: { email: string; token: string; expires_at: string } | null = null;
  if (isInvite) {
    const id = typeof body.invite_id === 'string' && UUID.test(body.invite_id) ? body.invite_id : null;
    if (!id) return json(400, { error: 'invalid_invite' });
    const invRes = await deps.fetch(
      `${url}/rest/v1/customer_invites?id=eq.${id}&select=email,token,expires_at,completed_at`,
      { headers: db },
    );
    if (!invRes.ok) {
      const detail = (await invRes.text().catch(() => '')).slice(0, 300);
      if (invRes.status === 404 || /PGRST205|42P01/.test(detail)) return json(500, { error: 'missing_invite_table' });
      console.error('customer_invites', invRes.status, detail);
      return json(502, { error: 'invite_error', detail });
    }
    const rows = ((await invRes.json().catch(() => [])) as { email: string; token: string; expires_at: string; completed_at: string | null }[]) ?? [];
    const row = rows[0];
    if (!row) return json(404, { error: 'invite_not_found' });
    if (row.completed_at) return json(409, { error: 'invite_done' });
    invite = row;
  }
  const checked = invite ? null : validate(body);
  if (checked && 'error' in checked) return json(400, { error: checked.error });

  // Weg A: eigenes Postfach (SMTP), Weg B: Resend
  const cfg = mailConfig(deps);
  if ('error' in cfg) return json(cfg.status, { error: cfg.error });
  const svc = serviceHeaders(deps);
  if (!svc) return json(500, { error: 'missing_service_key' });

  // Für welche Firma? (Kopfzeile x-lunaxora-company, geprüft in der Datenbank)
  const wsRes = await deps
    .fetch(`${url}/rest/v1/rpc/nexora_workspace`, { method: 'POST', headers: db, body: '{}' })
    .catch(() => null);
  const company = wsRes?.ok ? await wsRes.json().catch(() => null) : null;
  if (typeof company !== 'string' || !UUID.test(company)) {
    console.error('nexora_workspace', wsRes?.status);
    return json(502, { error: 'workspace_error' });
  }

  // Recht im Team: Dokumente (Datenschutz-Link und Bewertungen: Kunden)
  const area = isInvite || checked?.kind === 'review' ? 'kunden' : 'dokumente';
  const mayRes = await deps
    .fetch(`${url}/rest/v1/rpc/nexora_may`, { method: 'POST', headers: db, body: JSON.stringify({ p_area: area, p_level: 'write' }) })
    .catch(() => null);
  if (mayRes?.ok) {
    if ((await mayRes.json().catch(() => null)) !== true) return json(403, { error: 'role_forbidden', area });
  } else if (!mayRes || mayRes.status !== 404) {
    // 404 = Team-Skript fehlt (dann gibt es auch keine Rollen)
    return json(502, { error: 'role_check_error' });
  }

  // Startsperre (bis zum Start nur Tester, Admin-Konten und alte Konten): Konten auf der Warteseite verschicken nichts
  const launchRes = await deps
    .fetch(`${url}/rest/v1/rpc/launch_status`, { method: 'POST', headers: db, body: '{}' })
    .catch(() => null);
  if (launchRes?.ok) {
    const l = (await launchRes.json().catch(() => null)) as { open?: unknown } | null;
    if (l?.open === false) return json(403, { error: 'not_launched' });
  } else if (!launchRes || launchRes.status !== 404) {
    // 404 = Skript 20261213090000_vorab_zugang.sql fehlt (dann gibt es keine Startsperre)
    console.error('launch_status', launchRes?.status);
    return json(502, { error: 'launch_check_error' });
  }

  // Abo: E-Mails nur mit Pro (Testphase mit kleiner Bremse). Der Datenschutz-Link geht in jedem Abo, im Gratis-Abo mit kleiner Bremse.
  let small = false;
  const planRes = await deps
    .fetch(`${url}/rest/v1/rpc/my_plan`, { method: 'POST', headers: db, body: '{}' })
    .catch(() => null);
  if (planRes?.ok) {
    const info = (await planRes.json().catch(() => null)) as { plan?: string } | null;
    const plan = info?.plan || 'free';
    if (plan === 'free' && !isInvite) return json(402, { error: 'pro_required' });
    small = plan === 'free' || plan === 'trial';
  } else if (!planRes || planRes.status !== 404) {
    return json(502, { error: 'plan_error' });
  }

  // Absender und Antwort-an nur aus den Firmendaten (nie aus der App)
  const bizRes = await deps
    .fetch(`${url}/rest/v1/business_settings?user_id=eq.${company}&select=company_name,owner_name,email`, { headers: svc })
    .catch(() => null);
  if (!bizRes?.ok) {
    console.error('business_settings', bizRes?.status);
    return json(502, { error: 'company_error' });
  }
  const biz = (((await bizRes.json().catch(() => [])) as { company_name?: unknown; owner_name?: unknown; email?: unknown }[]) ?? [])[0];
  const name = senderName(biz);
  if (!name) return json(400, { error: 'missing_company_name' });
  if (claimsLunaxora(name) && !accountEmail.endsWith('@lunaxora.de')) return json(400, { error: 'company_name_reserved' });
  const bizEmail = typeof biz?.email === 'string' ? biz.email.trim() : '';
  const replyTo = EMAIL.test(bizEmail) && bizEmail.length <= 320 ? bizEmail : accountEmail;

  const msg = invite
    ? ((inv: { email: string; token: string; expires_at: string }) => {
        const base = deps.env('INVITE_URL')?.trim() || 'https://lunaxora.de/Kunde';
        const m = inviteMail({ fromName: name, token: inv.token, expiresAt: inv.expires_at, base });
        return {
          to: [inv.email],
          subject: m.subject,
          text: m.text,
          kind: 'invite',
          documentId: null as string | null,
          attachments: [] as { filename: string; content: string }[],
        };
      })(invite)
    : { ...checked!, text: `${checked!.text}\n\n--\n${viaFooter(name)}` };

  // Dokument muss zur Firma gehören (sonst zählt das Protokoll nicht)
  if (msg.documentId) {
    const docRes = await deps
      .fetch(`${url}/rest/v1/documents?id=eq.${msg.documentId}&user_id=eq.${company}&select=id`, { headers: svc })
      .catch(() => null);
    if (!docRes?.ok) return json(502, { error: 'log_error' });
    const rows = ((await docRes.json().catch(() => [])) as unknown[]) ?? [];
    if (!rows.length) return json(400, { error: 'invalid_document' });
  }

  // Bremse: Wie viele E-Mails hat die Firma in der letzten Stunde / am letzten Tag verschickt?
  const now = deps.now?.() ?? new Date();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const logRes = await deps
    .fetch(`${url}/rest/v1/email_log?select=created_at&user_id=eq.${company}&created_at=gte.${encodeURIComponent(since)}`, {
      headers: svc,
    })
    .catch(() => null);
  if (!logRes?.ok) {
    const detail = logRes ? (await logRes.text().catch(() => '')).slice(0, 300) : 'unreachable';
    if (logRes && (logRes.status === 404 || /PGRST205|42P01/.test(detail))) return json(500, { error: 'missing_log_table' });
    console.error('email_log', logRes?.status, detail);
    return json(502, { error: 'log_error', detail });
  }
  const sent = ((await logRes.json().catch(() => [])) as { created_at: string }[]) ?? [];
  const hourAgo = now.getTime() - 60 * 60 * 1000;
  const perDay = small ? PER_DAY_SMALL : PER_DAY;
  const perHour = small ? PER_HOUR_SMALL : PER_HOUR;
  if (sent.length >= perDay) return json(429, { error: 'too_many_today', trial: small, limit: perDay });
  if (sent.filter((s) => new Date(s.created_at).getTime() >= hourAgo).length >= perHour)
    return json(429, { error: 'too_many_this_hour', trial: small, limit: perHour });

  // Erst ins Protokoll, dann verschicken – klappt das Protokoll nicht, geht nichts raus
  const logged = await deps
    .fetch(`${url}/rest/v1/email_log`, {
      method: 'POST',
      headers: { ...svc, Prefer: 'return=representation' },
      body: JSON.stringify({
        user_id: company,
        document_id: msg.documentId,
        kind: msg.kind,
        to_email: clipChars(msg.to.join(', '), 320),
        subject: msg.subject,
      }),
    })
    .catch(() => null);
  const logId = logged?.ok ? (((await logged.json().catch(() => [])) as { id?: string }[])[0]?.id ?? null) : null;
  if (!logged?.ok) {
    console.error('email_log insert', logged?.status, logged ? (await logged.text().catch(() => '')).slice(0, 300) : 'unreachable');
    return json(502, { error: 'log_error' });
  }

  // Verschicken
  const delivered = await deliver(
    cfg,
    {
      fromName: viaName(name),
      to: msg.to,
      replyTo,
      subject: msg.subject,
      text: msg.text,
      attachments: msg.attachments,
    },
    deps,
    now,
  );
  const logUrl = logId && UUID.test(logId) ? `${url}/rest/v1/email_log?id=eq.${logId}` : null;
  if ('response' in delivered) {
    // nicht verschickt -> Eintrag wieder raus (zählt nicht, steht nicht in der Liste)
    if (logUrl) await deps.fetch(logUrl, { method: 'DELETE', headers: svc }).catch(() => null);
    return delivered.response;
  }
  const providerId = delivered.id;
  if (logUrl && providerId) {
    const marked = await deps
      .fetch(logUrl, { method: 'PATCH', headers: { ...svc, Prefer: 'return=minimal' }, body: JSON.stringify({ provider_id: providerId }) })
      .catch((e) => e);
    if (!(marked instanceof Response) || !marked.ok) console.error('email_log provider_id', marked);
  }

  return json(200, { id: providerId, to: msg.to });
}

// Im Supabase-Edge-Runtime (Deno) starten; in Tests wird nur handleRequest benutzt.
declare const Deno:
  | {
      serve?: (h: (req: Request) => Promise<Response>) => void;
      env: { get(key: string): string | undefined };
      connectTls: (o: { hostname: string; port: number }) => Promise<SmtpConn>;
    }
  | undefined;
if (typeof Deno !== 'undefined' && Deno?.serve) {
  Deno.serve((req) =>
    handleRequest(req, { env: (k) => Deno!.env.get(k), fetch, connectTls: (o) => Deno!.connectTls(o) }),
  );
}
