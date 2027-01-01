const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

const json429 = (message) => (_req, res) =>
  res.status(429).json({ success: false, message });

const make = ({ windowMs, limit, message, perUser = false }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    keyGenerator: (req) =>
      perUser && req.user ? `u:${req.user._id}` : ipKeyGenerator(req.ip || ""),
    handler: json429(message),
  });

module.exports = {
  globalLimiter: make({ windowMs: 60_000, limit: 300, message: "Too many requests. Please slow down." }),
  // Route calculation hits free third-party services: keep it modest per client
  routingLimiter: make({ windowMs: 60_000, limit: 20, message: "Too many route requests. Please wait a minute." }),
  geocodeLimiter: make({ windowMs: 60_000, limit: 30, message: "Too many address searches. Please wait a minute." }),
  incidentLimiter: make({ windowMs: 60 * 60_000, limit: 10, perUser: true, message: "Report limit reached. Please try again later." }),
  // Free database: keep uploads modest per person per day
  photoLimiter: make({ windowMs: 24 * 60 * 60_000, limit: 20, perUser: true, message: "Daily photo upload limit reached." }),
  sosLimiter: make({ windowMs: 60_000, limit: 10, perUser: true, message: "Too many SOS requests." }),
};
