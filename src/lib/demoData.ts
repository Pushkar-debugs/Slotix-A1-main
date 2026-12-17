import type {
  BookingRecord,
  CameraRecord,
  CctvEventRecord,
  LocationSummary,
  PaymentRecord,
  SupportReport,
  UserProfile,
  Vehicle,
} from '../types/slotix';
import type {
  ManagerAnalyticsSnapshot,
  ManagerOpsSnapshot,
} from '../features/dashboards/ManagerDashboardPanels';
import type {
  SaCase,
  SaFinance,
  SaLocation,
  SaLocationOption,
  SaOverview,
  SaUser,
} from '../features/superadmin/types';

/**
 * Read-only sample data for Demo Mode. Nothing here is ever sent to the API or
 * written to storage; turning Demo Mode off drops these objects immediately.
 */

const NOW = Date.now();
const agoMin = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const inMin = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const agoDay = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const dateKey = (daysAgo: number) => agoDay(daysAgo).slice(0, 10);

export const DEMO_LOCATIONS = [
  {
    id: 9001,
    code: 'SLX-PNQ',
    name: 'Phoenix Marketcity',
    address: 'Viman Nagar, Pune',
    city: 'Pune',
    latitude: 18.5679,
    longitude: 73.9143,
    hourlyRateCents: 4000,
    openingHours: 'Open 24 hours',
    status: 'active',
  },
  {
    id: 9002,
    code: 'SLX-BKC',
    name: 'Bandra Kurla Complex',
    address: 'G Block, BKC, Mumbai',
    city: 'Mumbai',
    latitude: 19.0653,
    longitude: 72.8686,
    hourlyRateCents: 6000,
    openingHours: 'Open 24 hours',
    status: 'active',
  },
  {
    id: 9003,
    code: 'SLX-CYB',
    name: 'DLF Cyber Hub',
    address: 'DLF Phase 2, Gurugram',
    city: 'Gurugram',
    latitude: 28.4949,
    longitude: 77.0895,
    hourlyRateCents: 5000,
    openingHours: '06:00 – 23:30',
    status: 'active',
  },
];

/* -------------------------------------------------------------------------- */
/* Customer                                                                   */
/* -------------------------------------------------------------------------- */

export const DEMO_USER_VEHICLES: Vehicle[] = [
  {
    id: 9101,
    ownerProfileId: 1,
    plateNumber: 'MH 12 AB 4821',
    vehicleType: 'car',
    make: 'Hyundai',
    model: 'Creta',
    color: 'Titanium Grey',
    isDefault: true,
    createdAt: agoDay(180),
  },
  {
    id: 9102,
    ownerProfileId: 1,
    plateNumber: 'MH 14 XY 9087',
    vehicleType: 'suv',
    make: 'Tata',
    model: 'Harrier',
    color: 'Calypso Red',
    isDefault: false,
    createdAt: agoDay(90),
  },
  {
    id: 9103,
    ownerProfileId: 1,
    plateNumber: 'MH 12 QP 3321',
    vehicleType: 'motorcycle',
    make: 'Royal Enfield',
    model: 'Classic 350',
    color: 'Halcyon Green',
    isDefault: false,
    createdAt: agoDay(40),
  },
];

