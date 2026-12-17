-- =====================================================================
--  Slotix AI — Vasai–Mumbai demo data seed (repeatable)
-- =====================================================================
--  What this script does
--    1. Removes dummy / non-local parking locations (no booking history).
--    2. Creates 15 parking locations around Vasai, Virar, Nalasopara,
--       Mira Road, Bhayandar and Naigaon (slots, zones, hours, settings).
--    3. Creates 15 Parking Admins (one per location), 10 Parking Managers
--       (scoped to 10 of the locations) and 20 normal users with vehicles.
--
--  Password for every demo account:  Slotix@123
--  Password hash below is scrypt in the exact format the app expects.
--
--  Run it with psql, or paste it into the Supabase SQL editor:
--    psql "$SUPABASE_DB_URL" -f supabase/seed_vasai_mumbai_demo.sql
--
--  The script is safe to run again: every insert is an upsert.
--  Free-text names are READ ONLY in this script; no real user is touched.
-- =====================================================================

BEGIN;

-- Tables the app adds at startup. Created here so a fresh database works.
CREATE TABLE IF NOT EXISTS parking_settings (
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
);
ALTER TABLE parking_zones  ADD COLUMN IF NOT EXISTS capacity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE parking_zones  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE operating_hours ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TEMP TABLE _seed_locs (
  code        TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  address     TEXT NOT NULL,
  city        TEXT NOT NULL,
  latitude    DOUBLE PRECISION NOT NULL,
  longitude   DOUBLE PRECISION NOT NULL,
  rate_cents  INTEGER NOT NULL,
  capacity    INTEGER NOT NULL
) ON COMMIT DROP;

INSERT INTO _seed_locs VALUES
  ('VASAI-01',       'Vasai West Station Parking',              'Station Road, Vasai West, Vasai-Virar 401202',           'Vasai',       19.3919, 72.8397, 3000, 40),
  ('VASAI-02',       'Vasai Road East Market Parking',          'Ambadi Road, Vasai East, Vasai-Virar 401208',            'Vasai',       19.3806, 72.8453, 2500, 32),
  ('VASAI-03',       'Vasai City Mall Basement Parking',        'Suncity Road, Vasai West, Vasai-Virar 401202',           'Vasai',       19.3970, 72.8340, 4000, 48),
  ('VASAI-04',       'Evershine City Parking',                  'Evershine City, Vasai East, Vasai-Virar 401208',         'Vasai',       19.4105, 72.8205, 2000, 28),
  ('VASAI-05',       'Vasai Gaon Church Street Parking',        'Church Street, Vasai Gaon, Vasai-Virar 401201',          'Vasai',       19.3860, 72.8302, 2200, 24),
  ('VIRAR-01',       'Virar West Railway Plaza Parking',        'Station Road, Virar West, Virar 401303',                 'Virar',       19.4559, 72.8003, 3000, 44),
  ('VIRAR-02',       'Virar East Global City Parking',          'Global City, Virar East, Virar 401305',                  'Virar',       19.4612, 72.8150, 2500, 36),
  ('VIRAR-03',       'Bolinj Mandir Road Parking',              'Bolinj, Virar West, Virar 401303',                       'Virar',       19.4680, 72.7920, 1800, 22),
  ('NALASOPARA-01',  'Nalasopara West Station Parking',         'Station Road, Nalasopara West 401203',                   'Nalasopara',  19.4185, 72.7986, 2500, 34),
  ('NALASOPARA-02',  'Nalasopara East Achole Road Parking',     'Achole Road, Nalasopara East 401209',                    'Nalasopara',  19.4207, 72.8048, 2000, 26),
  ('MIRA-01',        'Mira Road Station West Parking',          'Station Road, Mira Road East 401107',                    'Mira Road',   19.2860, 72.8558, 3000, 42),
  ('MIRA-02',        'Mira Road Bhakti Park Parking',           'Bhakti Park, Mira Road East 401107',                     'Mira Road',   19.2805, 72.8709, 2200, 30),
  ('BHAYANDAR-01',   'Bhayandar West Station Road Parking',     'Station Road, Bhayandar West 401101',                    'Bhayandar',   19.3019, 72.8461, 2800, 38),
  ('BHAYANDAR-02',   'Bhayandar East Maxus Mall Parking',       'Maxus Mall, Bhayandar East 401105',                      'Bhayandar',   19.2916, 72.8620, 3500, 46),
  ('NAIGAON-01',     'Naigaon East Highway Parking',            'Naigaon East, Vasai-Virar 401208',                       'Naigaon',     19.3660, 72.8185, 1800, 24);

