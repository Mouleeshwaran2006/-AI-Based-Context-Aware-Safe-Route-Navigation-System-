from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
import sys
import os

# Include parent directory in sys.path to access risk_model
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from risk_model import calculate_route_risk, rank_and_select_routes

app = FastAPI(
    title="Safe Route AI Risk Service",
    description="Context-Aware Safety and Risk Analysis Service for Safe Route Navigation",
    version="2.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PointRiskRequest(BaseModel):
    latitude: float
    longitude: float
    time_of_day: Optional[str] = "day"
    crowd_density: Optional[float] = 0.5
    lighting_level: Optional[float] = 0.7
    incident_count: Optional[int] = 0


class FactorBreakdown(BaseModel):
    incident_factor: float
    crowd_risk: float
    time_factor: float
    emergency_access: float
    lighting_level: float


class RouteRiskRequest(BaseModel):
    id: Optional[str] = "route-1"
    name: Optional[str] = "Route"
    distanceMeters: Optional[float] = Field(default=1500.0, alias="distance_meters")
    durationSeconds: Optional[float] = Field(default=600.0, alias="duration_seconds")
    incidentCount: Optional[int] = Field(default=0, alias="incident_count")
    recentIncidents: Optional[int] = Field(default=0, alias="recent_incidents")
    crowdDensity: Optional[float] = Field(default=0.55, alias="crowd_density")
    lightingLevel: Optional[float] = Field(default=0.70, alias="lighting_level")
    emergencyAccess: Optional[float] = Field(default=0.60, alias="emergency_access")
    timeOfDay: Optional[str] = Field(default=None, alias="time_of_day")
    hour: Optional[int] = None

    class Config:
        populate_by_name = True


class BatchRoutesRequest(BaseModel):
    routes: List[Dict[str, Any]]
    timeOfDay: Optional[str] = None
    hour: Optional[int] = None


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "ai-risk-service",
        "version": "2.0.0",
        "algorithms": ["multi-criteria-weighted-risk", "contextual-cost-ranking"]
    }


@app.post("/predict-risk")
def predict_risk(data: PointRiskRequest):
    """Legacy endpoint for point-based risk estimation."""
    res = calculate_route_risk(
        incident_count=data.incident_count or 0,
        crowd_density=data.crowd_density if data.crowd_density is not None else 0.5,
        lighting_level=data.lighting_level if data.lighting_level is not None else 0.7,
        time_of_day=data.time_of_day,
        distance_meters=1000.0,
    )
    return {
        "safety_score": res["safety_score"],
        "risk_level": res["risk_level"],
        "risk_score": res["risk_score"],
        "recommendations": res["recommendations"]
    }


@app.post("/assess-route")
def assess_single_route(data: RouteRiskRequest):
    """
    Evaluates safety score and risk level for a single candidate route.
    Used directly by backend route controller / ai.service.
    """
    res = calculate_route_risk(
        incident_count=data.incidentCount or 0,
        recent_incidents=data.recentIncidents or 0,
        crowd_density=data.crowdDensity if data.crowdDensity is not None else 0.55,
        lighting_level=data.lightingLevel if data.lightingLevel is not None else 0.70,
        emergency_access=data.emergencyAccess if data.emergencyAccess is not None else 0.60,
        time_of_day=data.timeOfDay,
        hour=data.hour,
        distance_meters=data.distanceMeters or 1500.0,
    )

    return {
        "id": data.id,
        "name": data.name,
        "safetyScore": res["safety_score"],
        "riskScore": res["risk_score"],
        "riskLevel": res["risk_level"],
        "factorBreakdown": res["factor_breakdown"],
        "recommendations": res["recommendations"],
    }


@app.post("/assess-routes")
def assess_multiple_routes(payload: BatchRoutesRequest):
    """
    Batch evaluates a set of candidate routes, calculates contextual risk scores,
    ranks them by safety-first multi-criteria cost, and marks the recommended route.
    """
    if not payload.routes:
        return {"success": True, "routes": []}

    ranked = rank_and_select_routes(
        routes=payload.routes,
        time_of_day=payload.timeOfDay,
        hour=payload.hour,
    )

    return {
        "success": True,
        "count": len(ranked),
        "routes": ranked,
        "recommendedRouteId": ranked[0]["id"] if ranked else None,
    }
