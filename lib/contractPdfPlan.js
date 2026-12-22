import { createHash } from "crypto";

const COMPANY_SUFFIX =
  /\b(ltda|ltd|limited|llc|inc|eireli|gmbh|s\.?\s*a\.?|sa)\b/g;

export function normalizeCompanyName(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(COMPANY_SUFFIX, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeClause(text) {
  return String(text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‘’´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function isBrokerName(name) {
  return normalizeCompanyName(name).includes("coreimex");
}

export function asStringArray(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function isBrokerEmail(email) {
  return /@coreimex\.com$/i.test(email);
}

function isBrokerPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.includes("31133816");
}

function cleanPhones(phones) {
  return asStringArray(phones).filter((phone) => !isBrokerPhone(phone));
}

function cleanEmails(emails) {
  return asStringArray(emails).filter((email) => !isBrokerEmail(email));
}

function addUnique(target, values, normalize) {
  const seen = new Set(target.map(normalize));
  for (const value of values) {
    const key = normalize(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    target.push(value);
  }
}

function sourceLabel(file) {
  return String(file?.contractNumber || file?.filename || "").trim();
}

function normalizeRole(role) {
  const value = String(role || "").toLowerCase();
  if (value.includes("sell") || value.includes("vendedor")) return "seller";
  if (value.includes("buy") || value.includes("comprad")) return "buyer";
  if (value.includes("customer") || value.includes("client")) return "customer";
  return "";
}

function positionLabel(roles) {
  const labels = [];
  if (roles.has("seller")) labels.push("Seller");
  if (roles.has("buyer")) labels.push("Buyer");
  if (!labels.length && roles.has("customer")) labels.push("Customer");
  return labels.join(" / ");
}

function clauseKey(text) {
  return createHash("sha256").update(normalizeClause(text)).digest("hex").slice(0, 16);
}

function clauseTitle(name, description) {
  const trimmed = String(name || "").trim();
  if (trimmed) return trimmed.slice(0, 180);
  const flat = String(description || "").replace(/\s+/g, " ").trim();
  return flat.slice(0, 80) || "Imported clause";
}

function contactLookupKey(contact) {
  const company = normalizeCompanyName(contact.company_name || contact.companyName || "");
  if (company) return company;
  return normalizeCompanyName(contact.full_name || contact.fullName || "");
}

function customerLookupKey(customer) {
  return (
    normalizeCompanyName(customer.name || "") ||
    normalizeCompanyName(customer.full_name || customer.fullName || "")
  );
}

export function buildFullAddress(row) {
  const address = String(row?.address || "").trim();
  const extras = [row?.city, row?.state, row?.zipCode || row?.zip_code]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .filter((part) => !normalizeClause(address).includes(normalizeClause(part)));
  return [address, ...extras].filter(Boolean).join(", ");
}

function indexBy(records, keyFn) {
  const map = new Map();
  for (const record of records) {
    const key = keyFn(record);
    if (key && !map.has(key)) map.set(key, record);
  }
  return map;
}

function splitPersonName(personName, companyName) {
  const person = String(personName || "").trim();
  const company = String(companyName || "").trim();
  if (!person) {
    return {
      first_name: company,
      last_name: "",
      full_name: company,
    };
  }
  const parts = person.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return { first_name: parts[0], last_name: "", full_name: person };
  }
  return {
    first_name: parts[0],
    last_name: parts.slice(1).join(" "),
    full_name: person,
  };
}

export function buildNotes(taxId, sources) {
  const parts = [];
  const tax = String(taxId || "").trim();
  const labels = asStringArray(sources);
  if (tax) parts.push(`Tax ID: ${tax}`);
  if (labels.length) parts.push(`Source: ${labels.join(", ")}`);
  return parts.join(" | ");
}

export function clauseCreateData(row, order) {
  const description = String(row.description || "").trim();
  const sources = asStringArray(row.sources);
  return {
    name: clauseTitle(row.name, description),
    description,
    order,
    type: "imported",
    note: sources.length ? `Source: ${sources.join(", ")}` : "",
    attachments: [],
    active: true,
    status: "active",
  };
}

export function specialConditionCreateData(row, order) {
  return {
    ...clauseCreateData(row, order),
    tags: [],
  };
}

export function contactCreateData(row) {
  const companyName = String(row.companyName || "").trim();
  const names = splitPersonName(row.personName, companyName);
  const data = {
    first_name: names.first_name || companyName,
    last_name: names.last_name,
    full_name: names.full_name || companyName,
    company_name: companyName,
    position: String(row.position || "").trim(),
    address: String(row.address || "").trim(),
    city: String(row.city || "").trim(),
    state: String(row.state || "").trim(),
    zip_code: String(row.zipCode || "").trim(),
    country: String(row.country || "").trim(),
    phone: asStringArray(row.phones),
    email: asStringArray(row.emails),
    notes: buildNotes(row.taxId, row.sources),
    description: "",
    active: true,
    status: "active",
  };
  if (row.customerId) data.customer_id = row.customerId;
  return data;
}

export function customerCreateData(row) {
  const companyName = String(row.companyName || "").trim();
  return {
    name: companyName,
    full_name: companyName,
    full_address: buildFullAddress(row),
    country: String(row.country || "").trim(),
    tax_id: String(row.taxId || "").trim(),
    contact_name: String(row.personName || "").trim(),
    whatsapp: "",
    phone: asStringArray(row.phones),
    email: asStringArray(row.emails),
    website: "",
    note: buildNotes(row.taxId, row.sources),
    description: "",
    active: true,
    status: "active",
  };
}

function blankText(value) {
  return !String(value || "").trim();
}

export function blankFillContact(existing, row) {
  const data = {};
  const phones = asStringArray(row.phones);
  const emails = asStringArray(row.emails);
  if (asStringArray(existing?.phone).length === 0 && phones.length) data.phone = phones;
  if (asStringArray(existing?.email).length === 0 && emails.length) data.email = emails;

  const incomingAddress = String(row.address || "").trim();
  const existingAddress = String(existing?.address || "").trim();
  const addressDiffers =
    existingAddress &&
    incomingAddress &&
    normalizeClause(existingAddress) !== normalizeClause(incomingAddress);
  if (!addressDiffers && blankText(existingAddress) && incomingAddress) {
    data.address = incomingAddress;
  }

  const fields = [
    ["city", "city"],
    ["state", "state"],
    ["zip_code", "zipCode"],
    ["country", "country"],
  ];
  for (const [existingField, rowField] of fields) {
    const incoming = String(row[rowField] || "").trim();
    if (blankText(existing?.[existingField]) && incoming) data[existingField] = incoming;
  }

  const notes = mergeNotes(existing?.notes, row.taxId, row.sources);
  if (notes) data.notes = notes;
  if (!existing?.customer_id && row.customerId) data.customer_id = row.customerId;
  return data;
}

export function blankFillCustomer(existing, row) {
  const data = {};
  const phones = asStringArray(row.phones);
  const emails = asStringArray(row.emails);
  if (asStringArray(existing?.phone).length === 0 && phones.length) data.phone = phones;
  if (asStringArray(existing?.email).length === 0 && emails.length) data.email = emails;

  const incomingAddress = buildFullAddress(row);
  const existingAddress = String(existing?.full_address || "").trim();
  const addressDiffers =
    existingAddress &&
    incomingAddress &&
    normalizeClause(existingAddress) !== normalizeClause(incomingAddress);
  if (!addressDiffers && blankText(existingAddress) && incomingAddress) {
    data.full_address = incomingAddress;
  }

  const fields = [
    ["country", "country"],
    ["tax_id", "taxId"],
    ["contact_name", "personName"],
  ];
  for (const [existingField, rowField] of fields) {
    const incoming = String(row[rowField] || "").trim();
    if (blankText(existing?.[existingField]) && incoming) data[existingField] = incoming;
  }

  const notes = mergeNotes(existing?.note, row.taxId, row.sources);
  if (notes) data.note = notes;
  return data;
}

function mergeNotes(existingNotes, taxId, sources) {
  const notes = String(existingNotes || "");
  const parts = [];
  const tax = String(taxId || "").trim();
  if (tax && !notes.includes(tax)) parts.push(`Tax ID: ${tax}`);
  const missing = asStringArray(sources).filter((source) => source && !notes.includes(source));
  if (missing.length) parts.push(`Source: ${missing.join(", ")}`);
  if (!parts.length) return null;
  return [notes.trim(), parts.join(" | ")].filter(Boolean).join(" | ");
}

function emptyContact(companyName) {
  return {
    companyName,
    personName: "",
    roles: new Set(),
    address: "",
    city: "",
    state: "",
    zipCode: "",
    country: "",
    taxIds: [],
    phones: [],
    emails: [],
    sources: [],
    addressConflict: null,
  };
}

function absorbParty(merged, party, source) {
  if (source) addUnique(merged.sources, [source], (value) => value);
  const role = normalizeRole(party.role);
  if (role) merged.roles.add(role);
  if (!merged.personName && party.person_name) merged.personName = party.person_name;
  if (party.tax_id) addUnique(merged.taxIds, [party.tax_id], (value) => value.toLowerCase());
  addUnique(merged.phones, cleanPhones(party.phones), (value) => value.replace(/\D/g, ""));
  addUnique(merged.emails, cleanEmails(party.emails), (value) => value.toLowerCase());

  const incomingAddress = String(party.address || "").trim();
  if (!merged.address && incomingAddress) {
    merged.address = incomingAddress;
  } else if (
    merged.address &&
    incomingAddress &&
    normalizeClause(merged.address) !== normalizeClause(incomingAddress) &&
    !merged.addressConflict
  ) {
    merged.addressConflict = incomingAddress;
  }

  if (!merged.city && party.city) merged.city = party.city;
  if (!merged.state && party.state) merged.state = party.state;
  if (!merged.zipCode && party.zip_code) merged.zipCode = party.zip_code;
  if (!merged.country && party.country) merged.country = party.country;
}

function enrichMergedFromCustomer(merged, customer) {
  if (!customer) return;
  if (!merged.personName && customer.contact_name) {
    merged.personName = String(customer.contact_name).trim();
  }
  if (!merged.address && customer.full_address) {
    merged.address = String(customer.full_address).trim();
  }
  if (!merged.country && customer.country) {
    merged.country = String(customer.country).trim();
  }
  if (merged.taxIds.length === 0 && customer.tax_id) {
    addUnique(merged.taxIds, [String(customer.tax_id).trim()], (value) => value.toLowerCase());
  }
  addUnique(merged.phones, cleanPhones(customer.phone), (value) => value.replace(/\D/g, ""));
  addUnique(merged.emails, cleanEmails(customer.email), (value) => value.toLowerCase());
}

function planCustomer(merged, existing) {
  const row = {
    key: normalizeCompanyName(merged.companyName),
    companyName: merged.companyName,
    personName: merged.personName,
    position: positionLabel(merged.roles),
    address: merged.address,
    city: merged.city,
    state: merged.state,
    zipCode: merged.zipCode,
    country: merged.country,
    taxId: merged.taxIds.join(", "),
    phones: merged.phones,
    emails: merged.emails,
    sources: merged.sources,
    fullAddress: buildFullAddress(merged),
    addressConflict: null,
    fillFields: [],
    existingId: existing?.id ?? null,
  };

  if (!existing) {
    row.action = "create";
    row.selected = true;
    row.addressConflict = merged.addressConflict;
    return row;
  }

  const fill = blankFillCustomer(existing, row);
  row.fillFields = Object.keys(fill).filter((field) => field !== "note");
  const notesChanged = Object.prototype.hasOwnProperty.call(fill, "note");
  const existingAddress = String(existing.full_address || "").trim();
  const incomingAddress = String(row.fullAddress || "").trim();
  if (
    existingAddress &&
    incomingAddress &&
    normalizeClause(existingAddress) !== normalizeClause(incomingAddress)
  ) {
    row.addressConflict = existingAddress;
  } else if (merged.addressConflict && !row.addressConflict) {
    row.addressConflict = merged.addressConflict;
  }

  if (row.fillFields.length === 0 && !notesChanged) {
    row.action = "skip";
    row.selected = false;
    return row;
  }

  row.action = "update";
  row.selected = true;
  return row;
}

function planContact(merged, existing) {
  const row = {
    key: normalizeCompanyName(merged.companyName),
    companyName: merged.companyName,
    personName: merged.personName,
    position: positionLabel(merged.roles),
    address: merged.address,
    city: merged.city,
    state: merged.state,
    zipCode: merged.zipCode,
    country: merged.country,
    taxId: merged.taxIds.join(", "),
    phones: merged.phones,
    emails: merged.emails,
    sources: merged.sources,
    addressConflict: null,
    fillFields: [],
    existingId: existing?.id ?? null,
  };

  if (!existing) {
    row.action = "create";
    row.selected = true;
    row.addressConflict = merged.addressConflict;
    return row;
  }

  const fill = blankFillContact(existing, row);
  row.fillFields = Object.keys(fill).filter((field) => field !== "notes");
  const notesChanged = Object.prototype.hasOwnProperty.call(fill, "notes");
  const existingAddress = String(existing.address || "").trim();
  const incomingAddress = String(row.address || "").trim();
  if (
    existingAddress &&
    incomingAddress &&
    normalizeClause(existingAddress) !== normalizeClause(incomingAddress)
  ) {
    row.addressConflict = existingAddress;
  } else if (merged.addressConflict && !row.addressConflict) {
    row.addressConflict = merged.addressConflict;
  }

  if (row.fillFields.length === 0 && !notesChanged) {
    row.action = "skip";
    row.selected = false;
    return row;
  }

  row.action = "update";
  row.selected = true;
  return row;
}

function absorbClause(map, item, source, sortIndex) {
  const description = String(item?.body || item?.description || "").trim();
  if (!description) return;
  const key = clauseKey(description);
  const current = map.get(key);
  if (!current) {
    map.set(key, {
      key,
      name: clauseTitle(item.name, description),
      description,
      sources: source ? [source] : [],
      sortIndex,
    });
    return;
  }
  if (source) addUnique(current.sources, [source], (value) => value);
  if (!current.name && item.name) current.name = clauseTitle(item.name, description);
}

function planClauses(merged, existingRecords) {
  const existingByText = indexBy(existingRecords, (record) =>
    record.description ? clauseKey(record.description) : ""
  );
  return [...merged.values()]
    .sort((a, b) => a.sortIndex - b.sortIndex)
    .map((clause) => {
      const existing = existingByText.get(clause.key);
      return {
        ...clause,
        action: existing ? "skip" : "create",
        selected: !existing,
        existingId: existing?.id ?? null,
      };
    });
}

export function buildCatalogPlan(files, existing = {}) {
  const contacts = new Map();
  const arbitration = new Map();
  const specialConditions = new Map();
  let clauseOrder = 0;

  for (const file of Array.isArray(files) ? files : []) {
    const source = sourceLabel(file);
    for (const party of Array.isArray(file?.parties) ? file.parties : []) {
      const companyName = String(party.company_name || party.companyName || "").trim();
      if (!companyName || isBrokerName(companyName)) continue;
      const key = normalizeCompanyName(companyName);
      if (!key) continue;
      const merged = contacts.get(key) || emptyContact(companyName);
      if (!contacts.has(key)) contacts.set(key, merged);
      absorbParty(merged, {
        ...party,
        company_name: companyName,
        person_name: party.person_name || party.personName || "",
        zip_code: party.zip_code || party.zipCode || "",
        tax_id: party.tax_id || party.taxId || "",
      }, source);
    }

    if (file?.arbitration) {
      absorbClause(arbitration, file.arbitration, source, clauseOrder);
      clauseOrder += 1;
    }
    for (const condition of file?.specialConditions || file?.special_conditions || []) {
      absorbClause(specialConditions, condition, source, clauseOrder);
      clauseOrder += 1;
    }
  }

  const existingCustomers = indexBy(existing.customers || [], customerLookupKey);
  const existingContacts = indexBy(existing.contacts || [], contactLookupKey);
  const mergedParties = [...contacts.values()].map((merged) => {
    const customer = existingCustomers.get(normalizeCompanyName(merged.companyName));
    enrichMergedFromCustomer(merged, customer);
    return merged;
  });

  return {
    customers: mergedParties
      .map((merged) =>
        planCustomer(merged, existingCustomers.get(normalizeCompanyName(merged.companyName)))
      )
      .sort((a, b) => a.companyName.localeCompare(b.companyName)),
    contacts: mergedParties
      .map((merged) => planContact(merged, existingContacts.get(normalizeCompanyName(merged.companyName))))
      .sort((a, b) => a.companyName.localeCompare(b.companyName)),
    arbitrationRules: planClauses(arbitration, existing.arbitrationRules || []),
    specialConditions: planClauses(specialConditions, existing.specialConditions || []),
  };
}
