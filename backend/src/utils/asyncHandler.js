/**
 * Wraps an async Express handler so any rejected promise is forwarded to next(err).
 * Eliminates repetitive try/catch blocks in controllers.
 */
function asyncHandler(handler) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;
