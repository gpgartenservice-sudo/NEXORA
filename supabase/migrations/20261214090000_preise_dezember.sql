-- Neue Preise ab 2.12.2026: Business 60 € im Monat / 600 € im Jahr, Teams 250 € im Monat / 2.500 € im Jahr.
-- Pro bleibt bei 23,99 € / 239,90 €. Nur für die Auswertung „Einnahmen je Kunde“ (kosten.abo_monat);
-- was ein Kunde wirklich zahlt, steht in Stripe bzw. im App Store.
-- Voraussetzung: 20261128090000_teams.sql. Ohne Kosten-Übersicht (Skript 20261122090000_einnahmen.sql) tut es nichts.

do $$
begin
  if to_regclass('kosten.abo_preise') is not null then
    insert into kosten.abo_preise (stufe, intervall, eur) values
      ('business', 'month', 60.00),
      ('business', 'year', 600.00),
      ('teams', 'month', 250.00),
      ('teams', 'year', 2500.00)
    on conflict (stufe, intervall) do update set eur = excluded.eur;
  end if;
end;
$$;
