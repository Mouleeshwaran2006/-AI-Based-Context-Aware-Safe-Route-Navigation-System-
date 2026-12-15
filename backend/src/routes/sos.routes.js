const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");
const { validate } = require("../middleware/validate.middleware");
const { sosLimiter } = require("../middleware/rateLimit.middleware");
const { sosCreate, sosUpdate, idParam } = require("../validation/schemas");
const c = require("../controllers/sos.controller");

const router = express.Router();
router.use(requireAuth);

router.post("/", sosLimiter, validate(sosCreate), c.createSOS);
router.get("/", c.listSOS);
router.get("/:id", validate(idParam, "params"), c.getSOS);
router.patch("/:id", sosLimiter, validate(idParam, "params"), validate(sosUpdate), c.updateSOS);

module.exports = router;
