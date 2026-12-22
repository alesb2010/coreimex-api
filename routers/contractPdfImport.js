import { extractPdfText, assertReadableContractText } from "../lib/contractPdfText.js";
import { extractCatalogFromText } from "../lib/contractPdfExtract.js";
import { applyRecipientCustomer } from "../lib/contractPdfRecipient.js";
import {
  blankFillContact,
  blankFillCustomer,
  buildCatalogPlan,
  clauseCreateData,
  contactCreateData,
  customerCreateData,
  isBrokerName,
  normalizeClause,
  normalizeCompanyName,
  specialConditionCreateData,
} from "../lib/contractPdfPlan.js";

const CATALOG_SELECT = {
  contacts: {
    id: true,
    company_name: true,
    full_name: true,
    first_name: true,
    last_name: true,
    phone: true,
    email: true,
    address: true,
    city: true,
    state: true,
    zip_code: true,
    country: true,
    notes: true,
    position: true,
    customer_id: true,
  },
  customers: {
    id: true,
    name: true,
    full_name: true,
    full_address: true,
    country: true,
    tax_id: true,
    contact_name: true,
    whatsapp: true,
    phone: true,
    email: true,
    note: true,
  },
  clauses: {
    id: true,
    name: true,
    description: true,
    order: true,
  },
};

async function loadCatalog(prisma) {
  const [contacts, customers, arbitrationRules, specialConditions] = await Promise.all([
    prisma.contact.findMany({ select: CATALOG_SELECT.contacts }),
    prisma.customer.findMany({ select: CATALOG_SELECT.customers }),
    prisma.arbitrationRule.findMany({ select: CATALOG_SELECT.clauses }),
    prisma.specialCondition.findMany({ select: CATALOG_SELECT.clauses }),
  ]);
  return { contacts, customers, arbitrationRules, specialConditions };
}

function sendRouteError(reply, error, filename) {
  const statusCode = error.statusCode || 500;
  return reply.code(statusCode).send({
    error: error.code || "request_failed",
    message: error.message || "Request failed",
    filename: filename || undefined,
  });
}

function indexContacts(contacts) {
  const map = new Map();
  for (const contact of contacts) {
    const company = normalizeCompanyName(contact.company_name || "");
    const full = normalizeCompanyName(contact.full_name || "");
    const key = company || full;
    if (key && !map.has(key)) map.set(key, contact);
  }
  return map;
}

function indexCustomers(customers) {
  const map = new Map();
  for (const customer of customers) {
    const key =
      normalizeCompanyName(customer.name || "") ||
      normalizeCompanyName(customer.full_name || "");
    if (key && !map.has(key)) map.set(key, customer);
  }
  return map;
}

function indexClauses(records) {
  const map = new Map();
  for (const record of records) {
    const key = normalizeClause(record.description || "");
    if (key && !map.has(key)) map.set(key, record);
  }
  return map;
}

async function commitCustomers(prisma, rows, existingCustomers) {
  const byKey = indexCustomers(existingCustomers);
  const results = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] };
  const customerIdByKey = new Map();
  for (const [key, customer] of byKey) {
    if (customer?.id) customerIdByKey.set(key, customer.id);
  }

  for (const row of Array.isArray(rows) ? rows : []) {
    const companyName = String(row?.companyName || "").trim();
    const key = normalizeCompanyName(companyName);

    if (!row || row.selected === false || row.action === "skip") {
      if (row) results.skipped += 1;
      continue;
    }

    if (!companyName || isBrokerName(companyName)) {
      results.failed += 1;
      results.errors.push({
        target: "customer",
        name: companyName || "Customer",
        error: companyName ? "Coreimex is the broker and is not imported" : "Missing company name",
      });
      continue;
    }

    try {
      const existing = byKey.get(key);
      if (!existing) {
        const created = await prisma.customer.create({ data: customerCreateData(row) });
        byKey.set(key, created);
        if (created?.id) customerIdByKey.set(key, created.id);
        results.created += 1;
        continue;
      }

      const data = blankFillCustomer(existing, row);
      if (Object.keys(data).length === 0) {
        results.skipped += 1;
        continue;
      }
      const updated = await prisma.customer.update({
        where: { id: existing.id },
        data,
      });
      byKey.set(key, { ...existing, ...updated });
      if (updated?.id) customerIdByKey.set(key, updated.id);
      results.updated += 1;
    } catch (error) {
      results.failed += 1;
      results.errors.push({
        target: "customer",
        name: companyName,
        error: error.message || "Failed to save customer",
      });
    }
  }

  return { results, customerIdByKey };
}

