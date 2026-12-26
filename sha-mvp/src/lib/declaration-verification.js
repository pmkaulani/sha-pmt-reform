/**
 * Local Declaration Verification & Change Detector
 *
 * IMPORTANT BOUNDARY:
 * This module implements a deterministic client-side SHA-256 fingerprint used
 * strictly as a local demonstration change detector. It is NOT a signed record,
 * server-authenticated integrity mechanism, or live SHA verification.
 * Production integrity requires server-side authenticated records with
 * appropriate HMAC or digital signature controls.
 */

import { DEFAULT_COMMON_ASSESSMENT_PERIOD } from "./household-income.js";
import { sha256Hex } from "./hash.js";
import {
  CURRENT_DECLARED_INCOME_MODEL_ID,
  CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION
} from "./model-versions-constants.js";
import {
  normalizeOptionalDataSharingChoice,
  deriveLegacyConsentWithheld
} from "./privacy-preferences.js";

export const DECLARATION_VERIFICATION_DISCLAIMER =
  "Local demonstration change detector only (client-side SHA-256 digest with DEMO- prefix). Not a signed record, server-authenticated integrity mechanism, or live SHA verification.";

export function canonicalizeForFingerprint(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeForFingerprint);
  }
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((result, key) => {
        if (value[key] !== undefined) {
          result[key] = canonicalizeForFingerprint(value[key]);
        }
        return result;
      }, {});
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    return null;
  }
  return value;
}

export function fingerprintDeclaration(value) {
  const serialized = JSON.stringify(canonicalizeForFingerprint(value ?? {}));
  // Full SHA-256 digest, not a shortened prefix.
  // DEMO identifies this as a prototype fingerprint, not a signed record.
  return `DEMO-${sha256Hex(serialized).toUpperCase()}`;
}

function normalizeExpenseSnapshot(expense) {
  return {
    id: expense?.id ?? null,
    category: expense?.category ?? "",
    amountKsh: expense?.amountKsh ?? null,
    description: expense?.description || ""
  };
}

function normalizeIncomeSourceSnapshot(source) {
  return {
    id: source?.id ?? null,
    sourceType: source?.sourceType ?? "",
    label: source?.label || "",
    amountReceivedKsh: source?.amountReceivedKsh ?? null,
    directCostsKsh: source?.directCostsKsh ?? null,
    observationStartDate: source?.observationStartDate ?? null,
    observationEndDate: source?.observationEndDate ?? null,
    monthsObserved: source?.monthsObserved ?? null,
    manuallyEditedDuration: Boolean(source?.manuallyEditedDuration),
    openingStockKsh: source?.openingStockKsh ?? null,
    closingStockKsh: source?.closingStockKsh ?? null,
    expenses: Array.isArray(source?.expenses)
      ? source.expenses.map(normalizeExpenseSnapshot)
      : [],
    includedInSourceId: source?.includedInSourceId ?? null,
    overlapAmountKsh: source?.overlapAmountKsh ?? null,
    alreadyIncludedElsewhere: Boolean(source?.alreadyIncludedElsewhere),
    targetSourceId: source?.targetSourceId ?? null,
    reimbursementTargetSourceId: source?.reimbursementTargetSourceId ?? null,
    linkedExpenseIds: Array.isArray(source?.linkedExpenseIds)
      ? [...source.linkedExpenseIds].map(String).sort()
      : [],
    isPersonalReimbursement: Boolean(source?.isPersonalReimbursement),
    reimbursementCategory: source?.reimbursementCategory || "",
    isSeasonal: Boolean(source?.isSeasonal),
    isActive: source?.isActive !== false,
    inactiveReason: source?.inactiveReason || "",
    isCustodialVerified: source?.isCustodialVerified ?? null,
    chamaSubType: source?.chamaSubType || ""
  };
}

