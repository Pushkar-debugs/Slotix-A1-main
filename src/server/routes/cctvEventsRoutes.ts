import { Router } from 'express';
import { eq, desc, and, or, inArray, like, ilike, gte, lte, sql } from 'drizzle-orm';
import { existsSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import { db } from '../../db/index.ts';
import { cctvEvents, cameras, parkingLocations, parkingSessions, parkingSlots } from '../../db/schema.ts';
import { type AuthRequest, requireAuth, requireRole } from '../../middleware/auth.ts';
import { mapDatabaseError } from '../dbErrors.ts';
import { getCameraDirection, resolveEventTypeForDirection } from '../anpr/direction.ts';
import { hasValidStateCode, validateIndianPlate } from '../anpr/plate.ts';
import { computeLiveLocationMetrics } from '../liveMetrics.ts';
import { deleteCropObjects } from '../plateCropStorage.ts';

export const cctvEventsRouter = Router();

cctvEventsRouter.use(requireAuth, requireRole('parking_manager', 'admin', 'super_admin'));

const EVIDENCE_DIR = resolve(process.cwd(), 'uploads', 'anpr');

function managerLocationIds(req: AuthRequest): number[] {
  return req.assignedLocationIds ?? [];
}

function canDeleteDetections(req: AuthRequest): boolean {
  return req.effectiveRole === 'super_admin' || req.effectiveRole === 'admin';
}

function parseId(raw: string): number | null {
  const value = Number.parseInt(raw, 10);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** GET /api/cctv-events — paginated ANPR activity feed scoped to the manager's assigned facilities. */
cctvEventsRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const globalScope = req.effectiveRole === 'super_admin' || req.profile?.role === 'super_admin';
    const locationIds = managerLocationIds(req);
    if (!globalScope && locationIds.length === 0) {
      return res.json({ events: [], hasMore: false, total: 0 });
    }

    const requestedLocation = req.query.locationId ? parseId(String(req.query.locationId)) : null;
    if (!globalScope && requestedLocation && !locationIds.includes(requestedLocation)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }
    const cameraFilter = req.query.cameraId ? parseId(String(req.query.cameraId)) : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const eventType = String(req.query.eventType || '').trim();
    const reviewStatus = String(req.query.reviewStatus || '').trim();
    const plate = String(req.query.plate || '').trim().toUpperCase();
    const q = String(req.query.q ?? req.query.search ?? '').trim();
    const sinceRaw = req.query.from ?? req.query.since;
    const untilRaw = req.query.to ?? req.query.until;
    const since = sinceRaw ? new Date(String(sinceRaw)) : null;
    const until = untilRaw ? new Date(String(untilRaw)) : null;

    const filters = globalScope ? [] : [inArray(cctvEvents.locationId, locationIds)];
    if (requestedLocation) filters.push(eq(cctvEvents.locationId, requestedLocation));
    if (cameraFilter) {
      const cameraMatch = or(
        eq(cctvEvents.sourceCameraId, String(cameraFilter)),
        eq(cameras.id, cameraFilter)
      );
      if (cameraMatch) filters.push(cameraMatch);
    }
    if (eventType) filters.push(eq(cctvEvents.eventType, eventType));
    if (reviewStatus) filters.push(eq(cctvEvents.reviewStatus, reviewStatus));
    if (plate) filters.push(like(cctvEvents.plateText, `%${plate}%`));
    if (q) {
      const pattern = `%${q}%`;
      const searchMatch = or(
        ilike(cctvEvents.plateText, pattern),
        ilike(cameras.name, pattern),
        ilike(parkingLocations.name, pattern),
        ilike(parkingLocations.code, pattern),
        ilike(cctvEvents.sourceCameraId, pattern),
        ilike(cctvEvents.matchedBookingRef, pattern),
        ilike(cctvEvents.bayRef, pattern)
      );
      if (searchMatch) filters.push(searchMatch);
    }
    // Filter on the effective detection time (detected_at with legacy fallback).
    if (since && !Number.isNaN(since.getTime())) {
      filters.push(sql`coalesce(${cctvEvents.detectedAt}, ${cctvEvents.eventTimestamp}) >= ${since}`);
    }
    if (until && !Number.isNaN(until.getTime())) {
      filters.push(sql`coalesce(${cctvEvents.detectedAt}, ${cctvEvents.eventTimestamp}) <= ${until}`);
    }

    const where = filters.length > 0 ? and(...filters) : undefined;

    const rows = await db
      .select({
        id: cctvEvents.id,
        sourceSystem: cctvEvents.sourceSystem,
        sourceCameraId: cctvEvents.sourceCameraId,
        locationId: cctvEvents.locationId,
        sourceEventId: cctvEvents.sourceEventId,
        eventType: cctvEvents.eventType,
        eventTimestamp: cctvEvents.eventTimestamp,
        detectedAt: cctvEvents.detectedAt,
        confidence: cctvEvents.confidence,
        plateText: cctvEvents.plateText,
        matchedBookingRef: cctvEvents.matchedBookingRef,
        reviewStatus: cctvEvents.reviewStatus,
        reviewNotes: cctvEvents.reviewNotes,
        originalPlateNumber: cctvEvents.originalPlateNumber,
        ocrReviewStatus: cctvEvents.ocrReviewStatus,
        plateCorrectedBy: cctvEvents.plateCorrectedBy,
        plateCorrectedByName: cctvEvents.plateCorrectedByName,
        plateCorrectedAt: cctvEvents.plateCorrectedAt,
        plateCorrectionNote: cctvEvents.plateCorrectionNote,
        evidenceReference: cctvEvents.evidenceReference,
        vehicleImageRef: cctvEvents.vehicleImageRef,
        plateImageRef: cctvEvents.plateImageRef,
        matchStatus: cctvEvents.matchStatus,
        sessionId: cctvEvents.sessionId,
        bayRef: cctvEvents.bayRef,
        sessionEntryTime: parkingSessions.entryTime,
        sessionExitTime: parkingSessions.exitTime,
        vehicleType: parkingSlots.vehicleType,
        sessionSlotCode: parkingSlots.slotCode,
        createdAt: cctvEvents.createdAt,
        locationName: parkingLocations.name,
        locationCode: parkingLocations.code,
        cameraName: cameras.name,
        cameraDirection: cameras.direction,
        numericCameraId: cameras.id,
      })
      .from(cctvEvents)
      .innerJoin(parkingLocations, eq(cctvEvents.locationId, parkingLocations.id))
      .leftJoin(
        cameras,
        sql`${cameras.id}::text = ${cctvEvents.sourceCameraId} OR ${cameras.sourceCameraId} = ${cctvEvents.sourceCameraId}`
      )
      .leftJoin(parkingSessions, eq(cctvEvents.sessionId, parkingSessions.id))
      .leftJoin(parkingSlots, eq(parkingSessions.slotId, parkingSlots.id))
      .where(where)
      .orderBy(desc(cctvEvents.eventTimestamp))
      .limit(limit + 1)
      .offset(offset);

    const hasMore = rows.length > limit;
    const events = hasMore ? rows.slice(0, limit) : rows;

    const totalRows = await db
      .select({ count: sql<number>`count(distinct ${cctvEvents.id})::int` })
      .from(cctvEvents)
      .innerJoin(parkingLocations, eq(cctvEvents.locationId, parkingLocations.id))
      .leftJoin(
        cameras,
        sql`${cameras.id}::text = ${cctvEvents.sourceCameraId} OR ${cameras.sourceCameraId} = ${cctvEvents.sourceCameraId}`
      )
      .where(where);

    const nowMs = Date.now();
    const windowStartMs = since && !Number.isNaN(since.getTime()) ? since.getTime() : null;
    res.json({
      events: events.map((event) => {
        const { sessionEntryTime, sessionExitTime, vehicleType, sessionSlotCode, numericCameraId, ...rest } = event;
        const detectedDate = event.detectedAt ?? event.eventTimestamp;
        const detectedMs = new Date(detectedDate).getTime();
        const eventMs = new Date(event.eventTimestamp).getTime();
        const entryMs = sessionEntryTime ? new Date(sessionEntryTime).getTime() : null;
        const elapsedSeconds = Number.isFinite(detectedMs)
          ? Math.max(0, Math.floor((nowMs - detectedMs) / 1000))
          : 0;
        const sessionElapsedSeconds =
          entryMs !== null && Number.isFinite(entryMs) && Number.isFinite(eventMs)
            ? Math.max(0, Math.floor(((event.eventType === 'vehicle_exit' ? eventMs : nowMs) - entryMs) / 1000))
            : null;
        const windowOffsetSeconds =
          windowStartMs !== null && Number.isFinite(detectedMs)
            ? Math.max(0, Math.floor((detectedMs - windowStartMs) / 1000))
            : null;
        return {
          ...rest,
          eventTimestamp: new Date(event.eventTimestamp).toISOString(),
          detectedAt: new Date(detectedDate).toISOString(),
          capturedAt: new Date(detectedDate).toISOString(),
          bayRef: event.bayRef || sessionSlotCode || '',
          vehicleType: vehicleType || 'car',
          sessionExitTime:
            sessionExitTime && Number.isFinite(new Date(sessionExitTime).getTime())
              ? new Date(sessionExitTime).toISOString()
              : null,
          sessionStartedAt:
            sessionEntryTime && Number.isFinite(entryMs) ? new Date(sessionEntryTime).toISOString() : null,
          elapsedSeconds,
          sessionElapsedSeconds,
          windowOffsetSeconds,
          cameraId: numericCameraId ?? (Number.isInteger(Number(event.sourceCameraId)) ? Number(event.sourceCameraId) : null),
          cameraName: event.cameraName || `Camera ${event.sourceCameraId}`,
          direction: event.cameraDirection || 'both',
          confidenceLabel: `${Math.round((event.confidence ?? 0) * 100)}%`,
          engine:
            event.sourceSystem === 'fast-alpr'
              ? 'fast-alpr'
              : event.sourceSystem === 'rtsp-anpr'
                ? 'local'
                : event.sourceSystem,
          requiresReview:
            event.reviewStatus === 'pending' || (event.confidence ?? 0) < 0.85,
        };
      }),
      hasMore,
      total: totalRows[0]?.count ?? events.length,
    });
  } catch (error) {
    console.error('[CCTV Events API] List events failed:', error);
    res.status(500).json({ error: 'Unable to list CCTV events.' });
  }
});

