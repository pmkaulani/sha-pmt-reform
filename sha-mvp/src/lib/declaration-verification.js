/**
 * Declaration verification and reconciliation helpers for the SHA research prototype.
 *
 * All records produced here are synthetic/local demonstration data. This module does
 * not call NRB, KRA, NTSA, BRS, the Land Registry, banks, or mobile-money providers.
 * The fingerprint is a change detector for the browser demo, not a security hash.
 */

export const VERIFICATION_REVIEW_DECISIONS = Object.freeze({
  PENDING: "PENDING",
  ACCEPTED: "ACCEPTED",
  MORE_INFORMATION: "MORE_INFORMATION"
});

export function createInitialDeclarationVerificationState() {
  return {
    noticeAcknowledged: false,
    submittedDeclaration: null,
    declarationVersions: [],
    verificationRunAt: null,
    checks: null,
    mpesa: {
      chamaKsh: 90000,
      loanKsh: 50000,
      remittanceKsh: 40000,
      chamaEvidenceRef: "DEMO-CHAMA-LEDGER-014",
      loanEvidenceRef: "DEMO-LOAN-STATEMENT-008",
      remittanceEvidenceRef: "DEMO-REMITTANCE-003",
      memberExplanation: "These amounts are pass-through chama collections, a loan disbursement and family support, not business sales.",
      responseSubmitted: false,
      reviewerDecision: VERIFICATION_REVIEW_DECISIONS.PENDING,
      reviewerNote: "Check the referenced records before accepting the classification."
    },
    vehicle: {
      disposition: "SOLD_BEFORE_PERIOD",
      memberExplanation: "The motorcycle was sold before the assessment period. The registration record has not yet been updated.",
      evidenceRef: "DEMO-SALE-AGREEMENT-001",
      responseSubmitted: false,
      reviewerDecision: VERIFICATION_REVIEW_DECISIONS.PENDING,
      reviewerNote: "Confirm the sale date and whether it falls before the assessment period."
    },
    reviewerName: "Demonstration Reviewer",
    events: []
  };
}

function cleanNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
}

function safeCopy(value) {
  try {
    return JSON.parse(JSON.stringify(value ?? {}));
  } catch {
    return {};
  }
}

/**
 * A deterministic, non-cryptographic fingerprint. It only detects whether fields
 * changed between the submitted demo snapshot and the currently displayed form.
 */
function canonicalizeForFingerprint(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeForFingerprint);
  }
  if (value && typeof value === "object") {
    return Object.keys(value).sort().reduce((result, key) => {
      const item = value[key];
      if (typeof item !== "undefined") {
        result[key] = canonicalizeForFingerprint(item);
      }
      return result;
    }, {});
  }
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  return value;
}

export function fingerprintDeclaration(value) {
  // Stable key ordering prevents equivalent objects with different insertion order
  // from producing different browser-demo change detectors.
  const serialized = JSON.stringify(canonicalizeForFingerprint(value ?? {}));
  let hash = 2166136261;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return "DEMO-" + (hash >>> 0).toString(16).toUpperCase().padStart(8, "0");
}

