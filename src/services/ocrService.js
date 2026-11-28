const fs = require("fs");
const axios = require("axios");
const FormData = require("form-data");
const { ipv4Agent } = require("../utils/network");

const OCR_SPACE_URL = "https://api.ocr.space/parse/image";
const REQUEST_TIMEOUT_MS = 25000;

/**
 * Extracts text from an image file on disk using OCR.space.
 */
const extractTextFromImage = async (imagePath) => {
  const apiKey = process.env.OCR_API_KEY;
  if (!apiKey) {
    const err = new Error("OCR service is not configured.");
    err.statusCode = 500;
    throw err;
  }

  const form = new FormData();
  form.append("file", fs.createReadStream(imagePath));
  form.append("OCREngine", "2");
  form.append("language", "eng");

  const ocrResponse = await axios.post(OCR_SPACE_URL, form, {
    timeout: REQUEST_TIMEOUT_MS,
    httpsAgent: ipv4Agent,
    headers: {
      apikey: apiKey,
      ...form.getHeaders(),
    },
  });

  if (ocrResponse.data?.IsErroredOnProcessing) {
    const details = ocrResponse.data?.ErrorMessage?.[0] || "OCR processing failed.";
    const err = new Error(details);
    err.statusCode = 502;
    throw err;
  }

  const parsedText = ocrResponse.data?.ParsedResults?.[0]?.ParsedText?.trim() || "";
  return parsedText;
};

module.exports = {
  extractTextFromImage,
};