/** GET /api/cctv-events/latest — small tail of newest events for the 400 ms poll fallback. */
cctvEventsRouter.get('/latest', async (req: AuthRequest, res) => {
  try {
    const locationIds = managerLocationIds(req);
    if (locationIds.length === 0) {
      return res.json({ events: [], total: 0 });
    }

    const rows = await db
      .select({
        id: cctvEvents.id,
        sourceSystem: cctvEvents.sourceSystem,
        sourceCameraId: cctvEvents.sourceCameraId,
        locationId: cctvEvents.locationId,
        sourceEventId: cctvEvents.sourceEventId,
        eventType: cctvEvents.eventType,
        eventTimestamp: cctvEvents.eventTimestamp,
        detectedAt: cctvEvents.detectedAt,
        confidence: cctvEvents.confidence,
        plateText: cctvEvents.plateText,
        matchStatus: cctvEvents.matchStatus,
        reviewStatus: cctvEvents.reviewStatus,
        evidenceReference: cctvEvents.evidenceReference,
        vehicleImageRef: cctvEvents.vehicleImageRef,
        plateImageRef: cctvEvents.plateImageRef,
        locationName: parkingLocations.name,
      })
      .from(cctvEvents)
      .innerJoin(parkingLocations, eq(cctvEvents.locationId, parkingLocations.id))
      .where(inArray(cctvEvents.locationId, locationIds))
      .orderBy(cctvEvents.eventTimestamp)
      .limit(30);

    const nowMs = Date.now();
    res.json({
      events: rows.map((row) => {
        const detected = row.detectedAt ?? row.eventTimestamp;
        return {
        ...row,
        eventTimestamp: new Date(row.eventTimestamp).toISOString(),
        detectedAt: new Date(detected).toISOString(),
        capturedAt: new Date(detected).toISOString(),
        elapsedSeconds: Math.max(0, Math.floor((nowMs - new Date(detected).getTime()) / 1000)),
        cameraName: `Camera ${row.sourceCameraId}`,
        direction: 'both',
        confidenceLabel: `${Math.round((row.confidence ?? 0) * 100)}%`,
        engine:
          row.sourceSystem === 'fast-alpr'
            ? 'fast-alpr'
            : row.sourceSystem === 'rtsp-anpr'
              ? 'local'
              : row.sourceSystem,
        requiresReview:
          row.reviewStatus === 'pending' || (row.confidence ?? 0) < 0.85,
        };
      }),
      total: rows.length,
    });
  } catch (error) {
    console.error('[CCTV Events API] Latest failed:', error);
    res.status(500).json({ error: 'Unable to load recent CCTV events.' });
  }
});