export const DEMO_USER_BOOKINGS: BookingRecord[] = [
  {
    id: 9201,
    bookingRef: 'SLX-DEMO-4821',
    userProfileId: 1,
    vehicleId: 9101,
    locationId: 9001,
    slotId: 101,
    bookingType: 'instant',
    startTime: agoMin(45),
    endTime: inMin(135),
    totalAmountCents: 12000,
    currency: 'INR',
    status: 'active',
    paymentStatus: 'paid',
    createdAt: agoMin(55),
    locationName: 'Phoenix Marketcity',
    locationAddress: 'Viman Nagar, Pune',
    hourlyRateCents: 4000,
    slotCode: 'A-12',
    zoneName: 'Lower Ground',
    floor: 'LG',
    plateNumber: 'MH 12 AB 4821',
    vehicleLabel: 'Hyundai Creta',
    vehicleType: 'car',
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
    session: {
      id: 9301,
      bookingId: 9201,
      userProfileId: 1,
      vehicleId: 9101,
      locationId: 9001,
      slotId: 101,
      entryTime: agoMin(42),
      expectedExitTime: inMin(138),
      exitTime: null,
      extendedMinutes: 0,
      additionalChargeCents: 0,
      finalChargeCents: 0,
      status: 'active',
      entryMethod: 'qr',
    },
  },
  {
    id: 9202,
    bookingRef: 'SLX-DEMO-7742',
    userProfileId: 1,
    vehicleId: 9102,
    locationId: 9002,
    slotId: 202,
    bookingType: 'advance',
    startTime: inMin(180),
    endTime: inMin(420),
    totalAmountCents: 24000,
    currency: 'INR',
    status: 'confirmed',
    paymentStatus: 'paid',
    createdAt: agoMin(300),
    locationName: 'Bandra Kurla Complex',
    locationAddress: 'G Block, BKC, Mumbai',
    hourlyRateCents: 6000,
    slotCode: 'B-07',
    zoneName: 'Basement 1',
    floor: 'B1',
    plateNumber: 'MH 14 XY 9087',
    vehicleLabel: 'Tata Harrier',
    vehicleType: 'suv',
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
    session: null,
  },
  {
    id: 9203,
    bookingRef: 'SLX-DEMO-6210',
    userProfileId: 1,
    vehicleId: 9101,
    locationId: 9003,
    slotId: 303,
    bookingType: 'instant',
    startTime: agoDay(3),
    endTime: agoDay(3 - 0.15),
    totalAmountCents: 20000,
    currency: 'INR',
    status: 'completed',
    paymentStatus: 'paid',
    createdAt: agoDay(3.2),
    locationName: 'DLF Cyber Hub',
    locationAddress: 'DLF Phase 2, Gurugram',
    hourlyRateCents: 5000,
    slotCode: 'C-21',
    zoneName: 'Ground',
    floor: 'G',
    plateNumber: 'MH 12 AB 4821',
    vehicleLabel: 'Hyundai Creta',
    vehicleType: 'car',
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
    session: {
      id: 9303,
      bookingId: 9203,
      userProfileId: 1,
      vehicleId: 9101,
      locationId: 9003,
      slotId: 303,
      entryTime: agoDay(3),
      expectedExitTime: agoDay(3 - 0.15),
      exitTime: agoDay(3 - 0.14),
      extendedMinutes: 0,
      additionalChargeCents: 0,
      finalChargeCents: 20000,
      status: 'completed',
      entryMethod: 'qr',
    },
  },
  {
    id: 9204,
    bookingRef: 'SLX-DEMO-8820',
    userProfileId: 1,
    vehicleId: 9102,
    locationId: 9001,
    slotId: 104,
    bookingType: 'advance',
    startTime: agoDay(9),
    endTime: agoDay(9 - 0.2),
    totalAmountCents: 16000,
    currency: 'INR',
    status: 'completed',
    paymentStatus: 'paid',
    createdAt: agoDay(9.4),
    locationName: 'Phoenix Marketcity',
    locationAddress: 'Viman Nagar, Pune',
    hourlyRateCents: 4000,
    slotCode: 'A-04',
    zoneName: 'Lower Ground',
    floor: 'LG',
    plateNumber: 'MH 14 XY 9087',
    vehicleLabel: 'Tata Harrier',
    vehicleType: 'suv',
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
    session: {
      id: 9304,
      bookingId: 9204,
      userProfileId: 1,
      vehicleId: 9102,
      locationId: 9001,
      slotId: 104,
      entryTime: agoDay(9),
      expectedExitTime: agoDay(9 - 0.2),
      exitTime: agoDay(9 - 0.19),
      extendedMinutes: 0,
      additionalChargeCents: 0,
      finalChargeCents: 16000,
      status: 'completed',
      entryMethod: 'qr',
    },
  },
  {
    id: 9205,
    bookingRef: 'SLX-DEMO-1145',
    userProfileId: 1,
    vehicleId: 9103,
    locationId: 9002,
    slotId: 205,
    bookingType: 'instant',
    startTime: agoDay(15),
    endTime: agoDay(15 - 0.1),
    totalAmountCents: 12000,
    currency: 'INR',
    status: 'completed',
    paymentStatus: 'paid',
    createdAt: agoDay(15.1),
    locationName: 'Bandra Kurla Complex',
    locationAddress: 'G Block, BKC, Mumbai',
    hourlyRateCents: 6000,
    slotCode: 'B-15',
    zoneName: 'Basement 1',
    floor: 'B1',
    plateNumber: 'MH 12 QP 3321',
    vehicleLabel: 'Royal Enfield Classic 350',
    vehicleType: 'motorcycle',
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
    session: {
      id: 9305,
      bookingId: 9205,
      userProfileId: 1,
      vehicleId: 9103,
      locationId: 9002,
      slotId: 205,
      entryTime: agoDay(15),
      expectedExitTime: agoDay(15 - 0.1),
      exitTime: agoDay(15 - 0.09),
      extendedMinutes: 0,
      additionalChargeCents: 0,
      finalChargeCents: 12000,
      status: 'completed',
      entryMethod: 'qr',
    },
  },
  {
    id: 9206,
    bookingRef: 'SLX-DEMO-3302',
    userProfileId: 1,
    vehicleId: 9101,
    locationId: 9003,
    slotId: 308,
    bookingType: 'advance',
    startTime: agoDay(22),
    endTime: agoDay(22 - 0.12),
    totalAmountCents: 10000,
    currency: 'INR',
    status: 'cancelled',
    paymentStatus: 'refunded',
    cancellationReason: 'Plan changed',
    createdAt: agoDay(22.5),
    locationName: 'DLF Cyber Hub',
    locationAddress: 'DLF Phase 2, Gurugram',
    hourlyRateCents: 5000,
    slotCode: 'C-08',
    zoneName: 'Ground',
    floor: 'G',
    plateNumber: 'MH 12 AB 4821',
    vehicleLabel: 'Hyundai Creta',
    vehicleType: 'car',
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
    session: null,
  },
];

export const DEMO_USER_PAYMENTS: PaymentRecord[] = [
  {
    id: 9401,
    bookingId: 9201,
    sessionId: 9301,
    userProfileId: 1,
    locationId: 9001,
    amountCents: 12000,
    currency: 'INR',
    provider: 'razorpay',
    providerReference: 'pay_DEMO4821',
    paymentMethodLabel: 'UPI · Google Pay',
    status: 'verified',
    verifiedAt: agoMin(50),
    createdAt: agoMin(54),
    bookingRef: 'SLX-DEMO-4821',
    locationName: 'Phoenix Marketcity',
    customerEmail: 'driver@slotix.demo',
    paymentMode: 'online',
  },
  {
    id: 9402,
    bookingId: 9202,
    sessionId: null,
    userProfileId: 1,
    locationId: 9002,
    amountCents: 24000,
    currency: 'INR',
    provider: 'razorpay',
    providerReference: 'pay_DEMO7742',
    paymentMethodLabel: 'Card · Visa',
    status: 'verified',
    verifiedAt: agoMin(295),
    createdAt: agoMin(299),
    bookingRef: 'SLX-DEMO-7742',
    locationName: 'Bandra Kurla Complex',
    customerEmail: 'driver@slotix.demo',
    paymentMode: 'online',
  },
  {
    id: 9403,
    bookingId: 9203,
    sessionId: 9303,
    userProfileId: 1,
    locationId: 9003,
    amountCents: 20000,
    currency: 'INR',
    provider: 'cash',
    providerReference: 'cash_DEMO6210',
    paymentMethodLabel: 'Cash at gate',
    status: 'verified',
    verifiedAt: agoDay(3),
    createdAt: agoDay(3),
    bookingRef: 'SLX-DEMO-6210',
    locationName: 'DLF Cyber Hub',
    customerEmail: 'driver@slotix.demo',
    paymentMode: 'cash',
  },
  {
    id: 9404,
    bookingId: 9204,
    sessionId: 9304,
    userProfileId: 1,
    locationId: 9001,
    amountCents: 16000,
    currency: 'INR',
    provider: 'razorpay',
    providerReference: 'pay_DEMO8820',
    paymentMethodLabel: 'UPI · PhonePe',
    status: 'verified',
    verifiedAt: agoDay(9),
    createdAt: agoDay(9.1),
    bookingRef: 'SLX-DEMO-8820',
    locationName: 'Phoenix Marketcity',
    customerEmail: 'driver@slotix.demo',
    paymentMode: 'online',
  },
  {
    id: 9405,
    bookingId: 9205,
    sessionId: 9305,
    userProfileId: 1,
    locationId: 9002,
    amountCents: 12000,
    currency: 'INR',
    provider: 'razorpay',
    providerReference: 'pay_DEMO1145',
    paymentMethodLabel: 'UPI · Paytm',
    status: 'verified',
    verifiedAt: agoDay(15),
    createdAt: agoDay(15.05),
    bookingRef: 'SLX-DEMO-1145',
    locationName: 'Bandra Kurla Complex',
    customerEmail: 'driver@slotix.demo',
    paymentMode: 'online',
  },
];

