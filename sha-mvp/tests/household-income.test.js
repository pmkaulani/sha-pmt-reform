import test from "node:test";
import assert from "node:assert/strict";

import {
  validateIncomeSources,
  calculateHouseholdIncome,
  calculateIncomeSourcePreview,
  calculateIncomeSourcesPreviewMap,
  resolveEffectiveIncomeSources,
  DEFAULT_COMMON_ASSESSMENT_PERIOD,
  reproduceHouseholdIncome,
  calculateMonthsFromDates,
  OPERATING_EXPENSE_CATEGORIES,
} from "../src/lib/household-income.js";
import {
  PRESETS,
  calculateProposedModel,
  calculateCurrentModel,
  calculateCurrentModelContribution,
} from "../src/lib/AlgorithmSimulation.js";
import { calculateProposedModel as calculateOriginalAgi } from "../src/lib/AlgorithmSimulation.original-agi-v2.1.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";

function source(overrides = {}) {
  return {
    id: "income-1",
    sourceType: "EMPLOYMENT_WAGES",
    monthsObserved: 12,
    amountReceivedKsh: 216000,
    directCostsKsh: 0,
    alreadyIncludedElsewhere: false,
    isSeasonal: false,
    ...overrides,
  };
}

// ─── 1. CORE SOURCE CALCULATIONS & RECONCILIATION ─────────────────────────────

test("calculates wages and business net earnings separately", () => {
  const result = calculateHouseholdIncome([
    source({
      id: "wages",
      amountReceivedKsh: 216000,
    }),

    source({
      id: "business",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 360000,
      directCostsKsh: 180000,
    }),
  ]);

  assert.equal(result.isValid, true);
  assert.equal(result.canPopulatePrototypeEarnedIncomeBase, true);

  // Wages: 216,000 / 12 = 18,000
  // Business: (360,000 - 180,000) / 12 = 15,000
  assert.equal(result.monthlyEarnedNetKsh, 33000);
  assert.equal(result.annualisedEarnedNetKsh, 396000);
});

