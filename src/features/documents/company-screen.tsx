import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TextField } from '@/components/auth/text-field';
import { Screen } from '@/components/layout/screen';
import { Reveal } from '@/components/motion/reveal';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/segmented';
import { ToggleRow } from '@/components/ui/toggle-row';
import { Colors, Spacing } from '@/constants/theme';
import { profilePrefillAllowed } from '@/features/companies/company-logic';
import { useCompanies } from '@/features/companies/company-provider';
import { validReviewUrl } from '@/features/dunning/dunning-logic';
import { LegalFormInput } from '@/features/onboarding/legal-form-input';
import { legalFormInfo } from '@/features/onboarding/options';
import { TourTarget, TutorialButton, useAreaTutorial } from '@/features/tutorial/tour-target';
import { validateEmail } from '@/lib/validation';
import { useAuth } from '@/providers/auth-provider';
import { useProfile } from '@/providers/profile-provider';

import { LEGAL_KEYS, legalFooterLines, legalNameHint, missingSellerFields, type Seller, type SellerLegalForm } from './document-logic';
import { useDocuments } from './documents-provider';
import { LogoCard } from './logo-card';

type Draft = Record<
  | 'company_name'
  | 'owner_name'
  | 'street'
  | 'zip'
  | 'city'
  | 'phone'
  | 'email'
  | 'website'
  | 'tax_number'
  | 'vat_id'
  | 'bank_name'
  | 'iban'
  | 'bic'
  | 'payment_days'
  | 'offer_validity_days'
  | 'review_url'
  | 'privacy_url'
  | 'partners'
  | 'managing_director'
  | 'register_court'
  | 'register_number',
  string
> & { small_business: boolean; vat_rate: '19' | '7'; legal_form: SellerLegalForm | null };

const toDraft = (s: Seller): Draft => ({
  company_name: s.company_name ?? '',
  owner_name: s.owner_name ?? '',
  street: s.street ?? '',
  zip: s.zip ?? '',
  city: s.city ?? '',
  phone: s.phone ?? '',
  email: s.email ?? '',
  website: s.website ?? '',
  tax_number: s.tax_number ?? '',
  vat_id: s.vat_id ?? '',
  bank_name: s.bank_name ?? '',
  iban: s.iban ?? '',
  bic: s.bic ?? '',
  payment_days: String(s.payment_days),
  offer_validity_days: String(s.offer_validity_days),
  review_url: s.review_url ?? '',
  privacy_url: s.privacy_url ?? '',
  small_business: s.small_business,
  vat_rate: s.vat_rate === 7 ? '7' : '19',
  legal_form: s.legal_form ?? null,
  partners: s.partners ?? '',
  managing_director: s.managing_director ?? '',
  register_court: s.register_court ?? '',
  register_number: s.register_number ?? '',
});

const clean = (v: string) => (v.trim() ? v.trim() : null);

/** Eingaben -> Firmendaten (ohne Logo; das wird direkt beim Hochladen gespeichert). */
function toValues(draft: Draft): Omit<Seller, 'logo_id'> {
  const iban = draft.iban.replace(/\s+/g, '').toUpperCase();
  return {
    company_name: clean(draft.company_name),
    owner_name: clean(draft.owner_name),
    street: clean(draft.street),
    zip: clean(draft.zip),
    city: clean(draft.city),
    phone: clean(draft.phone),
    email: clean(draft.email),
    website: clean(draft.website),
    tax_number: clean(draft.tax_number),
    vat_id: clean(draft.vat_id),
    bank_name: clean(draft.bank_name),
    iban: iban ? iban.replace(/(.{4})/g, '$1 ').trim() : null,
    bic: clean(draft.bic.toUpperCase()),
    payment_days: Number(draft.payment_days),
    offer_validity_days: Number(draft.offer_validity_days),
    small_business: draft.small_business,
    vat_rate: Number(draft.vat_rate),
    review_url: clean(draft.review_url),
    privacy_url: clean(draft.privacy_url),
    legal_form: draft.legal_form,
    // nur speichern, was zur Rechtsform gehört
    partners: legalFormInfo(draft.legal_form).partners ? clean(draft.partners) : null,
    managing_director: legalFormInfo(draft.legal_form).managers ? clean(draft.managing_director) : null,
    register_court: legalFormInfo(draft.legal_form).register ? clean(draft.register_court) : null,
    register_number: legalFormInfo(draft.legal_form).register ? clean(draft.register_number) : null,
  };
}

