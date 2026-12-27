/**
 * Authoritative Contribution Calculation Module
 *
 * Single pure calculation source for converting an already evaluated annual
 * contribution base into an annual and monthly contribution schedule using
 * explicit contribution-policy parameters.
 *
 * Boundary:
 * - Accepts an already evaluated annual contribution base (e.g., research AGI
 *   or an illustrative baseline annual figure).
 * - Does NOT calculate household income, classify transactions, resolve
 *   inventory, or determine Regulation 19 financial assistance / indigence.
 * - Reference parameters (2.75% rate and KSh 300/month minimum floor) follow
 *   Social Health Insurance (General) Regulations, 2024 (Legal Notice No. 49
 *   of 2024), Regulation 18(1) & (2). Applying this schedule to a prototype
 *   base does not constitute an official SHA Regulation 21 determination.
 */

import { STATUTORY_CITATIONS } from "./statutory-citations.js";

export const MAX_MONTHLY_CONTRIBUTION_BASE_KSH = 1_000_000_000;
export const MAX_ANNUAL_CONTRIBUTION_BASE_KSH = MAX_MONTHLY_CONTRIBUTION_BASE_KSH * 12;

export const DEFAULT_CONTRIBUTION_POLICY_VERSION = "shif-reg18-reference-v1";

export const CONTRIBUTION_POLICY_CONFIG = Object.freeze({
  policyVersion: DEFAULT_CONTRIBUTION_POLICY_VERSION,
  rate: STATUTORY_CITATIONS.annualRate,
  ratePct: STATUTORY_CITATIONS.annualRatePct,
  monthlyMinimumKsh: STATUTORY_CITATIONS.monthlyFloorKsh,
  annualisationMonths: 12,
  currency: "KSh",
  annualRoundingPolicy: "ROUND_HALF_UP_CENT",
  monthlyRoundingPolicy: "ROUND_HALF_UP_WHOLE_SHILLING",
  maxAnnualBaseKsh: MAX_ANNUAL_CONTRIBUTION_BASE_KSH,
  rateCitation: STATUTORY_CITATIONS.nonSalariedRate,
  floorCitation: STATUTORY_CITATIONS.nonSalariedFloor,
  regulatoryReference: STATUTORY_CITATIONS.nonSalariedContribution,
  isOperationalShaInstrument: false,
  notes:
    "Reference contribution parameters under Regulation 18(1) (2.75% annual rate) and Regulation 18(2) (KSh 300/month minimum floor). Annual minimum (12 × monthly minimum = KSh 3,600) is derived from the monthly minimum rather than maintained as a separate rule."
});

export const CONTRIBUTION_POLICIES = Object.freeze({
  [DEFAULT_CONTRIBUTION_POLICY_VERSION]: CONTRIBUTION_POLICY_CONFIG
});

/**
 * Parses a strictly valid finite number from numbers or decimal strings.
 * Rejects blanks, booleans, arrays, hex/scientific strings, NaN, and Infinity.
 */
