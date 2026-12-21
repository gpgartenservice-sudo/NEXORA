/**
 * Reine Logik zu „ein Handy + ein Mac + ein Windows-PC gleichzeitig“ (ohne App-Abhängigkeiten, daher testbar).
 * Skripte: 20261124090000_zwei_geraete.sql, 20261210090000_geraet_abmelden.sql, 20261225090000_windows_geraet.sql
 */

/**
 * Ein Platz je Art: 'phone' = Handy, 'computer' = Mac (heißt aus Kompatibilität weiter so – so sind
 * die Macs schon eingetragen), 'windows' = Windows-PC.
 */
export type DeviceKind = 'phone' | 'computer' | 'windows';

/** Alle Plätze in der Reihenfolge, in der Profil → Geräte sie zeigt */
export const DEVICE_KINDS: DeviceKind[] = ['phone', 'computer', 'windows'];

/** „iPhone“, „Mac“ bzw. „Windows-PC“ – so heißen die Plätze in Hinweisen */
export const KIND_LABEL: Record<DeviceKind, string> = { phone: 'iPhone', computer: 'Mac', windows: 'Windows-PC' };

function isDeviceKind(v: unknown): v is DeviceKind {
  return v === 'phone' || v === 'computer' || v === 'windows';
}

/** Art des Geräts aus dem User-Agent (Web-Version bzw. Desktop-App): Handy-Browser, Windows oder sonst Mac */
export function kindFromUserAgent(ua: string): DeviceKind {
  if (/iPhone|iPad|Android/i.test(ua)) return 'phone';
  if (/Windows/i.test(ua)) return 'windows';
  return 'computer';
}

/** Lesbarer Name aus dem User-Agent: „Mac-App“, „Windows-App“ oder der Browser */
export function nameFromUserAgent(ua: string): string {
  if (/Electron/i.test(ua)) return /Windows/i.test(ua) ? 'Windows-App' : 'Mac-App';
  if (/iPhone|iPad/i.test(ua)) return 'Browser auf dem iPhone';
  if (/Android/i.test(ua)) return 'Browser auf Android';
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
  /** angemeldete Geräte des Kontos (höchstens ein Handy, ein Mac und ein Windows-PC) */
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
