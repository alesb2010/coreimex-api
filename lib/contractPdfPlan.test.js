import assert from "node:assert/strict";
import { sanitizeExtraction } from "./contractPdfExtract.js";

const tests = [];
function test(name, fn) {
  tests.push([name, fn]);
}
import {
  blankFillContact,
  blankFillCustomer,
  buildCatalogPlan,
  buildFullAddress,
  contactCreateData,
  customerCreateData,
  isBrokerName,
  normalizeCompanyName,
} from "./contractPdfPlan.js";

const ARBITRATION = `Any controversy or claim arising out of or relating to this contract shall be resolved exclusively by arbitration administered by the International Centre for Dispute Resolution in New York.`;

const SHARED_DOCUMENTS = `1) Sellers shall provide Buyers the following documents: a) Bills of lading. b) Commercial invoices.`;
const SHARED_INSTRUCTIONS = `2) Buyers shall provide full shipping instructions to Sellers not later than 30 days prior to the contract shipping period.`;
const DENSITY = `6) Buyers kindly request Sellers to take good care of the bulk density. Consignment shall arrive at destination with min 570 GL.`;
const SINGLE_BL = `8) Seller kindly request to Buyers to ship in the same vessel with one single bill of lading.`;

function sampleFiles() {
  return [
    {
      filename: "C5057 - Synthite.pdf",
      contractNumber: "C5057",
      parties: [
        {
          role: "seller",
          company_name: "TJ Comercio da Amazonia Ltda",
          person_name: "",
          address: "Av Presidente Vargas 4637 Ianetama",
          city: "Castanhal",
          state: "PA",
          zip_code: "68740-005",
          country: "Brazil",
          tax_id: "07.125.702/0001-40",
          phones: ["+55 (85) 3113-3816"],
          emails: ["julianocamara@coreimex.com"],
        },
        {
          role: "buyer",
          company_name: "Synthite Industries Ltd.",
          person_name: "",
          address: "Synthite Taste Park Pancode",
          city: "Kerala",
          state: "",
          zip_code: "682310",
          country: "India",
          tax_id: "",
          phones: [],
          emails: [],
        },
        {
          role: "broker",
          company_name: "COREIMEX Representações Ltda.",
          person_name: "",
          address: "Rua Zildenia, 1166",
          city: "Eusébio",
          state: "Ceará",
          zip_code: "61760-000",
          country: "Brasil",
          tax_id: "17.112.789/0001-75",
          phones: ["+55 (85) 3113-3816"],
          emails: ["andreamacedo@coreimex.com"],
        },
      ],
      arbitration: { name: "ASTA / AAA New York", body: ARBITRATION },
      specialConditions: [
        { name: "Documents provided by sellers", body: SHARED_DOCUMENTS },
        { name: "Shipping instructions", body: SHARED_INSTRUCTIONS },
        { name: "Bulk density", body: DENSITY },
      ],
    },
    {
      filename: "C5065 - Nishant.pdf",
      contractNumber: "C5065",
      parties: [
        {
          role: "seller",
          company_name: "Millar Importacao E Exportacao Ltda.",
          person_name: "",
          address: "Corrego Santa Ines, Boa Esperanca",
          city: "Boa Esperança",
          state: "ES",
          zip_code: "29845000",
          country: "Brazil",
          tax_id: "04.331.164/0008-29",
          phones: [],
          emails: [],
        },
        {
          role: "buyer",
          company_name: "Nishant Export",
          person_name: "",
          address: "No. 8/141, Puthenthode Kannamaly",
          city: "Cochin",
          state: "Kerala",
          zip_code: "682008",
          country: "India",
          tax_id: "",
          phones: [],
          emails: ["buyer@nishant.example"],
        },
      ],
      arbitration: {
        name: "AAA New York arbitration",
        body: ARBITRATION.replace(/\s+/g, "  "),
      },
      specialConditions: [
        { name: "Seller documents", body: SHARED_DOCUMENTS },
        { name: "Shipping instructions", body: SHARED_INSTRUCTIONS },
        { name: "Single bill of lading", body: SINGLE_BL },
      ],
    },
  ];
}

test("company names ignore suffix and accents", () => {
  assert.equal(
    normalizeCompanyName("Synthite Industries Ltd."),
    normalizeCompanyName("Synthite Industries LTD")
  );
  assert.equal(isBrokerName("COREIMEX Representações Ltda."), true);
});

