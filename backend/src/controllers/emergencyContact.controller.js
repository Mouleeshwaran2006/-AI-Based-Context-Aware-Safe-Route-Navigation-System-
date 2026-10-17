const mongoose = require("mongoose");
const EmergencyContact = require("../models/EmergencyContact");

/**
 * GET /api/emergency-contacts
 * Retrieve all emergency contacts belonging to the signed-in user.
 */
async function getContacts(req, res, next) {
  try {
    const contacts = await EmergencyContact.find({ user: req.user._id }).sort({
      createdAt: -1,
    });

    res.status(200).json({
      success: true,
      count: contacts.length,
      contacts,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/emergency-contacts
 * Add a new emergency contact for the signed-in user.
 */
async function createContact(req, res, next) {
  try {
    const { name, phone, phoneNumber, relationship, enabled } = req.body;
    const finalPhone = phone || phoneNumber;

    if (!name || !finalPhone) {
      return res.status(400).json({
        success: false,
        message: "Name and phone number are required.",
      });
    }

    const contact = await EmergencyContact.create({
      user: req.user._id,
      name,
      phone: finalPhone,
      relationship: relationship || "Other",
      enabled: enabled !== undefined ? Boolean(enabled) : true,
    });

    res.status(201).json({
      success: true,
      message: "Emergency contact created successfully.",
      contact,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PUT /api/emergency-contacts/:id
 * Update an existing emergency contact.
 * Strictly scoped to the authenticated user.
 */
async function updateContact(req, res, next) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid contact ID format.",
      });
    }

    const { name, phone, phoneNumber, relationship, enabled } = req.body;
    const updateData = {};

    if (name !== undefined) updateData.name = name;
    if (phone !== undefined) updateData.phone = phone;
    if (phoneNumber !== undefined) updateData.phoneNumber = phoneNumber;
    if (relationship !== undefined) updateData.relationship = relationship;
    if (enabled !== undefined) updateData.enabled = Boolean(enabled);

    // Filter strictly by both _id and user to prevent unauthorized access
    const contact = await EmergencyContact.findOneAndUpdate(
      { _id: id, user: req.user._id },
      { $set: updateData },
      { returnDocument: "after", runValidators: true }
    );

    if (!contact) {
      return res.status(404).json({
        success: false,
        message: "Emergency contact not found or access denied.",
      });
    }

    res.status(200).json({
      success: true,
      message: "Emergency contact updated successfully.",
      contact,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/emergency-contacts/:id
 * Delete an emergency contact.
 * Strictly scoped to the authenticated user.
 */
async function deleteContact(req, res, next) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid contact ID format.",
      });
    }

    // Filter strictly by both _id and user to prevent unauthorized deletion
    const contact = await EmergencyContact.findOneAndDelete({
      _id: id,
      user: req.user._id,
    });

    if (!contact) {
      return res.status(404).json({
        success: false,
        message: "Emergency contact not found or access denied.",
      });
    }

    res.status(200).json({
      success: true,
      message: "Emergency contact deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getContacts,
  createContact,
  updateContact,
  deleteContact,
};