export function createDeclarationSnapshot({
  inputs = {},
  annualGrossReceiptsKsh = 0,
  activeScenario = "Custom",
  version = 1,
  submittedAt = new Date().toISOString(),
  hasSourceLevelIncomeBase = false
} = {}) {
  const input = safeCopy(inputs);
  const declaredAssets = Array.isArray(input.assets) ? input.assets.map(String) : [];
  const vehicleTypes = Array.isArray(input.vehicles)
    ? input.vehicles.map((item) => String(item?.type || item?.vehicleType || item?.assetType || "").toUpperCase()).filter(Boolean)
    : [];
  const assetCodes = [...new Set([...declaredAssets, ...vehicleTypes])];

  const snapshotData = {
    activeScenario: String(activeScenario || "Custom"),
    householdHeadPresent: Boolean(String(input.householdHead || "").trim()),
    county: String(input.county || ""),
    headAge: cleanNumber(input.headAge),
    headGender: String(input.headGender || ""),
    householdSize: cleanNumber(input.householdSize),
    dependantCount: input.dependantCount == null ? null : cleanNumber(input.dependantCount),
    declaredAnnualGrossReceiptsKsh: annualGrossReceiptsKsh == null ? null : cleanNumber(annualGrossReceiptsKsh),
    hasSourceLevelIncomeBase: Boolean(hasSourceLevelIncomeBase),
    hasNoEarnedIncome: Boolean(input.hasNoEarnedIncome),
    dwellingType: String(input.dwellingType || ""),
    ownershipStatus: String(input.ownershipStatus || ""),
    monthlyRentKsh: cleanNumber(input.monthlyRent),
    subletIncomeKsh: cleanNumber(input.subletIncome),
    wallMaterial: String(input.wallMaterial || ""),
    roofMaterial: String(input.roofMaterial || ""),
    floorMaterial: String(input.floorMaterial || ""),
    rooms: cleanNumber(input.rooms),
    waterSource: String(input.waterSource || ""),
    sanitationType: String(input.sanitationType || ""),
    cookingEnergy: String(input.cookingEnergy || ""),
    lightingEnergy: String(input.lightingEnergy || ""),
    motorcycleIsCommercial: Boolean(input.motorcycleIsCommercial),
    vehicleType: String(input.vehicleType || ""),
    receivesAid: Boolean(input.receivesAid),
    isRefugee: Boolean(input.isRefugee),
    hasChronicIllness: Boolean(input.hasChronicIllness),
    hasRegisteredDisability: Boolean(input.hasRegisteredDisability),
    commonAssessmentPeriod: safeCopy(
      input.incomeAssessmentSnapshot?.commonAssessmentPeriod ??
      input.commonAssessmentPeriod ??
      null
    ),
    incomeSources: Array.isArray(input.incomeSources) ? input.incomeSources.map((source) => ({
      id: String(source?.id || ""),
      label: String(source?.label || ""),
      sourceType: String(source?.sourceType || ""),
      amountReceivedKsh: source?.amountReceivedKsh ?? null,
      directCostsKsh: source?.directCostsKsh ?? null,
      monthsObserved: source?.monthsObserved ?? null,
      observationStartDate: String(source?.observationStartDate || ""),
      observationEndDate: String(source?.observationEndDate || ""),
      openingStockKsh: source?.openingStockKsh ?? null,
      closingStockKsh: source?.closingStockKsh ?? null,
      // Duplicate claims alter the amount entering the income base and must
      // always invalidate an already-submitted declaration snapshot.
      includedInSourceId: source?.includedInSourceId == null ? null : String(source.includedInSourceId),
      overlapAmountKsh: source?.overlapAmountKsh ?? null,
      alreadyIncludedElsewhere: Boolean(source?.alreadyIncludedElsewhere),
      // Reimbursement linkage and classification affect double-counting controls.
      targetSourceId: source?.targetSourceId == null ? null : String(source.targetSourceId),
      reimbursementTargetSourceId: source?.reimbursementTargetSourceId == null ? null : String(source.reimbursementTargetSourceId),
      isPersonalReimbursement: Boolean(source?.isPersonalReimbursement),
      reimbursementCategory: String(source?.reimbursementCategory || ""),
      isSeasonal: Boolean(source?.isSeasonal),
      isActive: source?.isActive !== false,
      inactiveReason: String(source?.inactiveReason || ""),
      provenance: String(source?.provenance || ""),
      expenses: Array.isArray(source?.expenses) ? source.expenses.map((expense) => ({
        id: String(expense?.id || ""),
        category: String(expense?.category || ""),
        amountKsh: expense?.amountKsh ?? null,
        isAllowablePrototype: expense?.isAllowablePrototype ?? null,
        description: String(expense?.description || "")
      })) : []
    })) : [],
    declaredAssetCodes: assetCodes,
    vehicles: Array.isArray(input.vehicles) ? input.vehicles.map((vehicle) => ({
      type: String(vehicle?.type || vehicle?.vehicleType || vehicle?.assetType || "").toUpperCase(),
      ownershipStatus: String(vehicle?.ownershipStatus || vehicle?.status || ""),
      use: String(vehicle?.use || vehicle?.purpose || ""),
      isCommercial: Boolean(vehicle?.isCommercial)
    })) : [],
    landAcreage: cleanNumber(input.landAcreage),
    landParcels: Array.isArray(input.landParcels) ? input.landParcels.map((parcel) => ({
      acreage: cleanNumber(parcel?.acreage ?? parcel?.sizeAcres),
      use: String(parcel?.use || parcel?.landUse || ""),
      ownershipStatus: String(parcel?.ownershipStatus || parcel?.status || ""),
      isProductive: Boolean(parcel?.isProductive)
    })) : [],
    rentalProperties: Array.isArray(input.rentalProperties) ? input.rentalProperties.map((property) => ({
      monthlyRentKsh: cleanNumber(property?.monthlyRentKsh ?? property?.monthlyRent),
      vacancyMonths: cleanNumber(property?.vacancyMonths),
      ownershipSharePercent: cleanNumber(property?.ownershipSharePercent),
      isJointlyOwned: Boolean(property?.isJointlyOwned)
    })) : [],
    livestockCount: cleanNumber(input.livestockCount),
    saccoShareCapitalKsh: cleanNumber(input.saccoShareCapital),
    monthlyMpesaActivityKsh: cleanNumber(input.grossMpesaMonthly),
    mpesaTransactionCount: cleanNumber(input.transactionCount),
    retainedBalanceKsh: cleanNumber(input.avgRetainedBalance),
    lowSeasonRetainedBalanceKsh: cleanNumber(input.lowSeasonRetainedBalance),
    diasporaRemittancesKsh: cleanNumber(input.diasporaRemittances),
    fulizaDefaultsKsh: cleanNumber(input.fulizaDefaults),
    hasSaccoAccount: Boolean(input.hasSaccoAccount),
    isGroupTreasurer: Boolean(input.isGroupTreasurer),
    isSeasonalWorker: Boolean(input.isSeasonalWorker),
    kraPinType: String(input.kraPinType || ""),
    consentWithheld: Boolean(input.consentWithheld)
  };

  return {
    version: Math.max(1, cleanNumber(version)),
    submittedAt,
    snapshotData,
    fingerprint: fingerprintDeclaration(snapshotData),
    disclaimer: "LOCAL DEMONSTRATION SNAPSHOT — NOT AN OFFICIAL SHA RECORD"
  };
}