export const DEMO_USER_REPORTS: SupportReport[] = [
  {
    id: 9501,
    reportRef: 'RPT-DEMO-101',
    userProfileId: 1,
    locationId: 9001,
    bookingId: 9201,
    category: 'gate_issue',
    priority: 'medium',
    subject: 'Exit gate barrier was slow to open',
    description: 'The exit barrier took about 40 seconds to lift after the QR scan.',
    status: 'in_review',
    resolutionNotes: null,
    createdAt: agoMin(30),
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
  },
  {
    id: 9502,
    reportRef: 'RPT-DEMO-102',
    userProfileId: 1,
    locationId: 9003,
    bookingId: 9203,
    category: 'payment_issue',
    priority: 'low',
    subject: 'Receipt PDF did not download',
    description: 'The payment succeeded but the receipt download button did nothing.',
    status: 'resolved',
    resolutionNotes: 'Receipt regenerated and emailed to the customer.',
    createdAt: agoDay(2.5),
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
  },
  {
    id: 9503,
    reportRef: 'RPT-DEMO-103',
    userProfileId: 1,
    locationId: 9002,
    bookingId: null,
    category: 'facility_issue',
    priority: 'high',
    subject: 'Bay B-07 sign was dim',
    description: 'The bay number plate on Basement 1 was hard to read at night.',
    status: 'open',
    resolutionNotes: null,
    createdAt: agoDay(5),
    customerName: 'Demo Driver',
    customerEmail: 'driver@slotix.demo',
  },
];

export const DEMO_USER_NOTIFICATIONS = [
  {
    id: 9601,
    title: 'Session active at Phoenix Marketcity',
    body: 'Your vehicle MH 12 AB 4821 is parked in slot A-12.',
    category: 'session',
    isRead: false,
    createdAt: agoMin(42),
  },
  {
    id: 9602,
    title: 'Upcoming reservation confirmed',
    body: 'Bandra Kurla Complex · slot B-07 starts in 3 hours.',
    category: 'booking',
    isRead: false,
    createdAt: agoMin(290),
  },
  {
    id: 9603,
    title: 'Payment verified',
    body: '₹240.00 paid via UPI for booking SLX-DEMO-7742.',
    category: 'payment',
    isRead: true,
    createdAt: agoMin(295),
  },
  {
    id: 9604,
    title: 'Support ticket updated',
    body: 'RPT-DEMO-102 was resolved by the support team.',
    category: 'support',
    isRead: true,
    createdAt: agoDay(2),
  },
];

export const DEMO_USER_FEEDBACK = [
  {
    id: 9701,
    rating: 5,
    comment: 'Clean bay, fast ANPR entry and the QR pass worked on the first try.',
    createdAt: agoDay(3),
    locationName: 'DLF Cyber Hub',
    bookingRef: 'SLX-DEMO-6210',
  },
  {
    id: 9702,
    rating: 4,
    comment: 'Good location. Exit took a minute during the evening rush.',
    createdAt: agoDay(9),
    locationName: 'Phoenix Marketcity',
    bookingRef: 'SLX-DEMO-8820',
  },
  {
    id: 9703,
    rating: 5,
    comment: 'Easy UPI checkout and clear signage to the slot.',
    createdAt: agoDay(15),
    locationName: 'Bandra Kurla Complex',
    bookingRef: 'SLX-DEMO-1145',
  },
];

/* -------------------------------------------------------------------------- */
/* Admin console                                                              */
/* -------------------------------------------------------------------------- */

export const DEMO_ADMIN_LOCATIONS = DEMO_LOCATIONS.map((loc, index) => ({
  ...loc,
  totalSlots: [180, 150, 90][index],
  availableSlots: [72, 58, 38][index],
  cameraCount: [8, 6, 4][index],
  isDemoData: true,
}));

export const DEMO_ADMIN_MANAGERS = [
  { id: 9801, name: 'Rohit Sharma', email: 'rohit.sharma@slotix.demo', locationIndex: 0 },
  { id: 9802, name: 'Aarti Deshmukh', email: 'aarti.deshmukh@slotix.demo', locationIndex: 1 },
  { id: 9803, name: 'Vikram Mehta', email: 'vikram.mehta@slotix.demo', locationIndex: 2 },
  { id: 9804, name: 'Sneha Kulkarni', email: 'sneha.kulkarni@slotix.demo', locationIndex: 0 },
];

export const DEMO_ADMIN_USERS: UserProfile[] = [
  { id: 9901, uid: 'demo-u1', email: 'driver@slotix.demo', fullName: 'Demo Driver', phone: '+91 98765 43210', role: 'normal_user', status: 'active', createdAt: agoDay(120) },
  { id: 9902, uid: 'demo-u2', email: 'priya.nair@slotix.demo', fullName: 'Priya Nair', phone: '+91 98200 11223', role: 'normal_user', status: 'active', createdAt: agoDay(95) },
  { id: 9903, uid: 'demo-u3', email: 'arjun.verma@slotix.demo', fullName: 'Arjun Verma', phone: '+91 98330 44556', role: 'normal_user', status: 'active', createdAt: agoDay(70) },
  { id: 9904, uid: 'demo-u4', email: 'neha.patil@slotix.demo', fullName: 'Neha Patil', phone: '+91 97650 77889', role: 'normal_user', status: 'suspended', createdAt: agoDay(45) },
  { id: 9905, uid: 'demo-u5', email: 'kabir.shah@slotix.demo', fullName: 'Kabir Shah', phone: '+91 99870 22334', role: 'normal_user', status: 'active', createdAt: agoDay(30) },
  { id: 9801, uid: 'demo-m1', email: 'rohit.sharma@slotix.demo', fullName: 'Rohit Sharma', phone: '+91 98220 33445', role: 'parking_manager', status: 'active', createdAt: agoDay(160) },
  { id: 9802, uid: 'demo-m2', email: 'aarti.deshmukh@slotix.demo', fullName: 'Aarti Deshmukh', phone: '+91 98210 55667', role: 'parking_manager', status: 'active', createdAt: agoDay(140) },
  { id: 9803, uid: 'demo-m3', email: 'vikram.mehta@slotix.demo', fullName: 'Vikram Mehta', phone: '+91 98110 66778', role: 'parking_manager', status: 'active', createdAt: agoDay(110) },
  { id: 9804, uid: 'demo-m4', email: 'sneha.kulkarni@slotix.demo', fullName: 'Sneha Kulkarni', phone: '+91 98500 88990', role: 'parking_manager', status: 'active', createdAt: agoDay(80) },
  { id: 9811, uid: 'demo-a1', email: 'admin.ops@slotix.demo', fullName: 'Meera Joshi', phone: '+91 98190 10101', role: 'admin', status: 'active', createdAt: agoDay(200) },
  { id: 9812, uid: 'demo-a2', email: 'admin.west@slotix.demo', fullName: 'Sameer Khan', phone: '+91 98190 20202', role: 'admin', status: 'active', createdAt: agoDay(170) },
];

