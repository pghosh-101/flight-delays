-- 03_model.sql
-- Loads the BTS lookup tables and builds the star schema:
--   fact_flights (one row per flight) + dim_carrier, dim_airport, dim_date.

USE flights;
GO

-- Raw lookup tables (from the BTS "Get Lookup Table" links)
DROP TABLE IF EXISTS dbo.raw_carriers;
CREATE TABLE dbo.raw_carriers (code VARCHAR(20), description VARCHAR(200));

DROP TABLE IF EXISTS dbo.raw_airports;
CREATE TABLE dbo.raw_airports (code VARCHAR(20), description VARCHAR(200));

BULK INSERT dbo.raw_carriers
FROM 'C:\FlightProject\data\lookups\L_UNIQUE_CARRIERS.csv'
WITH (FORMAT = 'CSV', FIRSTROW = 2, FIELDQUOTE = '"', ROWTERMINATOR = '0x0d0a', CODEPAGE = '65001');

BULK INSERT dbo.raw_airports
FROM 'C:\FlightProject\data\lookups\L_AIRPORT.csv'
WITH (FORMAT = 'CSV', FIRSTROW = 2, FIELDQUOTE = '"', ROWTERMINATOR = '0x0d0a', CODEPAGE = '65001');

-- dim_carrier: only the airlines in the data, with full names
DROP TABLE IF EXISTS dbo.dim_carrier;

SELECT DISTINCT
    f.carrier      AS carrier_code,
    c.description  AS carrier_name
INTO dbo.dim_carrier
FROM dbo.clean_flights AS f
JOIN dbo.raw_carriers AS c ON f.carrier = c.code;

-- dim_airport: every airport used as an origin or destination.
-- Lookup descriptions look like "San Francisco, CA: San Francisco International".
DROP TABLE IF EXISTS dbo.dim_airport;

SELECT
    a.airport_code,
    LTRIM(SUBSTRING(r.description, CHARINDEX(':', r.description) + 1, 200)) AS airport_name,
    LEFT(r.description, CHARINDEX(':', r.description) - 1)                   AS city_state,
    RIGHT(LEFT(r.description, CHARINDEX(':', r.description) - 1), 2)         AS state
INTO dbo.dim_airport
FROM (
    SELECT origin AS airport_code FROM dbo.clean_flights
    UNION
    SELECT dest FROM dbo.clean_flights
) AS a
JOIN dbo.raw_airports AS r ON a.airport_code = r.code;

-- dim_date: one row per day of 2025
DROP TABLE IF EXISTS dbo.dim_date;

WITH dates AS (
    SELECT CAST('2025-01-01' AS DATE) AS date_value
    UNION ALL
    SELECT DATEADD(DAY, 1, date_value) FROM dates WHERE date_value < '2025-12-31'
)
SELECT
    date_value,
    YEAR(date_value)              AS year,
    MONTH(date_value)             AS month_num,
    DATENAME(MONTH, date_value)   AS month_name,
    DATEPART(QUARTER, date_value) AS quarter,
    DAY(date_value)               AS day_of_month,
    DATEPART(WEEKDAY, date_value) AS weekday_num,
    DATENAME(WEEKDAY, date_value) AS weekday_name,
    CASE WHEN DATENAME(WEEKDAY, date_value) IN ('Saturday', 'Sunday') THEN 1 ELSE 0 END AS is_weekend
INTO dbo.dim_date
FROM dates
OPTION (MAXRECURSION 400);

-- fact_flights: keys + measures; descriptive text lives in the dimensions
DROP TABLE IF EXISTS dbo.fact_flights;

SELECT
    IDENTITY(INT, 1, 1)  AS flight_id,
    flight_date, carrier, origin, dest,
    tail_number, flight_number, sched_dep_time, sched_dep_hour, sched_arr_time,
    dep_delay, dep_del15, arr_delay, arr_del15,
    cancelled, cancellation_code, diverted,
    sched_elapsed_min, actual_elapsed_min, distance_miles,
    carrier_delay, weather_delay, nas_delay, security_delay, late_aircraft_delay
INTO dbo.fact_flights
FROM dbo.clean_flights;

-- Orphan checks: every result should be 0
SELECT COUNT(*) AS missing_carrier FROM dbo.fact_flights AS f
LEFT JOIN dbo.dim_carrier AS c ON f.carrier = c.carrier_code WHERE c.carrier_code IS NULL;

SELECT COUNT(*) AS missing_origin FROM dbo.fact_flights AS f
LEFT JOIN dbo.dim_airport AS a ON f.origin = a.airport_code WHERE a.airport_code IS NULL;

SELECT COUNT(*) AS missing_dest FROM dbo.fact_flights AS f
LEFT JOIN dbo.dim_airport AS a ON f.dest = a.airport_code WHERE a.airport_code IS NULL;

SELECT COUNT(*) AS missing_date FROM dbo.fact_flights AS f
LEFT JOIN dbo.dim_date AS d ON f.flight_date = d.date_value WHERE d.date_value IS NULL;
