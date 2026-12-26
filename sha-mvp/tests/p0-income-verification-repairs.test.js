import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  calculateHouseholdIncome,
  DEFAULT_COMMON_ASSESSMENT_PERIOD,
  DEFAULT_EVIDENCE_ROUTE,
  EVIDENCE_ROUTE_PLACEHOLDER,
  EVIDENCE_ROUTE_HELPER_TEXT,
  EVIDENCE_ROUTE_OPTIONS
} from "../src/lib/household-income.js";
import {
  calculateProposedModel,
  evaluateAssessmentDiscrepancies,
  REVIEW_ROUTING_STATUSES
} from "../src/lib/AlgorithmSimulation.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";
import {
  recalculateCorrectedSource,
  parseStrictNonNegativeAmount,
  inspectSourceCostStructure,
  buildCorrectionDraft,
  computeDraftCostSummary,
  buildCorrectionPayload,
  resolveCorrectionComparisonDisplay
} from "../src/presentation/recalculate-correction.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mvpRoot = path.resolve(__dirname, "..");

function buildAssessedFixture(incomeSources, period = DEFAULT_COMMON_ASSESSMENT_PERIOD) {
  const snapshot = calculateHouseholdIncome(incomeSources, period);
  assert.equal(snapshot.isValid, true);
  assert.equal(snapshot.canPopulatePrototypeEarnedIncomeBase, true);

  const inputs = {
    householdHead: "Test Trader",
    county: "Nakuru",
    householdSize: 4,
    dependantCount: 3,
    headAge: 38,
    headGender: "FEMALE",
    assets: [],
    vehicles: [],
    landParcels: [],
    rentalProperties: [],
    grossMpesaMonthly: 0,
    avgRetainedBalance: 0,
    transactionCount: 0,
    commonAssessmentPeriod: period,
    incomeSources,
    incomeAssessmentSnapshot: snapshot,
    monthlyNetEarnedIncome: snapshot.monthlyEarnedNetKsh,
    assessmentInputMode: "STRUCTURED_LEDGER"
  };

  const adminParams = { enableExperimentalPolicyAdjustments: false };
  const versions = calculateProposedModelVersions(inputs, adminParams);
  const results = {
    d: inputs,
    next: {
      ...versions.declaredIncome.result,
      modelVersion: versions.declaredIncome.id,
      incomeAssessmentSnapshot: snapshot
    },
    modelVersions: versions,
    adminParamsSnapshot: adminParams
  };

  return { inputs, snapshot, results, adminParams };
}

function makeInventorySource(overrides = {}) {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;
  return {
    id: "src-retail-inv",
    sourceType: "SELF_EMPLOYMENT",
    label: "Retail shop",
    amountReceivedKsh: 540000,
    directCostsKsh: 180000,
    monthsObserved: 12,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    openingStockKsh: 15000,
    closingStockKsh: 25000,
    evidenceRoute: "CASHBOOK",
    expenses: [
      { id: "exp-stock-1", category: "STOCK_PURCHASES", amountKsh: 130000, description: "Wholesale goods" },
      { id: "exp-rent-1", category: "RENT_UTILITIES", amountKsh: 40000, description: "Stall rent" },
      { id: "exp-fees-1", category: "FEES_LICENCES", amountKsh: 20000, description: "County licence" }
    ],
    ...overrides
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// P0-A: COST-CORRECTION INTEGRITY
// ─────────────────────────────────────────────────────────────────────────────

test("P0-A: Inventory-based gross correction and unchanged aggregate cost preserve stock, purchases, COGS, and itemised expenses", () => {
  const { inputs, results, adminParams } = buildAssessedFixture([makeInventorySource()]);
  const beforeJson = JSON.stringify({ inputs, results });

  // Unchanged aggregate cost (180k = COGS 120k + rent 40k + fees 20k)
  const unchangedCostCorr = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-retail-inv",
    correctedAmountReceivedKsh: 500000,
    correctedCostsKsh: 180000,
    explanation: "Adjusted gross receipts only",
    adminParams
  });

  const corrSrc = unchangedCostCorr.correctedInputs.incomeSources[0];
  const corrLine = unchangedCostCorr.correctedSnapshot.lines[0];

  assert.equal(corrSrc.openingStockKsh, 15000);
  assert.equal(corrSrc.closingStockKsh, 25000);
  assert.equal(corrSrc.expenses.length, 3);
  assert.deepEqual(
    corrSrc.expenses.map((e) => [e.id, e.category, e.amountKsh]),
    [
      ["exp-stock-1", "STOCK_PURCHASES", 130000],
      ["exp-rent-1", "RENT_UTILITIES", 40000],
      ["exp-fees-1", "FEES_LICENCES", 20000]
    ]
  );
  assert.equal(corrLine.stockPurchasesKsh, 130000);
  assert.equal(corrLine.costOfGoodsSoldKsh, 120000);
  assert.equal(corrLine.otherOperatingCostsKsh, 60000);
  assert.equal(corrLine.totalReportedCostsKsh, 180000);
  assert.equal(unchangedCostCorr.correctedSnapshot.annualisedEarnedNetKsh, 320000);
  assert.equal(corrSrc.evidenceRoute, "CASHBOOK");
  assert.equal(JSON.stringify({ inputs, results }), beforeJson, "Original source and results must remain immutable");
});

