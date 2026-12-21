// Unit-Tests: Text für die PDF-Standardschrift (WinAnsi) – Sonderbuchstaben werden lesbar umgeschrieben statt gelöscht. Start: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PDFDocument, StandardFonts } from 'pdf-lib';

import { safe } from '../../src/features/documents/pdf.ts';

test('Namen mit ş, ł, č, ř bleiben vollständig lesbar', () => {
  assert.equal(safe('Şahin'), 'Sahin');
  assert.equal(safe('Łukasz Kowalski'), 'Lukasz Kowalski');
  assert.equal(safe('Antonín Dvořák'), 'Antonín Dvorák');
  assert.equal(safe('Čapek, Ďurovič'), 'Capek, Durovic');
  assert.equal(safe('Yılmaz Ağaoğlu, İstanbul'), 'Yilmaz Agaoglu, Istanbul');
  assert.equal(safe('Đorđević, Ştefan Țiriac'), 'Dordevic, Stefan Tiriac');
  assert.equal(safe('ul. Świętokrzyska 5, Łódź'), 'ul. Swietokrzyska 5, Lódz');
  assert.equal(safe('Nguyễn Văn Đức'), 'Nguyen Van Duc');
});

test('Ungarisch ő/ű wird zu ö/ü', () => {
  assert.equal(safe('Erdős Győző, Kőszegi Űrhajó'), 'Erdös Gyözö, Köszegi Ürhajó');
});

test('Umlaute, ß, € und WinAnsi-Zeichen bleiben unverändert', () => {
  const text = 'Äpfel Öl Übermaß – „Größe“ 12,50 € • Š š Ž ž Œ œ ø Ø æ ð þ';
  assert.equal(safe(text), text);
  assert.equal(safe('Straße 1\nMüller'), 'Straße 1\nMüller');
});

test('zerlegte Umlaute (macOS, u + ¨) werden zu „ü“ statt „u“', () => {
  assert.equal(safe('Mu\u0308ller'), 'Müller');
  assert.equal(safe('A\u0308rger'), 'Ärger');
});

test('Leerzeichen, Striche und Unlesbares', () => {
  assert.equal(safe('12\u202f000\u2009€'), '12 000 €');
  assert.equal(safe('\u22125 % \u2011 Rabatt\u2010Code'), '-5 % - Rabatt-Code');
  assert.equal(safe('a\tb\r\nc'), 'a b\nc');
  assert.equal(safe('ẞ'), 'SS');
  assert.equal(safe('ﬁnal'), 'final');
  assert.equal(safe('Danke 🎉👍'), 'Danke ');
  assert.equal(safe('Москва 北京'), ' ');
});

test('Brüche und Hochzahlen ergeben keine falschen Zahlen', () => {
  assert.equal(safe('⅓ Anzahlung'), '1/3 Anzahlung');
  assert.equal(safe('1\u20442 Tag, 2\u22153'), '1/2 Tag, 2/3');
  assert.equal(safe('½ ¼ ¾ m² m³'), '½ ¼ ¾ m² m³');
  assert.equal(safe('10⁶ Stück'), '10^6 Stück');
  assert.equal(safe('CO₂'), 'CO2');
});

test('weitere Buchstaben ohne Zerlegung', () => {
  assert.equal(safe('Məmmədov, Əliyev'), 'Mammadov, Aliyev');
  assert.equal(safe('Oʻzbekiston'), "O'zbekiston");
  assert.equal(safe('5 μm'), '5 µm');
});

test('Helvetica kann jeden umgeschriebenen Text zeichnen', async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage();
  const samples = ['Şahin Łukasz Dvořák Ağaoğlu Đorđević Nguyễn ő ű ẞ ﬁ 🎉 Москва ⅓ 10⁶ Məmmədov Oʻzbek μm', 'Mu\u0308ller 12\u202f000 €'];
  for (const s of samples) {
    const line = safe(s).replace(/\n/g, ' ');
    assert.doesNotThrow(() => font.widthOfTextAtSize(line, 10));
    assert.doesNotThrow(() => page.drawText(line, { x: 10, y: 10, size: 10, font }));
  }
});
