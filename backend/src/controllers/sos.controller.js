const SOSRecord = require("../models/SOSRecord");
const EmergencyContact = require("../models/EmergencyContact");
const Journey = require("../models/Journey");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendPushToToken, DeviceNotRegisteredError } = require("../services/notification.service");

const REPEAT_WINDOW_MS = 2 * 60 * 1000;

const shareUrlFor = ({ latitude, longitude }) =>
  `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;

function smsBodyFor(user, sos) {
  const name = user.displayName || "A SafeRoute user";
  const when = new Date(sos.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  return `EMERGENCY! ${name} needs help. Last known location: ${sos.shareUrl} (sent ${when}). Please call them or contact the police (112).`;
}

async function notifyContacts(user, sos, contacts) {
  const results = [];
  for (const contact of contacts) {
    const entry = { contactId: contact._id, name: contact.name, phone: contact.phone, channel: "sms", status: "pending_device_sms" };
    const key = User.toPhoneKey(contact.phone);
    const registered = key ? await User.findOne({ phoneKey: key, _id: { $ne: user._id } }).select("+pushToken") : null;
    if (registered?.pushToken) {
      try {
        await sendPushToToken(registered.pushToken, {
          title: "EMERGENCY ALERT",
          body: `${user.displayName || "Your contact"} needs help. Tap to see their location.`,
          data: { type: "sos", sosId: sos._id, shareUrl: sos.shareUrl },
        });
        entry.channel = "push";
        entry.status = "sent";
      } catch (error) {
        entry.channel = "push";
        entry.status = "failed";
        entry.error = String(error.message || error).slice(0, 200);
        if (error instanceof DeviceNotRegisteredError) {
          await User.updateOne({ _id: registered._id }, { $unset: { pushToken: 1 } }); // app was uninstalled
        }
      }
    }
    results.push(entry);
  }
  return results;
}

const createSOS = asyncHandler(async (req, res) => {
  const { location, journeyId, message } = req.body;

  // Repeated presses must not create a pile of records
  const recent = await SOSRecord.findOne({
    user: req.user._id,
    status: "active",
    createdAt: { $gte: new Date(Date.now() - REPEAT_WINDOW_MS) },
  });
  if (recent) {
    recent.location = { ...location, at: new Date() };
    recent.shareUrl = shareUrlFor(location);
    await recent.save();
    const contacts = await EmergencyContact.find({ user: req.user._id, enabled: true }).lean();
    return res.json({
      success: true,
      alreadyActive: true,
      sos: recent,
      contacts: contacts.map((c) => ({ name: c.name, phone: c.phone })),
      smsBody: smsBodyFor(req.user, recent),
      shareUrl: recent.shareUrl,
    });
  }

  if (journeyId && !(await Journey.exists({ _id: journeyId, user: req.user._id }))) {
    throw new ApiError(404, "Journey not found.");
  }

  const sos = await SOSRecord.create({
    user: req.user._id,
    journey: journeyId,
    location: { ...location, at: new Date() },
    message,
    shareUrl: shareUrlFor(location),
  });

  const contacts = await EmergencyContact.find({ user: req.user._id, enabled: true }).lean();
  sos.notified = await notifyContacts(req.user, sos, contacts);
  await sos.save();

  res.status(201).json({
    success: true,
    alreadyActive: false,
    sos,
    contacts: contacts.map((c) => ({ name: c.name, phone: c.phone })),
    smsBody: smsBodyFor(req.user, sos),
    shareUrl: sos.shareUrl,
    noContacts: contacts.length === 0,
  });
});

const updateSOS = asyncHandler(async (req, res) => {
  const sos = await SOSRecord.findOne({ _id: req.params.id, user: req.user._id });
  if (!sos) throw new ApiError(404, "SOS record not found.");
  if (sos.status !== "active" && req.body.status !== sos.status) throw new ApiError(409, `This SOS is already ${sos.status}.`);

  if (req.body.location && sos.status === "active") {
    sos.location = { ...req.body.location, at: new Date() };
    sos.shareUrl = shareUrlFor(req.body.location);
  }
  if (req.body.status) {
    sos.status = req.body.status;
    sos.resolvedAt = new Date();
  }
  await sos.save();
  res.json({ success: true, sos });
});

const listSOS = asyncHandler(async (req, res) => {
  const records = await SOSRecord.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(30).lean();
  res.json({ success: true, count: records.length, records });
});

const getSOS = asyncHandler(async (req, res) => {
  const sos = await SOSRecord.findOne({ _id: req.params.id, user: req.user._id }).lean();
  if (!sos) throw new ApiError(404, "SOS record not found.");
  res.json({ success: true, sos });
});

module.exports = { createSOS, updateSOS, listSOS, getSOS };
