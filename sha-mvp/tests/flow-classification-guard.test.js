import test from "node:test";
import assert from "node:assert/strict";

import {
  FLOW_GUARD_STATUS,
  FLOW_GUARD_REASON,
  evaluateCustodialFlow,
  evaluateReimbursementFlow,
} from "../src/lib/flow-classification-guard.js";
import { calculateHouseholdIncome } from "../src/lib/household-income.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";
import {
  buildDeclarationVerificationPayload,
  fingerprintDeclaration,
} from "../src/lib/declaration-verification.js";

const makeDecision = (flowId, outcome) => ({
  flowId,
  decisionId: `TEST-DECISION-${flowId}`,
  status: "APPROVED",
  outcome,
  reviewerSubject: "test-reviewer-001",
  decidedAt: "2026-12-23T08:00:00.000Z",
  reviewBasis: "DOCUMENTARY_EVIDENCE_AND_MEMBER_EXPLANATION",
  mode: "DEMONSTRATION_ONLY",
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
  assert.equal(result.reason, "REVIEW_DECISION_MISSING");
});

test("a separately supplied custodial review decision is recognised", () => {
  const flow = {
    id: "FLOW-003",
    type: "GROUP_FUNDS",
    isCustodialVerified: false,
    chamaSubType: "GROUP_SAVINGS",
  };

  const result = evaluateCustodialFlow(
    flow,
    makeDecision("FLOW-003", "CONFIRM_CUSTODIAL")
  );

  assert.equal(result.status, FLOW_GUARD_STATUS.APPROVED);
  assert.equal(result.entersEarnedIncomeBase, false);
  assert.equal(
    result.earnedBaseTreatment,
    "EXCLUDE_VERIFIED_CUSTODIAL_FUNDS"
  );
  assert.equal(result.verificationProvenance, "DEMONSTRATION_ONLY");
});

test("a review decision belonging to another flow is rejected", () => {
  const flow = {
    id: "FLOW-004",
    type: "GROUP_FUNDS",
  };

  const result = evaluateCustodialFlow(
    flow,
    makeDecision("FLOW-999", "CONFIRM_CUSTODIAL")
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
  assert.equal(result.reason, FLOW_GUARD_REASON.REIMBURSEMENT_UNCONFIRMED);
});

test("reviewed personal reimbursement is excluded from earned income", () => {
  const flow = {
    id: "FLOW-006",
    type: "REIMBURSEMENT",
    isPersonalReimbursement: false,
  };

  const result = evaluateReimbursementFlow(
    flow,
    makeDecision(
      "FLOW-006",
      "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT"
    )
  );

  assert.equal(result.status, FLOW_GUARD_STATUS.APPROVED);
  assert.equal(result.entersEarnedIncomeBase, false);
});

test("business reimbursement requires expense reconciliation", () => {
  const flow = {
    id: "FLOW-007",
    type: "REIMBURSEMENT",
  };

  const result = evaluateReimbursementFlow(
    flow,
    makeDecision("FLOW-007", "BUSINESS_EXPENSE_REIMBURSEMENT")
  );

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.requiresExpenseReconciliation, true);
});

test("a review decision without a reviewer identity is rejected", () => {
  const flow = {
    id: "FLOW-008",
    type: "GROUP_FUNDS",
  };

  const decision = {
    ...makeDecision("FLOW-008", "CONFIRM_CUSTODIAL"),
    reviewerSubject: "",
  };

  const result = evaluateCustodialFlow(flow, decision);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.reason, "REVIEWER_IDENTITY_MISSING");
});

test("a review decision without a review basis is rejected", () => {
  const flow = {
    id: "FLOW-009",
    type: "REIMBURSEMENT",
  };

  const decision = {
    ...makeDecision(
      "FLOW-009",
      "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT"
    ),
    reviewBasis: "",
  };

  const result = evaluateReimbursementFlow(flow, decision);

  assert.equal(result.status, FLOW_GUARD_STATUS.PENDING);
  assert.equal(result.reason, "REVIEW_BASIS_MISSING");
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
      trustedDecision: makeDecision("chama-spoof", "CONFIRM_CUSTODIAL"),
      reviewDecision: makeDecision("chama-spoof", "CONFIRM_CUSTODIAL"),
    },
    {
      id: "reimb-spoof",
      sourceType: "REIMBURSEMENT",
      amountReceivedKsh: 25000,
      monthsObserved: 12,
      isPersonalReimbursement: true,
      reimbursementCategory: "PERSONAL",
      trustedDecision: makeDecision(
        "reimb-spoof",
        "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT"
      ),
    },
  ];

  // No separate options.trustedFlowDecisions supplied -> spoofed embedded fields are ignored
  const ledger = calculateHouseholdIncome(memberSources);
  assert.equal(ledger.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(ledger.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(ledger.monthlyEarnedNetKsh, null);
  assert.equal(ledger.annualisedEarnedNetKsh, null);
  assert.equal(ledger.monthlyFiduciaryFlowsKsh, 0);
  assert.equal(ledger.monthlyNonEarnedFlowsKsh, 0);
  // Monthly ambiguous flows hold both unverified receipts without double-counting: (180k + 25k) / 12
  assert.equal(ledger.monthlyAmbiguousFlowsKsh, Math.round((180000 + 25000) / 12));
  assert.ok(ledger.reviewFlags.some((f) => f.code === "CUSTODIAL_STATUS_UNCONFIRMED"));
  assert.ok(ledger.reviewFlags.some((f) => f.code === "REIMBURSEMENT_STATUS_UNCONFIRMED"));

  // Non-accusatory explanation: must never accuse household of fraud
  const allFlagText = ledger.reviewFlags.map((f) => f.message).join(" ");
  assert.doesNotMatch(allFlagText, /\bfraud\b/i);
});

