/**
 * Live journey monitoring (plan section 8).
 *
 * For every active journey we keep the route geometry in memory and, on each GPS update:
 *   1. snap the position to the route and track progress
 *   2. detect arrival
 *   3. detect real deviations (ignores GPS drift: needs several consecutive off-route fixes
 *      beyond max(60 m, 1.5 x GPS accuracy))
 *   4. periodically - or immediately when a new report lands near the upcoming route -
 *      re-assess the stretch ahead with the AI service and, if risk rose meaningfully and a
 *      clearly safer alternative exists, offer it. We only ever OFFER; the user decides.
 */
const { haversineMeters, nearestOnPolyline } = require("../utils/geo");
const { decodePolyline } = require("../utils/polyline");

const DEFAULTS = {
  deviationMeters: 60,
  deviationFixesRequired: 3,
  arrivalMeters: 40,
  reassessIntervalMs: 30_000,
  reassessMinMoveMeters: 50,
  alertCooldownMs: 120_000,
  deviationCooldownMs: 60_000,
  lookaheadMeters: 3000,
  riskJump: 20, // sudden increase (points) that justifies looking for alternatives
  dirtyJump: 10, // smaller jump counts when a new report just landed nearby
  minImprovement: 10, // an alternative must be at least this many risk points better
  nearReportMeters: 400,
  assumedSpeedMps: { DRIVE: 8, WALK: 1.4 },
};

function lookaheadFrom(coords, fromIndex, position, maxMeters) {
  const path = [position];
  let total = 0;
  let prev = position;
  for (let i = fromIndex + 1; i < coords.length && total < maxMeters; i += 1) {
    total += haversineMeters(prev, coords[i]);
    path.push(coords[i]);
    prev = coords[i];
  }
  return { path, meters: total };
}

function toClientRoute({ coordinates, ...route }) {
  return route;
}

