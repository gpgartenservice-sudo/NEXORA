import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Check, RefreshCw, Sparkles, Target } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Screen } from '@/components/layout/screen';
import { Reveal } from '@/components/motion/reveal';
import { ActionChip } from '@/components/ui/action-chip';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { ProBadge } from '@/components/ui/pro-badge';
import { Segmented } from '@/components/ui/segmented';
import { Colors, Radius, Spacing, accentAlpha } from '@/constants/theme';
import { useNexy } from '@/features/assistant/nexy-provider';
import { useCompanyName } from '@/features/companies/company-provider';
import { StatRow, StatTile } from '@/features/crm/ui';
import { useProGate } from '@/features/plan/plan-provider';
import { syncAge } from '@/features/social/connect-logic';
import { useAccess } from '@/features/team/team-provider';
import { useHover } from '@/hooks/use-hover';

import { AdsChart } from './ads-chart';
import {
  ADS_BROWSER_WAIT,
  ADS_COMPANY_FORBIDDEN,
  ADS_CONNECT_ON_PHONE,
  ADS_READ_ONLY,
  ADS_RECONNECT_ON_PHONE,
  RANGES,
  adsCanConnect,
  campaignLines,
  channelLabel,
  conversionsText,
  count,
  dailySeries,
  formatCustomerId,
  money,
  percent,
  rangeStart,
  statusLabel,
  summarize,
  todayIn,
  type AdsAccount,
  type AdsChoice,
  type AdsRange,
  type CampaignLine,
} from './ads-logic';
import { cancelBrowserLogin, connectMode, type AdsReturnParams } from './ads-oauth';
import { useAds } from './ads-provider';

const ANALYZE_PROMPT =
  'Analysiere meine Google-Ads-Zahlen der letzten 30 Tage: Welche Kampagnen lohnen sich, wo geht Geld ohne Ergebnis weg – und was sollte ich als Nächstes ändern? Bitte nur auswerten, nichts anlegen oder ändern.';

/** Name der offenen Firma in Anführungszeichen („Gartenservice“) – ohne Namen null */
function useCompanyLabel(): string | null {
  const name = useCompanyName();
  return name ? `„${name}“` : null;
}

/**
 * Bereich Werbung: Google Ads verbinden, Werbekonto wählen, Ausgaben und Ergebnisse der Kampagnen.
 * Die Verbindung gehört zur offenen Firma. Ohne Social Media „bearbeiten“ nur ansehen.
 */
export function AdsScreen() {
  const ads = useAds();
  const { finishReturn, autoSync, loadSetup, reload, loading, account, canManage } = ads;
  const company = useCompanyLabel();
  const { send, thinking } = useNexy();
  const params = useLocalSearchParams<AdsReturnParams>();
  const returning = !!(params.ads_state || params.ads_error);
  const handled = useRef(false);

  // Rückkehr von der Google-Anmeldung (Browser)
  useEffect(() => {
    if (handled.current || !returning) return;
    handled.current = true;
    void finishReturn(params).then(() => {
      // Code & Co. aus der Adresse entfernen (ohne die Seite neu aufzubauen)
      router.setParams({ ads_code: undefined, ads_state: undefined, ads_error: undefined, ads_error_description: undefined });
    });
  }, [returning, params, finishReturn]);

  // Bei jedem Öffnen der Seite: Ist Google Ads eingerichtet (und für dieses Konto freigegeben), darf man
  // hier verwalten – und der Stand der Firma neu (ein Teammitglied kann inzwischen verbunden oder getrennt
  // haben; sonst zeigte „Mit Google verbinden“ einen alten Stand). Eine gestörte Abfrage bleibt so nicht hängen.
  useFocusEffect(
    useCallback(() => {
      void loadSetup();
      void reload();
    }, [loadSetup, reload]),
  );

  // Zahlen auffrischen, wenn sie älter als ein paar Stunden sind (nur wer verwalten darf)
  useEffect(() => {
    if (!loading && canManage) autoSync();
  }, [loading, canManage, autoSync]);

  const analyze = () => {
    void send(ANALYZE_PROMPT);
    router.push('/assistent');
  };
  const connected = !!account && account.status !== 'choose' && !!account.customer_id;

  return (
    <Screen maxWidth={1180}>
      <PageHeader
        title="Werbung"
        subtitle={`Die Google-Ads-Kampagnen ${company ? `von ${company}` : 'dieser Firma'} im Blick. Lunaxora liest nur und ändert nichts an den Anzeigen.`}
        action={
          connected ? (
            <View style={styles.actions}>
              <ActionChip icon={Sparkles} label="Mit Luna analysieren" onPress={analyze} disabled={thinking} />
            </View>
          ) : undefined
        }
      />

      {ads.message && (
        <Notice
          tone={ads.message.tone}
          action={
            <Pressable onPress={ads.clearMessage} accessibilityRole="button" accessibilityLabel="Hinweis schließen" hitSlop={8}>
              <Text style={styles.close}>Schließen</Text>
            </Pressable>
          }>
          {ads.message.text}
          {ads.message.setup ? '\n\nDie Schritt-für-Schritt-Anleitung steht in supabase/README.md.' : ''}
        </Notice>
      )}
      {ads.tablesMissing && (
        <Notice tone="error">
          Für den Bereich Werbung fehlt noch das Datenbank-Skript 20261215090000_werbung_google_ads.sql (Supabase → SQL Editor,
          Anleitung in supabase/README.md).
        </Notice>
      )}

      {!loading && (
        <Reveal delay={120}>
          {!account ? (
            <ConnectCard />
          ) : account.status === 'choose' || !account.customer_id ? (
            <ChooseCard account={account} />
          ) : (
            <View style={styles.wrap}>
              <AccountCard account={account} />
              <Overview account={account} />
            </View>
          )}
        </Reveal>
      )}
    </Screen>
  );
}

