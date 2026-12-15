const { getFirebaseAdmin } = require("../config/firebase");

/**
 * Sends one Firebase Cloud Messaging push. FCM is free, but delivery is best-effort:
 * it does not prove the person saw the alert, so SOS also hands the contact list to the
 * phone so it can send an SMS from the user's own SIM.
 */
async function sendPushNotification(message) {
  const admin = getFirebaseAdmin();
  return admin.messaging().send(message);
}

async function sendPushToToken(token, { title, body, data = {} }) {
  return sendPushNotification({
    token,
    notification: { title, body },
    data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
    android: { priority: "high" },
    apns: { headers: { "apns-priority": "10" } },
  });
}

module.exports = { sendPushNotification, sendPushToToken };
