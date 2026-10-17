const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");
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
router.post("/", createContact);
router.put("/:id", updateContact);
router.delete("/:id", deleteContact);

module.exports = router;
