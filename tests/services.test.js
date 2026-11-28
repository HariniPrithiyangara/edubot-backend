const {
  getAllowedOrigins,
  normalizeOrigin,
  getPrimaryFrontendUrl,
  validateEnv,
} = require("../src/config/env");
const {
  generateTutorReply,
  buildSystemPrompt,
  getModelChain,
} = require("../src/services/aiService");
const { extractTextFromImage } = require("../src/services/ocrService");

jest.mock("axios");

describe("Backend Config & Services", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("normalizes origins and parses comma-separated FRONTEND_URL", () => {
    process.env.FRONTEND_URL = "https://custom-one.vercel.app/, https://custom-two.vercel.app ";
    const origins = getAllowedOrigins();
    expect(origins).toContain("https://custom-one.vercel.app");
    expect(origins).toContain("https://custom-two.vercel.app");
    expect(normalizeOrigin("https://example.com///")).toBe("https://example.com");
    expect(getPrimaryFrontendUrl()).toBe("https://custom-one.vercel.app");
  });

  it("validateEnv throws when required env variables are missing", () => {
    delete process.env.MONGO_URI;
    delete process.env.JWT_SECRET;
    expect(() => validateEnv()).toThrow("Missing required environment variables");
  });

  it("buildSystemPrompt includes subject and anti-hallucination rules", () => {
    const prompt = buildSystemPrompt("physics");
    expect(prompt).toContain("physics");
    expect(prompt).toContain("Never fabricate facts");
  });

  it("getModelChain puts OPENROUTER_MODEL env var first when set", () => {
    process.env.OPENROUTER_MODEL = "qwen/qwen-2.5-7b-instruct:free";
    const chain = getModelChain();
    expect(chain[0]).toBe("qwen/qwen-2.5-7b-instruct:free");
    // Chain should still have fallbacks
    expect(chain.length).toBeGreaterThan(1);
  });

  it("getModelChain uses built-in list when OPENROUTER_MODEL is openrouter/free or unset", () => {
    delete process.env.OPENROUTER_MODEL;
    const chain = getModelChain();
    expect(chain.length).toBeGreaterThanOrEqual(2);
    expect(chain[0]).toContain("free");
  });

  it("generateTutorReply throws 500 when OPENROUTER_API_KEY is missing", async () => {
    delete process.env.OPENROUTER_API_KEY;
    await expect(
      generateTutorReply({ prompt: "Hi", subject: "general" })
    ).rejects.toThrow("AI service is not configured");
  });

  it("generateTutorReply formats history and returns AI message", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "  Here is the answer!  " } }],
      }),
    });

    const reply = await generateTutorReply({
      prompt: "Explain recursion",
      subject: "coding",
      history: [
        { sender: "user", message: "Hi" },
        { sender: "bot", message: "Hello!" },
      ],
    });

    expect(reply).toBe("Here is the answer!");
    expect(global.fetch).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("Explain recursion"),
      })
    );
  });

  it("generateTutorReply falls back to second model when first returns 429", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ choices: [{ message: { content: "42" } }] }),
      });

    const reply = await generateTutorReply({ prompt: "6 * 7", subject: "math" });
    expect(reply).toBe("42");
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("generateTutorReply falls back through multiple models on failure", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ choices: [{ message: { content: "7" } }] }),
      });

    const reply = await generateTutorReply({ prompt: "What is 7?", subject: "math" });
    expect(reply).toBe("7");
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it("generateTutorReply throws after all models in chain fail", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429 });

    await expect(
      generateTutorReply({ prompt: "fail me", subject: "general" })
    ).rejects.toBeDefined();
  });

  it("extractTextFromImage throws when OCR_API_KEY is missing", async () => {
    delete process.env.OCR_API_KEY;
    await expect(extractTextFromImage("fake.png")).rejects.toThrow(
      "OCR service is not configured"
    );
  });
});
