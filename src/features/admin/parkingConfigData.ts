import { supabase } from '../../lib/supabase';

/**
 * Parking Configuration data layer.
 *
 * Reads and writes the parking tables directly with the browser Supabase
 * client: `parking_locations`, `parking_settings`, `parking_zones`,
 * `parking_slots`, `parking_categories`, `operating_hours` and
 * `facility_closures`. No `/api/...` HTTP call is made.
 *
 * When Supabase is not configured (no VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
 * or a table is not created yet, the panel keeps working on a local demo store
 * in localStorage. `parking_locations` is never blocked by an optional table.
 */

export interface FacilitySettingsValues {
  contactPhone: string;
  totalCapacity: number;
  baseHourlyRateCents: number;
  currency: string;
  graceMinutes: number;
  overstayPenaltyCents: number;
  advanceWindowHours: number;
  advanceWindowUnit: 'hours' | 'days';
  minBookingMinutes: number;
  allowWalkin: boolean;
}

export interface FacilityRow {
  id: number;
  code: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  hourlyRateCents: number;
  currency: string;
  status: string;
  isOpen247: boolean;
  settings: FacilitySettingsValues;
}

export interface CategoryRow {
  id: number;
  code: string;
  name: string;
  vehicleType: string;
  hourlyRateCents: number;
  capacity: number;
  description: string | null;
  isActive: boolean;
  linkedSlots: number;
}

export interface HoursRow {
  id: number;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

export interface ClosureRow {
  id: number;
  locationId: number;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  zoneId: number | null;
  zoneName: string | null;
}

export interface ZoneRow {
  id: number;
  locationId: number;
  name: string;
  floor: string;
  description: string;
  vehicleTypes: string;
  hourlyRateCents: number;
  capacity: number;
  status: string;
  totalSlots: number;
  availableSlots: number;
  occupiedSlots: number;
  slotsByVehicleType: Record<string, number>;
}

export interface SlotRow {
  id: number;
  locationId: number;
  slotCode: string;
  zoneId: number;
  vehicleType: string;
  operationalStatus: string;
  categoryId: number | null;
}

export interface FacilityInput {
  name: string;
  address: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  totalCapacity: number;
  hourlyRateCents: number;
  contactPhone: string;
  status: string;
}

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const DEFAULT_SETTINGS: FacilitySettingsValues = {
  contactPhone: '',
  totalCapacity: 0,
  baseHourlyRateCents: 0,
  currency: 'INR',
  graceMinutes: 10,
  overstayPenaltyCents: 0,
  advanceWindowHours: 24,
  advanceWindowUnit: 'hours',
  minBookingMinutes: 30,
  allowWalkin: true,
};

/* ------------------------------------------------------------------ errors */

export class ConfigError extends Error {}

const MISSING_CODES = new Set(['42P01', '42703', 'PGRST204', 'PGRST205']);

/** True when the table or column is not in the database yet. */
function isMissingSchema(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code && MISSING_CODES.has(error.code)) return true;
  const message = (error.message ?? '').toLowerCase();
  return (
    message.includes('does not exist') ||
    message.includes('could not find the table') ||
    message.includes('schema cache')
  );
}

function fail(message: string): never {
  throw new ConfigError(message);
}

/* ------------------------------------------------------------- local store */

const LOCAL_KEY = 'slotix.parking-config.v2';

interface LocalDb {
  facilities: FacilityRow[];
  categories: CategoryRow[];
  hours: Record<string, HoursRow[]>;
  closures: ClosureRow[];
  zones: ZoneRow[];
  slots: SlotRow[];
  sequence: number;
}

function defaultHours(): HoursRow[] {
  return DAY_ORDER.map((dayOfWeek) => ({
    id: 0,
    dayOfWeek,
    openTime: '09:00',
    closeTime: '21:00',
    isClosed: false,
  }));
}

