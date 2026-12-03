"""
export_web_data.py

Reads the star schema in the local SQL Server `flights` database and writes
small, pre-summarised data files for the website in docs/data/.

The files hold COUNTS and SUMS (not percentages), so the website can
re-combine them for any filter (month, airline, airport) and calculate
the same KPIs as the SQL views and Power BI measures.

Run from anywhere:
    python scripts/export_web_data.py
"""

import json
import os
import sys
import warnings

import pandas as pd
import pyodbc

SERVER = r"localhost\SQLEXPRESS"
DATABASE = "flights"
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "data")

# pandas warns when given a raw pyodbc connection; the queries work fine.
warnings.filterwarnings("ignore", message=".*pandas only supports SQLAlchemy.*")


def connect():
    """Connect with the newest SQL Server ODBC driver installed."""
    installed = pyodbc.drivers()
    for name in ["ODBC Driver 18 for SQL Server", "ODBC Driver 17 for SQL Server", "SQL Server"]:
        if name in installed:
            conn_str = f"DRIVER={{{name}}};SERVER={SERVER};DATABASE={DATABASE};Trusted_Connection=yes;"
            if name.startswith("ODBC Driver 18"):
                conn_str += "Encrypt=yes;TrustServerCertificate=yes;"
            print(f"Connecting with driver: {name}")
            return pyodbc.connect(conn_str)
    sys.exit("No SQL Server ODBC driver found. Installed drivers: " + ", ".join(installed))


# One row per airline x origin airport x month.
MONTHLY_SQL = """
SELECT
    carrier,
    origin,
    MONTH(flight_date)                                                              AS m,
    COUNT(*)                                                                        AS flights,
    SUM(cancelled)                                                                  AS cancelled,
    SUM(CASE WHEN cancellation_code = 'A' THEN 1 ELSE 0 END)                        AS c_carrier,
    SUM(CASE WHEN cancellation_code = 'B' THEN 1 ELSE 0 END)                        AS c_weather,
    SUM(CASE WHEN cancellation_code = 'C' THEN 1 ELSE 0 END)                        AS c_nas,
    SUM(CASE WHEN cancellation_code = 'D' THEN 1 ELSE 0 END)                        AS c_security,
    SUM(diverted)                                                                   AS diverted,
    SUM(CASE WHEN cancelled = 0 AND diverted = 0 THEN 1 ELSE 0 END)                 AS operated,
    SUM(CASE WHEN cancelled = 0 AND diverted = 0 AND arr_del15 = 0 THEN 1 ELSE 0 END) AS on_time,
    SUM(CASE WHEN arr_del15 = 1 THEN 1 ELSE 0 END)                                  AS late,
    SUM(CASE WHEN arr_del15 = 1 THEN CAST(arr_delay AS BIGINT) ELSE 0 END)          AS late_min,
    SUM(CASE WHEN arr_delay >= 180 THEN 1 ELSE 0 END)                               AS late3h,
    SUM(CASE WHEN cancelled = 0 THEN 1 ELSE 0 END)                                  AS dep_ops,
    SUM(CASE WHEN cancelled = 0 AND dep_del15 = 0 THEN 1 ELSE 0 END)                AS dep_on_time,
    SUM(CAST(carrier_delay       AS BIGINT))                                        AS m_carrier,
    SUM(CAST(weather_delay       AS BIGINT))                                        AS m_weather,
    SUM(CAST(nas_delay           AS BIGINT))                                        AS m_nas,
    SUM(CAST(security_delay      AS BIGINT))                                        AS m_security,
    SUM(CAST(late_aircraft_delay AS BIGINT))                                        AS m_late_aircraft
FROM dbo.fact_flights
GROUP BY carrier, origin, MONTH(flight_date)
ORDER BY carrier, origin, m;
"""

# One row per airline x origin airport x scheduled departure hour (all months).
HOURLY_SQL = """
SELECT
    carrier,
    origin,
    sched_dep_hour                                                                  AS h,
    COUNT(*)                                                                        AS flights,
    SUM(cancelled)                                                                  AS cancelled,
    SUM(CASE WHEN cancelled = 0 AND diverted = 0 THEN 1 ELSE 0 END)                 AS operated,
    SUM(CASE WHEN cancelled = 0 AND diverted = 0 AND arr_del15 = 0 THEN 1 ELSE 0 END) AS on_time
FROM dbo.fact_flights
GROUP BY carrier, origin, sched_dep_hour
ORDER BY carrier, origin, h;
"""

