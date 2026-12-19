import { and, eq, gt, inArray, lte, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { bookings, cctvEvents, parkingSessions, vehicles } from '../db/schema.ts';
import { readAllParkingSettings } from './parkingSettings.ts';

export interface LiveLocationMetrics {
  locationId: number;
  totalCapacity: number;
  occupied: number;
  reserved: number;
  available: number;
  remaining: number;
  full: boolean;
  anprReads: number;
  activeSessions: number;
  updatedAt: string;
}

function normalizePlate(raw: string | null | undefined): string {
  return String(raw ?? '').trim().toUpperCase();
}

/** Test/sandbox ANPR rows never count toward live dashboard numbers. */
function isSandboxRow(row: {
  sourceSystem?: string | null;
  sourceEventId?: string | null;
  sourceCameraId?: string | null;
}): boolean {
  const haystack = `${row.sourceSystem ?? ''} ${row.sourceEventId ?? ''} ${row.sourceCameraId ?? ''}`;
  return haystack.toLowerCase().includes('sandbox');
}

function emptyMetrics(locationId: number): LiveLocationMetrics {
  return {
    locationId,
    totalCapacity: 0,
    occupied: 0,
    reserved: 0,
    available: 0,
    remaining: 0,
    full: true,
    anprReads: 0,
    activeSessions: 0,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Live metrics per facility, computed from one shared source of truth:
 * - totalCapacity: parking_settings.total_capacity
 * - occupied: confirmed ENTRY/EXIT (vehicle_entry / vehicle_exit) replay per plate,
 *   plus active parking_sessions not already represented by an ANPR event
 * - reserved: confirmed bookings in the current window (start <= now + 15m, end > now)
 *   that are not already inside (no active session, plate not in the inside set)
 * - available = max(0, totalCapacity - occupied - reserved)
 *   (reserved is kept separate from occupied, matching the existing card formula)
 * - anprReads: non-dismissed plate reads at the facility
 */
export async function computeLiveMetrics(
  locationIds: number[]
): Promise<Map<number, LiveLocationMetrics>> {
  const uniqueIds = [...new Set(locationIds.filter((id) => Number.isInteger(id) && id > 0))];
  const result = new Map<number, LiveLocationMetrics>();
  if (uniqueIds.length === 0) return result;

  const now = new Date();
  const bookingWindowEnd = new Date(now.getTime() + 15 * 60_000);

  // Sequential reads keep connection pressure low on pooled databases while the
  // dashboards poll this endpoint every 2 seconds.
  const settingsMap = await readAllParkingSettings();
  const eventRows = await db
    .select({
      id: cctvEvents.id,
      locationId: cctvEvents.locationId,
      eventType: cctvEvents.eventType,
      plateText: cctvEvents.plateText,
      eventTimestamp: cctvEvents.eventTimestamp,
      sourceSystem: cctvEvents.sourceSystem,
      sourceEventId: cctvEvents.sourceEventId,
      sourceCameraId: cctvEvents.sourceCameraId,
    })
    .from(cctvEvents)
    .where(
      and(
        inArray(cctvEvents.locationId, uniqueIds),
        ne(cctvEvents.reviewStatus, 'dismissed')
      )
    )
    .orderBy(cctvEvents.eventTimestamp, cctvEvents.id);
  const sessionRows = await db
    .select({
      locationId: parkingSessions.locationId,
      bookingId: parkingSessions.bookingId,
      plateNumber: vehicles.plateNumber,
    })
    .from(parkingSessions)
    .innerJoin(vehicles, eq(parkingSessions.vehicleId, vehicles.id))
    .where(
      and(
        inArray(parkingSessions.locationId, uniqueIds),
        eq(parkingSessions.status, 'active')
      )
    );
  const bookingRows = await db
    .select({
      id: bookings.id,
      locationId: bookings.locationId,
      plateNumber: vehicles.plateNumber,
    })
    .from(bookings)
    .innerJoin(vehicles, eq(bookings.vehicleId, vehicles.id))
    .where(
      and(
        inArray(bookings.locationId, uniqueIds),
        eq(bookings.status, 'confirmed'),
        lte(bookings.startTime, bookingWindowEnd),
        gt(bookings.endTime, now)
      )
    );

  type State = {
    inside: Set<string>;
    seenPlates: Set<string>;
    anprReads: number;
    activeSessions: number;
    activeBookingIds: Set<number>;
    reservedCount: number;
  };
  const states = new Map<number, State>();
  for (const id of uniqueIds) {
    states.set(id, {
      inside: new Set(),
      seenPlates: new Set(),
      anprReads: 0,
      activeSessions: 0,
      activeBookingIds: new Set(),
      reservedCount: 0,
    });
  }

  for (const row of eventRows) {
    const state = states.get(row.locationId);
    if (!state || isSandboxRow(row)) continue;
    const plate = normalizePlate(row.plateText);
    if (plate) state.anprReads += 1;
    if (row.eventType === 'vehicle_entry') {
      if (!plate) continue;
      state.seenPlates.add(plate);
      if (!state.inside.has(plate)) state.inside.add(plate);
    } else if (row.eventType === 'vehicle_exit') {
      if (!plate) continue;
      state.seenPlates.add(plate);
      state.inside.delete(plate);
    }
  }

  for (const session of sessionRows) {
    const state = states.get(session.locationId);
    if (!state) continue;
    state.activeSessions += 1;
    state.activeBookingIds.add(session.bookingId);
    const plate = normalizePlate(session.plateNumber);
    if (!plate) continue;
    // ANPR ENTRY/EXIT is authoritative when the plate has event history.
    if (!state.seenPlates.has(plate)) state.inside.add(plate);
  }

  for (const booking of bookingRows) {
    const state = states.get(booking.locationId);
    if (!state) continue;
    if (state.activeBookingIds.has(booking.id)) continue;
    const plate = normalizePlate(booking.plateNumber);
    if (plate && state.inside.has(plate)) continue;
    state.reservedCount += 1;
  }

  for (const id of uniqueIds) {
    const state = states.get(id);
    if (!state) continue;
    const totalCapacity = Math.max(0, Math.floor(settingsMap.get(id)?.totalCapacity ?? 0));
    const occupied = Math.max(0, Math.min(state.inside.size, totalCapacity));
    const reserved = Math.max(0, state.reservedCount);
    const available = Math.max(0, totalCapacity - occupied - reserved);
    result.set(id, {
      locationId: id,
      totalCapacity,
      occupied,
      reserved,
      available,
      remaining: available,
      full: available === 0,
      anprReads: state.anprReads,
      activeSessions: state.activeSessions,
      updatedAt: new Date().toISOString(),
    });
  }

  return result;
}

export async function computeLiveLocationMetrics(locationId: number): Promise<LiveLocationMetrics> {
  const metrics = await computeLiveMetrics([locationId]);
  return metrics.get(locationId) ?? emptyMetrics(locationId);
}
