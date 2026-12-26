// src/lib/flow-classification-guard.js

/**
 * Classification provenance guard.
 *
 * IMPORTANT:
 * - Member-supplied flags are claims, not verification.
 * - This helper accepts demonstration fixtures ONLY when
 *   mode === "DEMONSTRATION_ONLY".
 * - It does NOT authenticate reviewers and must NEVER produce
 *   an authoritative SHA decision or AUTHORISED_REVIEW_RECORD.
 * - Production verification requires an authenticated server-side
 *   review service with verified officer credentials and RBAC.
 */

export const FLOW_GUARD_STATUS = Object.freeze({
  DEMONSTRATION_ONLY: "DEMONSTRATION_REVIEW_ONLY",
  PENDING: "BLOCKED_MANUAL_REVIEW",
});

export const FLOW_GUARD_REASON = Object.freeze({
  MISSING_FLOW_ID: "FLOW_ID_MISSING",
  MISSING_DECISION: "REVIEW_DECISION_MISSING",
  WRONG_FLOW: "REVIEW_DECISION_FLOW_MISMATCH",
  INVALID_DECISION: "REVIEW_DECISION_INVALID",
  MISSING_DEMO_MODE: "DEMONSTRATION_MODE_REQUIRED",
  MISSING_REVIEWER: "REVIEWER_LABEL_MISSING",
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

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function pending(reason, additional = {}) {
  return {
    status: FLOW_GUARD_STATUS.PENDING,
    entersEarnedIncomeBase: false,
    earnedBaseTreatment: "PENDING_CLASSIFICATION",
    requiresFlowReview: true,
    authoritative: false,
    reason,
    ...additional,
  };
}

/**
 * This helper accepts demonstration fixtures only.
 *
 * It does not authenticate reviewers.
 * It must never produce an authoritative SHA decision.
 */
function validateDemonstrationDecision(flow, decision) {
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

  // Never infer authority from a missing or arbitrary mode.
  if (decision.mode !== "DEMONSTRATION_ONLY") {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.MISSING_DEMO_MODE,
    };
  }

  if (
    decision.status !== "APPROVED" ||
    !hasText(decision.decisionId) ||
    !hasText(decision.outcome) ||
    !decision.decidedAt ||
    Number.isNaN(Date.parse(decision.decidedAt))
  ) {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.INVALID_DECISION,
    };
  }

  if (!hasText(decision.reviewerSubject)) {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.MISSING_REVIEWER,
    };
  }

  if (!hasText(decision.reviewBasis)) {
    return {
      valid: false,
      reason: FLOW_GUARD_REASON.MISSING_BASIS,
    };
  }

  return { valid: true };
}

function demonstrationResult(flow, decision, additional = {}) {
  return {
    status: FLOW_GUARD_STATUS.DEMONSTRATION_ONLY,
    entersEarnedIncomeBase: false,
    requiresFlowReview: false,
    authoritative: false,
    classificationCode: additional.classificationCode,
    earnedBaseTreatment: additional.earnedBaseTreatment,
    reviewDecisionId: decision.decisionId,
    // This is a synthetic label, not an authenticated identity.
    demonstrationReviewerLabel: decision.reviewerSubject,
    decidedAt: decision.decidedAt,
    reviewBasis: decision.reviewBasis,
    verificationProvenance: "DEMONSTRATION_ONLY",
    warning:
      "Synthetic demonstration decision only. This is not an official SHA approval.",
    ...additional,
  };
}

/**
 * Custodial funds must not be excluded merely because the member
 * selected GROUP_FUNDS or supplied isCustodialVerified: true.
 */
export function evaluateCustodialFlow(flow, demonstrationDecision = null) {
  const validation = validateDemonstrationDecision(flow, demonstrationDecision);

  if (!validation.valid) {
    return pending(
      flow?.isCustodialVerified === true
        ? FLOW_GUARD_REASON.CUSTODIAL_UNCONFIRMED
        : validation.reason,
      {
        classificationCode: "CUSTODIAL_FUNDS",
        memberClaimIgnored: flow?.isCustodialVerified === true,
      }
    );
  }

  if (demonstrationDecision.outcome === "CONFIRM_CUSTODIAL") {
    return demonstrationResult(flow, demonstrationDecision, {
      classificationCode: "CUSTODIAL_FUNDS",
      earnedBaseTreatment: "EXCLUDE_DEMONSTRATION_CUSTODIAL_FUNDS",
    });
  }

  return pending(FLOW_GUARD_REASON.CUSTODIAL_REJECTED, {
    classificationCode: "AMBIGUOUS_FLOW",
    reviewDecisionId: demonstrationDecision.decisionId,
  });
}

/**
 * A member's isPersonalReimbursement flag is not sufficient.
 * A reimbursement must be reviewed before the assessment engine
 * excludes it from earned income.
 */
export function evaluateReimbursementFlow(flow, demonstrationDecision = null) {
  const validation = validateDemonstrationDecision(flow, demonstrationDecision);

  if (!validation.valid) {
    return pending(
      flow?.isPersonalReimbursement === true
        ? FLOW_GUARD_REASON.REIMBURSEMENT_UNCONFIRMED
        : validation.reason,
      {
        classificationCode: "REIMBURSEMENT",
        memberClaimIgnored: flow?.isPersonalReimbursement === true,
      }
    );
  }

  if (
    demonstrationDecision.outcome === "CONFIRM_PERSONAL_NON_EARNED_REIMBURSEMENT"
  ) {
    return demonstrationResult(flow, demonstrationDecision, {
      classificationCode: "REIMBURSEMENT",
      earnedBaseTreatment: "EXCLUDE_DEMONSTRATION_PERSONAL_REIMBURSEMENT",
    });
  }

  if (demonstrationDecision.outcome === "BUSINESS_EXPENSE_REIMBURSEMENT") {
    return pending(FLOW_GUARD_REASON.BUSINESS_REIMBURSEMENT, {
      classificationCode: "REIMBURSEMENT",
      requiresExpenseReconciliation: true,
      reviewDecisionId: demonstrationDecision.decisionId,
    });
  }

  return pending(FLOW_GUARD_REASON.REIMBURSEMENT_POLICY, {
    classificationCode: "REIMBURSEMENT",
    reviewDecisionId: demonstrationDecision.decisionId,
  });
}