export const DEMO_ADMIN_ASSIGNMENTS = DEMO_ADMIN_MANAGERS.map((manager, index) => {
  const loc = DEMO_LOCATIONS[manager.locationIndex];
  return {
    id: manager.id + 100,
    managerProfileId: manager.id,
    locationId: loc.id,
    managerName: manager.name,
    managerEmail: manager.email,
    managerRole: 'parking_manager',
    locationName: loc.name,
    locationCode: loc.code,
  };
});

export const DEMO_ADMIN_FINANCE = {
  verifiedGrossCents: 1846500,
  refundedCents: 22000,
  pendingCents: 18600,
  cashCents: 462000,
  onlineCents: 1365900,
  totalTransactions: 1460,
};

export const DEMO_ADMIN_TRANSACTIONS: PaymentRecord[] = [
  { id: 9410, bookingId: 9201, sessionId: 9301, userProfileId: 1, locationId: 9001, amountCents: 12000, currency: 'INR', provider: 'razorpay', providerReference: 'pay_DEMO4821', paymentMethodLabel: 'UPI · Google Pay', status: 'verified', verifiedAt: agoMin(50), createdAt: agoMin(54), bookingRef: 'SLX-DEMO-4821', locationName: 'Phoenix Marketcity', customerEmail: 'driver@slotix.demo', paymentMode: 'online' },
  { id: 9411, bookingId: 9202, sessionId: null, userProfileId: 9902, locationId: 9002, amountCents: 24000, currency: 'INR', provider: 'razorpay', providerReference: 'pay_DEMO7742', paymentMethodLabel: 'Card · Visa', status: 'verified', verifiedAt: agoMin(120), createdAt: agoMin(125), bookingRef: 'SLX-DEMO-7742', locationName: 'Bandra Kurla Complex', customerEmail: 'priya.nair@slotix.demo', paymentMode: 'online' },
  { id: 9412, bookingId: 9203, sessionId: 9303, userProfileId: 9903, locationId: 9003, amountCents: 20000, currency: 'INR', provider: 'cash', providerReference: 'cash_DEMO6210', paymentMethodLabel: 'Cash at gate', status: 'verified', verifiedAt: agoMin(210), createdAt: agoMin(212), bookingRef: 'SLX-DEMO-6210', locationName: 'DLF Cyber Hub', customerEmail: 'arjun.verma@slotix.demo', paymentMode: 'cash' },
  { id: 9413, bookingId: 9204, sessionId: 9304, userProfileId: 9905, locationId: 9001, amountCents: 16000, currency: 'INR', provider: 'razorpay', providerReference: 'pay_DEMO8820', paymentMethodLabel: 'UPI · PhonePe', status: 'verified', verifiedAt: agoMin(340), createdAt: agoMin(345), bookingRef: 'SLX-DEMO-8820', locationName: 'Phoenix Marketcity', customerEmail: 'kabir.shah@slotix.demo', paymentMode: 'online' },
  { id: 9414, bookingId: 9205, sessionId: 9305, userProfileId: 9902, locationId: 9002, amountCents: 12000, currency: 'INR', provider: 'razorpay', providerReference: 'pay_DEMO1145', paymentMethodLabel: 'UPI · Paytm', status: 'verified', verifiedAt: agoMin(420), createdAt: agoMin(425), bookingRef: 'SLX-DEMO-1145', locationName: 'Bandra Kurla Complex', customerEmail: 'priya.nair@slotix.demo', paymentMode: 'online' },
  { id: 9415, bookingId: 9206, sessionId: null, userProfileId: 9903, locationId: 9003, amountCents: 9000, currency: 'INR', provider: 'cash', providerReference: 'cash_DEMO3302', paymentMethodLabel: 'Cash at gate', status: 'verified', verifiedAt: agoMin(510), createdAt: agoMin(512), bookingRef: 'SLX-DEMO-3302', locationName: 'DLF Cyber Hub', customerEmail: 'arjun.verma@slotix.demo', paymentMode: 'cash' },
  { id: 9416, bookingId: 9207, sessionId: null, userProfileId: 9905, locationId: 9001, amountCents: 18600, currency: 'INR', provider: 'razorpay', providerReference: 'pay_DEMO9901', paymentMethodLabel: 'UPI · Pending', status: 'pending', verifiedAt: null, createdAt: agoMin(80), bookingRef: 'SLX-DEMO-9901', locationName: 'Phoenix Marketcity', customerEmail: 'kabir.shah@slotix.demo', paymentMode: 'pending' },
  { id: 9417, bookingId: 9208, sessionId: null, userProfileId: 9902, locationId: 9002, amountCents: 22000, currency: 'INR', provider: 'razorpay', providerReference: 'pay_DEMO_REFUND', paymentMethodLabel: 'Refund · UPI', status: 'refunded', verifiedAt: agoMin(600), createdAt: agoMin(620), bookingRef: 'SLX-DEMO-REF1', locationName: 'Bandra Kurla Complex', customerEmail: 'priya.nair@slotix.demo', paymentMode: 'online' },
];