test("P0-A: Itemised expense source (no inventory) preserves breakdown on gross correction and unchanged cost", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;
  const itemisedSource = {
    id: "src-boda",
    sourceType: "SELF_EMPLOYMENT",
    label: "Motorcycle transport",
    amountReceivedKsh: 312000,
    directCostsKsh: 132000,
    monthsObserved: 12,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    evidenceRoute: "MANUAL_BUSINESS_RECORDS",
    expenses: [
      { id: "e-fuel", category: "FUEL_TRANSPORT", amountKsh: 96000 },
      { id: "e-rep", category: "REPAIRS_MAINTENANCE", amountKsh: 24000 },
      { id: "e-lic", category: "FEES_LICENCES", amountKsh: 12000 }
    ]
  };
  const { inputs, results, adminParams } = buildAssessedFixture([itemisedSource]);
  const beforeJson = JSON.stringify({ inputs, results });

  const corrected = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-boda",
    correctedAmountReceivedKsh: 300000,
    correctedCostsKsh: 132000,
    explanation: "Lower fares",
    adminParams
  });

  const corrSrc = corrected.correctedInputs.incomeSources[0];
  assert.equal(corrSrc.openingStockKsh, undefined);
  assert.equal(corrSrc.closingStockKsh, undefined);
  assert.equal(corrSrc.expenses.length, 3);
  assert.equal(corrSrc.expenses[0].category, "FUEL_TRANSPORT");
  assert.equal(corrSrc.expenses[0].amountKsh, 96000);
  assert.equal(corrected.correctedSnapshot.annualisedEarnedNetKsh, 168000);
  assert.equal(JSON.stringify({ inputs, results }), beforeJson);
});

test("P0-A: Legacy scalar-cost source updates directCostsKsh without inventing stock or expense rows", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;
  const legacySource = {
    id: "src-legacy",
    sourceType: "SELF_EMPLOYMENT",
    label: "Legacy kiosk",
    amountReceivedKsh: 300000,
    directCostsKsh: 80000,
    monthsObserved: 12,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate
  };
  const { inputs, results, adminParams } = buildAssessedFixture([legacySource]);

  const corrected = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-legacy",
    correctedCostsKsh: 100000,
    explanation: "Corrected total costs",
    adminParams
  });

  const corrSrc = corrected.correctedInputs.incomeSources[0];
  assert.equal(corrSrc.directCostsKsh, 100000);
  assert.equal(corrSrc.openingStockKsh, undefined);
  assert.equal(corrSrc.closingStockKsh, undefined);
  assert.equal(corrSrc.expenses, undefined);
  assert.equal(corrected.correctedSnapshot.lines[0].totalReportedCostsKsh, 100000);
  assert.equal(corrected.correctedSnapshot.annualisedEarnedNetKsh, 200000);
});

