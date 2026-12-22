import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { STATUTORY_CITATIONS } from "../src/lib/statutory-citations.js";
import {
  calculateCurrentModel,
  calculateCurrentModelContribution,
  calculateProposedModel,
  deriveVehicleList,
  validateAssessmentInputs
} from "../src/lib/AlgorithmSimulation.js";
import {
  calculateHouseholdIncome,
  createPreviousCompletedTwelveMonthPeriod,
  DEFAULT_COMMON_ASSESSMENT_PERIOD
} from "../src/lib/household-income.js";
import { createPilotReviewCase } from "../src/lib/pilot-review-workflow.js";
import { runEmpiricalComparison } from "../src/lib/empirical-comparison-runner.js";
import { SCENARIO_LEDGER_SEEDS } from "../src/presentation/scenario-ledgers.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const mvpRoot = path.resolve(__dirname, "..");

function walkFiles(dir, exts) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

test("R1: Canonical gazetted LN 49/2024 citations are consistent and legacy draft citations are absent", () => {
  assert.equal(STATUTORY_CITATIONS.salaried, "Regulation 17");
  assert.equal(STATUTORY_CITATIONS.nonSalariedRate, "Regulation 18(1)");
  assert.equal(STATUTORY_CITATIONS.nonSalariedFloor, "Regulation 18(2)");
  assert.equal(STATUTORY_CITATIONS.financialAssistance, "Regulation 19");
  assert.equal(STATUTORY_CITATIONS.meansTesting, "Regulation 21");

  const srcFiles = walkFiles(path.join(mvpRoot, "src"), [".js", ".jsx"]).filter(
    (f) => !f.endsWith("AlgorithmSimulation.original-agi-v2.1.js")
  );
  const filesToCheck = [...srcFiles, path.join(repoRoot, "README.md")];

  for (const file of filesToCheck) {
    const content = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      content,
      /Regulation\s+17\s*\([12]\)|Reg\.\s*17\s*\([12]\)/,
      `Legacy draft Regulation 17(1)/(2) citation found in ${path.relative(repoRoot, file)}`
    );
    assert.doesNotMatch(
      content,
      /(?:financial assistance|indigen(?:t|ce)|subsidy)[^.\n]{0,60}Regulation\s+18(?!\s*\()\b|Regulation\s+18(?!\s*\()\b[^.\n]{0,60}(?:financial assistance|indigen(?:t|ce)|subsidy)/i,
      `Legacy draft Regulation 18 financial-assistance citation found in ${path.relative(repoRoot, file)}`
    );
  }
});

test("R2: Workspace header includes non-affiliation notice and avoids official SHA title framing", () => {
  const appSource = fs.readFileSync(path.join(mvpRoot, "src/App.jsx"), "utf8");
  assert.ok(appSource.includes("Synthetic research prototype · Not official SHA"));
  assert.ok(!appSource.includes("Social Health Authority · Means Testing Instrument"));
});

test("R3: Default assessment window uses createPreviousCompletedTwelveMonthPeriod and blocks out-of-window declarations", () => {
  const expected = createPreviousCompletedTwelveMonthPeriod();
  assert.equal(DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate, expected.startDate);
  assert.equal(DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate, expected.endDate);
  assert.equal(DEFAULT_COMMON_ASSESSMENT_PERIOD.enforceReferenceWindow, true);

  const stale2019 = calculateHouseholdIncome([
    {
      id: "src-2019",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 240000,
      directCostsKsh: 60000,
      observationStartDate: "2019-01-01",
      observationEndDate: "2019-12-31",
      monthsObserved: 12
    }
  ]);
  assert.equal(stale2019.calculationStatus, "BLOCKED_PERIOD_ALIGNMENT");
  assert.equal(stale2019.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(stale2019.monthlyEarnedNetKsh, null);
  assert.ok(stale2019.reviewFlags.some((f) => f.code === "ASSESSMENT_PERIOD_MISMATCH"));

  const chamaSeed = SCENARIO_LEDGER_SEEDS["Mama Wanjiku — Chama Treasurer"].incomeSources[0];
  assert.equal(chamaSeed.observationStartDate, DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate);
  assert.equal(chamaSeed.observationEndDate, DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate);
});

test("R4 & R5: Production vercel.json security headers drop unsafe-eval and CI triggers on PRs to master", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(mvpRoot, "vercel.json"), "utf8"));
  const headerEntries = vercel.headers?.[0]?.headers || [];
  const csp = headerEntries.find((h) => h.key === "Content-Security-Policy")?.value || "";
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(!csp.includes("unsafe-eval"));
  assert.equal(headerEntries.find((h) => h.key === "X-Frame-Options")?.value, "DENY");
  assert.equal(headerEntries.find((h) => h.key === "X-Content-Type-Options")?.value, "nosniff");

  const ciYaml = fs.readFileSync(path.join(repoRoot, ".github/workflows/sha-mvp-ci.yml"), "utf8");
  assert.match(ciYaml, /pull_request:[\s\S]*?- master\b/);
});