function AdsIcon({ size = 40 }: { size?: number }) {
  return (
    <View style={[styles.icon, { width: size, height: size, borderRadius: size / 3 }]}>
      <Target size={size * 0.5} color={Colors.text} strokeWidth={1.9} />
    </View>
  );
}

/** Statt der Knöpfe: eine ruhige Zeile, warum man hier nur ansehen kann */
function ReadOnlyLine() {
  const { readOnly } = useAds();
  if (!readOnly) return null;
  return readOnly === 'company' ? (
    <Text style={styles.phoneHint}>{ADS_COMPANY_FORBIDDEN}</Text>
  ) : (
    <Text style={styles.hint}>{ADS_READ_ONLY}</Text>
  );
}

/** Noch nicht verbunden */
function ConnectCard() {
  const ads = useAds();
  const gate = useProGate();
  const { inTeam } = useAccess();
  const company = useCompanyLabel();
  const mode = connectMode();
  const configured = ads.setup?.configured;
  const soon = !!ads.setup && ads.setup.configured && !ads.setup.available;
  const busy = ads.busy === 'connect';

  const head = (
    <View style={styles.cardHead}>
      <AdsIcon />
      <View style={styles.flex}>
        <View style={styles.badgeRow}>
          <Text style={styles.cardTitle}>Google Ads</Text>
          <ProBadge />
        </View>
        <Text style={styles.cardSub}>{soon ? 'Kommt bald' : 'Nicht verbunden'}</Text>
      </View>
    </View>
  );

  // Nur ansehen: kein Verbinden, nur der Stand
  if (!ads.canManage) {
    return (
      <Card style={styles.card}>
        {head}
        <Text style={styles.about}>Für {company ?? 'diese Firma'} ist noch kein Google-Ads-Konto verbunden.</Text>
        <ReadOnlyLine />
      </Card>
    );
  }

  return (
    <Card style={styles.card}>
      {head}
      <Text style={styles.about}>
        Verbinde das Google-Ads-Konto {company ? `von ${company}` : 'dieser Firma'}: Ausgaben, Klicks, Impressionen und Conversions der
        Kampagnen kommen dann automatisch – mit Verlauf pro Tag und den Zahlen jeder Kampagne.
      </Text>
      <Text style={styles.hint}>
        Die Verbindung gilt nur für {company ?? 'diese Firma'} – jede Firma verbindet ihr eigenes Werbekonto.
        {inTeam ? ' Im Team sieht die Zahlen, wer bei Social Media „ansehen“ oder „bearbeiten“ hat.' : ''}
      </Text>
      {configured === false && (
        <Text style={styles.hint}>
          Noch nicht eingerichtet: In Supabase fehlen die Geheimnisse GOOGLE_ADS_CLIENT_ID und GOOGLE_ADS_CLIENT_SECRET. Anleitung:
          supabase/README.md.
        </Text>
      )}
      {soon ? (
        <>
          <Text style={styles.hint}>Google prüft die Anbindung gerade. Sobald sie freigegeben ist, kannst du hier verbinden.</Text>
          <Button label="Kommt bald" onPress={() => {}} disabled />
        </>
      ) : (
        <>
          {mode === 'phone' ? (
            // ältere Mac-App: Google erlaubt die Anmeldung im Fenster der Mac-App nicht – verbunden wird auf dem Handy
            <Text style={styles.phoneHint}>{ADS_CONNECT_ON_PHONE}</Text>
          ) : mode === 'browser' && busy ? (
            // Mac-App: Google ist im Browser offen
            <Text style={styles.phoneHint}>{ADS_BROWSER_WAIT}</Text>
          ) : (
            <Text style={styles.hint}>
              Google fragt nach der Erlaubnis, deine Google-Ads-Konten zu „sehen, bearbeiten, erstellen und löschen“. Eine reine
              Leseerlaubnis bietet Google nicht an – Lunaxora ruft nur Zahlen ab.
            </Text>
          )}
          <View style={styles.buttons}>
            {mode === 'phone' ? (
              <Button label="Neu laden" variant="secondary" onPress={() => void ads.reload()} style={styles.button} />
            ) : (
              <Button
                label="Mit Google verbinden"
                onPress={() => gate('ads_connect') && void ads.connect()}
                loading={busy}
                disabled={!adsCanConnect(mode) || configured === false || ads.tablesMissing || (!!ads.busy && !busy)}
                style={styles.button}
              />
            )}
            {mode === 'browser' && busy && (
              <Button label="Abbrechen" variant="secondary" onPress={cancelBrowserLogin} style={styles.button} />
            )}
          </View>
        </>
      )}
    </Card>
  );
}

