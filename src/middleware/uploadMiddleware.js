const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

const UPLOAD_DIR = path.resolve(process.cwd(), "uploads");

const ensureUploadDir = () => {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
};

const createDiskStorage = () =>
  multer.diskStorage({
    destination: (req, file, cb) => {
      try {
        ensureUploadDir();
        cb(null, UPLOAD_DIR);
      } catch (err) {
        cb(err);
      }
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const uniqueName = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`;
      cb(null, uniqueName);
    },
  });

const createUploadMiddleware = ({ allowedMimeTypes, maxSizeBytes = 10 * 1024 * 1024 }) =>
  multer({
    storage: createDiskStorage(),
    limits: { fileSize: maxSizeBytes },
    fileFilter: (req, file, cb) => {
      const isAllowed = allowedMimeTypes.some((type) =>
        type.endsWith("/*")
          ? file.mimetype.startsWith(type.slice(0, -1))
          : file.mimetype === type
      );

      if (!isAllowed) {
        const error = new Error("Unsupported file type.");
        error.statusCode = 400;
        return cb(error);
      }
      return cb(null, true);
    },
  });

const removeFileQuietly = async (filePath) => {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch {
    // Ignore missing/already removed temp files
  }
};

module.exports = {
  UPLOAD_DIR,
  ensureUploadDir,
  createUploadMiddleware,
  removeFileQuietly,
};
