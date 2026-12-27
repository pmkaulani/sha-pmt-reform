import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  calculateHouseholdIncome,
  validateIncomeSources,
  createPreviousCompletedTwelveMonthPeriod,
  createZeroEarnedIncomeAssessment,
  DEFAULT_COMMON_ASSESSMENT_PERIOD
} from "../src/lib/household-income.js";
import {
  calculateProposedModel,
  calculateCurrentModelContribution,
  createAuditRecord
} from "../src/lib/AlgorithmSimulation.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";
import { buildReceiptViewModel } from "../src/presentation/receipt-view-model.js";
import { formatV3TextStatement } from "../src/presentation/v3-statement-formatter.js";
import { recalculateCorrectedSource } from "../src/presentation/recalculate-correction.js";
import {
  createNormalizedChallengeDraft,
  validateChallengeData
} from "../src/lib/appeal-workflow.js";
import {
  createInitialReviewRecord,
  createReviewEvent,
  createSyntheticMeetingDemonstration,
  DEMO_REVIEW_ACTIONS,
  DEMO_REVIEW_STATUSES,
  getIllustrativeImpactSimulation,
  formatUnifiedCaseSummary
} from "../src/lib/review-workflow.js";
import {
  createDeclarationVerificationRecord,
  checkDeclarationVerificationStatus
} from "../src/lib/declaration-verification.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mvpRoot = path.resolve(__dirname, "..");

