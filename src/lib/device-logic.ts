/**
 * Reine Logik zu den fünf Geräteplätzen je Konto: Handy, iPad, Android-Tablet, Mac und Windows-PC gleichzeitig
 * (ohne App-Abhängigkeiten, daher testbar).
 * Skripte: 20261124090000_zwei_geraete.sql, 20261210090000_geraet_abmelden.sql, 20261226090000_fuenf_geraete.sql
 */

/**
 * Ein Platz je Art: 'phone' = Handy (iPhone/Android), 'ipad' = iPad, 'tablet' = Android-Tablet,
 * 'computer' = Mac (heißt aus Kompatibilität weiter so – so sind die Macs schon eingetragen),
 * 'windows' = Windows-PC.
 */
export type DeviceKind = 'phone' | 'ipad' | 'tablet' | 'computer' | 'windows';

/** Alle Plätze in der Reihenfolge, in der Profil → Geräte sie zeigt */
export const DEVICE_KINDS: DeviceKind[] = ['phone', 'ipad', 'tablet', 'computer', 'windows'];

/** So heißen die Plätze in Hinweisen (passt nach „ein“, „kein“ und „auf einem anderen“) */
export const KIND_LABEL: Record<DeviceKind, string> = {
  phone: 'Handy',
  ipad: 'iPad',
  tablet: 'Android-Tablet',
  computer: 'Mac',
  windows: 'Windows-PC',
};

/** Alle Plätze in einem Satz, z. B. „auf fünf Geräten gleichzeitig: je ein Handy, iPad, …“ */
export const DEVICE_SLOTS_TEXT = 'je ein Handy, iPad, Android-Tablet, Mac und Windows-PC';

function isDeviceKind(v: unknown): v is DeviceKind {
  return DEVICE_KINDS.some((k) => k === v);
}

/** Ab dieser kürzeren Bildschirmseite (dp) gilt ein Android-Gerät als Tablet – dieselbe Grenze wie bei Android selbst */
const TABLET_MIN_DP = 600;

/**
 * Art des Geräts in der iPhone-/iPad-/Android-App. `shortSide` ist die kürzere Seite des GANZEN Bildschirms:
 * Im geteilten Bildschirm kann sich ein Android-Tablet sonst als Handy melden und würde den Handy-Platz wollen.
 */
export function kindFromNative(d: { os: string; isPad?: boolean; tablet?: boolean; shortSide?: number }): DeviceKind {
  if (d.os === 'ios') return d.isPad ? 'ipad' : 'phone';
  return d.tablet || (d.shortSide ?? 0) >= TABLET_MIN_DP ? 'tablet' : 'phone';
}

/**
 * iPad im Browser: Safari gibt sich dort als Mac aus, verrät sich aber durch den Touchscreen
 * (kein Mac hat einen). Die Mac-App selbst ist nie ein iPad.
 */
function isIpadBrowser(ua: string, touchPoints: number): boolean {
  if (/Electron/i.test(ua)) return false;
  return /iPad/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1);
}

/**
 * Art des Geräts aus dem User-Agent (Web-Version bzw. Desktop-App). Android-Tablets lassen im Browser
 * das Wort „Mobile“ weg. Alles Unbekannte zählt wie bisher als Mac.
 */
export function kindFromUserAgent(ua: string, touchPoints = 0): DeviceKind {
  if (isIpadBrowser(ua, touchPoints)) return 'ipad';
  if (/iPhone/i.test(ua)) return 'phone';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'phone' : 'tablet';
  if (/Windows/i.test(ua)) return 'windows';
  return 'computer';
}

/** Lesbarer Name aus dem User-Agent: „Mac-App“, „Windows-App“ oder der Browser */
export function nameFromUserAgent(ua: string, touchPoints = 0): string {
  if (/Electron/i.test(ua)) return /Windows/i.test(ua) ? 'Windows-App' : 'Mac-App';
  if (isIpadBrowser(ua, touchPoints)) return 'Browser auf dem iPad';
  if (/iPhone/i.test(ua)) return 'Browser auf dem iPhone';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Browser auf Android' : 'Browser auf dem Android-Tablet';
  if (/Windows/i.test(ua)) return 'Browser auf Windows';
  return 'Browser';
}

export type AccountDevice = { kind: DeviceKind; name: string | null; seen: string | null; mine: boolean };

export type DeviceStatus = {
  active: boolean;
  limited: boolean;
  /** Name des Geräts, das den Platz belegt (wenn dieses gesperrt ist) */
  other?: string | null;
  otherKind?: DeviceKind;
  /** von einem anderen Gerät aus abgemeldet – dieses Gerät meldet sich dann selbst ab */
  signedOut?: boolean;
  /** Name des Geräts, das dieses abgemeldet hat */
  by?: string | null;
  /** angemeldete Geräte des Kontos (höchstens eins je Art) */
  devices: AccountDevice[];
};

export const OPEN_DEVICE_STATUS: DeviceStatus = { active: true, limited: false, devices: [] };

/** Antwort von device_status lesen (fehlerhafte Einträge auslassen) */
export function parseDeviceStatus(raw: unknown): DeviceStatus {
  if (!raw || typeof raw !== 'object') return OPEN_DEVICE_STATUS;
  const r = raw as Record<string, unknown>;
  const kind = (v: unknown): DeviceKind | null => (isDeviceKind(v) ? v : null);
  const devices = (Array.isArray(r.devices) ? r.devices : []).flatMap((d): AccountDevice[] => {
    const x = (d ?? {}) as Record<string, unknown>;
    const k = kind(x.kind);
    if (!k) return [];
    return [
      {
        kind: k,
        name: typeof x.name === 'string' ? x.name : null,
        seen: typeof x.seen === 'string' ? x.seen : null,
        mine: x.mine === true,
      },
    ];
  });
  const signedOut = r.signed_out === true;
  return {
    active: signedOut ? false : r.active !== false,
    limited: r.limited === true,
    other: typeof r.other === 'string' ? r.other : null,
    otherKind: kind(r.other_kind) ?? undefined,
    signedOut,
    by: typeof r.by === 'string' && r.by.trim() ? r.by.trim() : null,
    devices,
  };
}

/** Die anderen Geräte, die dieses abmelden darf: nur wenn dieses Gerät selbst einen Platz hat */
export function otherDevices(devices: AccountDevice[]): AccountDevice[] {
  if (!devices.some((d) => d.mine)) return [];
  return devices.filter((d) => !d.mine);
}

/** Das erste andere Gerät (siehe otherDevices) oder null */
export function otherDevice(devices: AccountDevice[]): AccountDevice | null {
  return otherDevices(devices)[0] ?? null;
}

/** Hinweis auf der Anmeldeseite, nachdem ein anderes Gerät dieses abgemeldet hat */
export function signedOutNotice(by: string | null | undefined): string {
  const name = by?.trim();
  return name
    ? `Du wurdest von einem anderen Gerät abgemeldet (${name}). Melde dich neu an, wenn du Lunaxora hier wieder nutzen willst.`
    : 'Du wurdest von einem anderen Gerät abgemeldet. Melde dich neu an, wenn du Lunaxora hier wieder nutzen willst.';
}