/** Werbekonto auswählen (nach der Anmeldung oder „Konto wechseln“) */
function ChooseCard({ account, onDone }: { account: AdsAccount; onDone?: () => void }) {
  const ads = useAds();
  const company = useCompanyLabel();
  const choices = account.choices ?? [];

  // Nur ansehen: auswählen darf, wer Social Media bearbeiten darf
  if (!ads.canManage) {
    return (
      <Card style={styles.card}>
        <View style={styles.cardHead}>
          <AdsIcon />
          <View style={styles.flex}>
            <Text style={styles.cardTitle}>Google Ads</Text>
            <Text style={styles.cardSub}>Noch kein Werbekonto gewählt</Text>
          </View>
        </View>
        <ReadOnlyLine />
      </Card>
    );
  }

  return (
    <Card style={styles.card}>
      <View style={styles.cardHead}>
        <AdsIcon />
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>Welches Werbekonto?</Text>
          <Text style={styles.cardSub}>
            {choices.length === 1 ? '1 Werbekonto gefunden' : `${choices.length} Werbekonten gefunden`}
          </Text>
        </View>
      </View>
      <Text style={styles.about}>
        Lunaxora zeigt für {company ?? 'diese Firma'} die Zahlen von einem Werbekonto. Wechseln kannst du jederzeit.
      </Text>
      <View style={styles.choices}>
        {choices.map((c) => (
          <ChoiceRow
            key={c.id}
            choice={c}
            current={c.id === account.customer_id && account.status !== 'choose'}
            disabled={!!ads.busy}
            onPress={() => {
              onDone?.();
              void ads.choose(c.id);
            }}
          />
        ))}
      </View>
      {ads.busy === 'choose' && <Text style={styles.hint}>Werbekonto wird geladen …</Text>}
      <View style={styles.buttons}>
        {onDone ? (
          <Button label="Abbrechen" variant="secondary" onPress={onDone} style={styles.button} />
        ) : (
          <Button
            label="Abbrechen und trennen"
            variant="secondary"
            onPress={() => void ads.disconnect()}
            loading={ads.busy === 'disconnect'}
            disabled={!!ads.busy}
            style={styles.button}
          />
        )}
      </View>
    </Card>
  );
}

