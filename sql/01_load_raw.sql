-- 01_load_raw.sql
-- Creates the raw landing table (every column as text, so nothing is rejected
-- or silently changed) and loads the 12 monthly CSVs written by
-- scripts/download_flights.py.

USE flights;
GO

IF OBJECT_ID('dbo.raw_flights') IS NULL
CREATE TABLE dbo.raw_flights (
    FL_DATE              VARCHAR(50),
    OP_UNIQUE_CARRIER    VARCHAR(50),
    TAIL_NUM             VARCHAR(50),
    OP_CARRIER_FL_NUM    VARCHAR(50),
    ORIGIN               VARCHAR(50),
    ORIGIN_CITY_NAME     VARCHAR(100),
    ORIGIN_STATE_ABR     VARCHAR(50),
    DEST                 VARCHAR(50),
    DEST_CITY_NAME       VARCHAR(100),
    DEST_STATE_ABR       VARCHAR(50),
    CRS_DEP_TIME         VARCHAR(50),
    DEP_TIME             VARCHAR(50),
    DEP_DELAY            VARCHAR(50),
    DEP_DEL15            VARCHAR(50),
    CRS_ARR_TIME         VARCHAR(50),
    ARR_TIME             VARCHAR(50),
    ARR_DELAY            VARCHAR(50),
    ARR_DEL15            VARCHAR(50),
    CANCELLED            VARCHAR(50),
    CANCELLATION_CODE    VARCHAR(50),
    DIVERTED             VARCHAR(50),
    CRS_ELAPSED_TIME     VARCHAR(50),
    ACTUAL_ELAPSED_TIME  VARCHAR(50),
    DISTANCE             VARCHAR(50),
    CARRIER_DELAY        VARCHAR(50),
    WEATHER_DELAY        VARCHAR(50),
    NAS_DELAY            VARCHAR(50),
    SECURITY_DELAY       VARCHAR(50),
    LATE_AIRCRAFT_DELAY  VARCHAR(50)
);
GO

-- Empty the raw table, then load all 12 monthly files
TRUNCATE TABLE dbo.raw_flights;

DECLARE @month INT = 1;
DECLARE @file  NVARCHAR(300);
DECLARE @sql   NVARCHAR(MAX);

WHILE @month <= 12
BEGIN
    SET @file = N'C:\FlightProject\data\raw\flights_2025_'
              + RIGHT(N'0' + CAST(@month AS NVARCHAR(2)), 2) + N'.csv';

    -- BULK INSERT won't take a variable file name, so build the command as text
    SET @sql = N'BULK INSERT dbo.raw_flights FROM ''' + @file + N'''
                 WITH (FORMAT = ''CSV'', FIRSTROW = 2, FIELDQUOTE = ''"'',
                       ROWTERMINATOR = ''0x0a'', CODEPAGE = ''65001'', TABLOCK);';

    PRINT N'Loading ' + @file;
    EXEC sp_executesql @sql;

    SET @month = @month + 1;
END;

-- Load checks
SELECT COUNT(*) AS total_rows FROM dbo.raw_flights;               -- 7,001,619 for 2025

SELECT COUNT(*) AS rows_with_hidden_char                          -- should be 0
FROM dbo.raw_flights
WHERE LATE_AIRCRAFT_DELAY LIKE '%' + CHAR(13) + '%';
