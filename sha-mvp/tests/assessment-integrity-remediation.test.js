import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  calculateHouseholdIncome,
  createPreviousCompletedTwelveMonthPeriod,
  DEFAULT_COMMON_ASSESSMENT_PERIOD
} from "../src/lib/household-income.js";
import {
  canonicalizeForFingerprint,
  fingerprintDeclaration,
  buildDeclarationVerificationPayload,
  createDeclarationVerificationRecord,
  checkDeclarationVerificationStatus
} from "../src/lib/declaration-verification.js";
import { recalculateCorrectedSource } from "../src/presentation/recalculate-correction.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";
import { MAIN_SLIDES, APPENDIX_SLIDES } from "../src/presentation/presentation-slides.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mvpRoot = path.resolve(__dirname, "..");

function makeBaseInputs(overrides = {}) {
  return {
    householdHead: "Wanjiru",
    county: "Nakuru",
    householdSize: 5,
    dependantCount: 4,
    headGender: "FEMALE",
    headAge: 38,
    assets: [],
    vehicles: [],
    landParcels: [],
    rentalProperties: [],
    hasNoEarnedIncome: false,
    monthlyNetEarnedIncome: 30000,
    incomeSources: [
      {
        id: "src-main",
        sourceType: "SELF_EMPLOYMENT",
        label: "Retail shop",
        amountReceivedKsh: 540000,
        directCostsKsh: 180000,
        monthsObserved: 12,
        observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
        observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
        openingStockKsh: 15000,
        closingStockKsh: 15000,
        expenses: [
          { id: "exp-1", category: "STOCK_PURCHASES", amountKsh: 120000, description: "Stock" },
          { id: "exp-2", category: "OTHER_OPERATING", amountKsh: 60000, description: "Rent" }
        ]
      }
    ],
    ...overrides
  };
}

test("Remediation 1: Unverified KSh 120,000 overlap causes no deduction and blocks assessment (even with isVerified: true)", () => {
  const sources = [
    {
      id: "src-shop",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 300000,
      directCostsKsh: 60000,
      monthsObserved: 12
    },
    {
      id: "src-mpesa",
      sourceType: "OTHER_EARNED",
      amountReceivedKsh: 120000,
      monthsObserved: 12,
      includedInSourceId: "src-shop",
      overlapAmountKsh: 120000,
      alreadyIncludedElsewhere: true,
      isVerified: true // Member-supplied flag must never bypass human review
    }
  ];

  const result = calculateHouseholdIncome(sources);
  assert.equal(result.isValid, true);
  assert.equal(result.hasUnverifiedDuplicateOverlaps, true);
  assert.equal(result.requiresManualReview, true);
  assert.equal(result.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(result.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(result.monthlyEarnedNetKsh, null);
  assert.equal(result.annualisedEarnedNetKsh, null);

  // Full amount (240,000 + 120,000 = 360,000) stays visible in review-only totals
  assert.equal(result.reviewOnlyAnnualisedEarnedNetKsh, 360000);
  assert.equal(result.reviewOnlyMonthlyEarnedNetKsh, 30000);
  assert.equal(result.lines[1].countedReceivedKsh, 120000);
  assert.equal(result.lines[1].appliedOverlapAmountKsh, 0);
  assert.equal(result.lines[1].claimedOverlapAmountKsh, 120000);

  assert.equal(result.duplicateRelationships.length, 1);
  assert.equal(result.duplicateRelationships[0].status, "PENDING_HUMAN_REVIEW");
  assert.equal(result.duplicateRelationships[0].isApplied, false);
  assert.equal(result.duplicateRelationships[0].appliedOverlapAmountKsh, 0);
  assert.equal(result.duplicateRelationships[0].claimedOverlapAmountKsh, 120000);
  assert.ok(result.reviewFlags.some((f) => f.code === "DUPLICATE_OVERLAP_REQUIRES_REVIEW"));
});

test("Remediation 2: Declaration fingerprint canonicalises reordered keys and detects all calculation-affecting edits", () => {
  const objA = { b: 2, a: 1, nested: { z: 9, y: [1, { d: 4, c: 3 }] } };
  const objB = { nested: { y: [1, { c: 3, d: 4 }], z: 9 }, a: 1, b: 2 };
  assert.deepEqual(canonicalizeForFingerprint(objA), canonicalizeForFingerprint(objB));
  assert.equal(fingerprintDeclaration(objA), fingerprintDeclaration(objB));

  const baseInputs = makeBaseInputs({
    incomeSources: [
      ...makeBaseInputs().incomeSources,
      {
        id: "src-extra",
        sourceType: "OTHER_EARNED",
        amountReceivedKsh: 100000,
        monthsObserved: 12,
        observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
        observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
        includedInSourceId: "src-main",
        overlapAmountKsh: 40000,
        alreadyIncludedElsewhere: true
      },
      {
        id: "src-reimb",
        sourceType: "REIMBURSEMENT",
        amountReceivedKsh: 15000,
        monthsObserved: 12,
        targetSourceId: "src-main",
        reimbursementTargetSourceId: "src-main",
        isPersonalReimbursement: false,
        reimbursementCategory: "BUSINESS"
      }
    ]
  });

  const baseRecord = createDeclarationVerificationRecord({
    inputs: baseInputs,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    adminParams: { enableExperimentalPolicyAdjustments: false }
  });
  assert.match(baseRecord.fingerprint, /^DEMO-[0-9A-F]{64}$/);
  assert.equal(baseRecord.isCryptographicProof, false);
  assert.match(baseRecord.securityDisclaimer, /change detector/i);

  // 1. Edit duplicate relationship -> fingerprint changes
  const editedDuplicateInputs = JSON.parse(JSON.stringify(baseInputs));
  editedDuplicateInputs.incomeSources[1].includedInSourceId = null;
  editedDuplicateInputs.incomeSources[1].alreadyIncludedElsewhere = false;
  assert.equal(
    checkDeclarationVerificationStatus(baseRecord, { inputs: editedDuplicateInputs }).status,
    "INVALIDATED_BY_SUBSEQUENT_EDIT"
  );

  // 2. Change claimed overlap amount -> fingerprint changes
  const editedOverlapInputs = JSON.parse(JSON.stringify(baseInputs));
  editedOverlapInputs.incomeSources[1].overlapAmountKsh = 60000;
  assert.notEqual(
    fingerprintDeclaration(buildDeclarationVerificationPayload({ inputs: editedOverlapInputs })),
    baseRecord.fingerprint
  );

  // 3. Change reimbursement target -> fingerprint changes
  const editedReimbInputs = JSON.parse(JSON.stringify(baseInputs));
  editedReimbInputs.incomeSources[2].targetSourceId = null;
  editedReimbInputs.incomeSources[2].reimbursementTargetSourceId = null;
  editedReimbInputs.incomeSources[2].isPersonalReimbursement = true;
  assert.notEqual(
    fingerprintDeclaration(buildDeclarationVerificationPayload({ inputs: editedReimbInputs })),
    baseRecord.fingerprint
  );

  // 4. Change assessment period -> fingerprint changes
  const changedPeriod = createPreviousCompletedTwelveMonthPeriod(new Date("2026-06-15T12:00:00Z"));
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({ inputs: baseInputs, commonAssessmentPeriod: changedPeriod })
    ),
    baseRecord.fingerprint
  );

  // 5. Change profile-only monthlyNetEarnedIncome & expense description -> fingerprint changes
  const editedProfileInputs = JSON.parse(JSON.stringify(baseInputs));
  editedProfileInputs.monthlyNetEarnedIncome = 25000;
  assert.notEqual(
    fingerprintDeclaration(buildDeclarationVerificationPayload({ inputs: editedProfileInputs })),
    baseRecord.fingerprint
  );

  const editedExpenseInputs = JSON.parse(JSON.stringify(baseInputs));
  editedExpenseInputs.incomeSources[0].expenses[0].description = "Updated wholesale stock";
  assert.notEqual(
    fingerprintDeclaration(buildDeclarationVerificationPayload({ inputs: editedExpenseInputs })),
    baseRecord.fingerprint
  );
});

