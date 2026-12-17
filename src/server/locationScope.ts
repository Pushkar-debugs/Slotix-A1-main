import { and, eq } from 'drizzle-orm';
import type { NextFunction, Response } from 'express';
import { db } from '../db/index.ts';
import { managerLocationAssignments, parkingLocations } from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';

/**
 * Resolves the facilities a request may operate on:
 * - a real admin session (not previewing another role) sees every facility;
 * - a parking manager sees only active assignments;
 * - anyone else sees nothing.
 */
export async function resolveAssignedLocationIds(req: AuthRequest): Promise<number[]> {
  if (!req.profile || !req.effectiveRole) return [];

  const allLocationIds = async (): Promise<number[]> => {
    const rows = await db.select({ id: parkingLocations.id }).from(parkingLocations);
    return rows.map((row) => row.id);
  };

  if (req.profile.role === 'super_admin' || req.effectiveRole === 'super_admin') {
    return allLocationIds();
  }

  const isManager = req.effectiveRole === 'parking_manager';
  const isAdmin = req.profile.role === 'admin' && req.effectiveRole === 'admin';
  if (!isManager && !isAdmin) return [];

  const rows = await db
    .select({ locationId: managerLocationAssignments.locationId })
    .from(managerLocationAssignments)
    .where(
      and(
        eq(managerLocationAssignments.managerProfileId, req.profile.id),
        eq(managerLocationAssignments.active, true)
      )
    );
  if (rows.length > 0) return rows.map((row) => row.locationId);

  // An unassigned admin keeps global access; an assigned admin stays scoped.
  if (isAdmin) return allLocationIds();
  return [];
}

/** Express middleware that attaches `req.assignedLocationIds`. */
export async function attachAssignedLocationScope(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!Array.isArray(req.assignedLocationIds)) {
      req.assignedLocationIds = await resolveAssignedLocationIds(req);
    }
    next();
  } catch (error) {
    next(error);
  }
}

export function isLocationAssigned(req: AuthRequest, locationId: number): boolean {
  return (req.assignedLocationIds || []).includes(locationId);
}
