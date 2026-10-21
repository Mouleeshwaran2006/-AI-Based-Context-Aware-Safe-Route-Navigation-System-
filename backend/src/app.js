const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

const authRoutes = require("./routes/auth.routes");
const incidentRoutes = require("./routes/incident.routes");
const journeyRoutes = require("./routes/journey.routes");
const routeRoutes = require("./routes/route.routes");
const sosRoutes = require("./routes/sos.routes");
const emergencyContactRoutes = require("./routes/emergencyContact.routes");
const errorMiddleware = require("./middleware/error.middleware");

const app = express();

// Security headers
app.use(helmet());

// CORS — only allow the configured frontend origin
app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN || "http://localhost:8081",
  })
);

// Request logging in development
if (process.env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

// Body parsing — limit request size
app.use(express.json({ limit: "100kb" }));

// Root endpoint
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "SafeRoute API server is operational.",
    healthEndpoint: "/health",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
  });
});

// Health check — does not require auth or DB
app.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "SafeRoute backend is running.",
    timestamp: new Date().toISOString(),
  });
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/incidents", incidentRoutes);
app.use("/api/reports", incidentRoutes);
app.use("/api/journeys", journeyRoutes);
app.use("/api/routes", routeRoutes);
app.use("/api/sos", sosRoutes);
app.use("/api/emergency-contacts", emergencyContactRoutes);
app.use("/api/contacts", emergencyContactRoutes);

// 404 for unmatched routes
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found.",
  });
});

// Central error handler (must be last)
app.use(errorMiddleware);

module.exports = app;