test("Remediation 3: Opening-stock COGS accounting across Cases A, B, C, and D", () => {
  // Case A: Opening stock = 100,000, Purchases = 0 (empty expenses array), Closing stock = 0
  const caseA = calculateHouseholdIncome([
    {
      id: "case-a",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 540000,
      monthsObserved: 12,
      openingStockKsh: 100000,
      closingStockKsh: 0,
      expenses: []
    }
  ]);
  assert.equal(caseA.isValid, true);
  assert.equal(caseA.canPopulatePrototypeEarnedIncomeBase, true);
  assert.equal(caseA.lines[0].stockPurchasesKsh, 0);
  assert.equal(caseA.lines[0].costOfGoodsSoldKsh, 100000);
  assert.equal(caseA.lines[0].totalReportedCostsKsh, 100000);
  assert.equal(caseA.lines[0].reportedNetKsh, 440000);
  assert.equal(caseA.annualisedEarnedNetKsh, 440000);

  // Case B: Opening stock = 10,000, Purchases = 35,000, Closing stock = 15,000 -> COGS = 30,000
  const caseB = calculateHouseholdIncome([
    {
      id: "case-b",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 150000,
      monthsObserved: 12,
      openingStockKsh: 10000,
      closingStockKsh: 15000,
      expenses: [{ id: "p1", category: "STOCK_PURCHASES", amountKsh: 35000 }]
    }
  ]);
  assert.equal(caseB.isValid, true);
  assert.equal(caseB.canPopulatePrototypeEarnedIncomeBase, true);
  assert.equal(caseB.lines[0].costOfGoodsSoldKsh, 30000);
  assert.equal(caseB.lines[0].reportedNetKsh, 120000);

  // Case C: Opening stock missing, Purchases = 30,000, Closing stock = 10,000 -> unresolved
  const caseC = calculateHouseholdIncome([
    {
      id: "case-c",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 150000,
      monthsObserved: 12,
      openingStockKsh: null,
      closingStockKsh: 10000,
      expenses: [{ id: "p1", category: "STOCK_PURCHASES", amountKsh: 30000 }]
    }
  ]);
  assert.equal(caseC.isValid, true);
  assert.equal(caseC.hasInventoryReview, true);
  assert.equal(caseC.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(caseC.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(caseC.lines[0].costOfGoodsSoldKsh, null);
  assert.ok(caseC.reviewFlags.some((f) => f.code === "INVENTORY_RECONCILIATION_REQUIRED"));

  // Case D: Closing stock greater than opening stock plus purchases -> invalid inventory state
  const caseD = calculateHouseholdIncome([
    {
      id: "case-d",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 150000,
      monthsObserved: 12,
      openingStockKsh: 10000,
      closingStockKsh: 50000,
      expenses: [{ id: "p1", category: "STOCK_PURCHASES", amountKsh: 20000 }]
    }
  ]);
  assert.equal(caseD.isValid, false);
  assert.equal(caseD.calculationStatus, "VALIDATION_FAILED");
});

test("Remediation 4: Dynamic assessment period generation and frozen period/snapshot preservation on correction", () => {
  const dec2026Period = createPreviousCompletedTwelveMonthPeriod(new Date("2026-12-22T04:04:55+08:00"));
  assert.equal(dec2026Period.startDate, "2025-12-01");
  assert.equal(dec2026Period.endDate, "2026-11-30");

  // Historical frozen period distinct from DEFAULT_COMMON_ASSESSMENT_PERIOD
  const frozenHistoricalPeriod = {
    startDate: "2025-07-01",
    endDate: "2026-06-30",
    windowMonths: 12,
    label: "Previous 12 completed months (2025-07-01 to 2026-06-30)",
    basis: "COMPLETED_CALENDAR_YEAR_WINDOW",
    timezone: "Africa/Nairobi",
    enforceReferenceWindow: true
  };

  const originalSources = [
    {
      id: "src-hist",
      sourceType: "SELF_EMPLOYMENT",
      label: "Shop",
      amountReceivedKsh: 540000,
      directCostsKsh: 180000,
      monthsObserved: 12,
      observationStartDate: frozenHistoricalPeriod.startDate,
      observationEndDate: frozenHistoricalPeriod.endDate,
      openingStockKsh: 15000,
      closingStockKsh: 15000,
      expenses: [
        { id: "e1", category: "STOCK_PURCHASES", amountKsh: 120000 },
        { id: "e2", category: "OTHER_OPERATING", amountKsh: 60000 }
      ]
    }
  ];

  const origSnap = calculateHouseholdIncome(originalSources, frozenHistoricalPeriod);
  const origInputs = makeBaseInputs({
    commonAssessmentPeriod: frozenHistoricalPeriod,
    incomeSources: originalSources,
    incomeAssessmentSnapshot: origSnap,
    assessmentInputMode: "STRUCTURED_LEDGER"
  });
  const versions = calculateProposedModelVersions(origInputs, { enableExperimentalPolicyAdjustments: false });
  const originalResults = {
    d: origInputs,
    next: {
      ...versions.declaredIncome.result,
      modelVersion: versions.declaredIncome.id,
      incomeAssessmentSnapshot: origSnap
    },
    modelVersions: versions,
    adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false }
  };

  const beforeString = JSON.stringify(origInputs);
  const corrected = recalculateCorrectedSource({
    originalInputs: origInputs,
    originalResults,
    sourceId: "src-hist",
    correctedAmountReceivedKsh: 520000,
    correctedCostsKsh: 180000,
    explanation: "Removed duplicate sales entry",
    adminParams: { enableExperimentalPolicyAdjustments: false }
  });

  // Original input snapshot remains unchanged
  assert.equal(JSON.stringify(origInputs), beforeString);
  // Frozen historical period is preserved on the corrected assessment
  assert.equal(corrected.correctedSnapshot.commonAssessmentPeriod.startDate, "2025-07-01");
  assert.equal(corrected.correctedSnapshot.commonAssessmentPeriod.endDate, "2026-06-30");
  // Exact 12-month net (520k - 180k = 340k, not 28,333 * 12 = 339,996)
  assert.equal(corrected.correctedSnapshot.annualisedEarnedNetKsh, 340000);
  assert.equal(corrected.revisedResult.estimatedAnnualIncome, 340000);
});

test("Remediation 5: Guided presentation has 12 main slides (verification before review) and 2 appendices", () => {
  assert.equal(MAIN_SLIDES.length, 12);
  assert.equal(APPENDIX_SLIDES.length, 2);
  const ids = MAIN_SLIDES.map((s) => s.id);
  assert.equal(ids[7], "verification");
  assert.equal(ids[8], "review");
  assert.equal(ids[9], "logic");

  const presentationSource = fs.readFileSync(
    path.join(mvpRoot, "src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  assert.ok(presentationSource.includes('screen === "verification"'));
  assert.ok(presentationSource.includes("createDeclarationVerificationRecord"));
});
