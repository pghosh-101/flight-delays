# Where do US domestic flight delays come from?

An end-to-end analytics project on **7 million US domestic flights from 2025**: raw government data → Python → SQL Server → Power BI → a public web dashboard with two views, one for **airline operations** and one for **travelers**.

**Live dashboard:** [2025-us-domestic-flights.vercel.app](https://2025-us-domestic-flights.vercel.app) · mirror on [GitHub Pages](https://pghosh-101.github.io/flight-delays/)

---

## Key findings (2025)

| | Finding |
|---|---|
| **1 in 4 flights arrived late** | 77.7% of operated flights arrived on time (less than 15 minutes late); 1.5% of scheduled flights were cancelled. Late flights averaged 73 minutes behind. |
| **Delays build through the day** | 90% of 6am departures arrived on time, falling to 68% by 6pm. An evening flight is about **3× as likely to be late** as a 6am flight. |
| **The knock-on effect is the #1 cause** | Late-arriving aircraft caused 39% of delay minutes, and airline operations another 33%. About **72% of delay minutes are largely within airlines' control**. Extreme weather caused only 6%. |
| **Two seasons, two problems** | Winter storms drive **cancellations** (January: 3.0%). Summer thunderstorms and crowds drive **delays** (July: 71% on time). September was the most reliable month (83%). |
| **Summer evenings are the worst slot** | The two effects compound: in July, on-time performance fell from **92% at 5am to 54% at 7pm**, a 38-point drop compared with 24 points across the full year. |
| **Only ~10 points separate best from worst** | Hawaiian led on-time performance (82.7%) and Frontier trailed (72.1%). PSA Airlines had the highest cancellation rate all year (4.6%, about 3× average). |
| **Tuesday beats Sunday** | Tuesday was the most reliable day (81.6% on time), Sunday the least (73.6%). |

## The product: two views for two audiences

The same data answers different questions for different people, so the dashboard has two modes:

| | **Operations view** | **Traveler view** |
|---|---|---|
| Audience | Airline operations leadership | People booking a flight |
| Question | Where are we losing performance, and what should we target? | Which airline, airport and time should I book? |
| Design | Dark "departure board" theme, sidebar with five pages (Overview, Root causes, Time of day, Airlines, Airports), filters for month, airline and airport | Light, single scrolling page: pick your airport and month to get an airport grade, the most reliable airlines from there, the best time and month to fly, and tips |
| Recommendations | A "Where to target" callout on every page, tied to that page's finding | Practical tips calculated for the chosen airport |

Headlines are written as findings, not labels (for example "An evening flight is 3.2× as likely to be late as a 6am flight"), and they recalculate when filters change.

## How it was built

```mermaid
flowchart LR
    A[BTS On-Time Performance<br/>12 monthly files] -->|download_flights.py| B[raw_flights<br/>all text]
    B -->|02_clean.sql| C[clean_flights<br/>typed + fixed]
    C -->|03_model.sql| D[Star schema<br/>fact + 3 dimensions]
    D -->|04_kpi_views.sql| E[KPI views]
    D --> F[Power BI report]
    D -->|export_web_data.py| G[Summary files]
    G --> H[Web dashboard<br/>Vercel + GitHub Pages]
```

1. **Extract** (`scripts/download_flights.py`): downloads each month from the Bureau of Transportation Statistics, keeps the 29 columns needed and standardizes the date format.
2. **Load** (`sql/01_load_raw.sql`): bulk-loads every file into a raw table where **every column is text**, so nothing is rejected or silently changed on the way in.
3. **Clean** (`sql/02_clean.sql`): converts each column to its proper type and applies a deliberate decision for each data issue (below).
4. **Model** (`sql/03_model.sql`): a **star schema**, with `fact_flights` (one row per flight) plus `dim_carrier`, `dim_airport` and `dim_date`, built from the official BTS lookup tables. Orphan checks confirm every flight links to a carrier, airport and date.
5. **KPIs** (`sql/04_kpi_views.sql`): seven views with precise KPI definitions, used to validate every number shown elsewhere.
6. **Power BI**: the star schema with relationships (including a role-playing airport dimension for origin and destination), DAX measures and a dark custom theme.
7. **Web** (`scripts/export_web_data.py` → `docs/`): 7 million rows can't go to a browser, so SQL pre-summarizes them into counts by airline × airport × month (plus hour and weekday). Because the files hold counts rather than percentages, the site recalculates every KPI for any filter combination, using the same definitions as SQL.

### Power BI report

The Operations overview in Power BI: headline KPIs, month, airline and airport slicers, and a combined chart of cancellation rate (columns) and on-time % (line) by month.

![Power BI report: Operations overview](images/powerbi-overview.png)

### KPI definitions

- **On-time %**: flights arriving less than 15 minutes late ÷ flights that operated (not cancelled or diverted). This is the industry standard threshold.
- **Cancellation rate**: cancelled flights ÷ scheduled flights.
- **Average delay when late**: mean arrival delay of flights 15+ minutes late. Averaging all flights would let early arrivals (negative delays) hide how late delayed flights really were.
- **Minimum sample sizes**: airlines and airports with very few flights in a selection are hidden from rankings, so a 10-flight airport can't top the list by chance.

## Data quality: what I found and what I did

| Issue | Decision |
|---|---|
| Times stored as `hhmm` numbers (`1435`, `0600`, `2400`), with leading zeros hidden when opened in Excel | Converted scheduled times to real times plus an hour-of-day column; `2400` treated as midnight |
| Actual departure/arrival times have **no date**, so a flight delayed past midnight looks wrong if you subtract times (one flight left ~55 hours late) | Dropped them; used the official delay columns instead |
| Flags and delays stored as decimal text (`1.00`, `-6.00`) | Two-step conversion to whole numbers so they can be summed |
| Delay-cause columns blank unless a flight was 15+ minutes late | Blank → 0 minutes; verified the five causes add up to the arrival delay |
| Cancelled flights have no times or delays | Kept as NULL, so averages skip them naturally |
| Extreme outliers (up to 3,282 minutes) | Kept, because they're real events; handled with KPI choices (delay of late flights only, % 3h+ late) rather than deleting data |
| First load left a hidden carriage-return character on every row | Found with a validation query; fixed by reloading with the correct line ending |
| **14 Southwest flights** (of ~1.4M delayed flights) have no delay cause recorded, mostly in late November | A source reporting gap, about 0.001% of delayed flights; documented and left as-is |
| Text sorted as numbers (`MAX` returned 993 instead of 3,282) and integer averages dropped decimals (14 instead of 14.1) | Typed columns in the clean layer; cast before averaging |

Every stage was validated: monthly row counts match the source files, no dates failed to convert, no orphans in the model, and the headline numbers reconcile across SQL, Power BI and the website.

## What I learned from being wrong

- **Check the context behind an outlier before drawing conclusions.** In January, PSA Airlines looked like it had serious operational problems: 29% of its cancellations were airline-caused. Investigating its worst day showed that 96% of those came from January 29–31, the aftermath of the fatal collision near Reagan National Airport involving a PSA-operated American Eagle flight. Excluding those days, PSA's airline-caused share was 1.6%. The original conclusion was wrong.
- **One month is not enough.** January suggested PSA was the worst airline. The full year showed Frontier and PSA essentially tied at the bottom on on-time performance, which is why the pipeline was built to handle a full year.
- **Reconcile across tools.** Cross-checking Power BI against SQL caught a misread ranking in my own notes before it reached the dashboard.
- **Not all cancellations are weather.** November's cancellation spike (2.5%) lines up with FAA-ordered flight reductions during the autumn 2025 government shutdown, not storms.

## Scope and limitations

- Covers **domestic, scheduled passenger flights by the 14 airlines required to report on-time data** to the US DOT. International flights and smaller airlines are not included, so total US flight counts from other sources are higher.
- BTS counts only **extreme** weather as "weather". Everyday weather that slows air traffic is recorded under the National Aviation System category, so weather's real influence is larger than its 6% share suggests.
- Hour-of-day and weekday charts on the website cover all months; adding a month dimension would make the data files too large for a web page.

## Next steps

- Add 2026 when BTS publishes the full year (the pipeline only needs the year changed) and compare year over year.
- Join hourly airport weather to separate weather from operational causes more precisely.
- Add an airport map and a simple delay-probability model.

## Tools and how I worked

Python (pandas, requests, pyodbc), SQL Server Express (T-SQL), Power BI Desktop (DAX), HTML/CSS/JavaScript, GitHub Pages and Vercel.

I built this with **AI-assisted development (Claude Code)**. I used AI as a tutor and pair-programmer for the code, while I chose the questions, the KPIs and the data-cleaning decisions, investigated the anomalies and designed the two-audience product. Validation checks at every stage meant AI-written code was verified, not trusted; one AI suggestion that would have silently dropped decimals from averages was caught this way.

## Repository layout

| Path | What it is |
|---|---|
| `scripts/download_flights.py` | Downloads each month of BTS data and keeps the 29 columns the pipeline uses |
| `sql/01_load_raw.sql` … `05_validate.sql` | The SQL pipeline, in run order |
| `scripts/export_web_data.py` | Summarizes the star schema into small files for the website |
| `docs/` | The website (`index.html`, `styles.css`, `app.js`) and its data in `docs/data/` |

### Reproduce it

1. Install SQL Server Express and create a database called `flights`.
2. `python scripts/download_flights.py` (writes 12 monthly CSVs to `C:\FlightProject\data\raw`).
3. Download `L_UNIQUE_CARRIERS.csv` and `L_AIRPORT.csv` from the BTS download page into `C:\FlightProject\data\lookups`.
4. Run `sql/01` to `sql/05` in order.
5. `python scripts/export_web_data.py`, then serve `docs/` (for example `python -m http.server` inside `docs`).

Data: US DOT Bureau of Transportation Statistics, [Reporting Carrier On-Time Performance](https://www.transtats.bts.gov/), January–December 2025.