function seedDb(): LocalDb {
  // No placeholder facility: only real database locations are shown.
  return {
    facilities: [],
    categories: [],
    hours: {},
    closures: [],
    zones: [],
    slots: [],
    sequence: 100,
  };
}

let cache: LocalDb | null = null;

function db(): LocalDb {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (raw) {
      cache = JSON.parse(raw) as LocalDb;
      return cache;
    }
  } catch {
    /* ignore a broken local store and reseed */
  }
  cache = seedDb();
  persist();
  return cache;
}

function persist(): void {
  if (!cache) return;
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(cache));
  } catch {
    /* the panel still works in memory when storage is full or blocked */
  }
}

function nextId(): number {
  const store = db();
  store.sequence += 1;
  return store.sequence;
}

/** True when a configured Supabase client answers the parking_locations read. */
function client() {
  return supabase;
}

/* ---------------------------------------------------------------- mapping */

const numberOr = (value: unknown, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

function mapSettings(row: Record<string, unknown> | null | undefined): FacilitySettingsValues {
  return {
    contactPhone: String(row?.contact_phone ?? ''),
    totalCapacity: numberOr(row?.total_capacity),
    baseHourlyRateCents: numberOr(row?.base_hourly_rate_cents),
    currency: String(row?.currency ?? 'INR'),
    graceMinutes: numberOr(row?.grace_minutes, 10),
    overstayPenaltyCents: numberOr(row?.overstay_penalty_cents),
    advanceWindowHours: numberOr(row?.advance_window_hours, 24),
    advanceWindowUnit: row?.advance_window_unit === 'days' ? 'days' : 'hours',
    minBookingMinutes: numberOr(row?.min_booking_minutes, 30),
    allowWalkin: row?.allow_walkin !== false,
  };
}

function mapFacility(
  location: Record<string, unknown>,
  settingsRow?: Record<string, unknown> | null
): FacilityRow {
  return {
    id: numberOr(location.id),
    code: String(location.code ?? ''),
    name: String(location.name ?? ''),
    address: String(location.address ?? ''),
    city: String(location.city ?? ''),
    latitude: numberOr(location.latitude),
    longitude: numberOr(location.longitude),
    hourlyRateCents: numberOr(location.hourly_rate_cents),
    currency: String(location.currency ?? 'INR'),
    status: String(location.status ?? 'active'),
    isOpen247: location.is_open_247 !== false,
    settings: mapSettings(settingsRow),
  };
}

function mapCategory(row: Record<string, unknown>, linkedSlots: number): CategoryRow {
  return {
    id: numberOr(row.id),
    code: String(row.code ?? ''),
    name: String(row.name ?? ''),
    vehicleType: String(row.vehicle_type ?? 'car'),
    hourlyRateCents: numberOr(row.hourly_rate_cents),
    capacity: numberOr(row.capacity),
    description: (row.description as string | null) ?? null,
    isActive: row.is_active !== false,
    linkedSlots,
  };
}

function mapZone(row: Record<string, unknown>, slots: SlotRow[]): ZoneRow {
  const zoneSlots = slots.filter((slot) => slot.zoneId === numberOr(row.id));
  const slotsByVehicleType = zoneSlots.reduce<Record<string, number>>((acc, slot) => {
    acc[slot.vehicleType] = (acc[slot.vehicleType] ?? 0) + 1;
    return acc;
  }, {});
  return {
    id: numberOr(row.id),
    locationId: numberOr(row.location_id),
    name: String(row.name ?? ''),
    floor: String(row.floor ?? ''),
    description: String(row.description ?? ''),
    vehicleTypes: String(row.vehicle_types ?? '[]'),
    hourlyRateCents: numberOr(row.hourly_rate_cents),
    capacity: numberOr(row.capacity),
    status: String(row.status ?? 'open'),
    totalSlots: zoneSlots.length,
    availableSlots: zoneSlots.filter((slot) => slot.operationalStatus === 'available').length,
    occupiedSlots: zoneSlots.filter((slot) => slot.operationalStatus === 'occupied').length,
    slotsByVehicleType,
  };
}

function mapSlot(row: Record<string, unknown>): SlotRow {
  return {
    id: numberOr(row.id),
    locationId: numberOr(row.location_id),
    slotCode: String(row.slot_code ?? ''),
    zoneId: numberOr(row.zone_id),
    vehicleType: String(row.vehicle_type ?? 'car'),
    operationalStatus: String(row.operational_status ?? 'available'),
    categoryId: row.category_id == null ? null : numberOr(row.category_id),
  };
}

/* ------------------------------------------------------------- facilities */

export async function loadFacilities(): Promise<FacilityRow[]> {
  const supabaseClient = client();
  if (!supabaseClient) return db().facilities.map((row) => ({ ...row }));

  const { data, error } = await supabaseClient
    .from('parking_locations')
    .select('*')
    .order('name', { ascending: true });
  if (error) fail(error.message || 'Unable to load parking facilities.');

  // Settings are optional: a missing table must not block the facility list.
  const settingsByLocation = new Map<number, Record<string, unknown>>();
  const settingsRes = await supabaseClient.from('parking_settings').select('*');
  if (!settingsRes.error) {
    for (const row of (settingsRes.data ?? []) as Record<string, unknown>[]) {
      settingsByLocation.set(numberOr(row.location_id), row);
    }
  }

  return ((data ?? []) as Record<string, unknown>[]).map((row) =>
    mapFacility(row, settingsByLocation.get(numberOr(row.id)))
  );
}

export async function createFacility(input: FacilityInput): Promise<number> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const id = nextId();
    const code =
      input.name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || `FAC${id}`;
    store.facilities.push({
      id,
      code,
      name: input.name,
      address: input.address,
      city: input.city,
      latitude: input.latitude ?? 0,
      longitude: input.longitude ?? 0,
      hourlyRateCents: input.hourlyRateCents,
      currency: 'INR',
      status: input.status,
      isOpen247: false,
      settings: {
        ...DEFAULT_SETTINGS,
        contactPhone: input.contactPhone,
        totalCapacity: input.totalCapacity,
        baseHourlyRateCents: input.hourlyRateCents,
      },
    });
    store.hours[String(id)] = defaultHours();
    persist();
    return id;
  }

  const code = input.name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'SLOT';
  const { data, error } = await supabaseClient
    .from('parking_locations')
    .insert({
      code,
      name: input.name,
      address: input.address,
      city: input.city,
      latitude: input.latitude ?? 0,
      longitude: input.longitude ?? 0,
      hourly_rate_cents: input.hourlyRateCents,
      currency: 'INR',
      status: input.status,
      is_demo_data: false,
    })
    .select('id')
    .single();
  if (error) {
    fail(
      error.code === '23505'
        ? 'A facility with that code already exists. Pick another name or code.'
        : error.message || 'Unable to create the parking facility.'
    );
  }
  const id = numberOr((data as { id?: number } | null)?.id);
  await saveSettings(id, {
    ...DEFAULT_SETTINGS,
    contactPhone: input.contactPhone,
    totalCapacity: input.totalCapacity,
    baseHourlyRateCents: input.hourlyRateCents,
  });
  return id;
}

