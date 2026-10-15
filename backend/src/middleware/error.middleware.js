/**
 * Central error handler — always returns a consistent JSON shape.
 * Never exposes raw error details for 500s.
 */
function errorMiddleware(err, req, res, next) {
  console.error(err);

  if (res.headersSent) {
    return next(err);
  }

  const statusCode = err.statusCode || 500;

  res.status(statusCode).json({
    success: false,
    message:
      statusCode === 500
        ? "Internal server error."
        : err.message || "Request failed.",
  });
}

module.exports = errorMiddleware;