export const DEMO_ADMIN_SUPPORT_REPORTS: SupportReport[] = [
  { id: 9511, reportRef: 'RPT-DEMO-201', userProfileId: 9901, locationId: 9001, bookingId: 9201, category: 'gate_issue', priority: 'high', subject: 'Exit barrier slow at Phoenix gate', description: 'Barrier took nearly a minute to open after the QR scan during evening peak.', status: 'open', resolutionNotes: null, createdAt: agoMin(40), customerName: 'Demo Driver', customerEmail: 'driver@slotix.demo' },
  { id: 9512, reportRef: 'RPT-DEMO-202', userProfileId: 9902, locationId: 9002, bookingId: 9202, category: 'payment_issue', priority: 'medium', subject: 'UPI receipt shows old amount', description: 'The receipt PDF shows ₹200 instead of ₹240 after the tariff update.', status: 'in_review', resolutionNotes: null, createdAt: agoMin(150), customerName: 'Priya Nair', customerEmail: 'priya.nair@slotix.demo' },
  { id: 9513, reportRef: 'RPT-DEMO-203', userProfileId: 9903, locationId: 9003, bookingId: 9203, category: 'facility_issue', priority: 'low', subject: 'Lighting near C row is dim', description: 'Bay numbers on C row are hard to read at night.', status: 'open', resolutionNotes: null, createdAt: agoMin(300), customerName: 'Arjun Verma', customerEmail: 'arjun.verma@slotix.demo' },
  { id: 9514, reportRef: 'RPT-DEMO-204', userProfileId: 9905, locationId: 9001, bookingId: 9204, category: 'account_issue', priority: 'medium', subject: 'Unable to mark second car as default', description: 'The default vehicle switch resets after sign-out.', status: 'resolved', resolutionNotes: 'Profile sync fix deployed; customer confirmed.', createdAt: agoDay(2), customerName: 'Kabir Shah', customerEmail: 'kabir.shah@slotix.demo' },
  { id: 9515, reportRef: 'RPT-DEMO-205', userProfileId: 9904, locationId: 9002, bookingId: 9205, category: 'other', priority: 'low', subject: 'Request for monthly pass', description: 'Would like a monthly parking pass for Basement 1.', status: 'resolved', resolutionNotes: 'Shared monthly pass details with the customer.', createdAt: agoDay(4), customerName: 'Neha Patil', customerEmail: 'neha.patil@slotix.demo' },
];

export const DEMO_ADMIN_FEEDBACK = [
  { id: 9711, rating: 5, comment: 'Smooth ANPR entry and a clean, well-lit bay.', createdAt: agoMin(20), bookingRef: 'SLX-DEMO-4821', customerName: 'Demo Driver', locationName: 'Phoenix Marketcity' },
  { id: 9712, rating: 4, comment: 'Quick booking flow. The exit queue took a little time.', createdAt: agoMin(110), bookingRef: 'SLX-DEMO-7742', customerName: 'Priya Nair', locationName: 'Bandra Kurla Complex' },
  { id: 9713, rating: 5, comment: 'Best parking experience near Cyber Hub.', createdAt: agoMin(240), bookingRef: 'SLX-DEMO-6210', customerName: 'Arjun Verma', locationName: 'DLF Cyber Hub' },
  { id: 9714, rating: 3, comment: 'Bay signage could be brighter on the ground floor.', createdAt: agoDay(1), bookingRef: 'SLX-DEMO-8820', customerName: 'Kabir Shah', locationName: 'Phoenix Marketcity' },
  { id: 9715, rating: 4, comment: 'UPI receipt came instantly. Good service.', createdAt: agoDay(2), bookingRef: 'SLX-DEMO-1145', customerName: 'Neha Patil', locationName: 'Bandra Kurla Complex' },
];

export const DEMO_ADMIN_DASHBOARD = {
  kpis: {
    totalUsers: 128,
    normalUsers: 112,
    parkingManagers: 12,
    admins: 4,
    totalLocations: 3,
    activeLocations: 3,
    totalSlots: 420,
    availableSlots: 168,
    activeSessions: 214,
    totalBookings: 1460,
    verifiedRevenueCents: 1846500,
    refundedCents: 22000,
    openSupportReports: 3,
    pendingCctvAlerts: 6,
  },
  facilityPerformance: DEMO_LOCATIONS.map((loc, index) => ({
    id: loc.id,
    code: loc.code,
    name: loc.name,
    status: 'active',
    totalSlots: [180, 150, 90][index],
    availableSlots: [72, 58, 38][index],
    occupiedSlots: [96, 78, 44][index],
    bookingsCount: [640, 520, 300][index],
    revenueDollars: [7800, 6900, 3765][index],
  })),
  integrationHealth: {
    databaseConnected: true,
    googleMapsConfigured: true,
    localAnprWorkerRunning: true,
    paymentSigningConfigured: true,
    qrSigningConfigured: true,
    razorpayConfigured: true,
    razorpayMode: 'test',
    razorpayWebhookConfigured: true,
  },
};

/* -------------------------------------------------------------------------- */
/* Manager console                                                            */
/* -------------------------------------------------------------------------- */

export const DEMO_MANAGER_LOCATIONS: LocationSummary[] = DEMO_LOCATIONS.map((loc, index) => ({
  id: loc.id,
  code: loc.code,
  name: loc.name,
  address: loc.address,
  status: 'active',
  isDemoData: true,
  totalSlots: [180, 150, 90][index],
  availableSlots: [72, 58, 38][index],
  occupiedSlots: [96, 78, 44][index],
  reservedSlots: [8, 10, 4][index],
  maintenanceSlots: [4, 4, 4][index],
  activeSessions: [96, 78, 44][index],
  verifiedRevenueCents: [780000, 690000, 376500][index],
  pendingCctvReviews: [2, 2, 2][index],
}));

export const DEMO_MANAGER_DASHBOARD = {
  locations: DEMO_MANAGER_LOCATIONS,
  summary: {
    totalLocations: 3,
    totalSlots: 420,
    availableSlots: 168,
    occupiedSlots: 218,
    reservedSlots: 22,
    maintenanceSlots: 12,
    activeSessions: 218,
    todayRevenueCents: 68400,
    totalVerifiedRevenueCents: 1846500,
    pendingCctvReviews: 6,
  },
};

export const DEMO_MANAGER_OPS: ManagerOpsSnapshot = {
  overstays: [
    { id: 9301, expectedExitTime: agoMin(35), plateNumber: 'MH 12 AB 4821', slotCode: 'A-12', locationName: 'Phoenix Marketcity', customerName: 'Demo Driver', overstayMinutes: 35 },
    { id: 9302, expectedExitTime: agoMin(58), plateNumber: 'MH 14 XY 9087', slotCode: 'B-07', locationName: 'Bandra Kurla Complex', customerName: 'Priya Nair', overstayMinutes: 58 },
    { id: 9303, expectedExitTime: agoMin(92), plateNumber: 'DL 8C AF 6210', slotCode: 'C-21', locationName: 'DLF Cyber Hub', customerName: 'Arjun Verma', overstayMinutes: 92 },
    { id: 9304, expectedExitTime: agoMin(126), plateNumber: 'KA 05 MJ 7742', slotCode: 'A-04', locationName: 'Phoenix Marketcity', customerName: 'Kabir Shah', overstayMinutes: 126 },
  ],
};

