const mongoose = require("mongoose");
const ApiError = require("../utils/ApiError");

/** Stateful endpoints fail loudly instead of pretending to save data in memory. */
function requireDatabase(_req, _res, next) {
  if (mongoose.connection.readyState !== 1) {
    return next(new ApiError(503, "The database is unavailable right now. Your data was not saved. Please try again shortly."));
  }
  return next();
}

module.exports = { requireDatabase };
