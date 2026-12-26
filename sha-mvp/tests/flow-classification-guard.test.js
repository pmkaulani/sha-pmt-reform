import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  FLOW_GUARD_STATUS,
  FLOW_GUARD_REASON,
  evaluateCustodialFlow,
  evaluateReimbursementFlow,
} from "../src/lib/flow-classification-guard.js";
import { calculateHouseholdIncome, DEFAULT_COMMON_ASSESSMENT_PERIOD } from "../src/lib/household-income.js";
import { createAuditRecord, calculateProposedModel } from "../src/lib/AlgorithmSimulation.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";
import { buildReceiptViewModel } from "../src/presentation/receipt-view-model.js";
import { formatV3TextStatement } from "../src/presentation/v3-statement-formatter.js";
import {
  buildDeclarationVerificationPayload,
  createDeclarationVerificationRecord,
  checkDeclarationVerificationStatus,
  fingerprintDeclaration,
} from "../src/lib/declaration-verification.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mvpRoot = path.resolve(__dirname, "..");

const makeDemoDecision = (flowId, outcome, overrides = {}) => ({
  flowId,
  decisionId: `TEST-DECISION-${flowId}`,
  status: "APPROVED",
  outcome,
  reviewerSubject: "test-demo-reviewer-001",
  decidedAt: "2026-12-23T08:00:00.000Z",
  reviewBasis: "DOCUMENTARY_EVIDENCE_AND_MEMBER_EXPLANATION",
  mode: "DEMONSTRATION_ONLY",
  ...overrides,
});

test("member cannot verify custodial funds using a boolean flag", () => {
  const flow = {
    id: "FLOW-001",
    type: "GROUP_FUNDS",
    isCustodialVerified: true,
    chamaSubType: "GROUP_SAVINGS",
  };

  const result = evaluateCustodialFlow(flow, null);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.requiresFlowReview, true);
  assert.equal(result.entersEarnedIncomeBase, false);
  assert.equal(result.authoritative, false);
  assert.equal(result.memberClaimIgnored, true);
  assert.equal(result.reason, FLOW_GUARD_REASON.CUSTODIAL_UNCONFIRMED);
});

test("custodial funds remain pending when verification is absent", () => {
  const flow = {
    id: "FLOW-002",
    type: "GROUP_FUNDS",
    chamaSubType: "GROUP_SAVINGS",
  };

  const result = evaluateCustodialFlow(flow);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.authoritative, false);
  assert.equal(result.reason, "REVIEW_DECISION_MISSING");
});

test("a separately supplied demonstration custodial decision is labelled non-authoritative", () => {
  const flow = {
    id: "FLOW-003",
    type: "GROUP_FUNDS",
    isCustodialVerified: false,
    chamaSubType: "GROUP_SAVINGS",
  };

  const result = evaluateCustodialFlow(
    flow,
    makeDemoDecision("FLOW-003", "CONFIRM_CUSTODIAL")
  );

  assert.equal(result.status, FLOW_GUARD_STATUS.DEMONSTRATION_ONLY);
  assert.equal(result.status, "DEMONSTRATION_REVIEW_ONLY");
  assert.equal(result.entersEarnedIncomeBase, false);
  assert.equal(result.authoritative, false);
  assert.equal(result.verificationProvenance, "DEMONSTRATION_ONLY");
  assert.equal(result.demonstrationReviewerLabel, "test-demo-reviewer-001");
  assert.match(result.warning, /Synthetic demonstration decision only/i);
  assert.equal(
    result.earnedBaseTreatment,
    "EXCLUDE_DEMONSTRATION_CUSTODIAL_FUNDS"
  );
});

test("a review object with no mode is rejected", () => {
  const flow = {
    id: "FLOW-NOMODE",
    type: "GROUP_FUNDS",
  };
  const decisionWithoutMode = makeDemoDecision("FLOW-NOMODE", "CONFIRM_CUSTODIAL");
  delete decisionWithoutMode.mode;

  const result = evaluateCustodialFlow(flow, decisionWithoutMode);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.requiresFlowReview, true);
  assert.equal(result.authoritative, false);
  assert.equal(result.reason, FLOW_GUARD_REASON.MISSING_DEMO_MODE);
});

