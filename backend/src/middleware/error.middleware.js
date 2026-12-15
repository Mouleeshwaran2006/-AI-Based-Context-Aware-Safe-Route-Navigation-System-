/** Central error handler: consistent JSON, no internals leaked on 5xx. */
function errorMiddleware(err, req, res, next) {
  if (res.headersSent) return next(err);

  // Malformed JSON bodies / oversized payloads from body-parser
  const statusCode = err.statusCode || (err.type === "entity.parse.failed" ? 400 : err.type === "entity.too.large" ? 413 : 500);
  if (statusCode >= 500 && process.env.NODE_ENV !== "test") console.error(err);

  let message = err.message || "Request failed.";
  if (statusCode === 500) message = "Internal server error.";
  if (err.type === "entity.parse.failed") message = "Request body is not valid JSON.";
  if (err.type === "entity.too.large") message = "Request body is too large.";
  if (err.name === "CastError") message = "Invalid identifier.";

  res.status(err.name === "CastError" ? 400 : statusCode).json({ success: false, message });
}

module.exports = errorMiddleware;
