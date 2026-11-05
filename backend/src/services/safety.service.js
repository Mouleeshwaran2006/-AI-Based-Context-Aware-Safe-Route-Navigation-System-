const mongoose = require("mongoose");
const { getRecentIncidents } = require("./incident.service");
const { evaluateRouteWithTamilNaduAI } = require("./ai.service");
const CrowdReport = require("../models/CrowdReport");

/**
 * Collects available safety context for a given location in Tamil Nadu.
 */
async function getSafetyContext(latitude, longitude) {
  const incidents = await getRecentIncidents({
    latitude,
    longitude,
    radiusMeters: 5000,
  });

  let recentFeedback = [];
  if (mongoose.connection.readyState === 1) {
    try {
      recentFeedback = await CrowdReport.find({
        location: {
          $near: {
            $geometry: {
              type: "Point",
              coordinates: [longitude, latitude],
            },
            $maxDistance: 5000,
          },
        },
      })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();
    } catch {
      // fallback
    }
  }

  return {
    incidents,
    incidentCount: incidents.length,
    recentFeedback,
    feedbackCount: recentFeedback.length,
    dataSource: "Tamil Nadu SCRB & MoRTH Road Safety Dataset",
  };
}

/**
 * Calculates safety score and risk level for a route using the Tamil Nadu AI Model.
 */
async function calculateRouteSafety(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    return {
      score: 85,
      riskLevel: "LOWER",
      incidentCount: 0,
      feedbackCount: 0,
      aiExplanation: "Standard assessed path across Tamil Nadu network.",
    };
  }

  const aiAssessment = evaluateRouteWithTamilNaduAI(coordinates);

  let feedbackCount = 0;
  let totalFeedbackRating = 0;

  if (mongoose.connection.readyState === 1) {
    try {
      const mid = coordinates[Math.floor(coordinates.length / 2)];
      if (mid) {
        const feedbacks = await CrowdReport.find({
          location: {
            $near: {
              $geometry: {
                type: "Point",
                coordinates: [mid.longitude, mid.latitude],
              },
              $maxDistance: 3000,
            },
          },
        })
          .limit(10)
          .lean();

        if (feedbacks && feedbacks.length > 0) {
          feedbackCount = feedbacks.length;
          totalFeedbackRating = feedbacks.reduce(
            (acc, f) => acc + (f.safetyScore || 4),
            0
          );
        }
      }
    } catch {
      // ignore
    }
  }

  let finalScore = aiAssessment.safetyScore;
  if (feedbackCount > 0) {
    const avgFeedback = (totalFeedbackRating / feedbackCount) * 20;
    finalScore = Math.round(finalScore * 0.7 + avgFeedback * 0.3);
  }

  finalScore = Math.max(25, Math.min(98, finalScore));

  let riskLevel = "LOWER";
  if (finalScore < 40) riskLevel = "HIGH";
  else if (finalScore < 60) riskLevel = "ELEVATED";
  else if (finalScore < 80) riskLevel = "MODERATE";

  return {
    score: finalScore,
    riskLevel,
    incidentCount:
      aiAssessment.blackspotsDetected + aiAssessment.crimeHotspotsDetected,
    feedbackCount,
    warnings: aiAssessment.warnings,
  };
}

module.exports = { getSafetyContext, calculateRouteSafety };