test("a review object with AUTHORISED_REVIEW_RECORD as its mode is rejected", () => {
  const flow = {
    id: "FLOW-SPOOFMODE",
    type: "REIMBURSEMENT",
  };
  const spoofedModeDecision = makeDemoDecision(
    "FLOW-SPOOFMODE",
    "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT",
    {
      mode: "AUTHORISED_REVIEW_RECORD",
      authority: "AUTHENTICATED_REVIEW_SERVICE",
    }
  );

  const result = evaluateReimbursementFlow(flow, spoofedModeDecision);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.requiresFlowReview, true);
  assert.equal(result.authoritative, false);
  assert.equal(result.reason, FLOW_GUARD_REASON.MISSING_DEMO_MODE);
});

test("a review decision belonging to another flow is rejected", () => {
  const flow = {
    id: "FLOW-004",
    type: "GROUP_FUNDS",
  };

  const result = evaluateCustodialFlow(
    flow,
    makeDemoDecision("FLOW-999", "CONFIRM_CUSTODIAL")
  );

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.reason, "REVIEW_DECISION_FLOW_MISMATCH");
});

test("member cannot exclude a reimbursement using isPersonalReimbursement", () => {
  const flow = {
    id: "FLOW-005",
    type: "REIMBURSEMENT",
    isPersonalReimbursement: true,
  };

  const result = evaluateReimbursementFlow(flow, null);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.memberClaimIgnored, true);
  assert.equal(result.entersEarnedIncomeBase, false);
  assert.equal(result.authoritative, false);
  assert.equal(result.reason, FLOW_GUARD_REASON.REIMBURSEMENT_UNCONFIRMED);
});

test("demonstration personal reimbursement is excluded non-authoritatively", () => {
  const flow = {
    id: "FLOW-006",
    type: "REIMBURSEMENT",
    isPersonalReimbursement: false,
  };

  const result = evaluateReimbursementFlow(
    flow,
    makeDemoDecision(
      "FLOW-006",
      "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT"
    )
  );

  assert.equal(result.status, FLOW_GUARD_STATUS.DEMONSTRATION_ONLY);
  assert.equal(result.verificationProvenance, "DEMONSTRATION_ONLY");
  assert.equal(result.authoritative, false);
  assert.equal(result.entersEarnedIncomeBase, false);
  assert.equal(
    result.earnedBaseTreatment,
    "EXCLUDE_DEMONSTRATION_PERSONAL_REIMBURSEMENT"
  );
});

test("business reimbursement requires expense reconciliation", () => {
  const flow = {
    id: "FLOW-007",
    type: "REIMBURSEMENT",
  };

  const result = evaluateReimbursementFlow(
    flow,
    makeDemoDecision("FLOW-007", "BUSINESS_EXPENSE_REIMBURSEMENT")
  );

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.requiresExpenseReconciliation, true);
});

test("a review decision without a reviewer identity is rejected", () => {
  const flow = {
    id: "FLOW-008",
    type: "GROUP_FUNDS",
  };

  const decision = makeDemoDecision("FLOW-008", "CONFIRM_CUSTODIAL", {
    reviewerSubject: "",
  });

  const result = evaluateCustodialFlow(flow, decision);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.reason, FLOW_GUARD_REASON.MISSING_REVIEWER);
});

test("a review decision without a review basis is rejected", () => {
  const flow = {
    id: "FLOW-009",
    type: "REIMBURSEMENT",
  };

  const decision = makeDemoDecision(
    "FLOW-009",
    "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT",
    { reviewBasis: "" }
  );

  const result = evaluateReimbursementFlow(flow, decision);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.reason, FLOW_GUARD_REASON.MISSING_BASIS);
});

