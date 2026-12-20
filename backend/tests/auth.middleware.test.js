const test = require("node:test");
const assert = require("node:assert/strict");
const environment = require("../src/config/environment");

const firebaseConfigPath = require.resolve("../src/config/firebase");
const originalFirebaseConfig = require.cache[firebaseConfigPath];
let tokenClaims = {};

require.cache[firebaseConfigPath] = {
  id: firebaseConfigPath,
  filename: firebaseConfigPath,
  loaded: true,
  exports: {
    getFirebaseAuth: () => ({
      verifyIdToken: async (token) => tokenClaims[token],
    }),
  },
};

environment.allowInsecureDevAuth = false;
const { verifyIdToken } = require("../src/middleware/auth.middleware");

test.after(() => {
  if (originalFirebaseConfig) {
    require.cache[firebaseConfigPath] = originalFirebaseConfig;
  } else {
    delete require.cache[firebaseConfigPath];
  }
});

test("authenticated API tokens must have a verified email", async () => {
  tokenClaims = {
    pending: {
      uid: "pending-user",
      email: "pending@example.com",
      email_verified: false,
    },
    verified: {
      uid: "verified-user",
      email: "verified@example.com",
      email_verified: true,
    },
  };

  await assert.rejects(verifyIdToken("pending"), {
    statusCode: 403,
    message: "Please verify your email address before using SafeRoute.",
  });
  assert.deepEqual(await verifyIdToken("verified"), {
    uid: "verified-user",
    email: "verified@example.com",
    name: undefined,
  });
});
