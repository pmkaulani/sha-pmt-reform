import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  calculateHouseholdIncome,
  resolveEffectiveIncomeSources,
  evaluateZeroIncomeConsistency,
  REVIEW_TRIGGER_CATEGORY,
  classifyReviewTriggerCategory,
  DEFAULT_COMMON_ASSESSMENT_PERIOD,
  createZeroEarnedIncomeAssessment
} from "../src/lib/household-income.js";

import {
  PRESETS,
  calculateCurrentModel,
  calculateCurrentModelContribution,
  calculateProposedModel,
  generateSyntheticPopulation,
  testCurrentModelDisparityByCounty,
  calculatePopulationErrorRates
} from "../src/lib/AlgorithmSimulation.js";

import {
  SCENARIO_LEDGER_SEEDS,
  applyPresentationScenarioSeed,
  getUnifiedScenarioCatalog
} from "../src/presentation/scenario-ledgers.js";

import { buildReceiptViewModel } from "../src/presentation/receipt-view-model.js";
import { formatV3TextStatement } from "../src/presentation/v3-statement-formatter.js";
import { MISSING_LEDGER_VERSION } from "../src/lib/model-versions-constants.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

// ─── F-01: Zero-income declaration conflict invariants ────────────────────────
test("F-01: evaluateZeroIncomeConsistency distinguishes empty, zero-activity, and populated sources", () => {
  assert.equal(evaluateZeroIncomeConsistency([], true).hasConflict, false);
  assert.equal(
    evaluateZeroIncomeConsistency(
      [{ id: "s1", sourceType: "SELF_EMPLOYMENT", amountReceivedKsh: 0, directCostsKsh: 0 }],
      true
    ).hasConflict,
    false
  );
  assert.equal(
    evaluateZeroIncomeConsistency(
      [{ id: "s2", sourceType: "FAMILY_REMITTANCE", amountReceivedKsh: 10000, monthsObserved: 12 }],
      true
    ).hasConflict,
    false
  );
  const conflict = evaluateZeroIncomeConsistency(
    [{ id: "s3", sourceType: "SELF_EMPLOYMENT", amountReceivedKsh: 540000, directCostsKsh: 180000, monthsObserved: 12 }],
    true
  );
  assert.equal(conflict.hasConflict, true);
  assert.deepEqual(conflict.conflictingSourceIds, ["s3"]);
});

