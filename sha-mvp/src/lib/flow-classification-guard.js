// src/lib/flow-classification-guard.js

/**
 * Classification provenance guard.
 *
 * IMPORTANT:
 * - Member-supplied flags are claims, not verification.
 * - trustedDecision must come from an authenticated server-side
 *   review service in production.
 * - The current browser-only prototype must pass null unless it is
 *   explicitly demonstrating a simulated, non-authoritative decision.
 * - A property such as authority: "AUTHENTICATED_REVIEW_SERVICE"
 *   is NOT proof of authenticity by itself.
 * - This helper performs structural validation only; it cannot
 *   authenticate an officer or replace server-side authorization.
 */

export const FLOW_GUARD_STATUS = Object.freeze({
  APPROVED: "REVIEWED_BY_AUTHORITY",
  PENDING: "BLOCKED_MANUAL_REVIEW",
});

export const FLOW_GUARD_REASON = Object.freeze({
  MISSING_FLOW_ID: "FLOW_ID_MISSING",
  MISSING_DECISION: "REVIEW_DECISION_MISSING",
  WRONG_FLOW: "REVIEW_DECISION_FLOW_MISMATCH",
  INVALID_DECISION: "REVIEW_DECISION_INVALID",
  MISSING_REVIEWER: "REVIEWER_IDENTITY_MISSING",
  MISSING_BASIS: "REVIEW_BASIS_MISSING",
  CUSTODIAL_UNCONFIRMED: "CUSTODIAL_STATUS_UNCONFIRMED",
  CUSTODIAL_REJECTED: "CUSTODIAL_CLAIM_NOT_CONFIRMED",
  REIMBURSEMENT_UNCONFIRMED: "REIMBURSEMENT_STATUS_UNCONFIRMED",
  BUSINESS_REIMBURSEMENT: "BUSINESS_EXPENSE_RECONCILIATION_REQUIRED",
  REIMBURSEMENT_POLICY: "REIMBURSEMENT_POLICY_REVIEW_REQUIRED",
});

function getFlowId(flow) {
  return String(flow?.id ?? flow?.sourceId ?? "").trim();
}

function isValidDate(value) {
  return Boolean(value) && !Number.isNaN(Date.parse(value));
}

function hasNonEmptyText(value) {
  return typeof value === "string" ? value.trim().length > 0 : Boolean(value);
}

/**
 * Structural validation only.
 *
 * The caller must obtain this decision from a trusted server-side
 * source. Never pass a decision copied from member-submitted form data.
 */
function validateTrustedDecision(flow, decision) {
  const flowId = getFlowId(flow);

  if (!flowId) {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.MISSING_FLOW_ID,
    };
  }

  if (!decision || typeof decision !== "object") {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.MISSING_DECISION,
    };
  }

  if (String(decision.flowId ?? "").trim() !== flowId) {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.WRONG_FLOW,
    };
  }

  if (
    decision.status !== "APPROVED" ||
    !hasNonEmptyText(decision.decisionId) ||
    !hasNonEmptyText(decision.outcome) ||
    !isValidDate(decision.decidedAt)
  ) {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.INVALID_DECISION,
    };
  }

  if (!hasNonEmptyText(decision.reviewerSubject)) {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.MISSING_REVIEWER,
    };
  }

  if (!hasNonEmptyText(decision.reviewBasis)) {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.MISSING_BASIS,
    };
  }

  return { valid: true };
}

function pending(reason, additional = {}) {
  return {
    status: FLOW_GUARD_STATUS.PENDING,
    entersEarnedIncomeBase: false,
    earnedBaseTreatment: "PENDING_CLASSIFICATION",
    requiresFlowReview: true,
    reason,
    ...additional,
  };
}

/**
 * Custodial funds must not be excluded merely because the member
 * selected GROUP_FUNDS or supplied isCustodialVerified: true.
 */
export function evaluateCustodialFlow(flow, trustedDecision = null) {
  const validation = validateTrustedDecision(flow, trustedDecision);

  if (!validation.valid) {
    return pending(
      flow?.isCustodialVerified === true
        ? FLOW_GUARD_REASON.CUSTODIAL_UNCONFIRMED
        : validation.reason,
      {
        memberClaimIgnored: flow?.isCustodialVerified === true,
        classificationCode: "CUSTODIAL_FUNDS",
      }
    );
  }

  if (trustedDecision.outcome === "CONFIRM_CUSTODIAL") {
    return {
      status: FLOW_GUARD_STATUS.APPROVED,
      entersEarnedIncomeBase: false,
      earnedBaseTreatment: "EXCLUDE_VERIFIED_CUSTODIAL_FUNDS",
      requiresFlowReview: false,
      classificationCode: "CUSTODIAL_FUNDS",
      reviewDecisionId: trustedDecision.decisionId,
      reviewerSubject: trustedDecision.reviewerSubject,
      decidedAt: trustedDecision.decidedAt,
      reviewBasis: trustedDecision.reviewBasis,
      verificationProvenance:
        trustedDecision.mode === "DEMONSTRATION_ONLY"
          ? "DEMONSTRATION_ONLY"
          : "AUTHORISED_REVIEW_RECORD",
    };
  }

  return pending(FLOW_GUARD_REASON.CUSTODIAL_REJECTED, {
    classificationCode: "AMBIGUOUS_FLOW",
    reviewDecisionId: trustedDecision.decisionId,
  });
}

/**
 * A member's isPersonalReimbursement flag is not sufficient.
 * A reimbursement must be reviewed before the assessment engine
 * excludes it from earned income.
 */
export function evaluateReimbursementFlow(flow, trustedDecision = null) {
  const validation = validateTrustedDecision(flow, trustedDecision);

  if (!validation.valid) {
    return pending(
      flow?.isPersonalReimbursement === true
        ? FLOW_GUARD_REASON.REIMBURSEMENT_UNCONFIRMED
        : validation.reason,
      {
        memberClaimIgnored: flow?.isPersonalReimbursement === true,
        classificationCode: "REIMBURSEMENT",
      }
    );
  }

  if (trustedDecision.outcome === "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT") {
    return {
      status: FLOW_GUARD_STATUS.APPROVED,
      entersEarnedIncomeBase: false,
      earnedBaseTreatment: "EXCLUDE_REVIEWED_PERSONAL_REIMBURSEMENT",
      requiresFlowReview: false,
      classificationCode: "REIMBURSEMENT",
      reviewDecisionId: trustedDecision.decisionId,
      reviewerSubject: trustedDecision.reviewerSubject,
      decidedAt: trustedDecision.decidedAt,
      reviewBasis: trustedDecision.reviewBasis,
      verificationProvenance:
        trustedDecision.mode === "DEMONSTRATION_ONLY"
          ? "DEMONSTRATION_ONLY"
          : "AUTHORISED_REVIEW_RECORD",
    };
  }

  if (trustedDecision.outcome === "BUSINESS_EXPENSE_REIMBURSEMENT") {
    return pending(FLOW_GUARD_REASON.BUSINESS_REIMBURSEMENT, {
      classificationCode: "REIMBURSEMENT",
      reviewDecisionId: trustedDecision.decisionId,
      requiresExpenseReconciliation: true,
    });
  }

  return pending(FLOW_GUARD_REASON.REIMBURSEMENT_POLICY, {
    classificationCode: "REIMBURSEMENT",
    reviewDecisionId: trustedDecision.decisionId,
  });
}