test("P0-A: Individual opening stock, closing stock, and stock-purchase corrections recalculate COGS without losing other components", () => {
  const { inputs, results, adminParams } = buildAssessedFixture([makeInventorySource()]);
  const beforeJson = JSON.stringify({ inputs, results });

  // Update opening stock only: 15,000 -> 35,000 => COGS 140,000 + other 60,000 = 200,000
  const openCorr = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-retail-inv",
    correctedOpeningStockKsh: 35000,
    adminParams
  });
  assert.equal(openCorr.correctedInputs.incomeSources[0].openingStockKsh, 35000);
  assert.equal(openCorr.correctedInputs.incomeSources[0].closingStockKsh, 25000);
  assert.equal(openCorr.correctedSnapshot.lines[0].stockPurchasesKsh, 130000);
  assert.equal(openCorr.correctedSnapshot.lines[0].costOfGoodsSoldKsh, 140000);
  assert.equal(openCorr.correctedSnapshot.lines[0].otherOperatingCostsKsh, 60000);
  assert.equal(openCorr.correctedSnapshot.lines[0].totalReportedCostsKsh, 200000);
  assert.equal(openCorr.correctedSnapshot.reviewFlags.some((f) => f.code === "COST_BREAKDOWN_DISCREPANCY"), false);

  // Update closing stock only: 25,000 -> 45,000 => COGS 100,000 + other 60,000 = 160,000
  const closeCorr = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-retail-inv",
    correctedClosingStockKsh: 45000,
    adminParams
  });
  assert.equal(closeCorr.correctedInputs.incomeSources[0].openingStockKsh, 15000);
  assert.equal(closeCorr.correctedInputs.incomeSources[0].closingStockKsh, 45000);
  assert.equal(closeCorr.correctedSnapshot.lines[0].costOfGoodsSoldKsh, 100000);
  assert.equal(closeCorr.correctedSnapshot.lines[0].totalReportedCostsKsh, 160000);

  // Update stock purchases only: 130,000 -> 150,000 => COGS 140,000 + other 60,000 = 200,000
  const purchCorr = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-retail-inv",
    correctedStockPurchasesKsh: 150000,
    adminParams
  });
  const purchExp = purchCorr.correctedInputs.incomeSources[0].expenses.find((e) => e.id === "exp-stock-1");
  assert.equal(purchExp.amountKsh, 150000);
  assert.equal(purchExp.description, "Wholesale goods");
  assert.equal(purchCorr.correctedInputs.incomeSources[0].expenses.length, 3);
  assert.equal(purchCorr.correctedSnapshot.lines[0].costOfGoodsSoldKsh, 140000);
  assert.equal(purchCorr.correctedSnapshot.lines[0].totalReportedCostsKsh, 200000);
  assert.equal(purchCorr.correctedSnapshot.reviewFlags.some((f) => f.code === "COST_BREAKDOWN_DISCREPANCY"), false);

  assert.equal(JSON.stringify({ inputs, results }), beforeJson);
});

test("P0-A: Individual expense-line correction preserves inventory and untouched expense rows", () => {
  const { inputs, results, adminParams } = buildAssessedFixture([makeInventorySource()]);
  const updatedExpenses = inputs.incomeSources[0].expenses.map((exp) =>
    exp.id === "exp-rent-1" ? { ...exp, amountKsh: 55000 } : exp
  );

  const corrected = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-retail-inv",
    correctedExpenses: updatedExpenses,
    adminParams
  });

  const corrSrc = corrected.correctedInputs.incomeSources[0];
  const corrLine = corrected.correctedSnapshot.lines[0];
  assert.equal(corrSrc.openingStockKsh, 15000);
  assert.equal(corrSrc.closingStockKsh, 25000);
  assert.equal(corrLine.stockPurchasesKsh, 130000);
  assert.equal(corrLine.costOfGoodsSoldKsh, 120000);
  assert.equal(corrLine.otherOperatingCostsKsh, 75000); // 55k rent + 20k fees
  assert.equal(corrLine.totalReportedCostsKsh, 195000);
  assert.equal(corrected.correctedSnapshot.annualisedEarnedNetKsh, 345000);
  assert.equal(corrected.correctedSnapshot.reviewFlags.some((f) => f.code === "COST_BREAKDOWN_DISCREPANCY"), false);
});

