-- GFS-WA-COEX-005: staging-only marker. NOT a shipped migration and never applied to production.
-- The coexistence staging Worker refuses to serve unless this table exists with this value.
CREATE TABLE IF NOT EXISTS coex_marker (value TEXT NOT NULL);
DELETE FROM coex_marker;
INSERT INTO coex_marker(value) VALUES ('GFS_WA_COEX_005');
