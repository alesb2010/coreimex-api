const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "google/gemini-3.8-flash";
const MAX_CONTRACT_CHARS = 120000;

const EXTRACTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    contract_number: { type: "string" },
    parties: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          role: { type: "string" },
          company_name: { type: "string" },
          person_name: { type: "string" },
          address: { type: "string" },
          city: { type: "string" },
          state: { type: "string" },
          zip_code: { type: "string" },
          country: { type: "string" },
          tax_id: { type: "string" },
          phones: { type: "array", items: { type: "string" } },
          emails: { type: "array", items: { type: "string" } },
        },
        required: [
          "role",
          "company_name",
          "person_name",
          "address",
          "city",
          "state",
          "zip_code",
          "country",
          "tax_id",
          "phones",
          "emails",
        ],
      },
    },
    arbitration: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: { type: "string" },
        body: { type: "string" },
      },
      required: ["name", "body"],
    },
    special_conditions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          body: { type: "string" },
        },
        required: ["name", "body"],
      },
    },
  },
  required: ["contract_number", "parties", "arbitration", "special_conditions"],
};

const SYSTEM_PROMPT = `You extract catalog data from Coreimex brokerage contract PDFs.
Rules:
- Ignore the repeating letterhead for COREIMEX Representações Ltda, the broker. Do not return Coreimex as a party. Do not return Coreimex phone numbers or emails.
- The first address block after the Coreimex letterhead, before the contract date and "BROKERAGE CONTRACT", is the customer. Return that company as a party with role "customer", copying company name, street address, city, state, zip code, and country from those lines.
- Also return the Seller and Buyer blocks in the contract body.
- For each party, copy company name, address, city, state, zip code, country, tax ID, phone numbers, and emails exactly as printed in that party block.
- If a party has no personal name, leave person_name empty. Never invent a person, phone, or email.
- arbitration is the single clause that follows the "Arbitration:" label. Put a short title in name and the full clause text in body.
- special_conditions are the numbered items under "Special Condition:". Each top-level number (1, 2, 3) is one item. Keep lettered sub-items (a, b, c) inside that item's body. Give each item a short name.
- Copy clause text from the document. Do not summarize or shorten the legal text.
- Return JSON only.`;

function stringField(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function stringList(value) {
  if (!Array.isArray(value)) {
    if (typeof value === "string" && value.trim()) return [value.trim()];
    return [];
  }
  return value.map((item) => String(item ?? "").trim()).filter(Boolean);
}

export function parseModelContent(content) {
  const trimmed = String(content || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = (fenced ? fenced[1] : trimmed).trim();
  return JSON.parse(raw);
}

export function messageText(message) {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        return part?.text || part?.content || "";
      })
      .join("\n");
  }
  return "";
}

function normalizeParty(party) {
  return {
    role: stringField(party?.role).toLowerCase(),
    company_name: stringField(party?.company_name || party?.companyName),
    person_name: stringField(party?.person_name || party?.personName),
    address: stringField(party?.address),
    city: stringField(party?.city),
    state: stringField(party?.state),
    zip_code: stringField(party?.zip_code || party?.zipCode),
    country: stringField(party?.country),
    tax_id: stringField(party?.tax_id || party?.taxId),
    phones: stringList(party?.phones),
    emails: stringList(party?.emails),
  };
}

function normalizeClause(item) {
  if (!item || typeof item !== "object") return null;
  const body = String(item.body || item.description || "").trim();
  if (!body) return null;
  return {
    name: stringField(item.name),
    body,
  };
}

export function sanitizeExtraction(raw, filename = "") {
  const parties = (Array.isArray(raw?.parties) ? raw.parties : [])
    .map(normalizeParty)
    .filter((party) => party.company_name);
  const specialSource = raw?.special_conditions || raw?.specialConditions || [];
  return {
    filename: filename || "",
    contractNumber: stringField(raw?.contract_number || raw?.contractNumber),
    parties,
    arbitration: normalizeClause(raw?.arbitration),
    specialConditions: (Array.isArray(specialSource) ? specialSource : [])
      .map(normalizeClause)
      .filter(Boolean),
  };
}

function extractionError(message, statusCode, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

async function postCompletion(apiKey, body) {
  const response = await fetch(OPENROUTER_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.WEBSITE_DOMAIN || "http://127.0.0.1:3000",
      "X-Title": "Coreimex",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      payload?.error?.message ||
      payload?.message ||
      `OpenRouter request failed (${response.status})`;
    throw extractionError(String(message), 502, "openrouter_failed");
  }
  return payload;
}

export async function extractCatalogFromText(text, filename = "") {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw extractionError(
      "OPENROUTER_API_KEY is not configured",
      500,
      "openrouter_unconfigured"
    );
  }

  const model = process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
  const contractText =
    text.length > MAX_CONTRACT_CHARS ? text.slice(0, MAX_CONTRACT_CHARS) : text;
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content: `Extract catalog data from this brokerage contract.\n\nFile: ${filename || "contract.pdf"}\n\n${contractText}`,
    },
  ];

  const baseBody = {
    model,
    temperature: 0.1,
    max_tokens: 8192,
    messages,
  };

  let payload;
  try {
    payload = await postCompletion(apiKey, {
      ...baseBody,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "contract_catalog",
          strict: true,
          schema: EXTRACTION_SCHEMA,
        },
      },
    });
  } catch (error) {
    if (error.code !== "openrouter_failed") throw error;
    payload = await postCompletion(apiKey, {
      ...baseBody,
      response_format: { type: "json_object" },
    });
  }

  const choice = payload?.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw extractionError(
      "The model response was cut off before the contract could be extracted",
      502,
      "openrouter_truncated"
    );
  }

  let parsed;
  try {
    parsed = parseModelContent(messageText(choice?.message));
  } catch {
    throw extractionError(
      "The model did not return valid JSON",
      502,
      "openrouter_invalid_json"
    );
  }

  return sanitizeExtraction(parsed, filename);
}