/** Bereich "Firma": Logo, Firmendaten, Steuern und Bank – so stehen sie auf Angeboten und Rechnungen. */
export function CompanyScreen() {
  const { loading } = useDocuments();
  useAreaTutorial('firma');
  return (
    <Screen maxWidth={760}>
      <PageHeader
        title="Firma"
        subtitle="Logo und Firmendaten für Angebote und Rechnungen."
        help={<TutorialButton id="firma" />}
      />
      {/* Formular erst zeigen, wenn die gespeicherten Daten da sind */}
      {!loading && <CompanyForm />}
    </Screen>
  );
}

function CompanyForm() {
  const { seller, hasSettings, saveSeller, error } = useDocuments();
  const { profile, save: saveProfile } = useProfile();
  const { companies, currentId } = useCompanies();
  const { user } = useAuth();
  const [draft, setDraft] = useState<Draft>(() => {
    const d = toDraft(seller);
    // Vorschläge aus dem Onboarding nur für die eigene erste Firma (nicht weitere Firmen/Teams und nicht
    // die Daten einer Firma, der man bei der Anmeldung mit Code beigetreten ist)
    if (!profilePrefillAllowed(companies, currentId, profile?.business_name, user?.id)) return d;
    // Noch nichts gespeichert: Firmenname aus dem Onboarding vorschlagen
    if (!hasSettings && !d.company_name && profile?.business_name) d.company_name = profile.business_name;
    // Rechtsform aus dem Onboarding übernehmen
    if (!d.legal_form && profile?.legal_form) d.legal_form = profile.legal_form;
    return d;
  });
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaved(false);
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const field = (key: keyof Omit<Draft, 'small_business' | 'vat_rate' | 'legal_form'>, label: string, extra: Partial<Parameters<typeof TextField>[0]> = {}) => (
    <TextField label={label} value={draft[key]} onChangeText={(v) => set(key, v)} error={errors[key]} {...extra} />
  );

  const save = async () => {
    const paymentDays = Number(draft.payment_days);
    const validity = Number(draft.offer_validity_days);
    const iban = draft.iban.replace(/\s+/g, '').toUpperCase();
    const next: Partial<Record<keyof Draft, string>> = {
      email: draft.email.trim() && validateEmail(draft.email) ? 'Bitte eine gültige E-Mail-Adresse eingeben.' : undefined,
      iban: iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban) ? 'Bitte eine gültige IBAN eingeben (z. B. DE89 3704 …).' : undefined,
      payment_days: !Number.isInteger(paymentDays) || paymentDays < 0 || paymentDays > 120 ? 'Zwischen 0 und 120 Tagen.' : undefined,
      offer_validity_days: !Number.isInteger(validity) || validity < 1 || validity > 365 ? 'Zwischen 1 und 365 Tagen.' : undefined,
      review_url:
        draft.review_url.trim() && !validReviewUrl(draft.review_url)
          ? 'Bitte den kompletten Link einfügen (beginnt mit https://).'
          : undefined,
      privacy_url:
        draft.privacy_url.trim() && !validReviewUrl(draft.privacy_url)
          ? 'Bitte den kompletten Link einfügen (beginnt mit https://).'
          : undefined,
    };
    setErrors(next);
    setFailure(null);
    if (Object.values(next).some(Boolean)) return;
    setSaving(true);
    const values: Partial<Seller> = toValues(draft);
    // Bewertungs-Link nur mitschicken, wenn es einen gibt (oder gab) – dann klappt das Speichern
    // auch, solange das Datenbank-Skript dafür noch fehlt
    if (!values.review_url && !seller.review_url) delete values.review_url;
    // dasselbe für den Link zur Datenschutzerklärung (Skript 20261119090000_customer_invites.sql)
    if (!values.privacy_url && !seller.privacy_url) delete values.privacy_url;
    // … und für die Rechtsform (Skript 20261120090000_feinschliff.sql)
    for (const k of LEGAL_KEYS) if (!values[k] && !seller[k]) delete values[k];
    const { error: err } = await saveSeller(values);
    setSaving(false);
    if (err) return setFailure(err);
    setSaved(true);
    // Rechtsform auch im Profil, damit Tipps und Abo-Empfehlung passen
    if (draft.legal_form && draft.legal_form !== profile?.legal_form) void saveProfile({ legal_form: draft.legal_form });
  };

  // Aktueller Stand der Eingaben (auch ungespeichert) – für Hinweise und Vorschau
  const preview: Seller = { ...toValues(draft), logo_id: seller.logo_id };
  const missingInvoice = missingSellerFields(preview, 'invoice');
  const nameHint = legalNameHint(preview);
  const footer = legalFooterLines(preview);
  const legal = legalFormInfo(draft.legal_form);
  const team = legal.tax !== 'personal' && legal.tax !== 'none';

  return (
    <>
      {error === 'setup' && (
        <Notice tone="error">Firmendaten können noch nicht gespeichert werden: Das Datenbank-Skript dafür fehlt (siehe supabase/README.md).</Notice>
      )}
      {missingInvoice.length > 0 && <Notice>Für Rechnungen fehlt noch: {missingInvoice.join(', ')}.</Notice>}

      <TourTarget id="firma.logo">
        <Reveal delay={160}>
          <LogoCard preview={preview} />
        </Reveal>
      </TourTarget>

      <TourTarget id="firma.absender">
        <Reveal delay={220}>
          <Card>
            <Text style={styles.cardTitle}>Absender</Text>
            {field('company_name', 'Firmenname', {
              placeholder: legal.nameSuffix?.example ?? 'z. B. Lena Design Studio',
            })}
            {!!nameHint && <Text style={styles.warn}>{nameHint}</Text>}
            {field('owner_name', team ? 'Ansprechpartner/in' : 'Inhaber/in', { placeholder: 'Vor- und Nachname', autoCapitalize: 'words' })}
            {field('street', 'Straße und Hausnummer')}
            <View style={styles.row}>
              <View style={styles.zip}>{field('zip', 'PLZ', { keyboardType: 'number-pad' })}</View>
              <View style={styles.flex}>{field('city', 'Ort')}</View>
            </View>
            <View style={styles.row}>
              <View style={styles.flex}>{field('phone', 'Telefon', { keyboardType: 'phone-pad' })}</View>
              <View style={styles.flex}>{field('email', 'E-Mail', { keyboardType: 'email-address', autoCapitalize: 'none' })}</View>
            </View>
            {field('website', 'Website', { autoCapitalize: 'none', placeholder: 'optional' })}
          </Card>
        </Reveal>
      </TourTarget>

      <Reveal delay={250}>
        <Card>
          <Text style={styles.cardTitle}>Rechtsform</Text>
          <LegalFormInput value={draft.legal_form} onChange={(key) => set('legal_form', key)} />
          {legal.partners && (
            <>
              {field('partners', legal.partners.label, { placeholder: 'z. B. Lena Schmidt, Tom Becker', autoCapitalize: 'words' })}
              <Text style={styles.hint}>
                Alle Namen, kommagetrennt – stehen unten auf Angeboten und Rechnungen. Zu mehreren? Mit Business teilt ihr ein Konto (Profil → Team).
              </Text>
            </>
          )}
          {legal.managers && field('managing_director', legal.managers.label, { placeholder: legal.managers.placeholder, autoCapitalize: 'words' })}
          {legal.register && (
            <View style={styles.row}>
              <View style={styles.flex}>{field('register_court', 'Registergericht', { placeholder: 'z. B. Amtsgericht Köln' })}</View>
              <View style={styles.flex}>
                {field('register_number', `${legal.register.name}-Nr.`, { placeholder: `z. B. ${legal.register.example.replace(/^z\. B\. /, '')}`, autoCapitalize: 'characters' })}
              </View>
            </View>
          )}
          {(legal.register?.required || legal.managers?.required) && (
            <Text style={styles.hint}>
              {legal.key === 'ug' || legal.key === 'gmbh'
                ? `Pflicht auf allen Geschäftsbriefen einer ${legal.short} (§ 35a GmbHG): Rechtsform, Sitz, Registergericht, Registernummer und alle Geschäftsführer.`
                : `Pflicht auf allen Geschäftsbriefen (${legal.short}): Rechtsform, Sitz, Registergericht und Registernummer${legal.managers?.required ? ` sowie ${legal.managers.label}` : ''}.`}
            </Text>
          )}
          {legal.key === 'foreign' && (
            <Text style={styles.hint}>Für ausländische Gesellschaften gelten eigene Pflichtangaben – am besten mit der Steuerberatung abstimmen.</Text>
          )}
          {(draft.legal_form === 'none' || !draft.legal_form) && (
            <Text style={styles.hint}>Noch nicht angemeldet? Der Fahrplan zeigt dir, wie es geht.</Text>
          )}
          {footer.length > 0 && (
            <Text style={styles.hint}>
              Steht so in der Fußzeile deiner PDFs: {footer.join(' · ')}
            </Text>
          )}
        </Card>
      </Reveal>

      <TourTarget id="firma.steuern">
        <Reveal delay={280}>
          <Card>
            <Text style={styles.cardTitle}>Steuern</Text>
            <ToggleRow
              label="Kleinunternehmerregelung (§ 19 UStG)"
              hint="Keine Umsatzsteuer – der Preis ist der Endbetrag."
              value={draft.small_business}
              onChange={(v) => set('small_business', v)}
            />
            {!draft.small_business && (
              <Segmented
                label="Umsatzsteuersatz"
                value={draft.vat_rate}
                onChange={(v) => set('vat_rate', v)}
                options={[
                  { value: '19', label: '19 %' },
                  { value: '7', label: '7 % (ermäßigt)' },
                ]}
              />
            )}
            <View style={styles.row}>
              <View style={styles.flex}>{field('tax_number', 'Steuernummer', { placeholder: 'vom Finanzamt' })}</View>
              <View style={styles.flex}>{field('vat_id', 'USt-IdNr.', { placeholder: 'optional, z. B. DE123456789', autoCapitalize: 'characters' })}</View>
            </View>
            <Text style={styles.hint}>Auf Rechnungen muss die Steuernummer oder die USt-IdNr. stehen.</Text>
          </Card>
        </Reveal>
      </TourTarget>

      <TourTarget id="firma.bank">
        <Reveal delay={360}>
          <Card>
            <Text style={styles.cardTitle}>Bank & Fristen</Text>
            {field('bank_name', 'Bank', { placeholder: 'z. B. Sparkasse' })}
            <View style={styles.row}>
              <View style={styles.flex}>{field('iban', 'IBAN', { autoCapitalize: 'characters', placeholder: 'DE89 3704 0044 0532 0130 00' })}</View>
              <View style={styles.zip}>{field('bic', 'BIC', { autoCapitalize: 'characters' })}</View>
            </View>
            <View style={styles.row}>
              <View style={styles.flex}>{field('payment_days', 'Zahlungsziel (Tage)', { keyboardType: 'number-pad' })}</View>
              <View style={styles.flex}>{field('offer_validity_days', 'Angebote gültig (Tage)', { keyboardType: 'number-pad' })}</View>
            </View>
          </Card>
        </Reveal>
      </TourTarget>

      <Reveal delay={420}>
        <Card>
          <Text style={styles.cardTitle}>Bewertungen</Text>
          {field('review_url', 'Link für Bewertungen', {
            autoCapitalize: 'none',
            autoCorrect: false,
            placeholder: 'https://g.page/r/…/review',
          })}
          <Text style={styles.hint}>
            Nach der Zahlung bittest du Kunden mit einem Klick um eine Bewertung. Google: Unternehmensprofil → „Nach Rezensionen fragen“ → Link kopieren.
          </Text>
        </Card>
      </Reveal>

      <Reveal delay={460}>
        <Card>
          <Text style={styles.cardTitle}>Datenschutz</Text>
          {field('privacy_url', 'Link zu deiner Datenschutzerklärung', {
            autoCapitalize: 'none',
            autoCorrect: false,
            placeholder: 'https://deine-website.de/datenschutz (optional)',
          })}
          <Text style={styles.hint}>
            Neue Kunden bestätigen deine Datenschutzerklärung, bevor sie ihre Daten eintragen. Ohne eigene nutzen wir die Lunaxora-Vorlage mit deinen Daten von oben (Muster, keine Rechtsberatung).
          </Text>
        </Card>
      </Reveal>

      {failure && <Notice tone="error">{failure}</Notice>}
      {saved && <Notice tone="success">Firmendaten gespeichert.</Notice>}
      <Button label="Firmendaten speichern" onPress={save} loading={saving} />
      <Text style={styles.disclaimer}>Nach bestem Wissen (Stand 2026) – im Zweifel Steuerberatung fragen.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  cardTitle: { color: Colors.text, fontSize: 17, fontWeight: '700' },
  row: { flexDirection: 'row', gap: Spacing.md, flexWrap: 'wrap' },
  flex: { flex: 1, minWidth: 200 },
  zip: { width: 130 },
  hint: { color: Colors.textFaint, fontSize: 13, lineHeight: 18 },
  warn: { color: '#F5B94A', fontSize: 13, lineHeight: 18 },
  disclaimer: { color: Colors.textFaint, fontSize: 12.5, textAlign: 'center' },
});
