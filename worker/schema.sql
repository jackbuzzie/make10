-- one row per device per daily carriage (its first finish that day)
CREATE TABLE IF NOT EXISTS results (
  day     TEXT    NOT NULL,           -- Sydney date, e.g. 2026-12-02
  device  TEXT    NOT NULL,           -- random id kept in the player's browser
  solved  INTEGER NOT NULL,           -- 1 solved, 0 gave up
  time_ms INTEGER,                    -- solve time (null if gave up)
  canon   TEXT,                       -- answer with equivalent rearrangements merged
  answer  TEXT,                       -- answer as typed (tile indices + operators)
  diff TEXT, ops TEXT, join_ TEXT,    -- settings it was finished on
  ip      TEXT,                       -- hashed, for rate limiting only
  created INTEGER NOT NULL,
  PRIMARY KEY (day, device)
);
CREATE INDEX IF NOT EXISTS results_day_canon ON results (day, canon);
CREATE INDEX IF NOT EXISTS results_day_ip ON results (day, ip);

-- Play again: answers found after the first solve (one row per device and answer)
CREATE TABLE IF NOT EXISTS extra (
  day TEXT NOT NULL, device TEXT NOT NULL, canon TEXT NOT NULL, answer TEXT, diff TEXT, ops TEXT, join_ TEXT, ip TEXT, created INTEGER,
  PRIMARY KEY (day, device, canon)
);
CREATE INDEX IF NOT EXISTS extra_day_canon ON extra (day, canon);

-- how far into the game the hint was used (ms), null if no hint
ALTER TABLE results ADD COLUMN hint_ms INTEGER;

-- Unlimited: one row per carriage played, logged when it ends (see /play in src/index.js)
CREATE TABLE IF NOT EXISTS plays (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  day       TEXT    NOT NULL,           -- Sydney date it was logged
  device    TEXT    NOT NULL,
  digits    TEXT    NOT NULL,           -- the carriage, e.g. 8294
  outcome   TEXT    NOT NULL,           -- solved | revealed | skipped | left
  time_ms   INTEGER,                    -- time on screen, not counting time the page was hidden
  canon     TEXT, answer TEXT,          -- solved only
  diff TEXT, ops TEXT, join_ TEXT,      -- settings when it ended
  start_cfg TEXT,                       -- settings it started on, e.g. easy,simple,off
  hint_ms   INTEGER,
  ip        TEXT,
  created   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS plays_digits ON plays (digits);
CREATE INDEX IF NOT EXISTS plays_day_ip ON plays (day, ip);

-- more timing data (2026-12-03): wrong sums before solving, and when each Play again answer was found
ALTER TABLE results ADD COLUMN tries INTEGER;
ALTER TABLE extra ADD COLUMN time_ms INTEGER;   -- total clock time when this answer was found
ALTER TABLE plays ADD COLUMN tries INTEGER;

-- home screen and unfinished dailies (2026-12-03): pwa = 1 when played from the home screen icon
ALTER TABLE results ADD COLUMN pwa INTEGER;
ALTER TABLE plays ADD COLUMN pwa INTEGER;
CREATE TABLE IF NOT EXISTS starts (       -- today's daily started; no matching results row = left unfinished
  day TEXT NOT NULL, device TEXT NOT NULL, pwa INTEGER, ip TEXT, created INTEGER NOT NULL,
  PRIMARY KEY (day, device)
);
CREATE INDEX IF NOT EXISTS starts_day_ip ON starts (day, ip);

-- Sync (2026-12-06): devices that enter the same code share one copy of their progress
CREATE TABLE IF NOT EXISTS sync_groups (code TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sync_devices (device TEXT PRIMARY KEY, code TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sync_devices_code ON sync_devices (code);
CREATE TABLE IF NOT EXISTS sync_fails (day TEXT NOT NULL, ip TEXT NOT NULL, created INTEGER NOT NULL);  -- wrong codes, to stop guessing
CREATE INDEX IF NOT EXISTS sync_fails_day_ip ON sync_fails (day, ip);