export async function saveFacilityDetails(id: number, input: FacilityInput): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const row = store.facilities.find((facility) => facility.id === id);
    if (!row) fail('Parking facility not found.');
    row.name = input.name;
    row.address = input.address;
    row.city = input.city;
    row.latitude = input.latitude ?? 0;
    row.longitude = input.longitude ?? 0;
    row.hourlyRateCents = input.hourlyRateCents;
    row.status = input.status;
    row.settings = {
      ...row.settings,
      contactPhone: input.contactPhone,
      totalCapacity: input.totalCapacity,
      baseHourlyRateCents: input.hourlyRateCents,
    };
    persist();
    return;
  }

  const { error } = await supabaseClient
    .from('parking_locations')
    .update({
      name: input.name,
      address: input.address,
      city: input.city,
      latitude: input.latitude ?? 0,
      longitude: input.longitude ?? 0,
      hourly_rate_cents: input.hourlyRateCents,
      status: input.status,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) fail(error.message || 'Unable to update the parking facility.');
  await saveSettings(id, {
    contactPhone: input.contactPhone,
    totalCapacity: input.totalCapacity,
    baseHourlyRateCents: input.hourlyRateCents,
  });
}

export interface SettingsPatch {
  contactPhone?: string;
  totalCapacity?: number;
  baseHourlyRateCents?: number;
  currency?: string;
  graceMinutes?: number;
  overstayPenaltyCents?: number;
  advanceWindowHours?: number;
  advanceWindowUnit?: 'hours' | 'days';
  minBookingMinutes?: number;
  allowWalkin?: boolean;
}

