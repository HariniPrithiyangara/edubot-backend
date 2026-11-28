const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Chat = require("../models/chatModel");
const { invalidateUserCache } = require("../middleware/authMiddleware");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

const updateProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const name = req.body.name?.trim();
    const email = req.body.email?.trim().toLowerCase();
    const avatar = req.body.avatar;

    if (!name || !email) {
      return res.status(400).json({ message: "Name and email are required" });
    }
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: "Please provide a valid email address" });
    }

    if (email !== user.email) {
      const conflict = await User.findOne({ email, _id: { $ne: user._id } });
      if (conflict) {
        return res.status(409).json({ message: "Email is already in use by another account" });
      }
    }

    user.name = name;
    user.email = email;
    if (typeof avatar === "string" && avatar.trim()) {
      user.avatar = avatar.trim();
    }

    await user.save();
    invalidateUserCache(user._id);

    return res.json({
      message: "Profile updated successfully",
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
      },
    });
  } catch (err) {
    return next(err);
  }
};

const changePassword = async (req, res, next) => {
  try {
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword) {
      return res.status(400).json({ message: "Both old and new passwords are required" });
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return res
        .status(400)
        .json({ message: `New password must be at least ${MIN_PASSWORD_LENGTH} characters` });
    }

    const user = await User.findById(req.user.id).select("+password");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const isMatch = await bcrypt.compare(oldPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Current password is incorrect" });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();
    invalidateUserCache(user._id);

    return res.json({ message: "Password updated successfully" });
  } catch (err) {
    return next(err);
  }
};

const deleteAccount = async (req, res, next) => {
  try {
    const user = await User.findByIdAndDelete(req.user.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    await Chat.deleteMany({ user: req.user.id });
    invalidateUserCache(req.user.id);

    return res.json({ message: "Account deleted successfully" });
  } catch (err) {
    return next(err);
  }
};

const uploadAvatar = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No avatar file uploaded" });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    user.avatar = `/uploads/${req.file.filename}`;
    await user.save();
    invalidateUserCache(user._id);

    return res.json({
      message: "Avatar uploaded",
      avatar: user.avatar,
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  updateProfile,
  changePassword,
  deleteAccount,
  uploadAvatar,
};
