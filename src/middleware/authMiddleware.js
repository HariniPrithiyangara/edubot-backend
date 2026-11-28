const jwt = require("jsonwebtoken");
const User = require("../models/User");

const USER_CACHE_TTL_MS = 60 * 1000;
const userCache = new Map();

const getCachedUser = (userId) => {
  if (process.env.NODE_ENV === "test") return null;
  const entry = userCache.get(String(userId));
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    userCache.delete(String(userId));
    return null;
  }
  return entry.user;
};

const setCachedUser = (user) => {
  if (process.env.NODE_ENV === "test" || !user?._id) return;
  userCache.set(String(user._id), {
    user,
    expiresAt: Date.now() + USER_CACHE_TTL_MS,
  });
};

const invalidateUserCache = (userId) => {
  if (!userId) return;
  userCache.delete(String(userId));
};

const JWT_ERROR_NAMES = new Set([
  "JsonWebTokenError",
  "TokenExpiredError",
  "NotBeforeError",
]);

const protect = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "No token provided" });
  }

  try {
    const token = authHeader.split(" ")[1];
    if (!token) {
      return res.status(401).json({ message: "No token provided" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    let user = getCachedUser(decoded.id);

    if (!user) {
      user = await User.findById(decoded.id).select("_id name email avatar").lean();
      if (!user) {
        return res.status(401).json({ message: "User not found" });
      }
      setCachedUser(user);
    }

    req.user = {
      id: user._id,
      _id: user._id,
      name: user.name,
      email: user.email,
      avatar: user.avatar,
    };

    return next();
  } catch (err) {
    if (JWT_ERROR_NAMES.has(err?.name)) {
      return res.status(401).json({ message: "Not authorized, invalid or expired token" });
    }
    console.error("Auth middleware database error:", err.message);
    return res.status(503).json({ message: "Temporary server connection issue. Please try again." });
  }
};

module.exports = {
  protect,
  invalidateUserCache,
};
