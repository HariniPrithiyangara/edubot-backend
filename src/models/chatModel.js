const mongoose = require("mongoose");

const chatSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  sessionId: {
    type: String,
    default: "default",
    index: true,
  },
  sender: {
    type: String,
    enum: ["user", "bot"],
    required: true,
  },
  message: {
    type: String,
    required: true,
  },
  timestamp: {
    type: Date,
    default: Date.now,
    index: true,
  },
});

chatSchema.index({ user: 1, timestamp: 1 });
chatSchema.index({ user: 1, sessionId: 1, timestamp: 1 });

module.exports = mongoose.model("Chat", chatSchema);
