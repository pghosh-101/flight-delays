-- 02_clean.sql
-- Builds clean_flights: proper data types, readable names, and a deliberate
-- fix (or deliberate non-fix) for each data issue found in exploration.

USE flights;
GO

DROP TABLE IF EXISTS dbo.clean_flights;

SELECT
    -- Date: yyyy-mm-dd text (standardised by the Python script) to a real DATE
    TRY_CONVERT(DATE, FL_DATE, 23)       AS flight_date,

    -- Airline and flight
    OP_UNIQUE_CARRIER                    AS carrier,
    TAIL_NUM                             AS tail_number,
    TRY_CAST(OP_CARRIER_FL_NUM AS INT)   AS flight_number,

    -- Origin and destination
    ORIGIN                               AS origin,
    ORIGIN_CITY_NAME                     AS origin_city,
    ORIGIN_STATE_ABR                     AS origin_state,
    DEST                                 AS dest,
    DEST_CITY_NAME                       AS dest_city,
    DEST_STATE_ABR                       AS dest_state,

    -- Scheduled times: hhmm text (e.g. '0600', '2400') to a real TIME, plus hour of day
    TIMEFROMPARTS((TRY_CAST(CRS_DEP_TIME AS INT) / 100) % 24,
                   TRY_CAST(CRS_DEP_TIME AS INT) % 100, 0, 0, 0)   AS sched_dep_time,
    (TRY_CAST(CRS_DEP_TIME AS INT) / 100) % 24                      AS sched_dep_hour,
    TIMEFROMPARTS((TRY_CAST(CRS_ARR_TIME AS INT) / 100) % 24,
                   TRY_CAST(CRS_ARR_TIME AS INT) % 100, 0, 0, 0)   AS sched_arr_time,
    -- Actual DEP_TIME / ARR_TIME deliberately dropped: they hold a time of day with no date,
    -- so a flight delayed past midnight looks wrong. DEP_DELAY / ARR_DELAY are used instead.

    -- Delays and flags: '1.00' / '-6.00' text to whole numbers (two-step cast)
    TRY_CAST(TRY_CAST(DEP_DELAY  AS DECIMAL(10,2)) AS INT)   AS dep_delay,
    TRY_CAST(TRY_CAST(DEP_DEL15  AS DECIMAL(10,2)) AS INT)   AS dep_del15,
    TRY_CAST(TRY_CAST(ARR_DELAY  AS DECIMAL(10,2)) AS INT)   AS arr_delay,
    TRY_CAST(TRY_CAST(ARR_DEL15  AS DECIMAL(10,2)) AS INT)   AS arr_del15,
    TRY_CAST(TRY_CAST(CANCELLED  AS DECIMAL(10,2)) AS INT)   AS cancelled,
    CANCELLATION_CODE                                         AS cancellation_code,
    TRY_CAST(TRY_CAST(DIVERTED   AS DECIMAL(10,2)) AS INT)   AS diverted,

    -- Durations and distance
    TRY_CAST(TRY_CAST(CRS_ELAPSED_TIME    AS DECIMAL(10,2)) AS INT)  AS sched_elapsed_min,
    TRY_CAST(TRY_CAST(ACTUAL_ELAPSED_TIME AS DECIMAL(10,2)) AS INT)  AS actual_elapsed_min,
    TRY_CAST(TRY_CAST(DISTANCE            AS DECIMAL(10,2)) AS INT)  AS distance_miles,

    -- Delay causes: only filled when a flight is 15+ min late, so blank means 0 minutes
    ISNULL(TRY_CAST(TRY_CAST(CARRIER_DELAY       AS DECIMAL(10,2)) AS INT), 0) AS carrier_delay,
    ISNULL(TRY_CAST(TRY_CAST(WEATHER_DELAY       AS DECIMAL(10,2)) AS INT), 0) AS weather_delay,
    ISNULL(TRY_CAST(TRY_CAST(NAS_DELAY           AS DECIMAL(10,2)) AS INT), 0) AS nas_delay,
    ISNULL(TRY_CAST(TRY_CAST(SECURITY_DELAY      AS DECIMAL(10,2)) AS INT), 0) AS security_delay,
    ISNULL(TRY_CAST(TRY_CAST(LATE_AIRCRAFT_DELAY AS DECIMAL(10,2)) AS INT), 0) AS late_aircraft_delay

INTO dbo.clean_flights
FROM dbo.raw_flights;

-- Kept on purpose: NULL times/delays for cancelled flights (no value is the truth)
-- and extreme delays (real events, handled with KPI choices rather than deleted).