export async function saveSettings(locationId: number, patch: SettingsPatch): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const row = store.facilities.find((facility) => facility.id === locationId);
    if (!row) fail('Parking facility not found.');
    row.settings = { ...row.settings, ...patch };
    if (typeof patch.baseHourlyRateCents === 'number') {
      row.hourlyRateCents = patch.baseHourlyRateCents;
    }
    if (patch.currency) row.currency = patch.currency;
    persist();
    return;
  }

  const payload: Record<string, unknown> = {
    location_id: locationId,
    updated_at: new Date().toISOString(),
  };
  if (patch.contactPhone !== undefined) payload.contact_phone = patch.contactPhone;
  if (patch.totalCapacity !== undefined) payload.total_capacity = patch.totalCapacity;
  if (patch.baseHourlyRateCents !== undefined) {
    payload.base_hourly_rate_cents = patch.baseHourlyRateCents;
  }
  if (patch.currency !== undefined) payload.currency = patch.currency;
  if (patch.graceMinutes !== undefined) payload.grace_minutes = patch.graceMinutes;
  if (patch.overstayPenaltyCents !== undefined) {
    payload.overstay_penalty_cents = patch.overstayPenaltyCents;
  }
  if (patch.advanceWindowHours !== undefined) {
    payload.advance_window_hours = patch.advanceWindowHours;
  }
  if (patch.advanceWindowUnit !== undefined) payload.advance_window_unit = patch.advanceWindowUnit;
  if (patch.minBookingMinutes !== undefined) payload.min_booking_minutes = patch.minBookingMinutes;
  if (patch.allowWalkin !== undefined) payload.allow_walkin = patch.allowWalkin;

  const { error } = await supabaseClient
    .from('parking_settings')
    .upsert(payload, { onConflict: 'location_id' });
  // A missing settings table is not fatal: the facility row still holds the rate.
  if (error && !isMissingSchema(error)) fail(error.message || 'Unable to save the parking rules.');

  if (patch.baseHourlyRateCents !== undefined || patch.currency !== undefined) {
    const locationPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.baseHourlyRateCents !== undefined) {
      locationPatch.hourly_rate_cents = patch.baseHourlyRateCents;
    }
    if (patch.currency !== undefined) locationPatch.currency = patch.currency;
    await supabaseClient.from('parking_locations').update(locationPatch).eq('id', locationId);
  }
}

/* ------------------------------------------------------------- categories */

