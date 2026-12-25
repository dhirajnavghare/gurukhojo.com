-- ============================================================================
-- GuruKhojo — Production-Safe One-Time Reference Data Seed (MySQL 8.0 / MariaDB)
-- Tracked via `schema_seeds` so it runs ONCE per database (deleted rows stay deleted).
-- Also guarded by UNIQUE keys and WHERE NOT EXISTS so manually created entries
-- with different UUIDs are never duplicated on initial run.
-- Contains ONLY geographic & subject taxonomy reference data — NO fake users/tutors.
-- ============================================================================

SET NAMES utf8mb4;

-- Cities (created_by = NULL for system-seeded entries; deduplicated by (name, state))
INSERT IGNORE INTO cities (id, name, state, is_active, created_by) VALUES
  ('01940000-0000-7000-8001-000000000001', 'Nagpur', 'Maharashtra', 1, NULL),
  ('01940000-0000-7000-8001-000000000002', 'Amravati', 'Maharashtra', 1, NULL),
  ('01940000-0000-7000-8001-000000000003', 'Pune', 'Maharashtra', 0, NULL);

-- Areas (resolve city_id by name/state so pre-existing manual city UUIDs work cleanly)
INSERT IGNORE INTO areas (id, city_id, name, pincode, latitude, longitude, is_active, created_by)
SELECT '01940000-0000-7000-8002-000000000001', c.id, 'Dharampeth', '440010', 21.1404000, 79.0609000, 1, NULL
FROM cities c WHERE c.name = 'Nagpur' AND c.state = 'Maharashtra' LIMIT 1;

INSERT IGNORE INTO areas (id, city_id, name, pincode, latitude, longitude, is_active, created_by)
SELECT '01940000-0000-7000-8002-000000000002', c.id, 'Ramdaspeth', '440010', 21.1355000, 79.0762000, 1, NULL
FROM cities c WHERE c.name = 'Nagpur' AND c.state = 'Maharashtra' LIMIT 1;

INSERT IGNORE INTO areas (id, city_id, name, pincode, latitude, longitude, is_active, created_by)
SELECT '01940000-0000-7000-8002-000000000003', c.id, 'Sitabuldi', '440012', 21.1430000, 79.0821000, 1, NULL
FROM cities c WHERE c.name = 'Nagpur' AND c.state = 'Maharashtra' LIMIT 1;

INSERT IGNORE INTO areas (id, city_id, name, pincode, latitude, longitude, is_active, created_by)
SELECT '01940000-0000-7000-8002-000000000004', c.id, 'Manish Nagar', '440015', 21.0910000, 79.0622000, 1, NULL
FROM cities c WHERE c.name = 'Nagpur' AND c.state = 'Maharashtra' LIMIT 1;

INSERT IGNORE INTO areas (id, city_id, name, pincode, latitude, longitude, is_active, created_by)
SELECT '01940000-0000-7000-8002-000000000005', c.id, 'Trimurti Nagar', '440022', 21.1145000, 79.0372000, 1, NULL
FROM cities c WHERE c.name = 'Nagpur' AND c.state = 'Maharashtra' LIMIT 1;

INSERT IGNORE INTO areas (id, city_id, name, pincode, latitude, longitude, is_active, created_by)
SELECT '01940000-0000-7000-8002-000000000006', c.id, 'Camp Road', '444602', 20.9374000, 77.7796000, 1, NULL
FROM cities c WHERE c.name = 'Amravati' AND c.state = 'Maharashtra' LIMIT 1;

INSERT IGNORE INTO areas (id, city_id, name, pincode, latitude, longitude, is_active, created_by)
SELECT '01940000-0000-7000-8002-000000000007', c.id, 'Rajapeth', '444605', 20.9163000, 77.7523000, 1, NULL
FROM cities c WHERE c.name = 'Amravati' AND c.state = 'Maharashtra' LIMIT 1;

-- 4-tier Subject Hierarchy (deduplicated by natural hierarchy names + id)
INSERT IGNORE INTO subject_categories (id, name) VALUES
  ('01940000-0000-7000-8003-000000000001', 'School'),
  ('01940000-0000-7000-8003-000000000002', 'Competitive Exams'),
  ('01940000-0000-7000-8003-000000000003', 'Skills');

INSERT INTO boards (id, category_id, name)
SELECT '01940000-0000-7000-8004-000000000001', c.id, 'CBSE'
FROM subject_categories c
WHERE c.name = 'School' AND c.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM boards b
    WHERE b.id = '01940000-0000-7000-8004-000000000001'
       OR (b.category_id = c.id AND b.name = 'CBSE' AND b.deleted_at IS NULL)
  );

INSERT INTO boards (id, category_id, name)
SELECT '01940000-0000-7000-8004-000000000002', c.id, 'State Board'
FROM subject_categories c
WHERE c.name = 'School' AND c.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM boards b
    WHERE b.id = '01940000-0000-7000-8004-000000000002'
       OR (b.category_id = c.id AND b.name = 'State Board' AND b.deleted_at IS NULL)
  );