function createMonitor({ planner, journeyStore, now = () => Date.now(), options = {} }) {
  const cfg = { ...DEFAULTS, ...options };
  const states = new Map();

  function register(journey) {
    const id = String(journey._id);
    const coords = decodePolyline(journey.encodedPolyline);
    const state = {
      id,
      coords: coords.length >= 2 ? coords : [],
      mode: journey.travelMode === "WALK" ? "WALK" : "DRIVE",
      destination: { latitude: journey.destination.latitude, longitude: journey.destination.longitude },
      progressIndex: 0,
      offRouteCount: 0,
      lastAssessAt: 0,
      lastAssessPos: null,
      lastRisk: null,
      lastAlertAt: 0,
      lastDeviationAt: 0,
      dirty: false,
      busy: false,
      arrived: false,
    };
    states.set(id, state);
    return state;
  }

  const unregister = (id) => states.delete(String(id));
  const has = (id) => states.has(String(id));
  const get = (id) => states.get(String(id));

  function markDirtyNear(point) {
    let marked = 0;
    for (const state of states.values()) {
      if (state.coords.length < 2 || state.arrived) continue;
      const near = nearestOnPolyline(state.coords, point, state.progressIndex, state.coords.length);
      if (near.distanceMeters <= cfg.nearReportMeters) {
        state.dirty = true;
        marked += 1;
      }
    }
    return marked;
  }

  async function offerAlternatives(state, position, reason, currentRoute, emit) {
    const alternatives = await planner.getRouteAlternatives(position, state.destination, state.mode);
    const candidates = currentRoute ? [currentRoute, ...alternatives] : alternatives;
    const plan = await planner.assessAndMerge(candidates, planner.currentHour(), state.mode);
    if (!plan.aiStatus?.available) return null;

    const recommended = plan.routes.find((r) => r.id === plan.recommendedRouteId);
    const current = plan.routes.find((r) => r.id === "current");
    if (!recommended) return null;
    if (current) {
      const better = recommended.id !== "current" && recommended.riskScore + cfg.minImprovement <= current.riskScore;
      if (!better) return null; // staying on the current route is best
    }
    const payload = {
      reason,
      currentRiskScore: current ? current.riskScore : null,
      recommendedRouteId: recommended.id,
      aiExplanation: plan.aiExplanation,
      routes: plan.routes.filter((r) => r.id !== "current").map(toClientRoute),
    };
    emit("route:alternatives", payload);
    state.lastAlertAt = now();
    return payload;
  }

  async function reassess(state, position, reason, emit) {
    const ahead = lookaheadFrom(state.coords, state.progressIndex, position, cfg.lookaheadMeters);
    if (ahead.path.length < 2) return;

    const remaining = lookaheadFrom(state.coords, state.progressIndex, position, Infinity);
    const currentRoute = {
      id: "current",
      name: "Current route",
      distanceMeters: Math.round(remaining.meters),
      durationSeconds: Math.round(remaining.meters / cfg.assumedSpeedMps[state.mode]),
      coordinates: remaining.path,
    };
    const aheadPlan = await planner.assessAndMerge(
      [{ ...currentRoute, coordinates: ahead.path, distanceMeters: Math.round(ahead.meters) }],
      planner.currentHour(),
      state.mode,
    );
    state.lastAssessAt = now();
    state.lastAssessPos = position;
    if (!aheadPlan.aiStatus?.available) return;

    const scored = aheadPlan.routes[0];
    const previous = state.lastRisk;
    state.lastRisk = scored.riskScore;
    emit("route:risk_update", {
      riskScore: scored.riskScore,
      safetyScore: scored.safetyScore,
      riskLevel: scored.riskLevel,
      warnings: scored.warnings,
      previousRiskScore: previous,
    });

    const jump = previous === null ? 0 : scored.riskScore - previous;
    const threshold = reason === "new_report" ? cfg.dirtyJump : cfg.riskJump;
    const worrying = jump >= threshold || scored.safetyScore < 40;
    if (worrying && now() - state.lastAlertAt >= cfg.alertCooldownMs) {
      await offerAlternatives(state, position, reason === "new_report" ? "new_report" : "risk_increase", currentRoute, emit);
    }
  }

  async function handleLocation(journeyId, loc, emit) {
    const state = states.get(String(journeyId));
    if (!state || state.arrived) return { ignored: true };
    const position = { latitude: loc.latitude, longitude: loc.longitude };
    const distanceToDestination = haversineMeters(position, state.destination);

    if (distanceToDestination <= cfg.arrivalMeters) {
      state.arrived = true;
      emit("journey:arrived", { distanceToDestinationMeters: Math.round(distanceToDestination) });
      await journeyStore.markCompleted(state.id).catch(() => null);
      unregister(state.id);
      return { arrived: true };
    }

    let offRouteMeters = 0;
    if (state.coords.length >= 2) {
      const near = nearestOnPolyline(state.coords, position, state.progressIndex, 120);
      if (near.distanceMeters < 150 && near.index >= state.progressIndex) state.progressIndex = near.index;
      offRouteMeters = near.distanceMeters;
      const tolerance = Math.max(cfg.deviationMeters, (loc.accuracy || 0) * 1.5);
      state.offRouteCount = offRouteMeters > tolerance ? state.offRouteCount + 1 : 0;
    }

    emit("journey:progress", {
      distanceToDestinationMeters: Math.round(distanceToDestination),
      offRouteMeters: Math.round(offRouteMeters),
      progressIndex: state.progressIndex,
    });
    journeyStore.saveLocation(state.id, position).catch(() => null);

    if (state.busy) return { busy: true };
    const wantsDeviation =
      state.offRouteCount >= cfg.deviationFixesRequired && now() - state.lastDeviationAt >= cfg.deviationCooldownMs;
    const moved = state.lastAssessPos ? haversineMeters(state.lastAssessPos, position) : Infinity;
    const wantsPeriodic =
      state.coords.length >= 2 && now() - state.lastAssessAt >= cfg.reassessIntervalMs && moved >= cfg.reassessMinMoveMeters;
    const wantsDirty = state.dirty && state.coords.length >= 2 && state.offRouteCount === 0;

    if (!wantsDeviation && !wantsPeriodic && !wantsDirty) return { ok: true };

    state.busy = true;
    try {
      if (wantsDeviation) {
        state.lastDeviationAt = now();
        emit("route:deviation", { offRouteMeters: Math.round(offRouteMeters) });
        await offerAlternatives(state, position, "deviation", null, emit);
        state.offRouteCount = 0;
      } else {
        const reason = wantsDirty ? "new_report" : "periodic";
        state.dirty = false;
        await reassess(state, position, reason, emit);
      }
    } finally {
      state.busy = false;
    }
    return { ok: true };
  }

  return { register, unregister, has, get, handleLocation, markDirtyNear, config: cfg };
}

// ---------------------------------------------------------------- default instance
function defaultMonitor() {
  const Journey = require("../models/Journey");
  const { getRouteAlternatives } = require("./maps.service");
  const { assessAndMerge, hourFrom } = require("./routePlanning.service");
  return createMonitor({
    planner: { getRouteAlternatives, assessAndMerge, currentHour: () => hourFrom({}) },
    journeyStore: {
      markCompleted: (id) => Journey.updateOne({ _id: id, status: "active" }, { status: "completed", endedAt: new Date() }),
      saveLocation: (id, p) => Journey.updateOne({ _id: id }, { lastLocation: { ...p, at: new Date() } }),
    },
  });
}

let instance;
const monitor = new Proxy(
  {},
  {
    get(_t, prop) {
      if (prop === "createMonitor") return createMonitor;
      instance = instance || defaultMonitor();
      return instance[prop];
    },
  },
);

module.exports = monitor;