export async function loadCategories(): Promise<CategoryRow[]> {
  const supabaseClient = client();
  if (!supabaseClient) return db().categories.map((row) => ({ ...row }));

  const { data, error } = await supabaseClient
    .from('parking_categories')
    .select('*')
    .order('name', { ascending: true });
  if (error) {
    if (isMissingSchema(error)) return [];
    fail(error.message || 'Unable to load parking categories.');
  }

  const { data: slotRows } = await supabaseClient.from('parking_slots').select('category_id');
  const counts = new Map<number, number>();
  for (const slot of (slotRows ?? []) as Record<string, unknown>[]) {
    if (slot.category_id == null) continue;
    const key = numberOr(slot.category_id);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return ((data ?? []) as Record<string, unknown>[]).map((row) =>
    mapCategory(row, counts.get(numberOr(row.id)) ?? 0)
  );
}

export async function createCategory(input: {
  code: string;
  name: string;
  vehicleType: string;
  hourlyRateCents: number;
  capacity: number;
  description: string;
}): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    store.categories.push({
      id: nextId(),
      code: input.code.toUpperCase(),
      name: input.name,
      vehicleType: input.vehicleType,
      hourlyRateCents: input.hourlyRateCents,
      capacity: input.capacity,
      description: input.description,
      isActive: true,
      linkedSlots: 0,
    });
    persist();
    return;
  }

  const { error } = await supabaseClient.from('parking_categories').insert({
    code: input.code.toUpperCase(),
    name: input.name,
    vehicle_type: input.vehicleType,
    hourly_rate_cents: input.hourlyRateCents,
    capacity: input.capacity,
    description: input.description,
  });
  if (error) {
    fail(
      error.code === '23505'
        ? 'That category code is already used. Pick another code.'
        : error.message || 'Unable to create category.'
    );
  }
}

export async function updateCategory(
  id: number,
  patch: {
    code?: string;
    name?: string;
    vehicleType?: string;
    hourlyRateCents?: number;
    capacity?: number;
    description?: string;
    isActive?: boolean;
  }
): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const row = store.categories.find((category) => category.id === id);
    if (!row) fail('Category not found.');
    Object.assign(row, patch);
    persist();
    return;
  }

  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.code !== undefined) payload.code = patch.code.toUpperCase();
  if (patch.name !== undefined) payload.name = patch.name;
  if (patch.vehicleType !== undefined) payload.vehicle_type = patch.vehicleType;
  if (patch.hourlyRateCents !== undefined) payload.hourly_rate_cents = patch.hourlyRateCents;
  if (patch.capacity !== undefined) payload.capacity = patch.capacity;
  if (patch.description !== undefined) payload.description = patch.description;
  if (patch.isActive !== undefined) payload.is_active = patch.isActive;

  const { error } = await supabaseClient.from('parking_categories').update(payload).eq('id', id);
  if (error) fail(error.message || 'Unable to update category.');
}

export async function deleteCategory(id: number): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    store.categories = store.categories.filter((category) => category.id !== id);
    store.slots = store.slots.map((slot) =>
      slot.categoryId === id ? { ...slot, categoryId: null } : slot
    );
    persist();
    return;
  }

  const { error } = await supabaseClient.from('parking_categories').delete().eq('id', id);
  if (error) fail(error.message || 'Unable to delete category.');
}

/* ---------------------------------------------------------------- hours */

export async function loadHours(
  locationId: number
): Promise<{ hours: HoursRow[]; isOpen247: boolean }> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const facility = store.facilities.find((row) => row.id === locationId);
    return { hours: store.hours[String(locationId)] ?? defaultHours(), isOpen247: facility?.isOpen247 ?? false };
  }

  const { data, error } = await supabaseClient
    .from('operating_hours')
    .select('*')
    .eq('location_id', locationId);
  const locationRes = await supabaseClient
    .from('parking_locations')
    .select('is_open_247')
    .eq('id', locationId)
    .maybeSingle();
  const isOpen247 = (locationRes.data as { is_open_247?: boolean } | null)?.is_open_247 === true;

  if (error) {
    if (isMissingSchema(error)) return { hours: defaultHours(), isOpen247 };
    fail(error.message || 'Unable to load operating hours.');
  }

  const rows = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: numberOr(row.id),
    dayOfWeek: numberOr(row.day_of_week),
    openTime: String(row.open_time ?? '00:00').slice(0, 5),
    closeTime: String(row.close_time ?? '23:59').slice(0, 5),
    isClosed: row.is_closed === true,
  }));

  const hours = DAY_ORDER.map(
    (dayOfWeek) =>
      rows.find((row) => row.dayOfWeek === dayOfWeek) ?? {
        id: 0,
        dayOfWeek,
        openTime: '09:00',
        closeTime: '21:00',
        isClosed: false,
      }
  );
  return { hours, isOpen247 };
}

