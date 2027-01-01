const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

const environment = require("./config/environment");
const authRoutes = require("./routes/auth.routes");
const incidentRoutes = require("./routes/incident.routes");
const journeyRoutes = require("./routes/journey.routes");
const routeRoutes = require("./routes/route.routes");
const reportRoutes = require("./routes/reportRoutes");
const sosRoutes = require("./routes/sos.routes");
const safetyRoutes = require("./routes/safety.routes");
const photoRoutes = require("./routes/photo.routes");
const emergencyContactRoutes = require("./routes/emergencyContact.routes");
const errorMiddleware = require("./middleware/error.middleware");
const { globalLimiter } = require("./middleware/rateLimit.middleware");

const app = express();
app.set("trust proxy", 1); // correct client IPs behind Render/Netlify proxies for rate limiting

app.use(helmet({ crossOriginResourcePolicy: false }));

// Browsers must come from an allowed origin. Native apps send no Origin header and are allowed.
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || environment.corsOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  }),
);

if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));
// Photos arrive as base64 JSON, so this one prefix gets a larger body limit (parsed before the global 1 MB parser)
app.use("/api/photos", express.json({ limit: "9mb" }));
app.use(express.json({ limit: "1mb" }));
app.use(globalLimiter);

app.get("/", (_req, res) => {
  res.json({ success: true, message: "SafeRoute API server is operational.", healthEndpoint: "/health" });
});

app.get("/health", (_req, res) => {
  const mongoose = require("mongoose");
  res.json({
    success: true,
    message: "SafeRoute backend is running.",
    database: mongoose.connection.readyState === 1 ? "connected" : "unavailable",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/incidents", incidentRoutes);
app.use("/api/journeys", journeyRoutes);
app.use("/api/routes", routeRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/sos", sosRoutes);
app.use("/api/safety", safetyRoutes);
app.use("/api/photos", photoRoutes);
app.use("/api/emergency-contacts", emergencyContactRoutes);

app.use((_req, res) => res.status(404).json({ success: false, message: "API endpoint not found." }));
app.use(errorMiddleware);

module.exports = app;
