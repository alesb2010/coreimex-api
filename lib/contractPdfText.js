import "./pdfjsIteratorPolyfill.js";
import { extractText } from "unpdf";

const MIN_TEXT_LENGTH = 200;

export async function extractPdfText(buffer) {
  const source = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const { text } = await extractText(source, { mergePages: true });
  const joined = Array.isArray(text) ? text.join("\n") : String(text || "");
  return joined.replace(/\u0000/g, "").trim();
}

export function assertReadableContractText(text) {
  const original = String(text || "").replace(/\u0000/g, "").trim();
  const compact = original.replace(/\s+/g, " ").trim();
  if (compact.length < MIN_TEXT_LENGTH) {
    const error = new Error("This PDF has no readable text");
    error.statusCode = 422;
    error.code = "no_text";
    throw error;
  }
  return original;
}