test("P0-A: Destructive aggregate cost overwrite on structured source and ambiguous/invalid corrections are rejected", () => {
  const { inputs, results, adminParams } = buildAssessedFixture([makeInventorySource()]);

  // Different aggregate cost on inventory/itemised source must throw
  assert.throws(
    () =>
      recalculateCorrectedSource({
        originalInputs: inputs,
        originalResults: results,
        sourceId: "src-retail-inv",
        correctedCostsKsh: 150000,
        adminParams
      }),
    /opening stock, closing stock, stock purchases, or individual expense items/i
  );

  // Mixing aggregate and component corrections must throw
  assert.throws(
    () =>
      recalculateCorrectedSource({
        originalInputs: inputs,
        originalResults: results,
        sourceId: "src-retail-inv",
        correctedCostsKsh: 180000,
        correctedClosingStockKsh: 30000,
        adminParams
      }),
    /not both/i
  );

  // Negative COGS (closing stock > opening stock + purchases = 145,000) must throw
  assert.throws(
    () =>
      recalculateCorrectedSource({
        originalInputs: inputs,
        originalResults: results,
        sourceId: "src-retail-inv",
        correctedClosingStockKsh: 200000,
        adminParams
      }),
    /Closing stock/i
  );

  // Negative/non-finite stock or invalid expense category must throw
  assert.throws(
    () =>
      recalculateCorrectedSource({
        originalInputs: inputs,
        originalResults: results,
        sourceId: "src-retail-inv",
        correctedOpeningStockKsh: -10,
        adminParams
      }),
    /non-negative/i
  );
  assert.throws(
    () =>
      recalculateCorrectedSource({
        originalInputs: inputs,
        originalResults: results,
        sourceId: "src-retail-inv",
        correctedExpenses: [{ id: "bad", category: "NOT_A_CATEGORY", amountKsh: 1000 }],
        adminParams
      }),
    /Invalid expense category/i
  );

  // Multiple STOCK_PURCHASES lines reject scalar correctedStockPurchasesKsh
  const multiPurchaseSrc = makeInventorySource({
    id: "src-multi-purch",
    directCostsKsh: 180000,
    expenses: [
      { id: "p1", category: "STOCK_PURCHASES", amountKsh: 80000 },
      { id: "p2", category: "STOCK_PURCHASES", amountKsh: 50000 },
      { id: "r1", category: "RENT_UTILITIES", amountKsh: 60000 }
    ]
  });
  const multiFixture = buildAssessedFixture([multiPurchaseSrc]);
  assert.throws(
    () =>
      recalculateCorrectedSource({
        originalInputs: multiFixture.inputs,
        originalResults: multiFixture.results,
        sourceId: "src-multi-purch",
        correctedStockPurchasesKsh: 140000,
        adminParams: multiFixture.adminParams
      }),
    /Multiple STOCK_PURCHASES/i
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// P0-B: EVIDENCE-ROUTE PARITY & NEUTRALITY
// ─────────────────────────────────────────────────────────────────────────────

test("P0-B: Canonical evidence routes are shared across Workspace Stage 1 and Slide 06 without duplicating lists", () => {
  assert.deepEqual(
    EVIDENCE_ROUTE_OPTIONS.map((o) => o.value),
    [
      "DIGITAL_EVIDENCE_UNAVAILABLE",
      "CASHBOOK",
      "MANUAL_BUSINESS_RECORDS",
      "ASSISTED_DECLARATION"
    ]
  );
  assert.equal(DEFAULT_EVIDENCE_ROUTE, "");
  assert.equal(EVIDENCE_ROUTE_PLACEHOLDER, "Select recordkeeping basis (optional)");
  assert.match(EVIDENCE_ROUTE_HELPER_TEXT, /Leaving this unselected does not mean records are unavailable/i);

  const appSource = fs.readFileSync(path.join(mvpRoot, "src/App.jsx"), "utf8");
  const presSource = fs.readFileSync(path.join(mvpRoot, "src/presentation/PresentationV3.jsx"), "utf8");

  assert.ok(appSource.includes("EVIDENCE_ROUTE_OPTIONS"));
  assert.ok(appSource.includes("EVIDENCE_ROUTE_PLACEHOLDER"));
  assert.ok(appSource.includes('updListItem("incomeSources", originalIndex, "evidenceRoute"'));
  assert.ok(presSource.includes("EVIDENCE_ROUTE_OPTIONS"));
  assert.ok(presSource.includes("EVIDENCE_ROUTE_PLACEHOLDER"));
  assert.ok(presSource.includes("EVIDENCE_ROUTE_HELPER_TEXT"));
  assert.ok(presSource.includes('updListItem("incomeSources", originalIndex, "evidenceRoute"'));
});

test("P0-B: Selecting DIGITAL_EVIDENCE_UNAVAILABLE or other routes persists across edits and never alters income, blocks, or flags fraud", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;
  const routes = EVIDENCE_ROUTE_OPTIONS.map((o) => o.value);
  let baselineIncome = null;
  let baselineContribution = null;

  for (const route of routes) {
    // Simulate updListItem updating evidenceRoute followed by edits to other fields
    let source = makeInventorySource({ evidenceRoute: route });
    source = { ...source, label: "Updated shop name" };
    source = { ...source, amountReceivedKsh: 540000 };

    const ledger = calculateHouseholdIncome([source], period);
    assert.equal(ledger.isValid, true);
    assert.equal(ledger.canPopulatePrototypeEarnedIncomeBase, true);
    assert.equal(ledger.requiresManualReview, false);
    assert.equal(ledger.lines[0].evidenceRoute, route);

    if (baselineIncome === null) baselineIncome = ledger.annualisedEarnedNetKsh;
    assert.equal(ledger.annualisedEarnedNetKsh, baselineIncome);

    const modelInputs = {
      householdHead: "Test Trader",
      county: "Nakuru",
      householdSize: 4,
      headAge: 38,
      headGender: "FEMALE",
      assets: [],
      grossMpesaMonthly: 0,
      avgRetainedBalance: 0,
      incomeSources: [source],
      incomeAssessmentSnapshot: ledger,
      monthlyNetEarnedIncome: ledger.monthlyEarnedNetKsh
    };
    const modelRes = calculateProposedModel(modelInputs, { enableExperimentalPolicyAdjustments: false });
    if (baselineContribution === null) baselineContribution = modelRes.monthlyContribution;
    assert.equal(modelRes.monthlyContribution, baselineContribution);

    if (route === "DIGITAL_EVIDENCE_UNAVAILABLE") {
      assert.equal(modelRes.reviewRoutingStatus, REVIEW_ROUTING_STATUSES.EVIDENCE_UNAVAILABLE);
      assert.equal(modelRes.requiresChpVerification, false);
      const disc = evaluateAssessmentDiscrepancies(modelInputs);
      assert.equal(disc.discrepancyScore, undefined);
      assert.equal(disc.fraudFlags, undefined);
      assert.equal(disc.fraudRiskScore, undefined);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// FINAL REPAIR PASS: TASKS 1, 2, 3, AND 4
// ─────────────────────────────────────────────────────────────────────────────

test("Task 1: resolveCorrectionComparisonDisplay reads comparison fields accurately and never substitutes zero when unavailable", () => {
  const { inputs, results, adminParams } = buildAssessedFixture([makeInventorySource()]);

  // Decrease
  const dec = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-retail-inv",
    correctedAmountReceivedKsh: 480000,
    explanation: "Removed duplicate sales day",
    evidenceRef: "Sales book p.14",
    adminParams
  });
  const decDisplay = resolveCorrectionComparisonDisplay(dec);
  assert.equal(decDisplay.hasComparison, true);
  assert.equal(decDisplay.originalMonthly, dec.comparison.originalMonthlyContribution);
  assert.equal(decDisplay.revisedMonthly, dec.comparison.revisedMonthlyContribution);
  assert.equal(decDisplay.monthlyDifference, dec.comparison.monthlyDifference);
  assert.equal(decDisplay.varianceDirection, "decrease");
  assert.match(decDisplay.varianceLabel, /^−KSh /);
  assert.equal(dec.evidenceRef, "Sales book p.14");
  assert.equal(dec.explanation, "Removed duplicate sales day");
  assert.equal(
    dec.correctedInputs.incomeSources[0].correctionEvidenceRef,
    "Sales book p.14"
  );
  assert.equal(dec.correctedInputs.incomeSources[0].costEvidenceRef, undefined);

  // Increase
  const inc = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-retail-inv",
    correctedAmountReceivedKsh: 600000,
    adminParams
  });
  const incDisplay = resolveCorrectionComparisonDisplay(inc);
  assert.equal(incDisplay.varianceDirection, "increase");
  assert.match(incDisplay.varianceLabel, /^\+KSh /);
  assert.equal(incDisplay.monthlyDifference, inc.comparison.monthlyDifference);

  // Zero variance (unchanged amount)
  const same = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-retail-inv",
    correctedAmountReceivedKsh: 540000,
    adminParams
  });
  const sameDisplay = resolveCorrectionComparisonDisplay(same);
  assert.equal(sameDisplay.varianceDirection, "unchanged");
  assert.equal(sameDisplay.monthlyDifference, 0);
  assert.equal(sameDisplay.varianceLabel, "KSh 0/mo (no change)");

  // Legitimate zero values displayed as 0, not unavailable
  const zeroDisplay = resolveCorrectionComparisonDisplay({
    comparison: {
      originalMonthlyContribution: 0,
      revisedMonthlyContribution: 0,
      monthlyDifference: 0,
      originalAuthoritativeAnnualContribution: 0,
      revisedAuthoritativeAnnualContribution: 0
    }
  });
  assert.equal(zeroDisplay.hasComparison, true);
  assert.equal(zeroDisplay.originalMonthly, 0);
  assert.equal(zeroDisplay.revisedMonthly, 0);
  assert.equal(zeroDisplay.varianceDirection, "unchanged");

  // Absent / malformed comparison must NOT substitute 0
  const missingDisplay = resolveCorrectionComparisonDisplay({});
  assert.equal(missingDisplay.hasComparison, false);
  assert.equal(missingDisplay.originalMonthly, null);
  assert.equal(missingDisplay.revisedMonthly, null);
  assert.equal(missingDisplay.monthlyDifference, null);
  assert.equal(missingDisplay.varianceDirection, "unavailable");
  assert.equal(missingDisplay.varianceLabel, "Unavailable");
});

