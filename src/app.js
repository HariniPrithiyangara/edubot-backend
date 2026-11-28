const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");

const { getAllowedOrigins, normalizeOrigin } = require("./config/env");
const { ensureConnected } = require("./config/db");
const { UPLOAD_DIR } = require("./middleware/uploadMiddleware");
const { notFoundHandler, errorHandler } = require("./middleware/errorMiddleware");

const authRoutes = require("./routes/authRoutes");
const chatRoutes = require("./routes/chatRoutes");
const userRoutes = require("./routes/userRoutes");

const app = express();

app.set("trust proxy", 1);
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

const allowedOrigins = getAllowedOrigins();
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(normalizeOrigin(origin))) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static(UPLOAD_DIR));

const isTestEnv = process.env.NODE_ENV === "test";

// Wait briefly if DB is connecting on cold boot; fail fast with 503 if unreachable
const requireDatabase = async (req, res, next) => {
  if (isTestEnv || mongoose.connection.readyState === 1) {
    return next();
  }
  const connected = await ensureConnected(4000);
  if (connected && mongoose.connection.readyState === 1) {
    return next();
  }
  return res.status(503).json({
    message: "Database is currently unavailable. Please verify MONGO_URI and Atlas network access.",
  });
};

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 1000 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many authentication attempts. Please try again later." },
});

const chatLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: isTestEnv ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many messages sent. Please slow down briefly." },
});

app.use("/api/auth", authLimiter, requireDatabase, authRoutes);
app.use("/api/chat", chatLimiter, requireDatabase, chatRoutes);
app.use("/api/user", requireDatabase, userRoutes);

app.get("/", (req, res) => {
  res.send("✅ EduBot backend is running!");
});

app.get("/api/health", (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? "ok" : "degraded",
    database: dbReady ? "connected" : "disconnected",
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
