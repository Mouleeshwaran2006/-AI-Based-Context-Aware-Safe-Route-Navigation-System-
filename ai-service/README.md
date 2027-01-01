# AI service

Segment-based, context-aware route risk assessment (FastAPI + numpy; optional scikit-learn/XGBoost).

```bash
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000      # API docs at /docs
python -m pytest                                  # tests
```

## Using a real dataset
1. Put your raw crime/incident CSV in `data/raw/` (needs latitude/longitude; category, severity, timestamp are strongly recommended).
2. `python -m app.preprocessing.cleaning --input data/raw/yourfile.csv --output data/processed/incidents.csv`
3. `python -m training.train_clustering` -> `saved_models/hotspots.json` + `hotspots_map.html` (open in a browser)
4. `python -m training.train_risk_model` -> `saved_models/risk_model.joblib` + `model_card.json`
5. Restart the API. `GET /model-info` shows which data/model is active.

## Police stations and hospitals
`python -m training.fetch_facilities --city chennai` (OpenStreetMap) or `--from-file stations.kml --type police` (official lists).
Nearby help slightly lowers risk and adds two ML features, so retrain after adding the file.

## Building a dataset from local news (2025-2026)
One-off: `python -m training.build_gazetteer` (all places of the 3 districts). Then `python -m training.news_collect` -> review `data/news/candidates.csv` by hand -> `python -m training.news_build`.
Read `../docs/NEWS_DATA_GUIDE.md` first (rules, privacy, how to measure reviewer agreement).

## No Tamil Nadu incident data yet?
Read `../docs/DATA_SOURCES.md`: it explains what public data exists, how to validate the pipeline on a real
open dataset (`training/import_open_data.py`), and what you can truthfully claim.

Document the dataset's source in your report. Reported crime also reflects reporting rates, and the metrics in `model_card.json` mean nothing if the data is not real.
