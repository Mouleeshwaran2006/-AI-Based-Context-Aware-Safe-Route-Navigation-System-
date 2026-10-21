from fastapi import FastAPI
from pydantic import BaseModel
from typing import List, Optional

app = FastAPI(
    title="Safe Route AI Risk Service",
    description="Context-aware safety and risk analysis service",
    version="1.0.0"
)

class RiskAssessmentRequest(BaseModel):
    latitude: float
    longitude: float
    time_of_day: Optional[str] = "day"
    crowd_density: Optional[float] = 0.5
    lighting_level: Optional[float] = 0.7

class RiskAssessmentResponse(BaseModel):
    safety_score: float
    risk_level: str
    recommendations: List[str]

@app.get("/health")
def health_check():
    return {"status": "ok", "service": "ai-risk-service"}

@app.post("/predict-risk", response_model=RiskAssessmentResponse)
def predict_risk(data: RiskAssessmentRequest):
    # Baseline scoring logic to be replaced with trained ML model
    base_score = 75.0
    if data.time_of_day == "night":
        base_score -= 20.0
    if data.lighting_level < 0.5:
        base_score -= 15.0
    
    score = max(0.0, min(100.0, base_score))
    risk = "LOW" if score >= 70 else ("MODERATE" if score >= 40 else "HIGH")
    
    return RiskAssessmentResponse(
        safety_score=score,
        risk_level=risk,
        recommendations=["Well-lit path recommended" if score < 70 else "Route is clear and safe"]
    )
