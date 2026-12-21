-- ==============================================================================
-- SLOTIX AI — 004 VEHICLE LOGBOOK CROPS (Supabase Storage)
--
-- NON-DESTRUCTIVE and idempotent. Safe to re-run.
-- Run in the Supabase SQL editor after 001, 002 and 003.
--
-- What this adds:
--   1. Nullable cctv_events.crop_image_path (Storage object path only, never base64).
--   2. Logbook pairing + crop indexes.
--   3. Private bucket "plate-crops" (JPEG/WebP, max 100 KB per object).
--   4. Storage SELECT policies for super_admin, admin and parking_manager.
--      Crop paths are "<location_id>/<camera_id>-<timestamp>.jpg", so a manager
--      can read only crops of assigned facilities.
--      Uploads and deletes use the server service-role key, which bypasses RLS.
--   5. Default logbook crop settings in system_settings.
-- ==============================================================================

BEGIN;

-- 1. Column: Storage object path of the compressed plate crop (empty = none).
ALTER TABLE public.cctv_events ADD COLUMN IF NOT EXISTS crop_image_path TEXT DEFAULT '';

-- 2. Indexes
CREATE INDEX IF NOT EXISTS cctv_events_logbook_pair_idx
  ON public.cctv_events (plate_text, location_id, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS cctv_events_crop_path_idx
  ON public.cctv_events (location_id, event_timestamp DESC)
  WHERE crop_image_path IS NOT NULL AND crop_image_path <> '';

-- 3. Helper functions (SECURITY DEFINER, fixed search_path)
CREATE OR REPLACE FUNCTION public.slotix_is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE uid = auth.uid()::text AND role = 'super_admin' AND status = 'active'
  )
$$;

-- First path segment is the facility id: e.g. "12/4-1730000000.jpg" -> 12.
CREATE OR REPLACE FUNCTION public.slotix_crop_path_location(object_name text)
RETURNS integer
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN object_name ~ '^[0-9]+/' THEN split_part(object_name, '/', 1)::integer
    ELSE NULL
  END
$$;

REVOKE ALL ON FUNCTION public.slotix_is_super_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.slotix_crop_path_location(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.slotix_is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.slotix_crop_path_location(text) TO authenticated;

-- 4. Default settings (Admin / Super Admin can change them in Settings & Profile)
INSERT INTO public.system_settings (key, value, category, description) VALUES
  ('logbook_crop_enabled', 'true', 'logbook', 'Save compressed plate crop images to the Vehicle Logbook'),
  ('logbook_crop_retention_days', '15', 'logbook', 'Days to keep plate crop images before cleanup')
ON CONFLICT (key) DO NOTHING;

-- 5. Private Storage bucket + read policies
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL OR to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'Supabase storage schema not found. Skipping bucket and policies.';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('plate-crops', 'plate-crops', false, 102400, ARRAY['image/jpeg', 'image/webp'])
  ON CONFLICT (id) DO NOTHING;

  EXECUTE 'DROP POLICY IF EXISTS slotix_plate_crops_select ON storage.objects';
  EXECUTE $p$
    CREATE POLICY slotix_plate_crops_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'plate-crops'
        AND (
          public.slotix_is_super_admin()
          OR public.slotix_is_admin()
          OR (
            public.slotix_is_manager()
            AND public.slotix_manages_location(
              public.slotix_crop_path_location(objects.name)
            )
          )
        )
      )
  $p$;
END $$;

COMMIT;
