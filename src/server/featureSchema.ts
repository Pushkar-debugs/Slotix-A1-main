import { sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';

/**
 * Phase 12 additive schema for parking operations, configuration and analytics.
 *
 * Every statement is idempotent (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT
 * EXISTS) and strictly additive: nothing is dropped, rewritten or backfilled
 * destructively. It runs once per server start after the core schema check.
 */
const DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS parking_categories (
     id SERIAL PRIMARY KEY,
     code TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     vehicle_type TEXT NOT NULL DEFAULT 'car',
     hourly_rate_cents INTEGER NOT NULL,
     capacity INTEGER NOT NULL DEFAULT 0,
     description TEXT DEFAULT '',
     is_active BOOLEAN NOT NULL DEFAULT TRUE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS parking_categories_active_idx ON parking_categories (is_active)`,
  `ALTER TABLE parking_slots ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES parking_categories(id) ON DELETE SET NULL`,
  `CREATE TABLE IF NOT EXISTS operating_hours (
     id SERIAL PRIMARY KEY,
     location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
     day_of_week INTEGER NOT NULL,
     open_time TEXT NOT NULL DEFAULT '00:00',
     close_time TEXT NOT NULL DEFAULT '23:59',
     is_closed BOOLEAN NOT NULL DEFAULT FALSE,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     CONSTRAINT operating_hours_day_check CHECK (day_of_week BETWEEN 0 AND 6)
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS operating_hours_location_day_idx ON operating_hours (location_id, day_of_week)`,
  `CREATE TABLE IF NOT EXISTS facility_closures (
     id SERIAL PRIMARY KEY,
     location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
     starts_at TIMESTAMPTZ NOT NULL,
     ends_at TIMESTAMPTZ NOT NULL,
     reason TEXT NOT NULL DEFAULT '',
     created_by_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS facility_closures_location_idx ON facility_closures (location_id, starts_at)`,
  `CREATE TABLE IF NOT EXISTS parking_extensions (
     id SERIAL PRIMARY KEY,
     session_id INTEGER NOT NULL REFERENCES parking_sessions(id) ON DELETE CASCADE,
     booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
     user_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
     location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
     additional_minutes INTEGER NOT NULL,
     status TEXT NOT NULL DEFAULT 'approved',
     previous_expected_exit_time TIMESTAMPTZ NOT NULL,
     new_expected_exit_time TIMESTAMPTZ NOT NULL,
     additional_charge_cents INTEGER NOT NULL DEFAULT 0,
     decision_reason TEXT NOT NULL DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS parking_extensions_session_idx ON parking_extensions (session_id)`,
  `CREATE INDEX IF NOT EXISTS parking_extensions_location_idx ON parking_extensions (location_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS feedback (
     id SERIAL PRIMARY KEY,
     booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
     session_id INTEGER REFERENCES parking_sessions(id) ON DELETE SET NULL,
     user_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
     location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
     rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
     comment TEXT DEFAULT '',
     admin_notes TEXT DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS feedback_location_idx ON feedback (location_id)`,
  `CREATE INDEX IF NOT EXISTS feedback_user_idx ON feedback (user_profile_id)`,
  // Phase 19: a customer may rate a facility without a completed session.
  `ALTER TABLE feedback ALTER COLUMN booking_id DROP NOT NULL`,
  `CREATE TABLE IF NOT EXISTS emergency_contacts (
     id SERIAL PRIMARY KEY,
     user_profile_id INTEGER NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
     contact_name TEXT NOT NULL,
     relationship TEXT NOT NULL DEFAULT 'Family',
     phone TEXT NOT NULL,
     alternate_phone TEXT DEFAULT '',
     notes TEXT DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE TABLE IF NOT EXISTS support_messages (
     id SERIAL PRIMARY KEY,
     report_id INTEGER NOT NULL REFERENCES support_reports(id) ON DELETE CASCADE,
     author_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
     author_role TEXT NOT NULL,
     body TEXT NOT NULL,
     is_internal BOOLEAN NOT NULL DEFAULT FALSE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS support_messages_report_idx ON support_messages (report_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS booking_disputes (
     id SERIAL PRIMARY KEY,
     dispute_ref TEXT NOT NULL UNIQUE,
     booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
     raised_by_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
     location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
     category TEXT NOT NULL DEFAULT 'charge_disagreement',
     description TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'open',
     resolution_notes TEXT DEFAULT '',
     resolved_by_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS booking_disputes_location_idx ON booking_disputes (location_id, status)`,
  `CREATE TABLE IF NOT EXISTS booking_modification_requests (
     id SERIAL PRIMARY KEY,
     booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
     user_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
     location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
     requested_start_time TIMESTAMPTZ NOT NULL,
     requested_end_time TIMESTAMPTZ NOT NULL,
     requested_slot_id INTEGER REFERENCES parking_slots(id) ON DELETE SET NULL,
     reason TEXT NOT NULL DEFAULT '',
     status TEXT NOT NULL DEFAULT 'pending',
     reviewed_by_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
     review_notes TEXT DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS booking_mod_requests_location_idx ON booking_modification_requests (location_id, status)`,
  `CREATE TABLE IF NOT EXISTS occupancy_verifications (
     id SERIAL PRIMARY KEY,
     session_id INTEGER REFERENCES parking_sessions(id) ON DELETE CASCADE,
     slot_id INTEGER NOT NULL REFERENCES parking_slots(id) ON DELETE CASCADE,
     location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
     observed_plate TEXT DEFAULT '',
     status TEXT NOT NULL DEFAULT 'mismatch',
     notes TEXT DEFAULT '',
     verified_by_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS occupancy_verifications_location_idx ON occupancy_verifications (location_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS slot_conflict_resolutions (
     id SERIAL PRIMARY KEY,
     slot_id INTEGER NOT NULL REFERENCES parking_slots(id) ON DELETE CASCADE,
     booking_id_a INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
     booking_id_b INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
     status TEXT NOT NULL DEFAULT 'resolved',
     resolution_notes TEXT NOT NULL,
     resolved_by_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     resolved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS slot_conflict_resolutions_slot_idx ON slot_conflict_resolutions (slot_id)`,
  `CREATE TABLE IF NOT EXISTS notifications (
     id SERIAL PRIMARY KEY,
     recipient_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
     category TEXT NOT NULL DEFAULT 'general',
     title TEXT NOT NULL,
     body TEXT NOT NULL DEFAULT '',
     entity_type TEXT DEFAULT '',
     entity_id TEXT DEFAULT '',
     is_read BOOLEAN NOT NULL DEFAULT FALSE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON notifications (recipient_profile_id, is_read)`,
  `CREATE TABLE IF NOT EXISTS backup_records (
     id SERIAL PRIMARY KEY,
     requested_by_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
     status TEXT NOT NULL DEFAULT 'running',
     file_name TEXT DEFAULT '',
     size_bytes INTEGER DEFAULT 0,
     error_message TEXT DEFAULT '',
     started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     completed_at TIMESTAMPTZ
   )`,
  // System-wide notification preferences live in the existing system_settings table.
  `INSERT INTO system_settings (key, value, category, description) VALUES
     ('notify_booking_enabled', 'true', 'notifications', 'Booking confirmation notifications'),
     ('notify_entry_enabled', 'true', 'notifications', 'Vehicle entry confirmation notifications'),
     ('notify_exit_enabled', 'true', 'notifications', 'Vehicle exit confirmation notifications'),
     ('notify_overstay_enabled', 'true', 'notifications', 'Overstay alerts and extension decisions'),
     ('notify_support_enabled', 'true', 'notifications', 'Support ticket reply notifications')
   ON CONFLICT (key) DO NOTHING`,

  // Phase 13 RTSP Camera & ANPR: Update cameras table for RTSP-based scanning.
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS rtsp_url TEXT`,
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`,
  `ALTER TABLE cameras ALTER COLUMN protocol SET DEFAULT 'RTSP'`,
  `ALTER TABLE cameras ALTER COLUMN status SET DEFAULT 'disabled'`,
  `ALTER TABLE cctv_events ALTER COLUMN source_system SET DEFAULT 'rtsp-anpr'`,
  `ALTER TABLE cctv_events ALTER COLUMN source_system TYPE TEXT`,

  // Phase 14 ANPR: camera entry/exit designation + evidence + session matching.
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'both'`,
  // Phase 15: camera sign-in for credential-protected RTSP servers.
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS username TEXT DEFAULT ''`,
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS password TEXT DEFAULT ''`,
  // Phase 16: demo traffic video source for ANPR testing.
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'rtsp'`,
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS video_path TEXT DEFAULT ''`,
  `ALTER TABLE cameras ADD COLUMN IF NOT EXISTS video_original_name TEXT DEFAULT ''`,
  `ALTER TABLE cctv_events ADD COLUMN IF NOT EXISTS vehicle_image_ref TEXT DEFAULT ''`,
  `ALTER TABLE cctv_events ADD COLUMN IF NOT EXISTS plate_image_ref TEXT DEFAULT ''`,
  `ALTER TABLE cctv_events ADD COLUMN IF NOT EXISTS match_status TEXT DEFAULT 'unmatched'`,
  `ALTER TABLE cctv_events ADD COLUMN IF NOT EXISTS session_id INTEGER REFERENCES parking_sessions(id) ON DELETE SET NULL`,
  // Phase 20: exact detection timestamp (UTC) + matched bay reference for time-lapse views.
  `ALTER TABLE cctv_events ADD COLUMN IF NOT EXISTS detected_at TIMESTAMPTZ`,
  `ALTER TABLE cctv_events ADD COLUMN IF NOT EXISTS bay_ref TEXT DEFAULT ''`,
  `UPDATE cctv_events SET detected_at = event_timestamp WHERE detected_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS cctv_events_detected_at_idx ON cctv_events (detected_at DESC)`,
  `CREATE INDEX IF NOT EXISTS cctv_events_location_time_idx ON cctv_events (location_id, event_timestamp DESC)`,
  `CREATE INDEX IF NOT EXISTS cctv_events_plate_idx ON cctv_events (plate_text)`,
  `CREATE INDEX IF NOT EXISTS cameras_location_enabled_idx ON cameras (location_id, enabled)`,

  // Phase 17: customer Help & Support form captures the reporter name, email and issue label.
  `ALTER TABLE support_reports ADD COLUMN IF NOT EXISTS contact_name TEXT DEFAULT ''`,
  `ALTER TABLE support_reports ADD COLUMN IF NOT EXISTS contact_email TEXT DEFAULT ''`,
  `ALTER TABLE support_reports ADD COLUMN IF NOT EXISTS issue_label TEXT DEFAULT ''`,

  // Phase 18: manual parking configuration (zone details) and manager email invites.
  // Older databases already hold a legacy manager_invites table (email/note only),
  // so CREATE TABLE IF NOT EXISTS is a no-op there. Bring that table up to the
  // current shape first; otherwise the index below fails and every later
  // statement is skipped (missing bookings.payment_method and more).
  `ALTER TABLE manager_invites ADD COLUMN IF NOT EXISTS invited_email TEXT`,
  `ALTER TABLE manager_invites ADD COLUMN IF NOT EXISTS assigned_location_id INTEGER`,
  `ALTER TABLE manager_invites ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'manager'`,
  `ALTER TABLE manager_invites ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending'`,
  `ALTER TABLE manager_invites ADD COLUMN IF NOT EXISTS created_by_profile_id INTEGER`,
  `ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS vehicle_types TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS hourly_rate_cents INTEGER NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS manager_invites (
     id SERIAL PRIMARY KEY,
     invited_email TEXT NOT NULL UNIQUE,
     assigned_location_id INTEGER NOT NULL REFERENCES parking_locations(id) ON DELETE CASCADE,
     role TEXT NOT NULL DEFAULT 'manager',
     status TEXT NOT NULL DEFAULT 'pending',
     created_by_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     accepted_at TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS manager_invites_status_idx ON manager_invites (status)`,

  // Phase 19: manual parking configuration - facility settings, zone capacity/state
  // and zone-scoped temporary closures.
  `CREATE TABLE IF NOT EXISTS parking_settings (
     id SERIAL PRIMARY KEY,
     location_id INTEGER NOT NULL UNIQUE REFERENCES parking_locations(id) ON DELETE CASCADE,
     contact_phone TEXT NOT NULL DEFAULT '',
     total_capacity INTEGER NOT NULL DEFAULT 0,
     base_hourly_rate_cents INTEGER NOT NULL DEFAULT 0,
     currency TEXT NOT NULL DEFAULT 'INR',
     grace_minutes INTEGER NOT NULL DEFAULT 10,
     overstay_penalty_cents INTEGER NOT NULL DEFAULT 0,
     advance_window_hours INTEGER NOT NULL DEFAULT 24,
     advance_window_unit TEXT NOT NULL DEFAULT 'hours',
     min_booking_minutes INTEGER NOT NULL DEFAULT 30,
     allow_walkin BOOLEAN NOT NULL DEFAULT TRUE,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  // Built-in UPI / QR Instant Pay merchant settings (legacy single row).
  `CREATE TABLE IF NOT EXISTS upi_payment_settings (
     id INTEGER PRIMARY KEY DEFAULT 1,
     merchant_upi_id TEXT NOT NULL DEFAULT 'hvjadhav19@okicici',
     qr_image_url TEXT NOT NULL DEFAULT '',
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  // Per-admin and per-facility UPI / QR overrides (scope_key = admin:<id> | location:<id>).
  `CREATE TABLE IF NOT EXISTS upi_payment_settings_scoped (
     scope_key TEXT PRIMARY KEY,
     owner_id INTEGER,
     merchant_upi_id TEXT NOT NULL DEFAULT '',
     qr_image_url TEXT NOT NULL DEFAULT '',
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `ALTER TABLE upi_payment_settings_scoped ADD COLUMN IF NOT EXISTS owner_id INTEGER`,
  // Pay Later settlement, recorded when a manager confirms payment at the facility.
  `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_method TEXT`,
  `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ`,
  `ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS capacity INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open'`,
  `ALTER TABLE facility_closures ADD COLUMN IF NOT EXISTS zone_id INTEGER REFERENCES parking_zones(id) ON DELETE CASCADE`,
  // Remote video scan queue for videos uploaded to Supabase Storage.
  `CREATE TABLE IF NOT EXISTS video_scan_jobs (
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
   )`,
  `CREATE INDEX IF NOT EXISTS video_scan_jobs_status_idx ON video_scan_jobs (status, created_at)`,
  `CREATE INDEX IF NOT EXISTS video_scan_jobs_location_idx ON video_scan_jobs (location_id)`,
  `CREATE INDEX IF NOT EXISTS video_scan_jobs_camera_idx ON video_scan_jobs (camera_id, created_at)`,
  // Existing deployments may predate these additive columns.
  `ALTER TABLE video_scan_jobs ADD COLUMN IF NOT EXISTS original_name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE video_scan_jobs ADD COLUMN IF NOT EXISTS summary_json TEXT NOT NULL DEFAULT '{}'`,
];

export interface FeatureSchemaReport {
  configured: boolean;
  applied: boolean;
  error?: string;
}

export async function ensureFeatureSchema(): Promise<FeatureSchemaReport> {
  if (!isDatabaseConfigured()) {
    return { configured: false, applied: false };
  }
  const failures: string[] = [];
  for (const statement of DDL) {
    try {
      await db.execute(sql.raw(statement));
    } catch (error) {
      // Keep going: one incompatible legacy table must never block the rest of
      // the additive schema, which would break unrelated pages at runtime.
      const message = error instanceof Error ? error.message : 'Unknown feature schema error';
      failures.push(message);
      console.error('[Slotix DB] Schema statement failed:', message);
    }
  }
  if (failures.length > 0) {
    return { configured: true, applied: false, error: failures.join(' | ') };
  }
  return { configured: true, applied: true };
}
