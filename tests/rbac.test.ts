import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';
import type { Server } from 'node:http';
import { createSlotixApp } from '../server.ts';
import { db, pool } from '../src/db/index.ts';
import {
  bookings,
  cctvEvents,
  managerLocationAssignments,
  parkingLocations,
  parkingSlots,
  profiles,
} from '../src/db/schema.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { resolveEffectiveRole } from '../src/middleware/auth.ts';

interface MockProfileRow {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  role: 'normal_user' | 'parking_manager' | 'admin' | 'super_admin';
  status: string;
}

const USERS_BY_UID: Record<string, MockProfileRow> = {
  'uid-normal-1': {
    id: 101,
    uid: 'uid-normal-1',
    email: 'driver1@slotix.test',
    fullName: 'Driver One',
    phone: '',
    role: 'normal_user',
    status: 'active',
  },
  'uid-normal-2': {
    id: 102,
    uid: 'uid-normal-2',
    email: 'driver2@slotix.test',
    fullName: 'Driver Two',
    phone: '',
    role: 'normal_user',
    status: 'active',
  },
  'uid-manager-1': {
    id: 201,
    uid: 'uid-manager-1',
    email: 'manager1@slotix.test',
    fullName: 'Manager One',
    phone: '',
    role: 'parking_manager',
    status: 'active',
  },
  'uid-admin-1': {
    id: 301,
    uid: 'uid-admin-1',
    email: 'admin@slotix.test',
    fullName: 'Platform Admin',
    phone: '',
    role: 'admin',
    status: 'active',
  },
  'uid-admin-b': {
    id: 302,
    uid: 'uid-admin-b',
    email: 'adminb@slotix.test',
    fullName: 'Admin B',
    phone: '',
    role: 'admin',
    status: 'active',
  },
  'uid-super-admin-1': {
    id: 501,
    uid: 'uid-super-admin-1',
    email: 'owner@slotix.test',
    fullName: 'Platform Owner',
    phone: '',
    role: 'super_admin',
    status: 'active',
  },
  'uid-suspended-1': {
    id: 401,
    uid: 'uid-suspended-1',
    email: 'suspended@slotix.test',
    fullName: 'Suspended User',
    phone: '',
    role: 'normal_user',
    status: 'suspended',
  },
};

function makeChain(resultRows: unknown[]) {
  const chain: Record<string, unknown> = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => Promise.resolve(resultRows),
    then: (resolve: (val: unknown[]) => void, reject?: (err: unknown) => void) =>
      Promise.resolve(resultRows).then(resolve, reject),
  };
  return chain;
}

function extractWhereFilters(node: unknown): {
  ids: number[] | null;
  locationIds: number[] | null;
} {
  let ids: number[] | null = null;
  let locationIds: number[] | null = null;
  let lastColumn: string | null = null;

  function walk(curr: unknown) {
    if (!curr || typeof curr !== 'object') return;
    if (Array.isArray(curr)) {
      for (const item of curr) walk(item);
      return;
    }
    const obj = curr as Record<string, unknown>;
    if (typeof obj.name === 'string' && 'table' in obj) {
      lastColumn = obj.name;
      return;
    }
    if ('value' in obj && !('queryChunks' in obj)) {
      const vals = (Array.isArray(obj.value) ? obj.value : [obj.value])
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0);
      if (vals.length > 0) {
        if (lastColumn === 'id') {
          ids = ids ? [...ids, ...vals] : vals;
        } else if (lastColumn === 'location_id') {
          locationIds = locationIds ? [...locationIds, ...vals] : vals;
        }
      }
      return;
    }
    if (Array.isArray(obj.queryChunks)) {
      for (const chunk of obj.queryChunks) {
        walk(chunk);
      }
    }
  }

  walk(node);
  return { ids, locationIds };
}

