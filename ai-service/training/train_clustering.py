"""Hotspot detection (plan milestone 1): K-Means vs Gaussian Mixture on incident locations.

    python -m training.train_clustering --input data/processed/incidents.csv

Outputs
  saved_models/hotspots.json    centroids, radius and strength - loaded by the API at start-up
  saved_models/hotspots_map.html  open in a browser to *see* the hotspots on OpenStreetMap
  saved_models/clustering_report.json  silhouette / BIC numbers for both methods
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score
from sklearn.mixture import GaussianMixture

from app import config
from app.features import SAFE_CATEGORY, category_weight
from app.geo import to_local_xy_m


def prepare_points(df: pd.DataFrame):
    df = df[df["category"] != SAFE_CATEGORY].copy()
    df["weight"] = [category_weight(c) * s / 5.0 for c, s in zip(df["category"], df["severity"])]
    ref_lat = float(df["latitude"].mean())
    xy = to_local_xy_m(df["latitude"], df["longitude"], ref_lat)
    return df, xy, ref_lat


def choose_k(xy: np.ndarray, weights: np.ndarray, k_min: int, k_max: int, seed: int) -> Dict[str, Any]:
    scores = {}
    upper = min(k_max, len(xy) - 1)
    for k in range(max(2, k_min), upper + 1):
        km = KMeans(n_clusters=k, n_init=10, random_state=seed).fit(xy, sample_weight=weights)
        scores[k] = float(silhouette_score(xy, km.labels_, sample_size=min(5000, len(xy)), random_state=seed))
    if not scores:
        raise ValueError("Need more incident records to choose the number of clusters.")
    best = max(scores, key=scores.get)
    return {"best_k": best, "silhouette_by_k": scores}


def fit_hotspots(
    df: pd.DataFrame,
    k: Optional[int] = None,
    k_min: int = 3,
    k_max: int = 15,
    min_cluster_size: int = 5,
    seed: int = 42,
) -> Dict[str, Any]:
    """Fit K-Means (primary) and GMM (comparison). Returns hotspots + a comparison report."""
    pts, xy, ref_lat = prepare_points(df)
    w = pts["weight"].to_numpy(dtype=float)
    if len(pts) < max(10, k_min + 1):
        raise ValueError(f"Only {len(pts)} usable incidents - too few for clustering.")

    selection = choose_k(xy, w, k_min, k_max, seed) if k is None else {"best_k": k, "silhouette_by_k": {}}
    best_k = int(selection["best_k"])
    km = KMeans(n_clusters=best_k, n_init=10, random_state=seed).fit(xy, sample_weight=w)
    labels = km.labels_

    gmm_bic = {}
    for comp in range(2, min(k_max, len(xy) - 1) + 1):
        gmm_bic[comp] = float(GaussianMixture(n_components=comp, covariance_type="full", random_state=seed).fit(xy).bic(xy))
    best_comp = min(gmm_bic, key=gmm_bic.get) if gmm_bic else best_k
    gmm = GaussianMixture(n_components=best_comp, covariance_type="full", random_state=seed).fit(xy)
    gmm_labels = gmm.predict(xy)
    gmm_sil = float(silhouette_score(xy, gmm_labels)) if best_comp > 1 and len(set(gmm_labels)) > 1 else None

    total_weight = float(w.sum()) or 1.0
    densities = []
    clusters: List[Dict[str, Any]] = []
    for c in range(best_k):
        mask = labels == c
        size = int(mask.sum())
        if size < min_cluster_size:
            continue
        members = xy[mask]
        centre_xy = km.cluster_centers_[c]
        radius = float(np.percentile(np.linalg.norm(members - centre_xy, axis=1), 90))
        radius = max(150.0, radius)
        weight_sum = float(w[mask].sum())
        area_km2 = max(0.05, np.pi * (radius / 1000.0) ** 2)
        density = weight_sum / area_km2
        densities.append(density)
        member_df = pts[mask]
        clusters.append(
            {
                "id": f"hotspot-{c}",
                "latitude": float(member_df["latitude"].mean()),
                "longitude": float(member_df["longitude"].mean()),
                "radiusMeters": round(radius),
                "incidentCount": size,
                "severityWeightedCount": round(weight_sum, 2),
                "shareOfAllHarm": round(weight_sum / total_weight, 3),
                "densityPerKm2": round(density, 2),
                "topCategories": member_df["category"].value_counts().head(3).to_dict(),
            }
        )
    if not clusters:
        raise ValueError("No cluster reached min_cluster_size; lower --min-cluster-size or provide more data.")

    max_density = max(densities)
    for h in clusters:
        h["strength"] = round(h["densityPerKm2"] / max_density, 3)
    clusters.sort(key=lambda h: -h["strength"])

    report = {
        "incidents_used": int(len(pts)),
        "kmeans": {"k": best_k, **selection, "inertia": float(km.inertia_), "silhouette": selection["silhouette_by_k"].get(best_k)},
        "gmm": {"components": best_comp, "bic_by_components": gmm_bic, "silhouette_of_hard_assignment": gmm_sil},
        "note": "K-Means drives the hotspots used by the API; GMM is reported for comparison (plan section 4B).",
    }
    return {"hotspots": clusters, "report": report}


def write_map_html(hotspots: List[Dict[str, Any]], points: pd.DataFrame, path: Path) -> None:
    centre = [float(points["latitude"].mean()), float(points["longitude"].mean())]
    data = {
        "centre": centre,
        "hotspots": hotspots,
        "points": points[["latitude", "longitude", "severity", "category"]].head(5000).to_dict("records"),
    }
    html = f"""<!doctype html><html><head><meta charset="utf-8"><title>Crime hotspots</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>html,body,#map{{height:100%;margin:0}}.legend{{background:#fff;padding:8px 10px;border-radius:6px;font:12px sans-serif}}</style></head>
