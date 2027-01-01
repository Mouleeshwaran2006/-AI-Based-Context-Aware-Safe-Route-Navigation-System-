const asyncHandler = require("../utils/asyncHandler");
const { geocodeAddress } = require("../services/maps.service");
const { planRoutes } = require("../services/routePlanning.service");

const geocode = asyncHandler(async (req, res) => {
  const result = await geocodeAddress(req.valid.query.address);
  res.json({ success: true, ...result });
});

const getRoutes = asyncHandler(async (req, res) => {
  const { source, destination, hour, departureTime, travelMode } = req.body;
  const plan = await planRoutes(source, destination, { hour, departureTime }, travelMode);
  const routes = plan.routes.map(({ coordinates, ...route }) => route); // clients decode encodedPolyline
  res.json({
    success: true,
    routes,
    recommendedRouteId: plan.recommendedRouteId,
    aiExplanation: plan.aiExplanation,
    aiStatus: plan.aiStatus,
    hour: plan.hour,
    travelMode: plan.travelMode,
    communityDataUsed: plan.communityDataUsed,
  });
});

module.exports = { geocode, getRoutes };
