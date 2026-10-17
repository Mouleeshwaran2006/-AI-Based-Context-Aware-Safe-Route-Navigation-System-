const admin = require("firebase-admin");
const { getAuth } = require("firebase-admin/auth");

let firebaseApp;

function getFirebaseAdmin() {
  if (!firebaseApp) {
    const {
      FIREBASE_PROJECT_ID,
      FIREBASE_CLIENT_EMAIL,
      FIREBASE_PRIVATE_KEY,
    } = process.env;

    if (
      !FIREBASE_PROJECT_ID ||
      !FIREBASE_CLIENT_EMAIL ||
      !FIREBASE_PRIVATE_KEY
    ) {
      throw new Error("Firebase Admin credentials are missing.");
    }

    const certFn = admin.cert || (admin.credential && admin.credential.cert);
    if (!certFn) {
      throw new Error("Firebase Admin cert function is not available.");
    }

    firebaseApp = admin.initializeApp({
      credential: certFn({
        projectId: FIREBASE_PROJECT_ID,
        clientEmail: FIREBASE_CLIENT_EMAIL,
        privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      }),
    });

    // Provide backward-compatible .auth() method on the initialized app instance
    if (!firebaseApp.auth) {
      firebaseApp.auth = () => getAuth(firebaseApp);
    }
  }

  return firebaseApp;
}

function getFirebaseAuth() {
  const app = getFirebaseAdmin();
  return getAuth(app);
}

module.exports = { getFirebaseAdmin, getFirebaseAuth };
