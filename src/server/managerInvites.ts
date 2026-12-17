import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { managerInvites, managerLocationAssignments, profiles } from '../db/schema.ts';

export interface AcceptedManagerInvite {
  locationId: number;
}

/**
 * Applies a pending manager invite for this email: promotes the profile to
 * parking_manager, links the assigned facility and marks the invite accepted.
 * Returns null when no pending invite exists (or when the table is not ready).
 */
export async function acceptPendingManagerInvite(
  profileId: number,
  email: string
): Promise<AcceptedManagerInvite | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  try {
    const rows = await db
      .select()
      .from(managerInvites)
      .where(
        and(eq(managerInvites.invitedEmail, normalized), eq(managerInvites.status, 'pending'))
      )
      .limit(1);

    if (rows.length === 0) return null;
    const invite = rows[0];

    await db
      .update(profiles)
      .set({ role: 'parking_manager', status: 'active', updatedAt: new Date() })
      .where(eq(profiles.id, profileId));

    await db
      .insert(managerLocationAssignments)
      .values({ managerProfileId: profileId, locationId: invite.assignedLocationId, active: true })
      .onConflictDoUpdate({
        target: [
          managerLocationAssignments.managerProfileId,
          managerLocationAssignments.locationId,
        ],
        set: { active: true },
      });

    await db
      .update(managerInvites)
      .set({ status: 'accepted', acceptedAt: new Date() })
      .where(eq(managerInvites.id, invite.id));

    return { locationId: invite.assignedLocationId };
  } catch (error) {
    console.error('[Slotix Auth] Applying manager invite failed:', error);
    return null;
  }
}
