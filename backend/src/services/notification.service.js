const environment = require("../config/environment");

const EXPO_TOKEN = /^Expo(nent)?PushToken\[[^\]]+\]$/;

/** Thrown when the push provider says this device can never receive pushes again (app uninstalled). */
class DeviceNotRegisteredError extends Error {}

async function sendViaExpo(token, { title, body, data }) {
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (environment.expoAccessToken) headers.Authorization = `Bearer ${environment.expoAccessToken}`;

  const response = await fetch(environment.expoPushUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ to: token, title, body, data, sound: "default", priority: "high", channelId: "sos" }),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Expo push service returned HTTP ${response.status}`);

  const ticket = Array.isArray(payload?.data) ? payload.data[0] : payload?.data;
  if (ticket?.status === "ok") return ticket.id;
  if (ticket?.details?.error === "DeviceNotRegistered") throw new DeviceNotRegisteredError(ticket.message);
  throw new Error(ticket?.message || "Expo push service rejected the notification");
}

async function sendViaFcm(token, { title, body, data }) {
  const { getFirebaseAdmin } = require("../config/firebase");
  return getFirebaseAdmin().messaging().send({
    token,
    notification: { title, body },
    data,
    android: { priority: "high" },
    apns: { headers: { "apns-priority": "10" } },
  });
}

/**
 * Push delivery is best effort and never proves the person saw the alert, which is why SOS also
 * hands the contact list to the phone so it can send an SMS from the user's own SIM.
 */
async function sendPushToToken(token, { title, body, data = {} }) {
  const stringData = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]));
  const message = { title, body, data: stringData };
  return EXPO_TOKEN.test(token) ? sendViaExpo(token, message) : sendViaFcm(token, message);
}

module.exports = { sendPushToToken, DeviceNotRegisteredError, EXPO_TOKEN };
