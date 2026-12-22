import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extractPdfText } from "./contractPdfText.js";
import { applyRecipientCustomer, parseRecipientCustomer } from "./contractPdfRecipient.js";
import { buildCatalogPlan, customerCreateData } from "./contractPdfPlan.js";

const NISHANT_TEXT = `COREIMEX Representações Ltda. - CNPJ: 17.112.789/0001-75.
Rua Zildenia, 1166, Sala: 02 - Zip Code: 61760-000 - Eusébio, Ceará, Brasil
T.: +55 (85) 3113-3816 E-mail: julianocamara@coreimex.com / andreamacedo@coreimex.com
Nishant Export
No. 8/141, E, F, G, Puthenthode Kannamaly
Cochin, Kerala 682008
India
17 June 2024
BROKERAGE CONTRACT
Seller: Millar Importacao E Exportacao Ltda.
Buyer: Nishant Export, No. 8/141, E, F, G, Puthenthode Kannamaly, Cochin, Kerala 682008. India.`;

const SYNTHITE_TEXT = `COREIMEX Representações Ltda. - CNPJ: 17.112.789/0001-75.
Rua Zildenia, 1166, Sala: 02 - Zip Code: 61760-000 - Eusébio, Ceará, Brasil
T.: +55 (85) 3113-3816 E-mail: julianocamara@coreimex.com / andreamacedo@coreimex.com
Synthite Industries Ltd.
Synthite Taste Park Pancode,
Kerala 682310 - India.
11 June 2024
BROKERAGE CONTRACT
Buyer: Synthite Industries Ltd., Synthite Taste Park Pancode, Kerala 682310, India.`;

const tests = [];
function test(name, fn) {
  tests.push([name, fn]);
}

test("the first address block is the Nishant customer", () => {
  const customer = parseRecipientCustomer(NISHANT_TEXT);
  assert.equal(customer.company_name, "Nishant Export");
  assert.equal(customer.address, "No. 8/141, E, F, G, Puthenthode Kannamaly");
  assert.equal(customer.city, "Cochin");
  assert.equal(customer.state, "Kerala");
  assert.equal(customer.zip_code, "682008");
  assert.equal(customer.country, "India");
});

test("the first address block is the Synthite customer", () => {
  const customer = parseRecipientCustomer(SYNTHITE_TEXT);
  assert.equal(customer.company_name, "Synthite Industries Ltd.");
  assert.equal(customer.address, "Synthite Taste Park Pancode");
  assert.equal(customer.state, "Kerala");
  assert.equal(customer.zip_code, "682310");
  assert.equal(customer.country, "India");
});

test("recipient customer data is saved on the customer record", () => {
  const extracted = applyRecipientCustomer(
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
        {
          role: "seller",
          company_name: "Millar Importacao E Exportacao Ltda.",
          person_name: "",
          address: "Corrego Santa Ines",
          city: "Boa Esperança",
          state: "ES",
          zip_code: "29845000",
          country: "Brazil",
          tax_id: "04.331.164/0008-29",
          phones: [],
          emails: [],
        },
      ],
    },
    NISHANT_TEXT
  );

  assert.equal(extracted.parties[0].company_name, "Nishant Export");
  assert.equal(extracted.parties[0].role, "buyer");
  assert.equal(extracted.parties[0].city, "Cochin");

  const plan = buildCatalogPlan([extracted], { customers: [], contacts: [] });
  const customer = plan.customers.find((row) => row.companyName === "Nishant Export");
  const created = customerCreateData(customer);
  assert.equal(created.name, "Nishant Export");
  assert.equal(created.country, "India");
  assert.match(created.full_address, /Puthenthode Kannamaly/);
  assert.match(created.full_address, /Cochin/);
  assert.match(created.full_address, /682008/);
});

const samplePdf =
  "/home/alexandre/.cursor/projects/mnt-08eeec93-1efa-4ec5-9b9c-83fb7789c963-Projects-Coreimex/attachments/5e3813e3-8baf-441c-9d97-b43ec48b1875/C5065_-_Nishant-1.pdf";

test("sample C5065 PDF first block is Nishant Export", async () => {
  try {
    const text = await extractPdfText(await readFile(samplePdf));
    const customer = parseRecipientCustomer(text);
    assert.equal(customer.company_name, "Nishant Export");
    assert.equal(customer.city, "Cochin");
    assert.equal(customer.country, "India");
    assert.match(customer.address, /Puthenthode Kannamaly/);
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("skipped - sample PDF was not found");
      return;
    }
    throw error;
  }
});

for (const [name, fn] of tests) {
  await fn();
  console.log(`ok - ${name}`);
}
