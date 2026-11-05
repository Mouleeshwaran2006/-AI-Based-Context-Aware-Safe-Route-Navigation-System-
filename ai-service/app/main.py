"""
FastAPI AI Route Assessment Service for SafeRoute Navigation System
Dedicated to Tamil Nadu road safety and crime risk prediction.
"""

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any

try:
    from app.risk_model import TamilNaduRouteSafetyModel
    from app.tamilnadu_data import TAMILNADU_HISTORICAL_DATA
except ImportError:
    from risk_model import TamilNaduRouteSafetyModel
    from tamilnadu_data import TAMILNADU_HISTORICAL_DATA

app = FastAPI(
    title="Tamil Nadu Safe Route AI Engine",
    description="Context-Aware AI Model for Road Safety & Crime Assessment in Tamil Nadu",
    version="2.0.0",
)

model = TamilNaduRouteSafetyModel()


class Coordinate(BaseModel):
    latitude: float
    longitude: float


class RoutePayload(BaseModel):
    id: Optional[str] = "route-1"
    name: Optional[str] = "Route A"
    distanceMeters: Optional[int] = 5000
    durationSeconds: Optional[int] = 600
    coordinates: List[Coordinate] = []


class AssessRequest(BaseModel):
    routes: Optional[List[RoutePayload]] = None
    coordinates: Optional[List[Coordinate]] = None
    hour: Optional[int] = None
    travelMode: Optional[str] = "DRIVE"


@app.get("/")
def root():
    return {
        "service": "Tamil Nadu Safe Route AI Engine",
        "status": "operational",
        "state": "Tamil Nadu, India",
        "records_count": len(TAMILNADU_HISTORICAL_DATA),
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "model": "TamilNaduRouteSafetyModel v2.0",
        "dataset": "SCRB-MoRTH Tamil Nadu Road Safety & Crime Registry",
    }


@app.post("/assess-route")
def assess_route(payload: AssessRequest):
    """
    Evaluates routes and returns safety recommendation based on Tamil Nadu historical data.
    """
    if payload.routes and len(payload.routes) > 0:
        routes_dicts = [r.dict() for r in payload.routes]
        result = model.recommend_best_route(routes_dicts, payload.hour)
        return result

    if payload.coordinates and len(payload.coordinates) > 0:
        coords_dicts = [c.dict() for c in payload.coordinates]
        evaluation = model.evaluate_route(coords_dicts, payload.hour)
        return {
            "success": True,
            "safety_score": evaluation["safety_score"],
            "risk_level": evaluation["risk_level"],
            "blackspots_detected": evaluation["blackspots_detected"],
            "crime_hotspots_detected": evaluation["crime_hotspots_detected"],
            "warnings": evaluation["warnings"],
            "state_jurisdiction": "Tamil Nadu State Highway & Urban Police Zones",
        }

    raise HTTPException(
        status_code=400,
        detail="Provide either 'routes' array or 'coordinates' array to assess.",
    )


@app.get("/historical-data")
def get_historical_data(city: Optional[str] = None, category: Optional[str] = None):
    """
    Returns original Tamil Nadu historical accident and crime records.
    """
    records = TAMILNADU_HISTORICAL_DATA
    if city:
        records = [r for r in records if r["city"].lower() == city.lower()]
    if category:
        records = [r for r in records if r["category"].lower() == category.lower()]

    return {
        "state": "Tamil Nadu",
        "count": len(records),
        "records": records,
    }

