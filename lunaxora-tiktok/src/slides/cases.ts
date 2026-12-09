/* Daten der Serie „Was bleibt wirklich übrig?“ – vereinfachte Beispielrechnungen pro Monat (netto, gerundet).
   Neue Branche = neuen Eintrag anlegen und rendern. Die Rechnung wird beim Rendern geprüft. */
export type Case = {
  id: string;
  part: number;
  role: string;
  visual: "lena" | "max" | string; // Raum aus der Video-Serie oder ein Emoji
  umsatz: number;
  umsatzSub: string;
  abzuege: { label: string; sub: string; value: number }[];
  bleibt: number;
  spoiler: string;
  pain: [string, string];
  perJob: string;
  job: { label: string; amount: number; mine: number };
};

export const CASES: Case[] = [
  {
    id: "friseurin", part: 1, role: "Friseurin", visual: "lena",
    umsatz: 4000, umsatzSub: "netto · Haarschnitte, Farbe, Produkte",
    abzuege: [
      { label: "Betriebskosten", sub: "Stuhlmiete, Material, Versicherung", value: 1400 },
      { label: "Kranken- & Pflegeversicherung", sub: "zahlst du komplett selbst", value: 560 },
      { label: "Altersvorsorge", sub: "keiner zahlt sie für dich", value: 260 },
      { label: "Rücklage Einkommensteuer", sub: "kommt sonst als Nachzahlung", value: 250 },
    ],
    bleibt: 1530, spoiler: "weniger als die Hälfte.",
    pain: ["Die meisten merken das erst bei der", "Steuer-Nachzahlung."],
    perJob: "jedem Kunden", job: { label: "Schnitt + Farbe", amount: 95, mine: 37 },
  },
  {
    id: "gartenservice", part: 2, role: "Gartenservice", visual: "🌿",
    umsatz: 5000, umsatzSub: "netto · Pflege, Hecke, Rasen",
    abzuege: [
      { label: "Betriebskosten", sub: "Transporter, Sprit, Geräte, Entsorgung", value: 1900 },
      { label: "Kranken- & Pflegeversicherung", sub: "zahlst du komplett selbst", value: 670 },
      { label: "Altersvorsorge", sub: "keiner zahlt sie für dich", value: 310 },
      { label: "Rücklage Einkommensteuer", sub: "kommt sonst als Nachzahlung", value: 310 },
    ],
    bleibt: 1810, spoiler: "fast zwei Drittel sind weg.",
    pain: ["Sprit, Geräte, Reparaturen – und am Ende fehlt", "das Geld für die Steuer."],
    perJob: "jedem Auftrag", job: { label: "Hecke schneiden", amount: 240, mine: 86 },
  },
  {
    id: "fotograf", part: 3, role: "Fotograf", visual: "📷",
    umsatz: 4500, umsatzSub: "netto · Shootings, Hochzeiten, Bildrechte",
    abzuege: [
      { label: "Betriebskosten", sub: "Technik, Software, Fahrten, Versicherung", value: 1100 },
      { label: "Kranken- & Pflegeversicherung", sub: "zahlst du komplett selbst", value: 730 },
      { label: "Altersvorsorge", sub: "keiner zahlt sie für dich", value: 340 },
      { label: "Rücklage Einkommensteuer", sub: "kommt sonst als Nachzahlung", value: 370 },
    ],
    bleibt: 1960, spoiler: "über 2.500 € sind weg.",
    pain: ["Im Sommer viel Geld, im Winter leer – und dann kommt", "die Nachzahlung."],
    perJob: "jedem Shooting", job: { label: "Portrait-Shooting", amount: 350, mine: 152 },
  },
  {
    id: "nachhilfe", part: 4, role: "Nachhilfe", visual: "📚",
    umsatz: 2000, umsatzSub: "Kleinunternehmer · 80 Std. à 25 €",
    abzuege: [
      { label: "Betriebskosten", sub: "Material, Fahrten, Werbung", value: 150 },
      { label: "Kranken- & Pflegeversicherung", sub: "der größte Brocken!", value: 400 },
      { label: "Altersvorsorge", sub: "keiner zahlt sie für dich", value: 185 },
      { label: "Rücklage Einkommensteuer", sub: "überraschend klein", value: 120 },
    ],
    bleibt: 1145, spoiler: "die Krankenkasse frisst mehr als die Steuer.",
    pain: ["Viele rechnen nur mit der Steuer – und vergessen", "die Krankenkasse."],
    perJob: "jeder Stunde", job: { label: "Doppelstunde Mathe", amount: 50, mine: 29 },
  },
];