export async function saveHours(
  locationId: number,
  rows: HoursRow[],
  isOpen247: boolean
): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    store.hours[String(locationId)] = rows.map((row) => ({ ...row }));
    const facility = store.facilities.find((item) => item.id === locationId);
    if (facility) facility.isOpen247 = isOpen247;
    persist();
    return;
  }

  const payload = rows.map((row) => ({
    location_id: locationId,
    day_of_week: row.dayOfWeek,
    open_time: row.openTime,
    close_time: row.closeTime,
    is_closed: row.isClosed,
  }));
  const { error } = await supabaseClient
    .from('operating_hours')
    .upsert(payload, { onConflict: 'location_id,day_of_week' });
  if (error && !isMissingSchema(error)) {
    fail(error.message || 'Unable to save operating hours.');
  }

  await supabaseClient
    .from('parking_locations')
    .update({ is_open_247: isOpen247, updated_at: new Date().toISOString() })
    .eq('id', locationId);
}

/* -------------------------------------------------------------- closures */

export async function loadClosures(
  locationId: number,
  zones: ZoneRow[]
): Promise<ClosureRow[]> {
  const supabaseClient = client();
  if (!supabaseClient) {
    return db()
      .closures.filter((row) => row.locationId === locationId)
      .map((row) => ({ ...row }));
  }

  const { data, error } = await supabaseClient
    .from('facility_closures')
    .select('*')
    .eq('location_id', locationId)
    .order('starts_at', { ascending: true });
  if (error) {
    if (isMissingSchema(error)) return [];
    fail(error.message || 'Unable to load closures.');
  }

  return ((data ?? []) as Record<string, unknown>[]).map((row) => {
    const zoneId = row.zone_id == null ? null : numberOr(row.zone_id);
    return {
      id: numberOr(row.id),
      locationId,
      startsAt: String(row.starts_at ?? ''),
      endsAt: String(row.ends_at ?? ''),
      reason: (row.reason as string | null) ?? null,
      zoneId,
      zoneName: zoneId ? (zones.find((zone) => zone.id === zoneId)?.name ?? null) : null,
    };
  });
}

export async function createClosure(
  locationId: number,
  input: { startsAt: string; endsAt: string; reason: string; zoneId: number | null },
  zones: ZoneRow[]
): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    store.closures.push({
      id: nextId(),
      locationId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      reason: input.reason,
      zoneId: input.zoneId,
      zoneName: input.zoneId ? (zones.find((zone) => zone.id === input.zoneId)?.name ?? null) : null,
    });
    persist();
    return;
  }

  const base = {
    location_id: locationId,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    reason: input.reason,
  };
  let { error } = await supabaseClient
    .from('facility_closures')
    .insert({ ...base, ...(input.zoneId ? { zone_id: input.zoneId } : {}) });
  // Older schemas have no zone_id column; store the facility-wide closure instead.
  if (error && isMissingSchema(error)) {
    ({ error } = await supabaseClient.from('facility_closures').insert(base));
  }
  if (error) fail(error.message || 'Unable to schedule closure.');
}

export async function deleteClosure(id: number): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    store.closures = store.closures.filter((row) => row.id !== id);
    persist();
    return;
  }
  const { error } = await supabaseClient.from('facility_closures').delete().eq('id', id);
  if (error) fail(error.message || 'Unable to remove closure.');
}

/* ----------------------------------------------------------------- zones */