export function parseStrictFiniteNumber(raw) {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Resolves a policy object by version or explicit frozen configuration.
 */
export function resolveContributionPolicy(policyOption = null) {
  if (!policyOption) {
    return { isValid: true, policy: CONTRIBUTION_POLICY_CONFIG };
  }
  if (typeof policyOption === "string") {
    const found = CONTRIBUTION_POLICIES[policyOption.trim()];
    if (!found) {
      return {
        isValid: false,
        reason: `Unknown contribution policy version '${policyOption}'.`
      };
    }
    return { isValid: true, policy: found };
  }
  if (typeof policyOption === "object") {
    const merged = {
      ...CONTRIBUTION_POLICY_CONFIG,
      ...policyOption
    };
    const rate = parseStrictFiniteNumber(merged.rate);
    const monthlyMinimumKsh = parseStrictFiniteNumber(merged.monthlyMinimumKsh);
    const annualisationMonths = parseStrictFiniteNumber(merged.annualisationMonths);
    if (
      rate === null ||
      rate < 0 ||
      monthlyMinimumKsh === null ||
      monthlyMinimumKsh < 0 ||
      annualisationMonths === null ||
      !Number.isInteger(annualisationMonths) ||
      annualisationMonths < 1
    ) {
      return {
        isValid: false,
        reason: "Contribution policy configuration parameters must be valid non-negative finite numbers."
      };
    }
    return {
      isValid: true,
      policy: Object.freeze({
        ...merged,
        rate,
        monthlyMinimumKsh,
        annualisationMonths
      })
    };
  }
  return {
    isValid: false,
    reason: "Invalid contribution policy specification."
  };
}

function buildInvalidContributionResult({ status, reason, policy }) {
  const effectivePolicy = policy || CONTRIBUTION_POLICY_CONFIG;
  return {
    isValid: false,
    isAvailable: false,
    status,
    reason,
    annualContributionBase: null,
    appliedRate: effectivePolicy.rate,
    contributionRate: effectivePolicy.rate,
    policyVersion: effectivePolicy.policyVersion,
    policy: effectivePolicy,
    currency: effectivePolicy.currency,
    annualisationMonths: effectivePolicy.annualisationMonths,
    annualContributionBeforeMinimum: null,
    annualContributionAtRate: null,
    monthlyEquivalentBeforeFloor: null,
    roundedMonthlyEquivalentBeforeFloor: null,
    minimumMonthlyContribution: effectivePolicy.monthlyMinimumKsh,
    appliedMinimumMonthly: null,
    appliedMinimumAnnual: null,
    annualMinimum: null,
    floorAnnualEquivalent: null,
    minimumContributionFloorApplied: null,
    authoritativeAnnualContribution: null,
    finalAnnualContribution: null,
    exactMonthlyEquivalent: null,
    monthlyEquivalent: null,
    monthlyContribution: null,
    finalMonthlyEquivalent: null,
    illustrativeAnnualEquivalent: null,
    isMonthlyEquivalentRounded: false,
    roundingNote: null,
    tier: null,
    contributionClassification: "INVALID_INPUT",
    regulatoryReference: effectivePolicy.regulatoryReference,
    isOperationalShaAssessment: false,
    contributionCalculation: null
  };
}

/**
 * Calculates annual and monthly contribution figures from an already evaluated
 * annual contribution base. Never coerces missing, negative, or non-finite
 * values to zero.
 */
export function calculateContributionFromAnnualBase(annualContributionBase, options = {}) {
  const policyResolution = resolveContributionPolicy(
    options?.policy ?? options?.policyVersion ?? null
  );
  if (!policyResolution.isValid) {
    return buildInvalidContributionResult({
      status: "INVALID_POLICY",
      reason: policyResolution.reason,
      policy: CONTRIBUTION_POLICY_CONFIG
    });
  }

  const policy = policyResolution.policy;
  const maxAnnualBase =
    parseStrictFiniteNumber(options?.maxAnnualBase) ??
    policy.maxAnnualBaseKsh ??
    MAX_ANNUAL_CONTRIBUTION_BASE_KSH;

  if (
    annualContributionBase === null ||
    annualContributionBase === undefined ||
    (typeof annualContributionBase === "string" && annualContributionBase.trim() === "")
  ) {
    return buildInvalidContributionResult({
      status: "MISSING_ANNUAL_BASE",
      reason: "Annual contribution base is missing.",
      policy
    });
  }

  const annualBase = parseStrictFiniteNumber(annualContributionBase);
  if (annualBase === null) {
    return buildInvalidContributionResult({
      status: "INVALID_ANNUAL_BASE",
      reason: "Annual contribution base must be a finite numeric amount.",
      policy
    });
  }

  if (annualBase < 0) {
    return buildInvalidContributionResult({
      status: "NEGATIVE_ANNUAL_BASE",
      reason: "Annual contribution base cannot be negative.",
      policy
    });
  }

  if (annualBase > maxAnnualBase) {
    return buildInvalidContributionResult({
      status: "EXCEEDS_MAX_ANNUAL_BASE",
      reason: `Annual contribution base exceeds the prototype limit (${policy.currency} ${maxAnnualBase.toLocaleString("en-KE")}).`,
      policy
    });
  }

  const contributionRate = policy.rate;
  const minimumMonthlyContribution = policy.monthlyMinimumKsh;
  const months = policy.annualisationMonths;
  const annualMinimum = minimumMonthlyContribution * months;

  const annualContributionAtRate = annualBase * contributionRate;
  const monthlyEquivalentBeforeFloor = annualContributionAtRate / months;
  const roundedMonthlyEquivalentBeforeFloor = Math.round(monthlyEquivalentBeforeFloor);

  // Applying the monthly minimum before annual rounding is mathematically identical to checking
  // annualContributionAtRate < annualMinimum since annualMinimum = minimumMonthlyContribution * months.
  const minimumContributionFloorApplied =
    annualContributionAtRate < annualMinimum &&
    monthlyEquivalentBeforeFloor < minimumMonthlyContribution;

  const authoritativeAnnualContribution = minimumContributionFloorApplied
    ? annualMinimum
    : Math.round(annualContributionAtRate * 100) / 100;

  const exactMonthlyEquivalent = authoritativeAnnualContribution / months;
  const monthlyContribution = Math.max(
    minimumMonthlyContribution,
    Math.round(exactMonthlyEquivalent)
  );
  const floorAnnualEquivalent = annualMinimum;
  const isMonthlyEquivalentRounded =
    !minimumContributionFloorApplied && !Number.isInteger(exactMonthlyEquivalent);

  const roundingNote = minimumContributionFloorApplied
    ? `${policy.floorCitation} statutory minimum of ${policy.currency} ${minimumMonthlyContribution}/month (${policy.currency} ${floorAnnualEquivalent.toLocaleString("en-KE")}/year equivalent) applies because ${policy.ratePct} of AGI (${policy.currency} ${annualContributionAtRate.toLocaleString("en-KE")}/year) is below the floor. The prototype applies the statutory contribution-rate reference to an independently evaluated research AGI estimate. This estimate is not the SHA operational means-testing determination.`
    : isMonthlyEquivalentRounded
      ? `Calculated annual reference (illustrative) is ${policy.currency} ${authoritativeAnnualContribution.toLocaleString("en-KE")} (${policy.ratePct} of AGI). Displayed monthly equivalent (≈ ${policy.currency} ${monthlyContribution.toLocaleString("en-KE")}/mo) is rounded from ${policy.currency} ${exactMonthlyEquivalent.toFixed(2)}/mo; do not reconstruct the annual figure by multiplying ~${policy.currency} ${monthlyContribution.toLocaleString("en-KE")} by ${months}. The prototype applies the statutory contribution-rate reference to an independently evaluated research AGI estimate. This estimate is not the SHA operational means-testing determination.`
      : `Exact whole-shilling monthly equivalent (calculated annual reference ${policy.currency} ${authoritativeAnnualContribution.toLocaleString("en-KE")} ÷ ${months} = ${policy.currency} ${monthlyContribution.toLocaleString("en-KE")}/mo). The prototype applies the statutory contribution-rate reference to an independently evaluated research AGI estimate. This estimate is not the SHA operational means-testing determination.`;

  const tier = minimumContributionFloorApplied
    ? "LOW"
    : annualBase <= 450000
      ? "MIDDLE"
      : "HIGH";

  const status = minimumContributionFloorApplied
    ? "CALCULATED_MINIMUM_FLOOR"
    : "CALCULATED_RATE_BASED";
  const contributionClassification = minimumContributionFloorApplied
    ? "MINIMUM_CONTRIBUTION_FLOOR"
    : "RATE_BASED_CONTRIBUTION";

  const contributionCalculation = {
    isValid: true,
    status,
    policyVersion: policy.policyVersion,
    currency: policy.currency,
    annualisationMonths: months,
    rate: contributionRate,
    annualMinimum,
    annualContributionBeforeMinimum: annualContributionAtRate,
    annualContributionAtRate,
    authoritativeAnnualContribution,
    finalAnnualContribution: authoritativeAnnualContribution,
    monthlyEquivalentBeforeFloor,
    monthlyEquivalent: exactMonthlyEquivalent,
    exactMonthlyEquivalent,
    roundedMonthlyEquivalentBeforeFloor,
    minimumMonthlyFloor: minimumMonthlyContribution,
    appliedMinimumMonthly: minimumContributionFloorApplied ? minimumMonthlyContribution : null,
    appliedMinimumAnnual: minimumContributionFloorApplied ? floorAnnualEquivalent : null,
    minimumContributionFloorApplied,
    isMonthlyEquivalentRounded,
    floorAnnualEquivalent,
    roundingNote,
    finalMonthlyEquivalent: monthlyContribution,
    illustrativeAnnualEquivalent: authoritativeAnnualContribution,
    regulatoryReference: policy.regulatoryReference,
    isOperationalShaAssessment: false
  };

  return {
    isValid: true,
    isAvailable: true,
    status,
    reason: null,
    annualContributionBase: annualBase,
    appliedRate: contributionRate,
    contributionRate,
    policyVersion: policy.policyVersion,
    policy,
    currency: policy.currency,
    annualisationMonths: months,
    annualContributionBeforeMinimum: annualContributionAtRate,
    annualContributionAtRate,
    authoritativeAnnualContribution,
    finalAnnualContribution: authoritativeAnnualContribution,
    monthlyEquivalentBeforeFloor,
    monthlyEquivalent: exactMonthlyEquivalent,
    exactMonthlyEquivalent,
    roundedMonthlyEquivalentBeforeFloor,
    minimumMonthlyContribution,
    appliedMinimumMonthly: minimumContributionFloorApplied ? minimumMonthlyContribution : null,
    appliedMinimumAnnual: minimumContributionFloorApplied ? floorAnnualEquivalent : null,
    annualMinimum,
    floorAnnualEquivalent,
    minimumContributionFloorApplied,
    isMonthlyEquivalentRounded,
    roundingNote,
    monthlyContribution,
    finalMonthlyEquivalent: monthlyContribution,
    illustrativeAnnualEquivalent: authoritativeAnnualContribution,
    tier,
    contributionClassification,
    regulatoryReference: policy.regulatoryReference,
    isOperationalShaAssessment: false,
    contributionCalculation
  };
}

/**
 * Resolves a normalized contribution view from an assessment result object
 * (such as `results.next`) for statements, receipts, and correction diffs.
 *
 * - Never fabricates a contribution when blocked or invalid.
 * - Prefers recalculating missing breakdown fields via the authoritative
 *   `calculateContributionFromAnnualBase` function rather than duplicating
 *   formula arithmetic in presentation consumers.
 * - Preserves historical AGI v2.1 indigence outputs when resolving legacy
 *   results that lack a `contributionCalculation` schedule.
 */
export function resolveAssessmentContribution(assessmentResult, options = {}) {
  if (options?.isBlocked === true || !assessmentResult || typeof assessmentResult !== "object") {
    return {
      isValid: false,
      isAvailable: false,
      status: options?.isBlocked ? "BLOCKED_ASSESSMENT" : "MISSING_ASSESSMENT",
      policyVersion: DEFAULT_CONTRIBUTION_POLICY_VERSION,
      rate: CONTRIBUTION_POLICY_CONFIG.rate,
      annualContributionBeforeMinimum: null,
      annualContributionAtRate: null,
      authoritativeAnnualContribution: null,
      finalAnnualContribution: null,
      monthlyEquivalentBeforeFloor: null,
      exactMonthlyEquivalent: null,
      roundedMonthlyEquivalentBeforeFloor: null,
      minimumMonthlyFloor: null,
      minimumContributionFloorApplied: false,
      isMonthlyEquivalentRounded: false,
      floorAnnualEquivalent: null,
      roundingNote: null,
      finalMonthlyEquivalent: null,
      illustrativeAnnualEquivalent: null
    };
  }

  const raw = assessmentResult.contributionCalculation;
  const policyVersion =
    raw?.policyVersion ||
    assessmentResult.contributionPolicyVersion ||
    DEFAULT_CONTRIBUTION_POLICY_VERSION;

  // 1. Complete authoritative schedule already attached by the engine: return normalized fields.
  if (
    raw &&
    typeof raw === "object" &&
    parseStrictFiniteNumber(raw.authoritativeAnnualContribution) !== null &&
    parseStrictFiniteNumber(raw.finalMonthlyEquivalent) !== null
  ) {
    const policyRes = resolveContributionPolicy(policyVersion);
    const policy = policyRes.isValid ? policyRes.policy : CONTRIBUTION_POLICY_CONFIG;
    const authAnnual = parseStrictFiniteNumber(raw.authoritativeAnnualContribution);
    const finalMonthly = parseStrictFiniteNumber(raw.finalMonthlyEquivalent);
    const exactMonthly =
      parseStrictFiniteNumber(raw.exactMonthlyEquivalent) ??
      authAnnual / policy.annualisationMonths;
    const annualAtRate = parseStrictFiniteNumber(raw.annualContributionAtRate);
    const monthlyBeforeFloor =
      parseStrictFiniteNumber(raw.monthlyEquivalentBeforeFloor) ??
      (annualAtRate !== null ? annualAtRate / policy.annualisationMonths : null);
    const floorApplied = raw.minimumContributionFloorApplied === true;

    return {
      isValid: true,
      isAvailable: true,
      status:
        raw.status ||
        (floorApplied ? "CALCULATED_MINIMUM_FLOOR" : "CALCULATED_RATE_BASED"),
      policyVersion: policy.policyVersion,
      rate: parseStrictFiniteNumber(raw.rate) ?? policy.rate,
      annualContributionBeforeMinimum:
        parseStrictFiniteNumber(raw.annualContributionBeforeMinimum) ?? annualAtRate,
      annualContributionAtRate: annualAtRate,
      authoritativeAnnualContribution: authAnnual,
      finalAnnualContribution: authAnnual,
      monthlyEquivalentBeforeFloor: monthlyBeforeFloor,
      exactMonthlyEquivalent: exactMonthly,
      roundedMonthlyEquivalentBeforeFloor:
        parseStrictFiniteNumber(raw.roundedMonthlyEquivalentBeforeFloor) ??
        (monthlyBeforeFloor !== null ? Math.round(monthlyBeforeFloor) : null),
      minimumMonthlyFloor:
        parseStrictFiniteNumber(raw.minimumMonthlyFloor) ?? policy.monthlyMinimumKsh,
      minimumContributionFloorApplied: floorApplied,
      isMonthlyEquivalentRounded:
        raw.isMonthlyEquivalentRounded ??
        (!floorApplied && !Number.isInteger(exactMonthly)),
      floorAnnualEquivalent:
        parseStrictFiniteNumber(raw.floorAnnualEquivalent) ??
        policy.monthlyMinimumKsh * policy.annualisationMonths,
      roundingNote: raw.roundingNote ?? null,
      finalMonthlyEquivalent: finalMonthly,
      illustrativeAnnualEquivalent:
        parseStrictFiniteNumber(raw.illustrativeAnnualEquivalent) ?? authAnnual
    };
  }

  // 2. Fallback to authoritative calculation from evaluated adjustedGrossIncome when available.
  const agi = parseStrictFiniteNumber(assessmentResult.adjustedGrossIncome);
  if (agi !== null && agi >= 0) {
    const computed = calculateContributionFromAnnualBase(agi, { policyVersion });
    if (computed.isValid) {
      const explicitMonthly = parseStrictFiniteNumber(
        assessmentResult.monthlyContribution ?? assessmentResult.monthly
      );
      const isHistoricalModel =
        assessmentResult.modelName === "SHA PMT v2.1 Optimization";
      const isHistoricalIndigentOverride =
        isHistoricalModel && assessmentResult.isIndigent === true && explicitMonthly !== null;

      if (isHistoricalIndigentOverride) {
        const annualEquiv = explicitMonthly * computed.annualisationMonths;
        return {
          ...computed.contributionCalculation,
          isAvailable: true,
          status: "HISTORICAL_INDIGENT_BAND_PRESERVED",
          minimumContributionFloorApplied: true,
          authoritativeAnnualContribution: annualEquiv,
          finalAnnualContribution: annualEquiv,
          exactMonthlyEquivalent: explicitMonthly,
          isMonthlyEquivalentRounded: false,
          finalMonthlyEquivalent: explicitMonthly,
          illustrativeAnnualEquivalent: annualEquiv
        };
      }

      // Preserve explicit assessment flag only if it came from a historical v2.1 output whose monthly differs
      if (
        isHistoricalModel &&
        explicitMonthly !== null &&
        explicitMonthly !== computed.monthlyContribution
      ) {
        return {
          ...computed.contributionCalculation,
          isAvailable: true,
          status: "HISTORICAL_V21_PRESERVED",
          finalMonthlyEquivalent: explicitMonthly
        };
      }

      return {
        ...computed.contributionCalculation,
        isAvailable: true
      };
    }
  }

  // 3. Partial legacy fixture carrying only a monthly figure without an AGI base.
  const explicitMonthly = parseStrictFiniteNumber(
    assessmentResult.monthlyContribution ?? assessmentResult.monthly
  );
  if (explicitMonthly !== null && explicitMonthly >= 0) {
    const policy = CONTRIBUTION_POLICY_CONFIG;
    return {
      isValid: true,
      isAvailable: true,
      status: "LEGACY_MONTHLY_ONLY",
      policyVersion: policy.policyVersion,
      rate: policy.rate,
      annualContributionBeforeMinimum: null,
      annualContributionAtRate: null,
      authoritativeAnnualContribution: null,
      finalAnnualContribution: null,
      monthlyEquivalentBeforeFloor: null,
      exactMonthlyEquivalent: explicitMonthly,
      roundedMonthlyEquivalentBeforeFloor: Math.round(explicitMonthly),
      minimumMonthlyFloor: policy.monthlyMinimumKsh,
      minimumContributionFloorApplied: assessmentResult.minimumContributionFloorApplied === true,
      isMonthlyEquivalentRounded: false,
      floorAnnualEquivalent: policy.monthlyMinimumKsh * policy.annualisationMonths,
      roundingNote: null,
      finalMonthlyEquivalent: explicitMonthly,
      illustrativeAnnualEquivalent: null
    };
  }

  return {
    isValid: false,
    isAvailable: false,
    status: "CONTRIBUTION_UNAVAILABLE",
    policyVersion: DEFAULT_CONTRIBUTION_POLICY_VERSION,
    rate: CONTRIBUTION_POLICY_CONFIG.rate,
    annualContributionBeforeMinimum: null,
    annualContributionAtRate: null,
    authoritativeAnnualContribution: null,
    finalAnnualContribution: null,
    monthlyEquivalentBeforeFloor: null,
    exactMonthlyEquivalent: null,
    roundedMonthlyEquivalentBeforeFloor: null,
    minimumMonthlyFloor: null,
    minimumContributionFloorApplied: false,
    isMonthlyEquivalentRounded: false,
    floorAnnualEquivalent: null,
    roundingNote: null,
    finalMonthlyEquivalent: null,
    illustrativeAnnualEquivalent: null
  };
}

/**
 * Formats a KSh numeric amount without silently truncating non-integer cents or
 * fractional shillings across statements, receipts, and calculation traces.
 * Whole-shilling integers format cleanly (e.g., "KSh 7,425"), while fractional
 * values retain 2–4 decimal places (e.g., "KSh 3,600.03", "KSh 618.75", "KSh 300.0025").
 */
export function formatNumericKsh(value, { abs = false } = {}) {
  const num = parseStrictFiniteNumber(value);
  if (num === null) return "0";
  const effective = abs ? Math.abs(num) : num;
  const normalized = Number(effective.toFixed(6));
  if (Number.isInteger(normalized)) {
    return normalized.toLocaleString("en-KE");
  }
  return normalized.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4
  });
}