test("calculates casual labour and rental income with allowable costs", () => {
  const result = calculateHouseholdIncome([
    source({
      id: "casual",
      sourceType: "CASUAL_LABOUR",
      monthsObserved: 6,
      amountReceivedKsh: 72000, // 12,000/mo
      directCostsKsh: 0,
    }),
    source({
      id: "rental",
      sourceType: "RENTAL_INCOME",
      monthsObserved: 12,
      amountReceivedKsh: 120000,
      directCostsKsh: 24000, // net 96,000 / 12 = 8,000/mo
    }),
  ]);

  assert.equal(result.isValid, true);
  // 6-month casual income triggers SHORT_WINDOW_PROVISIONAL: visible for review, but cannot enter contribution model
  assert.equal(result.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(result.calculationStatus, "BLOCKED_SHORT_WINDOW_REVIEW");
  assert.equal(result.monthlyEarnedNetKsh, null);
  assert.equal(result.reviewOnlyMonthlyEarnedNetKsh, 20000);
  assert.equal(result.reviewOnlyAnnualisedEarnedNetKsh, 240000);
});

// ─── 2. REFERENCE PERIOD & OBSERVATION WINDOW TESTS ───────────────────────────

test("1. Common reference-period validation accepts valid dates and rejects inverted periods", () => {
  const validPeriod = { startDate: "2026-01-01", endDate: "2026-12-31" };
  const validCheck = validateIncomeSources([source()], validPeriod);
  assert.equal(validCheck.isValid, true);

  const invertedPeriod = { startDate: "2026-12-31", endDate: "2026-01-01" };
  const invertedCheck = validateIncomeSources([source()], invertedPeriod);
  assert.equal(invertedCheck.isValid, false);
  assert.match(invertedCheck.errors[0], /start date cannot be after end date/i);
});

test("2. Different source observation windows calculate correct duration from explicit dates", () => {
  const calculatedMonths = calculateMonthsFromDates("2026-01-01", "2026-06-30");
  assert.equal(calculatedMonths, 6);

  const result = calculateHouseholdIncome([
    source({
      id: "trader-6mo",
      sourceType: "SELF_EMPLOYMENT",
      observationStartDate: "2026-01-01",
      observationEndDate: "2026-06-30",
      amountReceivedKsh: 120000,
      directCostsKsh: 30000, // net 90,000 / 6 = 15,000/mo
    }),
    source({
      id: "wages-12mo",
      sourceType: "EMPLOYMENT_WAGES",
      observationStartDate: "2026-01-01",
      observationEndDate: "2026-12-31",
      amountReceivedKsh: 240000, // 20,000/mo
    }),
  ]);

  assert.equal(result.isValid, true);
  assert.equal(result.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(result.monthlyEarnedNetKsh, null);
  assert.equal(result.calculationStatus, "BLOCKED_PERIOD_ALIGNMENT");
  assert.ok(result.reviewFlags.some(f => f.code === "ASSESSMENT_PERIOD_MISMATCH"));
});

test("3. Missing periods and invalid observation dates are rejected", () => {
  const missing = validateIncomeSources([
    source({ monthsObserved: undefined, observationStartDate: null, observationEndDate: null }),
  ]);
  assert.equal(missing.isValid, false);
  assert.match(missing.errors[0], /Observation period must be between 1 and 12 months/i);

  const invertedDates = validateIncomeSources([
    source({ observationStartDate: "2026-10-01", observationEndDate: "2026-02-01" }),
  ]);
  assert.equal(invertedDates.isValid, false);
  assert.match(invertedDates.errors[0], /start date must be before end date/i);
});

// ─── 3. DUPLICATE RELATIONSHIP SAFEGUARDS ──────────────────────────────────────

test("4. Duplicate relationships: unverified overlap claim is tracked, never deducted, and blocks classification", () => {
  const result = calculateHouseholdIncome([
    source({
      id: "shop-main",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 240000,
      directCostsKsh: 60000, // net 180,000 / 12 = 15,000/mo
    }),
    source({
      id: "shop-mobile-receipts",
      sourceType: "OTHER_EARNED",
      amountReceivedKsh: 120000,
      includedInSourceId: "shop-main",
    }),
  ]);

  assert.equal(result.isValid, true);
  assert.equal(result.hasUnverifiedDuplicateOverlaps, true);
  assert.equal(result.requiresManualReview, true);
  assert.equal(result.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(result.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(result.monthlyEarnedNetKsh, null);
  assert.equal(result.reviewOnlyMonthlyEarnedNetKsh, 25000);
  assert.equal(result.duplicateRelationships.length, 1);
  assert.equal(result.duplicateRelationships[0].childSourceId, "shop-mobile-receipts");
  assert.equal(result.duplicateRelationships[0].parentSourceId, "shop-main");
  assert.equal(result.duplicateRelationships[0].status, "PENDING_HUMAN_REVIEW");
  assert.equal(result.duplicateRelationships[0].appliedOverlapAmountKsh, 0);
  assert.equal(result.duplicateRelationships[0].claimedOverlapAmountKsh, 120000);

  const dupFlag = result.reviewFlags.find(f => f.code === "DUPLICATE_OVERLAP_REQUIRES_REVIEW");
  assert.ok(dupFlag);
  assert.match(dupFlag.message, /shop-main/);
});

test("5. Circular duplicate references and non-existent parent sources are rejected", () => {
  // Missing parent reference
  const missingParent = validateIncomeSources([
    source({ id: "src-1", includedInSourceId: "non-existent-source" }),
  ]);
  assert.equal(missingParent.isValid, false);
  assert.match(missingParent.errors[0], /does not exist/i);

  // Self reference
  const selfRef = validateIncomeSources([
    source({ id: "src-1", includedInSourceId: "src-1" }),
  ]);
  assert.equal(selfRef.isValid, false);
  assert.match(selfRef.errors[0], /cannot refer to itself/i);

  // Circular reference: src-1 -> src-2 -> src-1
  const circular = validateIncomeSources([
    source({ id: "src-1", includedInSourceId: "src-2" }),
    source({ id: "src-2", includedInSourceId: "src-1" }),
  ]);
  assert.equal(circular.isValid, false);
  assert.match(circular.errors[0], /circular duplicate relationship detected/i);
});

// ─── 4. EXPENSE CATEGORIES & BUSINESS RECONCILIATION ──────────────────────────

test("6. Expense-category validation accepts legitimate operating expenses and rejects invalid categories", () => {
  const validExpenses = [
    { category: "STOCK_PURCHASES", amountKsh: 50000, description: "Wholesale grain stock" },
    { category: "FUEL_TRANSPORT", amountKsh: 10000, description: "Truck transport" },
    { category: "RENT_UTILITIES", amountKsh: 15000, description: "Market stall fee" },
  ];

  const validSource = source({
    id: "retail",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 200000,
    expenses: validExpenses,
  });

  const validResult = validateIncomeSources([validSource]);
  assert.equal(validResult.isValid, true);

  const invalidSource = source({
    id: "retail-invalid",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 200000,
    expenses: [{ category: "UNSUPPORTED_EXPENSE_TYPE", amountKsh: 5000 }],
  });

  const invalidResult = validateIncomeSources([invalidSource]);
  assert.equal(invalidResult.isValid, false);
  assert.match(invalidResult.errors[0], /Invalid expense category/i);
});

test("7. Business source gross/net reconciliation computes allowable deductions accurately", () => {
  const result = calculateHouseholdIncome([
    source({
      id: "workshop",
      sourceType: "SELF_EMPLOYMENT",
      monthsObserved: 12,
      amountReceivedKsh: 500000,
      expenses: [
        { category: "RAW_MATERIALS_INPUTS", amountKsh: 180000 },
        { category: "LABOUR_PAYMENTS", amountKsh: 70000 },
        { category: "FEES_LICENCES", amountKsh: 10000 },
      ],
    }),
  ]);

  const line = result.lines[0];
  assert.equal(line.totalReceivedKsh, 500000);
  assert.equal(line.totalReportedCostsKsh, 260000);
  assert.equal(line.reportedNetKsh, 240000);
  assert.equal(line.averageMonthlyNetKsh, 20000);
  assert.equal(result.monthlyEarnedNetKsh, 20000);
  assert.equal(result.annualisedEarnedNetKsh, 240000);
});

test("8. Reimbursement and expense double-counting safeguard flags potential offsets", () => {
  const result = calculateHouseholdIncome([
    source({
      id: "transport-biz",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 180000,
      directCostsKsh: 40000,
    }),
    source({
      id: "travel-reimbursement",
      sourceType: "REIMBURSEMENT",
      amountReceivedKsh: 30000,
    }),
  ]);

  assert.equal(result.monthlyNonEarnedFlowsKsh, 0);
  assert.equal(result.monthlyAmbiguousFlowsKsh, 2500); // Unreviewed reimbursement held in ambiguous/pending bucket without double-counting
  const offsetFlag = result.reviewFlags.find(f => f.code === "REIMBURSEMENT_RECONCILIATION_REQUIRED");
  assert.ok(offsetFlag, "Reimbursement reconciliation flag must be raised when expenses and reimbursements co-occur");
  assert.equal(result.hasUnresolvedReimbursements, true);
  assert.equal(result.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(result.calculationStatus, "BLOCKED_MANUAL_REVIEW");
});

test("9. Seasonal income with incomplete annual coverage requires manual review", () => {
  const result = calculateHouseholdIncome([
    source({
      id: "farm-harvest",
      sourceType: "AGRICULTURE",
      monthsObserved: 4,
      amountReceivedKsh: 240000,
      directCostsKsh: 60000,
      isSeasonal: true,
    }),
  ]);

  assert.equal(result.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(result.monthlyEarnedNetKsh, null);
  assert.ok(result.reviewFlags.some(f => f.code === "SEASONAL_PERIOD_INCOMPLETE"));
});

test("10. Reproducibility from an immutable input snapshot reproduces exact output", () => {
  const sources = [
    source({ id: "w1", amountReceivedKsh: 240000 }),
    source({ id: "b1", sourceType: "SELF_EMPLOYMENT", amountReceivedKsh: 300000, directCostsKsh: 120000 }),
  ];

  const firstRun = calculateHouseholdIncome(sources);
  const reproduced = reproduceHouseholdIncome(firstRun.reproducibleInputSnapshot);

  assert.equal(firstRun.monthlyEarnedNetKsh, reproduced.monthlyEarnedNetKsh);
  assert.equal(firstRun.annualisedEarnedNetKsh, reproduced.annualisedEarnedNetKsh);
  assert.equal(firstRun.monthlyPolicyReviewResourcesKsh, reproduced.monthlyPolicyReviewResourcesKsh);
  assert.deepEqual(firstRun.lines.map(l => l.reportedNetKsh), reproduced.lines.map(l => l.reportedNetKsh));
});

// ─── 5. NON-EARNED & FIDUCIARY FLOWS ──────────────────────────────────────────

test("remittances remain visible in policy review bucket and do not enter earned income", () => {
  const result = calculateHouseholdIncome([
    source({ id: "wages", amountReceivedKsh: 216000 }),
    source({ id: "remittance", sourceType: "REMITTANCES", amountReceivedKsh: 60000 }),
  ]);

  // Unresolved remittances make assessment provisional, setting monthlyEarnedNetKsh = null
  assert.equal(result.requiresPolicyDecision, true);
  assert.equal(result.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(result.calculationStatus, "PROVISIONAL_PENDING_POLICY");
  assert.equal(result.monthlyEarnedNetKsh, null);
  assert.equal(result.reviewOnlyMonthlyEarnedNetKsh, 18000);
  assert.equal(result.monthlyPolicyReviewResourcesKsh, 5000);
});

test("group funds are classified as fiduciary flow when confirmed custodial and blocked when unreviewed", () => {
  const sources = [
    source({ id: "shop", amountReceivedKsh: 180000 }),
    source({ id: "chama", sourceType: "GROUP_FUNDS", amountReceivedKsh: 240000 }),
  ];

  const unreviewed = calculateHouseholdIncome(sources);
  assert.equal(unreviewed.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(unreviewed.monthlyEarnedNetKsh, null);
  assert.equal(unreviewed.monthlyAmbiguousFlowsKsh, 20000);

  const result = calculateHouseholdIncome(sources, undefined, {
    allowDemonstrationDecisions: true,
    demonstrationFlowDecisions: {
      chama: {
        flowId: "chama",
        decisionId: "TEST-SYNTH-CHAMA-330",
        status: "APPROVED",
        outcome: "CONFIRM_CUSTODIAL",
        reviewerSubject: "synthetic-test-reviewer",
        decidedAt: "2026-12-23T08:00:00.000Z",
        reviewBasis: "Synthetic test fixture",
        mode: "DEMONSTRATION_ONLY",
      },
    },
  });

  assert.equal(result.monthlyEarnedNetKsh, 15000);
  assert.equal(result.monthlyFiduciaryFlowsKsh, 20000);
});

test("one-month loan or chama flow does not block calculation of valid earned income", () => {
  // Household with a 12-month business and a 1-month loan
  const loanResult = calculateHouseholdIncome([
    source({ id: "business", sourceType: "SELF_EMPLOYMENT", amountReceivedKsh: 240000, monthsObserved: 12 }),
    source({ id: "loan", sourceType: "LOAN_PROCEEDS", amountReceivedKsh: 10000, monthsObserved: 1 }),
  ]);

  assert.equal(loanResult.isValid, true);
  assert.equal(loanResult.canPopulatePrototypeEarnedIncomeBase, true);
  assert.equal(loanResult.calculationStatus, "CALCULATED_STANDARD");
  assert.equal(loanResult.monthlyEarnedNetKsh, 20000);
  assert.equal(loanResult.annualisedEarnedNetKsh, 240000);
  assert.equal(loanResult.monthlyNonEarnedFlowsKsh, 10000);
  assert.equal(loanResult.requiresManualReview, false);

  // Household with a 12-month business, a 1-month loan, and a reviewed 1-month chama flow
  const multiFlowResult = calculateHouseholdIncome([
    source({ id: "business", sourceType: "SELF_EMPLOYMENT", amountReceivedKsh: 360000, monthsObserved: 12 }),
    source({ id: "loan", sourceType: "LOAN_PROCEEDS", amountReceivedKsh: 5000, monthsObserved: 1 }),
    source({ id: "chama", sourceType: "GROUP_FUNDS", amountReceivedKsh: 3000, monthsObserved: 1 }),
  ], undefined, {
    allowDemonstrationDecisions: true,
    demonstrationFlowDecisions: {
      chama: {
        flowId: "chama",
        decisionId: "TEST-SYNTH-CHAMA-359",
        status: "APPROVED",
        outcome: "CONFIRM_CUSTODIAL",
        reviewerSubject: "synthetic-test-reviewer",
        decidedAt: "2026-12-23T08:00:00.000Z",
        reviewBasis: "Synthetic test fixture",
        mode: "DEMONSTRATION_ONLY",
      },
    },
  });

  assert.equal(multiFlowResult.isValid, true);
  assert.equal(multiFlowResult.canPopulatePrototypeEarnedIncomeBase, true);
  assert.equal(multiFlowResult.calculationStatus, "CALCULATED_STANDARD");
  assert.equal(multiFlowResult.monthlyEarnedNetKsh, 30000);
  assert.equal(multiFlowResult.annualisedEarnedNetKsh, 360000);
  assert.equal(multiFlowResult.monthlyNonEarnedFlowsKsh, 5000);
  assert.equal(multiFlowResult.monthlyFiduciaryFlowsKsh, 3000);
  assert.equal(multiFlowResult.requiresManualReview, false);

  // But a 1-month earned income source STILL requires manual review
  const earnedShortResult = calculateHouseholdIncome([
    source({ id: "casual", sourceType: "CASUAL_LABOUR", amountReceivedKsh: 5000, monthsObserved: 1 }),
  ]);
  assert.equal(earnedShortResult.requiresManualReview, true);
  assert.equal(earnedShortResult.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(earnedShortResult.monthlyEarnedNetKsh, null);

  // And a 6-month seasonal source STILL requires manual review
  const seasonalShortResult = calculateHouseholdIncome([
    source({ id: "farm", sourceType: "AGRICULTURE", amountReceivedKsh: 50000, monthsObserved: 6 }),
  ]);
  assert.equal(seasonalShortResult.requiresManualReview, true);
  assert.equal(seasonalShortResult.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(seasonalShortResult.monthlyEarnedNetKsh, null);
});

// ─── 6. PRESET & SYSTEM INTEGRATION CHECKS ────────────────────────────────────

test("11. Existing synthetic preset compatibility is preserved", () => {
  for (const preset of PRESETS) {
    assert.ok(preset.inputs.monthlyNetEarnedIncome !== undefined);
    const result = calculateProposedModel(preset.inputs);
    assert.equal(typeof result.monthlyContribution, "number");
    assert.equal(typeof result.adjustedGrossIncome, "number");
  }
});

test("12. Historical AGI v2.1 output preservation and confidence interval removal", () => {
  const sampleInput = PRESETS[1].inputs;
  const originalDirect = calculateOriginalAgi(sampleInput);
  const versions = calculateProposedModelVersions(sampleInput);

  assert.equal(
    originalDirect.estimatedAnnualIncome,
    versions.originalAgi.result.estimatedAnnualIncome
  );
  assert.equal(
    originalDirect.adjustedGrossIncome,
    versions.originalAgi.result.adjustedGrossIncome
  );
  assert.equal(
    originalDirect.monthlyContribution,
    versions.originalAgi.result.monthlyContribution
  );

  assert.equal(versions.originalAgi.result.confidenceTier, null);
  assert.equal(versions.originalAgi.result.agiRangeLow, null);
  assert.equal(versions.originalAgi.result.agiRangeHigh, null);
  assert.equal(versions.declaredIncome.result.confidenceTier, null);
  assert.equal(versions.declaredIncome.result.agiRangeLow, null);
  assert.equal(versions.declaredIncome.result.agiRangeHigh, null);
});

// ─── 7. AUTHORITATIVE PER-SOURCE PREVIEW CONSISTENCY ──────────────────────────

test("13. Stage 1 & Slide 06 previews match calculateHouseholdIncome for inventory/COGS, itemised expenses, combined costs, and legacy directCostsKsh", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;

  // Case A: Business source with opening stock, stock purchases, and closing stock (COGS = 100,000 + 200,000 - 80,000 = 220,000)
  const invOnly = source({
    id: "src-inv",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 500000,
    openingStockKsh: 100000,
    closingStockKsh: 80000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    expenses: [
      { id: "e1", category: "STOCK_PURCHASES", amountKsh: 200000, description: "Wholesale stock" },
    ],
  });
  const invLedger = calculateHouseholdIncome([invOnly], period);
  const invPreview = calculateIncomeSourcePreview(invOnly, [invOnly], period);
  assert.equal(invPreview.isPreviewResolved, true);
  assert.equal(invPreview.costOfGoodsSoldKsh, invLedger.lines[0].costOfGoodsSoldKsh);
  assert.equal(invPreview.costOfGoodsSoldKsh, 220000);
  assert.equal(invPreview.totalReportedCostsKsh, invLedger.lines[0].totalReportedCostsKsh);
  assert.equal(invPreview.reportedNetKsh, invLedger.lines[0].reportedNetKsh);
  assert.equal(invPreview.reportedNetKsh, 280000);
  assert.equal(invPreview.averageMonthlyNetKsh, invLedger.lines[0].averageMonthlyNetKsh);

  // Case B: Opening stock consumed without new purchases (COGS = 100,000; stale directCostsKsh = 0 ignored in favour of COGS)
  const openingOnly = source({
    id: "src-open-only",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 540000,
    openingStockKsh: 100000,
    closingStockKsh: 0,
    directCostsKsh: 0,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    expenses: [],
  });
  const openingLedger = calculateHouseholdIncome([openingOnly], period);
  const openingPreview = calculateIncomeSourcePreview(openingOnly, [openingOnly], period);
  assert.equal(openingPreview.costOfGoodsSoldKsh, 100000);
  assert.equal(openingPreview.reportedNetKsh, openingLedger.lines[0].reportedNetKsh);
  assert.equal(openingPreview.reportedNetKsh, 440000);
  assert.equal(openingPreview.averageMonthlyNetKsh, openingLedger.lines[0].averageMonthlyNetKsh);

  // Case C: Source with itemised operating expenses only (stale directCostsKsh: 0 must not hide itemised expenses)
  const itemisedOnly = source({
    id: "src-ops",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 360000,
    directCostsKsh: 0,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    expenses: [
      { id: "e-rent", category: "RENT_UTILITIES", amountKsh: 48000, description: "Stall rent" },
      { id: "e-trans", category: "TRANSPORT", amountKsh: 24000, description: "Transport" },
    ],
  });
  const opsLedger = calculateHouseholdIncome([itemisedOnly], period);
  const opsPreview = calculateIncomeSourcePreview(itemisedOnly, [itemisedOnly], period);
  assert.equal(opsPreview.totalReportedCostsKsh, opsLedger.lines[0].totalReportedCostsKsh);
  assert.equal(opsPreview.totalReportedCostsKsh, 72000);
  assert.equal(opsPreview.reportedNetKsh, opsLedger.lines[0].reportedNetKsh);
  assert.equal(opsPreview.reportedNetKsh, 288000);
  assert.equal(opsPreview.averageMonthlyNetKsh, opsLedger.lines[0].averageMonthlyNetKsh);

  // Case D: Both inventory and operating expenses
  const combined = source({
    id: "src-combo",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 600000,
    openingStockKsh: 50000,
    closingStockKsh: 30000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    expenses: [
      { id: "e-stk", category: "STOCK_PURCHASES", amountKsh: 100000, description: "Stock" },
      { id: "e-rent", category: "RENT_UTILITIES", amountKsh: 60000, description: "Shop rent" },
    ],
  });
  const comboLedger = calculateHouseholdIncome([combined], period);
  const comboPreview = calculateIncomeSourcePreview(combined, [combined], period);
  assert.equal(comboPreview.costOfGoodsSoldKsh, 120000);
  assert.equal(comboPreview.otherOperatingCostsKsh, 60000);
  assert.equal(comboPreview.totalReportedCostsKsh, comboLedger.lines[0].totalReportedCostsKsh);
  assert.equal(comboPreview.reportedNetKsh, comboLedger.lines[0].reportedNetKsh);
  assert.equal(comboPreview.reportedNetKsh, 420000);
  assert.equal(comboPreview.averageMonthlyNetKsh, comboLedger.lines[0].averageMonthlyNetKsh);

  // Case E: Legacy directCostsKsh populated with empty expenses array
  const legacyDirect = source({
    id: "src-legacy",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 300000,
    directCostsKsh: 90000,
    expenses: [],
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const legacyLedger = calculateHouseholdIncome([legacyDirect], period);
  const legacyPreview = calculateIncomeSourcePreview(legacyDirect, [legacyDirect], period);
  assert.equal(legacyPreview.totalReportedCostsKsh, legacyLedger.lines[0].totalReportedCostsKsh);
  assert.equal(legacyPreview.reportedNetKsh, legacyLedger.lines[0].reportedNetKsh);
  assert.equal(legacyPreview.reportedNetKsh, 210000);
  assert.equal(legacyPreview.averageMonthlyNetKsh, legacyLedger.lines[0].averageMonthlyNetKsh);
});

test("14. Stage 1 & Slide 06 previews fail closed on missing/invalid inventory, respect partial observation windows, exclude non-earned flows, and agree across Workspace & Deck paths", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;

  // 1. Missing closing stock: preview must NOT resolve a misleading numeric net
  const missingClosing = source({
    id: "src-missing-inv",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 400000,
    openingStockKsh: 80000,
    closingStockKsh: null,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    expenses: [
      { id: "e-stk", category: "STOCK_PURCHASES", amountKsh: 100000, description: "Stock" },
    ],
  });
  const missingLedger = calculateHouseholdIncome([missingClosing], period);
  const missingPreview = calculateIncomeSourcePreview(missingClosing, [missingClosing], period);
  assert.equal(missingLedger.lines[0].costOfGoodsSoldKsh, null);
  assert.equal(missingLedger.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(missingPreview.isPreviewResolved, false);
  assert.equal(missingPreview.inventoryNeedsReview, true);
  assert.equal(missingPreview.hasMissingInventoryValues, true);
  assert.equal(missingPreview.previewStatus, "INCOMPLETE_INVENTORY");
  assert.equal(missingPreview.reportedNetKsh, null);
  assert.equal(missingPreview.averageMonthlyNetKsh, null);

  // 2. Closing stock exceeding available (invalid inventory): fail closed
  const impossibleClosing = source({
    id: "src-bad-inv",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 400000,
    openingStockKsh: 50000,
    closingStockKsh: 90000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    expenses: [],
  });
  const badInvPreview = calculateIncomeSourcePreview(impossibleClosing, [impossibleClosing], period);
  assert.equal(badInvPreview.isPreviewResolved, false);
  assert.equal(badInvPreview.hasInvalidClosingStock, true);
  assert.equal(badInvPreview.previewStatus, "INVALID_INVENTORY");
  assert.equal(badInvPreview.reportedNetKsh, null);

  // 3. Partial 6-month observation period derived from observationStartDate..observationEndDate (not assumed 12 months)
  const sixMonthEnd = period.endDate;
  const [ey, em] = sixMonthEnd.split("-").map(Number);
  const startDt = new Date(Date.UTC(ey, em - 6, 1));
  const sixMonthStart = `${startDt.getUTCFullYear()}-${String(startDt.getUTCMonth() + 1).padStart(2, "0")}-01`;

  const sixMonthSource = source({
    id: "src-6mo",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 180000,
    monthsObserved: 12, // even if stale UI default is 12, dates establish 6 months
    manuallyEditedDuration: false,
    observationStartDate: sixMonthStart,
    observationEndDate: sixMonthEnd,
    expenses: [
      { id: "e-rent", category: "RENT_UTILITIES", amountKsh: 30000, description: "Stall rent" },
    ],
  });
  const sixMonthLedger = calculateHouseholdIncome([sixMonthSource], period);
  const sixMonthPreview = calculateIncomeSourcePreview(sixMonthSource, [sixMonthSource], period);
  assert.equal(sixMonthPreview.observationMonths, sixMonthLedger.lines[0].observationMonths);
  assert.equal(sixMonthPreview.observationMonths, 6);
  assert.equal(sixMonthPreview.reportedNetKsh, 150000);
  assert.equal(sixMonthPreview.averageMonthlyNetKsh, sixMonthLedger.lines[0].averageMonthlyNetKsh);
  assert.equal(sixMonthPreview.averageMonthlyNetKsh, 25000);

  // 4. Non-earned / ineligible flow source (REMITTANCES, LOAN_PROCEEDS)
  const loanSource = source({
    id: "src-loan",
    sourceType: "LOAN_PROCEEDS",
    amountReceivedKsh: 120000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const loanLedger = calculateHouseholdIncome([loanSource], period);
  const loanPreview = calculateIncomeSourcePreview(loanSource, [loanSource], period);
  assert.equal(loanPreview.entersEarnedIncomeBase, false);
  assert.equal(loanPreview.reportedNetKsh, null);
  assert.equal(loanPreview.averageMonthlyNetKsh, null);
  assert.equal(loanPreview.totalReceivedKsh, loanLedger.lines[0].totalReceivedKsh);
  assert.equal(loanPreview.averageMonthlyReceivedKsh, 10000);

  // 5. Parity between Workspace preview map (App.jsx) and Guided Presentation path (PresentationV3.jsx)
  const rawSources = [
    source({
      id: "src-retail",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 480000,
      openingStockKsh: 60000,
      closingStockKsh: 20000,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate,
      expenses: [
        { id: "e-1", category: "STOCK_PURCHASES", amountKsh: 140000, description: "Stock" },
        { id: "e-2", category: "RENT_UTILITIES", amountKsh: 40000, description: "Rent" },
      ],
    }),
    loanSource,
  ];
  const effective = resolveEffectiveIncomeSources(rawSources, false);
  const workspaceMap = calculateIncomeSourcesPreviewMap(effective, period);
  const deckSnapshot = calculateHouseholdIncome(effective, period);

  for (const src of effective) {
    const wsPreview = workspaceMap.get(src.id);
    const deckPreview = calculateIncomeSourcePreview(src, effective, period, {
      snapshot: deckSnapshot,
    });
    assert.deepEqual(wsPreview, deckPreview);
  }
});

// ─── MULTI-SOURCE PREVIEW FALLBACK & INTEGRITY REGRESSIONS ───────────────────

test("multi-source preview regression A: valid overlap parent keeps child pending review with no deduction", () => {
  const period = {
    startDate: "2025-12-01",
    endDate: "2026-11-30",
    label: "Dec 2025 – Nov 2026",
    enforceReferenceWindow: true,
  };
  const parent = source({
    id: "parent-shop",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 300000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const child = source({
    id: "child-deliveries",
    sourceType: "CASUAL_LABOUR",
    amountReceivedKsh: 60000,
    includedInSourceId: "parent-shop",
    overlapAmountKsh: 40000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });

  const ledger = calculateHouseholdIncome([parent, child], period);
  const map = calculateIncomeSourcesPreviewMap([parent, child], period);
  const isolatedChild = calculateIncomeSourcePreview(child, [parent, child], period);
  const childPreview = map.get("child-deliveries");

  assert.equal(ledger.isValid, true);
  assert.equal(ledger.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(ledger.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(ledger.duplicateRelationships[0].appliedOverlapAmountKsh, 0);
  assert.equal(childPreview.isDeclaredDuplicate, true);
  assert.equal(childPreview.previewStatus, "PENDING_OVERLAP_REVIEW");
  assert.notEqual(childPreview.previewStatus, "RESOLVED_EARNED");
  assert.equal(childPreview.reportedNetKsh, 60000);
  assert.equal(childPreview.averageMonthlyNetKsh, 5000);
  assert.deepEqual(isolatedChild, childPreview);
});

test("multi-source preview regression B: incomplete overlap parent preserves child PENDING_OVERLAP_REVIEW", () => {
  const period = {
    startDate: "2025-12-01",
    endDate: "2026-11-30",
    label: "Dec 2025 – Nov 2026",
    enforceReferenceWindow: true,
  };
  const incompleteAmountParent = source({
    id: "parent-null-amount",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: null,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const incompleteStockParent = source({
    id: "parent-missing-closing",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 180000,
    openingStockKsh: 25000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const childVsNullParent = source({
    id: "child-vs-null",
    sourceType: "CASUAL_LABOUR",
    amountReceivedKsh: 60000,
    includedInSourceId: "parent-null-amount",
    overlapAmountKsh: 30000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const childVsStockParent = source({
    id: "child-vs-stock",
    sourceType: "CASUAL_LABOUR",
    amountReceivedKsh: 48000,
    includedInSourceId: "parent-missing-closing",
    overlapAmountKsh: 20000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });

  const nullMap = calculateIncomeSourcesPreviewMap([incompleteAmountParent, childVsNullParent], period);
  const nullIsolated = calculateIncomeSourcePreview(childVsNullParent, [incompleteAmountParent, childVsNullParent], period);
  const nullChildPreview = nullMap.get("child-vs-null");

  assert.equal(nullChildPreview.isDeclaredDuplicate, true);
  assert.equal(nullChildPreview.previewStatus, "PENDING_OVERLAP_REVIEW");
  assert.notEqual(nullChildPreview.previewStatus, "RESOLVED_EARNED");
  assert.equal(nullChildPreview.reportedNetKsh, 60000);
  assert.deepEqual(nullIsolated, nullChildPreview);

  const stockMap = calculateIncomeSourcesPreviewMap([incompleteStockParent, childVsStockParent], period);
  const stockChildPreview = stockMap.get("child-vs-stock");
  assert.equal(stockMap.get("parent-missing-closing").previewStatus, "INCOMPLETE_INVENTORY");
  assert.equal(stockMap.get("parent-missing-closing").reportedNetKsh, null);
  assert.equal(stockChildPreview.isDeclaredDuplicate, true);
  assert.equal(stockChildPreview.previewStatus, "PENDING_OVERLAP_REVIEW");
  assert.notEqual(stockChildPreview.previewStatus, "RESOLVED_EARNED");
  assert.equal(stockChildPreview.reportedNetKsh, 48000);
});

test("multi-source preview regression C: invalid overlap parent keeps child pending overlap review", () => {
  const period = {
    startDate: "2025-12-01",
    endDate: "2026-11-30",
    label: "Dec 2025 – Nov 2026",
    enforceReferenceWindow: true,
  };
  const invalidParent = source({
    id: "parent-bad-inv",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 200000,
    openingStockKsh: 10000,
    closingStockKsh: 50000,
    expenses: [{ id: "e-stock", category: "STOCK_PURCHASES", amountKsh: 10000, description: "Stock" }],
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const child = source({
    id: "child-vs-bad-inv",
    sourceType: "CASUAL_LABOUR",
    amountReceivedKsh: 60000,
    includedInSourceId: "parent-bad-inv",
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });

  const ledger = calculateHouseholdIncome([invalidParent, child], period);
  const map = calculateIncomeSourcesPreviewMap([invalidParent, child], period);
  const childPreview = map.get("child-vs-bad-inv");
  const parentPreview = map.get("parent-bad-inv");

  assert.equal(ledger.isValid, false);
  assert.equal(parentPreview.previewStatus, "INVALID_INVENTORY");
  assert.equal(parentPreview.reportedNetKsh, null);
  assert.equal(childPreview.isDeclaredDuplicate, true);
  assert.equal(childPreview.previewStatus, "PENDING_OVERLAP_REVIEW");
  assert.notEqual(childPreview.previewStatus, "RESOLVED_EARNED");
  assert.equal(childPreview.reportedNetKsh, 60000);
});

test("multi-source preview regression D: missing overlap parent or parentless flag stays visible and reviewable", () => {
  const period = {
    startDate: "2025-12-01",
    endDate: "2026-11-30",
    label: "Dec 2025 – Nov 2026",
    enforceReferenceWindow: true,
  };
  const missingParentChild = source({
    id: "child-missing-parent",
    sourceType: "CASUAL_LABOUR",
    amountReceivedKsh: 54000,
    includedInSourceId: "non-existent-parent",
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const parentlessFlagSource = source({
    id: "child-flag-only",
    sourceType: "CASUAL_LABOUR",
    amountReceivedKsh: 36000,
    alreadyIncludedElsewhere: true,
    includedInSourceId: null,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });

  const missingLedger = calculateHouseholdIncome([missingParentChild], period);
  const missingPreview = calculateIncomeSourcePreview(missingParentChild, [missingParentChild], period);
  assert.equal(missingLedger.isValid, false);
  assert.equal(missingPreview.isDeclaredDuplicate, true);
  assert.equal(missingPreview.previewStatus, "PENDING_OVERLAP_REVIEW");
  assert.notEqual(missingPreview.previewStatus, "RESOLVED_EARNED");
  assert.equal(missingPreview.reportedNetKsh, 54000);

  const flagLedger = calculateHouseholdIncome([parentlessFlagSource], period);
  const flagPreview = calculateIncomeSourcePreview(parentlessFlagSource, [parentlessFlagSource], period);
  assert.equal(flagLedger.isValid, false);
  assert.equal(flagPreview.isDeclaredDuplicate, true);
  assert.equal(flagPreview.previewStatus, "PENDING_OVERLAP_REVIEW");
  assert.notEqual(flagPreview.previewStatus, "RESOLVED_EARNED");
  assert.equal(flagPreview.reportedNetKsh, 36000);
});

test("multi-source preview regression E: mixed household with invalid sibling keeps valid preview while household fails validation", () => {
  const period = {
    startDate: "2025-12-01",
    endDate: "2026-11-30",
    label: "Dec 2025 – Nov 2026",
    enforceReferenceWindow: true,
  };
  const validSource = source({
    id: "valid-wages",
    sourceType: "EMPLOYMENT_WAGES",
    amountReceivedKsh: 180000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const invalidSibling = source({
    id: "null-casual",
    sourceType: "CASUAL_LABOUR",
    amountReceivedKsh: null,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });

  const ledger = calculateHouseholdIncome([validSource, invalidSibling], period);
  const map = calculateIncomeSourcesPreviewMap([validSource, invalidSibling], period);
  const validPreview = map.get("valid-wages");
  const invalidPreview = map.get("null-casual");

  assert.equal(ledger.isValid, false);
  assert.equal(ledger.calculationStatus, "VALIDATION_FAILED");
  assert.equal(validPreview.isPreviewResolved, true);
  assert.equal(validPreview.previewStatus, "RESOLVED_EARNED");
  assert.equal(validPreview.reportedNetKsh, 180000);
  assert.equal(invalidPreview.isPreviewResolved, false);
  assert.equal(invalidPreview.previewStatus, "AWAITING_INPUT");
  assert.equal(invalidPreview.reportedNetKsh, null);
  assert.notEqual(invalidPreview.reportedNetKsh, 0);
});

test("multi-source preview regression F: differing observation periods resolve source windows while blocking household alignment", () => {
  const period = {
    startDate: "2025-12-01",
    endDate: "2026-11-30",
    label: "Dec 2025 – Nov 2026",
    enforceReferenceWindow: true,
  };
  const twelveMonthBiz = source({
    id: "biz-12m",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 240000,
    monthsObserved: 12,
    observationStartDate: "2025-12-01",
    observationEndDate: "2026-11-30",
  });
  const sixMonthCasual = source({
    id: "casual-6m",
    sourceType: "CASUAL_LABOUR",
    amountReceivedKsh: 60000,
    monthsObserved: 6,
    observationStartDate: "2026-06-01",
    observationEndDate: "2026-11-30",
  });

  const ledger = calculateHouseholdIncome([twelveMonthBiz, sixMonthCasual], period);
  const map = calculateIncomeSourcesPreviewMap([twelveMonthBiz, sixMonthCasual], period);

  assert.equal(ledger.isValid, true);
  assert.equal(ledger.calculationStatus, "BLOCKED_PERIOD_ALIGNMENT");
  assert.equal(ledger.canPopulatePrototypeEarnedIncomeBase, false);
  assert.ok(ledger.reviewFlags.some((f) => f.code === "ASSESSMENT_PERIOD_MISMATCH"));

  assert.equal(map.get("biz-12m").observationMonths, 12);
  assert.equal(map.get("biz-12m").reportedNetKsh, 240000);
  assert.equal(map.get("biz-12m").averageMonthlyNetKsh, 20000);
  assert.equal(map.get("casual-6m").observationMonths, 6);
  assert.equal(map.get("casual-6m").reportedNetKsh, 60000);
  assert.equal(map.get("casual-6m").averageMonthlyNetKsh, 10000);
});

test("multi-source preview regression G: negative net preserves actual negative amounts and flags manual review", () => {
  const period = {
    startDate: "2025-12-01",
    endDate: "2026-11-30",
    label: "Dec 2025 – Nov 2026",
    enforceReferenceWindow: true,
  };
  const negativeSource = source({
    id: "biz-negative",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 50000,
    expenses: [{ id: "e-rent", category: "RENT_UTILITIES", amountKsh: 80000, description: "Shop rent" }],
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });

  const ledger = calculateHouseholdIncome([negativeSource], period);
  const map = calculateIncomeSourcesPreviewMap([negativeSource], period);
  const isolated = calculateIncomeSourcePreview(negativeSource, [negativeSource], period);
  const preview = map.get("biz-negative");

  assert.equal(ledger.isValid, true);
  assert.equal(ledger.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.ok(ledger.reviewFlags.some((f) => f.code === "NEGATIVE_REPORTED_NET"));

  assert.equal(preview.isPreviewResolved, true);
  assert.equal(preview.hasNegativeNet, true);
  assert.equal(preview.reportedNetKsh, -30000);
  assert.equal(preview.averageMonthlyNetKsh, -2500);
  assert.notEqual(preview.reportedNetKsh, 0);
  assert.match(preview.previewMessage, /manual review required/i);
  assert.deepEqual(isolated, preview);
});

test("multi-source preview regression H: non-earned and policy-review flows keep earned net null and distinct statuses", () => {
  const period = {
    startDate: "2025-12-01",
    endDate: "2026-11-30",
    label: "Dec 2025 – Nov 2026",
    enforceReferenceWindow: true,
  };
  const loan = source({
    id: "flow-loan",
    sourceType: "LOAN_PROCEEDS",
    amountReceivedKsh: 100000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const remittance = source({
    id: "flow-remit",
    sourceType: "REMITTANCES",
    amountReceivedKsh: 48000,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });
  const chama = source({
    id: "flow-chama",
    sourceType: "GROUP_FUNDS",
    amountReceivedKsh: 60000,
    groupFundRole: "CUSTODIAL_ON_BEHALF_OF_OTHERS",
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
  });

  const ledger = calculateHouseholdIncome([loan, remittance, chama], period);
  const map = calculateIncomeSourcesPreviewMap([loan, remittance, chama], period);

  assert.equal(ledger.isValid, true);
  assert.equal(ledger.calculationStatus, "BLOCKED_MANUAL_REVIEW");

  const loanPreview = map.get("flow-loan");
  const remitPreview = map.get("flow-remit");
  const chamaPreview = map.get("flow-chama");

  for (const flowPreview of [loanPreview, remitPreview, chamaPreview]) {
    assert.equal(flowPreview.entersEarnedIncomeBase, false);
    assert.equal(flowPreview.reportedNetKsh, null);
    assert.equal(flowPreview.averageMonthlyNetKsh, null);
    assert.notEqual(flowPreview.reportedNetKsh, 0);
  }

  assert.equal(loanPreview.effectiveBucket, "NON_EARNED_FLOW");
  assert.equal(loanPreview.previewStatus, "NON_EARNED_FLOW");

  assert.equal(remitPreview.effectiveBucket, "POLICY_REVIEW");
  assert.equal(remitPreview.previewStatus, "POLICY_REVIEW");

  assert.equal(chamaPreview.effectiveBucket, "PENDING_CLASSIFICATION");
  assert.equal(chamaPreview.previewStatus, "PENDING_CLASSIFICATION");
});