/**
 * Returns illustrative source checks for a controlled, synthetic demonstration.
 * The KSh 180,000 transaction difference and sample motorcycle are fixed fixtures,
 * not live source records and not findings about the selected household.
 */
export function buildDemoVerificationChecks(declarationSnapshot) {
  const data = declarationSnapshot?.snapshotData || {};
  const hasSourceLevelIncomeBase = data.hasSourceLevelIncomeBase === true;
  const declaredGross = !hasSourceLevelIncomeBase || data.declaredAnnualGrossReceiptsKsh == null
    ? null
    : cleanNumber(data.declaredAnnualGrossReceiptsKsh);
  const assetCodes = Array.isArray(data.declaredAssetCodes) ? data.declaredAssetCodes : [];
  const declaredVehicleCount = assetCodes.filter((code) => ["MOTORCYCLE", "CAR"].includes(String(code).toUpperCase())).length;
  const declaredMotorcycleCount = assetCodes.filter((code) => String(code).toUpperCase() === "MOTORCYCLE").length;
  const motorcycleMatches = declaredMotorcycleCount === 1;
  const mpesaDifference = hasSourceLevelIncomeBase ? 180000 : null;

  return {
    identity: {
      status: "MATCHED",
      token: "DEMO-ID-0421",
      source: "National identity register (simulated)",
      declaredHouseholdMembers: cleanNumber(data.householdSize),
      linkedHouseholdMembers: cleanNumber(data.householdSize),
      householdLinkageStatus: "SIMULATED_MATCH",
      detail: "The synthetic identity token matches the demo household-head record. The fixture also illustrates member-count linkage only; it does not independently verify each dependant or relationship. No real national ID number or biometric is used."
    },
    mpesa: {
      status: hasSourceLevelIncomeBase ? "RECONCILIATION_REQUIRED" : "BASE_NOT_DECLARED",
      source: "Member-supplied transaction summary (simulated)",
      declaredGrossReceiptsKsh: declaredGross,
      observedIncomingKsh: hasSourceLevelIncomeBase ? declaredGross + mpesaDifference : null,
      differenceKsh: mpesaDifference,
      detail: hasSourceLevelIncomeBase
        ? "Fixed synthetic comparison for the same illustrative reporting window. Incoming money is not automatically treated as earned income. Transfers, loans, refunds and group collections must be classified."
        : "No source-level gross-receipts declaration is available for this profile. A profile-only net estimate must not be compared to transaction credits as if it were gross sales. Add a source ledger or explicitly declare zero earned income first."
    },
    ntsa: {
      status: motorcycleMatches ? "MATCHED" : "POSSIBLE_MISMATCH",
      source: "NTSA vehicle record (simulated)",
      linkedVehicleCount: 1,
      declaredVehicleCount,
      declaredMotorcycleCount,
      discrepancy: !motorcycleMatches,
      detail: motorcycleMatches
        ? "The demo household lists one motorcycle, matching the one synthetic motorcycle registration record. This is an illustrative category match only."
        : "The synthetic register returns one motorcycle record linked to the demo identity token, while the declaration lists " + declaredMotorcycleCount + " motorcycle(s). This requires explanation; it does not establish income or fraud."
    },
    kra: {
      status: "NOT_CONNECTED",
      source: "KRA (not queried)",
      detail: "No KRA record is accessed in this prototype. No record or tax return must never be interpreted as proof of zero informal income."
    },
    businessRegistry: {
      status: "NOT_CONNECTED",
      source: "Business Registration Service (not queried)",
      detail: "Registration can corroborate a legal business link, but absence from the register does not prove that an informal business does not exist."
    },
    landRegistry: {
      status: "NOT_CONNECTED",
      source: "Land Registry (not queried)",
      detail: "A title can corroborate registered ownership, but land ownership alone does not establish current cash income, productive use or rental receipts."
    }
  };
}

