function generateToken(payload, secret = process.env.JWT_SECRET || "safe-route-default-secret") {
  // Simple token generation helper for local sessions / testing
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 7 * 86400 })).toString("base64url");
  return `${header}.${claims}.signature`;
}

module.exports = generateToken;
