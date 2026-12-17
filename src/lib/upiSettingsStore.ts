/**
 * Local (device) persistence for the admin/manager UPI ID setting.
 * Values are stored per owner (admin profile id) and per owned facility
 * location id so the setting survives reloads and still works when the API is
 * unavailable. Only custom overrides are stored, never the platform default.
 */
const ADMIN_PREFIX = 'slotix:upi-settings:admin:';
const LOCATION_PREFIX = 'slotix:upi-settings:location:';

export interface LocalUpiSettings {
  merchantUpiId: string;
  ownerId?: number | null;
  locationId: number | null;
  locationIds?: number[];
  updatedAt: string;
}

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function toPositiveId(value: unknown): number | null {
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null;
}

function readEntry(key: string): LocalUpiSettings | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalUpiSettings>;
    const merchantUpiId = typeof parsed.merchantUpiId === 'string' ? parsed.merchantUpiId.trim() : '';
    if (!merchantUpiId) return null;
    return {
      merchantUpiId,
      ownerId: toPositiveId(parsed.ownerId),
      locationId: toPositiveId(parsed.locationId),
      locationIds: Array.isArray(parsed.locationIds)
        ? parsed.locationIds
            .map((id) => toPositiveId(id))
            .filter((id): id is number => id !== null)
        : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

function matchesOwner(entry: LocalUpiSettings, ownerId?: number | null): boolean {
  if (!ownerId) return true;
  return entry.ownerId == null || entry.ownerId === ownerId;
}

function entryCoversLocation(entry: LocalUpiSettings, locationId: number): boolean {
  return (
    entry.locationId === locationId ||
    Boolean(entry.locationIds && entry.locationIds.includes(locationId))
  );
}

export function readLocalUpiSettingsForAdmin(
  adminId: number | null | undefined
): LocalUpiSettings | null {
  const id = toPositiveId(adminId);
  if (!id) return null;
  return readEntry(`${ADMIN_PREFIX}${id}`);
}

export function readLocalUpiSettingsForLocation(
  locationId: number | null | undefined,
  ownerId?: number | null
): LocalUpiSettings | null {
  const id = toPositiveId(locationId);
  if (!id) return null;
  const direct = readEntry(`${LOCATION_PREFIX}${id}`);
  if (direct && matchesOwner(direct, ownerId)) return direct;
  return null;
}

/**
 * Finds the best locally saved custom setting for a facility: the facility key
 * first (matching the owner when known), then an owner key that covers it.
 */
export function resolveLocalUpiSettingsForLocation(
  locationId: number | null | undefined,
  ownerId?: number | null
): LocalUpiSettings | null {
  const id = toPositiveId(locationId);
  if (!id) return null;
  const direct = readLocalUpiSettingsForLocation(id, ownerId);
  if (direct) return direct;
  const store = storage();
  if (!store) return null;
  try {
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (!key || !key.startsWith(ADMIN_PREFIX)) continue;
      const entry = readEntry(key);
      if (entry && matchesOwner(entry, ownerId) && entryCoversLocation(entry, id)) {
        return entry;
      }
    }
  } catch {
    // Ignore storage read errors.
  }
  return null;
}

/** Checkout lookup: facility cache first, then the owner's own cache key. */
export function resolveLocalUpiSettingsForCheckout(
  locationId: number | null | undefined,
  ownerId?: number | null
): LocalUpiSettings | null {
  return (
    resolveLocalUpiSettingsForLocation(locationId, ownerId) ??
    readLocalUpiSettingsForAdmin(ownerId)
  );
}

/** Saves the custom UPI ID for the owner and every owned facility. */
export function saveLocalUpiSettings(params: {
  adminId: number | null | undefined;
  locationId?: number | null;
  locationIds?: Array<number | null | undefined>;
  merchantUpiId: string;
}): LocalUpiSettings | null {
  const store = storage();
  if (!store) return null;
  const ownerId = toPositiveId(params.adminId);
  const merchantUpiId = params.merchantUpiId.trim();
  const selectedLocationId = toPositiveId(params.locationId);
  const allLocationIds = Array.from(
    new Set(
      [...(params.locationIds ?? []), selectedLocationId]
        .map((id) => toPositiveId(id))
        .filter((id): id is number => id !== null)
    )
  );

  try {
    const adminKey = ownerId ? `${ADMIN_PREFIX}${ownerId}` : null;
    const locationKeys = allLocationIds.map((id) => `${LOCATION_PREFIX}${id}`);

    // Clear old QR image data that earlier versions stored in these keys.
    for (const key of [...(adminKey ? [adminKey] : []), ...locationKeys]) {
      const raw = store.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if ('qrImageUrl' in parsed) {
          delete parsed.qrImageUrl;
          store.setItem(key, JSON.stringify(parsed));
        }
      } catch {
        // Ignore malformed legacy entries.
      }
    }

    if (!merchantUpiId) {
      if (adminKey) store.removeItem(adminKey);
      for (const key of locationKeys) store.removeItem(key);
      if (ownerId) {
        const ownedKeys: string[] = [];
        for (let i = 0; i < store.length; i += 1) {
          const key = store.key(i);
          if (!key) continue;
          const entry = readEntry(key);
          if (entry?.ownerId === ownerId) ownedKeys.push(key);
        }
        for (const key of ownedKeys) store.removeItem(key);
      }
      return null;
    }

    const entry: LocalUpiSettings = {
      merchantUpiId,
      ownerId,
      locationId: selectedLocationId ?? allLocationIds[0] ?? null,
      locationIds: allLocationIds,
      updatedAt: new Date().toISOString(),
    };
    const serialized = JSON.stringify(entry);
    if (adminKey) store.setItem(adminKey, serialized);
    for (const key of locationKeys) store.setItem(key, serialized);
    return entry;
  } catch {
    // Storage may be blocked; ignore and let the API path handle it.
    return null;
  }
}