test("Task 2: Component-level draft/payload builder handles inventory, expenses, combined, multi-stock, legacy scalar, and zero values without double-counting", () => {
  // 1. Combined inventory + operating expense source
  const combinedSource = makeInventorySource();
  const snapshotBefore = JSON.stringify(combinedSource);
  const { inputs, results, adminParams } = buildAssessedFixture([combinedSource]);

  const draft = buildCorrectionDraft(combinedSource);
  assert.equal(draft.isStructuredCostSource, true);
  assert.equal(draft.hasInventoryStructure, true);
  assert.equal(draft.openingStock, "15000");
  assert.equal(draft.closingStock, "25000");
  assert.equal(draft.stockPurchases, "130000");
  assert.equal(draft.expenseRows.length, 2);
  assert.equal(draft.expenseRows[0].id, "exp-rent-1");
  assert.equal(draft.expenseRows[1].id, "exp-fees-1");

  const initialSummary = computeDraftCostSummary(combinedSource, draft);
  assert.equal(initialSummary.derivedCogs, 120000);
  assert.equal(initialSummary.operatingSubtotal, 60000);
  assert.equal(initialSummary.totalCalculatedCosts, 180000);

  // Edit opening stock + edit rent + add transport row (leave fees row untouched)
  const editedDraft = {
    ...draft,
    openingStock: "35000",
    expenseRows: [
      { ...draft.expenseRows[0], description: "Updated stall rent", amountKsh: "45000" },
      draft.expenseRows[1],
      { id: "exp-added-1", category: "FUEL_TRANSPORT", description: "Delivery", amountKsh: "5000" }
    ]
  };
  const editedSummary = computeDraftCostSummary(combinedSource, editedDraft);
  assert.equal(editedSummary.derivedCogs, 140000);
  assert.equal(editedSummary.operatingSubtotal, 70000);
  assert.equal(editedSummary.totalCalculatedCosts, 210000);

  // Appendix A1 payload (includes gross) and Receipt Challenge 2 payload (costs only)
  const a1Payload = buildCorrectionPayload(combinedSource, editedDraft, {
    includeGross: true,
    includeCosts: true
  });
  const receiptPayload = buildCorrectionPayload(combinedSource, editedDraft, {
    includeGross: false,
    includeCosts: true
  });
  assert.equal(a1Payload.correctedCostsKsh, null);
  assert.equal(receiptPayload.correctedCostsKsh, null);

  const a1Res = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: combinedSource.id,
    ...a1Payload,
    explanation: "Updated stock and transport",
    evidenceRef: "Receipts bundle B",
    adminParams
  });
  const receiptRes = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: combinedSource.id,
    ...receiptPayload,
    explanation: "Updated stock and transport",
    evidenceRef: "Receipts bundle B",
    adminParams
  });
  // Equivalent corrections produce identical financial outputs across both UIs
  assert.equal(a1Res.comparison.revisedAGI, receiptRes.comparison.revisedAGI);
  assert.equal(
    a1Res.comparison.revisedAuthoritativeAnnualContribution,
    receiptRes.comparison.revisedAuthoritativeAnnualContribution
  );
  assert.equal(a1Res.comparison.revisedTotalCosts, 210000);
  assert.equal(
    a1Res.correctedInputs.incomeSources[0].expenses.filter((e) => e.category === "STOCK_PURCHASES").length,
    1
  );
  assert.equal(
    a1Res.correctedInputs.incomeSources[0].expenses.find((e) => e.category === "STOCK_PURCHASES").id,
    "exp-stock-1"
  );
  assert.equal(
    a1Res.correctedInputs.incomeSources[0].expenses.find((e) => e.id === "exp-fees-1").amountKsh,
    20000
  );

  // Remove expense rows completely (only stock COGS remains)
  const removedDraft = { ...draft, expenseRows: [] };
  const removedPayload = buildCorrectionPayload(combinedSource, removedDraft, { includeGross: false });
  const removedRes = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: combinedSource.id,
    ...removedPayload,
    adminParams
  });
  assert.equal(removedRes.comparison.revisedTotalCosts, 120000);

  // Multi-STOCK_PURCHASES source shows individual purchase rows without scalar field
  const multiSrc = makeInventorySource({
    id: "src-multi-ui",
    directCostsKsh: 180000,
    expenses: [
      { id: "p1", category: "STOCK_PURCHASES", amountKsh: 80000, description: "Batch 1" },
      { id: "p2", category: "STOCK_PURCHASES", amountKsh: 50000, description: "Batch 2" },
      { id: "r1", category: "RENT_UTILITIES", amountKsh: 60000, description: "Rent" }
    ]
  });
  const multiDraft = buildCorrectionDraft(multiSrc);
  assert.equal(multiDraft.hasMultipleStockPurchaseLines, true);
  assert.equal(multiDraft.stockPurchases, "");
  assert.equal(multiDraft.expenseRows.length, 3);
  const multiSummary = computeDraftCostSummary(multiSrc, multiDraft);
  assert.equal(multiSummary.derivedCogs, 120000);
  assert.equal(multiSummary.totalCalculatedCosts, 180000);

  // Zero opening stock, closing stock, stock purchases, and expense amount
  const zeroDraft = {
    ...draft,
    openingStock: "0",
    closingStock: "0",
    stockPurchases: "0",
    expenseRows: [{ ...draft.expenseRows[0], amountKsh: "0" }]
  };
  const zeroSummary = computeDraftCostSummary(combinedSource, zeroDraft);
  assert.equal(zeroSummary.derivedCogs, 0);
  assert.equal(zeroSummary.totalCalculatedCosts, 0);
  const zeroPayload = buildCorrectionPayload(combinedSource, zeroDraft, { includeGross: true });
  const zeroRes = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: combinedSource.id,
    ...zeroPayload,
    adminParams
  });
  assert.equal(zeroRes.comparison.revisedTotalCosts, 0);
  assert.equal(zeroRes.comparison.revisedAGI, 540000);

  // Original source never mutated
  assert.equal(JSON.stringify(combinedSource), snapshotBefore);

  // 2. Itemised expense source WITHOUT inventory never fabricates inventory fields
  const expOnlySource = {
    id: "src-exp-only",
    sourceType: "CASUAL_TRADE",
    label: "Roadside stall",
    amountReceivedKsh: 300000,
    monthsObserved: 12,
    observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
    observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
    directCostsKsh: 60000,
    expenses: [
      { id: "e-fuel", category: "FUEL_TRANSPORT", description: "Boda", amountKsh: 40000 },
      { id: "e-fee", category: "FEES_LICENCES", description: "Cess", amountKsh: 20000 }
    ]
  };
  const expStruct = inspectSourceCostStructure(expOnlySource);
  assert.equal(expStruct.isStructuredCostSource, true);
  assert.equal(expStruct.hasInventoryStructure, false);
  const expDraft = buildCorrectionDraft(expOnlySource);
  assert.equal(expDraft.openingStock, "");
  assert.equal(expDraft.closingStock, "");
  assert.equal(expDraft.stockPurchases, "");
  const expPayload = buildCorrectionPayload(expOnlySource, expDraft, { includeGross: true });
  assert.equal(expPayload.correctedOpeningStockKsh, null);
  assert.equal(expPayload.correctedClosingStockKsh, null);
  assert.equal(expPayload.correctedStockPurchasesKsh, null);
  assert.equal(expPayload.correctedCostsKsh, null);
  assert.equal(expPayload.correctedExpenses.length, 2);

  // 3. Legacy scalar source preserves aggregate correctedCostsKsh
  const legacySource = {
    id: "src-legacy-2",
    sourceType: "CASUAL_TRADE",
    label: "Legacy kiosk",
    amountReceivedKsh: 300000,
    monthsObserved: 12,
    observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
    observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
    directCostsKsh: 100000
  };
  const legacyDraft = buildCorrectionDraft(legacySource);
  assert.equal(legacyDraft.isStructuredCostSource, false);
  assert.equal(legacyDraft.aggregateCosts, "100000");
  const legacyPayload = buildCorrectionPayload(legacySource, { ...legacyDraft, aggregateCosts: "0" });
  assert.equal(legacyPayload.correctedCostsKsh, 0);
  assert.equal(legacyPayload.correctedExpenses, null);
});

