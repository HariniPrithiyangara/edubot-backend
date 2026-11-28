const fs = require("fs");
const pdfParse = require("pdf-parse");
const Chat = require("../models/chatModel");
const { generateTutorReply, streamTutorReply } = require("../services/aiService");
const { extractTextFromImage } = require("../services/ocrService");
const { removeFileQuietly } = require("../middleware/uploadMiddleware");

const HISTORY_CONTEXT_LIMIT = 8;
const MAX_PDF_PROMPT_CHARS = 4000;

/**
 * SSE streaming chat – tokens appear in real-time on the frontend.
 * Falls back to non-streaming if something goes wrong setting up SSE.
 */
const chatWithMistral = async (req, res) => {
  const text = req.body.text?.trim();
  const subject = req.body.subject?.trim() || "general";

  if (!text) {
    return res.status(400).json({ message: "Message text is required." });
  }

  try {
    const recentChats = await Chat.find({ user: req.user.id })
      .sort({ timestamp: -1 })
      .limit(HISTORY_CONTEXT_LIMIT)
      .lean();
    const history = recentChats.reverse();

    // Save user message immediately (don't block on AI)
    Chat.create({
      user: req.user.id,
      sender: "user",
      message: `[${subject}] ${text}`,
    }).catch(() => {});

    // Check if client wants streaming
    const wantsStream = req.headers.accept === "text/event-stream";

    if (wantsStream) {
      // Set SSE headers
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });

      const fullReply = await streamTutorReply({
        prompt: text,
        subject,
        history,
        res,
      });

      // Save bot reply to DB (non-blocking)
      if (fullReply) {
        Chat.create({
          user: req.user.id,
          sender: "bot",
          message: fullReply,
        }).catch(() => {});
      }
      return;
    }

    // Non-streaming fallback
    const botReply = await generateTutorReply({
      prompt: text,
      subject,
      history,
    });

    await Chat.create({
      user: req.user.id,
      sender: "bot",
      message: botReply,
    });

    return res.json({ botReply });
  } catch (error) {
    console.error("chatWithMistral error:", error.message);
    const status = error.statusCode || 502;
    if (!res.headersSent) {
      return res.status(status).json({
        message: error.message || "AI service is temporarily unavailable.",
        botReply: "AI is currently busy or unavailable. Please try again in a few seconds.",
      });
    }
  }
};

const getChatHistory = async (req, res, next) => {
  try {
    const chats = await Chat.find({ user: req.user.id }).sort({ timestamp: 1 }).lean();
    return res.json(chats);
  } catch (error) {
    return next(error);
  }
};

const clearChatHistory = async (req, res, next) => {
  try {
    await Chat.deleteMany({ user: req.user.id });
    return res.json({ message: "Chat history cleared" });
  } catch (error) {
    return next(error);
  }
};

const imageQuestionHandler = async (req, res) => {
  const imagePath = req.file?.path;
  if (!imagePath) {
    return res.status(400).json({ message: "Please attach an image file." });
  }

  const subject = req.body.subject?.trim() || "general";

  try {
    const parsedText = await extractTextFromImage(imagePath);
    if (!parsedText) {
      return res.status(400).json({ message: "No readable text found in the uploaded image." });
    }

    await Chat.create({
      user: req.user.id,
      sender: "user",
      message: `[Image - ${subject}]: ${parsedText}`,
    });

    const botReply = await generateTutorReply({
      prompt: parsedText,
      subject,
    });

    await Chat.create({
      user: req.user.id,
      sender: "bot",
      message: botReply,
    });

    return res.json({ botReply });
  } catch (error) {
    console.error("imageQuestionHandler error:", error.message);
    const status = error.statusCode || 502;
    return res.status(status).json({
      message: error.message || "Failed to analyze image.",
      botReply: "Unable to process the image right now. Please try again shortly.",
    });
  } finally {
    await removeFileQuietly(imagePath);
  }
};

const pdfQuestionHandler = async (req, res) => {
  const pdfPath = req.file?.path;
  if (!pdfPath) {
    return res.status(400).json({ message: "Please attach a PDF file." });
  }

  const subject = req.body.subject?.trim() || "general";

  try {
    const fileData = await fs.promises.readFile(pdfPath);
    const pdfData = await pdfParse(fileData);
    const parsedText = pdfData.text?.trim() || "";

    if (!parsedText) {
      return res.status(400).json({ message: "No extractable text found in PDF." });
    }

    await Chat.create({
      user: req.user.id,
      sender: "user",
      message: `[PDF - ${subject}]: ${parsedText.slice(0, 1000)}${parsedText.length > 1000 ? "..." : ""}`,
    });

    const botReply = await generateTutorReply({
      prompt: parsedText.slice(0, MAX_PDF_PROMPT_CHARS),
      subject,
    });

    await Chat.create({
      user: req.user.id,
      sender: "bot",
      message: botReply,
    });

    return res.json({ botReply });
  } catch (error) {
    console.error("pdfQuestionHandler error:", error.message);
    const status = error.statusCode || 502;
    return res.status(status).json({
      message: error.message || "Failed to process PDF.",
      botReply: "Unable to process the PDF right now. Please try again shortly.",
    });
  } finally {
    await removeFileQuietly(pdfPath);
  }
};

module.exports = {
  chatWithMistral,
  getChatHistory,
  clearChatHistory,
  imageQuestionHandler,
  pdfQuestionHandler,
};
