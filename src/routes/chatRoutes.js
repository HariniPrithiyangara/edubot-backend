const express = require("express");
const {
  chatWithMistral,
  getChatHistory,
  getChatSessions,
  deleteChatSession,
  clearChatHistory,
  imageQuestionHandler,
  pdfQuestionHandler,
} = require("../controllers/chatController");
const { protect } = require("../middleware/authMiddleware");
const { createUploadMiddleware } = require("../middleware/uploadMiddleware");

const router = express.Router();

const imageUpload = createUploadMiddleware({
  allowedMimeTypes: ["image/*"],
  maxSizeBytes: 10 * 1024 * 1024,
});

const pdfUpload = createUploadMiddleware({
  allowedMimeTypes: ["application/pdf"],
  maxSizeBytes: 10 * 1024 * 1024,
});

router.post("/", protect, chatWithMistral);
router.get("/history", protect, getChatHistory);
router.delete("/history", protect, clearChatHistory);
router.get("/sessions", protect, getChatSessions);
router.delete("/sessions/:sessionId", protect, deleteChatSession);
router.post("/image", protect, imageUpload.single("image"), imageQuestionHandler);
router.post("/pdf", protect, pdfUpload.single("pdf"), pdfQuestionHandler);

module.exports = router;
