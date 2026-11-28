const fs = require("fs");
const pdfParse = require("pdf-parse");
const Chat = require("../models/chatModel");
const { generateTutorReply, streamTutorReply } = require("../services/aiService");
const { extractTextFromImage } = require("../services/ocrService");
const { removeFileQuietly } = require("../middleware/uploadMiddleware");

const HISTORY_CONTEXT_LIMIT = 8;
const MAX_PDF_PROMPT_CHARS = 4000;
const GREETINGS_REGEX = /^(hi|hello|hey|yo|sup|ok|okay|thanks|thank you|good morning|good evening)[!.\s]*$/i;

const buildSessionFilter = (userId, sessionId) => {
  if (!sessionId) return { user: userId };
  if (sessionId === "default") {
    return {
      user: userId,
      $or: [{ sessionId: "default" }, { sessionId: { $exists: false } }],
    };
  }
  return { user: userId, sessionId };
};

const loadSessionHistory = async (userId, sessionId) => {
  const query = Chat.find(buildSessionFilter(userId, sessionId));
  if (!query || typeof query.sort !== "function") return [];
  const recentChats = await query.sort({ timestamp: -1 }).limit(HISTORY_CONTEXT_LIMIT).lean();
  return Array.isArray(recentChats) ? recentChats.reverse() : [];
};

const extractSessionTitle = (messages = []) => {
  for (const msg of messages) {
    if (msg.sender !== "user" || !msg.message) continue;
    const cleaned = msg.message.replace(/^\[.*?\]\s*/, "").replace(/[#*`]/g, "").trim();
    if (!cleaned || GREETINGS_REGEX.test(cleaned)) continue;
    if (cleaned.split(/\s+/).length >= 2 || cleaned.length >= 10) {
      const words = cleaned.split(/\s+/).slice(0, 5).join(" ");
      return words.length > 36 ? `${words.slice(0, 36)}...` : words;
    }
  }
  return "New Study Session";
};

/**
 * SSE streaming chat – tokens appear in real-time on the frontend.
 * Falls back to non-streaming if something goes wrong setting up SSE.
 */
const chatWithMistral = async (req, res) => {
  const text = req.body.text?.trim();
  const subject = req.body.subject?.trim() || "general";
  const sessionId = req.body.sessionId?.trim() || "default";

  if (!text) {
    return res.status(400).json({ message: "Message text is required." });
  }

  try {
    const history = await loadSessionHistory(req.user.id, sessionId);

    // Save user message immediately (don't block on AI)
    Chat.create({
      user: req.user.id,
      sessionId,
      sender: "user",
      message: `[${subject}] ${text}`,
    }).catch(() => {});

    // Check if client wants streaming
    const wantsStream = req.headers.accept === "text/event-stream";

    if (wantsStream) {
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

      if (fullReply) {
        Chat.create({
          user: req.user.id,
          sessionId,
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
      sessionId,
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
    const sessionId = req.query.sessionId?.trim();
    const chats = await Chat.find(buildSessionFilter(req.user.id, sessionId))
      .sort({ timestamp: 1 })
      .lean();
    return res.json(chats);
  } catch (error) {
    return next(error);
  }
};

const getChatSessions = async (req, res, next) => {
  try {
    const chats = await Chat.find({ user: req.user.id })
      .sort({ timestamp: 1 })
      .lean();

    const groups = new Map();
    for (const chat of chats) {
      const sid = chat.sessionId || "default";
      if (!groups.has(sid)) {
        groups.set(sid, []);
      }
      groups.get(sid).push(chat);
    }

    const sessions = Array.from(groups.entries())
      .map(([sid, msgs]) => ({
        sessionId: sid,
        title: extractSessionTitle(msgs),
        messageCount: msgs.length,
        lastMessageAt: msgs[msgs.length - 1]?.timestamp || new Date(),
      }))
      .sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));

    return res.json(sessions);
  } catch (error) {
    return next(error);
  }
};

const deleteChatSession = async (req, res, next) => {
  try {
    const sessionId = req.params.sessionId?.trim();
    if (!sessionId) {
      return res.status(400).json({ message: "Session ID is required." });
    }
    await Chat.deleteMany(buildSessionFilter(req.user.id, sessionId));
    return res.json({ message: "Session deleted" });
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
  const sessionId = req.body.sessionId?.trim() || "default";

  try {
    const parsedText = await extractTextFromImage(imagePath);
    if (!parsedText) {
      return res.status(400).json({ message: "No readable text found in the uploaded image." });
    }

    const history = await loadSessionHistory(req.user.id, sessionId);

    await Chat.create({
      user: req.user.id,
      sessionId,
      sender: "user",
      message: `[Image - ${subject}]: ${parsedText}`,
    });

    const botReply = await generateTutorReply({
      prompt: `Analyze and solve or explain the text extracted from this image:\n\n${parsedText}`,
      subject,
      history,
    });

    await Chat.create({
      user: req.user.id,
      sessionId,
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
  const sessionId = req.body.sessionId?.trim() || "default";

  try {
    const fileData = await fs.promises.readFile(pdfPath);
    const pdfData = await pdfParse(fileData);
    const parsedText = pdfData.text?.trim() || "";

    if (!parsedText) {
      return res.status(400).json({ message: "No extractable text found in PDF." });
    }

    const history = await loadSessionHistory(req.user.id, sessionId);

    await Chat.create({
      user: req.user.id,
      sessionId,
      sender: "user",
      message: `[PDF - ${subject}]: ${parsedText.slice(0, 1000)}${parsedText.length > 1000 ? "..." : ""}`,
    });

    const botReply = await generateTutorReply({
      prompt: `Analyze, summarize, or solve the questions/content in this uploaded PDF:\n\n${parsedText.slice(0, MAX_PDF_PROMPT_CHARS)}`,
      subject,
      history,
    });

    await Chat.create({
      user: req.user.id,
      sessionId,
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
  getChatSessions,
  deleteChatSession,
  clearChatHistory,
  imageQuestionHandler,
  pdfQuestionHandler,
};
