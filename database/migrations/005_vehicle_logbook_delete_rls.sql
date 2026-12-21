-- ==============================================================================
-- SLOTIX AI — 005 VEHICLE LOGBOOK DELETE & MULTI-TENANT RLS
--
-- NON-DESTRUCTIVE and idempotent. Safe to re-run.
-- Run in the Supabase SQL editor after 001, 002, 003 and 004.
--
-- What this enforces:
--   1. Strict per-facility multi-tenant isolation for BOTH `admin` and
--      `parking_manager` via active `manager_location_assignments` rows.
--      Admin A can never read or delete Admin B's logbook rows or crops.
--      Only `super_admin` retains global cross-facility access.
--   2. `parking_manager` has READ-ONLY access to logs and crops for assigned
--      facilities (`FOR SELECT`), and is strictly blocked from deleting any rows
--      or crop objects (`FOR DELETE` uses `slotix_can_delete_logbook_location`).
--   3. Matching `FOR DELETE` RLS policy on `public.cctv_events`.
--   4. Matching `FOR SELECT` and `FOR DELETE` RLS policies on `storage.objects`
--      for the private `plate-crops` bucket, keyed by the leading `<location_id>/`
--      path segment so table DELETE and Storage DELETE permissions match 1:1.
-- ==============================================================================

BEGIN;

-- Ensure helper functions exist even if 005 is applied independently after 003/004.
CREATE OR REPLACE FUNCTION public.slotix_is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE uid = auth.uid()::text AND role = 'super_admin' AND status = 'active'
  )
$$;

CREATE OR REPLACE FUNCTION public.slotix_crop_path_location(object_name text)
RETURNS integer
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN object_name ~ '^[0-9]+/' THEN split_part(object_name, '/', 1)::integer
    ELSE NULL
  END
$$;

-- Strict multi-tenant facility access for logbook rows & private crop objects:
--   - `super_admin`: global access across every facility.
--   - `admin` with active `manager_location_assignments`: strictly scoped to those
--     assigned `location_id` rows (Admin A cannot read/delete Admin B's logs).
--   - unassigned `admin` (zero active assignments): global admin access matching
--     `attachLocationScope` in src/middleware/auth.ts so owner admins aren't locked out.
--   - `parking_manager`: strictly scoped to active `manager_location_assignments`.
CREATE OR REPLACE FUNCTION public.slotix_can_access_logbook_location(target_location_id integer)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    target_location_id IS NOT NULL
    AND (
      public.slotix_is_super_admin()
      OR EXISTS (
        SELECT 1
        FROM public.manager_location_assignments mla
        JOIN public.profiles p ON p.id = mla.manager_profile_id
        WHERE p.uid = auth.uid()::text
          AND p.role IN ('admin', 'parking_manager')
          AND p.status = 'active'
          AND mla.location_id = target_location_id
          AND mla.active = true
      )
      OR EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.uid = auth.uid()::text
          AND p.role = 'admin'
          AND p.status = 'active'
          AND NOT EXISTS (
            SELECT 1
            FROM public.manager_location_assignments mla_any
            WHERE mla_any.manager_profile_id = p.id
              AND mla_any.active = true
          )
      )
    )
$$;

REVOKE ALL ON FUNCTION public.slotix_is_super_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.slotix_crop_path_location(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.slotix_can_access_logbook_location(integer) FROM PUBLIC;

-- Strict DELETE-only multi-tenant guard: ONLY `super_admin` or authorized `admin`.
-- Always returns FALSE for `parking_manager` and `normal_user`.
CREATE OR REPLACE FUNCTION public.slotix_can_delete_logbook_location(target_location_id integer)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    target_location_id IS NOT NULL
    AND (
      public.slotix_is_super_admin()
      OR EXISTS (
        SELECT 1
        FROM public.manager_location_assignments mla
        JOIN public.profiles p ON p.id = mla.manager_profile_id
        WHERE p.uid = auth.uid()::text
          AND p.role = 'admin'
          AND p.status = 'active'
          AND mla.location_id = target_location_id
          AND mla.active = true
      )
      OR EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.uid = auth.uid()::text
          AND p.role = 'admin'
          AND p.status = 'active'
          AND NOT EXISTS (
            SELECT 1
            FROM public.manager_location_assignments mla_any
            WHERE mla_any.manager_profile_id = p.id
              AND mla_any.active = true
          )
      )
    )
$$;

REVOKE ALL ON FUNCTION public.slotix_can_delete_logbook_location(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.slotix_is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.slotix_crop_path_location(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.slotix_can_access_logbook_location(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.slotix_can_delete_logbook_location(integer) TO authenticated;

-- 1. public.cctv_events SELECT & DELETE policies
ALTER TABLE public.cctv_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS slotix_cctv_events_access ON public.cctv_events;
CREATE POLICY slotix_cctv_events_access ON public.cctv_events
  FOR SELECT TO authenticated
  USING (public.slotix_can_access_logbook_location(location_id));

DROP POLICY IF EXISTS slotix_cctv_events_delete ON public.cctv_events;
CREATE POLICY slotix_cctv_events_delete ON public.cctv_events
  FOR DELETE TO authenticated
  USING (public.slotix_can_delete_logbook_location(location_id));

-- 2. Private `plate-crops` Storage bucket SELECT & DELETE policies
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'Supabase storage.objects not found. Skipping Storage policies.';
    RETURN;
  END IF;

  DROP POLICY IF EXISTS slotix_plate_crops_select ON storage.objects;
  CREATE POLICY slotix_plate_crops_select ON storage.objects
    FOR SELECT TO authenticated
    USING (
      bucket_id = 'plate-crops'
      AND public.slotix_can_access_logbook_location(
        public.slotix_crop_path_location(name)
      )
    );

  DROP POLICY IF EXISTS slotix_plate_crops_delete ON storage.objects;
  CREATE POLICY slotix_plate_crops_delete ON storage.objects
    FOR DELETE TO authenticated
    USING (
      bucket_id = 'plate-crops'
      AND public.slotix_can_delete_logbook_location(
        public.slotix_crop_path_location(name)
      )
    );
END $$;

COMMIT;
