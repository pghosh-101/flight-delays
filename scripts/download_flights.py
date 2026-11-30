# download_flights.py
# Downloads BTS On-Time Performance data for each month of a year,
# keeps the 29 columns our pipeline uses, and saves one CSV per month.

import io
import os
import time
import zipfile

import pandas as pd
import requests

YEAR = 2025
MONTHS = range(1, 13)
OUT_DIR = r"C:\FlightProject\data\raw"
URL = ("https://transtats.bts.gov/PREZIP/"
       "On_Time_Reporting_Carrier_On_Time_Performance_1987_present_{year}_{month}.zip")

# BTS column name -> the name our raw_flights table uses
COLUMNS = {
    "FlightDate": "FL_DATE",
    "Reporting_Airline": "OP_UNIQUE_CARRIER",
    "Tail_Number": "TAIL_NUM",
    "Flight_Number_Reporting_Airline": "OP_CARRIER_FL_NUM",
    "Origin": "ORIGIN",
    "OriginCityName": "ORIGIN_CITY_NAME",
    "OriginState": "ORIGIN_STATE_ABR",
    "Dest": "DEST",
    "DestCityName": "DEST_CITY_NAME",
    "DestState": "DEST_STATE_ABR",
    "CRSDepTime": "CRS_DEP_TIME",
    "DepTime": "DEP_TIME",
    "DepDelay": "DEP_DELAY",
    "DepDel15": "DEP_DEL15",
    "CRSArrTime": "CRS_ARR_TIME",
    "ArrTime": "ARR_TIME",
    "ArrDelay": "ARR_DELAY",
    "ArrDel15": "ARR_DEL15",
    "Cancelled": "CANCELLED",
    "CancellationCode": "CANCELLATION_CODE",
    "Diverted": "DIVERTED",
    "CRSElapsedTime": "CRS_ELAPSED_TIME",
    "ActualElapsedTime": "ACTUAL_ELAPSED_TIME",
    "Distance": "DISTANCE",
    "CarrierDelay": "CARRIER_DELAY",
    "WeatherDelay": "WEATHER_DELAY",
    "NASDelay": "NAS_DELAY",
    "SecurityDelay": "SECURITY_DELAY",
    "LateAircraftDelay": "LATE_AIRCRAFT_DELAY",
}


def download(month):
    """Download one month's zip file, retrying up to 4 times."""
    url = URL.format(year=YEAR, month=month)
    for attempt in range(1, 5):
        try:
            response = requests.get(url, timeout=300)
            response.raise_for_status()
            return response.content
        except requests.RequestException as error:
            print(f"  attempt {attempt} failed: {error}")
            time.sleep(5 * attempt)
    raise RuntimeError(f"Could not download {url}")


for month in MONTHS:
    print(f"Month {month:02d}: downloading...")
    content = download(month)

    # Open the zip in memory and read the CSV inside it, as text
    with zipfile.ZipFile(io.BytesIO(content)) as z:
        csv_name = [n for n in z.namelist() if n.lower().endswith(".csv")][0]
        with z.open(csv_name) as f:
            df = pd.read_csv(f, dtype=str, usecols=list(COLUMNS), encoding="latin-1")

    # Rename columns and put them in our table's order
    df = df.rename(columns=COLUMNS)[list(COLUMNS.values())]

    # Standardise the date to yyyy-mm-dd
    df["FL_DATE"] = pd.to_datetime(df["FL_DATE"]).dt.strftime("%Y-%m-%d")

    out_path = os.path.join(OUT_DIR, f"flights_{YEAR}_{month:02d}.csv")
    df.to_csv(out_path, index=False, lineterminator="\n", encoding="utf-8")
    print(f"  saved {len(df):,} rows -> {out_path}")

print("Done.")
