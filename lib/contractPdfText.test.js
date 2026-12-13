import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extractPdfText } from "./contractPdfText.js";

const samples = [
  {
    file: process.env.CONTRACT_PDF_C5057,
    contractNumber: "C5057",
    party: "Synthite",
  },
  {
    file: process.env.CONTRACT_PDF_C5065,
    contractNumber: "C5065",
    party: "Nishant",
  },
].filter((sample) => sample.file);

if (samples.length < 2) {
  console.log("skipped - sample PDF paths were not set");
} else {

  for (const sample of samples) {
    const text = await extractPdfText(await readFile(sample.file));
    assert.ok(text.length > 200, `${sample.contractNumber} has readable text`);
    assert.match(text, new RegExp(sample.contractNumber));
    assert.match(text, /Seller:/);
    assert.match(text, /Buyer:/);
    assert.match(text, /Arbitration:/);
    assert.match(text, /Special/);
    assert.match(text, new RegExp(sample.party));
    console.log(`ok - ${sample.contractNumber} text`);
  }
}