export function validateMpesaReconciliation(response = {}, differenceKsh = 0) {
  const fields = [
    ["chamaKsh", "chamaEvidenceRef", "Chama / group collections"],
    ["loanKsh", "loanEvidenceRef", "Loan disbursements"],
    ["remittanceKsh", "remittanceEvidenceRef", "Family remittances"]
  ];
  const errors = [];
  let classifiedTotalKsh = 0;

  for (const [amountKey, evidenceKey, label] of fields) {
    const raw = response[amountKey];
    const amount = raw === "" || raw == null ? 0 : Number(raw);
    if (!Number.isFinite(amount) || amount < 0) {
      errors.push(label + " must be a valid non-negative amount.");
      continue;
    }
    classifiedTotalKsh += Math.round(amount);
    if (amount > 0 && !String(response[evidenceKey] || "").trim()) {
      errors.push("Add an evidence reference for " + label.toLowerCase() + ".");
    }
  }

  const remainingKsh = Math.round(differenceKsh - classifiedTotalKsh);
  if (remainingKsh !== 0) {
    errors.push(
      remainingKsh > 0
        ? "KSh " + remainingKsh.toLocaleString("en-KE") + " of the difference is still unexplained."
        : "The proposed non-income classifications exceed the difference by KSh " + Math.abs(remainingKsh).toLocaleString("en-KE") + "."
    );
  }

  if (!String(response.memberExplanation || "").trim()) {
    errors.push("Explain why the listed amounts are not business receipts.");
  }

  return {
    isValid: errors.length === 0,
    errors,
    classifiedTotalKsh,
    remainingKsh
  };
}

