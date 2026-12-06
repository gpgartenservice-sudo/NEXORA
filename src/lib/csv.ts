/**
 * CSV für Excel/LibreOffice (Semikolon als Trenner) – reine Logik, gemeinsam für alle Exporte
 * (Stunden, Rechnungen, Ausgaben; Tests: tests/unit/missbrauch.test.mjs).
 *
 * Schutz vor Formeln (Sicherheitsprüfung 6.12.2026): Namen, Notizen, Kunden und Titel kommen auch
 * von anderen (Mitarbeiter, Kundenformular). Fängt ein Wert mit = + - @ (auch in Vollbreite), Tab
 * oder Zeilenumbruch an, würde Excel ihn als Formel ausführen (z. B. =HYPERLINK(…) schickt
 * Nachbarzellen an fremde Server). Solche Werte bekommen ein ' davor – echte Zahlen wie „-12,50“
 * bleiben Zahlen. Zeilenumbrüche werden zu Leerzeichen (kein Wert kann eine Zeile einschieben),
 * übrige Steuerzeichen fallen weg.
 */

const FORMULA_START = /^[\s\u00a0]*[=+\-@\uff1d\uff0b\uff0d\uff20]/;
const PLAIN_NUMBER = /^[+-]?\d+(?:[.,]\d+)*$/;

/** Ein Wert als CSV-Zelle (Semikolon-Trenner): ohne Formel-Anfang, ohne Zeilenumbrüche, bei Bedarf in Anführungszeichen */
export function csvCell(value: string | number | null | undefined): string {
  let s = value == null ? '' : String(value);
  s = s
    .replace(/\r\n|\r|\n|\u2028|\u2029/g, ' ')
    .replace(/\t/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '');
  if (FORMULA_START.test(s) && !PLAIN_NUMBER.test(s.trim())) s = `'${s}`;
  return /[";]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Ganze Tabelle: UTF-8 mit BOM (damit Excel Umlaute richtig zeigt), Zeilen mit CRLF */
export function csvTable(rows: (string | number | null | undefined)[][]): string {
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