export const DEMO_MANAGER_ANALYTICS: ManagerAnalyticsSnapshot = {
  daily: Array.from({ length: 14 }, (_, index) => {
    const daysAgo = 13 - index;
    const bookings = 42 + ((index * 7) % 18);
    const entries = bookings - 3;
    const exits = entries - 2;
    const revenueCents = bookings * 4200 + ((index * 1300) % 9000);
    return {
      key: dateKey(daysAgo),
      label: new Date(agoDay(daysAgo)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
      bookings,
      entries,
      exits,
      revenueCents,
      overstays: 2 + (index % 4),
    };
  }),
  totals: {
    bookings: 760,
    entries: 720,
    exits: 702,
    revenueCents: 3256000,
    activeSessions: 218,
    averageDurationMinutes: 112,
    overstaySessions: 42,
    peakHour: '18:00–19:00',
    averageRating: 4.4,
  },
  comparison: { bookingsPercent: 12.4, entriesPercent: 9.8, revenuePercent: 15.6 },
  utilization: DEMO_LOCATIONS.map((loc, index) => ({
    locationId: loc.id,
    totalSlots: [180, 150, 90][index],
    occupiedNow: [104, 88, 48][index],
    sessions: [96, 78, 44][index],
    utilizationPercent: [58, 59, 53][index],
  })),
};

export const DEMO_MANAGER_CAMERAS: CameraRecord[] = [
  { id: 9111, sourceCameraId: 'SOLIX-EDGE-01', locationId: 9001, zoneId: null, name: 'Gate Entry ANPR', rtspUrl: 'rtsp://demo/slotix/gate-entry', protocol: 'rtsp', enabled: true, status: 'online', direction: 'entry', lastSeenAt: agoMin(1), locationName: 'Phoenix Marketcity', zoneName: 'Entry' },
  { id: 9112, sourceCameraId: 'SOLIX-EDGE-02', locationId: 9001, zoneId: null, name: 'Gate Exit ANPR', rtspUrl: 'rtsp://demo/slotix/gate-exit', protocol: 'rtsp', enabled: true, status: 'online', direction: 'exit', lastSeenAt: agoMin(1), locationName: 'Phoenix Marketcity', zoneName: 'Exit' },
  { id: 9113, sourceCameraId: 'SOLIX-EDGE-03', locationId: 9002, zoneId: null, name: 'BKC Entry Cam', rtspUrl: 'rtsp://demo/slotix/bkc-entry', protocol: 'rtsp', enabled: true, status: 'online', direction: 'entry', lastSeenAt: agoMin(1), locationName: 'Bandra Kurla Complex', zoneName: 'Entry' },
  { id: 9114, sourceCameraId: 'SOLIX-EDGE-04', locationId: 9002, zoneId: null, name: 'BKC Exit Cam', rtspUrl: 'rtsp://demo/slotix/bkc-exit', protocol: 'rtsp', enabled: true, status: 'online', direction: 'exit', lastSeenAt: agoMin(2), locationName: 'Bandra Kurla Complex', zoneName: 'Exit' },
  { id: 9115, sourceCameraId: 'SOLIX-EDGE-05', locationId: 9003, zoneId: null, name: 'Cyber Hub Entry ANPR', rtspUrl: 'rtsp://demo/slotix/cyber-entry', protocol: 'rtsp', enabled: true, status: 'online', direction: 'entry', lastSeenAt: agoMin(1), locationName: 'DLF Cyber Hub', zoneName: 'Entry' },
  { id: 9116, sourceCameraId: 'SOLIX-EDGE-06', locationId: 9003, zoneId: null, name: 'Cyber Hub Exit ANPR', rtspUrl: 'rtsp://demo/slotix/cyber-exit', protocol: 'rtsp', enabled: true, status: 'offline', direction: 'exit', lastSeenAt: agoMin(24), locationName: 'DLF Cyber Hub', zoneName: 'Exit' },
];

export const DEMO_MANAGER_CCTV_EVENTS: CctvEventRecord[] = [
  { id: 9311, sourceSystem: 'slotix-anpr', sourceCameraId: 'SOLIX-EDGE-01', locationId: 9001, sourceEventId: 'ev-demo-1', eventType: 'entry', eventTimestamp: agoMin(2), detectedAt: agoMin(2), sessionStartedAt: agoMin(2), elapsedSeconds: 120, bayRef: 'A-12', sessionId: 90011, matchStatus: 'session_open', confidence: 0.96, plateText: 'MH 12 AB 4821', matchedBookingRef: 'SLX-DEMO-4821', reviewStatus: 'confirmed', reviewNotes: null, evidenceReference: null, locationName: 'Phoenix Marketcity', cameraName: 'Gate Entry ANPR', cameraId: 9111 },
  { id: 9312, sourceSystem: 'slotix-anpr', sourceCameraId: 'SOLIX-EDGE-03', locationId: 9002, sourceEventId: 'ev-demo-2', eventType: 'entry', eventTimestamp: agoMin(6), detectedAt: agoMin(6), sessionStartedAt: agoMin(6), elapsedSeconds: 360, bayRef: 'B-04', sessionId: 90012, matchStatus: 'session_open', confidence: 0.92, plateText: 'MH 14 XY 9087', matchedBookingRef: 'SLX-DEMO-7742', reviewStatus: 'pending', reviewNotes: null, evidenceReference: null, locationName: 'Bandra Kurla Complex', cameraName: 'BKC Entry Cam', cameraId: 9113 },
  { id: 9313, sourceSystem: 'slotix-anpr', sourceCameraId: 'SOLIX-EDGE-05', locationId: 9003, sourceEventId: 'ev-demo-3', eventType: 'entry', eventTimestamp: agoMin(11), detectedAt: agoMin(11), elapsedSeconds: 660, bayRef: 'C-07', matchStatus: 'unmatched', confidence: 0.88, plateText: 'DL 8C AF 6210', matchedBookingRef: null, reviewStatus: 'pending', reviewNotes: null, evidenceReference: null, locationName: 'DLF Cyber Hub', cameraName: 'Cyber Hub Entry ANPR', cameraId: 9115 },
  { id: 9314, sourceSystem: 'slotix-anpr', sourceCameraId: 'SOLIX-EDGE-02', locationId: 9001, sourceEventId: 'ev-demo-4', eventType: 'exit', eventTimestamp: agoMin(17), detectedAt: agoMin(17), sessionStartedAt: agoMin(185), sessionElapsedSeconds: 10080, bayRef: 'A-08', sessionId: 90013, matchStatus: 'session_closed', confidence: 0.97, plateText: 'MH 12 QP 3321', matchedBookingRef: 'SLX-DEMO-1145', reviewStatus: 'confirmed', reviewNotes: null, evidenceReference: null, locationName: 'Phoenix Marketcity', cameraName: 'Gate Exit ANPR', cameraId: 9112 },
  { id: 9315, sourceSystem: 'slotix-anpr', sourceCameraId: 'SOLIX-EDGE-04', locationId: 9002, sourceEventId: 'ev-demo-5', eventType: 'exit', eventTimestamp: agoMin(23), detectedAt: agoMin(23), elapsedSeconds: 1380, matchStatus: 'unmatched', confidence: 0.79, plateText: 'KA 05 MJ 7742', matchedBookingRef: null, reviewStatus: 'pending', reviewNotes: null, evidenceReference: null, locationName: 'Bandra Kurla Complex', cameraName: 'BKC Exit Cam', cameraId: 9114 },
  { id: 9316, sourceSystem: 'slotix-anpr', sourceCameraId: 'SOLIX-EDGE-01', locationId: 9001, sourceEventId: 'ev-demo-6', eventType: 'entry', eventTimestamp: agoMin(31), detectedAt: agoMin(31), sessionStartedAt: agoMin(31), elapsedSeconds: 1860, bayRef: 'B-02', sessionId: 90014, matchStatus: 'session_open', confidence: 0.94, plateText: 'MH 04 GP 8820', matchedBookingRef: null, reviewStatus: 'confirmed', reviewNotes: null, evidenceReference: null, locationName: 'Phoenix Marketcity', cameraName: 'Gate Entry ANPR', cameraId: 9111 },
];

export const DEMO_MANAGER_TICKETS = [
  { id: 9511, reportRef: 'RPT-DEMO-201', subject: 'Exit barrier slow at Phoenix gate', description: 'Barrier took nearly a minute to open after the QR scan during evening peak.', category: 'gate_issue', priority: 'high', issueLabel: 'Exit barrier', contactName: 'Demo Driver', contactEmail: 'driver@slotix.demo', status: 'open', resolutionNotes: null, customerName: 'Demo Driver', customerEmail: 'driver@slotix.demo', locationName: 'Phoenix Marketcity', bookingRef: 'SLX-DEMO-4821', createdAt: agoMin(40) },
  { id: 9512, reportRef: 'RPT-DEMO-202', subject: 'UPI receipt shows old amount', description: 'The receipt PDF shows ₹200 instead of ₹240 after the tariff update.', category: 'payment_issue', priority: 'medium', issueLabel: 'Receipt mismatch', contactName: 'Priya Nair', contactEmail: 'priya.nair@slotix.demo', status: 'in_review', resolutionNotes: null, customerName: 'Priya Nair', customerEmail: 'priya.nair@slotix.demo', locationName: 'Bandra Kurla Complex', bookingRef: 'SLX-DEMO-7742', createdAt: agoMin(150) },
  { id: 9513, reportRef: 'RPT-DEMO-203', subject: 'Lighting near C row is dim', description: 'Bay numbers on C row are hard to read at night.', category: 'facility_issue', priority: 'low', issueLabel: 'Lighting', contactName: 'Arjun Verma', contactEmail: 'arjun.verma@slotix.demo', status: 'open', resolutionNotes: null, customerName: 'Arjun Verma', customerEmail: 'arjun.verma@slotix.demo', locationName: 'DLF Cyber Hub', bookingRef: 'SLX-DEMO-6210', createdAt: agoMin(300) },
  { id: 9514, reportRef: 'RPT-DEMO-204', subject: 'Unable to mark second car as default', description: 'The default vehicle switch resets after sign-out.', category: 'account_issue', priority: 'medium', issueLabel: 'Account', contactName: 'Kabir Shah', contactEmail: 'kabir.shah@slotix.demo', status: 'resolved', resolutionNotes: 'Profile sync fix deployed; customer confirmed.', customerName: 'Kabir Shah', customerEmail: 'kabir.shah@slotix.demo', locationName: 'Phoenix Marketcity', bookingRef: 'SLX-DEMO-8820', createdAt: agoDay(2) },
];

export const DEMO_MANAGER_FEEDBACK = [
  { id: 9711, rating: 5, comment: 'Smooth ANPR entry and a clean, well-lit bay.', adminNotes: 'Thank you for the feedback.', createdAt: agoMin(20), bookingRef: 'SLX-DEMO-4821', customerName: 'Demo Driver', locationName: 'Phoenix Marketcity' },
  { id: 9712, rating: 4, comment: 'Quick booking flow. The exit queue took a little time.', adminNotes: null, createdAt: agoMin(110), bookingRef: 'SLX-DEMO-7742', customerName: 'Priya Nair', locationName: 'Bandra Kurla Complex' },
  { id: 9713, rating: 5, comment: 'Best parking experience near Cyber Hub.', adminNotes: 'Shared with the gate team.', createdAt: agoMin(240), bookingRef: 'SLX-DEMO-6210', customerName: 'Arjun Verma', locationName: 'DLF Cyber Hub' },
  { id: 9714, rating: 3, comment: 'Bay signage could be brighter on the ground floor.', adminNotes: null, createdAt: agoDay(1), bookingRef: 'SLX-DEMO-8820', customerName: 'Kabir Shah', locationName: 'Phoenix Marketcity' },
];

/* -------------------------------------------------------------------------- */
/* Super Admin console                                                        */
/* -------------------------------------------------------------------------- */

export const DEMO_SA_OVERVIEW: SaOverview = {
  summary: {
    totalLocations: 3,
    activeLocations: 3,
    inactiveLocations: 0,
    totalSlots: 420,
    occupiedSlots: 214,
    availableSlots: 168,
    reservedSlots: 26,
    activeSessions: 218,
    activeOwners: 6,
    managers: 12,
    totalUsers: 128,
    verifiedRevenueCents: 1846500,
    openReports: 5,
  },
  cameras: { total: 18, online: 16, offline: 2, scanning: 14 },
  alerts: [
    { id: 'demo-alert-1', tone: 'critical', title: 'Cyber Hub exit camera is offline', detail: 'SOLIX-EDGE-06 · DLF Cyber Hub · no frames for 24 min' },
    { id: 'demo-alert-2', tone: 'warn', title: 'ANPR latency above threshold', detail: 'BKC Entry Cam averaging 180 ms for the last 5 minutes' },
    { id: 'demo-alert-3', tone: 'warn', title: '3 support tickets await triage', detail: 'Two gate issues and one payment receipt mismatch' },
    { id: 'demo-alert-4', tone: 'info', title: 'Daily settlement completed', detail: '₹68,400 verified across 3 facilities today' },
  ],
};

export const DEMO_SA_LOCATIONS: SaLocation[] = DEMO_LOCATIONS.map((loc, index) => ({
  ...loc,
  totalSlots: [180, 150, 90][index],
  occupiedSlots: [96, 78, 44][index],
  availableSlots: [72, 58, 38][index],
  ownerNames: [['Meera Joshi'], ['Sameer Khan'], ['Meera Joshi']][index],
  ownerAdmins: [
    { id: 9811, fullName: 'Meera Joshi', email: 'admin.ops@slotix.demo', role: 'admin', status: 'active' },
  ],
  managerCount: [2, 1, 1][index],
  cameraCount: [8, 6, 4][index],
  camerasOnline: [8, 6, 2][index],
}));

export const DEMO_SA_LOCATION_OPTIONS: SaLocationOption[] = DEMO_LOCATIONS.map((loc) => ({
  id: loc.id,
  name: loc.name,
}));

export const DEMO_SA_USERS: SaUser[] = [
  ...DEMO_ADMIN_USERS.map((user) => ({
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt ?? agoDay(60),
    locationId: user.role === 'admin' || user.role === 'parking_manager' ? 9001 : null,
    locationName: user.role === 'admin' || user.role === 'parking_manager' ? 'Phoenix Marketcity' : null,
  })),
  { id: 9899, email: 'owner@slotix.demo', fullName: 'Slotix Platform Owner', phone: '+91 98000 00001', role: 'super_admin', status: 'active', createdAt: agoDay(365), locationId: null, locationName: null },
  { id: 9910, email: 'riya.sen@slotix.demo', fullName: 'Riya Sen', phone: '+91 98230 45678', role: 'normal_user', status: 'active', createdAt: agoDay(18), locationId: null, locationName: null },
  { id: 9911, email: 'dev.malhotra@slotix.demo', fullName: 'Dev Malhotra', phone: '+91 98330 98765', role: 'normal_user', status: 'active', createdAt: agoDay(9), locationId: null, locationName: null },
];

export const DEMO_SA_FINANCE: SaFinance = {
  summary: {
    verifiedCents: 1846500,
    refundedCents: 22000,
    pendingCents: 18600,
    transactions: 1460,
  },
  perLocation: [
    { locationId: 9001, name: 'Phoenix Marketcity', revenueCents: 780000, transactions: 640 },
    { locationId: 9002, name: 'Bandra Kurla Complex', revenueCents: 690000, transactions: 520 },
    { locationId: 9003, name: 'DLF Cyber Hub', revenueCents: 376500, transactions: 300 },
  ],
  transactions: DEMO_ADMIN_TRANSACTIONS.map((tx) => ({
    id: tx.id,
    bookingRef: tx.bookingRef,
    locationName: tx.locationName,
    amountCents: tx.amountCents,
    status: tx.status,
    createdAt: tx.createdAt,
  })),
};

export const DEMO_SA_CASES: SaCase[] = [
  { id: 9511, reference_code: 'RPT-DEMO-201', type: 'SUPPORT', location_id: 9001, location_name: 'Phoenix Marketcity', booking_id: 9201, booking_code: 'SLX-DEMO-4821', user_name: 'Demo Driver', user_email: 'driver@slotix.demo', subject: 'Exit barrier slow at Phoenix gate', description: 'Barrier took nearly a minute to open after the QR scan during evening peak.', category: 'gate_issue', priority: 'high', status: 'open', resolution_notes: '', created_at: agoMin(40) },
  { id: 9512, reference_code: 'RPT-DEMO-202', type: 'DISPUTE', location_id: 9002, location_name: 'Bandra Kurla Complex', booking_id: 9202, booking_code: 'SLX-DEMO-7742', user_name: 'Priya Nair', user_email: 'priya.nair@slotix.demo', subject: 'Receipt amount mismatch on UPI payment', description: 'The receipt PDF shows ₹200 instead of ₹240 after the tariff update.', category: 'payment_issue', priority: 'high', status: 'in_review', resolution_notes: '', created_at: agoMin(150) },
  { id: 9513, reference_code: 'RPT-DEMO-203', type: 'SUPPORT', location_id: 9003, location_name: 'DLF Cyber Hub', booking_id: 9203, booking_code: 'SLX-DEMO-6210', user_name: 'Arjun Verma', user_email: 'arjun.verma@slotix.demo', subject: 'Lighting near C row is dim', description: 'Bay numbers on C row are hard to read at night.', category: 'facility_issue', priority: 'low', status: 'open', resolution_notes: '', created_at: agoMin(300) },
  { id: 9514, reference_code: 'RPT-DEMO-204', type: 'SUPPORT', location_id: 9001, location_name: 'Phoenix Marketcity', booking_id: 9204, booking_code: 'SLX-DEMO-8820', user_name: 'Kabir Shah', user_email: 'kabir.shah@slotix.demo', subject: 'Default vehicle resets after sign-out', description: 'The default vehicle switch resets after sign-out.', category: 'account_issue', priority: 'medium', status: 'resolved', resolution_notes: 'Profile sync fix deployed; customer confirmed.', created_at: agoDay(2) },
  { id: 9515, reference_code: 'RPT-DEMO-205', type: 'SUPPORT', location_id: 9002, location_name: 'Bandra Kurla Complex', booking_id: 9205, booking_code: 'SLX-DEMO-1145', user_name: 'Neha Patil', user_email: 'neha.patil@slotix.demo', subject: 'Request for monthly parking pass', description: 'Would like a monthly parking pass for Basement 1.', category: 'other', priority: 'low', status: 'resolved', resolution_notes: 'Shared monthly pass details with the customer.', created_at: agoDay(4) },
  { id: 9516, reference_code: 'DSP-DEMO-301', type: 'DISPUTE', location_id: 9001, location_name: 'Phoenix Marketcity', booking_id: 9207, booking_code: 'SLX-DEMO-9901', user_name: 'Kabir Shah', user_email: 'kabir.shah@slotix.demo', subject: 'Charged twice for the same booking', description: 'UPI payment was debited twice for booking SLX-DEMO-9901.', category: 'payment_issue', priority: 'high', status: 'in_review', resolution_notes: '', created_at: agoMin(90) },
];
