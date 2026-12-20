"""How consistently do two reviewers label the same articles? (inter-annotator agreement)

    python -m training.news_agreement --a reviewer_a.csv --b reviewer_b.csv

Each person reviews the SAME sample (e.g. 50 candidates) in a copy of candidates.csv, without discussing it.
The script reports percentage agreement and Cohen's kappa for `include` and for `category`, and lists the
articles they disagreed on so the team can agree written rules. Quote these numbers in your report.
Rough guide for kappa: below 0.4 weak, 0.4-0.6 moderate, 0.6-0.8 good, above 0.8 very good.
"""

from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path
from typing import Dict, List, Tuple

from training.news_common import read_rows


def normalise(value: str, column: str) -> str:
    v = (value or "").strip().lower()
    if column == "include":
        return "yes" if v in ("yes", "y", "true", "1") else ("no" if v in ("no", "n", "false", "0") else "")
    return v


def cohens_kappa(pairs: List[Tuple[str, str]]) -> float:
    n = len(pairs)
    if n == 0:
        return float("nan")
    observed = sum(1 for a, b in pairs if a == b) / n
    ca, cb = Counter(a for a, _ in pairs), Counter(b for _, b in pairs)
    expected = sum((ca[label] / n) * (cb[label] / n) for label in set(ca) | set(cb))
    if expected == 1.0:
        return 1.0  # both always chose the same single label
    return (observed - expected) / (1 - expected)


def compare(rows_a: List[Dict[str, str]], rows_b: List[Dict[str, str]]) -> Dict[str, object]:
    b_by_id = {r["id"]: r for r in rows_b if r.get("id")}
    report: Dict[str, object] = {}
    disagreements: List[Dict[str, str]] = []
    for column in ("include", "category"):
        pairs: List[Tuple[str, str]] = []
        for a in rows_a:
            b = b_by_id.get(a.get("id", ""))
            if not b:
                continue
            va, vb = normalise(a.get(column, ""), column), normalise(b.get(column, ""), column)
            if column == "include" and (not va or not vb):
                continue  # only compare articles both people actually reviewed
            if column == "category" and not (normalise(a.get("include", ""), "include") == normalise(b.get("include", ""), "include") == "yes"):
                continue  # categories are only compared where both said "include"
            pairs.append((va, vb))
            if va != vb:
                disagreements.append({"id": a["id"], "column": column, "a": va, "b": vb, "title": a.get("title", "")})
        report[column] = {
            "compared": len(pairs),
            "percentAgreement": round(100 * sum(1 for x, y in pairs if x == y) / len(pairs), 1) if pairs else None,
            "kappa": round(cohens_kappa(pairs), 3) if pairs else None,
        }
    report["disagreements"] = disagreements
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--a", required=True, type=Path)
    ap.add_argument("--b", required=True, type=Path)
    args = ap.parse_args()
    report = compare(read_rows(args.a), read_rows(args.b))
    for column in ("include", "category"):
        print(f"{column:9} {report[column]}")
    print(f"\n{len(report['disagreements'])} disagreement(s):")
    for d in report["disagreements"]:
        print(f"  [{d['column']}] A={d['a'] or '-'} B={d['b'] or '-'}  {d['title'][:90]}  ({d['id']})")


if __name__ == "__main__":
    main()