/**
 * GET /api/cctv-events/slot-capacity?locationId=N
 * Live per-facility metrics shared by the Manager and Admin dashboards:
 * total_capacity from parking_settings, occupied from confirmed ANPR ENTRY/EXIT
 * events and active sessions, reserved from active confirmed bookings, plus
 * available, remaining, full and anprReads. Scoped to assigned locations only.
 */
cctvEventsRouter.get('/slot-capacity', async (req: AuthRequest, res) => {
  try {
    const globalScope = req.effectiveRole === 'super_admin' || req.profile?.role === 'super_admin';
    const locationIds = managerLocationIds(req);
    const requested = req.query.locationId ? parseId(String(req.query.locationId)) : null;
    const locationId = requested ?? locationIds[0] ?? null;
    if (!locationId) {
      return res.status(400).json({ error: 'locationId is required.' });
    }
    if (!globalScope && !locationIds.includes(locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const metrics = await computeLiveLocationMetrics(locationId);
    res.json(metrics);
  } catch (error) {
    console.error('[CCTV Events API] Slot capacity failed:', error);
    res.status(500).json({ error: 'Unable to load slot capacity.' });
  }
});

/** GET /api/cctv-events/:id/evidence/:kind — serves the stored frame or plate crop for an event. */
cctvEventsRouter.get('/:id/evidence/:kind', async (req: AuthRequest, res) => {
  const eventId = parseId(req.params.id);
  const kind = req.params.kind === 'plate' ? 'plate' : 'vehicle';
  if (!eventId) return res.status(400).json({ error: 'Invalid event ID.' });

  try {
    const rows = await db
      .select({
        locationId: cctvEvents.locationId,
        vehicleImageRef: cctvEvents.vehicleImageRef,
        plateImageRef: cctvEvents.plateImageRef,
        evidenceReference: cctvEvents.evidenceReference,
      })
      .from(cctvEvents)
      .where(eq(cctvEvents.id, eventId))
      .limit(1);

    const event = rows[0];
    if (!event) return res.status(404).json({ error: 'Event not found.' });
    const globalScope = req.effectiveRole === 'super_admin' || req.profile?.role === 'super_admin';
    const locationIds = managerLocationIds(req);
    if (!globalScope && !locationIds.includes(event.locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const rawRef = kind === 'plate' ? event.plateImageRef : event.vehicleImageRef || event.evidenceReference;
    if (!rawRef) return res.status(404).json({ error: 'No evidence image stored for this event.' });

    const filePath = join(EVIDENCE_DIR, basename(rawRef));
    if (!filePath.startsWith(EVIDENCE_DIR) || !existsSync(filePath)) {
      return res.status(404).json({ error: 'Evidence image is no longer available.' });
    }

    res.setHeader('Cache-Control', 'private, max-age=600');
    res.sendFile(filePath);
  } catch (error) {
    console.error('[CCTV Events API] Evidence read failed:', error);
    res.status(500).json({ error: 'Unable to read evidence image.' });
  }
});

/** PATCH /api/cctv-events/:id/review — managers may only review events in their assigned facilities. */
async function reviewEvent(req: AuthRequest, res: import('express').Response) {
  const eventId = parseId(req.params.id);
  if (!eventId) return res.status(400).json({ error: 'Invalid event ID.' });

  const { reviewStatus, reviewNotes } = req.body;
  if (!reviewStatus || !['confirmed', 'dismissed', 'escalated'].includes(reviewStatus)) {
    return res
      .status(400)
      .json({ error: 'Invalid review status. Must be confirmed, dismissed, or escalated.' });
  }

  try {
    const rows = await db
      .select({ locationId: cctvEvents.locationId })
      .from(cctvEvents)
      .where(eq(cctvEvents.id, eventId))
      .limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Event not found.' });

    const locationIds = managerLocationIds(req);
    if (!locationIds.includes(rows[0].locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const updated = await db
      .update(cctvEvents)
      .set({
        reviewStatus,
        reviewNotes: typeof reviewNotes === 'string' ? reviewNotes.slice(0, 500) : '',
        reviewedByProfileId: req.profile?.id ?? null,
      })
      .where(eq(cctvEvents.id, eventId))
      .returning();

    if (updated.length === 0) return res.status(404).json({ error: 'Event not found.' });
    res.json({ event: updated[0] });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Failed to review event.');
    console.error('[CCTV Events API] Review failed:', mapped.pgCode || mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
}

cctvEventsRouter.patch('/:id/review', reviewEvent);
cctvEventsRouter.patch('/events/:id/review', reviewEvent);

/** PATCH /api/cctv-events/:id/plate — manual correction of a misread plate. */
cctvEventsRouter.patch('/:id/plate', async (req: AuthRequest, res) => {
  const eventId = parseId(req.params.id);
  if (!eventId) return res.status(400).json({ error: 'Invalid event ID.' });

  const validation = validateIndianPlate(String(req.body?.plateText ?? ''));
  if (!validation.valid || !hasValidStateCode(validation.normalized)) {
    return res.status(400).json({
      error: 'Enter a valid Indian plate, for example MH12AB1234.',
      normalized: validation.normalized,
    });
  }

  try {
    const rows = await db
      .select({
        locationId: cctvEvents.locationId,
        plateText: cctvEvents.plateText,
        originalPlateNumber: cctvEvents.originalPlateNumber,
      })
      .from(cctvEvents)
      .where(eq(cctvEvents.id, eventId))
      .limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Event not found.' });

    const locationIds = managerLocationIds(req);
    if (!locationIds.includes(rows[0].locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const previousPlate = String(rows[0].plateText ?? '');
    const updated = await db
      .update(cctvEvents)
      .set({
        plateText: validation.normalized,
        reviewStatus: 'confirmed',
        reviewedByProfileId: req.profile?.id ?? null,
        reviewNotes: `Plate corrected by manager (was ${rows[0].plateText || 'empty'})`,
        originalPlateNumber:
          rows[0].originalPlateNumber || previousPlate === validation.normalized
            ? rows[0].originalPlateNumber ?? null
            : previousPlate,
        ocrReviewStatus: 'corrected',
        plateCorrectedBy: req.profile?.id ?? null,
        plateCorrectedByName: req.profile?.fullName || req.profile?.email || '',
        plateCorrectedAt: new Date(),
        plateCorrectionNote: 'Corrected from AI & CCTV Monitoring',
      })
      .where(eq(cctvEvents.id, eventId))
      .returning();

    res.json({ event: updated[0] });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Failed to correct the plate.');
    console.error('[CCTV Events API] Plate correction failed:', mapped.pgCode || mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

/** POST /api/cctv-events/bulk-delete — delete many detections in the caller's authorized facilities. Admin / Super Admin only. */
cctvEventsRouter.post('/bulk-delete', async (req: AuthRequest, res) => {
  if (!canDeleteDetections(req)) {
    return res.status(403).json({ error: 'Only administrators can delete vehicle logs.' });
  }
  const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids: number[] = [];
  for (const value of rawIds) {
    const id = parseId(String(value));
    if (id !== null && !ids.includes(id)) ids.push(id);
  }
  if (ids.length === 0) {
    return res.status(400).json({ error: 'Select at least one detection to delete.' });
  }
  if (ids.length > 500) {
    return res.status(400).json({ error: 'Too many detections in one request (max 500).' });
  }

  try {
    const globalScope = req.effectiveRole === 'super_admin' || req.profile?.role === 'super_admin';
    const locationIds = managerLocationIds(req);
    if (!globalScope && locationIds.length === 0) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const rows = await db
      .select({ id: cctvEvents.id, locationId: cctvEvents.locationId })
      .from(cctvEvents)
      .where(inArray(cctvEvents.id, ids));
    const allowed = rows
      .filter((row) => globalScope || locationIds.includes(row.locationId))
      .map((row) => row.id);
    if (allowed.length === 0) {
      return res.status(403).json({ error: 'Access denied for the selected detections.' });
    }

    const deleteWhere = globalScope
      ? inArray(cctvEvents.id, allowed)
      : and(inArray(cctvEvents.id, allowed), inArray(cctvEvents.locationId, locationIds));
    const deleted = await db
      .delete(cctvEvents)
      .where(deleteWhere)
      .returning({ id: cctvEvents.id, cropImagePath: cctvEvents.cropImagePath });

    const cropPaths = deleted
      .map((row) => String(row.cropImagePath ?? '').trim())
      .filter((path) => path.length > 0);
    await deleteCropObjects(cropPaths);

    const deletedIds = deleted.map((row) => row.id);
    const deniedIds = ids.filter((id) => !deletedIds.includes(id));
    res.json({ ok: true, deletedIds, deniedIds, deletedCropPaths: cropPaths });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Failed to delete the detections.');
    console.error('[CCTV Events API] Bulk delete failed:', mapped.pgCode || mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

/** DELETE /api/cctv-events/:id — remove one plate detection in the caller's authorized facility. Admin / Super Admin only. */
cctvEventsRouter.delete('/:id', async (req: AuthRequest, res) => {
  if (!canDeleteDetections(req)) {
    return res.status(403).json({ error: 'Only administrators can delete vehicle logs.' });
  }
  const eventId = parseId(req.params.id);
  if (!eventId) return res.status(400).json({ error: 'Invalid event ID.' });

  try {
    const globalScope = req.effectiveRole === 'super_admin' || req.profile?.role === 'super_admin';
    const locationIds = managerLocationIds(req);
    if (!globalScope && locationIds.length === 0) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const rows = await db
      .select({ locationId: cctvEvents.locationId })
      .from(cctvEvents)
      .where(eq(cctvEvents.id, eventId))
      .limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Detection not found.' });

    if (!globalScope && !locationIds.includes(rows[0].locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const deleteWhere = globalScope
      ? eq(cctvEvents.id, eventId)
      : and(eq(cctvEvents.id, eventId), inArray(cctvEvents.locationId, locationIds));
    const deleted = await db
      .delete(cctvEvents)
      .where(deleteWhere)
      .returning({ id: cctvEvents.id, cropImagePath: cctvEvents.cropImagePath });
    if (deleted.length === 0) return res.status(404).json({ error: 'Detection not found.' });

    const cropPaths = deleted
      .map((row) => String(row.cropImagePath ?? '').trim())
      .filter((path) => path.length > 0);
    await deleteCropObjects(cropPaths);

    res.json({ ok: true, id: eventId, deletedCropPaths: cropPaths });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Failed to delete the detection.');
    console.error('[CCTV Events API] Delete failed:', mapped.pgCode || mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

/** POST /api/cctv-events — ingest an externally produced detection (server-side integrations only). */
cctvEventsRouter.post('/', async (req: AuthRequest, res) => {
  try {
    const { cameraId, plate, confidence, timestamp, locationId, sourceCameraId } = req.body;

    const numericCameraId = Number(cameraId);
    if (!numericCameraId || !plate || typeof confidence !== 'number' || !locationId) {
      return res.status(400).json({
        error: 'Invalid event payload. Required: cameraId, plate, confidence, locationId.',
      });
    }

    const locationIds = managerLocationIds(req);
    if (!locationIds.includes(Number(locationId))) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const validation = validateIndianPlate(String(plate));
    const cameraRows = await db
      .select({ id: cameras.id, name: cameras.name, direction: cameras.direction, locationId: cameras.locationId })
      .from(cameras)
      .where(eq(cameras.id, numericCameraId))
      .limit(1);
    const camera = cameraRows[0];
    if (!camera) return res.status(404).json({ error: 'Camera not found.' });
    if (camera.locationId !== Number(locationId)) {
      return res.status(400).json({ error: 'Camera does not belong to the supplied location.' });
    }

    const direction = (camera.direction as 'entry' | 'exit' | 'both') || getCameraDirection(camera);
    const rawTimestamp = req.body.detectedAt ?? req.body.capturedAt ?? req.body.entryAt ?? timestamp;
    const eventTimestamp = rawTimestamp ? new Date(rawTimestamp) : new Date();
    const sourceEventId = `${camera.id}:${validation.normalized}:${eventTimestamp.getTime()}`;

    const inserted = await db
      .insert(cctvEvents)
      .values({
        sourceSystem: 'rtsp-anpr',
        sourceCameraId: sourceCameraId || String(camera.id),
        locationId: camera.locationId,
        sourceEventId,
        eventType: validation.valid ? 'plate_read' : 'mismatch_alert',
        eventTimestamp,
        detectedAt: eventTimestamp,
        confidence,
        plateText: validation.normalized,
        reviewStatus: validation.valid && confidence >= 0.85 ? 'confirmed' : 'pending',
        matchStatus: 'unmatched',
      })
      .onConflictDoNothing({ target: cctvEvents.sourceEventId })
      .returning();

    if (inserted.length === 0) {
      return res.status(200).json({ deduplicated: true, message: 'Duplicate event ignored.' });
    }

    res.status(201).json({
      event: inserted[0],
      plateValid: validation.valid,
      expectedEventType: resolveEventTypeForDirection(direction).eventType,
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to create CCTV event.');
    console.error('[CCTV Events API] Create event failed:', mapped.pgCode || mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});
