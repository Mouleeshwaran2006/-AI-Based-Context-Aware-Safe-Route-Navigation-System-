const ApiError = require("../utils/ApiError");

function formatIssues(error) {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`)
    .join("; ");
}

/** validate(schema, "body" | "query" | "params") replaces the input with the parsed (typed, trimmed) value. */
function validate(schema, source = "body") {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return next(new ApiError(400, `Invalid input - ${formatIssues(result.error)}`));
    }
    // Express 5 makes req.query read-only; store parsed value in a stable place for all sources.
    req.valid = { ...(req.valid || {}), [source]: result.data };
    if (source === "body") req.body = result.data;
    return next();
  };
}

module.exports = { validate };