async function commitContacts(prisma, rows, existingContacts, customerIdByKey) {
  const byKey = indexContacts(existingContacts);
  const results = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] };

  for (const row of Array.isArray(rows) ? rows : []) {
    const companyName = String(row?.companyName || "").trim();
    const key = normalizeCompanyName(companyName);
    const customerId = customerIdByKey.get(key) || row?.customerId || null;

    if (!row || row.selected === false || row.action === "skip") {
      const existing = key ? byKey.get(key) : null;
      if (existing && !existing.customer_id && customerId) {
        try {
          const updated = await prisma.contact.update({
            where: { id: existing.id },
            data: { customer_id: customerId },
          });
          byKey.set(key, { ...existing, ...updated });
          results.updated += 1;
        } catch (error) {
          results.failed += 1;
          results.errors.push({
            target: "contact",
            name: companyName || "Contact",
            error: error.message || "Failed to link contact to customer",
          });
        }
      } else if (row) {
        results.skipped += 1;
      }
      continue;
    }

    if (!companyName || isBrokerName(companyName)) {
      results.failed += 1;
      results.errors.push({
        target: "contact",
        name: companyName || "Contact",
        error: companyName ? "Coreimex is the broker and is not imported" : "Missing company name",
      });
      continue;
    }

    try {
      const existing = byKey.get(key);
      const payload = customerId ? { ...row, customerId } : row;
      if (!existing) {
        const created = await prisma.contact.create({ data: contactCreateData(payload) });
        byKey.set(key, created);
        results.created += 1;
        continue;
      }

      const data = blankFillContact(existing, payload);
      if (Object.keys(data).length === 0) {
        results.skipped += 1;
        continue;
      }
      const updated = await prisma.contact.update({
        where: { id: existing.id },
        data,
      });
      byKey.set(key, { ...existing, ...updated });
      results.updated += 1;
    } catch (error) {
      results.failed += 1;
      results.errors.push({
        target: "contact",
        name: companyName,
        error: error.message || "Failed to save contact",
      });
    }
  }

  return results;
}

async function commitClauses(prisma, model, rows, existingRecords, emptyResultName) {
  const byText = indexClauses(existingRecords);
  const results = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] };
  const pending = (Array.isArray(rows) ? rows : [])
    .filter((row) => row && row.selected !== false && row.action !== "skip")
    .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0));

  for (const row of Array.isArray(rows) ? rows : []) {
    if (row && (row.selected === false || row.action === "skip")) results.skipped += 1;
  }

  const aggregate = await prisma[model].aggregate({ _max: { order: true } });
  let order = (aggregate._max.order ?? 0) + 1;

  for (const row of pending) {
    const description = String(row.description || "").trim();
    const name = String(row.name || "").trim() || emptyResultName;
    if (!description) {
      results.failed += 1;
      results.errors.push({
        target: model,
        name,
        error: "Missing clause text",
      });
      continue;
    }

    const key = normalizeClause(description);
    if (byText.has(key)) {
      results.skipped += 1;
      continue;
    }

    try {
      const created = await prisma[model].create({
        data: model === "specialCondition"
          ? specialConditionCreateData(row, order)
          : clauseCreateData(row, order),
      });
      order += 1;
      byText.set(key, created);
      results.created += 1;
    } catch (error) {
      results.failed += 1;
      results.errors.push({
        target: model,
        name,
        error: error.message || "Failed to save clause",
      });
    }
  }

  return results;
}

