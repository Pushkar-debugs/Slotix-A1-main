-- Remote video scan queue for uploaded ANPR videos.
-- The bucket is private: only the backend service role can read/write objects.

CREATE TABLE IF NOT EXISTS video_scan_jobs (
  id SERIAL PRIMARY KEY,
  location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
  camera_id INTEGER NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  direction TEXT NOT NULL DEFAULT 'IN' CHECK (direction IN ('IN', 'OUT')),
  original_name TEXT NOT NULL DEFAULT '',
  storage_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  error_message TEXT NOT NULL DEFAULT '',
  summary_json TEXT NOT NULL DEFAULT '{}',
  claimed_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS video_scan_jobs_status_idx ON video_scan_jobs (status, created_at);
CREATE INDEX IF NOT EXISTS video_scan_jobs_location_idx ON video_scan_jobs (location_id);
CREATE INDEX IF NOT EXISTS video_scan_jobs_camera_idx ON video_scan_jobs (camera_id, created_at);

-- Additive columns for deployments where video_scan_jobs already existed.
ALTER TABLE video_scan_jobs ADD COLUMN IF NOT EXISTS original_name TEXT NOT NULL DEFAULT '';
ALTER TABLE video_scan_jobs ADD COLUMN IF NOT EXISTS summary_json TEXT NOT NULL DEFAULT '{}';

ALTER TABLE video_scan_jobs ENABLE ROW LEVEL SECURITY;

-- No public/anon/authenticated policies: the Express backend uses the service
-- role / database owner connection and enforces location scoping itself.
REVOKE ALL ON TABLE video_scan_jobs FROM anon, authenticated;

-- Private Storage bucket for uploaded ANPR videos. Safe to run more than once.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'anpr-uploads',
  'anpr-uploads',
  FALSE,
  209715200,
  ARRAY['video/mp4', 'video/quicktime', 'video/x-matroska', 'video/x-msvideo', 'video/webm', 'video/mpeg', 'application/octet-stream']
)
ON CONFLICT (id) DO UPDATE SET public = FALSE;
