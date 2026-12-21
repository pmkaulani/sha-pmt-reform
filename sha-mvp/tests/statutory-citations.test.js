import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const read = (relativePath) => fs.readFileSync(path.resolve(__dirname, relativePath), "utf8");

test("Non-salaried contribution rate and floor cite Regulation 17; financial assistance cites Regulation 18", () => {
  const receiptViewModel = read("../src/presentation/receipt-view-model.js");
  const statement = read("../src/presentation/ContributionStatementDocument.jsx");
  const correction = read("../src/presentation/recalculate-correction.js");
  const registry = read("../src/lib/sha-baseline-registry.js");
  const evaluationRegistry = read("../src/lib/evaluation-model-registry.js");

  assert.match(receiptViewModel, /rate: "Regulation 17\(1\)/);
  assert.match(receiptViewModel, /floor: "Regulation 17\(2\)/);
  assert.match(receiptViewModel, /financialAssistance: "Regulation 18/);

  assert.match(statement, /Rate: 2\.75% · Regulation 17\(1\)/);
  assert.match(statement, /Minimum: KSh 300\/month · Regulation 17\(2\)/);
  assert.match(statement, /Financial assistance · Regulation 18/);

  assert.match(correction, /Regulation 17\(2\)/);
  assert.doesNotMatch(correction, /Regulation 18\(2\)/);

  assert.match(registry, /Regulation 17\(1\) & \(2\) establish non-salaried/);
  assert.match(registry, /Regulation 18 governs financial assistance/);
  assert.match(evaluationRegistry, /Regulation 17 for non-salaried contributions/);
});

test("The guided deck includes the declaration verification stage before review and calculation", () => {
  const slides = read("../src/presentation/presentation-slides.js");
  const verification = slides.indexOf('id: "verification"');
  const review = slides.indexOf('id: "review"');
  const logic = slides.indexOf('id: "logic"');

  assert.ok(verification >= 0);
  assert.ok(review > verification);
  assert.ok(logic > review);
});
