import type { BookingRecord, ParkingLocation, Vehicle } from '../types/slotix';

/**
 * True when an API call failed because the backend endpoint is absent (404) or
 * the app is running as a static site without an API server. Used to keep the
 * booking checkout flow working in offline test mode.
 */
export function isMissingEndpointError(err: unknown): boolean {
  if (!err) return false;
  const status =
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 0;
  const message = err instanceof Error ? err.message : String(err);
  if (status === 404 && /not found/i.test(message)) return true;
  return /API endpoint not found|API not found|Failed to fetch|NetworkError|Load failed|Request failed \(404\)/i.test(
    message
  );
}

/** Builds a client-side booking record for offline test mode. */
export function buildLocalBooking(params: {
  profileId: number;
  vehicle: Vehicle | null;
  location: ParkingLocation;
  startTime: Date;
  endTime: Date;
  totalAmountCents: number;
  slotCode?: string;
  status?: BookingRecord['status'];
  paymentStatus?: BookingRecord['paymentStatus'];
}): BookingRecord {
  const now = new Date().toISOString();
  const ref = `LOCAL-${Date.now().toString(36).toUpperCase()}`;
  return {
    id: -Date.now(),
    bookingRef: ref,
    userProfileId: params.profileId,
    vehicleId: params.vehicle?.id ?? 0,
    locationId: params.location.id,
    slotId: 0,
    bookingType: 'instant',
    startTime: params.startTime.toISOString(),
    endTime: params.endTime.toISOString(),
    totalAmountCents: params.totalAmountCents,
    currency: 'INR',
    status: params.status ?? 'pending_payment',
    paymentStatus: params.paymentStatus ?? 'pending',
    createdAt: now,
    locationName: params.location.name,
    locationAddress: params.location.address,
    locationLat: params.location.latitude,
    locationLng: params.location.longitude,
    hourlyRateCents: params.location.hourlyRateCents,
    slotCode: params.slotCode ?? 'AUTO',
    plateNumber: params.vehicle?.plateNumber ?? '',
    vehicleLabel: `${params.vehicle?.make ?? ''} ${params.vehicle?.model ?? ''}`.trim(),
    vehicleType: params.vehicle?.vehicleType ?? 'car',
    session: null,
  };
}

/** Builds a local gate-entry QR token when the server endpoint is unavailable. */
export function buildLocalQrPass(booking: BookingRecord): {
  token: string;
  issuedAt: string;
  expiresAt: string;
} {
  const issuedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  return {
    token: `SLOTIX-ENTRY:${booking.bookingRef}:${booking.id}`,
    issuedAt,
    expiresAt,
  };
}
