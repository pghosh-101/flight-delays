-- 04_kpi_views.sql
-- KPI views used to validate the dashboard numbers. Definitions:
--   on_time_pct          = arrivals < 15 min late / flights that operated (not cancelled or diverted)
--   cancel_rate_pct      = cancelled / scheduled flights
--   avg_delay_when_late  = average arrival delay of flights 15+ min late
--   pct_3h_late          = flights 3+ hours late / operated flights

USE flights;
GO

CREATE OR ALTER VIEW dbo.vw_kpi_overall AS
SELECT
    COUNT(*)                                                     AS flights,
    SUM(cancelled)                                               AS cancelled,
    ROUND(100.0 * SUM(cancelled) / COUNT(*), 2)                AS cancel_rate_pct,
    SUM(diverted)                                                AS diverted,
    ROUND(100.0 * SUM(CASE WHEN cancelled = 0 AND diverted = 0 AND arr_del15 = 0 THEN 1 ELSE 0 END)
          / NULLIF(SUM(CASE WHEN cancelled = 0 AND diverted = 0 THEN 1 ELSE 0 END), 0), 2) AS on_time_pct,
    ROUND(AVG(CASE WHEN arr_del15 = 1 THEN CAST(arr_delay AS DECIMAL(10,2)) END), 1)       AS avg_delay_when_late,
    ROUND(100.0 * SUM(CASE WHEN arr_delay >= 180 THEN 1 ELSE 0 END)
          / NULLIF(SUM(CASE WHEN cancelled = 0 AND diverted = 0 THEN 1 ELSE 0 END), 0), 2) AS pct_3h_late
FROM dbo.fact_flights;
GO

CREATE OR ALTER VIEW dbo.vw_kpi_by_carrier AS
SELECT
    c.carrier_code,
    c.carrier_name,
    COUNT(*)                                                     AS flights,
    SUM(f.cancelled)                                             AS cancelled,
    ROUND(100.0 * SUM(f.cancelled) / COUNT(*), 2)                AS cancel_rate_pct,
    ROUND(100.0 * SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 AND f.arr_del15 = 0 THEN 1 ELSE 0 END)
          / NULLIF(SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 THEN 1 ELSE 0 END), 0), 2) AS on_time_pct,
    ROUND(AVG(CASE WHEN f.arr_del15 = 1 THEN CAST(f.arr_delay AS DECIMAL(10,2)) END), 1)       AS avg_delay_when_late,
    ROUND(100.0 * SUM(CASE WHEN f.arr_delay >= 180 THEN 1 ELSE 0 END)
          / NULLIF(SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 THEN 1 ELSE 0 END), 0), 2) AS pct_3h_late
FROM dbo.fact_flights AS f
JOIN dbo.dim_carrier AS c ON f.carrier = c.carrier_code
GROUP BY c.carrier_code, c.carrier_name;
GO

-- Departure-based: airports control departures more than arrivals
CREATE OR ALTER VIEW dbo.vw_kpi_by_airport AS
SELECT
    a.airport_code, a.airport_name, a.city_state, a.state,
    COUNT(*)                                                     AS departures,
    ROUND(100.0 * SUM(f.cancelled) / COUNT(*), 2)                AS cancel_rate_pct,
    ROUND(100.0 * SUM(CASE WHEN f.cancelled = 0 AND f.dep_del15 = 0 THEN 1 ELSE 0 END)
          / NULLIF(SUM(CASE WHEN f.cancelled = 0 THEN 1 ELSE 0 END), 0), 2) AS on_time_dep_pct,
    ROUND(AVG(CASE WHEN f.dep_del15 = 1 THEN CAST(f.dep_delay AS DECIMAL(10,2)) END), 1) AS avg_dep_delay_when_late
FROM dbo.fact_flights AS f
JOIN dbo.dim_airport AS a ON f.origin = a.airport_code
GROUP BY a.airport_code, a.airport_name, a.city_state, a.state;
GO

