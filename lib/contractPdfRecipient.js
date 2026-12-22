import { isBrokerName, normalizeCompanyName } from "./contractPdfPlan.js";

const DATE_LINE = /^\d{1,2}\s+[A-Za-zçÇ.]+\s+\d{4}\.?$/;
const CITY_STATE_ZIP = /^(.+?),\s*([A-Za-zÀ-ÿ.'’ -]+?)\s+(\d{4,8}(?:-\d{3})?)$/;
const STATE_ZIP_COUNTRY = /^([A-Za-zÀ-ÿ.'’ -]+?)\s+(\d{4,8}(?:-\d{3})?)\s*[-–,]\s*(.+)$/;
const STATE_ZIP = /^([A-Za-zÀ-ÿ.'’ -]+?)\s+(\d{4,8}(?:-\d{3})?)$/;

function cleanLine(line) {
  return String(line || "")
    .replace(/\s+/g, " ")
    .replace(/[.,;]+$/g, "")
    .trim();
}

function isLetterheadLine(line) {
  return (
    /coreimex/i.test(line) ||
    /@coreimex\.com/i.test(line) ||
    /T\.:\s*\+?\d/i.test(line) ||
    /Zip Code:\s*\d/i.test(line)
  );
}

function isBlockEnd(line) {
  return (
    DATE_LINE.test(line) ||
    /^BROKERAGE CONTRACT$/i.test(line) ||
    /^we are pleased/i.test(line) ||
    /^Seller:/i.test(line)
  );
}

function looksLikeCountry(line) {
  return Boolean(line) && !/\d/.test(line) && line.split(/\s+/).length <= 4;
}

function parseAddressLines(lines) {
  const remaining = lines.map(cleanLine).filter(Boolean);
  let country = "";
  let city = "";
  let state = "";
  let zip_code = "";

  if (remaining.length && looksLikeCountry(remaining[remaining.length - 1])) {
    country = remaining.pop();
  }

  const last = remaining[remaining.length - 1] || "";
  const cityStateZip = last.match(CITY_STATE_ZIP);
  const stateZipCountry = last.match(STATE_ZIP_COUNTRY);
  const stateZip = last.match(STATE_ZIP);

  if (cityStateZip) {
    city = cityStateZip[1].trim();
    state = cityStateZip[2].trim();
    zip_code = cityStateZip[3].trim();
    remaining.pop();
  } else if (stateZipCountry) {
    state = stateZipCountry[1].trim();
    zip_code = stateZipCountry[2].trim();
    if (!country) country = cleanLine(stateZipCountry[3]);
    remaining.pop();
  } else if (stateZip) {
    state = stateZip[1].trim();
    zip_code = stateZip[2].trim();
    remaining.pop();
  }

  return {
    address: remaining.join(", "),
    city,
    state,
    zip_code,
    country,
  };
}

export function parseRecipientCustomer(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let start = 0;
  for (let index = 0; index < lines.length; index += 1) {
    if (isLetterheadLine(lines[index])) start = index + 1;
    if (isBlockEnd(lines[index]) || /^BROKERAGE CONTRACT$/i.test(lines[index])) break;
  }

  const block = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    if (isBlockEnd(line)) break;
    if (isLetterheadLine(line) || isBrokerName(line)) continue;
    block.push(line);
  }

  if (block.length < 2) return null;

  const company_name = String(block[0] || "").replace(/\s+/g, " ").trim();
  if (!company_name || isBrokerName(company_name)) return null;

  return {
    role: "customer",
    company_name,
    person_name: "",
    ...parseAddressLines(block.slice(1)),
    tax_id: "",
    phones: [],
    emails: [],
  };
}

function partyKey(party) {
  return normalizeCompanyName(party?.company_name || party?.companyName || "");
}

function fillBlank(target, source, field) {
  if (!String(target[field] || "").trim() && String(source[field] || "").trim()) {
    target[field] = source[field];
  }
}

export function applyRecipientCustomer(extracted, text) {
  const recipient = parseRecipientCustomer(text);
  if (!recipient) return extracted;

  const parties = Array.isArray(extracted?.parties) ? extracted.parties.map((party) => ({ ...party })) : [];
  const key = partyKey(recipient);
  const match = parties.find((party) => partyKey(party) === key);

  if (match) {
    recipient.role = match.role || "customer";
    recipient.person_name = match.person_name || "";
    recipient.tax_id = match.tax_id || "";
    recipient.phones = Array.isArray(match.phones) ? match.phones : [];
    recipient.emails = Array.isArray(match.emails) ? match.emails : [];
    fillBlank(recipient, match, "address");
    fillBlank(recipient, match, "city");
    fillBlank(recipient, match, "state");
    fillBlank(recipient, match, "zip_code");
    fillBlank(recipient, match, "country");
  }

  return {
    ...extracted,
    parties: [recipient, ...parties.filter((party) => partyKey(party) !== key)],
  };
}