test("F-01: populated ledger + hasNoEarnedIncome blocks calculation and statement omits zero-verified claim", () => {
  const populated = [
    {
      id: "src-trader",
      sourceType: "SELF_EMPLOYMENT",
      label: "Retail stall",
      amountReceivedKsh: 540000,
      directCostsKsh: 180000,
      monthsObserved: 12,
      observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
      observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate
    }
  ];
  const calc = calculateHouseholdIncome(populated, DEFAULT_COMMON_ASSESSMENT_PERIOD, {
    hasNoEarnedIncome: true
  });
  assert.equal(calc.calculationStatus, "BLOCKED_ZERO_INCOME_CONFLICT");
  assert.equal(calc.hasZeroIncomeConflict, true);
  assert.equal(calc.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(calc.monthlyEarnedNetKsh, null);
  assert.equal(calc.annualisedEarnedNetKsh, null);
  assert.ok(calc.reviewFlags.some((f) => f.code === "ZERO_INCOME_LEDGER_CONFLICT"));

  const receipt = buildReceiptViewModel({
    d: { hasNoEarnedIncome: true, incomeSources: populated, incomeAssessmentSnapshot: calc },
    next: { ...calculateProposedModel({ monthlyNetEarnedIncome: 0, householdSize: 4 }), incomeAssessmentSnapshot: calc }
  });
  assert.equal(receipt.isZeroIncomeConflict, true);
  assert.equal(receipt.isAssessmentBlocked, true);
  assert.equal(receipt.isContributionAvailable, false);
  const text = formatV3TextStatement(
    {
      d: { hasNoEarnedIncome: true, incomeSources: populated, incomeAssessmentSnapshot: calc },
      next: { ...calculateProposedModel({ monthlyNetEarnedIncome: 0, householdSize: 4 }), incomeAssessmentSnapshot: calc }
    },
    receipt
  );
  assert.ok(!text.includes("Zero earned income explicitly declared"));
});

test("F-01: zero declared with no earned sources resolves cleanly to KSh 0 earned / KSh 300 floor", () => {
  const zeroSnap = createZeroEarnedIncomeAssessment(DEFAULT_COMMON_ASSESSMENT_PERIOD);
  assert.equal(zeroSnap.calculationStatus, "CALCULATED_EXPLICIT_ZERO_EARNED");
  assert.equal(zeroSnap.monthlyEarnedNetKsh, 0);
  const contrib = calculateCurrentModelContribution(0);
  assert.equal(contrib.monthly, 300);
  assert.equal(contrib.authoritativeAnnualContribution, 3600);
});

// ─── F-02: Landing page HTML figures match live engine outputs ────────────────
test("F-02: sha-mvp/index.html walkthrough figures agree with live engine outputs", () => {
  const html = fs.readFileSync(path.join(repoRoot, "sha-mvp", "index.html"), "utf8");

  const runPreset = (name) => {
    const preset = PRESETS.find((p) => p.name === name);
    assert.ok(preset, `Missing preset ${name}`);
    const inputs = applyPresentationScenarioSeed(name, { ...preset.inputs });
    const curAnnual = calculateCurrentModel(inputs);
    const cur = calculateCurrentModelContribution(curAnnual);
    const prop = calculateProposedModel(inputs, { enableExperimentalPolicyAdjustments: false });
    return { curAnnual, curMonthly: cur.monthly, propAgi: prop.adjustedGrossIncome, propMonthly: prop.monthlyContribution };
  };

  const wanjiku = runPreset("Mama Wanjiku — Chama Treasurer");
  assert.ok(html.includes(`KSh ${wanjiku.curAnnual.toLocaleString()}`), `index.html missing Wanjiku comparator annual ${wanjiku.curAnnual}`);
  assert.ok(html.includes(`KSh ${wanjiku.curMonthly.toLocaleString()}`), `index.html missing Wanjiku comparator monthly ${wanjiku.curMonthly}`);
  assert.ok(html.includes(`KSh ${wanjiku.propAgi.toLocaleString()}`), `index.html missing Wanjiku prototype AGI ${wanjiku.propAgi}`);
  assert.ok(html.includes(`KSh ${wanjiku.propMonthly.toLocaleString()}`), `index.html missing Wanjiku prototype monthly ${wanjiku.propMonthly}`);
  assert.ok(!html.includes("KSh 80,000/month"), "index.html still contains stale fake KSh 80,000/month claim");
  assert.ok(!html.includes("living allowance"), "index.html still mentions disabled living allowance on baseline");

  const kamau = runPreset("Mzee Kamau");
  assert.ok(html.includes(`KSh ${kamau.curAnnual.toLocaleString()}`), `index.html missing Kamau comparator annual ${kamau.curAnnual}`);
  assert.ok(html.includes(`KSh ${kamau.curMonthly.toLocaleString()}`), `index.html missing Kamau comparator monthly ${kamau.curMonthly}`);
  assert.ok(html.includes(`KSh ${kamau.propMonthly.toLocaleString()}`), `index.html missing Kamau prototype monthly ${kamau.propMonthly}`);
  assert.ok(!html.includes("Explicit zero earned income verified"), "index.html falsely claims zero income is verified");
});

// ─── F-03 / F-05 / F-15: Public docs & HTML hygiene ───────────────────────────
test("F-03/F-05/F-15: active README and HTML pages exclude KSh 58B, FairLearn, personal emails, and legacy case-study doc", () => {
  const checkedFiles = [
    path.join(repoRoot, "README.md"),
    path.join(repoRoot, "sha-mvp", "index.html"),
    path.join(repoRoot, "explainer", "index.html")
  ];
  for (const file of checkedFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert.ok(!/pmkaulani@gmail\.com/i.test(content), `${file} exposes personal email`);
    assert.ok(!/0712260057/.test(content), `${file} exposes personal phone`);
    assert.ok(!/info@kenia\.go\.ke/i.test(content), `${file} exposes external govt-looking email`);
    assert.ok(!/investigate@commonwealthunion\.org/i.test(content), `${file} exposes external email`);
    assert.ok(!/info@ombudsman\.go\.ke/i.test(content), `${file} exposes external ombudsman email`);
    assert.ok(!/Real households,\s*real impact/i.test(content), `${file} frames fictional profiles as real`);
    assert.ok(!/KSh 58\s*B|KSh 58\s*billion/i.test(content) || /removed/i.test(content), `${file} contains unremoved KSh 58B claim`);
  }
  assert.equal(
    fs.existsSync(path.join(repoRoot, "docs", "SHA_Human_Impact_Case_Studies.docx")),
    false,
    "Misleading SHA_Human_Impact_Case_Studies.docx should be archived out of active docs/"
  );
  assert.equal(
    fs.existsSync(path.join(repoRoot, "SHA-PMT-Reform-One-Pager.pdf")),
    true,
    "Revised SHA-PMT-Reform-One-Pager.pdf should exist at repo root"
  );
});

// ─── F-06: Missing observation dates never invent 12 months ───────────────────
test("F-06: requireObservationDates leaves observedMonths null and avoids fabricating dates in receipt/statement", () => {
  const srcNoDates = [
    {
      id: "src-nodates",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 360000,
      directCostsKsh: 60000,
      monthsObserved: null,
      observationStartDate: "",
      observationEndDate: ""
    }
  ];
  const calc = calculateHouseholdIncome(srcNoDates, DEFAULT_COMMON_ASSESSMENT_PERIOD, {
    requireObservationDates: true
  });
  assert.equal(calc.calculationStatus, "PROVISIONAL_DATES_MISSING");
  assert.equal(calc.observedMonths, null);
  assert.equal(calc.isProvisional, true);
  assert.ok(calc.reviewFlags.some((f) => f.code === "OBSERVATION_DATES_MISSING"));

  const receipt = buildReceiptViewModel({
    d: { incomeSources: srcNoDates, incomeAssessmentSnapshot: calc },
    next: { ...calculateProposedModel({ monthlyNetEarnedIncome: 25000, householdSize: 2 }), incomeAssessmentSnapshot: calc }
  });
  assert.equal(receipt.commonAssessmentPeriod.datesMissing, true);
  assert.equal(receipt.commonAssessmentPeriod.startDate, null);
  assert.equal(receipt.commonAssessmentPeriod.endDate, null);
  assert.equal(receipt.commonAssessmentPeriod.observedMonths, null);
  const text = formatV3TextStatement(
    {
      d: { incomeSources: srcNoDates, incomeAssessmentSnapshot: calc },
      next: { ...calculateProposedModel({ monthlyNetEarnedIncome: 25000, householdSize: 2 }), incomeAssessmentSnapshot: calc }
    },
    receipt
  );
  assert.ok(/not supplied|provisional/i.test(text));
});

// ─── F-07: Review trigger classification & provisional high-cost outcome ──────
test("F-07: 90% cost ratio returns review trigger category and provisional estimate", () => {
  assert.equal(
    classifyReviewTriggerCategory("ZERO_INCOME_LEDGER_CONFLICT"),
    REVIEW_TRIGGER_CATEGORY.MATHEMATICALLY_INVALID
  );
  assert.equal(
    classifyReviewTriggerCategory("HIGH_COST_RATIO_UNEVIDENCED"),
    REVIEW_TRIGGER_CATEGORY.UNUSUAL_LEGITIMATE
  );
  assert.equal(
    classifyReviewTriggerCategory("OBSERVATION_DATES_MISSING"),
    REVIEW_TRIGGER_CATEGORY.INCOMPLETE_INFORMATION
  );
  const highCost = calculateHouseholdIncome([
    {
      id: "src-hc",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 1000000,
      directCostsKsh: 920000,
      monthsObserved: 12,
      observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
      observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate
    }
  ]);
  assert.equal(highCost.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(highCost.isProvisionalHighCostReview, true);
  assert.equal(highCost.provisionalStatus, "PROVISIONAL_HIGH_COST_REVIEW");
  assert.equal(highCost.provisionalAnnualContribution, 3600);
  assert.equal(highCost.provisionalMonthlyContribution, 300);
});

// ─── F-09: Empty correction reason & evidence defaults in source UI ───────────
test("F-09: PresentationV3 and DemoCalculationReceipt do not prefill correction reasons or evidence refs", () => {
  const pres = fs.readFileSync(path.join(repoRoot, "sha-mvp", "src", "presentation", "PresentationV3.jsx"), "utf8");
  assert.ok(!pres.includes("A duplicated entry was found in the sales notebook."));
  assert.ok(!pres.includes("Sales ledger / notebook reference"));

  const rec = fs.readFileSync(path.join(repoRoot, "sha-mvp", "src", "DemoCalculationReceipt.jsx"), "utf8");
  assert.ok(!rec.includes("Audited customer receipts showed lower total turnover"));
  assert.ok(!rec.includes("Documented wholesale supplier receipts for dry goods stock"));
  assert.ok(!rec.includes("Household member completed schooling and moved away"));
});

// ─── F-10: Seeded synthetic population & no undefined threshold / 58B UI ─────
test("F-10: seeded synthetic population is deterministic and App.jsx removes FAIL/undefined% and 58B", () => {
  const a = generateSyntheticPopulation(100, {}, 20261227);
  const b = generateSyntheticPopulation(100, {}, 20261227);
  assert.equal(a.length, 100);
  assert.deepEqual(
    a.map((x) => x.proposedResult.monthlyContribution),
    b.map((x) => x.proposedResult.monthlyContribution)
  );
  const err1 = calculatePopulationErrorRates(100, 20261227);
  const err2 = calculatePopulationErrorRates(100, 20261227);
  assert.deepEqual(err1, err2);

  const testRes = testCurrentModelDisparityByCounty(a, "headGender");
  assert.equal(testRes.threshold, undefined);
  assert.equal(testRes.passed, undefined);

  const appSrc = fs.readFileSync(path.join(repoRoot, "sha-mvp", "src", "App.jsx"), "utf8");
  assert.ok(!appSrc.includes('"(threshold ≤" + test.threshold + "%)"'));
  assert.ok(!appSrc.includes('test.passed ? "PASS" : "FAIL"'));
  assert.ok(!appSrc.includes('targetScenario.annualRevenueBillions'));
});

// ─── F-11: No AUTHORITATIVE wording in member-facing statement UI ─────────────
test("F-11: member-facing statement files remove AUTHORITATIVE and official-sounding SHA header", () => {
  const files = [
    "sha-mvp/src/presentation/v3-statement-formatter.js",
    "sha-mvp/src/presentation/ContributionStatementDocument.jsx",
    "sha-mvp/src/presentation/SourceCorrectionFields.jsx",
    "sha-mvp/src/lib/contribution-calculation.js",
    "sha-mvp/src/DemoCalculationReceipt.jsx",
    "sha-mvp/src/ContributionStatementTab.jsx"
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.ok(!/SOCIAL HEALTH AUTHORITY \(SHA\) — RESEARCH EVALUATION/i.test(content), `${rel} keeps official-looking header`);
    assert.ok(!/Authoritative [Aa]nnual [Cc]ontribution/i.test(content), `${rel} still labels contribution authoritative`);
    assert.ok(!/Authoritative calculated annual contribution/i.test(content), `${rel} still labels contribution authoritative`);
  }
});

// ─── F-12: Profile-only assessment & missing ledger version display ───────────
test("F-12: receipt preserves internal MISSING_LEDGER_VERSION while hiding raw sentinel from ledgerVersionDisplay", () => {
  const receipt = buildReceiptViewModel({
    d: {
      activeScenario: "Urban Satellite Renter",
      county: "Kiambu",
      householdSize: 4,
      incomeAssessmentSnapshot: {
        calculationStatus: "PROFILE_ONLY_BASELINE",
        assessmentInputMode: "PROFILE_ONLY_DEMO",
        canPopulatePrototypeEarnedIncomeBase: true,
        canIssueFormalStatement: false
      }
    },
    next: calculateProposedModel({ monthlyNetEarnedIncome: 35000, householdSize: 4 })
  });
  assert.equal(receipt.isProfileOnlyAssessment, true);
  assert.equal(receipt.model.ledgerVersion, MISSING_LEDGER_VERSION);
  assert.ok(!String(receipt.model.ledgerVersionDisplay).includes("UNKNOWN_OR_MISSING"));
});

// ─── F-13: Duplicate expense detection (including blank descriptions) ─────────
test("F-13: blank-description duplicate expenses warn and clear cleanly when confirmedSeparateTransaction is true", () => {
  const baseExpenses = [
    { id: "e1", category: "TRANSPORT", amountKsh: 1500, description: "" },
    { id: "e2", category: "TRANSPORT", amountKsh: 1500, description: "" }
  ];
  const unconfirmed = calculateHouseholdIncome([
    {
      id: "src-dup-blank",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 120000,
      monthsObserved: 12,
      expenses: baseExpenses
    }
  ]);
  assert.equal(unconfirmed.requiresManualReview, true);
  assert.ok(unconfirmed.reviewFlags.some((f) => f.code === "DUPLICATE_EXPENSE_ENTRY"));

  const confirmed = calculateHouseholdIncome([
    {
      id: "src-dup-blank",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 120000,
      monthsObserved: 12,
      expenses: baseExpenses.map((e) => ({ ...e, confirmedSeparateTransaction: true }))
    }
  ]);
  assert.equal(confirmed.requiresManualReview, false);
  assert.equal(confirmed.reviewFlags.some((f) => f.code === "DUPLICATE_EXPENSE_ENTRY"), false);
  assert.equal(confirmed.monthlyEarnedNetKsh, (120000 - 3000) / 12);
});

// ─── F-16: Unified scenario catalog & withdrawn badge names ───────────────────
test("F-16: unified scenario catalog covers presets and removes withdrawn badges", () => {
  const presetMap = Object.fromEntries(PRESETS.map((p) => [p.name, p]));
  const catalog = getUnifiedScenarioCatalog(presetMap);
  assert.equal(catalog.allKeys.length, Object.keys(SCENARIO_LEDGER_SEEDS).filter((k) => presetMap[k]).length);
  assert.ok(catalog.earningCases.includes("Wanjiru — Retail Market Trader"));
  assert.ok(catalog.referenceCases.includes("Mzee Kamau"));
  assert.ok(catalog.profileOnly.includes("Urban Satellite Renter"));

  for (const p of PRESETS) {
    assert.notEqual(p.badge, "Digital Debt Penalty");
    assert.notEqual(p.badge, "Age Override");
  }
});