test("Task 3: Unanswered evidence route stays unset in UI and distinct from DIGITAL_EVIDENCE_UNAVAILABLE", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;

  // Unanswered new source without costEvidenceRef
  const unansweredNoRef = makeInventorySource();
  delete unansweredNoRef.evidenceRoute;
  const ledgerNoRef = calculateHouseholdIncome([unansweredNoRef], period);
  assert.equal(ledgerNoRef.lines[0].memberSelectedEvidenceRoute, null);
  assert.equal(ledgerNoRef.lines[0].evidenceRouteSource, "LEGACY_FALLBACK");
  // Legacy fallback preserved for backward compatibility
  assert.equal(ledgerNoRef.lines[0].evidenceRoute, "ASSISTED_DECLARATION");

  // Unanswered legacy source WITH costEvidenceRef preserves MEMBER_REFERENCE_ONLY fallback
  const unansweredWithRef = makeInventorySource({ costEvidenceRef: "Receipt-123" });
  delete unansweredWithRef.evidenceRoute;
  const ledgerWithRef = calculateHouseholdIncome([unansweredWithRef], period);
  assert.equal(ledgerWithRef.lines[0].memberSelectedEvidenceRoute, null);
  assert.equal(ledgerWithRef.lines[0].evidenceRouteSource, "LEGACY_FALLBACK");
  assert.equal(ledgerWithRef.lines[0].evidenceRoute, "MEMBER_REFERENCE_ONLY");

  // Unanswered source must NOT trigger EVIDENCE_UNAVAILABLE routing
  const modelUnanswered = calculateProposedModel(
    {
      householdHead: "Test Trader",
      county: "Nakuru",
      householdSize: 4,
      headAge: 38,
      headGender: "FEMALE",
      assets: [],
      grossMpesaMonthly: 0,
      avgRetainedBalance: 0,
      incomeSources: [unansweredNoRef],
      incomeAssessmentSnapshot: ledgerNoRef,
      monthlyNetEarnedIncome: ledgerNoRef.monthlyEarnedNetKsh
    },
    { enableExperimentalPolicyAdjustments: false }
  );
  assert.equal(modelUnanswered.reviewRoutingStatus, REVIEW_ROUTING_STATUSES.NOT_REQUIRED);

  // Explicit selection vs clearing back to null produces identical income and contribution
  const explicitCashbook = makeInventorySource({ evidenceRoute: "CASHBOOK" });
  const clearedRoute = { ...explicitCashbook, evidenceRoute: null };
  const ledgerCashbook = calculateHouseholdIncome([explicitCashbook], period);
  const ledgerCleared = calculateHouseholdIncome([clearedRoute], period);
  assert.equal(ledgerCashbook.lines[0].memberSelectedEvidenceRoute, "CASHBOOK");
  assert.equal(ledgerCashbook.lines[0].evidenceRouteSource, "MEMBER_SELECTED");
  assert.equal(ledgerCleared.lines[0].memberSelectedEvidenceRoute, null);
  assert.equal(ledgerCleared.lines[0].evidenceRouteSource, "LEGACY_FALLBACK");
  assert.equal(ledgerCashbook.annualisedEarnedNetKsh, ledgerCleared.annualisedEarnedNetKsh);
  assert.equal(ledgerCashbook.requiresManualReview, false);
  assert.equal(ledgerCleared.requiresManualReview, false);
});