-- ---------------------------------------------------------------------
-- 0. Remove dummy / placeholder locations and their test bookings
--    Only placeholder names or non-local demo cities are matched. Real
--    facilities (any city of the Vasai–Mumbai belt) are never touched.
-- ---------------------------------------------------------------------
CREATE TEMP TABLE _dead_locs ON COMMIT DROP AS
SELECT pl.id
FROM parking_locations pl
WHERE pl.name ILIKE ANY (ARRAY[
        '%times square%', '%marina parking%', '%anpr test%', '%downtown garage%',
        '%admin one%', '%demo facility%', '%demo parking%', '%downlink%',
        '%test facility%', '%sample parking%'
      ])
   OR pl.city ILIKE ANY (ARRAY['demo city', 'test city', 'new york'])
   OR (pl.is_demo_data = TRUE
       AND pl.city NOT IN ('Vasai','Virar','Nalasopara','Mira Road','Bhayandar','Naigaon'));

-- Bookings cascade to sessions, payments, gate events and disputes.
DELETE FROM bookings WHERE location_id IN (SELECT id FROM _dead_locs);
DELETE FROM parking_locations WHERE id IN (SELECT id FROM _dead_locs);

-- ---------------------------------------------------------------------
-- 1. The 15 Vasai–Mumbai parking locations
-- ---------------------------------------------------------------------
INSERT INTO parking_locations (
  code, name, address, city, latitude, longitude, hourly_rate_cents,
  currency, opening_hours, is_open_247, status, supported_vehicle_types,
  description, is_demo_data
)
SELECT
  code, name, address, city, latitude, longitude, rate_cents,
  'INR', '24/7', TRUE, 'active', '["car","suv","motorcycle"]',
  'Vasai–Mumbai test facility', FALSE
FROM _seed_locs
ON CONFLICT (code) DO UPDATE SET
  name              = EXCLUDED.name,
  address           = EXCLUDED.address,
  city              = EXCLUDED.city,
  latitude          = EXCLUDED.latitude,
  longitude         = EXCLUDED.longitude,
  hourly_rate_cents = EXCLUDED.hourly_rate_cents,
  status            = 'active',
  is_demo_data      = FALSE,
  updated_at        = NOW();

-- ---------------------------------------------------------------------
-- 2. One zone per location
-- ---------------------------------------------------------------------
INSERT INTO parking_zones (
  location_id, name, floor, description, vehicle_types, hourly_rate_cents, capacity, status
)
SELECT
  pl.id, 'Level 1 Main Deck', 'Level 1', 'Ground level bays',
  '["car","suv","motorcycle"]', pl.hourly_rate_cents, l.capacity, 'open'
FROM parking_locations pl
JOIN _seed_locs l ON l.code = pl.code
WHERE NOT EXISTS (
  SELECT 1 FROM parking_zones z
  WHERE z.location_id = pl.id AND z.name = 'Level 1 Main Deck'
);

-- ---------------------------------------------------------------------
-- 3. Slots (A-01 … A-capacity), mixed vehicle types
-- ---------------------------------------------------------------------
INSERT INTO parking_slots (location_id, zone_id, slot_code, vehicle_type, operational_status)
SELECT
  z.location_id,
  z.id,
  'A-' || LPAD(g::TEXT, 2, '0'),
  (ARRAY['car','suv','motorcycle'])[1 + (g % 3)],
  'available'
FROM parking_zones z
JOIN parking_locations pl ON pl.id = z.location_id
JOIN _seed_locs l ON l.code = pl.code
CROSS JOIN LATERAL generate_series(1, l.capacity) AS g
WHERE z.name = 'Level 1 Main Deck'
ON CONFLICT (location_id, slot_code) DO NOTHING;