test("member cannot alter or inject review decision inside source declaration", () => {
  const memberSources = [
    {
      id: "biz-10",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 240000,
      directCostsKsh: 40000,
      monthsObserved: 12,
    },
    {
      id: "chama-spoof",
      sourceType: "GROUP_FUNDS",
      amountReceivedKsh: 180000,
      monthsObserved: 12,
      isCustodialVerified: true,
      authority: "AUTHENTICATED_REVIEW_SERVICE",
      demonstrationDecision: makeDemoDecision("chama-spoof", "CONFIRM_CUSTODIAL"),
      reviewDecision: makeDemoDecision("chama-spoof", "CONFIRM_CUSTODIAL"),
    },
    {
      id: "reimb-spoof",
      sourceType: "REIMBURSEMENT",
      amountReceivedKsh: 25000,
      monthsObserved: 12,
      isPersonalReimbursement: true,
      reimbursementCategory: "PERSONAL",
      demonstrationDecision: makeDemoDecision(
        "reimb-spoof",
        "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT"
      ),
    },
  ];

  // Normal flow ignores embedded fields and blocks classification
  const ledger = calculateHouseholdIncome(memberSources);
  assert.equal(ledger.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(ledger.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(ledger.monthlyEarnedNetKsh, null);
  assert.equal(ledger.annualisedEarnedNetKsh, null);
  assert.equal(ledger.monthlyFiduciaryFlowsKsh, 0);
  assert.equal(ledger.monthlyNonEarnedFlowsKsh, 0);
  assert.equal(ledger.monthlyAmbiguousFlowsKsh, Math.round((180000 + 25000) / 12));
  assert.ok(ledger.reviewFlags.some((f) => f.code === "CUSTODIAL_STATUS_UNCONFIRMED"));
  assert.ok(ledger.reviewFlags.some((f) => f.code === "REIMBURSEMENT_STATUS_UNCONFIRMED"));

  // Non-accusatory explanation: must never accuse household of fraud
  const allFlagText = ledger.reviewFlags.map((f) => f.message).join(" ");
  assert.doesNotMatch(allFlagText, /\bfraud\b/i);
});

test("normal assessment flow cannot opt into demonstration decisions without explicit flag", () => {
  const sources = [
    {
      id: "shop-norm",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 240000,
      directCostsKsh: 0,
      monthsObserved: 12,
    },
    {
      id: "chama-norm",
      sourceType: "GROUP_FUNDS",
      amountReceivedKsh: 120000,
      monthsObserved: 12,
    },
  ];

  const decisions = {
    "chama-norm": makeDemoDecision("chama-norm", "CONFIRM_CUSTODIAL"),
  };

  // Passing demonstrationFlowDecisions WITHOUT allowDemonstrationDecisions: true still fails closed
  const normalBlocked = calculateHouseholdIncome(sources, undefined, {
    demonstrationFlowDecisions: decisions,
  });
  assert.equal(normalBlocked.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(normalBlocked.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(normalBlocked.monthlyEarnedNetKsh, null);
  assert.ok(normalBlocked.reviewFlags.some((f) => f.code === "REVIEW_DECISION_MISSING"));

  // Passing old trustedFlowDecisions property even with allowDemonstrationDecisions: true is NOT accepted
  const legacyBlocked = calculateHouseholdIncome(sources, undefined, {
    allowDemonstrationDecisions: true,
    trustedFlowDecisions: decisions,
  });
  assert.equal(legacyBlocked.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(legacyBlocked.monthlyEarnedNetKsh, null);
});

test("inputs.trustedFlowDecisions does not enter declaration verification snapshot and opt-in demo fixture separates claim vs review", () => {
  const sources = [
    {
      id: "shop-e2e",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 300000,
      directCostsKsh: 60000,
      monthsObserved: 12,
    },
    {
      id: "chama-e2e",
      sourceType: "GROUP_FUNDS",
      amountReceivedKsh: 120000,
      monthsObserved: 12,
      isCustodialVerified: true,
      chamaSubType: "GROUP_SAVINGS",
    },
    {
      id: "reimb-fp",
      sourceType: "REIMBURSEMENT",
      amountReceivedKsh: 15000,
      monthsObserved: 12,
      isPersonalReimbursement: false,
      reimbursementCategory: "BUSINESS",
      targetSourceId: "shop-e2e",
      linkedExpenseIds: ["exp-1"],
    },
  ];

  // Attempt to smuggle review decisions inside member inputs
  const inputsWithSmuggledDecisions = {
    incomeSources: sources,
    trustedFlowDecisions: {
      "chama-e2e": makeDemoDecision("chama-e2e", "CONFIRM_CUSTODIAL"),
    },
    demonstrationFlowDecisions: {
      "chama-e2e": makeDemoDecision("chama-e2e", "CONFIRM_CUSTODIAL"),
    },
  };

  const payloadWithoutExplicitArg = buildDeclarationVerificationPayload({
    inputs: inputsWithSmuggledDecisions,
  });
  assert.equal(payloadWithoutExplicitArg.reviewDecisions.decisions.length, 0);
  assert.equal(payloadWithoutExplicitArg.reviewDecisions.outcomes.length, 0);

  // Explicitly enabled synthetic test fixture executes reviewed path cleanly
  const decisions = {
    "chama-e2e": makeDemoDecision("chama-e2e", "CONFIRM_CUSTODIAL"),
    "reimb-fp": makeDemoDecision(
      "reimb-fp",
      "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT"
    ),
  };
  const clearedLedger = calculateHouseholdIncome(sources, undefined, {
    allowDemonstrationDecisions: true,
    demonstrationFlowDecisions: decisions,
  });
  assert.equal(clearedLedger.calculationStatus, "CALCULATED_STANDARD");
  assert.equal(clearedLedger.canPopulatePrototypeEarnedIncomeBase, true);
  assert.equal(clearedLedger.monthlyEarnedNetKsh, 20000);
  assert.equal(clearedLedger.monthlyFiduciaryFlowsKsh, 10000);
  assert.equal(clearedLedger.monthlyAmbiguousFlowsKsh, 0);

  const chamaLine = clearedLedger.lines.find((l) => l.sourceId === "chama-e2e");
  assert.equal(chamaLine.flowReviewStatus, "DEMONSTRATION_REVIEW_ONLY");
  assert.equal(chamaLine.verificationProvenance, "DEMONSTRATION_ONLY");
  assert.equal(chamaLine.authoritative, false);
  assert.match(chamaLine.treatmentExplanation, /Synthetic demonstration/i);

  const baseFp = fingerprintDeclaration(
    buildDeclarationVerificationPayload({
      inputs: { incomeSources: sources },
      demonstrationFlowDecisions: decisions,
      calculationResult: clearedLedger,
    })
  );

  // Changing claim metadata changes fingerprint
  const editedSubType = JSON.parse(JSON.stringify(sources));
  editedSubType[1].chamaSubType = "WELFARE_KITTY";
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: editedSubType },
        demonstrationFlowDecisions: decisions,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );

  const editedLinkedExp = JSON.parse(JSON.stringify(sources));
  editedLinkedExp[2].linkedExpenseIds = ["exp-1", "exp-2"];
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: editedLinkedExp },
        demonstrationFlowDecisions: decisions,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );

  // Changing explicit demonstration decision changes fingerprint separately
  const editedDecisionId = {
    ...decisions,
    "chama-e2e": { ...decisions["chama-e2e"], decisionId: "TEST-DECISION-REV2" },
  };
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: sources },
        demonstrationFlowDecisions: editedDecisionId,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );
});