CREATE OR ALTER VIEW dbo.vw_kpi_by_route AS
SELECT
    f.origin, f.dest,
    f.origin + '-' + f.dest                                      AS route,
    MAX(f.distance_miles)                                        AS distance_miles,
    COUNT(*)                                                     AS flights,
    ROUND(100.0 * SUM(f.cancelled) / COUNT(*), 2)                AS cancel_rate_pct,
    ROUND(100.0 * SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 AND f.arr_del15 = 0 THEN 1 ELSE 0 END)
          / NULLIF(SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 THEN 1 ELSE 0 END), 0), 2) AS on_time_pct,
    ROUND(AVG(CASE WHEN f.arr_del15 = 1 THEN CAST(f.arr_delay AS DECIMAL(10,2)) END), 1)       AS avg_delay_when_late
FROM dbo.fact_flights AS f
GROUP BY f.origin, f.dest;
GO

CREATE OR ALTER VIEW dbo.vw_kpi_by_hour AS
SELECT
    f.sched_dep_hour,
    COUNT(*)                                                     AS flights,
    ROUND(100.0 * SUM(f.cancelled) / COUNT(*), 2)                AS cancel_rate_pct,
    ROUND(100.0 * SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 AND f.arr_del15 = 0 THEN 1 ELSE 0 END)
          / NULLIF(SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 THEN 1 ELSE 0 END), 0), 2) AS on_time_pct,
    ROUND(AVG(CASE WHEN f.arr_del15 = 1 THEN CAST(f.arr_delay AS DECIMAL(10,2)) END), 1)       AS avg_delay_when_late
FROM dbo.fact_flights AS f
GROUP BY f.sched_dep_hour;
GO

CREATE OR ALTER VIEW dbo.vw_kpi_by_date AS
SELECT
    d.date_value, d.weekday_name, d.is_weekend,
    COUNT(*)                                                     AS flights,
    ROUND(100.0 * SUM(f.cancelled) / COUNT(*), 2)                AS cancel_rate_pct,
    ROUND(100.0 * SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 AND f.arr_del15 = 0 THEN 1 ELSE 0 END)
          / NULLIF(SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 THEN 1 ELSE 0 END), 0), 2) AS on_time_pct,
    ROUND(AVG(CASE WHEN f.arr_del15 = 1 THEN CAST(f.arr_delay AS DECIMAL(10,2)) END), 1)       AS avg_delay_when_late
FROM dbo.fact_flights AS f
JOIN dbo.dim_date AS d ON f.flight_date = d.date_value
GROUP BY d.date_value, d.weekday_name, d.is_weekend;
GO

CREATE OR ALTER VIEW dbo.vw_delay_causes AS
WITH totals AS (
    SELECT
        SUM(carrier_delay) AS carrier, SUM(weather_delay) AS weather, SUM(nas_delay) AS nas,
        SUM(security_delay) AS security, SUM(late_aircraft_delay) AS late_aircraft
    FROM dbo.fact_flights
)
SELECT 'Carrier' AS cause, carrier AS delay_minutes,
       ROUND(100.0 * carrier / (carrier + weather + nas + security + late_aircraft), 1) AS pct_of_delay_minutes FROM totals
UNION ALL
SELECT 'Weather', weather,
       ROUND(100.0 * weather / (carrier + weather + nas + security + late_aircraft), 1) FROM totals
UNION ALL
SELECT 'NAS (air traffic / airport)', nas,
       ROUND(100.0 * nas / (carrier + weather + nas + security + late_aircraft), 1) FROM totals
UNION ALL
SELECT 'Security', security,
       ROUND(100.0 * security / (carrier + weather + nas + security + late_aircraft), 1) FROM totals
UNION ALL
SELECT 'Late aircraft (knock-on)', late_aircraft,
       ROUND(100.0 * late_aircraft / (carrier + weather + nas + security + late_aircraft), 1) FROM totals;
GO