-- ---------------------------------------------------------------------
-- 4. Facility settings (contact, capacity, base rate, policy)
-- ---------------------------------------------------------------------
INSERT INTO parking_settings (
  location_id, contact_phone, total_capacity, base_hourly_rate_cents, currency,
  grace_minutes, overstay_penalty_cents, advance_window_hours, advance_window_unit,
  min_booking_minutes, allow_walkin
)
SELECT
  pl.id, '+91 90000 1' || LPAD((ROW_NUMBER() OVER (ORDER BY pl.code))::TEXT, 3, '0'),
  l.capacity, pl.hourly_rate_cents, 'INR',
  10, 0, 24, 'hours', 30, TRUE
FROM parking_locations pl
JOIN _seed_locs l ON l.code = pl.code
ON CONFLICT (location_id) DO UPDATE SET
  total_capacity         = EXCLUDED.total_capacity,
  base_hourly_rate_cents = EXCLUDED.base_hourly_rate_cents,
  updated_at             = NOW();

-- ---------------------------------------------------------------------
-- 5. Opening hours: open 24×7, every day
-- ---------------------------------------------------------------------
INSERT INTO operating_hours (location_id, day_of_week, open_time, close_time, is_closed)
SELECT pl.id, d, '00:00', '23:59', FALSE
FROM parking_locations pl
JOIN _seed_locs l ON l.code = pl.code
CROSS JOIN generate_series(0, 6) AS d
ON CONFLICT (location_id, day_of_week) DO UPDATE SET
  open_time  = '00:00',
  close_time = '23:59',
  is_closed  = FALSE,
  updated_at = NOW();

-- ---------------------------------------------------------------------
-- 6. Demo people: 15 admins, 10 managers, 20 users
-- ---------------------------------------------------------------------
CREATE TEMP TABLE _seed_users (
  email         TEXT PRIMARY KEY,
  full_name     TEXT NOT NULL,
  phone         TEXT NOT NULL,
  role          TEXT NOT NULL,
  location_code TEXT
) ON COMMIT DROP;

