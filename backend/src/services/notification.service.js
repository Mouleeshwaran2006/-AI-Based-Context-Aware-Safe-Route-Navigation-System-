const { getFirebaseAdmin } = require("../config/firebase");

/**
 * Sends a Firebase Cloud Messaging push notification.
 * Requires a valid FCM message object with a device token.
 * This wrapper does NOT handle retries or delivery confirmation.
 */
async function sendPushNotification(message) {
  const admin = getFirebaseAdmin();
  return admin.messaging().send(message);
}

module.exports = { sendPushNotification };