async function contractPdfImportRoutes(fastify, options) {
  const { prisma } = options;

  fastify.post("/contract-pdf/extract", {
    preHandler: [fastify.authenticate],
    bodyLimit: 52 * 1024 * 1024,
    schema: {
      tags: ["Contract PDF Import"],
      summary: "Extract customers, contacts, arbitration, and special conditions from one contract PDF",
      security: [{ bearerAuth: [] }],
      consumes: ["multipart/form-data"],
    },
  }, async (request, reply) => {
    let filename = "";
    try {
      const data = await request.file();
      if (!data) {
        return reply.code(400).send({ error: "no_file", message: "No PDF provided" });
      }

      filename = data.filename || "contract.pdf";
      const mime = String(data.mimetype || "").toLowerCase();
      if (!filename.toLowerCase().endsWith(".pdf") && mime !== "application/pdf") {
        return reply.code(400).send({
          error: "not_pdf",
          message: "Only PDF files can be imported",
          filename,
        });
      }

      const chunks = [];
      for await (const chunk of data.file) chunks.push(chunk);
      if (data.file.truncated) {
        return reply.code(413).send({
          error: "file_too_large",
          message: "PDF exceeds the 50MB limit",
          filename,
        });
      }

      const text = assertReadableContractText(await extractPdfText(Buffer.concat(chunks)));
      const extracted = await extractCatalogFromText(text, filename);
      return applyRecipientCustomer(extracted, text);
    } catch (error) {
      request.log.error({
        msg: error.message || "Failed to extract the PDF",
        code: error.code,
        filename,
      });
      return sendRouteError(reply, error, filename);
    }
  });

  fastify.post("/contract-pdf/preview", {
    preHandler: [fastify.authenticate],
    bodyLimit: 20 * 1024 * 1024,
    schema: {
      tags: ["Contract PDF Import"],
      summary: "Dedupe extracted contract catalogs against saved records",
      security: [{ bearerAuth: [] }],
    },
  }, async (request, reply) => {
    try {
      const files = request.body?.files;
      if (!Array.isArray(files)) {
        return reply.code(400).send({ error: "invalid_body", message: "files must be an array" });
      }
      const existing = await loadCatalog(prisma);
      return buildCatalogPlan(files, existing);
    } catch (error) {
      request.log.error(error);
      return sendRouteError(reply, error);
    }
  });

  fastify.post("/contract-pdf/commit", {
    preHandler: [fastify.authenticate],
    bodyLimit: 20 * 1024 * 1024,
    schema: {
      tags: ["Contract PDF Import"],
      summary: "Create or fill the reviewed customers, contacts, arbitration rules, and special conditions",
      security: [{ bearerAuth: [] }],
    },
  }, async (request, reply) => {
    try {
      const body = request.body || {};
      const existing = await loadCatalog(prisma);
      const customersCommit = await commitCustomers(prisma, body.customers, existing.customers);
      const contacts = await commitContacts(
        prisma,
        body.contacts,
        existing.contacts,
        customersCommit.customerIdByKey
      );
      const arbitrationRules = await commitClauses(
        prisma,
        "arbitrationRule",
        body.arbitrationRules,
        existing.arbitrationRules,
        "Imported arbitration"
      );
      const specialConditions = await commitClauses(
        prisma,
        "specialCondition",
        body.specialConditions,
        existing.specialConditions,
        "Imported condition"
      );
      return {
        customers: customersCommit.results,
        contacts,
        arbitrationRules,
        specialConditions,
      };
    } catch (error) {
      request.log.error(error);
      return sendRouteError(reply, error);
    }
  });
}

export default contractPdfImportRoutes;