test("sanitize extraction keeps seller and buyer text", () => {
  const extracted = sanitizeExtraction(
    {
      contract_number: "C5057",
      parties: sampleFiles()[0].parties,
      arbitration: sampleFiles()[0].arbitration,
      special_conditions: sampleFiles()[0].specialConditions,
    },
    "C5057 - Synthite.pdf"
  );
  assert.equal(extracted.contractNumber, "C5057");
  assert.equal(extracted.parties.length, 3);
  assert.equal(extracted.specialConditions.length, 3);
});

test("shared clauses collapse and Coreimex is dropped", () => {
  const plan = buildCatalogPlan(sampleFiles(), {
    contacts: [],
    customers: [],
    arbitrationRules: [],
    specialConditions: [],
  });

  assert.equal(plan.contacts.some((contact) => /coreimex/i.test(contact.companyName)), false);
  assert.equal(plan.customers.some((customer) => /coreimex/i.test(customer.companyName)), false);
  assert.equal(plan.contacts.length, 4);
  assert.equal(plan.customers.length, 4);
  assert.equal(plan.arbitrationRules.filter((rule) => rule.action === "create").length, 1);
  assert.deepEqual(plan.arbitrationRules[0].sources, ["C5057", "C5065"]);

  const conditionNames = plan.specialConditions.map((condition) => condition.description);
  assert.equal(plan.specialConditions.length, 4);
  assert.equal(conditionNames.filter((text) => text === SHARED_DOCUMENTS).length, 1);
  assert.equal(conditionNames.filter((text) => text === SHARED_INSTRUCTIONS).length, 1);
  assert.ok(conditionNames.includes(DENSITY));
  assert.ok(conditionNames.includes(SINGLE_BL));

  const seller = plan.contacts.find((contact) => contact.companyName.startsWith("TJ Comercio"));
  assert.equal(seller.position, "Seller");
  assert.deepEqual(seller.phones, []);
  assert.deepEqual(seller.emails, []);
  assert.equal(seller.taxId, "07.125.702/0001-40");
  assert.match(contactCreateData(seller).notes, /Tax ID: 07\.125\.702\/0001-40/);
  assert.equal(contactCreateData(seller).first_name, "TJ Comercio da Amazonia Ltda");
  assert.equal(contactCreateData(seller).last_name, "");

  const sellerCustomer = plan.customers.find((customer) => customer.companyName.startsWith("TJ Comercio"));
  assert.equal(sellerCustomer.action, "create");
  assert.equal(sellerCustomer.city, "Castanhal");
  assert.equal(
    sellerCustomer.fullAddress,
    "Av Presidente Vargas 4637 Ianetama, Castanhal, PA, 68740-005"
  );
  const createdCustomer = customerCreateData(sellerCustomer);
  assert.equal(createdCustomer.name, "TJ Comercio da Amazonia Ltda");
  assert.equal(createdCustomer.tax_id, "07.125.702/0001-40");
  assert.equal(createdCustomer.country, "Brazil");
  assert.deepEqual(createdCustomer.phone, []);
  assert.match(createdCustomer.note, /Tax ID: 07\.125\.702\/0001-40/);
});