INSERT INTO boards (id, category_id, name)
SELECT '01940000-0000-7000-8004-000000000003', c.id, 'JEE / NEET'
FROM subject_categories c
WHERE c.name = 'Competitive Exams' AND c.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM boards b
    WHERE b.id = '01940000-0000-7000-8004-000000000003'
       OR (b.category_id = c.id AND b.name = 'JEE / NEET' AND b.deleted_at IS NULL)
  );

INSERT INTO levels (id, board_id, name, sort_order)
SELECT '01940000-0000-7000-8005-000000000001', b.id, 'Class 9–10', 2
FROM boards b
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'School' AND b.name = 'CBSE' AND c.deleted_at IS NULL AND b.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM levels l
    WHERE l.id = '01940000-0000-7000-8005-000000000001'
       OR (l.board_id = b.id AND l.name = 'Class 9–10' AND l.deleted_at IS NULL)
  );

INSERT INTO levels (id, board_id, name, sort_order)
SELECT '01940000-0000-7000-8005-000000000002', b.id, 'Class 11–12', 3
FROM boards b
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'School' AND b.name = 'CBSE' AND c.deleted_at IS NULL AND b.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM levels l
    WHERE l.id = '01940000-0000-7000-8005-000000000002'
       OR (l.board_id = b.id AND l.name = 'Class 11–12' AND l.deleted_at IS NULL)
  );

INSERT INTO levels (id, board_id, name, sort_order)
SELECT '01940000-0000-7000-8005-000000000003', b.id, 'JEE Main & Advanced', 1
FROM boards b
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'Competitive Exams' AND b.name = 'JEE / NEET' AND c.deleted_at IS NULL AND b.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM levels l
    WHERE l.id = '01940000-0000-7000-8005-000000000003'
       OR (l.board_id = b.id AND l.name = 'JEE Main & Advanced' AND l.deleted_at IS NULL)
  );

INSERT INTO levels (id, board_id, name, sort_order)
SELECT '01940000-0000-7000-8005-000000000004', b.id, 'NEET UG', 2
FROM boards b
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'Competitive Exams' AND b.name = 'JEE / NEET' AND c.deleted_at IS NULL AND b.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM levels l
    WHERE l.id = '01940000-0000-7000-8005-000000000004'
       OR (l.board_id = b.id AND l.name = 'NEET UG' AND l.deleted_at IS NULL)
  );

INSERT INTO subjects (id, level_id, name)
SELECT '01940000-0000-7000-8006-000000000001', l.id, 'Physics'
FROM levels l
JOIN boards b ON b.id = l.board_id
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'School' AND b.name = 'CBSE' AND l.name = 'Class 11–12'
  AND c.deleted_at IS NULL AND b.deleted_at IS NULL AND l.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM subjects s
    WHERE s.id = '01940000-0000-7000-8006-000000000001'
       OR (s.level_id = l.id AND s.name = 'Physics' AND s.deleted_at IS NULL)
  );

INSERT INTO subjects (id, level_id, name)
SELECT '01940000-0000-7000-8006-000000000002', l.id, 'Mathematics'
FROM levels l
JOIN boards b ON b.id = l.board_id
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'School' AND b.name = 'CBSE' AND l.name = 'Class 11–12'
  AND c.deleted_at IS NULL AND b.deleted_at IS NULL AND l.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM subjects s
    WHERE s.id = '01940000-0000-7000-8006-000000000002'
       OR (s.level_id = l.id AND s.name = 'Mathematics' AND s.deleted_at IS NULL)
  );

INSERT INTO subjects (id, level_id, name)
SELECT '01940000-0000-7000-8006-000000000003', l.id, 'Chemistry'
FROM levels l
JOIN boards b ON b.id = l.board_id
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'School' AND b.name = 'CBSE' AND l.name = 'Class 11–12'
  AND c.deleted_at IS NULL AND b.deleted_at IS NULL AND l.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM subjects s
    WHERE s.id = '01940000-0000-7000-8006-000000000003'
       OR (s.level_id = l.id AND s.name = 'Chemistry' AND s.deleted_at IS NULL)
  );

INSERT INTO subjects (id, level_id, name)
SELECT '01940000-0000-7000-8006-000000000004', l.id, 'Mathematics'
FROM levels l
JOIN boards b ON b.id = l.board_id
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'School' AND b.name = 'CBSE' AND l.name = 'Class 9–10'
  AND c.deleted_at IS NULL AND b.deleted_at IS NULL AND l.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM subjects s
    WHERE s.id = '01940000-0000-7000-8006-000000000004'
       OR (s.level_id = l.id AND s.name = 'Mathematics' AND s.deleted_at IS NULL)
  );

INSERT INTO subjects (id, level_id, name)
SELECT '01940000-0000-7000-8006-000000000005', l.id, 'Biology'
FROM levels l
JOIN boards b ON b.id = l.board_id
JOIN subject_categories c ON c.id = b.category_id
WHERE c.name = 'Competitive Exams' AND b.name = 'JEE / NEET' AND l.name = 'NEET UG'
  AND c.deleted_at IS NULL AND b.deleted_at IS NULL AND l.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM subjects s
    WHERE s.id = '01940000-0000-7000-8006-000000000005'
       OR (s.level_id = l.id AND s.name = 'Biology' AND s.deleted_at IS NULL)
  );
