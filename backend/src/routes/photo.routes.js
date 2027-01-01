const express = require("express");
const { requireAuth, optionalAuth, requireRole } = require("../middleware/auth.middleware");
const { requireDatabase } = require("../middleware/database.middleware");
const { validate } = require("../middleware/validate.middleware");
const { photoLimiter } = require("../middleware/rateLimit.middleware");
const { photoUpload, photosAlongRoute, photoReview, idParam, listQuery } = require("../validation/schemas");
const c = require("../controllers/photo.controller");

const router = express.Router();
router.use(requireDatabase);

router.post("/", requireAuth, photoLimiter, validate(photoUpload), c.upload);
router.get("/mine", requireAuth, c.mine);
router.post("/along-route", optionalAuth, validate(photosAlongRoute), c.alongRoute);

// Moderation
router.get("/review/queue", requireAuth, requireRole("admin", "responder"), validate(listQuery, "query"), c.reviewQueue);
router.patch("/:id/review", requireAuth, requireRole("admin", "responder"), validate(idParam, "params"), validate(photoReview), c.review);

// Binary images: public when approved, otherwise owner/reviewer only (Authorization header)
router.get("/:id/thumb", optionalAuth, validate(idParam, "params"), c.thumb);
router.get("/:id/image", optionalAuth, validate(idParam, "params"), c.image);

router.post("/:id/flag", requireAuth, validate(idParam, "params"), c.flag);
router.delete("/:id", requireAuth, validate(idParam, "params"), c.remove);

module.exports = router;