describe('Phase 2: Authentication, RBAC & IDOR Verification', () => {
  let server: Server;
  let baseUrl = '';
  let activeUid = 'uid-normal-1';
  const nowDate = new Date();
  let mockCctvRows: Array<{
    id: number;
    sourceSystem: string;
    sourceCameraId: string;
    locationId: number;
    locationName: string;
    locationCode: string;
    zoneName: string;
    cameraName: string;
    sourceEventId: string;
    eventType: string;
    eventTimestamp: Date;
    detectedAt: Date;
    confidence: number;
    plateText: string;
    matchedBookingRef: string;
    reviewStatus: string;
    reviewNotes: string;
    originalPlateNumber: string | null;
    ocrReviewStatus: string;
    plateCorrectedBy: number | null;
    plateCorrectedByName: string;
    plateCorrectedAt: Date | null;
    plateCorrectionNote: string;
    evidenceReference: string;
    vehicleImageRef: string;
    plateImageRef: string;
    cropImagePath: string;
    matchStatus: string;
    sessionId: number | null;
    bayRef: string;
    createdAt: Date;
  }> = [];

  function resetMockCctvRows() {
    mockCctvRows = [
      {
        id: 901,
        sourceSystem: 'rtsp-anpr',
        sourceCameraId: 'cam-1',
        locationId: 1,
        locationName: 'Downtown Garage',
        locationCode: 'SF-01',
        zoneName: 'Level 1',
        cameraName: 'Entry Gate 1',
        sourceEventId: 'evt-901',
        eventType: 'vehicle_entry',
        eventTimestamp: nowDate,
        detectedAt: nowDate,
        confidence: 0.96,
        plateText: 'MH12AA1001',
        matchedBookingRef: '',
        reviewStatus: 'pending',
        reviewNotes: '',
        originalPlateNumber: null,
        ocrReviewStatus: 'unreviewed',
        plateCorrectedBy: null,
        plateCorrectedByName: '',
        plateCorrectedAt: null,
        plateCorrectionNote: '',
        evidenceReference: '',
        vehicleImageRef: '',
        plateImageRef: '',
        cropImagePath: '1/cam1-901.jpg',
        matchStatus: 'unmatched',
        sessionId: null,
        bayRef: '',
        createdAt: nowDate,
      },
      {
        id: 902,
        sourceSystem: 'rtsp-anpr',
        sourceCameraId: 'cam-2',
        locationId: 2,
        locationName: 'Airport Annex',
        locationCode: 'AP-02',
        zoneName: 'Level 2',
        cameraName: 'Entry Gate 2',
        sourceEventId: 'evt-902',
        eventType: 'vehicle_entry',
        eventTimestamp: nowDate,
        detectedAt: nowDate,
        confidence: 0.94,
        plateText: 'MH14BB2002',
        matchedBookingRef: '',
        reviewStatus: 'pending',
        reviewNotes: '',
        originalPlateNumber: null,
        ocrReviewStatus: 'unreviewed',
        plateCorrectedBy: null,
        plateCorrectedByName: '',
        plateCorrectedAt: null,
        plateCorrectionNote: '',
        evidenceReference: '',
        vehicleImageRef: '',
        plateImageRef: '',
        cropImagePath: '2/cam2-902.jpg',
        matchStatus: 'unmatched',
        sessionId: null,
        bayRef: '',
        createdAt: nowDate,
      },
      {
        id: 903,
        sourceSystem: 'rtsp-anpr',
        sourceCameraId: 'cam-1',
        locationId: 1,
        locationName: 'Downtown Garage',
        locationCode: 'SF-01',
        zoneName: 'Level 1',
        cameraName: 'Exit Gate 1',
        sourceEventId: 'evt-903',
        eventType: 'vehicle_exit',
        eventTimestamp: nowDate,
        detectedAt: nowDate,
        confidence: 0.97,
        plateText: 'MH12CC3003',
        matchedBookingRef: '',
        reviewStatus: 'pending',
        reviewNotes: '',
        originalPlateNumber: null,
        ocrReviewStatus: 'unreviewed',
        plateCorrectedBy: null,
        plateCorrectedByName: '',
        plateCorrectedAt: null,
        plateCorrectionNote: '',
        evidenceReference: '',
        vehicleImageRef: '',
        plateImageRef: '',
        cropImagePath: '1/cam1-903.jpg',
        matchStatus: 'unmatched',
        sessionId: null,
        bayRef: '',
        createdAt: nowDate,
      },
    ];
  }

  before(async () => {
    process.env.NODE_ENV = 'production';
    resetMockCctvRows();

    mock.method(adminAuth, 'verifyIdToken', async (token: string) => {
      if (token === 'expired-token') {
        const err = new Error('Token expired') as Error & { code: string };
        err.code = 'auth/id-token-expired';
        throw err;
      }
      if (token === 'revoked-token') {
        const err = new Error('Token revoked') as Error & { code: string };
        err.code = 'auth/id-token-revoked';
        throw err;
      }
      if (token === 'invalid-token') {
        throw new Error('Malformed JWT');
      }
      const user = USERS_BY_UID[token];
      if (!user) {
        throw new Error('Unknown test token');
      }
      activeUid = user.uid;
      return {
        uid: user.uid,
        email: user.email,
        email_verified: true,
        name: user.fullName,
      };
    });

    // Stateful lightweight DB stub keyed by Drizzle table reference
    mock.method(db, 'select', (projection?: Record<string, unknown>) => {
      const user = USERS_BY_UID[activeUid];
      const keys = projection ? Object.keys(projection) : [];
      const selectStack = new Error().stack || '';
      let selectedTable: unknown = null;
      let whereFilters: { ids: number[] | null; locationIds: number[] | null } = {
        ids: null,
        locationIds: null,
      };

      const chain: Record<string, unknown> = {
        from: (table: unknown) => {
          selectedTable = table;
          return chain;
        },
        innerJoin: () => chain,
        leftJoin: () => chain,
        where: (condition: unknown) => {
          whereFilters = extractWhereFilters(condition);
          return chain;
        },
        orderBy: () => chain,
        offset: () => chain,
        limit: () => chain,
        then: (resolve: (val: unknown[]) => void, reject?: (err: unknown) => void) =>
          Promise.resolve(resolveRows()).then(resolve, reject),
      };

      function resolveRows(): unknown[] {
        if (selectedTable === profiles) {
          // Admin listing /users vs single profile lookup in getOrCreateProfile
          if (keys.length === 0) {
            return [user];
          }
          return [user];
        }
        if (selectedTable === managerLocationAssignments) {
          if (user.uid === 'uid-admin-b') {
            return [{ locationId: 2, name: 'Airport Annex', code: 'AP-02', fullName: user.fullName }];
          }
          if (user.role === 'parking_manager' || user.role === 'admin') {
            return [{ locationId: 1, name: 'Downtown Garage', code: 'SF-01', fullName: user.fullName }];
          }
          return [];
        }
        if (selectedTable === cctvEvents) {
          const matching = mockCctvRows.filter((row) => {
            if (whereFilters.ids && !whereFilters.ids.includes(row.id)) return false;
            if (whereFilters.locationIds && !whereFilters.locationIds.includes(row.locationId)) {
              return false;
            }
            return true;
          });
          if (keys.includes('count')) {
            return [{ count: matching.length }];
          }
          return matching;
        }
        if (selectedTable === parkingSlots) {
          // PATCH /slots/:slotId test targets slot 20 which belongs to unassigned
          // location 2. The lookup in the slot patch handler is the only
          // parkingSlots select issued from that source line, so keep it in sync
          // when managerRoutes.ts shifts.
          const slotPatchLookup = [232, 233, 234, 235, 236, 237, 238].some((line) =>
            selectStack.includes(`managerRoutes.ts:${line}`)
          );
          if (slotPatchLookup) {
            return [
              {
                id: 20,
                locationId: 2,
                zoneId: 2,
                slotCode: 'B-20',
                vehicleType: 'car',
                operationalStatus: 'available',
              },
            ];
          }
          return [
            {
              id: 1,
              locationId: 1,
              zoneId: 1,
              slotCode: 'A-01',
              vehicleType: 'car',
              operationalStatus: 'available',
            },
          ];
        }
        if (selectedTable === parkingLocations) {
          return [
            {
              id: 1,
              code: 'SF-01',
              name: 'Downtown Garage',
              address: '100 Main St',
              status: 'active',
            },
          ];
        }
        if (selectedTable === bookings && whereFilters.ids?.includes(902)) {
          // Admin B (location 2) Pay Later booking used for cross-tenant checks.
          return [
            {
              id: 902,
              bookingRef: 'SLX-PAYLATER-902',
              locationId: 2,
              slotId: 20,
              userProfileId: 102,
              vehicleId: 1,
              status: 'confirmed',
              paymentStatus: 'pending',
              totalAmountCents: 12000,
              startTime: nowDate,
              endTime: new Date(nowDate.getTime() + 2 * 60 * 60 * 1000),
            },
          ];
        }
        return [];
      }

      return chain;
    });

    mock.method(db, 'insert', () => ({
      values: () => ({
        onConflictDoUpdate: () => ({
          returning: async () => [{}],
        }),
        returning: async () => [{}],
        then: (resolve: (val: unknown[]) => void) => Promise.resolve([{}]).then(resolve),
      }),
    }));

    mock.method(db, 'delete', (table: unknown) => {
      let whereFilters: { ids: number[] | null; locationIds: number[] | null } = {
        ids: null,
        locationIds: null,
      };
      const executeDelete = () => {
        if (table !== cctvEvents) return [];
        const removed: typeof mockCctvRows = [];
        mockCctvRows = mockCctvRows.filter((row) => {
          const matchesId = !whereFilters.ids || whereFilters.ids.includes(row.id);
          const matchesLoc =
            !whereFilters.locationIds || whereFilters.locationIds.includes(row.locationId);
          if (matchesId && matchesLoc) {
            removed.push(row);
            return false;
          }
          return true;
        });
        return removed;
      };
      const deleteChain: Record<string, unknown> = {
        where: (condition: unknown) => {
          whereFilters = extractWhereFilters(condition);
          return deleteChain;
        },
        returning: async () => executeDelete(),
        then: (resolve: (val: unknown[]) => void, reject?: (err: unknown) => void) =>
          Promise.resolve(executeDelete()).then(resolve, reject),
      };
      return deleteChain;
    });

    mock.method(db, 'update', (table: unknown) => {
      let pendingValues: Record<string, unknown> = {};
      let whereFilters: { ids: number[] | null; locationIds: number[] | null } = {
        ids: null,
        locationIds: null,
      };
      const executeUpdate = () => {
        if (table !== cctvEvents) return [];
        const updated: typeof mockCctvRows = [];
        for (const row of mockCctvRows) {
          if (whereFilters.ids && !whereFilters.ids.includes(row.id)) continue;
          if (whereFilters.locationIds && !whereFilters.locationIds.includes(row.locationId)) {
            continue;
          }
          Object.assign(row, pendingValues);
          updated.push({ ...row });
        }
        return updated;
      };
      const updateChain: Record<string, unknown> = {
        set: (values: Record<string, unknown>) => {
          pendingValues = values;
          return updateChain;
        },
        where: (condition: unknown) => {
          whereFilters = extractWhereFilters(condition);
          return updateChain;
        },
        returning: async () => executeUpdate(),
        then: (resolve: (val: unknown[]) => void, reject?: (err: unknown) => void) =>
          Promise.resolve(executeUpdate()).then(resolve, reject),
      };
      return updateChain;
    });

    mock.method(db, 'execute', async () => []);
    mock.method(db, 'transaction', async (fn: (tx: typeof db) => Promise<unknown>) => fn(db));

    const app = await createSlotixApp();
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    mock.restoreAll();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    // Another suite may already have closed the shared pool; closing twice throws.
    await pool.end().catch(() => undefined);
  });

  it('enforces resolveEffectiveRole strictly (never trusts non-admin preview headers)', () => {
    assert.equal(resolveEffectiveRole('normal_user', 'admin'), 'normal_user');
    assert.equal(resolveEffectiveRole('normal_user', 'parking_manager'), 'normal_user');
    assert.equal(resolveEffectiveRole('parking_manager', 'admin'), 'parking_manager');
    assert.equal(resolveEffectiveRole('admin', 'parking_manager'), 'parking_manager');
    assert.equal(resolveEffectiveRole('admin', 'normal_user'), 'normal_user');
    assert.equal(resolveEffectiveRole('admin', 'superadmin'), 'admin');
  });

  it('rejects missing, expired, revoked, invalid tokens and suspended accounts', async () => {
    const noToken = await fetch(`${baseUrl}/api/me`);
    assert.equal(noToken.status, 401);

    const expired = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: 'Bearer expired-token' },
    });
    assert.equal(expired.status, 401);
    assert.match((await expired.json()).error, /expired/i);

    const revoked = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: 'Bearer revoked-token' },
    });
    assert.equal(revoked.status, 401);
    assert.match((await revoked.json()).error, /revoked/i);

    const invalid = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: 'Bearer invalid-token' },
    });
    assert.equal(invalid.status, 401);

    const suspended = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: 'Bearer uid-suspended-1' },
    });
    assert.equal(suspended.status, 403);
    assert.match((await suspended.json()).error, /suspended/i);
  });

  it('Role 1 (Normal User): accesses own endpoints, blocked from manager/admin, prevents IDOR & header spoofing', async () => {
    const me = await fetch(`${baseUrl}/api/me`, {
      headers: {
        Authorization: 'Bearer uid-normal-1',
        'x-slotix-role-view': 'admin',
      },
    });
    assert.equal(me.status, 200);
    const meBody = await me.json();
    assert.equal(meBody.profile.role, 'normal_user');
    assert.equal(meBody.effectiveRole, 'normal_user');
    assert.deepEqual(meBody.assignedLocations, []);

    const mgrAttempt = await fetch(`${baseUrl}/api/manager/dashboard`, {
      headers: {
        Authorization: 'Bearer uid-normal-1',
        'x-slotix-role-view': 'parking_manager',
      },
    });
    assert.equal(mgrAttempt.status, 403);

    const adminAttempt = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: {
        Authorization: 'Bearer uid-normal-1',
        'x-slotix-role-view': 'admin',
      },
    });
    assert.equal(adminAttempt.status, 403);

    // IDOR: accessing another user's booking returns 404 without disclosure
    const idorBooking = await fetch(`${baseUrl}/api/bookings/999`, {
      headers: { Authorization: 'Bearer uid-normal-1' },
    });
    assert.equal(idorBooking.status, 404);

    const idorGate = await fetch(`${baseUrl}/api/bookings/999/gate-history`, {
      headers: { Authorization: 'Bearer uid-normal-1' },
    });
    assert.equal(idorGate.status, 404);

    const idorQr = await fetch(`${baseUrl}/api/bookings/999/qr-pass`, {
      headers: { Authorization: 'Bearer uid-normal-1' },
    });
    assert.equal(idorQr.status, 404);
  });

  it('Role 2 (Parking Manager): scoped to assigned locations only and blocked from admin routes', async () => {
    const assignedDash = await fetch(`${baseUrl}/api/manager/dashboard`, {
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(assignedDash.status, 200);

    const assignedSlots = await fetch(`${baseUrl}/api/manager/locations/1/slots`, {
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(assignedSlots.status, 200);

    // Unassigned location access must fail closed with 403
    const unassignedSlots = await fetch(`${baseUrl}/api/manager/locations/2/slots`, {
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(unassignedSlots.status, 403);

    const unassignedBookings = await fetch(`${baseUrl}/api/manager/bookings?locationId=2`, {
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(unassignedBookings.status, 403);

    const unassignedSlotPatch = await fetch(`${baseUrl}/api/manager/slots/20`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ operationalStatus: 'maintenance' }),
    });
    assert.equal(unassignedSlotPatch.status, 403);

    const unassignedReport = await fetch(`${baseUrl}/api/manager/reports`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        locationId: 2,
        reportType: 'shift_handover',
        title: 'Unauthorized report',
        summary: 'Attempting to file report for unassigned facility.',
      }),
    });
    assert.equal(unassignedReport.status, 403);

    // Manager cannot access Admin or spoof admin header
    const adminAttempt = await fetch(`${baseUrl}/api/admin/users`, {
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'x-slotix-role-view': 'admin',
      },
    });
    assert.equal(adminAttempt.status, 403);
  });

  it('Role 3 (Admin) & Admin Role-Preview Switching: enforces previewed role boundaries', async () => {
    // Native Admin accesses admin routes, blocked from manager-only routes without preview
    const adminUsers = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: 'Bearer uid-admin-1' },
    });
    assert.equal(adminUsers.status, 200);

    const selfDemote = await fetch(`${baseUrl}/api/admin/users/301`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ role: 'normal_user' }),
    });
    assert.equal(selfDemote.status, 400);

    // An admin may open the manager workspace without a preview header: the
    // admin keeps admin routes and sees every facility through manager routes.
    const mgrWithoutPreview = await fetch(`${baseUrl}/api/manager/dashboard`, {
      headers: { Authorization: 'Bearer uid-admin-1' },
    });
    assert.equal(mgrWithoutPreview.status, 200);
    const mgrNoPreviewBody = await mgrWithoutPreview.json();
    assert.ok(mgrNoPreviewBody.summary.totalLocations >= 1);

    // Admin previewing Parking Manager: manager routes work, admin routes blocked
    const mgrWithPreview = await fetch(`${baseUrl}/api/manager/dashboard`, {
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'x-slotix-role-view': 'parking_manager',
      },
    });
    assert.equal(mgrWithPreview.status, 200);

    const adminWhilePreviewingMgr = await fetch(`${baseUrl}/api/admin/users`, {
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'x-slotix-role-view': 'parking_manager',
      },
    });
    assert.equal(adminWhilePreviewingMgr.status, 403);

    // Admin previewing Normal User: both admin & manager routes blocked
    const adminWhilePreviewingUser = await fetch(`${baseUrl}/api/admin/users`, {
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'x-slotix-role-view': 'normal_user',
      },
    });
    assert.equal(adminWhilePreviewingUser.status, 403);

    const mgrWhilePreviewingUser = await fetch(`${baseUrl}/api/manager/dashboard`, {
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'x-slotix-role-view': 'normal_user',
      },
    });
    assert.equal(mgrWhilePreviewingUser.status, 403);
  });

  it('Platform Owner: accepts owner role routes and blocks owner spoofing', async () => {
    const ownerOverview = await fetch(`${baseUrl}/api/super-admin/overview`, {
      headers: { Authorization: 'Bearer uid-super-admin-1' },
    });
    assert.equal(ownerOverview.status, 200);

    const ownerWithNormalPreview = await fetch(`${baseUrl}/api/super-admin/users`, {
      headers: {
        Authorization: 'Bearer uid-super-admin-1',
        'x-slotix-role-view': 'normal_user',
      },
    });
    assert.equal(ownerWithNormalPreview.status, 200);

    const spoofedOwner = await fetch(`${baseUrl}/api/super-admin/overview`, {
      headers: {
        Authorization: 'Bearer uid-normal-1',
        'x-slotix-role-view': 'super_admin',
      },
    });
    assert.equal(spoofedOwner.status, 403);
  });

  it('Pay Later confirmation enforces strict multi-tenant scope (Admin A cannot confirm Admin B booking)', async () => {
    const adminCross = await fetch(`${baseUrl}/api/manager/ops/pay-later/902/confirm`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ method: 'cash' }),
    });
    assert.equal(adminCross.status, 403);

    const managerCross = await fetch(`${baseUrl}/api/manager/ops/pay-later/902/confirm`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ method: 'upi' }),
    });
    assert.equal(managerCross.status, 403);
  });

  it('Vehicle Logbook & CCTV Delete Lockdown: managers read assigned logs only; only admin/super_admin can delete within scope', async () => {
    resetMockCctvRows();

    // 1. parking_manager CAN read Vehicle Logbook & CCTV events for their assigned facility (location 1)
    const mgrLogbookRead = await fetch(`${baseUrl}/api/vehicle-logbook?range=all`, {
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(mgrLogbookRead.status, 200);
    const mgrLogbookBody = await mgrLogbookRead.json();
    assert.ok(Array.isArray(mgrLogbookBody.visits) && mgrLogbookBody.visits.length > 0);
    assert.ok(
      mgrLogbookBody.visits.every((visit: { locationId: number }) => visit.locationId === 1)
    );

    const mgrCctvRead = await fetch(`${baseUrl}/api/cctv-events`, {
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(mgrCctvRead.status, 200);

    // 2. parking_manager MUST receive 403 on every delete & cleanup endpoint
    const mgrLogbookSingleDel = await fetch(`${baseUrl}/api/vehicle-logbook/events/901`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(mgrLogbookSingleDel.status, 403);

    const mgrLogbookBulkDel = await fetch(`${baseUrl}/api/vehicle-logbook/delete`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids: [901] }),
    });
    assert.equal(mgrLogbookBulkDel.status, 403);

    const mgrLogbookBulkPreview = await fetch(`${baseUrl}/api/vehicle-logbook/bulk-preview`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scope: 'filtered', view: 'paired' }),
    });
    assert.equal(mgrLogbookBulkPreview.status, 403);

    const mgrLogbookCleanup = await fetch(`${baseUrl}/api/vehicle-logbook/cleanup`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ retentionDays: 30 }),
    });
    assert.equal(mgrLogbookCleanup.status, 403);

    const mgrCctvSingleDel = await fetch(`${baseUrl}/api/cctv-events/901`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(mgrCctvSingleDel.status, 403);

    const mgrCctvBulkDel = await fetch(`${baseUrl}/api/cctv-events/bulk-delete`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids: [901] }),
    });
    assert.equal(mgrCctvBulkDel.status, 403);

    const mgrAliasDel = await fetch(`${baseUrl}/api/plate-detections/901`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(mgrAliasDel.status, 403);

    const mgrAliasBulkDel = await fetch(`${baseUrl}/api/plate-detections/bulk-delete`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids: [901] }),
    });
    assert.equal(mgrAliasBulkDel.status, 403);

    // Admin previewing as parking_manager is also blocked from deleting
    const adminPreviewMgrDel = await fetch(`${baseUrl}/api/vehicle-logbook/events/901`, {
      method: 'DELETE',
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'x-slotix-role-view': 'parking_manager',
      },
    });
    assert.equal(adminPreviewMgrDel.status, 403);

    // 3. Cross-tenant Admin A -> Admin B delete must remain blocked (403)
    const crossTenantLogbookSingle = await fetch(`${baseUrl}/api/vehicle-logbook/events/902`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-admin-1' },
    });
    assert.equal(crossTenantLogbookSingle.status, 403);

    const crossTenantLogbookBulk = await fetch(`${baseUrl}/api/vehicle-logbook/delete`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids: [902] }),
    });
    assert.equal(crossTenantLogbookBulk.status, 403);

    const crossTenantCctvSingle = await fetch(`${baseUrl}/api/cctv-events/902`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-admin-1' },
    });
    assert.equal(crossTenantCctvSingle.status, 403);

    const crossTenantCctvBulk = await fetch(`${baseUrl}/api/cctv-events/bulk-delete`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids: [902] }),
    });
    assert.equal(crossTenantCctvBulk.status, 403);

    // 4. Authorized Admin A CAN delete within own facility (location 1)
    const ownAdminDel = await fetch(`${baseUrl}/api/vehicle-logbook/events/901`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-admin-1' },
    });
    assert.equal(ownAdminDel.status, 200);
    const ownAdminBody = await ownAdminDel.json();
    assert.deepEqual(ownAdminBody.deletedIds, [901]);

    // 5. Super Admin CAN delete across facilities (location 1 & location 2)
    const ownerDelLoc1 = await fetch(`${baseUrl}/api/vehicle-logbook/events/903`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-super-admin-1' },
    });
    assert.equal(ownerDelLoc1.status, 200);
    const ownerDelLoc1Body = await ownerDelLoc1.json();
    assert.deepEqual(ownerDelLoc1Body.deletedIds, [903]);

    const ownerCctvDelLoc2 = await fetch(`${baseUrl}/api/cctv-events/bulk-delete`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer uid-super-admin-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids: [902] }),
    });
    assert.equal(ownerCctvDelLoc2.status, 200);
    const ownerCctvBody = await ownerCctvDelLoc2.json();
    assert.deepEqual(ownerCctvBody.deletedIds, [902]);
  });

  it('OCR Plate Review: scoped manager/admin can fix/verify with immutable original plate; cross-tenant & normal_user get 403', async () => {
    resetMockCctvRows();

    // 1. normal_user is blocked (403)
    const normalAttempt = await fetch(`${baseUrl}/api/vehicle-logbook/events/901/plate`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-normal-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'correct', plateNumber: 'MH12AA1002' }),
    });
    assert.equal(normalAttempt.status, 403);

    // 2. Cross-tenant: Admin A cannot edit Admin B's facility event (location 2)
    const adminCross = await fetch(`${baseUrl}/api/vehicle-logbook/events/902/plate`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'correct', plateNumber: 'MH14BB2003' }),
    });
    assert.equal(adminCross.status, 403);

    // 3. Manager outside assigned facility gets 403
    const managerCross = await fetch(`${baseUrl}/api/vehicle-logbook/events/902/plate`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'correct', plateNumber: 'MH14BB2003' }),
    });
    assert.equal(managerCross.status, 403);

    // 4. Invalid plate rejected with 400
    const invalidPlate = await fetch(`${baseUrl}/api/vehicle-logbook/events/901/plate`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'correct', plateNumber: '  !!  ' }),
    });
    assert.equal(invalidPlate.status, 400);

    // 5. Assigned parking_manager can verify without changing the plate
    const managerVerify = await fetch(`${baseUrl}/api/vehicle-logbook/events/903/plate`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-manager-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'verify', note: 'Clear night frame' }),
    });
    assert.equal(managerVerify.status, 200);
    const managerVerifyBody = await managerVerify.json();
    assert.equal(managerVerifyBody.event.ocrReviewStatus, 'verified');
    assert.equal(managerVerifyBody.event.plate, 'MH12CC3003');
    assert.equal(managerVerifyBody.event.originalPlateNumber, null);
    assert.equal(mockCctvRows.find((row) => row.id === 903)?.plateText, 'MH12CC3003');
    assert.equal(mockCctvRows.find((row) => row.id === 903)?.confidence, 0.97);

    // 6. Assigned admin corrects plate: normalized, original AI plate preserved, confidence untouched
    const adminFix = await fetch(`${baseUrl}/api/vehicle-logbook/events/901/plate`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'correct', plateNumber: ' mh12-aa-1002 ', note: 'Rain blur' }),
    });
    assert.equal(adminFix.status, 200);
    const adminFixBody = await adminFix.json();
    assert.equal(adminFixBody.event.plate, 'MH12AA1002');
    assert.equal(adminFixBody.event.originalPlateNumber, 'MH12AA1001');
    assert.equal(adminFixBody.event.ocrReviewStatus, 'corrected');
    assert.equal(adminFixBody.event.confidence, 0.96);
    assert.equal(adminFixBody.event.plateCorrectedByName, 'Platform Admin');
    assert.equal(adminFixBody.event.plateCorrectionNote, 'Rain blur');
    assert.equal(mockCctvRows.find((row) => row.id === 901)?.plateText, 'MH12AA1002');
    assert.equal(mockCctvRows.find((row) => row.id === 901)?.confidence, 0.96);

    // 7. Second edit never overwrites original_plate_number
    const adminFixAgain = await fetch(`${baseUrl}/api/vehicle-logbook/events/901/plate`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer uid-admin-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'correct', plateNumber: 'MH12AA1003', note: 'Second pass' }),
    });
    assert.equal(adminFixAgain.status, 200);
    const adminFixAgainBody = await adminFixAgain.json();
    assert.equal(adminFixAgainBody.event.plate, 'MH12AA1003');
    assert.equal(adminFixAgainBody.event.originalPlateNumber, 'MH12AA1001');
    assert.equal(mockCctvRows.find((row) => row.id === 901)?.originalPlateNumber, 'MH12AA1001');

    // 8. Manager still blocked from delete endpoints
    const managerDelete = await fetch(`${baseUrl}/api/vehicle-logbook/events/901`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(managerDelete.status, 403);
    const managerCctvDelete = await fetch(`${baseUrl}/api/cctv-events/901`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer uid-manager-1' },
    });
    assert.equal(managerCctvDelete.status, 403);
  });
});