test("createAuditRecord captures calculationResult outcomes in declaration fingerprint and detects outcome changes", () => {
  const sources = [
    {
      id: "biz-aud",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 300000,
      directCostsKsh: 60000,
      monthsObserved: 12,
    },
    {
      id: "chama-aud",
      sourceType: "GROUP_FUNDS",
      amountReceivedKsh: 100000,
      monthsObserved: 12,
    },
  ];

  const blockedLedger = calculateHouseholdIncome(sources, DEFAULT_COMMON_ASSESSMENT_PERIOD);
  const demoClearedLedger = calculateHouseholdIncome(sources, DEFAULT_COMMON_ASSESSMENT_PERIOD, {
    allowDemonstrationDecisions: true,
    demonstrationFlowDecisions: {
      "chama-aud": makeDemoDecision("chama-aud", "CONFIRM_CUSTODIAL"),
    },
  });

  const baseInputs = {
    county: "Nakuru",
    householdSize: 3,
    headAge: 38,
    headGender: "FEMALE",
    assets: [],
    vehicles: [],
    landParcels: [],
    rentalProperties: [],
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    incomeSources: sources,
    incomeAssessmentSnapshot: blockedLedger,
    monthlyNetEarnedIncome: 20000,
  };

  const versions = calculateProposedModelVersions(baseInputs);
  const auditA = createAuditRecord(
    baseInputs,
    versions.declaredIncome.result,
    versions.declaredIncome.result,
    { fraudFlags: [] },
    "SYSTEM",
    versions,
    { enableExperimentalPolicyAdjustments: false }
  );

  // Outcomes from calculationResultSnapshot must be captured in declarationVerification
  assert.equal(auditA.declarationVerification.snapshot.reviewDecisions.outcomes.length, 1);
  assert.equal(
    auditA.declarationVerification.snapshot.reviewDecisions.outcomes[0].flowReviewStatus,
    "BLOCKED_MANUAL_REVIEW"
  );
  assert.equal(
    auditA.declarationVerification.snapshot.reviewDecisions.outcomes[0].classificationCode,
    "CUSTODIAL_FUNDS"
  );

  // Unchanged declaration + calculation snapshot matches
  const unchangedStatus = checkDeclarationVerificationStatus(auditA.declarationVerification, {
    inputs: baseInputs,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    adminParams: { enableExperimentalPolicyAdjustments: false },
    calculationResult: blockedLedger,
    modelVersion: versions.declaredIncome.id,
    calculationVersion: blockedLedger.calculationVersion,
  });
  assert.equal(unchangedStatus.isMatch, true);
  assert.equal(unchangedStatus.status, "MATCHES_CONFIRMED_DECLARATION");

  // Changing flow-review status from BLOCKED_MANUAL_REVIEW -> DEMONSTRATION_REVIEW_ONLY invalidates fingerprint
  const alteredStatusStatus = checkDeclarationVerificationStatus(auditA.declarationVerification, {
    inputs: baseInputs,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    adminParams: { enableExperimentalPolicyAdjustments: false },
    calculationResult: demoClearedLedger,
    modelVersion: versions.declaredIncome.id,
    calculationVersion: demoClearedLedger.calculationVersion,
  });
  assert.equal(alteredStatusStatus.isMatch, false);
  assert.equal(alteredStatusStatus.status, "INVALIDATED_BY_SUBSEQUENT_EDIT");

  // Changing classificationCode inside outcome invalidates fingerprint
  const alteredClassLedger = JSON.parse(JSON.stringify(blockedLedger));
  alteredClassLedger.lines[1].classificationCode = "AMBIGUOUS_FLOW";
  const alteredClassStatus = checkDeclarationVerificationStatus(auditA.declarationVerification, {
    inputs: baseInputs,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    adminParams: { enableExperimentalPolicyAdjustments: false },
    calculationResult: alteredClassLedger,
    modelVersion: versions.declaredIncome.id,
    calculationVersion: alteredClassLedger.calculationVersion,
  });
  assert.equal(alteredClassStatus.isMatch, false);
});

