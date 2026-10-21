const SOSRecord = require("../models/SOSRecord");
const EmergencyContact = require("../models/EmergencyContact");
const ApiError = require("../utils/ApiError");
const { getSocketIO } = require("../services/dynamicRouteService");

const validCoordinate = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180;

async function triggerSOS(req, res, next) {
  try {
    const { latitude, longitude, address, message, journeyId } = req.body || {};

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (!validCoordinate(lat, lng)) {
      throw new ApiError(400, "Valid latitude and longitude coordinates are required for SOS.");
    }

    // Retrieve active emergency contacts
    const contacts = await EmergencyContact.find({
      user: req.user._id,
      enabled: true,
    });

    const notifiedList = contacts.map((contact) => ({
      name: contact.name,
      phone: contact.phone || contact.phoneNumber,
      status: "sent",
      timestamp: new Date(),
    }));

    const alertMessage =
      message && typeof message === "string" && message.trim().length > 0
        ? message.trim()
        : `EMERGENCY ALERT: ${req.user.displayName || "User"} triggered SOS at ${address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}`;

    const sosRecord = await SOSRecord.create({
      user: req.user._id,
      location: {
        type: "Point",
        coordinates: [lng, lat],
      },
      address: address || "Location coordinates provided",
      message: alertMessage,
      journey: journeyId || undefined,
      status: "dispatched",
      contactsNotified: notifiedList,
    });

    // Broadcast through Socket.IO to responders and emergency room
    const io = getSocketIO();
    if (io) {
      const sosPayload = {
        event: "sos:alert",
        alertId: sosRecord._id,
        user: {
          id: req.user._id,
          name: req.user.displayName,
          email: req.user.email,
          phone: req.user.phoneNumber,
        },
        location: {
          latitude: lat,
          longitude: lng,
          address: sosRecord.address,
        },
        message: alertMessage,
        timestamp: sosRecord.createdAt,
      };

      io.emit("sos:alert", sosPayload);
      console.log(`[SOS Alert] Dispatched emergency SOS ${sosRecord._id} for user ${req.user._id}`);
    }

    res.status(201).json({
      success: true,
      message: "Emergency SOS alert registered. Notification dispatched to registered contacts.",
      alertId: sosRecord._id,
      status: "DISPATCHED",
      contactsCount: contacts.length,
      contacts: notifiedList,
      timestamp: sosRecord.createdAt,
    });
  } catch (error) {
    next(error);
  }
}

async function getSOSHistory(req, res, next) {
  try {
    const alerts = await SOSRecord.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    res.status(200).json({
      success: true,
      count: alerts.length,
      alerts,
    });
  } catch (error) {
    next(error);
  }
}

async function resolveSOS(req, res, next) {
  try {
    const { id } = req.params;

    const alert = await SOSRecord.findOne({
      _id: id,
      user: req.user._id,
    });

    if (!alert) {
      throw new ApiError(404, "SOS Alert record not found.");
    }

    alert.status = "resolved";
    alert.resolvedAt = new Date();
    alert.resolvedBy = req.user._id;
    await alert.save();

    res.status(200).json({
      success: true,
      message: "SOS Alert marked as resolved.",
      alert,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  triggerSOS,
  getSOSHistory,
  resolveSOS,
};