test("end-to-end: unresolved flow classification blocks final earned-income result and fingerprint separates claim vs review", () => {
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
  ];

  // 1. Unreviewed -> blocked
  const blockedLedger = calculateHouseholdIncome(sources);
  assert.equal(blockedLedger.calculationStatus, "BLOCKED_MANUAL_REVIEW");
  assert.equal(blockedLedger.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(blockedLedger.monthlyEarnedNetKsh, null);
  assert.equal(blockedLedger.reviewOnlyMonthlyEarnedNetKsh, 20000);

  // Even if someone passes reviewOnlyMonthlyEarnedNetKsh, engine preserves review-only block in snapshot
  const modelRes = calculateProposedModelVersions({
    county: "Nakuru",
    householdSize: 3,
    headGender: "FEMALE",
    headAge: 35,
    assets: [],
    vehicles: [],
    landParcels: [],
    rentalProperties: [],
    monthlyNetEarnedIncome: blockedLedger.reviewOnlyMonthlyEarnedNetKsh,
    incomeSources: sources,
    incomeAssessmentSnapshot: blockedLedger,
  });
  assert.equal(modelRes.declaredIncome.result.incomeAssessmentSnapshot?.calculationStatus, undefined);
  assert.equal(blockedLedger.canPopulatePrototypeEarnedIncomeBase, false);

  // 2. Separately supplied valid decision unlocks custodial exclusion cleanly
  const decisions = {
    "chama-e2e": makeDecision("chama-e2e", "CONFIRM_CUSTODIAL"),
  };
  const clearedLedger = calculateHouseholdIncome(sources, undefined, {
    trustedFlowDecisions: decisions,
  });
  assert.equal(clearedLedger.calculationStatus, "CALCULATED_STANDARD");
  assert.equal(clearedLedger.canPopulatePrototypeEarnedIncomeBase, true);
  assert.equal(clearedLedger.monthlyEarnedNetKsh, 20000);
  assert.equal(clearedLedger.monthlyFiduciaryFlowsKsh, 10000);
  assert.equal(clearedLedger.monthlyAmbiguousFlowsKsh, 0);

  // 3. Declaration fingerprint captures claim changes & separate review decision changes
  const reimbSource = {
    id: "reimb-fp",
    sourceType: "REIMBURSEMENT",
    amountReceivedKsh: 15000,
    monthsObserved: 12,
    isPersonalReimbursement: false,
    reimbursementCategory: "BUSINESS",
    targetSourceId: "shop-e2e",
    linkedExpenseIds: ["exp-1"],
  };
  const sourcesWithReimb = [...sources, reimbSource];
  const baseFp = fingerprintDeclaration(
    buildDeclarationVerificationPayload({
      inputs: { incomeSources: sourcesWithReimb },
      trustedFlowDecisions: decisions,
      calculationResult: clearedLedger,
    })
  );

  // Changing chamaSubType changes fingerprint
  const editedSubType = JSON.parse(JSON.stringify(sourcesWithReimb));
  editedSubType[1].chamaSubType = "WELFARE_KITTY";
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: editedSubType },
        trustedFlowDecisions: decisions,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );

  // Changing isCustodialVerified changes fingerprint
  const editedCustodialClaim = JSON.parse(JSON.stringify(sourcesWithReimb));
  editedCustodialClaim[1].isCustodialVerified = false;
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: editedCustodialClaim },
        trustedFlowDecisions: decisions,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );

  // Changing isPersonalReimbursement, reimbursementCategory, and linkedExpenseIds changes fingerprint
  const editedReimbClaim = JSON.parse(JSON.stringify(sourcesWithReimb));
  editedReimbClaim[2].isPersonalReimbursement = true;
  editedReimbClaim[2].reimbursementCategory = "PERSONAL";
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: editedReimbClaim },
        trustedFlowDecisions: decisions,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );

  const editedLinkedExp = JSON.parse(JSON.stringify(sourcesWithReimb));
  editedLinkedExp[2].linkedExpenseIds = ["exp-1", "exp-2"];
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: editedLinkedExp },
        trustedFlowDecisions: decisions,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );

  // Changing review decisionId, status, or outcome changes fingerprint separately
  const editedDecisionId = {
    "chama-e2e": { ...decisions["chama-e2e"], decisionId: "TEST-DECISION-REV2" },
  };
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: sourcesWithReimb },
        trustedFlowDecisions: editedDecisionId,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );

  const editedDecisionStatus = {
    "chama-e2e": { ...decisions["chama-e2e"], status: "REVOKED" },
  };
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: sourcesWithReimb },
        trustedFlowDecisions: editedDecisionStatus,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );

  const editedDecisionOutcome = {
    "chama-e2e": { ...decisions["chama-e2e"], outcome: "REJECT_CUSTODIAL" },
  };
  assert.notEqual(
    fingerprintDeclaration(
      buildDeclarationVerificationPayload({
        inputs: { incomeSources: sourcesWithReimb },
        trustedFlowDecisions: editedDecisionOutcome,
        calculationResult: clearedLedger,
      })
    ),
    baseFp
  );
});
