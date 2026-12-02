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
