const multer = require("multer");

const notFoundHandler = (req, res) => {
  res.status(404).json({
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

const errorHandler = (err, req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? "Uploaded file is too large. Maximum allowed size is 10 MB."
        : err.message;
    return res.status(400).json({ message });
  }

  if (err?.message === "Not allowed by CORS") {
    return res.status(403).json({ message: "Origin not allowed by CORS policy" });
  }

  if (err?.statusCode) {
    return res.status(err.statusCode).json({ message: err.message });
  }

  if (err?.name === "ValidationError") {
    return res.status(400).json({ message: err.message });
  }

  if (err?.name === "CastError") {
    return res.status(400).json({ message: "Invalid resource identifier" });
  }

  console.error("Unhandled error:", err);
  return res.status(500).json({ message: "Internal Server Error" });
};

module.exports = {
  notFoundHandler,
  errorHandler,
};