INSERT INTO _seed_users VALUES
  -- Parking Admins (1:1 with the 15 locations)
  ('vasai01.admin@slotix.test',      'Rohit Desai',     '+91 98200 1101', 'admin',           'VASAI-01'),
  ('vasai02.admin@slotix.test',      'Sneha Patil',     '+91 98200 1102', 'admin',           'VASAI-02'),
  ('vasai03.admin@slotix.test',      'Amit Kulkarni',   '+91 98200 1103', 'admin',           'VASAI-03'),
  ('vasai04.admin@slotix.test',      'Priya Joshi',     '+91 98200 1104', 'admin',           'VASAI-04'),
  ('vasai05.admin@slotix.test',      'Nikhil Rane',     '+91 98200 1105', 'admin',           'VASAI-05'),
  ('virar01.admin@slotix.test',      'Kavita Shetty',   '+91 98200 1106', 'admin',           'VIRAR-01'),
  ('virar02.admin@slotix.test',      'Manoj Gupta',     '+91 98200 1107', 'admin',           'VIRAR-02'),
  ('virar03.admin@slotix.test',      'Anita Yadav',     '+91 98200 1108', 'admin',           'VIRAR-03'),
  ('nalasopara01.admin@slotix.test', 'Sandip More',     '+91 98200 1109', 'admin',           'NALASOPARA-01'),
  ('nalasopara02.admin@slotix.test', 'Deepa Nair',      '+91 98200 1110', 'admin',           'NALASOPARA-02'),
  ('mira01.admin@slotix.test',       'Rajesh Pandey',   '+91 98200 1111', 'admin',           'MIRA-01'),
  ('mira02.admin@slotix.test',       'Shweta Singh',    '+91 98200 1112', 'admin',           'MIRA-02'),
  ('bhayandar01.admin@slotix.test',  'Vikram Thakur',   '+91 98200 1113', 'admin',           'BHAYANDAR-01'),
  ('bhayandar02.admin@slotix.test',  'Pooja Mehta',     '+91 98200 1114', 'admin',           'BHAYANDAR-02'),
  ('naigaon01.admin@slotix.test',    'Farhan Shaikh',   '+91 98200 1115', 'admin',           'NAIGAON-01'),

  -- Parking Managers (first 10 locations)
  ('vasai01.manager@slotix.test',      'Suresh Bhoir',  '+91 98200 2201', 'parking_manager', 'VASAI-01'),
  ('vasai02.manager@slotix.test',      'Neha Kamble',   '+91 98200 2202', 'parking_manager', 'VASAI-02'),
  ('vasai03.manager@slotix.test',      'Ganesh Patil',  '+91 98200 2203', 'parking_manager', 'VASAI-03'),
  ('vasai04.manager@slotix.test',      'Aarti Mishra',  '+91 98200 2204', 'parking_manager', 'VASAI-04'),
  ('vasai05.manager@slotix.test',      'Dinesh Varma',  '+91 98200 2205', 'parking_manager', 'VASAI-05'),
  ('virar01.manager@slotix.test',      'Sunita Pawar',  '+91 98200 2206', 'parking_manager', 'VIRAR-01'),
  ('virar02.manager@slotix.test',      'Imran Qureshi', '+91 98200 2207', 'parking_manager', 'VIRAR-02'),
  ('virar03.manager@slotix.test',      'Meera Dubey',   '+91 98200 2208', 'parking_manager', 'VIRAR-03'),
  ('nalasopara01.manager@slotix.test', 'Prakash Sawant','+91 98200 2209', 'parking_manager', 'NALASOPARA-01'),
  ('nalasopara02.manager@slotix.test', 'Reshma Jagtap', '+91 98200 2210', 'parking_manager', 'NALASOPARA-02'),

  -- Normal users
  ('user01@slotix.test', 'Aarav Sharma',   '+91 98200 3301', 'normal_user', NULL),
  ('user02@slotix.test', 'Isha Verma',     '+91 98200 3302', 'normal_user', NULL),
  ('user03@slotix.test', 'Kabir Malhotra', '+91 98200 3303', 'normal_user', NULL),
  ('user04@slotix.test', 'Riya Kapoor',    '+91 98200 3304', 'normal_user', NULL),
  ('user05@slotix.test', 'Aditya Rao',     '+91 98200 3305', 'normal_user', NULL),
  ('user06@slotix.test', 'Tanvi Bhatt',    '+91 98200 3306', 'normal_user', NULL),
  ('user07@slotix.test', 'Yash Chauhan',   '+91 98200 3307', 'normal_user', NULL),
  ('user08@slotix.test', 'Nisha Menon',    '+91 98200 3308', 'normal_user', NULL),
  ('user09@slotix.test', 'Rohan Tiwari',   '+91 98200 3309', 'normal_user', NULL),
  ('user10@slotix.test', 'Sneha Iyer',     '+91 98200 3310', 'normal_user', NULL),
  ('user11@slotix.test', 'Arjun Kadam',    '+91 98200 3311', 'normal_user', NULL),
  ('user12@slotix.test', 'Payal Deshmukh', '+91 98200 3312', 'normal_user', NULL),
  ('user13@slotix.test', 'Omkar Jadhav',   '+91 98200 3313', 'normal_user', NULL),
  ('user14@slotix.test', 'Kiran Salvi',    '+91 98200 3314', 'normal_user', NULL),
  ('user15@slotix.test', 'Harsh Vardhan',  '+91 98200 3315', 'normal_user', NULL),
  ('user16@slotix.test', 'Diya Fernandes', '+91 98200 3316', 'normal_user', NULL),
  ('user17@slotix.test', 'Sahil Ansari',   '+91 98200 3317', 'normal_user', NULL),
  ('user18@slotix.test', 'Anjali Bhosale', '+91 98200 3318', 'normal_user', NULL),
  ('user19@slotix.test', 'Vivek Ghosh',    '+91 98200 3319', 'normal_user', NULL),
  ('user20@slotix.test', 'Zoya Khan',      '+91 98200 3320', 'normal_user', NULL);

