const dns = require("dns");
const mongoose = require("mongoose");

if (process.platform === "win32") {
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
}

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 1500;

let activeConnectPromise = null;
let dnsConfigured = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const configureDnsIfNeeded = (uri) => {
  if (dnsConfigured) return;
  if (process.platform === "win32" && uri?.startsWith("mongodb+srv://")) {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
    dnsConfigured = true;
  }
};

const attemptConnect = async (uri) => {
  configureDnsIfNeeded(uri);

  const options = {
    serverSelectionTimeoutMS: 8000,
  };

  try {
    await mongoose.connect(uri, options);
    return true;
  } catch (error) {
    if (error?.message?.includes("querySrv")) {
      dns.setServers(["8.8.8.8", "1.1.1.1"]);
      dnsConfigured = true;
      await mongoose.connect(uri, options);
      return true;
    }
    throw error;
  }
};

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) return true;
  if (activeConnectPromise) return activeConnectPromise;

  const uri = process.env.MONGO_URI;
  activeConnectPromise = (async () => {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        await attemptConnect(uri);
        console.log("✅ MongoDB connected");
        return true;
      } catch (error) {
        console.error(
          `MongoDB connection attempt ${attempt}/${MAX_RETRIES} failed:`,
          error.message
        );
        if (attempt < MAX_RETRIES) {
          await sleep(RETRY_DELAY_MS);
        }
      }
    }
    return false;
  })().finally(() => {
    activeConnectPromise = null;
  });

  return activeConnectPromise;
};

const ensureConnected = async (timeoutMs = 5000) => {
  if (mongoose.connection.readyState === 1) return true;
  const connectPromise = connectDB();
  const timeoutPromise = sleep(timeoutMs).then(() => false);
  return Promise.race([connectPromise, timeoutPromise]);
};

module.exports = connectDB;
module.exports.ensureConnected = ensureConnected;
