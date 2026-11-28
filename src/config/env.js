const normalizeOrigin = (origin) => origin.trim().replace(/\/+$/, "");

const parseOrigins = (value) => {
  if (!value) return [];
  return value
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean);
};

const getAllowedOrigins = () => {
  const defaults = [
    "http://localhost:5173",
    "http://localhost:5174",
    "https://edubot-assist.vercel.app",
    "https://edubot-815x.vercel.app",
  ];

  const fromEnv = [
    ...parseOrigins(process.env.FRONTEND_URL),
    ...parseOrigins(process.env.FRONTEND_URL_LOCAL),
    ...parseOrigins(process.env.FRONTEND_URL_PROD),
  ];

  return [...new Set([...defaults, ...fromEnv])];
};

const getPrimaryFrontendUrl = () => {
  const configured =
    parseOrigins(process.env.FRONTEND_URL)[0] ||
    parseOrigins(process.env.FRONTEND_URL_PROD)[0] ||
    parseOrigins(process.env.FRONTEND_URL_LOCAL)[0];

  return configured || "https://edubot-assist.vercel.app";
};

const validateEnv = () => {
  const required = ["MONGO_URI", "JWT_SECRET"];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
};

module.exports = {
  normalizeOrigin,
  getAllowedOrigins,
  getPrimaryFrontendUrl,
  validateEnv,
};
