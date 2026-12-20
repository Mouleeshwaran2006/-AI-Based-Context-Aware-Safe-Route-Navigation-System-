"""FastAPI service: route safety assessment for the Safe Route Navigation System."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional

import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from pydantic import BaseModel, Field

from app import config
from app.data_loader import load_incidents
from app.facilities import load_facilities
from app.features import risk_level_from_safety
from app.ml_scorer import MLRiskScorer, load_hotspots, load_model_bundle
from app.risk_model import (
    IncidentSet,
    RuleBasedRiskModel,
    assess_routes,
    crowd_reports_to_incidents,
    verified_incidents_to_set,
)

log = logging.getLogger("safe-route.api")
IST = timezone(timedelta(hours=5, minutes=30))


class AppState:
    model: Any = None
    provenance: Dict[str, Any] = {}
    records: List[Dict[str, Any]] = []
    hotspots: List[Dict[str, Any]] = []
    facilities_count: int = 0


state = AppState()


def build_state() -> None:
    records, provenance = load_incidents()
    hotspots = load_hotspots()
    facilities = load_facilities()
    base = RuleBasedRiskModel(IncidentSet.from_records(records), hotspots, facilities)
    bundle = load_model_bundle()
    state.model = MLRiskScorer(base, bundle) if bundle else base
    if bundle and bundle.get("facilities_used") and facilities.size == 0:
        log.warning("The ML model was trained WITH police/hospital data but %s is missing; predictions may be skewed.", config.FACILITIES_PATH)
    state.records = records
    state.provenance = provenance
    state.hotspots = hotspots
    state.facilities_count = facilities.size
    log.info("Loaded %d records (%s), %d hotspots, model=%s", len(records), provenance.get("kind"), len(hotspots), state.model.model_type)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    build_state()
    yield


app = FastAPI(
    title="Safe Route AI Service",
    description="Segment-based, context-aware risk assessment for route alternatives.",
    version="3.0.0",
    lifespan=lifespan,
)


def require_internal_key(x_internal_key: Optional[str] = Header(default=None)) -> None:
    if config.INTERNAL_API_KEY and x_internal_key != config.INTERNAL_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing internal API key.")


# ----------------------------------------------------------------------------- schemas
class Coordinate(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class RoutePayload(BaseModel):
    id: str = "route-1"
    name: str = "Route A"
    distanceMeters: Optional[float] = Field(default=None, ge=0)
    durationSeconds: Optional[float] = Field(default=None, ge=0)
    coordinates: List[Coordinate] = Field(min_length=2, max_length=config.MAX_POINTS_PER_ROUTE)


class CrowdReport(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    safetyScore: int = Field(ge=1, le=5)
    reportedAt: Optional[str] = None
    verified: bool = False
    roadName: Optional[str] = None


class VerifiedIncident(BaseModel):
    """A user-submitted incident that a reviewer has VERIFIED (unverified reports are never sent)."""

    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    category: str = Field(max_length=40)
    severity: Optional[int] = Field(default=None, ge=1, le=5)
    occurredAt: Optional[str] = None


class AssessRequest(BaseModel):
    routes: List[RoutePayload] = Field(min_length=1, max_length=config.MAX_ROUTES_PER_REQUEST)
    hour: Optional[int] = Field(default=None, ge=0, le=23)
    travelMode: Literal["DRIVE", "WALK"] = "DRIVE"
    crowdReports: List[CrowdReport] = Field(default_factory=list, max_length=config.MAX_CROWD_REPORTS)
    verifiedIncidents: List[VerifiedIncident] = Field(default_factory=list, max_length=config.MAX_CROWD_REPORTS)


# ----------------------------------------------------------------------------- endpoints
@app.get("/")
def root():
    return {"service": "Safe Route AI Service", "status": "operational", "version": app.version}


@app.get("/health")
def health():
    return {"status": "healthy", "model": state.model.model_type, "records": len(state.records)}


@app.get("/model-info")
def model_info():
    return {
        "modelType": state.model.model_type,
        "usesMachineLearning": state.model.model_type.startswith("ml_"),
        "dataProvenance": state.provenance,
        "hotspots": len(state.hotspots),
        "facilities": state.facilities_count,
        "segmentLengthMeters": config.SEGMENT_LENGTH_M,
        "notes": [
            "Scores are model assessments, not guarantees that a place is safe or unsafe.",
            "Areas with no nearby records receive a neutral prior and a low data-coverage warning.",
        ],
    }


@app.post("/assess-route", dependencies=[Depends(require_internal_key)])
def assess_route(payload: AssessRequest):
    hour = payload.hour if payload.hour is not None else datetime.now(IST).hour
    extra = crowd_reports_to_incidents([r.model_dump() for r in payload.crowdReports]) if payload.crowdReports else IncidentSet.empty()
    if payload.verifiedIncidents:
        extra = extra.concat(verified_incidents_to_set([v.model_dump() for v in payload.verifiedIncidents]))
    result = assess_routes(state.model, [r.model_dump() for r in payload.routes], float(hour), extra, payload.travelMode)
    return {
        "success": True,
        "hour": hour,
        "travelMode": payload.travelMode,
        "modelType": state.model.model_type,
        "dataProvenance": {k: state.provenance.get(k) for k in ("name", "kind", "basis", "verified", "records", "warning")},
        **result,
    }


@app.get("/risk-grid", dependencies=[Depends(require_internal_key)])
def risk_grid(
    min_lat: float = Query(ge=-90, le=90),
    min_lng: float = Query(ge=-180, le=180),
    max_lat: float = Query(ge=-90, le=90),
    max_lng: float = Query(ge=-180, le=180),
    step_m: float = Query(default=250.0, ge=50.0, le=5000.0),
    hour: Optional[int] = Query(default=None, ge=0, le=23),
    travel_mode: Literal["DRIVE", "WALK"] = Query(default="DRIVE"),
):
    """Grid of risk values for drawing a heatmap (plan section 6)."""
    if min_lat >= max_lat or min_lng >= max_lng:
        raise HTTPException(status_code=400, detail="Bounding box is empty.")
    lat_step = step_m / 111_320.0
    lng_step = step_m / (111_320.0 * max(0.2, float(np.cos(np.radians((min_lat + max_lat) / 2)))))
    lats = np.arange(min_lat, max_lat, lat_step)
    lngs = np.arange(min_lng, max_lng, lng_step)
    if len(lats) * len(lngs) > 5000:
        raise HTTPException(status_code=400, detail="Area too large for this step size; increase step_m or shrink the box.")
    glat, glng = np.meshgrid(lats, lngs, indexing="ij")
    use_hour = hour if hour is not None else datetime.now(IST).hour
    scored = state.model.score_points(glat.ravel(), glng.ravel(), float(use_hour), travel_mode)
    cells = [
        {
            "latitude": round(float(a), 6),
            "longitude": round(float(b), 6),
            "riskScore": round(float(r) * 100),
            "riskLevel": risk_level_from_safety(100 - round(float(r) * 100)),
            "hasData": bool(h),
        }
        for a, b, r, h in zip(glat.ravel(), glng.ravel(), scored["risk"], scored["has_data"])
    ]
    return {"hour": use_hour, "stepMeters": step_m, "count": len(cells), "cells": cells}


@app.get("/incidents")
def incidents(city: Optional[str] = None, category: Optional[str] = None, limit: int = Query(default=200, ge=1, le=2000)):
    records = state.records
    if city:
        records = [r for r in records if r.get("city", "").lower() == city.lower()]
    if category:
        records = [r for r in records if r["category"] == category.lower()]
    return {"provenance": state.provenance, "count": len(records[:limit]), "records": records[:limit]}


@app.get("/historical-data", include_in_schema=False)
def historical_data(city: Optional[str] = None, category: Optional[str] = None):
    return incidents(city=city, category=category, limit=2000)
