-- ==============================================================================
-- SLOTIX AI — 006 OCR REVIEW AUDIT & TECHNICIAN PLATE CORRECTION
--
-- NON-DESTRUCTIVE and idempotent. Safe to re-run.
-- Run in the Supabase SQL editor after 001, 002, 003, 004 and 005.
--
-- What this adds:
--   1. Nullable OCR review / immutable audit columns on public.cctv_events.
--      `original_plate_number` keeps the raw AI OCR read from the first manual
--      correction and is protected by a trigger so it can never be overwritten.
--   2. A scoped FOR UPDATE RLS policy for `cctv_events` that reuses
--      `public.slotix_can_access_logbook_location(location_id)`:
--        - super_admin: global
--        - admin: assigned facilities only (or global when unassigned)
--        - parking_manager: assigned facilities only
--        - normal_user: no access
--   3. Delete lockdown from 005 is NOT modified: `parking_manager` stays blocked
--      from deleting rows (`slotix_can_delete_logbook_location` only allows
--      admin / super_admin).
-- ==============================================================================

BEGIN;

-- 1. Audit / review columns (never drops or overwrites existing data)
ALTER TABLE public.cctv_events
  ADD COLUMN IF NOT EXISTS original_plate_number TEXT;
ALTER TABLE public.cctv_events
  ADD COLUMN IF NOT EXISTS ocr_review_status TEXT DEFAULT 'unreviewed';
ALTER TABLE public.cctv_events
  ADD COLUMN IF NOT EXISTS plate_corrected_by INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.cctv_events
  ADD COLUMN IF NOT EXISTS plate_corrected_by_name TEXT DEFAULT '';
ALTER TABLE public.cctv_events
  ADD COLUMN IF NOT EXISTS plate_corrected_at TIMESTAMPTZ;
ALTER TABLE public.cctv_events
  ADD COLUMN IF NOT EXISTS plate_correction_note TEXT DEFAULT '';

UPDATE public.cctv_events
SET ocr_review_status = 'unreviewed'
WHERE ocr_review_status IS NULL;

CREATE INDEX IF NOT EXISTS cctv_events_ocr_review_idx
  ON public.cctv_events (location_id, ocr_review_status);

-- 2. Immutable original AI read: once set, it can never change.
CREATE OR REPLACE FUNCTION public.slotix_cctv_preserve_original_plate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.original_plate_number IS NOT NULL
     AND NEW.original_plate_number IS DISTINCT FROM OLD.original_plate_number THEN
    NEW.original_plate_number := OLD.original_plate_number;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS slotix_cctv_preserve_original_plate ON public.cctv_events;
CREATE TRIGGER slotix_cctv_preserve_original_plate
  BEFORE UPDATE ON public.cctv_events
  FOR EACH ROW
  EXECUTE FUNCTION public.slotix_cctv_preserve_original_plate();

-- 3. Re-declare the shared scoped access helper so this migration is safe standalone.
CREATE OR REPLACE FUNCTION public.slotix_is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE uid = auth.uid()::text AND role = 'super_admin' AND status = 'active'
  )
$$;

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

REVOKE ALL ON FUNCTION public.slotix_cctv_preserve_original_plate() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.slotix_is_super_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.slotix_can_access_logbook_location(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.slotix_is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.slotix_can_access_logbook_location(integer) TO authenticated;

-- 4. Scoped UPDATE policy for OCR plate correction / verification.
--    INSERT and DELETE policies are untouched; DELETE stays admin / super_admin only.
ALTER TABLE public.cctv_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS slotix_cctv_events_update ON public.cctv_events;
CREATE POLICY slotix_cctv_events_update ON public.cctv_events
  FOR UPDATE TO authenticated
  USING (public.slotix_can_access_logbook_location(location_id))
  WITH CHECK (public.slotix_can_access_logbook_location(location_id));

-- Note: `slotix_cctv_events_delete` and `slotix_plate_crops_delete` from 005 are
-- intentionally left unchanged so parking_manager remains blocked from deletes.

COMMIT;