<body><div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
const D = {json.dumps(data)};
const map = L.map('map').setView(D.centre, 11);
L.tileLayer('https://tile.openstreetmap.org/{{z}}/{{x}}/{{y}}.png', {{maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'}}).addTo(map);
D.points.forEach(p => L.circleMarker([p.latitude, p.longitude], {{radius: 2 + p.severity, weight: 0, fillOpacity: 0.45, color: '#555'}}).addTo(map));
D.hotspots.forEach(h => {{
  const c = h.strength > 0.66 ? '#c83e42' : h.strength > 0.33 ? '#d86b32' : '#d59a19';
  L.circle([h.latitude, h.longitude], {{radius: h.radiusMeters, color: c, fillColor: c, fillOpacity: 0.25}})
    .bindPopup('<b>' + h.id + '</b><br>incidents: ' + h.incidentCount + '<br>strength: ' + h.strength + '<br>' + Object.keys(h.topCategories).join(', ')).addTo(map);
}});
const legend = L.control({{position: 'bottomright'}});
legend.onAdd = () => {{ const d = L.DomUtil.create('div', 'legend'); d.innerHTML = 'K-Means hotspots<br>red = strongest, amber = weaker<br>These are model outputs, not guarantees.'; return d; }};
legend.addTo(map);
</script></body></html>"""
    path.write_text(html, encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", type=Path, default=config.INCIDENTS_PATH)
    ap.add_argument("--out-dir", type=Path, default=config.BASE_DIR / "saved_models")
    ap.add_argument("--k", type=int, default=None, help="force k (otherwise chosen by silhouette)")
    ap.add_argument("--k-min", type=int, default=3)
    ap.add_argument("--k-max", type=int, default=15)
    ap.add_argument("--min-cluster-size", type=int, default=5)
    args = ap.parse_args()

    df = pd.read_csv(args.input)
    result = fit_hotspots(df, args.k, args.k_min, args.k_max, args.min_cluster_size)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "hotspots.json").write_text(
        json.dumps({"source": str(args.input), "hotspots": result["hotspots"]}, indent=2), encoding="utf-8"
    )
    (args.out_dir / "clustering_report.json").write_text(json.dumps(result["report"], indent=2), encoding="utf-8")
    pts, _, _ = prepare_points(df)
    write_map_html(result["hotspots"], pts, args.out_dir / "hotspots_map.html")
    print(json.dumps(result["report"], indent=2))
    print(f"\nWrote {len(result['hotspots'])} hotspots. Open {args.out_dir / 'hotspots_map.html'} in a browser.")


if __name__ == "__main__":
    main()