function normalizeReviewDecisions(
  demonstrationFlowDecisions,
  calculationResult,
  demonstrationOverlapDecisions = null,
  demonstrationCostEvidenceDecisions = null
) {
  const toDecisionList = (map) => {
    const cleanMap =
      map && typeof map === "object" && !Array.isArray(map) ? map : {};
    return Object.keys(cleanMap)
      .sort()
      .map((key) => {
        const dec = cleanMap[key];
        return {
          flowId: dec?.flowId ?? dec?.sourceId ?? key,
          decisionId: dec?.decisionId ?? null,
          status: dec?.status ?? null,
          outcome: dec?.outcome ?? null,
          demonstrationReviewerLabel: dec?.reviewerSubject ?? null,
          decidedAt: dec?.decidedAt ?? null,
          reviewBasis: dec?.reviewBasis ?? null,
          mode: dec?.mode ?? null,
          authoritative: false,
        };
      });
  };

  const decisions = toDecisionList(demonstrationFlowDecisions);
  const overlapDecisions = toDecisionList(demonstrationOverlapDecisions);
  const costEvidenceDecisions = toDecisionList(demonstrationCostEvidenceDecisions);

  const outcomes = Array.isArray(calculationResult?.lines)
    ? calculationResult.lines
        .filter(
          (line) =>
            line.flowReviewStatus ||
            line.reviewDecisionId ||
            line.requiresFlowReview ||
            line.duplicateReviewStatus ||
            (line.costEvidenceVerificationStatus &&
              line.costEvidenceVerificationStatus !== "NOT_REQUIRED")
        )
        .map((line) => ({
          sourceId: line.sourceId ?? null,
          flowReviewStatus: line.flowReviewStatus ?? null,
          flowReviewReason: line.flowReviewReason ?? null,
          duplicateReviewStatus: line.duplicateReviewStatus ?? null,
          costEvidenceVerificationStatus: line.costEvidenceVerificationStatus ?? null,
          classificationCode: line.classificationCode ?? null,
          earnedBaseTreatment: line.earnedBaseTreatment ?? null,
          reviewDecisionId: line.reviewDecisionId ?? null,
          verificationProvenance: line.verificationProvenance ?? null,
          authoritative: line.authoritative === true,
        }))
    : [];

  return {
    decisions,
    overlapDecisions,
    costEvidenceDecisions,
    outcomes,
  };
}

function normalizeAssessmentPeriod(period) {
  const effective = period || DEFAULT_COMMON_ASSESSMENT_PERIOD;
  return {
    startDate: effective.startDate ?? null,
    endDate: effective.endDate ?? null,
    windowMonths: effective.windowMonths ?? 12,
    basis: effective.basis ?? null,
    timezone: effective.timezone ?? "Africa/Nairobi",
    enforceReferenceWindow: Boolean(effective.enforceReferenceWindow)
  };
}

