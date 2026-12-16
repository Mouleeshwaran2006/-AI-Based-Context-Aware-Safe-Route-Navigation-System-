import pandas as pd

from app.preprocessing.cleaning import clean_dataframe


def test_clean_dataframe_skips_empty_severity_fill():
    raw = pd.DataFrame(
        {
            "latitude": [13.06],
            "longitude": [80.25],
            "category": ["theft"],
            "timestamp": ["2024-01-01 08:00:00"],
            "severity": [4],
        }
    )

    cleaned, report = clean_dataframe(raw)

    assert cleaned["severity"].tolist() == [4]
    assert report["severity_filled_from_category_default"] == 0


def test_clean_dataframe_fills_missing_severity_from_category():
    raw = pd.DataFrame(
        {
            "latitude": [13.06],
            "longitude": [80.25],
            "category": ["theft"],
            "timestamp": ["2024-01-01 08:00:00"],
            "severity": [None],
        }
    )

    cleaned, report = clean_dataframe(raw)

    assert cleaned["severity"].tolist() == [2]
    assert report["severity_filled_from_category_default"] == 1