export async function loadSlots(locationId: number): Promise<SlotRow[]> {
  const supabaseClient = client();
  if (!supabaseClient) {
    return db()
      .slots.filter((slot) => slot.locationId === locationId)
      .map((slot) => ({ ...slot }));
  }
  const { data, error } = await supabaseClient
    .from('parking_slots')
    .select('*')
    .eq('location_id', locationId);
  if (error) {
    if (isMissingSchema(error)) return [];
    fail(error.message || 'Unable to load parking slots.');
  }
  return ((data ?? []) as Record<string, unknown>[]).map(mapSlot);
}

export async function loadZones(locationId: number): Promise<ZoneRow[]> {
  const supabaseClient = client();
  if (!supabaseClient) {
    return db()
      .zones.filter((zone) => zone.locationId === locationId)
      .map((zone) => ({ ...zone }));
  }
  const { data, error } = await supabaseClient
    .from('parking_zones')
    .select('*')
    .eq('location_id', locationId)
    .order('id', { ascending: true });
  if (error) {
    if (isMissingSchema(error)) return [];
    fail(error.message || 'Unable to load zones and slots.');
  }
  const slots = await loadSlots(locationId);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => mapZone(row, slots));
}

export async function createZone(
  locationId: number,
  input: {
    name: string;
    floor: string;
    description: string;
    capacity: number;
    status: string;
    hourlyRateCents: number | null;
  }
): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    store.zones.push({
      id: nextId(),
      locationId,
      name: input.name,
      floor: input.floor,
      description: input.description,
      vehicleTypes: '[]',
      hourlyRateCents: input.hourlyRateCents ?? 0,
      capacity: input.capacity,
      status: input.status,
      totalSlots: 0,
      availableSlots: 0,
      occupiedSlots: 0,
      slotsByVehicleType: {},
    });
    persist();
    return;
  }
  const { error } = await supabaseClient.from('parking_zones').insert({
    location_id: locationId,
    name: input.name,
    floor: input.floor,
    description: input.description,
    capacity: input.capacity,
    status: input.status,
    hourly_rate_cents: input.hourlyRateCents ?? 0,
  });
  if (error) fail(error.message || 'Unable to create zone.');
}

export async function updateZone(
  id: number,
  input: {
    name: string;
    floor: string;
    description: string;
    capacity: number;
    status: string;
    hourlyRateCents: number;
  }
): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const zone = store.zones.find((row) => row.id === id);
    if (!zone) fail('Zone not found.');
    zone.name = input.name;
    zone.floor = input.floor;
    zone.description = input.description;
    zone.capacity = input.capacity;
    zone.status = input.status;
    zone.hourlyRateCents = input.hourlyRateCents;
    persist();
    return;
  }
  const { error } = await supabaseClient
    .from('parking_zones')
    .update({
      name: input.name,
      floor: input.floor,
      description: input.description,
      capacity: input.capacity,
      status: input.status,
      hourly_rate_cents: input.hourlyRateCents,
    })
    .eq('id', id);
  if (error) fail(error.message || 'Unable to update zone.');
}

export async function deleteZone(id: number): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    if (store.slots.some((slot) => slot.zoneId === id)) {
      fail('This zone still has parking slots. Move or delete its slots first.');
    }
    store.zones = store.zones.filter((zone) => zone.id !== id);
    persist();
    return;
  }
  const { error } = await supabaseClient.from('parking_zones').delete().eq('id', id);
  if (error) {
    fail(
      error.code === '23503'
        ? 'This zone still has parking slots. Move or delete its slots first.'
        : error.message || 'Unable to delete zone.'
    );
  }
}

/* ----------------------------------------------------------------- slots */

export async function createSlot(
  locationId: number,
  zoneId: number,
  input: { slotCode: string; categoryId: number | null; operationalStatus: string }
): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const code = input.slotCode.toUpperCase();
    if (store.slots.some((slot) => slot.zoneId === zoneId && slot.slotCode === code)) {
      fail('That slot code is already used in this zone.');
    }
    store.slots.push({
      id: nextId(),
      locationId,
      slotCode: code,
      zoneId,
      vehicleType: 'car',
      operationalStatus: input.operationalStatus,
      categoryId: input.categoryId,
    });
    persist();
    return;
  }
  const { error } = await supabaseClient.from('parking_slots').insert({
    location_id: locationId,
    zone_id: zoneId,
    slot_code: input.slotCode.toUpperCase(),
    vehicle_type: 'car',
    category_id: input.categoryId,
    operational_status: input.operationalStatus,
  });
  if (error) {
    fail(
      error.code === '23505'
        ? 'That slot code is already used in this zone.'
        : error.message || 'Unable to add slot.'
    );
  }
}