# One row per airline x origin airport x weekday (all months). 1 = Monday ... 7 = Sunday.
WEEKDAY_SQL = """
SELECT
    f.carrier,
    f.origin,
    CASE d.weekday_name
        WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
        WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 ELSE 7
    END                                                                             AS wd,
    COUNT(*)                                                                        AS flights,
    SUM(f.cancelled)                                                                AS cancelled,
    SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 THEN 1 ELSE 0 END)             AS operated,
    SUM(CASE WHEN f.cancelled = 0 AND f.diverted = 0 AND f.arr_del15 = 0 THEN 1 ELSE 0 END) AS on_time
FROM dbo.fact_flights AS f
JOIN dbo.dim_date AS d ON f.flight_date = d.date_value
GROUP BY f.carrier, f.origin, d.weekday_name
ORDER BY f.carrier, f.origin, wd;
"""

# One row per origin airport x month x scheduled departure hour (all airlines).
# Lets the Traveler view's "Fly early" section follow the month filter.
HOURLY_MONTH_SQL = """
SELECT
    origin,
    MONTH(flight_date)                                                              AS m,
    sched_dep_hour                                                                  AS h,
    COUNT(*)                                                                        AS flights,
    SUM(cancelled)                                                                  AS cancelled,
    SUM(CASE WHEN cancelled = 0 AND diverted = 0 THEN 1 ELSE 0 END)                 AS operated,
    SUM(CASE WHEN cancelled = 0 AND diverted = 0 AND arr_del15 = 0 THEN 1 ELSE 0 END) AS on_time
FROM dbo.fact_flights
GROUP BY origin, MONTH(flight_date), sched_dep_hour
ORDER BY origin, m, h;
"""

CARRIERS_SQL = "SELECT carrier_code, carrier_name FROM dbo.dim_carrier ORDER BY carrier_code;"
AIRPORTS_SQL = "SELECT airport_code, airport_name, city_state, state FROM dbo.dim_airport ORDER BY airport_code;"
META_SQL = "SELECT COUNT(*) AS flights, MIN(flight_date) AS first_date, MAX(flight_date) AS last_date FROM dbo.fact_flights;"


def write_csv(df, name):
    path = os.path.join(OUT_DIR, name)
    df.to_csv(path, index=False, lineterminator="\n")
    size_kb = os.path.getsize(path) / 1024
    print(f"  {name}: {len(df):,} rows, {size_kb:,.0f} KB")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    conn = connect()

    print("Summarising flights (this takes a minute)...")
    monthly = pd.read_sql(MONTHLY_SQL, conn)
    hourly = pd.read_sql(HOURLY_SQL, conn)
    weekday = pd.read_sql(WEEKDAY_SQL, conn)
    hourly_month = pd.read_sql(HOURLY_MONTH_SQL, conn)
    carriers = pd.read_sql(CARRIERS_SQL, conn)
    airports = pd.read_sql(AIRPORTS_SQL, conn)
    meta = pd.read_sql(META_SQL, conn).iloc[0]

    # Check: every summary must add back up to the total number of flights.
    total = int(meta["flights"])
    for name, df in [("monthly", monthly), ("hourly", hourly), ("weekday", weekday), ("hourly_month", hourly_month)]:
        summed = int(df["flights"].sum())
        status = "OK" if summed == total else "MISMATCH"
        print(f"Check {name}: {summed:,} flights vs {total:,} in fact_flights -> {status}")
        if summed != total:
            sys.exit("Stopping: a summary does not add up to the total.")

    print("Writing files to docs/data/ ...")
    write_csv(monthly, "monthly.csv")
    write_csv(hourly, "hourly.csv")
    write_csv(weekday, "weekday.csv")
    write_csv(hourly_month, "hourly_month.csv")

    with open(os.path.join(OUT_DIR, "carriers.json"), "w", encoding="utf-8") as f:
        json.dump(dict(zip(carriers["carrier_code"], carriers["carrier_name"])), f, indent=0)
    with open(os.path.join(OUT_DIR, "airports.json"), "w", encoding="utf-8") as f:
        json.dump(airports.to_dict(orient="records"), f, indent=0)
    with open(os.path.join(OUT_DIR, "meta.json"), "w", encoding="utf-8") as f:
        json.dump({
            "flights": total,
            "first_date": str(meta["first_date"])[:10],
            "last_date": str(meta["last_date"])[:10],
            "source": "US DOT Bureau of Transportation Statistics, Reporting Carrier On-Time Performance",
        }, f, indent=2)
    print("  carriers.json, airports.json, meta.json")
    print("Done.")


if __name__ == "__main__":
    main()
