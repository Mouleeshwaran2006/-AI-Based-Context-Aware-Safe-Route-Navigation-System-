const express = require("express");
const { requireAuth, requireRole, optionalAuth } = require("../middleware/auth.middleware");
const { validate } = require("../middleware/validate.middleware");
const { incidentLimiter } = require("../middleware/rateLimit.middleware");
const { incidentCreate, incidentReview, idParam, listQuery } = require("../validation/schemas");
const c = require("../controllers/incident.controller");

const router = express.Router();

// Public read endpoints (verified data + labelled dataset only)
router.get("/", optionalAuth, c.getNearby);
router.get("/historical", optionalAuth, validate(listQuery, "query"), c.getHistorical);
router.get("/stats", optionalAuth, c.getStats);

// Reporting requires an account; reports start as PENDING
router.post("/", requireAuth, incidentLimiter, validate(incidentCreate), c.create);
router.get("/mine", requireAuth, c.mine);

// Reviewer workflow: PENDING -> UNDER_REVIEW -> VERIFIED / REJECTED
router.get("/review/queue", requireAuth, requireRole("admin", "responder"), validate(listQuery, "query"), c.reviewQueue);
router.patch("/:id/review", requireAuth, requireRole("admin", "responder"), validate(idParam, "params"), validate(incidentReview), c.review);

module.exports = router;