export function formatKshAmount(value, { abs = false } = {}) {
  return `KSh ${formatNumericKsh(value, { abs })}`;
}

const AUTHORISED_REG19_APPROVAL_STATUSES = Object.freeze([
  "APPROVED",
  "INDIGENT_APPROVED",
  "GOVERNMENT_FUNDED"
]);

const PENDING_REG19_DETERMINATION_STATUSES = Object.freeze([
  "PENDING",
  "PENDING_DETERMINATION",
  "REFERRED"
]);

/**
 * Distinguishes a Regulation 18(1) & (2) mathematical reference calculation from
 * Regulation 19 financial-assistance status and Regulation 21(6) means testing.
 *
 * - Distinguishes explicit no-earned-income declarations from zero calculated
 *   AGI caused by deductions or missing/invalid/blocked assessment data.
 * - Separates member-initiated assistance requests from agency-side pending
 *   determinations and authorised Regulation 19 approvals.
 * - Rejects generic `ELIGIBLE` or unverified approval tokens lacking
 *   `authorisedDetermination: true`.
 * - Gives blocked assessments strict precedence over zero-income screening,
 *   assistance notices, and contribution display.
 * - Never infers indigence or establishes a member payment obligation.
 */
export function resolveFinancialAssistanceBoundary(
  assessmentResult = {},
  inputs = {},
  options = {}
) {
  const snapshot =
    assessmentResult?.incomeAssessmentSnapshot ||
    inputs?.incomeAssessmentSnapshot ||
    null;

  const isAssessmentBlocked = Boolean(
    options?.isBlocked === true ||
      assessmentResult?.isAssessmentBlocked === true ||
      snapshot?.calculationStatus === "BLOCKED_MANUAL_REVIEW" ||
      snapshot?.calculationStatus === "BLOCKED_EXTENDED_OBSERVATION_PERIOD" ||
      snapshot?.calculationStatus === "BLOCKED_SHORT_WINDOW_REVIEW" ||
      snapshot?.calculationStatus === "VALIDATION_FAILED" ||
      snapshot?.calculationStatus === "BLOCKED_PERIOD_ALIGNMENT" ||
      snapshot?.canPopulatePrototypeEarnedIncomeBase === false ||
      snapshot?.requiresManualReview === true ||
      snapshot?.requiresPolicyDecision === true ||
      snapshot?.isValid === false
  );

  const isAssistanceRequested = Boolean(
    assessmentResult?.memberAssistanceRequested ||
      inputs?.memberAssistanceRequested ||
      inputs?.requestAssistance ||
      assessmentResult?.reviewRoutingStatus === "MEMBER_ASSISTANCE_REQUESTED"
  );

  const rawStatus = String(
    assessmentResult?.financialAssistanceSummary?.status ||
      assessmentResult?.financialAssistanceStatus ||
      "NOT_ASSESSED"
  )
    .trim()
    .toUpperCase();

  const authorisedDetermination =
    assessmentResult?.financialAssistanceSummary?.authorisedDetermination === true ||
    assessmentResult?.authorisedDetermination === true;

  const limitationNote =
    "This research prototype has no connected SHA Regulation 21(6) means-testing or Regulation 19 indigence determination service; official determinations occur outside this tool.";

  // Blocked assessments take strict precedence over zero-income screening, assistance outcomes, and payment displays.
  if (isAssessmentBlocked) {
    return {
      status: rawStatus,
      pathway: "ASSESSMENT_BLOCKED_PENDING_REVIEW",
      isAssessmentBlocked: true,
      zeroIncomeClassification: "NOT_ESTABLISHED_BLOCKED",
      hasExplicitNoEarnedIncomeDeclaration: Boolean(
        inputs?.hasNoEarnedIncome === true ||
          snapshot?.calculationStatus === "CALCULATED_EXPLICIT_ZERO_EARNED" ||
          snapshot?.hasDeclaredNoEarnedIncome === true
      ),
      hasZeroCalculatedBase: false,
      isAssistanceRequested,
      isAssistanceDeterminationPending: false,
      isGovernmentAssistanceApproved: false,
      authorisedDetermination: false,
      approvalProvenanceStatus: "NOT_APPLICABLE_ASSESSMENT_BLOCKED",
      requiresAssistanceDisclaimer: false,
      isMemberPaymentObligationEstablished: false,
      obligationLabel:
        "Assessment pending review — contribution and assistance status not yet determined",
      obligationNotice:
        "Income classification, inventory, or validation review is unresolved. Zero-income screening, financial-assistance status, and contribution figures cannot be established until review is complete.",
      limitationNote
    };
  }

  const rawAgi = assessmentResult?.adjustedGrossIncome;
  const agiNumeric = parseStrictFiniteNumber(rawAgi);
  const estAnnualNumeric = parseStrictFiniteNumber(
    assessmentResult?.estimatedAnnualIncome
  );

  const hasExplicitNoEarnedIncomeDeclaration = Boolean(
    inputs?.hasNoEarnedIncome === true ||
      snapshot?.calculationStatus === "CALCULATED_EXPLICIT_ZERO_EARNED" ||
      snapshot?.hasDeclaredNoEarnedIncome === true
  );

  const isMissingOrInvalidBase =
    !hasExplicitNoEarnedIncomeDeclaration &&
    (rawAgi === null ||
      rawAgi === undefined ||
      (typeof rawAgi === "string" && rawAgi.trim() === "") ||
      agiNumeric === null ||
      agiNumeric < 0);

  const hasZeroCalculatedBase =
    !hasExplicitNoEarnedIncomeDeclaration &&
    !isMissingOrInvalidBase &&
    agiNumeric === 0;

  let zeroIncomeClassification = "POSITIVE_CONTRIBUTION_BASE";
  if (isMissingOrInvalidBase) {
    zeroIncomeClassification = "MISSING_OR_INVALID_BASE";
  } else if (hasExplicitNoEarnedIncomeDeclaration) {
    zeroIncomeClassification = "EXPLICIT_NO_EARNED_INCOME_DECLARED";
  } else if (hasZeroCalculatedBase) {
    zeroIncomeClassification =
      estAnnualNumeric !== null && estAnnualNumeric > 0
        ? "ZERO_BASE_AFTER_DEDUCTIONS"
        : "ZERO_CALCULATED_BASE_NO_DECLARATION";
  }

  const hasApprovedStatusToken = AUTHORISED_REG19_APPROVAL_STATUSES.includes(rawStatus);
  const isUnverifiedGenericEligible = rawStatus === "ELIGIBLE";
  const isGovernmentAssistanceApproved =
    hasApprovedStatusToken && authorisedDetermination === true;

  let approvalProvenanceStatus = "NO_APPROVAL_RECORDED";
  if (isGovernmentAssistanceApproved) {
    approvalProvenanceStatus = "AUTHORISED_DETERMINATION_ILLUSTRATIVE_OR_EXTERNAL";
  } else if (hasApprovedStatusToken || isUnverifiedGenericEligible) {
    approvalProvenanceStatus = "UNVERIFIED_STATUS_NO_AUTHORISED_DETERMINATION";
  }

  // Strictly agency-side determination pending/referred — NEVER set solely by memberAssistanceRequested.
  const isAssistanceDeterminationPending =
    !isGovernmentAssistanceApproved &&
    PENDING_REG19_DETERMINATION_STATUSES.includes(rawStatus);

  const hasUnverifiedApprovalClaim =
    !isGovernmentAssistanceApproved &&
    (hasApprovedStatusToken || isUnverifiedGenericEligible);

  const requiresAssistanceDisclaimer =
    isGovernmentAssistanceApproved ||
    isAssistanceDeterminationPending ||
    isAssistanceRequested ||
    hasUnverifiedApprovalClaim ||
    hasExplicitNoEarnedIncomeDeclaration ||
    hasZeroCalculatedBase;

  let pathway = "REGULATION_18_REFERENCE_ONLY";
  let obligationLabel =
    "Regulation 18(1) & (2) prototype reference calculation (not an official SHA assessment)";
  let obligationNotice =
    "Regulation 19 financial assistance has not been assessed by this prototype; the Regulation 18(1) & (2) mathematical calculation does not determine indigence under Regulation 21(6).";

  if (isGovernmentAssistanceApproved) {
    pathway = "REGULATION_19_GOVERNMENT_ASSISTANCE_APPROVED";
    obligationLabel =
      "Regulation 19 financial-assistance pathway (authorised determination recorded — illustrative/external; Regulation 18(1) & (2) figure is reference only)";
    obligationNotice =
      "Authorised financial-assistance status indicates government-funded coverage under Regulation 19. The Regulation 18(1) & (2) amount is not a household out-of-pocket payment obligation.";
  } else if (isAssistanceDeterminationPending) {
    pathway = "REGULATION_19_DETERMINATION_PENDING";
    obligationLabel =
      "Pending Regulation 19 financial-assistance determination (not an established member payment obligation)";
    obligationNotice =
      "An agency-side financial-assistance determination under Regulation 19 (via Regulation 21 means testing) is pending or referred. The Regulation 18(1) & (2) mathematical reference is not a definitive household payment obligation.";
  } else if (isAssistanceRequested) {
    pathway = "REGULATION_19_ASSISTANCE_REQUESTED_NOT_ASSESSED";
    obligationLabel =
      "Member assistance request recorded (NOT_ASSESSED — not an agency determination or approval)";
    obligationNotice =
      "The household requested optional assistance-pathway screening. Requesting assistance does not constitute indigence, a pending official determination, or government payment liability under Regulation 19.";
  } else if (hasUnverifiedApprovalClaim) {
    pathway = "REGULATION_18_REFERENCE_UNVERIFIED_ASSISTANCE_STATUS";
    obligationLabel =
      "Unverified assistance status label (no authorised Regulation 19 determination recorded)";
    obligationNotice =
      `Status '${rawStatus}' lacks an authorised Regulation 19 determination (authorisedDetermination: false) and is not treated as approved government assistance. Regulation 18(1) & (2) reference calculation remains non-authoritative.`;
  } else if (hasExplicitNoEarnedIncomeDeclaration) {
    pathway = "REGULATION_18_REFERENCE_ZERO_EARNINGS_SCREENING_REQUIRED";
    obligationLabel =
      "Explicit zero declared earned income — Regulation 18(2) mathematical reference only (separate Regulation 19 assistance screening required)";
    obligationNotice =
      "Zero declared earned income yields the KSh 300/month mathematical floor under Regulation 18(2), which does NOT establish indigence or deny Regulation 19 financial assistance. Whether the household falls under Regulation 19 requires an authorised Regulation 21(6) Fifth Schedule means-testing determination.";
  } else if (zeroIncomeClassification === "ZERO_BASE_AFTER_DEDUCTIONS") {
    pathway = "REGULATION_18_REFERENCE_ZERO_CALCULATED_BASE";
    obligationLabel =
      "Zero calculated contribution base after deductions — Regulation 18(2) mathematical reference only";
    obligationNotice =
      "Earned income was reported, and illustrative deductions reduced the evaluated contribution base to KSh 0 (this is NOT a zero-earned-income declaration). The KSh 300/month Regulation 18(2) mathematical floor does not establish indigence or Regulation 19 assistance eligibility.";
  } else if (zeroIncomeClassification === "ZERO_CALCULATED_BASE_NO_DECLARATION") {
    pathway = "REGULATION_18_REFERENCE_ZERO_CALCULATED_BASE";
    obligationLabel =
      "Zero calculated contribution base (no explicit zero-earned-income declaration) — Regulation 18(2) mathematical reference only";
    obligationNotice =
      "The evaluated contribution base is KSh 0 without an explicit zero-earned-income declaration. This mathematical floor under Regulation 18(2) does not establish indigence or Regulation 19 assistance eligibility.";
  } else if (isMissingOrInvalidBase) {
    pathway = "REGULATION_18_REFERENCE_MISSING_OR_INVALID_BASE";
    obligationLabel =
      "Contribution base missing or invalid — Regulation 18(1) & (2) reference cannot be established";
    obligationNotice =
      "Missing, null, or invalid income data is never coerced to zero and does not produce a minimum contribution or indigence screening outcome.";
  }

  return {
    status: rawStatus,
    pathway,
    isAssessmentBlocked: false,
    zeroIncomeClassification,
    hasExplicitNoEarnedIncomeDeclaration,
    hasZeroCalculatedBase,
    isAssistanceRequested,
    isAssistanceDeterminationPending,
    isGovernmentAssistanceApproved,
    authorisedDetermination,
    approvalProvenanceStatus,
    requiresAssistanceDisclaimer,
    isMemberPaymentObligationEstablished: false,
    obligationLabel,
    obligationNotice,
    limitationNote
  };
}

