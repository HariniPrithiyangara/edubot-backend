const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const request = require("supertest");
const mongoose = require("mongoose");

process.env.JWT_SECRET = "test-jwt-secret-key";
process.env.FRONTEND_URL = "https://edubot-assist.vercel.app";

jest.mock("../src/models/User");
jest.mock("../src/models/chatModel");
jest.mock("../src/services/aiService", () => ({
  generateTutorReply: jest.fn(),
}));
jest.mock("../src/services/ocrService", () => ({
  extractTextFromImage: jest.fn(),
}));

const User = require("../src/models/User");
const Chat = require("../src/models/chatModel");
const { generateTutorReply } = require("../src/services/aiService");
const { extractTextFromImage } = require("../src/services/ocrService");
const generateToken = require("../src/utils/generateToken");
const app = require("../src/app");

const mockSelect = (resolvedValue) => {
  const leanFn = jest.fn().mockResolvedValue(resolvedValue);
  const selectResult = Promise.resolve(resolvedValue);
  selectResult.lean = leanFn;
  return {
    select: jest.fn().mockReturnValue(selectResult),
  };
};

describe("EduBot Backend API", () => {
  const userId = "507f1f77bcf86cd799439011";
  let validToken;

  beforeEach(() => {
    jest.clearAllMocks();
    validToken = generateToken(userId);
  });

  describe("Health & CORS", () => {
    it("GET / returns running status", async () => {
      const res = await request(app).get("/");
      expect(res.statusCode).toBe(200);
      expect(res.text).toContain("EduBot backend is running");
    });

    it("GET /api/health reports database state", async () => {
      const res = await request(app).get("/api/health");
      expect([200, 503]).toContain(res.statusCode);
      expect(res.body).toHaveProperty("status");
      expect(res.body).toHaveProperty("database");
    });

    it("GET /api/unknown returns 404 JSON", async () => {
      const res = await request(app).get("/api/unknown");
      expect(res.statusCode).toBe(404);
      expect(res.body.message).toContain("Route not found");
    });

    it("Allows configured FRONTEND_URL origin and blocks unknown origins", async () => {
      const allowed = await request(app)
        .get("/")
        .set("Origin", "https://edubot-assist.vercel.app");
      expect(allowed.statusCode).toBe(200);
      expect(allowed.headers["access-control-allow-origin"]).toBe(
        "https://edubot-assist.vercel.app"
      );

      const blocked = await request(app)
        .get("/")
        .set("Origin", "https://evil.example.com");
      expect(blocked.statusCode).toBe(403);
      expect(blocked.body.message).toContain("CORS");
    });
  });

  describe("Auth Endpoints", () => {
    it("POST /api/auth/signup validates input and registers user", async () => {
      const bad = await request(app)
        .post("/api/auth/signup")
        .send({ name: "Ada", email: "not-an-email", password: "123" });
      expect(bad.statusCode).toBe(400);

      User.exists.mockResolvedValueOnce(null);
      User.create.mockResolvedValueOnce({
        _id: userId,
        name: "Ada Lovelace",
        email: "ada@example.com",
        avatar: "",
      });

      const res = await request(app).post("/api/auth/signup").send({
        name: "Ada Lovelace",
        email: "ADA@Example.com",
        password: "password123",
      });

      expect(res.statusCode).toBe(201);
      expect(res.body.email).toBe("ada@example.com");
      expect(res.body).toHaveProperty("token");
    });

    it("POST /api/auth/login verifies password and returns token", async () => {
      const passwordHash = await bcrypt.hash("password123", 10);
      User.findOne.mockReturnValueOnce(
        mockSelect({
          _id: userId,
          name: "Ada",
          email: "ada@example.com",
          avatar: "",
          password: passwordHash,
        })
      );

      const res = await request(app).post("/api/auth/login").send({
        email: "ADA@example.com",
        password: "password123",
      });

      expect(res.statusCode).toBe(200);
      expect(res.body).toHaveProperty("token");
      expect(res.body.email).toBe("ada@example.com");
    });

    it("POST /api/auth/reset-password/:token resets hashed password", async () => {
      const rawToken = "sample-reset-token";
      const hashed = crypto.createHash("sha256").update(rawToken).digest("hex");

      const mockUser = {
        _id: userId,
        resetToken: hashed,
        resetTokenExpire: new Date(Date.now() + 60000),
        save: jest.fn().mockResolvedValue(true),
      };

      User.findOne.mockReturnValueOnce(mockSelect(mockUser));

      const res = await request(app)
        .post(`/api/auth/reset-password/${rawToken}`)
        .send({ password: "newpassword123" });

      expect(res.statusCode).toBe(200);
      expect(mockUser.save).toHaveBeenCalled();
      expect(mockUser.resetToken).toBeUndefined();
      const matchesNewHash = await bcrypt.compare("newpassword123", mockUser.password);
      expect(matchesNewHash).toBe(true);
    });
  });

  describe("User Endpoints", () => {
    const mockAuthedUser = () => {
      User.findById.mockReturnValueOnce(
        mockSelect({
          _id: userId,
          name: "Ada",
          email: "ada@example.com",
          avatar: "",
        })
      );
    };

    it("Rejects unauthenticated requests with 401", async () => {
      const res = await request(app).put("/api/user/update-profile").send({
        name: "Ada",
        email: "ada@example.com",
      });
      expect(res.statusCode).toBe(401);
    });

    it("PUT /api/user/update-profile updates user using req.user.id", async () => {
      mockAuthedUser();
      const userDoc = {
        _id: userId,
        name: "Ada",
        email: "ada@example.com",
        avatar: "",
        save: jest.fn().mockResolvedValue(true),
      };
      User.findById.mockResolvedValueOnce(userDoc);
      User.exists.mockResolvedValueOnce(null);

      const res = await request(app)
        .put("/api/user/update-profile")
        .set("Authorization", `Bearer ${validToken}`)
        .send({
          name: "Ada Updated",
          email: "ada.updated@example.com",
          avatar: "https://example.com/a.svg",
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.user.name).toBe("Ada Updated");
      expect(res.body.user.email).toBe("ada.updated@example.com");
      expect(userDoc.save).toHaveBeenCalled();
    });

    it("POST /api/user/change-password hashes the new password with bcrypt", async () => {
      mockAuthedUser();
      const oldHash = await bcrypt.hash("oldpass123", 10);
      const userDoc = {
        _id: userId,
        password: oldHash,
        save: jest.fn().mockResolvedValue(true),
      };
      User.findById.mockReturnValueOnce(mockSelect(userDoc));

      const res = await request(app)
        .post("/api/user/change-password")
        .set("Authorization", `Bearer ${validToken}`)
        .send({ oldPassword: "oldpass123", newPassword: "newpass456" });

      expect(res.statusCode).toBe(200);
      expect(userDoc.password).not.toBe("newpass456");
      expect(await bcrypt.compare("newpass456", userDoc.password)).toBe(true);
    });

    it("DELETE /api/user/delete-account removes user and chat history", async () => {
      mockAuthedUser();
      User.findByIdAndDelete.mockResolvedValueOnce({ _id: userId });
      Chat.deleteMany.mockResolvedValueOnce({ deletedCount: 5 });

      const res = await request(app)
        .delete("/api/user/delete-account")
        .set("Authorization", `Bearer ${validToken}`);

      expect(res.statusCode).toBe(200);
      expect(Chat.deleteMany).toHaveBeenCalledWith({ user: userId });
    });
  });

  describe("Chat Endpoints", () => {
    const mockAuthedUser = () => {
      User.findById.mockReturnValueOnce(
        mockSelect({
          _id: userId,
          name: "Ada",
          email: "ada@example.com",
          avatar: "",
        })
      );
    };

    it("POST /api/chat rejects blank text with 400", async () => {
      mockAuthedUser();
      const res = await request(app)
        .post("/api/chat")
        .set("Authorization", `Bearer ${validToken}`)
        .send({ text: "   ", subject: "math" });

      expect(res.statusCode).toBe(400);
    });

    it("POST /api/chat uses history context and returns botReply", async () => {
      mockAuthedUser();
      Chat.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([]),
          }),
        }),
      });
      Chat.create.mockResolvedValue({});
      generateTutorReply.mockResolvedValueOnce("2 + 2 equals 4.");

      const res = await request(app)
        .post("/api/chat")
        .set("Authorization", `Bearer ${validToken}`)
        .send({ text: "What is 2 + 2?", subject: "math" });

      expect(res.statusCode).toBe(200);
      expect(res.body.botReply).toBe("2 + 2 equals 4.");
      expect(generateTutorReply).toHaveBeenCalledWith({
        prompt: "What is 2 + 2?",
        subject: "math",
        history: [],
      });
    });

    it("DELETE /api/chat/history clears user messages", async () => {
      mockAuthedUser();
      Chat.deleteMany.mockResolvedValueOnce({ deletedCount: 3 });

      const res = await request(app)
        .delete("/api/chat/history")
        .set("Authorization", `Bearer ${validToken}`);

      expect(res.statusCode).toBe(200);
      expect(Chat.deleteMany).toHaveBeenCalledWith({ user: userId });
    });

    it("POST /api/chat/image processes OCR and cleans up uploaded temp file", async () => {
      mockAuthedUser();
      extractTextFromImage.mockResolvedValueOnce("Solve x + 3 = 7");
      generateTutorReply.mockResolvedValueOnce("x = 4");
      Chat.create.mockResolvedValue({});

      const fakePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
      const res = await request(app)
        .post("/api/chat/image")
        .set("Authorization", `Bearer ${validToken}`)
        .field("subject", "math")
        .attach("image", fakePng, { filename: "sample.png", contentType: "image/png" });

      expect(res.statusCode).toBe(200);
      expect(res.body.botReply).toBe("x = 4");

      const uploadsDir = path.resolve(process.cwd(), "uploads");
      if (fs.existsSync(uploadsDir)) {
        const files = fs.readdirSync(uploadsDir);
        expect(files.length).toBe(0);
      }
    });
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  });
});
