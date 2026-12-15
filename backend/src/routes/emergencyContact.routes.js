const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");
const { validate } = require("../middleware/validate.middleware");
const { contactCreate, contactUpdate, idParam } = require("../validation/schemas");
const {
  getContacts,
  createContact,
  updateContact,
  deleteContact,
} = require("../controllers/emergencyContact.controller");

const router = express.Router();

// All emergency contact operations require valid authentication
router.use(requireAuth);

router.get("/", getContacts);
router.post("/", validate(contactCreate), createContact);
router.put("/:id", validate(idParam, "params"), validate(contactUpdate), updateContact);
router.delete("/:id", validate(idParam, "params"), deleteContact);

module.exports = router;
