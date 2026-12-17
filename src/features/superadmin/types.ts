export interface SaAlert {
  id: string;
  tone: 'critical' | 'warn' | 'info';
  title: string;
  detail: string;
}

export interface SaOverview {
  summary: {
    totalLocations: number;
    activeLocations: number;
    inactiveLocations: number;
    totalSlots: number;
    occupiedSlots: number;
    availableSlots: number;
    reservedSlots: number;
    activeSessions: number;
    activeOwners: number;
    managers: number;
    totalUsers: number;
    verifiedRevenueCents: number;
    openReports: number;
  };
  cameras: { total: number; online: number; offline: number; scanning: number };
  alerts: SaAlert[];
}

export interface SaLocation {
  id: number;
  code: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  hourlyRateCents: number;
  status: string;
  totalSlots: number;
  occupiedSlots: number;
  availableSlots: number;
  ownerNames: string[];
  /** Parking admins assigned to this facility, with contact email for the map popup. */
  ownerAdmins: { id: number; fullName: string; email: string; role: string; status: string }[];
  /** Parking managers assigned to this facility. */
  managerCount: number;
  cameraCount: number;
  camerasOnline: number;
}

export interface SaUser {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  role: string;
  status: string;
  createdAt: string;
  locationId: number | null;
  locationName: string | null;
}

export interface SaLocationOption {
  id: number;
  name: string;
}

// One row in the owner Reports & Disputes queue: a support ticket or a booking dispute.
export interface SaCase {
  id: number;
  reference_code: string;
  type: 'DISPUTE' | 'SUPPORT';
  location_id: number | null;
  location_name: string;
  booking_id: number | null;
  booking_code: string;
  user_name: string;
  user_email: string;
  subject: string;
  description: string;
  category: string;
  priority: string | null;
  status: 'open' | 'in_review' | 'resolved';
  resolution_notes: string;
  created_at: string;
}

export interface SaFinance {
  summary: {
    verifiedCents: number;
    refundedCents: number;
    pendingCents: number;
    transactions: number;
  };
  perLocation: { locationId: number; name: string; revenueCents: number; transactions: number }[];
  transactions: {
    id: number;
    bookingRef: string;
    locationName: string;
    amountCents: number;
    status: string;
    createdAt: string;
  }[];
}