function ChoiceRow({ choice, current, disabled, onPress }: { choice: AdsChoice; current: boolean; disabled: boolean; onPress: () => void }) {
  const { hovered, hoverProps } = useHover();
  const sub = [formatCustomerId(choice.id), choice.manager_name ? `über ${choice.manager_name}` : null, choice.test ? 'Testkonto' : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || current}
      accessibilityRole="button"
      accessibilityLabel={`Werbekonto ${choice.name ?? formatCustomerId(choice.id)} wählen`}
      style={[styles.choice, hovered && !disabled && styles.choiceHover, current && styles.choiceCurrent, disabled && !current && styles.disabled]}
      {...hoverProps}>
      <View style={styles.flex}>
        <Text style={styles.choiceName} numberOfLines={1}>
          {choice.name ?? 'Ohne Namen'}
        </Text>
        <Text style={styles.cardSub} numberOfLines={1}>
          {sub}
        </Text>
      </View>
      {current ? <Check size={16} color={Colors.accent} strokeWidth={2.6} /> : <Text style={styles.choiceAction}>Wählen</Text>}
    </Pressable>
  );
}

/** Verbundenes Werbekonto: Stand, Aktualisieren, Konto wechseln, Trennen */
function AccountCard({ account }: { account: AdsAccount }) {
  const ads = useAds();
  const company = useCompanyLabel();
  const manage = ads.canManage;
  const [confirm, setConfirm] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [now] = useState(() => Date.now());
  const reconnect = account.status === 'reconnect';
  const mode = connectMode();

  if (switching && manage) return <ChooseCard account={account} onDone={() => setSwitching(false)} />;

  return (
    <Card style={styles.card}>
      <View style={styles.cardHead}>
        <AdsIcon />
        <View style={styles.flex}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {account.name ?? 'Google Ads'}
          </Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            Google Ads · {formatCustomerId(account.customer_id)}
            {account.test_account ? ' · Testkonto' : ''}
          </Text>
        </View>
        <View style={[styles.pill, reconnect ? styles.pillWarn : styles.pillOk]}>
          {!reconnect && <Check size={12} color={Colors.accent} strokeWidth={2.6} />}
          <Text style={[styles.pillText, reconnect && styles.pillTextWarn]}>{reconnect ? 'Neu verbinden' : 'Verbunden'}</Text>
        </View>
      </View>

      {reconnect ? (
        <>
          <Text style={styles.errorText}>
            {account.last_error ?? (manage ? 'Der Zugang ist abgelaufen. Bitte verbinde Google Ads neu.' : 'Der Zugang ist abgelaufen.')}
          </Text>
          {manage && mode === 'phone' && <Text style={styles.phoneHint}>{ADS_RECONNECT_ON_PHONE}</Text>}
          {manage && mode === 'browser' && ads.busy === 'connect' && <Text style={styles.phoneHint}>{ADS_BROWSER_WAIT}</Text>}
        </>
      ) : (
        !!account.last_error && <Text style={styles.errorText}>Letzter Abgleich: {account.last_error}</Text>
      )}
      <Text style={styles.syncAge}>
        Aktualisiert {syncAge(account.last_synced_at, now)}. Klicks und Kosten aktualisiert Google etwa stündlich, Conversions teils
        erst nach Stunden oder Tagen.
      </Text>

      {!manage ? (
        <ReadOnlyLine />
      ) : confirm ? (
        <View style={styles.confirm}>
          <Text style={styles.confirmText}>
            Google Ads für {company ?? 'diese Firma'} trennen? Die Zahlen verschwinden aus Lunaxora und der Zugang wird bei Google
            zurückgezogen. An den Anzeigen ändert sich nichts.
          </Text>
          <View style={styles.buttons}>
            <Button label="Abbrechen" variant="secondary" onPress={() => setConfirm(false)} style={styles.button} />
            <Button
              label="Ja, trennen"
              onPress={() => {
                setConfirm(false);
                void ads.disconnect();
              }}
              style={styles.button}
            />
          </View>
        </View>
      ) : (
        <View style={styles.buttons}>
          {reconnect && mode === 'phone' ? (
            <Button label="Neu laden" variant="secondary" onPress={() => void ads.reload()} disabled={!!ads.busy} style={styles.button} />
          ) : reconnect ? (
            <Button
              label="Neu verbinden"
              onPress={() => void ads.connect()}
              loading={ads.busy === 'connect'}
              disabled={!adsCanConnect(mode) || (!!ads.busy && ads.busy !== 'connect')}
              style={styles.button}
            />
          ) : (
            <Button
              label="Aktualisieren"
              variant="secondary"
              onPress={() => void ads.sync()}
              loading={ads.busy === 'sync'}
              disabled={!!ads.busy && ads.busy !== 'sync'}
              style={styles.button}
            />
          )}
          {reconnect && mode === 'browser' && ads.busy === 'connect' && (
            <Button label="Abbrechen" variant="secondary" onPress={cancelBrowserLogin} style={styles.button} />
          )}
          {(account.choices?.length ?? 0) > 1 && (
            <Button label="Konto wechseln" variant="secondary" onPress={() => setSwitching(true)} disabled={!!ads.busy} style={styles.button} />
          )}
          <Button
            label="Trennen"
            variant="secondary"
            onPress={() => setConfirm(true)}
            loading={ads.busy === 'disconnect'}
            disabled={!!ads.busy}
            style={styles.button}
          />
        </View>
      )}
    </Card>
  );
}

