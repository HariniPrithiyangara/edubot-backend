/* global fetch, AbortController, TextDecoder */
const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";

/**
 * Free-tier model fallback chain.
 * Verified working free-tier models on OpenRouter.
 */
const FREE_MODEL_CHAIN = [
  "particle-ai/particle-1:free",
  "baidu/ernie-5.5-flash-preview:free",
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-lightning:free",
  "openrouter/free",
];

const REQUEST_TIMEOUT_MS = 25000;
const MAX_TOKENS = 1024;

const buildSystemPrompt = (subject = "general") =>
  `You are EduBot, an accurate academic tutor for ${subject}. ` +
  "Give direct answers with Markdown. Never fabricate facts.";

/** True when the error is a rate-limit, 404 deprecated model, server error, or network issue */
const isFallbackableError = (err) => {
  if (err?.isDailyQuotaLimit) return false;
  const status = err?.status || err?.statusCode || err?.response?.status;
  const code = err?.code || err?.cause?.code;
  return (
    err?.name === "AbortError" ||
    err?.message === "fetch failed" ||
    code === "ECONNABORTED" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND" ||
    code === "UND_ERR_CONNECT_TIMEOUT" ||
    err?.isRetryableAiResponse === true ||
    status === 404 ||
    status === 429 ||
    (status >= 500 && status < 600)
  );
};

const parseHttpError = async (response) => {
  let providerMessage = "";
  try {
    const errBody = await response.json?.();
    providerMessage = errBody?.error?.message || errBody?.message || "";
  } catch {
    // ignore body parse errors
  }

  const isDailyQuotaLimit =
    response.status === 429 && /free-models-per-day/i.test(providerMessage);

  const message = isDailyQuotaLimit
    ? "Daily AI free-tier limit reached (50 requests/day on OpenRouter). Please try again later, add OpenRouter credits, or use a fresh OPENROUTER_API_KEY."
    : providerMessage || `Request failed with status code ${response.status}`;

  const err = new Error(message);
  err.status = response.status;
  err.statusCode = response.status;
  err.isDailyQuotaLimit = isDailyQuotaLimit;
  return err;
};

const buildHeaders = (apiKey) => ({
  Authorization: `Bearer ${apiKey}`,
  "Content-Type": "application/json",
  "HTTP-Referer": process.env.FRONTEND_URL || "https://edubot-assist.vercel.app",
  "X-Title": "EduBot",
});

const getModelChain = () => {
  const envModel = process.env.OPENROUTER_MODEL;
  if (envModel && envModel !== "openrouter/free") {
    const rest = FREE_MODEL_CHAIN.filter((m) => m !== envModel);
    return [envModel, ...rest];
  }
  return FREE_MODEL_CHAIN;
};

/**
 * Non-streaming: tries each model in the fallback chain until one works.
 */
const generateTutorReply = async ({ prompt, subject = "general", history = [] }) => {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    const err = new Error("AI service is not configured.");
    err.statusCode = 500;
    throw err;
  }

  const messages = [
    { role: "system", content: buildSystemPrompt(subject) },
    ...history.map((item) => ({
      role: item.sender === "user" ? "user" : "assistant",
      content:
        item.sender === "user"
          ? String(item.message || "").replace(/^\[[a-z]+\]\s*/i, "")
          : item.message,
    })),
    { role: "user", content: prompt },
  ];

  const models = getModelChain();
  let lastError;

  for (const model of models) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(OPENROUTER_API_URL, {
        method: "POST",
        headers: buildHeaders(apiKey),
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: 0.3,
          max_tokens: MAX_TOKENS,
          reasoning: { exclude: true },
          messages,
        }),
      });

      if (!response.ok) {
        throw await parseHttpError(response);
      }

      const data = await response.json();
      if (data?.error) {
        const err = new Error(data.error.message || "AI provider returned an error.");
        err.isRetryableAiResponse = true;
        throw err;
      }

      const content = data?.choices?.[0]?.message?.content?.trim();
      if (!content) {
        const err = new Error("AI provider returned an empty response.");
        err.isRetryableAiResponse = true;
        throw err;
      }

      return content;
    } catch (err) {
      lastError = err;
      if (!isFallbackableError(err)) break;
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError;
};

/**
 * Streaming: tries each model in the fallback chain.
 * On success, tokens are forwarded to the client via SSE in real time.
 */
const streamTutorReply = async ({ prompt, subject = "general", history = [], res }) => {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    res.write(`data: ${JSON.stringify({ error: "AI service is not configured." })}\n\n`);
    res.end();
    return "";
  }

  const messages = [
    { role: "system", content: buildSystemPrompt(subject) },
    ...history.map((item) => ({
      role: item.sender === "user" ? "user" : "assistant",
      content:
        item.sender === "user"
          ? String(item.message || "").replace(/^\[[a-z]+\]\s*/i, "")
          : item.message,
    })),
    { role: "user", content: prompt },
  ];

  const models = getModelChain();
  let lastError = null;

  for (const model of models) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35000);

    try {
      const response = await fetch(OPENROUTER_API_URL, {
        method: "POST",
        headers: buildHeaders(apiKey),
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: 0.3,
          max_tokens: MAX_TOKENS,
          stream: true,
          reasoning: { exclude: true },
          messages,
        }),
      });

      if (!response.ok) {
        throw await parseHttpError(response);
      }

      let accumulated = "";
      let buffer = "";
      const decoder = new TextDecoder();

      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith("data: ")) continue;
          const jsonStr = trimmed.slice(6);
          if (jsonStr === "[DONE]") continue;

          try {
            const parsed = JSON.parse(jsonStr);
            if (parsed.error) {
              const err = new Error(parsed.error.message || "AI stream error");
              err.isRetryableAiResponse = true;
              throw err;
            }

            const delta = parsed.choices?.[0]?.delta;
            const token = delta?.content || "";
            if (token) {
              accumulated += token;
              res.write(`data: ${JSON.stringify({ token })}\n\n`);
            }
          } catch (jsonErr) {
            if (jsonErr.isRetryableAiResponse) throw jsonErr;
          }
        }
      }

      clearTimeout(timeout);

      if (!accumulated.trim()) {
        lastError = new Error("AI returned empty stream.");
        lastError.isRetryableAiResponse = true;
        continue;
      }

      res.write(`data: [DONE]\n\n`);
      res.end();
      return accumulated.trim();
    } catch (err) {
      clearTimeout(timeout);
      lastError = err;
      if (!isFallbackableError(err)) break;
    }
  }

  const errMsg = lastError?.message || "AI is temporarily unavailable.";
  res.write(`data: ${JSON.stringify({ error: errMsg })}\n\n`);
  res.write(`data: [DONE]\n\n`);
  res.end();
  return "";
};

module.exports = {
  generateTutorReply,
  streamTutorReply,
  buildSystemPrompt,
  getModelChain,
};