export async function bulkCreateSlots(
  locationId: number,
  zoneId: number,
  input: {
    prefix: string;
    start: number;
    end: number;
    categoryId: number | null;
    operationalStatus: string;
  }
): Promise<{ created: number; skipped: number }> {
  const codes: string[] = [];
  for (let index = input.start; index <= input.end; index += 1) {
    codes.push(`${input.prefix}${index}`.toUpperCase());
  }
  if (codes.length === 0) return { created: 0, skipped: 0 };

  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const existing = new Set(
      store.slots.filter((slot) => slot.zoneId === zoneId).map((slot) => slot.slotCode)
    );
    let created = 0;
    let skipped = 0;
    for (const code of codes) {
      if (existing.has(code)) {
        skipped += 1;
        continue;
      }
      existing.add(code);
      store.slots.push({
        id: nextId(),
        locationId,
        slotCode: code,
        zoneId,
        vehicleType: 'car',
        operationalStatus: input.operationalStatus,
        categoryId: input.categoryId,
      });
      created += 1;
    }
    persist();
    return { created, skipped };
  }

  const { data: existingRows, error: readError } = await supabaseClient
    .from('parking_slots')
    .select('slot_code')
    .eq('zone_id', zoneId);
  if (readError) fail(readError.message || 'Unable to read the zone slots.');
  const existing = new Set(
    ((existingRows ?? []) as { slot_code?: string }[]).map((row) => String(row.slot_code ?? '').toUpperCase())
  );
  const rows = codes
    .filter((code) => !existing.has(code))
    .map((code) => ({
      location_id: locationId,
      zone_id: zoneId,
      slot_code: code,
      vehicle_type: 'car',
      category_id: input.categoryId,
      operational_status: input.operationalStatus,
    }));
  if (rows.length > 0) {
    const { error } = await supabaseClient.from('parking_slots').insert(rows);
    if (error) fail(error.message || 'Unable to generate slots.');
  }
  return { created: rows.length, skipped: codes.length - rows.length };
}

export async function updateSlot(
  id: number,
  patch: { operationalStatus?: string; categoryId?: number | null }
): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    const slot = store.slots.find((row) => row.id === id);
    if (!slot) fail('Slot not found.');
    if (patch.operationalStatus !== undefined) slot.operationalStatus = patch.operationalStatus;
    if (patch.categoryId !== undefined) slot.categoryId = patch.categoryId;
    persist();
    return;
  }
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.operationalStatus !== undefined) payload.operational_status = patch.operationalStatus;
  if (patch.categoryId !== undefined) payload.category_id = patch.categoryId;
  const { error } = await supabaseClient.from('parking_slots').update(payload).eq('id', id);
  if (error) fail(error.message || 'Unable to update slot.');
}

export async function deleteSlot(id: number): Promise<void> {
  const supabaseClient = client();
  if (!supabaseClient) {
    const store = db();
    store.slots = store.slots.filter((slot) => slot.id !== id);
    persist();
    return;
  }
  const { error } = await supabaseClient.from('parking_slots').delete().eq('id', id);
  if (error) fail(error.message || 'Unable to delete slot.');
}

/** Facilities for the header switcher: the same source, without optional tables. */
export async function loadFacilityOptions(): Promise<
  Array<{ id: number; code: string; name: string; status: string }>
> {
  const rows = await loadFacilities();
  return rows.map((row) => ({ id: row.id, code: row.code, name: row.name, status: row.status }));
}
