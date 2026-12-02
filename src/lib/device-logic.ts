/**
 * Reine Logik zu „ein Handy + ein Computer gleichzeitig“ (ohne App-Abhängigkeiten, daher testbar).
 * Skripte: 20261124090000_zwei_geraete.sql, 20261210090000_geraet_abmelden.sql
 */

export type DeviceKind = 'phone' | 'computer';

/** „iPhone“ bzw. „Mac“ – so heißen die beiden Plätze in Hinweisen */
export const KIND_LABEL: Record<DeviceKind, string> = { phone: 'iPhone', computer: 'Mac' };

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
  /** angemeldete Geräte des Kontos (höchstens ein Handy und ein Computer) */
  devices: AccountDevice[];
};

export const OPEN_DEVICE_STATUS: DeviceStatus = { active: true, limited: false, devices: [] };

/** Antwort von device_status lesen (fehlerhafte Einträge auslassen) */
export function parseDeviceStatus(raw: unknown): DeviceStatus {
  if (!raw || typeof raw !== 'object') return OPEN_DEVICE_STATUS;
  const r = raw as Record<string, unknown>;
  const kind = (v: unknown): DeviceKind | null => (v === 'phone' || v === 'computer' ? v : null);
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

/** Das andere Gerät, das dieses abmelden darf: nur wenn dieses Gerät selbst einen Platz hat */
export function otherDevice(devices: AccountDevice[]): AccountDevice | null {
  if (!devices.some((d) => d.mine)) return null;
  return devices.find((d) => !d.mine) ?? null;
}

/** Hinweis auf der Anmeldeseite, nachdem ein anderes Gerät dieses abgemeldet hat */
export function signedOutNotice(by: string | null | undefined): string {
  const name = by?.trim();
  return name
    ? `Du wurdest von einem anderen Gerät abgemeldet (${name}). Melde dich neu an, wenn du Lunaxora hier wieder nutzen willst.`
    : 'Du wurdest von einem anderen Gerät abgemeldet. Melde dich neu an, wenn du Lunaxora hier wieder nutzen willst.';
}
