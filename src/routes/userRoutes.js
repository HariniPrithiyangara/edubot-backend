const express = require("express");
const { protect } = require("../middleware/authMiddleware");
const { createUploadMiddleware } = require("../middleware/uploadMiddleware");
const {
  updateProfile,
  changePassword,
  deleteAccount,
  uploadAvatar,
} = require("../controllers/userController");

const router = express.Router();

const avatarUpload = createUploadMiddleware({
  allowedMimeTypes: ["image/*"],
  maxSizeBytes: 5 * 1024 * 1024,
});

router.put("/update-profile", protect, updateProfile);
router.post("/change-password", protect, changePassword);
router.delete("/delete-account", protect, deleteAccount);
router.post("/upload-avatar", protect, avatarUpload.single("avatar"), uploadAvatar);

module.exports = router;
