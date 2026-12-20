# Data sources: what exists, what it can and cannot do

**The honest summary.** For Tamil Nadu, *incident-level crime data with coordinates is not publicly
released.* What is public is aggregated (totals per district/city/year), plus locations of police
stations and road-crash tables. That is enough to describe the problem in your report, and to place
police stations on the map, but **not enough to train a street-level safety model**. Do not present
anything else as "real crime data" (see the last section for what you can truthfully claim).

## What I found (checked Dec 2026; verify before citing)
| Data | Where | Granularity | Use in this project |
|---|---|---|---|
| Tamil Nadu crime reports (district- and city-wise tables, PDF/CSV, 2013-2022), incl. a "district and citywise sexual harassment cases 2021" table | OpenCity: https://data.opencity.in/dataset/tamil-nadu-crime-data (published by Greater Chennai Police) | per district / city / year | **Problem statement and background statistics** in the report. Not model input: it cannot tell one street from another. |
| Chennai Police Stations (CSV, KML) | OpenCity: https://data.opencity.in/organization/greater-chennai-police | point locations | **Used**: `python -m training.fetch_facilities --from-file stations.kml --type police` |
| Chennai Road Crashes tables | OpenCity: https://data.opencity.in/dataset/chennai-road-crashes-data | appears aggregated; I could not confirm it has coordinates | Check the file. If it has locations it can feed the `accident_blackspot` category. |
| Police stations, hospitals | OpenStreetMap via Overpass | points | **Used**: `python -m training.fetch_facilities --city chennai` (c) OpenStreetMap contributors, ODbL |
| NCRB "Crime in India" | https://ncrb.gov.in | state / city totals | Background statistics only |

Reports in the press say Chennai police have mapped crime zones with GIS internally (MediaNama, 2021),
but I found no public release of those incident locations.

## Ways to get real street-level data (pick what is realistic for you)
0. **Build it from local news, 2025-2026.** Feasible with free tools and a few person-hours per hundred articles: publisher feeds, human review of every article, approximate locations, sensitive cases protected. Full method, legal/ethical rules and review guide: **`NEWS_DATA_GUIDE.md`**. Treat the result as *media-reported incidents*, not as true crime levels.
1. **Collect it with the app (recommended).** The app already collects what the plan needs: verified
   incident reports, road ratings (lighting, crowd, condition) and reviewed photos. A "safety audit"
   exercise works well for a project: ask classmates/volunteers to walk set routes at different times
   and rate each stretch. Report the number of audits, dates and areas. Typical size is hundreds of
   ratings, not thousands: describe results as a pilot.
2. **Ask the police formally.** An RTI request (Right to Information Act) to the Greater Chennai
   Police for anonymised, location-tagged incident counts by police-station limit or by month, or a
   faculty-supported data-sharing request. Success is not guaranteed and takes time. Never ask for
   personal details of victims.
3. **Validate the ML pipeline on another city's open data** (Chicago, Los Angeles, London publish
   incident-level crime with coordinates and times). Use `training/import_open_data.py`. This proves
   your pipeline works on real data. **It does not give you Tamil Nadu scores**, and a model trained
   there must never be deployed in the app.

## Step-by-step: validate the pipeline on real open data
```bash
# 1. Download "Crimes - 2001 to Present" (CSV) from the City of Chicago Data Portal.
cd ai-service
python -m training.import_open_data --preset chicago --input Crimes_-_2001_to_Present.csv \
       --since 2021-01-01 --output data/benchmark/chicago_raw.csv
python -m app.preprocessing.cleaning --input data/benchmark/chicago_raw.csv \
       --output data/benchmark/chicago.csv --no-bbox
python -m training.train_clustering --input data/benchmark/chicago.csv --out-dir saved_models/benchmark
python -m training.train_risk_model --input data/benchmark/chicago.csv --out-dir saved_models/benchmark
```
Read `saved_models/benchmark/model_card.json`: it reports time-based and unseen-area results and tells
you whether the ML model beats the simple "count nearby incidents" baseline. Report those numbers
exactly as printed, including if the baseline wins. The `--out-dir saved_models/benchmark` keeps
these files away from the ones the API loads.

## Using your own dataset later
Put the cleaned CSV at `ai-service/data/processed/incidents.csv` (columns:
`latitude, longitude, category, severity, timestamp`, plus optional `area, road_name, lighting_rating`),
then run the clustering and training commands from `ai-service/README.md` without `--out-dir`.
`GET /model-info` on the AI service shows which data is active.

## What you can truthfully claim in your report
- "The system scores routes with a transparent, rule-based model that combines nearby incident
  records, time of day, hotspots and proximity to police stations, and is designed to accept real
  incident data."
- "The data-science pipeline (K-Means/GMM hotspots, XGBoost vs Random Forest with time-based and
  spatial hold-out evaluation) was validated on [city] open data." (only if you ran it)
- "The prototype currently runs on illustrative sample data plus community reports. Street-level
  crime data for Tamil Nadu is not publicly available, so absolute scores are not validated."
- Do **not** claim the scores are based on police records, and do not quote accuracy numbers from
  synthetic or sample data.