export function validateVehicleExplanation(response = {}) {
  const allowed = ["SOLD_BEFORE_PERIOD", "CURRENTLY_OWNED", "REGISTERED_IN_ERROR", "OTHER"];
  const errors = [];
  if (!allowed.includes(response.disposition)) {
    errors.push("Select how the motorcycle record should be treated.");
  }
  if (!String(response.memberExplanation || "").trim()) {
    errors.push("Explain the vehicle record.");
  }
  if (!String(response.evidenceRef || "").trim()) {
    errors.push("Add a supporting evidence reference, such as a sale agreement or logbook reference.");
  }
  return { isValid: errors.length === 0, errors };
}

export function getVerificationReadiness({ state = {}, currentFingerprint = "" } = {}) {
  const snapshot = state.submittedDeclaration;
  if (!snapshot) {
    return { isReady: false, status: "DECLARATION_NOT_SUBMITTED", reason: "Submit and lock a declaration version before any source checks are run." };
  }
  if (snapshot.fingerprint !== currentFingerprint) {
    return { isReady: false, status: "DECLARATION_CHANGED", reason: "The current form differs from the submitted version. Submit a new version; earlier checks must not be reused." };
  }
  if (!state.verificationRunAt || !state.checks) {
    return { isReady: false, status: "CHECKS_NOT_RUN", reason: "Run the simulated identity and source checks for this declaration version." };
  }
  if (state.checks.identity?.status !== "MATCHED") {
    return { isReady: false, status: "IDENTITY_REVIEW_REQUIRED", reason: "Identity linkage has not been confirmed. Route the case for manual identity review." };
  }
  if (state.checks.mpesa?.status === "BASE_NOT_DECLARED") {
    return { isReady: false, status: "DECLARATION_BASE_REQUIRED", reason: "A source-level gross-receipts ledger or an explicit zero-earned-income declaration is required. Do not infer zero turnover from a profile-only estimate." };
  }
  if (state.checks.mpesa?.differenceKsh > 0) {
    if (!state.mpesa?.responseSubmitted || state.mpesa?.reviewerDecision !== VERIFICATION_REVIEW_DECISIONS.ACCEPTED) {
      return { isReady: false, status: "INCOME_RECONCILIATION_REQUIRED", reason: "The transaction difference needs a complete member explanation and a recorded reviewer decision before calculation." };
    }
  }
  if (state.checks.ntsa?.discrepancy) {
    if (!state.vehicle?.responseSubmitted || state.vehicle?.reviewerDecision !== VERIFICATION_REVIEW_DECISIONS.ACCEPTED) {
      return { isReady: false, status: "ASSET_RECONCILIATION_REQUIRED", reason: "The vehicle-record difference needs a member explanation, evidence reference and reviewer decision before calculation." };
    }
  }
  return { isReady: true, status: "VERIFICATION_COMPLETE", reason: "The demonstration checks have been reconciled and reviewer decisions recorded for this declaration version." };
}

export function createVerificationAuditEvent({ type, actor, detail, at = new Date().toISOString() } = {}) {
  return {
    eventId: "DEMO-EVENT-" + at.replace(/[^0-9]/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 7).toUpperCase(),
    type: String(type || "UNSPECIFIED"),
    actor: String(actor || "Demonstration user"),
    detail: String(detail || ""),
    occurredAt: at,
    disclaimer: "LOCAL SESSION EVENT — NOT A SECURE OR OFFICIAL SHA AUDIT LOG"
  };
}
