const { getRouteAlternatives } = require("./maps.service");
const { assessRoutes, mergeAssessment } = require("./ai.service");
const { loadNearbyContext } = require("./context.service");

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const currentIndiaHour = () => new Date(Date.now() + IST_OFFSET_MS).getUTCHours();

function hourFrom({ hour, departureTime }) {
  if (Number.isInteger(hour)) return hour;
  if (departureTime) return Number(departureTime.slice(0, 2));
  return currentIndiaHour();
}

/** routes -> AI-assessed routes (never throws because of the AI service). */
async function assessAndMerge(routes, hour, travelMode = "DRIVE") {
  const allPoints = routes.flatMap((r) => r.coordinates.filter((_, i) => i % 10 === 0));
  const context = await loadNearbyContext(allPoints);
  const assessment = await assessRoutes(routes, { hour, travelMode, ...context });
  const merged = mergeAssessment(routes, assessment);
  return { ...merged, hour, travelMode, communityDataUsed: { crowdReports: context.crowdReports.length, verifiedIncidents: context.verifiedIncidents.length } };
}

async function planRoutes(source, destination, timing = {}, travelMode = "DRIVE") {
  const alternatives = await getRouteAlternatives(source, destination, travelMode);
  return assessAndMerge(alternatives, hourFrom(timing), travelMode);
}

module.exports = { planRoutes, assessAndMerge, hourFrom };