/** Zahlen im gewählten Zeitraum: Kacheln, Ausgaben pro Tag, Kampagnen */
function Overview({ account }: { account: AdsAccount }) {
  const { campaigns, stats, busy, canManage } = useAds();
  const [range, setRange] = useState<AdsRange>('30');
  const today = todayIn(account.time_zone);
  const from = rangeStart(today, Number(range));
  const cur = account.currency_code;
  const s = summarize(stats, from, today);
  const lines = campaignLines(campaigns, stats, from, today);
  const series = dailySeries(stats, from, today);
  const neverSynced = !account.last_synced_at;

  if (neverSynced) {
    return (
      <Card style={styles.card}>
        <Text style={styles.about}>
          {busy === 'sync' || busy === 'choose'
            ? 'Die Zahlen werden gerade geladen …'
            : canManage
              ? 'Noch keine Zahlen – tippe auf „Aktualisieren“.'
              : 'Noch keine Zahlen.'}
        </Text>
      </Card>
    );
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.range}>
        <Segmented value={range} onChange={setRange} options={RANGES} />
      </View>
      <StatRow>
        <StatTile label="Ausgaben" value={money(s.costMicros, cur)} tone="accent" />
        <StatTile label="Klicks" value={count(s.clicks)} />
        <StatTile label="Impressionen" value={count(s.impressions)} />
        <StatTile label="Conversions" value={conversionsText(s.conversions)} />
      </StatRow>
      <StatRow>
        <StatTile label="Klickrate" value={percent(s.ctr)} tone={s.ctr === null ? 'muted' : undefined} />
        <StatTile label="Ø Kosten pro Klick" value={s.cpcMicros === null ? '–' : money(s.cpcMicros, cur)} tone={s.cpcMicros === null ? 'muted' : undefined} />
        <StatTile
          label="Kosten pro Conversion"
          value={s.cpaMicros === null ? '–' : money(s.cpaMicros, cur)}
          tone={s.cpaMicros === null ? 'muted' : undefined}
        />
        <StatTile
          label={s.roas === null ? 'Conversion-Wert' : 'Umsatz pro 1 € Werbung'}
          value={s.roas === null ? '–' : s.roas.toLocaleString('de-DE', { maximumFractionDigits: 2 })}
          tone={s.roas === null ? 'muted' : undefined}
        />
      </StatRow>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>Ausgaben pro Tag</Text>
        <AdsChart points={series} currency={cur} />
      </Card>

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>Kampagnen</Text>
          {busy === 'sync' && (
            <View style={styles.syncing}>
              <RefreshCw size={13} color={Colors.textMuted} strokeWidth={2} />
              <Text style={styles.syncAge}>Aktualisiere …</Text>
            </View>
          )}
        </View>
        {lines.length === 0 ? (
          <Text style={styles.about}>In diesem Zeitraum lief keine Kampagne.</Text>
        ) : (
          lines.map((c) => <CampaignRow key={c.campaign_id} line={c} currency={cur} />)
        )}
      </View>
    </View>
  );
}