export function buildDeclarationVerificationPayload({
  inputs = {},
  commonAssessmentPeriod = null,
  adminParams = {},
  demonstrationFlowDecisions = null,
  demonstrationOverlapDecisions = null,
  demonstrationCostEvidenceDecisions = null,
  calculationResult = null,
  modelVersion = CURRENT_DECLARED_INCOME_MODEL_ID,
  calculationVersion = CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION
} = {}) {
  // Retain the complete incomeSources objects in the canonical snapshot so
  // any newly added calculation-affecting fields are never omitted.
  const incomeSources = Array.isArray(inputs?.incomeSources)
    ? inputs.incomeSources
    : [];
  // Only explicitly supplied demonstration/test arguments may enter
  // this snapshot. Never read reviewer decisions from member inputs.
  const effectiveDecisions = demonstrationFlowDecisions ?? null;
  const effectiveOverlapDecisions = demonstrationOverlapDecisions ?? null;
  const effectiveCostEvidenceDecisions = demonstrationCostEvidenceDecisions ?? null;
  const effectiveCalculationResult = calculationResult ?? null;

  return canonicalizeForFingerprint({
    versions: {
      modelVersion,
      calculationVersion,
      enableExperimentalPolicyAdjustments:
        adminParams?.enableExperimentalPolicyAdjustments === true,
      policyParameters: {
        tier1CostOfLiving: adminParams?.tier1CostOfLiving ?? null,
        tier2CostOfLiving: adminParams?.tier2CostOfLiving ?? null,
        ruralCostOfLiving: adminParams?.ruralCostOfLiving ?? null,
        urbanCostOfLiving: adminParams?.urbanCostOfLiving ?? null,
        tier1RentCap: adminParams?.tier1RentCap ?? null,
        tier2RentCap: adminParams?.tier2RentCap ?? null,
        ruralRentCap: adminParams?.ruralRentCap ?? null,
        triangulationOffline: Boolean(adminParams?.triangulationOffline)
      }
    },
    commonAssessmentPeriod: normalizeAssessmentPeriod(commonAssessmentPeriod),
    householdIncomeInputs: {
      hasNoEarnedIncome: Boolean(inputs?.hasNoEarnedIncome),
      monthlyNetEarnedIncome: inputs?.monthlyNetEarnedIncome ?? null,
      allowDemoDirectEntry: Boolean(inputs?.allowDemoDirectEntry),
      householdSize: inputs?.householdSize ?? null,
      dependantCount: inputs?.dependantCount ?? null,
      county: inputs?.county ?? null,
      ownershipStatus: inputs?.ownershipStatus ?? null,
      monthlyRent: inputs?.monthlyRent ?? null,
      hasChronicIllness: Boolean(inputs?.hasChronicIllness),
      hasRegisteredDisability: Boolean(inputs?.hasRegisteredDisability),
      receivesAid: Boolean(inputs?.receivesAid),
      isRefugee: Boolean(inputs?.isRefugee),
      headAge: inputs?.headAge ?? null,
      headGender: inputs?.headGender ?? null,
      consentWithheld: deriveLegacyConsentWithheld(
        normalizeOptionalDataSharingChoice(inputs),
        inputs?.hasPriorOptionalConsentRecord === true
      ),
      optionalDataSharingChoice: normalizeOptionalDataSharingChoice(inputs),
      hasPriorOptionalConsentRecord: Boolean(inputs?.hasPriorOptionalConsentRecord),
      memberAssistanceRequested: Boolean(inputs?.memberAssistanceRequested || inputs?.requestAssistance),
      isSeasonalWorker: Boolean(inputs?.isSeasonalWorker),
      lowSeasonRetainedBalance: inputs?.lowSeasonRetainedBalance ?? null,
      isGroupTreasurer: Boolean(inputs?.isGroupTreasurer),
      avgRetainedBalance: inputs?.avgRetainedBalance ?? null,
      grossMpesaMonthly: inputs?.grossMpesaMonthly ?? null,
      transactionCount: inputs?.transactionCount ?? null,
      fulizaDefaults: inputs?.fulizaDefaults ?? null,
      diasporaRemittances: inputs?.diasporaRemittances ?? null,
      hasSaccoAccount: Boolean(inputs?.hasSaccoAccount),
      saccoShareCapital: inputs?.saccoShareCapital ?? null,
      kraPinType: inputs?.kraPinType ?? null,
      isNtsaVerified: Boolean(inputs?.isNtsaVerified),
      assets: Array.isArray(inputs?.assets) ? inputs.assets : [],
      vehicles: Array.isArray(inputs?.vehicles) ? inputs.vehicles : [],
      motorcycles: Array.isArray(inputs?.motorcycles) ? inputs.motorcycles : [],
      landParcels: Array.isArray(inputs?.landParcels) ? inputs.landParcels : [],
      landAcreage: inputs?.landAcreage ?? null,
      livestockCount: inputs?.livestockCount ?? null,
      rentalProperties: Array.isArray(inputs?.rentalProperties)
        ? inputs.rentalProperties
        : []
    },
    incomeSources,
    // Separate record for independently supplied review decisions & guard outcomes
    reviewDecisions: normalizeReviewDecisions(
      effectiveDecisions,
      effectiveCalculationResult,
      effectiveOverlapDecisions,
      effectiveCostEvidenceDecisions
    )
  });
}

export function createDeclarationVerificationRecord(params = {}) {
  const payload = canonicalizeForFingerprint(buildDeclarationVerificationPayload(params));
  const fingerprint = fingerprintDeclaration(payload);
  return {
    fingerprint,
    snapshot: payload,
    verifiedAt: new Date().toISOString(),
    status: "LOCAL_CHANGE_DETECTOR_CONFIRMED",
    isCryptographicProof: false,
    securityDisclaimer: DECLARATION_VERIFICATION_DISCLAIMER
  };
}

export function checkDeclarationVerificationStatus(verifiedRecord, currentParams = {}) {
  const currentPayload = buildDeclarationVerificationPayload(currentParams);
  const currentFingerprint = fingerprintDeclaration(currentPayload);

  if (!verifiedRecord || !verifiedRecord.fingerprint) {
    return {
      isVerified: false,
      isMatch: false,
      status: "NOT_YET_CONFIRMED",
      verifiedFingerprint: null,
      currentFingerprint,
      reason: "Declaration has not been confirmed on the verification step yet.",
      securityDisclaimer: DECLARATION_VERIFICATION_DISCLAIMER
    };
  }

  const isMatch = verifiedRecord.fingerprint === currentFingerprint;
  return {
    isVerified: isMatch,
    isMatch,
    status: isMatch
      ? "MATCHES_CONFIRMED_DECLARATION"
      : "INVALIDATED_BY_SUBSEQUENT_EDIT",
    verifiedFingerprint: verifiedRecord.fingerprint,
    currentFingerprint,
    reason: isMatch
      ? "Current declaration inputs match the confirmed snapshot fingerprint."
      : "A calculation-affecting input or assessment period changed after confirmation. Re-confirmation is required.",
    securityDisclaimer: DECLARATION_VERIFICATION_DISCLAIMER
  };
}