/**
 * Pure presentation helper for illustrative USSD / summary contribution screens.
 * Never frames a research calculation as a live payment request ("Pay now" /
 * "Due this month") and hides payable amounts when blocked, requested, pending,
 * or covered by an authorised Regulation 19 determination.
 */
export function buildIllustrativeContributionDisplay(
  assessmentResult = {},
  inputs = {},
  options = {}
) {
  const boundary = resolveFinancialAssistanceBoundary(assessmentResult, inputs, options);
  const contribution = resolveAssessmentContribution(assessmentResult, {
    isBlocked: boundary.isAssessmentBlocked
  });

  const suppressAmountDisplay =
    boundary.isAssessmentBlocked ||
    !contribution.isAvailable ||
    boundary.isGovernmentAssistanceApproved ||
    boundary.isAssistanceDeterminationPending ||
    boundary.isAssistanceRequested;

  if (boundary.isAssessmentBlocked) {
    return {
      title: "Illustrative contribution information",
      showAmount: false,
      statusLine: "Assessment pending review — amount unavailable",
      detailLine: boundary.obligationNotice,
      disclaimer: "This is a research prototype, not a live payment request.",
      boundary,
      contribution
    };
  }

  if (boundary.isGovernmentAssistanceApproved) {
    return {
      title: "Illustrative contribution information",
      showAmount: false,
      statusLine: "Government-funded assistance pathway (Regulation 19)",
      detailLine: boundary.obligationNotice,
      disclaimer: "This is a research prototype, not a live payment request.",
      boundary,
      contribution
    };
  }

  if (boundary.isAssistanceDeterminationPending) {
    return {
      title: "Illustrative contribution information",
      showAmount: false,
      statusLine: "Regulation 19 assistance determination pending",
      detailLine: boundary.obligationNotice,
      disclaimer: "This is a research prototype, not a live payment request.",
      boundary,
      contribution
    };
  }

  if (boundary.isAssistanceRequested) {
    return {
      title: "Illustrative contribution information",
      showAmount: false,
      statusLine: "Assistance request recorded (NOT_ASSESSED)",
      detailLine: boundary.obligationNotice,
      disclaimer: "This is a research prototype, not a live payment request.",
      boundary,
      contribution
    };
  }

  if (!contribution.isAvailable || contribution.finalMonthlyEquivalent === null) {
    return {
      title: "Illustrative contribution information",
      showAmount: false,
      statusLine: "Contribution base unavailable",
      detailLine: boundary.obligationNotice,
      disclaimer: "This is a research prototype, not a live payment request.",
      boundary,
      contribution
    };
  }

  const approxPrefix = contribution.isMonthlyEquivalentRounded ? "~" : "";
  const monthlyLabel = contribution.isMonthlyEquivalentRounded
    ? `Estimated monthly equivalent (approx.): ${approxPrefix}${formatKshAmount(contribution.finalMonthlyEquivalent)}/mo (exact: ${formatKshAmount(contribution.exactMonthlyEquivalent)}/mo)`
    : `Estimated monthly equivalent: ${formatKshAmount(contribution.finalMonthlyEquivalent)}/mo`;

  return {
    title: "Illustrative contribution information",
    showAmount: !suppressAmountDisplay,
    monthlyEquivalent: contribution.finalMonthlyEquivalent,
    authoritativeAnnualContribution: contribution.authoritativeAnnualContribution,
    isMonthlyEquivalentRounded: contribution.isMonthlyEquivalentRounded,
    statusLine: contribution.minimumContributionFloorApplied
      ? "Regulation 18(2) minimum floor reference"
      : "Regulation 18(1) rate reference",
    monthlyLabel,
    annualLabel: `Reference annual amount: ${formatKshAmount(contribution.authoritativeAnnualContribution)}/yr`,
    detailLine: boundary.obligationLabel,
    disclaimer: "This is a research calculation, not a live payment request.",
    boundary,
    contribution
  };
}
