-- make10: how many of each day's players came back the next day (and within a week).
-- Counts devices that finished a daily (solved or gave up); run against the make10-stats D1 database.
SELECT a.day,
       COUNT(*) AS players,
       SUM(EXISTS (SELECT 1 FROM results b WHERE b.device = a.device AND b.day = date(a.day, '+1 day'))) AS back_next_day,
       ROUND(100.0 * SUM(EXISTS (SELECT 1 FROM results b WHERE b.device = a.device AND b.day = date(a.day, '+1 day'))) / COUNT(*)) AS next_day_pct,
       SUM(EXISTS (SELECT 1 FROM results b WHERE b.device = a.device AND b.day > a.day AND b.day <= date(a.day, '+7 day'))) AS back_within_week,
       SUM(NOT EXISTS (SELECT 1 FROM results b WHERE b.device = a.device AND b.day < a.day)) AS new_players
FROM results a
GROUP BY a.day
ORDER BY a.day;