test("Slide 08 verification symmetry: PresentationV3 passes identical liveIncomeSnapshot & versions after liveIncomeSnapshot is defined", () => {
  const presentationSrc = fs.readFileSync(
    path.join(mvpRoot, "src/presentation/PresentationV3.jsx"),
    "utf8"
  );

  // 1. liveIncomeSnapshot must be defined BEFORE verificationStatus
  const liveSnapshotIdx = presentationSrc.indexOf("const liveIncomeSnapshot = useMemo");
  const verStatusIdx = presentationSrc.indexOf("const verificationStatus = useMemo");
  assert.ok(liveSnapshotIdx > 0 && verStatusIdx > liveSnapshotIdx);

  // 2. Both checkDeclarationVerificationStatus and createDeclarationVerificationRecord pass calculationResult: liveIncomeSnapshot
  assert.ok(
    presentationSrc.includes("calculationResult: liveIncomeSnapshot"),
    "Slide 08 must pass liveIncomeSnapshot as calculationResult"
  );
  assert.doesNotMatch(
    presentationSrc,
    /allowDemonstrationDecisions|demonstrationFlowDecisions/,
    "Normal PresentationV3 workflow must never enable or pass demonstrationFlowDecisions"
  );

  // 3. Functional check: confirming and re-checking identical liveIncomeSnapshot matches, while altered liveIncomeSnapshot invalidates
  const sources = [
    { id: "s1", sourceType: "SELF_EMPLOYMENT", amountReceivedKsh: 240000, monthsObserved: 12 },
    { id: "g1", sourceType: "GROUP_FUNDS", amountReceivedKsh: 60000, monthsObserved: 12 },
  ];
  const snap1 = calculateHouseholdIncome(sources, DEFAULT_COMMON_ASSESSMENT_PERIOD);
  const confirmed = createDeclarationVerificationRecord({
    inputs: { incomeSources: sources },
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    adminParams: {},
    calculationResult: snap1,
    modelVersion: "declared-income-agi-v1.1",
    calculationVersion: snap1.calculationVersion,
  });

  const recheckSame = checkDeclarationVerificationStatus(confirmed, {
    inputs: { incomeSources: sources },
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    adminParams: {},
    calculationResult: snap1,
    modelVersion: "declared-income-agi-v1.1",
    calculationVersion: snap1.calculationVersion,
  });
  assert.equal(recheckSame.isMatch, true);

  const snap2 = JSON.parse(JSON.stringify(snap1));
  snap2.lines[1].flowReviewStatus = "DEMONSTRATION_REVIEW_ONLY";
  const recheckAltered = checkDeclarationVerificationStatus(confirmed, {
    inputs: { incomeSources: sources },
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    adminParams: {},
    calculationResult: snap2,
    modelVersion: "declared-income-agi-v1.1",
    calculationVersion: snap2.calculationVersion,
  });
  assert.equal(recheckAltered.isMatch, false);
  assert.equal(recheckAltered.status, "INVALIDATED_BY_SUBSEQUENT_EDIT");
});