test("Scenario A: Informal household with multiple 12-month sources reconciles monthly/annual totals and contribution", () => {
  const period = createPreviousCompletedTwelveMonthPeriod(new Date("2026-12-22T05:00:00+08:00"));
  assert.equal(period.startDate, "2025-12-01");
  assert.equal(period.endDate, "2026-11-30");

  // Realistic synthetic Kenyan household (unbanked / cash-ledger combination)
  const sources = [
    {
      id: "src-kiosk",
      sourceType: "SELF_EMPLOYMENT",
      label: "Market kiosk (mama mboga)",
      amountReceivedKsh: 260000,
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate,
      openingStockKsh: 10000,
      closingStockKsh: 12000,
      expenses: [
        { id: "exp-stock", category: "STOCK_PURCHASES", amountKsh: 112000, description: "Wholesale produce" },
        { id: "exp-stall", category: "FEES_LICENCES", amountKsh: 10000, description: "Market cess" }
      ]
      // COGS = 10k + 112k - 12k = 110k; other = 10k; total costs = 120k; net = 140k
    },
    {
      id: "src-casual",
      sourceType: "CASUAL_LABOUR",
      label: "Construction day labour",
      amountReceivedKsh: 80000,
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate
      // net = 80k
    },
    {
      id: "src-shamba",
      sourceType: "AGRICULTURE",
      label: "Seasonal maize & beans plot",
      amountReceivedKsh: 70000,
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate,
      isSeasonal: true,
      expenses: [
        { id: "exp-seed", category: "RAW_MATERIALS_INPUTS", amountKsh: 20000, description: "Seeds & fertilizer" }
      ]
      // net = 50k
    },
    {
      id: "src-chama",
      sourceType: "GROUP_FUNDS",
      label: "Women's chama merry-go-round custody",
      amountReceivedKsh: 60000,
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate
    }
  ];

  // Unreviewed GROUP_FUNDS stays blocked pending classification review; with synthetic review fixture Scenario A computes normally
  const unreviewedLedger = calculateHouseholdIncome(sources, period);
  assert.equal(unreviewedLedger.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(unreviewedLedger.monthlyEarnedNetKsh, null);

  const ledger = calculateHouseholdIncome(sources, period, {
    allowDemonstrationDecisions: true,
    demonstrationFlowDecisions: {
      "src-chama": {
        flowId: "src-chama",
        decisionId: "TEST-SYNTH-AMINA-CHAMA",
        status: "APPROVED",
        outcome: "CONFIRM_CUSTODIAL",
        reviewerSubject: "synthetic-test-reviewer",
        decidedAt: "2026-12-23T08:00:00.000Z",
        reviewBasis: "Synthetic Scenario A test fixture",
        mode: "DEMONSTRATION_ONLY"
      }
    }
  });
  assert.equal(ledger.isValid, true);
  assert.equal(ledger.canPopulatePrototypeEarnedIncomeBase, true);
  assert.equal(ledger.calculationStatus, "CALCULATED_STANDARD");
  // Exact 12-month annual earned net: 140,000 + 80,000 + 50,000 = 270,000 (22,500/mo)
  assert.equal(ledger.annualisedEarnedNetKsh, 270000);
  assert.equal(ledger.monthlyEarnedNetKsh, 22500);
  // Chama custody excluded from earned income and tracked separately
  assert.equal(ledger.monthlyFiduciaryFlowsKsh, 5000);
  assert.equal(ledger.lines.find((l) => l.sourceId === "src-chama").countedInEarnedIncome, false);

  const inputs = {
    householdHead: "Amina (Synthetic)",
    county: "Kisumu",
    householdSize: 5,
    dependantCount: 3,
    headGender: "FEMALE",
    headAge: 36,
    assets: [],
    vehicles: [],
    landParcels: [],
    rentalProperties: [],
    commonAssessmentPeriod: period,
    incomeSources: sources,
    incomeAssessmentSnapshot: ledger,
    monthlyNetEarnedIncome: ledger.monthlyEarnedNetKsh,
    assessmentInputMode: "STRUCTURED_LEDGER"
  };

  const versions = calculateProposedModelVersions(inputs, { enableExperimentalPolicyAdjustments: false });
  const proposed = versions.declaredIncome.result;
  // 270,000 * 0.0275 = 7,425 / 12 = 618.75 -> 619
  assert.equal(proposed.estimatedAnnualIncome, 270000);
  assert.equal(proposed.adjustedGrossIncome, 270000);
  assert.equal(proposed.contributionCalculation.annualContributionAtRate, 7425);
  assert.equal(proposed.monthlyContribution, 619);

  const auditRecord = createAuditRecord(inputs, 0, proposed, { fraudFlags: [] }, "SYSTEM", versions, {
    enableExperimentalPolicyAdjustments: false
  });
  assert.match(auditRecord.declarationVerification.fingerprint, /^DEMO-[0-9A-F]{64}$/);
  assert.equal(auditRecord.declarationVerification.isCryptographicProof, false);
});

test("Scenario B: Claimed overlap (300k parent / 120k child) never auto-deducts, blocks classification, and rejects isVerified bypass", () => {
  const sources = [
    {
      id: "src-parent",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 300000,
      monthsObserved: 12
    },
    {
      id: "src-child",
      sourceType: "OTHER_EARNED",
      amountReceivedKsh: 120000,
      monthsObserved: 12,
      includedInSourceId: "src-parent",
      overlapAmountKsh: 120000,
      alreadyIncludedElsewhere: true,
      isVerified: true
    }
  ];

  const ledger = calculateHouseholdIncome(sources);
  assert.equal(ledger.isValid, true);
  assert.equal(ledger.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(ledger.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(ledger.monthlyEarnedNetKsh, null);
  assert.equal(ledger.annualisedEarnedNetKsh, null);
  assert.equal(ledger.hasUnverifiedDuplicateOverlaps, true);
  assert.equal(ledger.reviewOnlyAnnualisedEarnedNetKsh, 420000);
  assert.equal(ledger.duplicateRelationships[0].status, "PENDING_HUMAN_REVIEW");
  assert.equal(ledger.duplicateRelationships[0].appliedOverlapAmountKsh, 0);
  assert.equal(ledger.duplicateRelationships[0].claimedOverlapAmountKsh, 120000);

  const flag = ledger.reviewFlags.find((f) => f.code === "DUPLICATE_OVERLAP_REQUIRES_REVIEW");
  assert.ok(flag);
  assert.doesNotMatch(flag.message, /fraud/i);
});

test("Scenario C: Inventory COGS cases 1-4, duplicate expense guards, and legacy directCostsKsh conflict", () => {
  // Case 2: Opening 100k + Purchases 200k - Closing 80k = COGS 220k
  const case2 = calculateHouseholdIncome([
    {
      id: "c2",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 500000,
      monthsObserved: 12,
      openingStockKsh: 100000,
      closingStockKsh: 80000,
      expenses: [{ id: "p1", category: "STOCK_PURCHASES", amountKsh: 200000 }]
    }
  ]);
  assert.equal(case2.isValid, true);
  assert.equal(case2.lines[0].costOfGoodsSoldKsh, 220000);
  assert.equal(case2.lines[0].reportedNetKsh, 280000);

  // Duplicate expense ID within one source is rejected
  const dupIdVal = validateIncomeSources([
    {
      id: "dup-exp-id",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 200000,
      monthsObserved: 12,
      expenses: [
        { id: "e1", category: "RENT_UTILITIES", amountKsh: 10000 },
        { id: "e1", category: "FUEL_TRANSPORT", amountKsh: 5000 }
      ]
    }
  ]);
  assert.equal(dupIdVal.isValid, false);
  assert.match(dupIdVal.errors[0], /Duplicate expense identifier/i);

  // Duplicate identical non-empty expense entries flag manual review
  const dupExp = calculateHouseholdIncome([
    {
      id: "dup-exp-entry",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 200000,
      monthsObserved: 12,
      expenses: [
        { id: "e1", category: "RENT_UTILITIES", amountKsh: 12000, description: "Stall rent" },
        { id: "e2", category: "RENT_UTILITIES", amountKsh: 12000, description: "Stall rent" }
      ]
    }
  ]);
  assert.equal(dupExp.requiresManualReview, true);
  assert.equal(dupExp.canPopulatePrototypeEarnedIncomeBase, false);
  assert.ok(dupExp.reviewFlags.some((f) => f.code === "DUPLICATE_EXPENSE_ENTRY"));

  // Inventory balances with empty expenses array + mismatched legacy directCostsKsh triggers discrepancy
  const invLegacyConflict = calculateHouseholdIncome([
    {
      id: "inv-legacy",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 540000,
      monthsObserved: 12,
      openingStockKsh: 100000,
      closingStockKsh: 0,
      directCostsKsh: 50000,
      expenses: []
    }
  ]);
  assert.equal(invLegacyConflict.requiresManualReview, true);
  assert.equal(invLegacyConflict.canPopulatePrototypeEarnedIncomeBase, false);
  assert.ok(invLegacyConflict.reviewFlags.some((f) => f.code === "COST_BREAKDOWN_DISCREPANCY"));
});

test("Scenario D & E: Statement reconciliation, multi-source correction (closed KSh 15,000/mo business), frozen period, and unique correction ref", () => {
  const frozenPeriod = createPreviousCompletedTwelveMonthPeriod(new Date("2026-06-15T12:00:00Z"));
  assert.equal(frozenPeriod.startDate, "2025-06-01");
  assert.equal(frozenPeriod.endDate, "2026-05-31");

  const sources = [
    {
      id: "src-active-shop",
      sourceType: "SELF_EMPLOYMENT",
      label: "Active tailoring shop",
      amountReceivedKsh: 300000,
      monthsObserved: 12,
      observationStartDate: frozenPeriod.startDate,
      observationEndDate: frozenPeriod.endDate,
      openingStockKsh: 0,
      closingStockKsh: 0,
      expenses: [{ id: "e-tailor", category: "RAW_MATERIALS_INPUTS", amountKsh: 60000 }]
      // Net = 240,000 (20k/mo)
    },
    {
      id: "src-closed-kiosk",
      sourceType: "SELF_EMPLOYMENT",
      label: "Closed side kiosk",
      amountReceivedKsh: 180000, // 15,000/mo incorrectly included
      monthsObserved: 12,
      observationStartDate: frozenPeriod.startDate,
      observationEndDate: frozenPeriod.endDate
    }
  ];

  const origLedger = calculateHouseholdIncome(sources, frozenPeriod);
  assert.equal(origLedger.annualisedEarnedNetKsh, 420000); // 240k + 180k

  const origInputs = {
    householdHead: "Wanjiku (Synthetic)",
    county: "Nakuru",
    householdSize: 4,
    dependantCount: 3,
    headAge: 38,
    headGender: "FEMALE",
    assets: [],
    vehicles: [],
    landParcels: [],
    rentalProperties: [],
    commonAssessmentPeriod: frozenPeriod,
    incomeSources: sources,
    incomeAssessmentSnapshot: origLedger,
    monthlyNetEarnedIncome: origLedger.monthlyEarnedNetKsh,
    assessmentInputMode: "STRUCTURED_LEDGER"
  };

  const origVersions = calculateProposedModelVersions(origInputs, { enableExperimentalPolicyAdjustments: false });
  const origAudit = createAuditRecord(origInputs, 0, origVersions.declaredIncome.result, { fraudFlags: [] }, "SYSTEM", origVersions, {
    enableExperimentalPolicyAdjustments: false
  });
  const origResults = {
    d: origInputs,
    next: {
      ...origVersions.declaredIncome.result,
      modelVersion: origVersions.declaredIncome.id,
      incomeAssessmentSnapshot: origLedger
    },
    modelVersions: origVersions,
    adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false },
    auditRecord: origAudit,
    calculatedAt: origAudit.createdAt
  };

  // Scenario D: Statement renders and reconciles without claiming independent verification
  const receipt = buildReceiptViewModel(origResults);
  assert.equal(receipt.commonAssessmentPeriod.startDate, "2025-06-01");
  assert.equal(receipt.commonAssessmentPeriod.endDate, "2026-05-31");
  assert.equal(receipt.totals.totalGrossAnnualKsh, 480000);
  assert.equal(receipt.totals.totalExpensesAnnualKsh, 60000);
  assert.equal(receipt.totals.totalNetAnnualKsh, 420000);
  assert.equal(receipt.declarationFingerprint, origAudit.declarationVerification.fingerprint);
  const textStmt = formatV3TextStatement(origResults, receipt);
  assert.ok(textStmt.includes("2025-06-01 – 2026-05-31"));
  assert.ok(textStmt.includes("No live KRA, NTSA, bank or mobile-network verification was connected."));

  // Scenario E: Member removes the closed KSh 15,000/mo business (180k -> 0)
  const beforeInputJson = JSON.stringify(origInputs);
  const corrected = recalculateCorrectedSource({
    originalInputs: origInputs,
    originalResults: origResults,
    sourceId: "src-closed-kiosk",
    correctedAmountReceivedKsh: 0,
    correctedCostsKsh: 0,
    explanation: "Closed kiosk has been shut down and had zero receipts in period.",
    evidenceRef: "Chief closure letter ref 2026/04",
    adminParams: { enableExperimentalPolicyAdjustments: false }
  });

  // Original snapshot untouched
  assert.equal(JSON.stringify(origInputs), beforeInputJson);
  // Unique correction ref, status, and evidence ref
  assert.match(corrected.correctionReference, /^LOCAL-CORR-\d{8}-[A-Z0-9]{6}$/);
  assert.equal(corrected.correctionStatus, "LOCAL_RECALCULATION_AWAITING_REVIEW");
  assert.equal(corrected.isOfficiallyApproved, false);
  assert.equal(corrected.evidenceRef, "Chief closure letter ref 2026/04");
  // Preserves frozen assessment period
  assert.equal(corrected.correctedSnapshot.commonAssessmentPeriod.startDate, "2025-06-01");
  assert.equal(corrected.correctedSnapshot.commonAssessmentPeriod.endDate, "2026-05-31");
  // Household-wide totals reconcile: 480k -> 300k gross, 60k -> 60k costs, 420k -> 240k AGI
  assert.equal(corrected.comparison.originalTotalGross, 480000);
  assert.equal(corrected.comparison.revisedTotalGross, 300000);
  assert.equal(corrected.comparison.originalTotalCosts, 60000);
  assert.equal(corrected.comparison.revisedTotalCosts, 60000);
  assert.equal(corrected.comparison.originalAGI, 420000);
  assert.equal(corrected.comparison.revisedAGI, 240000);
  // 420,000 * 0.0275 / 12 = 962.5 -> 963; 240,000 * 0.0275 / 12 = 550
  assert.equal(corrected.comparison.originalMonthlyContribution, 963);
  assert.equal(corrected.comparison.revisedMonthlyContribution, 550);
  assert.equal(corrected.comparison.monthlyDifference, -413);
});

test("Scenario F: Challenge draft + officer review simulation produces append-only local events without fake SHA approval", () => {
  const challengePayload = {
    assessment: {
      officialAssessmentReference: "",
      receivedDate: "2026-12-20",
      assessmentPeriodStart: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
      assessmentPeriodEnd: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
      assessedMonthlyContribution: 963,
      memberRequestedMonthlyContribution: 550
    },
    grounds: ["income_or_liquidity"],
    disputes: [
      {
        id: "disp-closed-biz",
        fieldKey: "declared_earnings",
        valueAsPresented: "35000",
        correctedValue: "20000",
        explanation: "Closed side kiosk of KSh 15,000/month was still counted.",
        reasonMatters: "Reduces monthly contribution from KSh 963 to KSh 550."
      }
    ],
    evidenceChecklist: ["chief_admin_letter"],
    attachmentMetadata: [
      { name: "closure_letter.pdf", size: 42000, type: "application/pdf" }
    ],
    generalExplanation: "Business closed prior to assessment window; requesting human review."
  };

  assert.equal(validateChallengeData(challengePayload).isValid, true);
  const draft = createNormalizedChallengeDraft(
    challengePayload,
    { county: "Nakuru", householdSize: 4, headAge: 38, activeScenario: "Wanjiku" },
    { householdSize: 4, monthlyNetEarnedIncome: 35000, county: "Nakuru" }
  );
  assert.equal(draft.status, "LOCAL_DRAFT");
  assert.equal(draft.isOfficialSubmission, false);

  const sim = getIllustrativeImpactSimulation(draft);
  assert.equal(sim.canSimulate, true);
  assert.equal(sim.prototypeOriginalMonthlyKsh, 963);
  assert.equal(sim.prototypeCorrectedMonthlyKsh, 550);

  const initRec = createInitialReviewRecord(draft.draftReference);
  assert.equal(initRec.currentStatus, DEMO_REVIEW_STATUSES.AWAITING);

  const event = createReviewEvent({
    draftReference: draft.draftReference,
    action: DEMO_REVIEW_ACTIONS.RECORD_RECOMMENDATION,
    previousStatus: initRec.currentStatus,
    data: {
      finding: "Confirmed closure documentation metadata is attached for review.",
      recommendation: "DEMO_RECOMMEND_ADJUSTMENT",
      reason: "Side kiosk closed before the reference period; adjustment recommended."
    }
  });
  assert.equal(event.newStatus, DEMO_REVIEW_STATUSES.RECOMMENDATION_RECORDED);
  assert.ok(event.disclaimer.includes("NOT AN OFFICIAL SHA AUDIT RECORD"));

  const summary = formatUnifiedCaseSummary(draft, { ...initRec, events: [event], currentStatus: event.newStatus }, sim);
  assert.ok(summary.includes("LOCAL DEMONSTRATION CASE SUMMARY — NOT AN OFFICIAL SHA RECORD"));
  assert.ok(summary.includes("963"));
  assert.ok(summary.includes("550"));
});

test("Assessment period & edge cases: zero earned, negative net, partial-year, and fingerprint invalidation", () => {
  const zeroAssess = createZeroEarnedIncomeAssessment(DEFAULT_COMMON_ASSESSMENT_PERIOD);
  assert.equal(zeroAssess.monthlyEarnedNetKsh, 0);
  assert.equal(zeroAssess.canPopulatePrototypeEarnedIncomeBase, true);

  // Negative net income triggers manual review
  const negNet = calculateHouseholdIncome([
    {
      id: "neg-1",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 100000,
      directCostsKsh: 140000,
      monthsObserved: 12
    }
  ]);
  assert.equal(negNet.requiresManualReview, true);
  assert.equal(negNet.canPopulatePrototypeEarnedIncomeBase, false);
  assert.ok(negNet.reviewFlags.some((f) => f.code === "NEGATIVE_REPORTED_NET"));

  // Partial-year source preserves monthly gross/costs/net consistency on receipt
  const partial = calculateHouseholdIncome([
    {
      id: "part-1",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 120000,
      directCostsKsh: 30000,
      monthsObserved: 6
    }
  ]);
  assert.equal(partial.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(partial.calculationStatus, "BLOCKED_SHORT_WINDOW_REVIEW");
  assert.equal(partial.reviewOnlyMonthlyEarnedNetKsh, 15000);
  const partialReceipt = buildReceiptViewModel({
    d: { incomeSources: [] },
    next: {
      adjustedGrossIncome: 180000,
      monthlyContribution: 413,
      incomeAssessmentSnapshot: partial
    }
  });
  assert.equal(partialReceipt.totals.totalGrossMonthlyKsh, 20000);
  assert.equal(partialReceipt.totals.totalExpensesMonthlyKsh, 5000);
  assert.equal(partialReceipt.totals.totalNetMonthlyKsh, 15000);

  // Declaration verification detects policy parameter edits and distinguishes local confirmation from approval
  const rec = createDeclarationVerificationRecord({
    inputs: { monthlyNetEarnedIncome: 20000, incomeSources: [] },
    adminParams: { enableExperimentalPolicyAdjustments: false }
  });
  const editedPolicy = checkDeclarationVerificationStatus(rec, {
    inputs: { monthlyNetEarnedIncome: 20000, incomeSources: [] },
    adminParams: { enableExperimentalPolicyAdjustments: true }
  });
  assert.equal(editedPolicy.status, "INVALIDATED_BY_SUBSEQUENT_EDIT");
});

test("Presentation deck UI checks: DeckControls and SlideOverview reflect 12 main slides + 2 appendices", () => {
  const controlsSrc = fs.readFileSync(path.join(mvpRoot, "src/presentation/DeckControls.jsx"), "utf8");
  const overviewSrc = fs.readFileSync(path.join(mvpRoot, "src/presentation/SlideOverview.jsx"), "utf8");
  const appealSrc = fs.readFileSync(path.join(mvpRoot, "src/AppealPreparationTab.jsx"), "utf8");

  assert.ok(controlsSrc.includes("Statement (12)"));
  assert.ok(controlsSrc.includes("Review (09)"));
  assert.ok(overviewSrc.includes("12 Main Briefing Slides + 2 Appendices"));
  assert.ok(overviewSrc.includes("Slide 09"));
  assert.ok(appealSrc.includes("DEFAULT_COMMON_ASSESSMENT_PERIOD"));
});

test("Financial-flow classifications: custodial, internal transfers, loans, savings, investment returns, remittances, and ambiguous flows", () => {
  // 1. Clean separation: earned business + custodial chama + internal transfer + loan + savings withdrawal
  const cleanResult = calculateHouseholdIncome([
    {
      id: "biz-1",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 270000,
      directCostsKsh: 0,
      monthsObserved: 12
    },
    {
      id: "chama-custodial",
      sourceType: "GROUP_FUNDS",
      label: "Chama secretary trust kitty",
      amountReceivedKsh: 180000,
      monthsObserved: 12
    },
    {
      id: "internal-1",
      sourceType: "INTERNAL_TRANSFER",
      label: "Own bank to M-Pesa transfer",
      amountReceivedKsh: 48000,
      monthsObserved: 12
    },
    {
      id: "loan-1",
      sourceType: "LOAN_PROCEEDS",
      label: "SACCO emergency loan",
      amountReceivedKsh: 60000,
      monthsObserved: 12
    },
    {
      id: "savings-1",
      sourceType: "SAVINGS_MOVEMENT",
      label: "Member own chama savings payout",
      amountReceivedKsh: 36000,
      monthsObserved: 12
    }
  ], undefined, {
    allowDemonstrationDecisions: true,
    demonstrationFlowDecisions: {
      "chama-custodial": {
        flowId: "chama-custodial",
        decisionId: "TEST-SYNTH-CHAMA-CLEAN",
        status: "APPROVED",
        outcome: "CONFIRM_CUSTODIAL",
        reviewerSubject: "synthetic-test-reviewer",
        decidedAt: "2026-12-23T08:00:00.000Z",
        reviewBasis: "Synthetic test fixture",
        mode: "DEMONSTRATION_ONLY"
      }
    }
  });

  assert.equal(cleanResult.canPopulatePrototypeEarnedIncomeBase, true);
  assert.equal(cleanResult.annualisedEarnedNetKsh, 270000);
  assert.equal(cleanResult.monthlyFiduciaryFlowsKsh, 15000);
  assert.equal(cleanResult.monthlyNonEarnedFlowsKsh, 12000);
  assert.equal(cleanResult.monthlyAmbiguousFlowsKsh, 0);

  const byId = Object.fromEntries(cleanResult.lines.map((l) => [l.sourceId, l]));
  assert.equal(byId["chama-custodial"].classificationCode, "CUSTODIAL_FUNDS");
  assert.equal(byId["chama-custodial"].entersEarnedIncomeBase, false);
  assert.equal(byId["internal-1"].classificationCode, "INTERNAL_TRANSFER");
  assert.equal(byId["loan-1"].classificationCode, "LOAN_PROCEEDS");
  assert.equal(byId["savings-1"].classificationCode, "SAVINGS_MOVEMENT");
  assert.ok(cleanResult.flowClassificationBoundaryNote.includes("M-Pesa or bank"));

  // 2. Investment returns & remittances/social assistance require explicit policy decision
  const policyResult = calculateHouseholdIncome([
    {
      id: "biz-2",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 240000,
      monthsObserved: 12
    },
    {
      id: "inv-1",
      sourceType: "INVESTMENT_RETURNS",
      label: "SACCO dividend & chama surplus",
      amountReceivedKsh: 24000,
      monthsObserved: 12
    }
  ]);
  assert.equal(policyResult.requiresPolicyDecision, true);
  assert.equal(policyResult.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(policyResult.calculationStatus, "PROVISIONAL_PENDING_POLICY");
  assert.equal(policyResult.monthlyPolicyReviewResourcesKsh, 2000);
  assert.ok(policyResult.reviewFlags.some((f) => f.code === "TRANSFER_TREATMENT_REQUIRES_POLICY"));

  // 3. Ambiguous / unclassified M-Pesa transfer or unverified chama receipt triggers manual review
  const ambiguousResult = calculateHouseholdIncome([
    {
      id: "biz-3",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 240000,
      monthsObserved: 12
    },
    {
      id: "ambig-1",
      sourceType: "AMBIGUOUS_TRANSFER",
      label: "Unexplained M-Pesa Till inflow",
      amountReceivedKsh: 90000,
      monthsObserved: 12
    },
    {
      id: "chama-unverified",
      sourceType: "GROUP_FUNDS",
      label: "Unverified group M-Pesa receipt",
      amountReceivedKsh: 50000,
      monthsObserved: 12,
      isCustodialVerified: false
    }
  ]);
  assert.equal(ambiguousResult.hasAmbiguousFlows, true);
  assert.equal(ambiguousResult.requiresManualReview, true);
  assert.equal(ambiguousResult.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(ambiguousResult.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(ambiguousResult.monthlyEarnedNetKsh, null);
  assert.ok(ambiguousResult.reviewFlags.some((f) => f.code === "FLOW_CLASSIFICATION_REQUIRES_REVIEW"));
  assert.ok(ambiguousResult.reviewFlags.some((f) => f.code === "REVIEW_DECISION_MISSING"));

  // Fingerprint invalidates if custodial verification changes
  const verRec = createDeclarationVerificationRecord({
    inputs: {
      incomeSources: [{ id: "g1", sourceType: "GROUP_FUNDS", amountReceivedKsh: 50000, isCustodialVerified: true }]
    }
  });
  const verCheck = checkDeclarationVerificationStatus(verRec, {
    inputs: {
      incomeSources: [{ id: "g1", sourceType: "GROUP_FUNDS", amountReceivedKsh: 50000, isCustodialVerified: false }]
    }
  });
  assert.equal(verCheck.status, "INVALIDATED_BY_SUBSEQUENT_EDIT");
});

test("Annual vs monthly contribution rounding: fractional, whole-shilling, and minimum floor cases", () => {
  // Case 1: KSh 270,000/yr -> 2.75% = KSh 7,425 authoritative annual, 618.75 exact monthly, ~619 displayed
  const fracSchedule = calculateCurrentModelContribution(270000);
  assert.equal(fracSchedule.annualContributionAtRate, 7425);
  assert.equal(fracSchedule.authoritativeAnnualContribution, 7425);
  assert.equal(fracSchedule.exactMonthlyEquivalent, 618.75);
  assert.equal(fracSchedule.monthly, 619);
  assert.equal(fracSchedule.isMonthlyEquivalentRounded, true);
  assert.ok(fracSchedule.roundingNote.includes("7,425"));
  assert.ok(fracSchedule.roundingNote.includes("618.75"));

  const fracResults = calculateProposedModel({
    monthlyNetEarnedIncome: 22500, // 270,000 annual
    householdSize: 1,
    county: "Nakuru",
    incomeSources: [
      { id: "src-270", sourceType: "SELF_EMPLOYMENT", amountReceivedKsh: 270000, directCostsKsh: 0, monthsObserved: 12 }
    ]
  });
  const fracReceipt = buildReceiptViewModel({ d: { county: "Nakuru", householdSize: 1, incomeSources: [] }, next: fracResults });
  const fracText = formatV3TextStatement({ d: { county: "Nakuru", householdSize: 1, incomeSources: [] }, next: fracResults }, fracReceipt);
  assert.ok(fracText.includes("CALCULATED ANNUAL REFERENCE (ILLUSTRATIVE): KSh 7,425"));
  assert.ok(fracText.includes("~KSh 619 (exact: KSh 618.75)"));

  // Case 2: KSh 360,000/yr -> exact whole shilling 9,900/yr = 825/mo
  const exactSchedule = calculateCurrentModelContribution(360000);
  assert.equal(exactSchedule.authoritativeAnnualContribution, 9900);
  assert.equal(exactSchedule.exactMonthlyEquivalent, 825);
  assert.equal(exactSchedule.monthly, 825);
  assert.equal(exactSchedule.isMonthlyEquivalentRounded, false);

  // Case 3: KSh 100,000/yr -> 2,750/yr (229.17/mo) -> Reg 18(2) minimum floor KSh 300/mo (3,600/yr equiv)
  const floorSchedule = calculateCurrentModelContribution(100000);
  assert.equal(floorSchedule.annualContributionAtRate, 2750);
  assert.equal(floorSchedule.minimumContributionFloorApplied, true);
  assert.equal(floorSchedule.monthly, 300);
  assert.equal(floorSchedule.authoritativeAnnualContribution, 3600);
  assert.equal(floorSchedule.isMonthlyEquivalentRounded, false);
});

test("Synthetic demonstration uses dynamic previous-12-month period and discloses in-memory boundary", () => {
  const demoDate = new Date("2026-12-15T10:00:00.000Z");
  const { draft, isNew } = createSyntheticMeetingDemonstration([], demoDate);

  assert.equal(isNew, true);
  assert.equal(draft.assessment.receivedDate, "2026-12-15");
  assert.equal(draft.assessment.assessmentPeriodStart, "2025-12-01");
  assert.equal(draft.assessment.assessmentPeriodEnd, "2026-11-30");
  assert.equal(draft.assessment.frozenPeriod.startDate, "2025-12-01");
  assert.equal(draft.assessment.frozenPeriod.endDate, "2026-11-30");
  assert.equal(draft.assessmentInputSnapshot.commonAssessmentPeriod.startDate, "2025-12-01");
  assert.equal(draft.assessmentInputSnapshot.commonAssessmentPeriod.endDate, "2026-11-30");
  assert.ok(draft.syntheticNotice.includes("IN-MEMORY"));

  const officerSrc = fs.readFileSync(path.join(mvpRoot, "src/OfficerReviewTab.jsx"), "utf8");
  const appealSrc = fs.readFileSync(path.join(mvpRoot, "src/AppealPreparationTab.jsx"), "utf8");
  const docSrc = fs.readFileSync(path.join(mvpRoot, "src/presentation/ContributionStatementDocument.jsx"), "utf8");
  assert.ok(officerSrc.includes("browser memory only"));
  assert.ok(appealSrc.includes("browser memory for this session only"));
  assert.ok(docSrc.includes("In-memory browser session only"));
});