test("Task 4: Strict monetary parser accepts only finite non-negative numbers and ordinary decimal strings", () => {
  // Accepted values
  assert.equal(parseStrictNonNegativeAmount(0, "gross"), 0);
  assert.equal(parseStrictNonNegativeAmount(-0, "gross"), 0);
  assert.equal(parseStrictNonNegativeAmount(42, "gross"), 42);
  assert.equal(parseStrictNonNegativeAmount(12.5, "gross"), 12.5);
  assert.equal(parseStrictNonNegativeAmount("0", "gross"), 0);
  assert.equal(parseStrictNonNegativeAmount("12000", "gross"), 12000);
  assert.equal(parseStrictNonNegativeAmount("  45.75  ", "gross"), 45.75);
  assert.equal(parseStrictNonNegativeAmount(".5", "gross"), 0.5);

  // Rejected values
  const invalidValues = [
    true,
    false,
    [],
    [10],
    {},
    "0x10",
    "0XFF",
    "1e5",
    "1E-2",
    "+100",
    "-1",
    -0.01,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "",
    "   ",
    "12,000",
    "abc",
    null,
    undefined
  ];
  for (const bad of invalidValues) {
    assert.throws(
      () => parseStrictNonNegativeAmount(bad, "opening stock"),
      /opening stock/i,
      `Expected value ${String(bad)} (${typeof bad}) to be rejected`
    );
  }

  // recalculateCorrectedSource rejects coerced values directly while preserving omitted null/undefined
  const zeroCostSrc = {
    id: "src-zero-cost",
    sourceType: "EMPLOYMENT_WAGES",
    label: "Wages",
    amountReceivedKsh: 240000,
    monthsObserved: 12,
    observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
    observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
    directCostsKsh: 0
  };
  const { inputs, results, adminParams } = buildAssessedFixture([zeroCostSrc]);

  for (const bad of [true, false, [], {}, "0x10", "1e5", "", "   ", -1]) {
    assert.throws(
      () =>
        recalculateCorrectedSource({
          originalInputs: inputs,
          originalResults: results,
          sourceId: "src-zero-cost",
          correctedAmountReceivedKsh: 240000,
          correctedCostsKsh: bad,
          adminParams
        }),
      /costs/i,
      `Expected correctedCostsKsh=${String(bad)} (${typeof bad}) to be rejected`
    );
  }

  // Omitted null/undefined optional field still works cleanly
  const okOmitted = recalculateCorrectedSource({
    originalInputs: inputs,
    originalResults: results,
    sourceId: "src-zero-cost",
    correctedAmountReceivedKsh: 200000,
    correctedCostsKsh: null,
    correctedOpeningStockKsh: undefined,
    adminParams
  });
  assert.equal(okOmitted.comparison.correctedSourceAmount, 200000);
  assert.equal(okOmitted.comparison.correctedSourceCosts, 0);
});