test("existing contact fills empty phone and email and keeps a different address", () => {
  const plan = buildCatalogPlan(sampleFiles(), {
    contacts: [
      {
        id: 9,
        company_name: "Nishant Export",
        full_name: "Nishant Export",
        phone: [],
        email: [],
        address: "Old warehouse, Cochin",
        city: "Cochin",
        state: "Kerala",
        zip_code: "682008",
        country: "India",
        notes: "",
      },
    ],
    customers: [
      {
        id: 21,
        name: "Nishant Export",
        full_name: "Nishant Export",
        full_address: "Old warehouse, Cochin",
        country: "India",
        tax_id: "",
        contact_name: "",
        phone: [],
        email: [],
        note: "",
      },
    ],
    arbitrationRules: [
      { id: 3, name: "Existing", description: ARBITRATION, order: 1 },
    ],
    specialConditions: [
      { id: 4, name: "Documents", description: SHARED_DOCUMENTS, order: 1 },
    ],
  });

  const nishant = plan.contacts.find((contact) => contact.companyName === "Nishant Export");
  assert.equal(nishant.action, "update");
  assert.equal(nishant.existingId, 9);
  assert.equal(nishant.addressConflict, "Old warehouse, Cochin");
  assert.ok(nishant.fillFields.includes("email"));
  assert.equal(nishant.fillFields.includes("address"), false);

  const fill = blankFillContact(
    {
      phone: [],
      email: null,
      address: "Old warehouse, Cochin",
      city: "Cochin",
      notes: "",
    },
    nishant
  );
  assert.deepEqual(fill.email, ["buyer@nishant.example"]);
  assert.equal(fill.address, undefined);
  assert.match(fill.notes, /Source: C5065/);

  const nishantCustomer = plan.customers.find((customer) => customer.companyName === "Nishant Export");
  assert.equal(nishantCustomer.action, "update");
  assert.equal(nishantCustomer.existingId, 21);
  assert.equal(nishantCustomer.addressConflict, "Old warehouse, Cochin");
  assert.ok(nishantCustomer.fillFields.includes("email"));
  assert.equal(nishantCustomer.fillFields.includes("full_address"), false);

  const customerFill = blankFillCustomer(
    {
      phone: [],
      email: [],
      full_address: "Old warehouse, Cochin",
      country: "India",
      tax_id: "",
      contact_name: "",
      note: "",
    },
    nishantCustomer
  );
  assert.deepEqual(customerFill.email, ["buyer@nishant.example"]);
  assert.equal(customerFill.full_address, undefined);
  assert.match(customerFill.note, /Source: C5065/);

  assert.equal(plan.arbitrationRules[0].action, "skip");
  assert.equal(plan.arbitrationRules[0].selected, false);
  const documents = plan.specialConditions.find((condition) => condition.description === SHARED_DOCUMENTS);
  assert.equal(documents.action, "skip");
  assert.equal(
    plan.specialConditions.filter((condition) => condition.action === "create").length,
    3
  );
});

test("an existing customer fills empty PDF fields used by the contact", () => {
  const plan = buildCatalogPlan(
    [
      {
        filename: "C5065 - Nishant.pdf",
        contractNumber: "C5065",
        parties: [
          {
            role: "buyer",
            company_name: "Nishant Export",
            person_name: "",
            address: "",
            city: "",
            state: "",
            zip_code: "",
            country: "",
            tax_id: "",
            phones: [],
            emails: [],
          },
        ],
      },
    ],
    {
      contacts: [],
      customers: [
        {
          id: 21,
          name: "Nishant Export",
          full_name: "Nishant Export",
          full_address: "No. 8/141, Puthenthode Kannamaly, Cochin",
          country: "India",
          tax_id: "GST-123",
          contact_name: "Anita Nair",
          phone: ["+91 484 111111"],
          email: ["buyer@nishant.example"],
          note: "",
        },
      ],
      arbitrationRules: [],
      specialConditions: [],
    }
  );

  const contact = plan.contacts[0];
  assert.equal(contact.personName, "Anita Nair");
  assert.equal(contact.address, "No. 8/141, Puthenthode Kannamaly, Cochin");
  assert.equal(contact.country, "India");
  assert.equal(contact.taxId, "GST-123");
  assert.deepEqual(contact.phones, ["+91 484 111111"]);
  assert.deepEqual(contact.emails, ["buyer@nishant.example"]);
  assert.equal(plan.customers[0].action, "update");
  assert.equal(plan.customers[0].fillFields.length, 0);
});

test("full address keeps city and zip without repeating them", () => {
  assert.equal(
    buildFullAddress({
      address: "Av Presidente Vargas 4637 Ianetama",
      city: "Castanhal",
      state: "PA",
      zipCode: "68740-005",
    }),
    "Av Presidente Vargas 4637 Ianetama, Castanhal, PA, 68740-005"
  );
  assert.equal(
    buildFullAddress({
      address: "Castanhal, PA",
      city: "Castanhal",
      state: "PA",
      zipCode: "",
    }),
    "Castanhal, PA"
  );
});

test("a person name is split into first and last name", () => {
  const data = contactCreateData({
    companyName: "Nishant Export",
    personName: "Anita Nair",
    position: "Buyer",
    phones: [],
    emails: [],
    sources: ["C5065"],
  });
  assert.equal(data.first_name, "Anita");
  assert.equal(data.last_name, "Nair");
  assert.equal(data.full_name, "Anita Nair");
  assert.equal(data.company_name, "Nishant Export");
});

for (const [name, fn] of tests) {
  await fn();
  console.log(`ok - ${name}`);
}
