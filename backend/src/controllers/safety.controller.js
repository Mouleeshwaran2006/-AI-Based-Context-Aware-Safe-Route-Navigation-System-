const asyncHandler = require("../utils/asyncHandler");
const ApiError = require("../utils/ApiError");
const { fetchRiskGrid } = require("../services/ai.service");

const getHeatmap = asyncHandler(async (req, res) => {
  const result = await fetchRiskGrid(req.valid.query);
  if (!result.available) {
    throw new ApiError(503, "The safety heatmap is temporarily unavailable.");
  }
  if (result.status === 400) {
    throw new ApiError(400, "That area is too large for a heatmap. Zoom in or choose a larger step.");
  }
  res.json({ success: true, ...result.data });
});

module.exports = { getHeatmap };