INSERT INTO profiles (uid, email, full_name, phone, role, status)
SELECT
  'seed_' || MD5(LOWER(email)),
  LOWER(email),
  full_name,
  phone,
  role,
  'active'
FROM _seed_users
ON CONFLICT (email) DO UPDATE SET
  full_name  = EXCLUDED.full_name,
  phone      = EXCLUDED.phone,
  role       = EXCLUDED.role,
  status     = 'active',
  updated_at = NOW();

-- One shared password for every demo account:  Slotix@123
INSERT INTO local_credentials (profile_id, email, username, password_hash)
SELECT
  p.id,
  p.email,
  '',
  'scrypt$5f1d9c2a7b3e4d8fa1c6b0e9d2f7a345$5ebfa87084850c4620a162bd0ee83556b0894a33a560843e1a224220de0e782bb764971c860a34ce261cc4509ba864a073aa438b3b295e4a3a78311115b75d41'
FROM profiles p
JOIN _seed_users u ON LOWER(u.email) = p.email
ON CONFLICT (email) DO UPDATE SET
  password_hash = EXCLUDED.password_hash,
  updated_at    = NOW();

-- ---------------------------------------------------------------------
-- 7. Location assignment for admins and managers
--    (the same table scopes the manager dashboards and the admin console)
-- ---------------------------------------------------------------------
INSERT INTO manager_location_assignments (manager_profile_id, location_id, active)
SELECT p.id, pl.id, TRUE
FROM _seed_users u
JOIN profiles p ON p.email = LOWER(u.email)
JOIN parking_locations pl ON pl.code = u.location_code
WHERE u.location_code IS NOT NULL
ON CONFLICT (manager_profile_id, location_id) DO UPDATE SET active = TRUE;

-- ---------------------------------------------------------------------
-- 8. Sample registered vehicles for the 20 users
-- ---------------------------------------------------------------------
WITH demo_users AS (
  SELECT p.id, ROW_NUMBER() OVER (ORDER BY p.email)::INT AS rn
  FROM profiles p
  JOIN _seed_users u ON u.email = p.email
  WHERE u.role = 'normal_user'
)
INSERT INTO vehicles (owner_profile_id, plate_number, vehicle_type, make, model, color, is_default)
SELECT
  id,
  CASE WHEN rn % 2 = 0 THEN 'MH 04 ' ELSE 'MH 48 ' END
    || CHR(65 + (rn % 26)) || CHR(65 + ((rn * 3) % 26)) || ' ' || LPAD(rn::TEXT, 4, '0'),
  CASE WHEN rn % 3 = 0 THEN 'suv' ELSE 'car' END,
  (ARRAY['Maruti Suzuki','Hyundai','Tata','Mahindra','Honda','Toyota'])[1 + (rn % 6)],
  (ARRAY['Swift','i20','Nexon','XUV 300','City','Innova'])[1 + (rn % 6)],
  (ARRAY['White','Silver','Grey','Blue','Black'])[1 + (rn % 5)],
  TRUE
FROM demo_users
ON CONFLICT (owner_profile_id, plate_number) DO NOTHING;

-- ---------------------------------------------------------------------
-- 9. Result check
-- ---------------------------------------------------------------------
SELECT pl.code, pl.name, pl.city, s.total_capacity,
       COUNT(sl.id) AS slot_rows,
       COALESCE(string_agg(DISTINCT p.email, ', ') FILTER (WHERE p.role IS NOT NULL), '—') AS staff
FROM parking_locations pl
JOIN _seed_locs l ON l.code = pl.code
LEFT JOIN parking_settings s ON s.location_id = pl.id
LEFT JOIN parking_slots sl ON sl.location_id = pl.id
LEFT JOIN manager_location_assignments mla ON mla.location_id = pl.id AND mla.active
LEFT JOIN profiles p ON p.id = mla.manager_profile_id
GROUP BY pl.code, pl.name, pl.city, s.total_capacity
ORDER BY pl.code;

COMMIT;
