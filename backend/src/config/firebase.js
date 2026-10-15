const admin = require("firebase-admin");
const environment = require("./environment");

let firebaseApp = null;

function getFirebaseAdmin() {
  if (firebaseApp) {
    return firebaseApp;
  }

  const { firebaseProjectId, firebaseClientEmail, firebasePrivateKey } =
    environment;

  if (!firebaseProjectId || !firebaseClientEmail || !firebasePrivateKey) {
    throw new Error(
      "Firebase Admin environment variables are not configured. " +
        "Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY in backend/.env."
    );
  }

  firebaseApp = admin.initializeApp({
    credential: admin.credential.cert({
      projectId: firebaseProjectId,
      clientEmail: firebaseClientEmail,
      privateKey: firebasePrivateKey.replace(/\\n/g, "\n"),
    }),
  });

  return firebaseApp;
}

module.exports = { getFirebaseAdmin };