function CampaignRow({ line, currency }: { line: CampaignLine; currency: string | null }) {
  const meta = [statusLabel(line.status), channelLabel(line.channel), line.budget_micros ? `Budget ${money(line.budget_micros, currency)}/Tag` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={styles.row}>
      <View style={styles.rowHead}>
        <View style={[styles.dot, line.status === 'ENABLED' ? styles.dotOn : styles.dotOff]} />
        <View style={styles.flex}>
          <Text style={styles.rowTitle} numberOfLines={2}>
            {line.name}
          </Text>
          <Text style={styles.meta}>{meta}</Text>
        </View>
        <Text style={styles.rowCost}>{money(line.costMicros, currency)}</Text>
      </View>
      <View style={styles.figures}>
        <Figure label="Klicks" value={count(line.clicks)} />
        <Figure label="Impressionen" value={count(line.impressions)} />
        <Figure label="Klickrate" value={percent(line.ctr)} />
        <Figure label="Conversions" value={conversionsText(line.conversions)} />
        <Figure label="Kosten/Conversion" value={line.cpaMicros === null ? '–' : money(line.cpaMicros, currency)} />
      </View>
    </View>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.figure}>
      <Text style={styles.figureValue}>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  wrap: { gap: Spacing.lg },
  flex: { flex: 1, minWidth: 0 },
  close: { color: Colors.textMuted, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
  card: { gap: Spacing.md },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  cardTitle: { color: Colors.text, fontSize: 17, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardSub: { color: Colors.textMuted, fontSize: 13 },
  icon: {
    backgroundColor: Colors.surfaceRaised,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  about: { color: Colors.textMuted, fontSize: 14, lineHeight: 20, maxWidth: 760 },
  hint: { color: Colors.textMuted, fontSize: 12.5, lineHeight: 18, maxWidth: 760 },
  phoneHint: { color: Colors.text, fontSize: 14, lineHeight: 20, maxWidth: 760 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
  },
  pillOk: { borderColor: accentAlpha(0.35), backgroundColor: Colors.accentSoft },
  pillWarn: { borderColor: 'rgba(255,107,107,0.4)', backgroundColor: 'rgba(255,107,107,0.08)' },
  pillText: { color: Colors.text, fontSize: 12, fontWeight: '600' },
  pillTextWarn: { color: Colors.danger },
  syncAge: { color: Colors.textFaint, fontSize: 12, lineHeight: 17 },
  errorText: { color: Colors.danger, fontSize: 13, lineHeight: 19 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  button: { flexGrow: 1, flexBasis: 150 },
  confirm: { gap: Spacing.sm },
  confirmText: { color: Colors.text, fontSize: 13.5, lineHeight: 19 },
  choices: { gap: Spacing.sm },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  choiceHover: { borderColor: Colors.borderFocus },
  choiceCurrent: { borderColor: accentAlpha(0.45), backgroundColor: Colors.accentSoft },
  choiceName: { color: Colors.text, fontSize: 15, fontWeight: '600' },
  choiceAction: { color: Colors.textMuted, fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.45 },
  range: { maxWidth: 420 },
  section: { gap: Spacing.md },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  sectionTitle: { color: Colors.text, fontSize: 18, fontWeight: '700' },
  syncing: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  row: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  rowHead: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  dotOn: { backgroundColor: Colors.accent },
  dotOff: { backgroundColor: Colors.textFaint },
  rowTitle: { color: Colors.text, fontSize: 15, fontWeight: '600', lineHeight: 21 },
  rowCost: { color: Colors.text, fontSize: 16, fontWeight: '700' },
  meta: { color: Colors.textFaint, fontSize: 12.5, marginTop: 2 },
  figures: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.lg, rowGap: Spacing.sm, paddingLeft: 8 + Spacing.md },
  figure: { gap: 1, minWidth: 84 },
  figureValue: { color: Colors.text, fontSize: 14, fontWeight: '600' },
  figureLabel: { color: Colors.textFaint, fontSize: 12 },
});
