/** E-Mail-Adressen – reine Logik (mit Unit-Tests) */

/** Mehrere Adressen erlaubt (Komma/Semikolon) */
export function splitRecipients(to: string): string[] {
  return to
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export const validEmail = (v: string) => /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(v);

/**
 * Verständlicher Text zu Fehlern der Server-Funktion "mail", die nichts mit der Einrichtung zu tun haben
 * (Prüfung 6.12.2026: bestätigte E-Mail, Startsperre, Absender aus den Firmendaten, Bremse) – sonst null.
 */
export function mailErrorText(code: string | undefined, limit?: number): string | null {
  switch (code) {
    case 'email_not_confirmed':
      return 'Bitte bestätige zuerst deine E-Mail-Adresse – erst dann kannst du E-Mails über LUNAXORA verschicken.';
    case 'not_launched':
      return 'E-Mails verschicken geht erst ab dem Start von LUNAXORA.';
    case 'missing_company_name':
      return 'Bitte trag zuerst deinen Firmennamen (oder deinen Namen) in den Firmendaten ein – er steht als Absender in der E-Mail.';
    case 'company_name_reserved':
      return 'Dein Firmenname darf nicht „LUNAXORA“ enthalten – sonst sähe die E-Mail aus, als käme sie von uns. Bitte ändere ihn in den Firmendaten.';
    case 'company_error':
      return 'Deine Firmendaten konnten gerade nicht geladen werden. Versuch es gleich noch einmal.';
    case 'launch_check_error':
      return 'Der Server ist gerade nicht erreichbar. Versuch es gleich noch einmal.';
    case 'too_many_this_hour':
      return `Du hast in der letzten Stunde schon ${limit ?? 20} E-Mails verschickt. Bitte später noch einmal.`;
    case 'too_many_today':
      return `Für heute ist die Grenze von ${limit ?? 100} E-Mails erreicht.`;
    default:
      return null;
  }
}
