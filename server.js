const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });
const mongoose = require("mongoose");
const connectDB = require("./src/config/db");
const { validateEnv } = require("./src/config/env");
const { ensureUploadDir } = require("./src/middleware/uploadMiddleware");
const app = require("./src/app");

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  validateEnv();
  ensureUploadDir();

  // Bind HTTP port immediately so hosting health checks don't stall while DB connects
  const server = app.listen(PORT, () => {
    console.log(`✅ Server running on http://localhost:${PORT}`);
  });

  await connectDB();

  const shutdown = (signal) => {
    console.info(`Received ${signal}. Closing server gracefully...`);
    server.close(async () => {
      await mongoose.connection.close();
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
};

startServer().catch((err) => {
  console.error("❌ Failed to start server:", err.message);
  process.exit(1);
});