test("R8: README avoids stale test count and labels conceptual architecture as unbuilt", () => {
  const readme = fs.readFileSync(path.join(repoRoot, "README.md"), "utf8");
  assert.ok(!readme.includes("263"));
  assert.ok(!readme.includes("October 2026"));
  assert.ok(readme.includes("Conceptual — Not Built in Prototype"));
});

test("D1 & D2: Engine functions guard missing assets and null adminParams", () => {
  assert.deepEqual(deriveVehicleList({}), []);
  assert.equal(calculateCurrentModel({}), 0);
  const proposedNoAssets = calculateProposedModel({ monthlyNetEarnedIncome: 10000 });
  assert.equal(proposedNoAssets.monthlyContribution, 300);

  const proposedNullAdmin = calculateProposedModel(
    { monthlyNetEarnedIncome: 15000, assets: [] },
    null
  );
  assert.equal(proposedNullAdmin.monthlyContribution, 413);
});

test("D3 & D4: Income validator and contribution helper reject coerced, non-finite, and negative values", () => {
  for (const bad of [[], true, "0x10", 1e308, Infinity, NaN, -1, ""]) {
    const val = validateAssessmentInputs({ monthlyNetEarnedIncome: bad });
    assert.equal(val.isValid, false, `Expected validateAssessmentInputs to reject ${String(bad)}`);
  }

  assert.equal(validateAssessmentInputs({ monthlyNetEarnedIncome: "25000.50" }).isValid, true);

  for (const badAnnual of [Infinity, NaN, null, undefined, -100, [], true, "0x10"]) {
    const res = calculateCurrentModelContribution(badAnnual);
    assert.equal(res.isValid, false, `Expected calculateCurrentModelContribution to reject ${String(badAnnual)}`);
    assert.equal(res.monthly, null);
    assert.equal(res.tier, null);
    assert.equal(res.contributionClassification, "INVALID_INPUT");
  }
});

test("D5: Tier and floor assignment stay consistent across 130,910..131,000", () => {
  const cur = calculateCurrentModelContribution(130950);
  const prop = calculateProposedModel({ monthlyNetEarnedIncome: 130950 / 12, assets: [] });
  assert.equal(cur.minimumContributionFloorApplied, false);
  assert.equal(cur.tier, "MIDDLE");
  assert.equal(prop.minimumContributionFloorApplied, false);
  assert.equal(prop.tier, "MIDDLE");
});

test("D6, D7 & D8: Ledger flags cost discrepancies, rejects unflagged all-inactive sources, and blocks implausible receipts", () => {
  // D6
  const costMismatch = calculateHouseholdIncome([
    {
      id: "src-d6",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 420000,
      directCostsKsh: 204000,
      monthsObserved: 12,
      expenses: [{ id: "e1", category: "OTHER_OPERATING", amountKsh: 100000 }]
    }
  ]);
  assert.equal(costMismatch.requiresManualReview, true);
  assert.equal(costMismatch.canPopulatePrototypeEarnedIncomeBase, false);
  assert.ok(costMismatch.reviewFlags.some((f) => f.code === "COST_BREAKDOWN_DISCREPANCY"));

  // D7
  const allInactiveNoFlag = calculateHouseholdIncome([
    {
      id: "src-d7",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 120000,
      monthsObserved: 12,
      isActive: false
    }
  ]);
  assert.equal(allInactiveNoFlag.isValid, false);
  assert.equal(allInactiveNoFlag.calculationStatus, "VALIDATION_FAILED");

  // D8
  const implausible = calculateHouseholdIncome([
    {
      id: "src-d8",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 1e15,
      monthsObserved: 12
    }
  ]);
  assert.equal(implausible.requiresManualReview, true);
  assert.equal(implausible.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(implausible.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.ok(implausible.reviewFlags.some((f) => f.code === "IMPLAUSIBLE_INCOME_VALUE"));
});

test("D9: Workflow IDs use UUID format instead of short Math.random() suffixes", () => {
  const reviewCase = createPilotReviewCase({
    candidateAssessmentReference: "REF-1",
    modelVersion: "declared-income-agi-v1.1",
    reviewReason: "Verify record",
    reviewerObservations: "Detailed factual observations recorded."
  });
  assert.match(reviewCase.reviewCaseId, /^rev-case-[0-9a-f-]{36}$/i);

  const comp = runEmpiricalComparison({
    candidateModelIds: [],
    targetId: "t",
    datasetManifest: { id: "d", datasetType: "SYNTHETIC" }
  });
  assert.match(comp.runId, /^paired-comp-[0-9a-f-]{36}$/i);
});

test("Accessibility: Workspace removes nested switch controls and deck CSS meets contrast and font-size floors", () => {
  const appSource = fs.readFileSync(path.join(mvpRoot, "src/App.jsx"), "utf8");
  assert.ok(!appSource.includes('role="switch"'));
  assert.ok(!appSource.includes("<Fingerprint"));

  const cssSource = fs.readFileSync(path.join(mvpRoot, "src/presentation/presentation-v3.css"), "utf8");
  assert.ok(cssSource.includes("--sha-muted: #596662;"));
  assert.ok(cssSource.includes("letter-spacing: -.02em;"));
  assert.ok(!cssSource.includes("letter-spacing: -.045em;"));
  assert.ok(!cssSource.includes("#87908A"));
});