test("Blocked assessment receipt guard prevents reviewOnlyMonthlyEarnedNetKsh from producing contribution figures", () => {
  const blockedSources = [
    {
      id: "shop-blk",
      sourceType: "SELF_EMPLOYMENT",
      label: "Retail kiosk",
      amountReceivedKsh: 270000,
      directCostsKsh: 0,
      monthsObserved: 12,
    },
    {
      id: "chama-blk",
      sourceType: "GROUP_FUNDS",
      label: "Chama kitty",
      amountReceivedKsh: 60000,
      monthsObserved: 12,
      isCustodialVerified: true,
    },
  ];
  const blockedSnapshot = calculateHouseholdIncome(blockedSources, DEFAULT_COMMON_ASSESSMENT_PERIOD);
  assert.equal(blockedSnapshot.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(blockedSnapshot.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(blockedSnapshot.monthlyEarnedNetKsh, null);
  assert.equal(blockedSnapshot.reviewOnlyMonthlyEarnedNetKsh, 22500);

  // Even if an upstream caller accidentally populated numeric amounts in next/d alongside a blocked snapshot:
  const blockedResults = {
    d: {
      householdHead: "Test Blocked Household",
      county: "Nakuru",
      householdSize: 4,
      monthlyNetEarnedIncome: blockedSnapshot.reviewOnlyMonthlyEarnedNetKsh,
      incomeSources: blockedSources,
      commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    },
    next: {
      modelVersion: "declared-income-agi-v1.1",
      estimatedAnnualIncome: 270000,
      adjustedGrossIncome: 270000,
      monthlyContribution: 619,
      minimumContributionFloorApplied: true,
      incomeAssessmentSnapshot: blockedSnapshot,
    },
  };

  const blockedReceipt = buildReceiptViewModel(blockedResults);
  assert.equal(blockedReceipt.isAssessmentBlocked, true);
  assert.equal(blockedReceipt.assessmentStatusTitle, "ASSESSMENT PENDING CLASSIFICATION REVIEW");
  assert.match(
    blockedReceipt.assessmentPendingMessage,
    /No final contribution amount has been calculated because one or more income classifications require review/i
  );

  // Final numeric base, AGI, and contribution values must all be null (never 0, 300, 22500, 270000, or 619)
  assert.equal(blockedReceipt.monthlyNetIncomeKsh, null);
  assert.equal(blockedReceipt.annualIncomeBaseKsh, null);
  assert.equal(blockedReceipt.adjustedGrossIncomeKsh, null);
  assert.equal(blockedReceipt.reconciliation.annualNetEarnedBase, null);
  assert.equal(blockedReceipt.reconciliation.adjustedGrossIncomeKsh, null);
  assert.equal(blockedReceipt.contribution.annualContributionAtRate, null);
  assert.equal(blockedReceipt.contribution.authoritativeAnnualContribution, null);
  assert.equal(blockedReceipt.contribution.finalMonthlyEquivalent, null);
  assert.equal(blockedReceipt.contribution.illustrativeAnnualEquivalent, null);
  assert.equal(blockedReceipt.contribution.minimumContributionFloorApplied, false);

  // Review flags and source declarations remain intact for transparency
  assert.ok(blockedReceipt.reviewFlags.length > 0);
  assert.equal(blockedReceipt.incomeLines.length, 1);
  assert.equal(blockedReceipt.otherLines.length, 1);

  const blockedText = formatV3TextStatement(blockedResults, blockedReceipt);
  assert.ok(blockedText.includes("ASSESSMENT PENDING CLASSIFICATION REVIEW"));
  assert.ok(
    blockedText.includes(
      "No final contribution amount has been calculated because one or more income classifications require review."
    )
  );
  assert.doesNotMatch(blockedText, /FINAL ADJUSTED GROSS INCOME \(AGI\):\s+KSh 0/);
  assert.doesNotMatch(blockedText, /AUTHORITATIVE ANNUAL CONTRIBUTION:/);
  assert.doesNotMatch(blockedText, /Calculated monthly contribution:\s+KSh (0|300|619)/);

  // Contrast: cleared CALCULATED_STANDARD assessment computes normal contribution unchanged
  const clearedInputs = {
    householdHead: "Cleared Household",
    county: "Nakuru",
    householdSize: 4,
    headAge: 36,
    headGender: "F",
    assets: [],
    vehicles: [],
    landParcels: [],
    rentalProperties: [],
    monthlyNetEarnedIncome: 22500,
    incomeSources: [blockedSources[0]],
    incomeAssessmentSnapshot: calculateHouseholdIncome([blockedSources[0]], DEFAULT_COMMON_ASSESSMENT_PERIOD),
  };
  const clearedNext = calculateProposedModel(clearedInputs);
  const clearedReceipt = buildReceiptViewModel({ d: clearedInputs, next: { ...clearedNext, incomeAssessmentSnapshot: clearedInputs.incomeAssessmentSnapshot } });
  assert.equal(clearedReceipt.isAssessmentBlocked, false);
  assert.equal(clearedReceipt.monthlyNetIncomeKsh, 22500);
  assert.equal(clearedReceipt.annualIncomeBaseKsh, 270000);
  assert.equal(clearedReceipt.adjustedGrossIncomeKsh, 270000);
  assert.equal(clearedReceipt.contribution.authoritativeAnnualContribution, 7425);
  assert.equal(clearedReceipt.contribution.finalMonthlyEquivalent, 619);
});
