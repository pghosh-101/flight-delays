-- 05_validate.sql
-- Final checks after a full rebuild.

USE flights;
GO

-- 1. Rows per month: compare with the counts printed by download_flights.py
SELECT MONTH(flight_date) AS month_num, COUNT(*) AS flights
FROM dbo.fact_flights
GROUP BY MONTH(flight_date)
ORDER BY month_num;

-- 2. Dates that failed to convert (should be 0)
SELECT COUNT(*) AS null_dates FROM dbo.clean_flights WHERE flight_date IS NULL;

-- 3. Delay causes should add up to the arrival delay for flights 15+ min late.
--    2025 result: 14 mismatches, all Southwest, mostly late November, with no cause recorded
--    (a source reporting gap; immaterial and left as-is).
SELECT COUNT(*) AS mismatches
FROM dbo.fact_flights
WHERE arr_del15 = 1
  AND (carrier_delay + weather_delay + nas_delay + security_delay + late_aircraft_delay) <> arr_delay;

-- 4. Headline numbers (2025: 77.69% on time, 1.47% cancelled)
SELECT * FROM dbo.vw_kpi_overall;
