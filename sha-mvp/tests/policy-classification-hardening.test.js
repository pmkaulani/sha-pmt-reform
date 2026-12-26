import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  PRESETS,
  analyzeSector,
  calculateProposedModel,
  calculateCurrentModelContribution,
  OPTIONAL_DATA_SHARING_CHOICES,
  OPTIONAL_SHARING_SERVICE_CONFIGURED,
  OPTIONAL_DATA_SHARING_SECTION_TITLE,
  OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE,
  PROCESSING_OBJECTION_DEMO_NOTICE,
  REVIEW_ROUTING_STATUSES,
  deriveLegacyConsentWithheld,
  resolvePrivacyPreferenceState,
  buildUpdatedPrivacyPreferenceFields,
  createAuditRecord
} from "../src/lib/AlgorithmSimulation.js";
import { AUDIT_RETENTION_NOTICE } from "../src/lib/Logger.js";
import {
  buildDeclarationVerificationPayload,
  createDeclarationVerificationRecord,
  checkDeclarationVerificationStatus,
  fingerprintDeclaration
} from "../src/lib/declaration-verification.js";
import { HISTORICAL_ORIGINAL_AGI_MODEL_ID } from "../src/lib/model-versions-constants.js";

// Canonical LF-normalized SHA-256 (Windows CRLF checkout: 4A2BE4D7583E57AB8D013784C30F96A0602BEDCB7A8E7E752D47C969B70D28D7)
const EXPECTED_ORIGINAL_AGI_SHA256 =
  "8D6FB8E4FABF10432D7094CC35E9C8BB509AF51F6D8B4C6427CF147057A683EC";
import {
  calculateHouseholdIncome,
  DEFAULT_COMMON_ASSESSMENT_PERIOD
} from "../src/lib/household-income.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";
import { buildReceiptViewModel } from "../src/presentation/receipt-view-model.js";
import { formatV3TextStatement } from "../src/presentation/v3-statement-formatter.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SRC_ROOT = path.resolve(__dirname, "..", "src");

function makeFullYearSource(id, sourceType, label, amountReceivedKsh, directCostsKsh = 0) {
  return {
    id,
    sourceType,
    label,
    amountReceivedKsh,
    directCostsKsh,
    monthsObserved: 12,
    observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
    observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
    isActive: true
  };
}

// =========================================================================
// 1. LIVELIHOOD CLASSIFIER TESTS
// =========================================================================
test("Livelihood: vehicle + retained balance > 20,000 + zero Fuliza defaults does NOT infer Salaried Employment", () => {
  const sector = analyzeSector({
    ...PRESETS[1].inputs,
    vehicles: [{ type: "SALOON_CAR" }],
    avgRetainedBalance: 55000,
    fulizaDefaults: 0,
    grossMpesaMonthly: 0,
    monthlyNetEarnedIncome: null,
    incomeSources: []
  });

  assert.notEqual(sector.sector, "Salaried Employment");
  assert.equal(sector.sectorScore, null);
  assert.equal(sector.sustainability, null);
  assert.equal(sector.resilienceClassification, null);
  assert.deepEqual(sector.vulnerabilities, []);
  assert.deepEqual(sector.opportunities, []);
  assert.equal(sector.externalVerification, "NOT_CONNECTED");
});

test("Livelihood: KRA BUSINESS PIN without business income source does NOT claim business income", () => {
  const sector = analyzeSector({
    ...PRESETS[1].inputs,
    kraPinType: "BUSINESS",
    monthlyNetEarnedIncome: null,
    incomeSources: []
  });

  assert.equal(sector.status, "NOT_SPECIFIED");
  assert.equal(sector.summaryLabel, "Not specified");
  assert.equal(sector.sourceCount, 0);
  assert.equal(sector.livelihoodSources.length, 0);
});

test("Livelihood: land and livestock ownership alone without declared agricultural/livestock earnings do NOT infer farming", () => {
  const sector = analyzeSector({
    ...PRESETS[1].inputs,
    landAcreage: 12,
    landParcels: [{ acres: 12, isAsal: false }],
    livestockCount: 25,
    monthlyNetEarnedIncome: null,
    incomeSources: []
  });

  assert.equal(sector.status, "NOT_SPECIFIED");
  assert.equal(sector.sourceCount, 0);
  assert.ok(!sector.summaryLabel.includes("Agriculture"));
  assert.ok(!sector.summaryLabel.includes("Livestock"));
});

test("Livelihood: explicit EMPLOYMENT_WAGES produces member-reported descriptive employment category (unverified)", () => {
  const sources = [
    makeFullYearSource("s-wage", "EMPLOYMENT_WAGES", "Shop assistant wage", 240000, 0)
  ];
  const snapshot = calculateHouseholdIncome(sources, DEFAULT_COMMON_ASSESSMENT_PERIOD);
  const sector = analyzeSector({
    ...PRESETS[1].inputs,
    incomeSources: sources,
    incomeAssessmentSnapshot: snapshot
  });

  assert.equal(sector.status, "MEMBER_DECLARED");
  assert.equal(sector.sourceCount, 1);
  assert.equal(sector.livelihoodSources[0].sourceType, "EMPLOYMENT_WAGES");
  assert.equal(sector.livelihoodSources[0].provenance, "MEMBER_DECLARED");
  assert.equal(sector.livelihoodSources[0].assessmentStatus, "FULL_ANNUAL");
  assert.equal(sector.externalVerification, "NOT_CONNECTED");
  assert.equal(sector.sectorScore, null);
});

test("Livelihood: multiple simultaneous livelihoods (farming + casual employment + small business) are all preserved", () => {
  const sources = [
    makeFullYearSource("s-farm", "AGRICULTURE", "Maize harvest sales", 120000, 20000),
    makeFullYearSource("s-casual", "CASUAL_LABOUR", "Seasonal loading work", 72000, 0),
    makeFullYearSource("s-biz", "SELF_EMPLOYMENT", "Retail kiosk", 300000, 180000)
  ];
  const snapshot = calculateHouseholdIncome(sources, DEFAULT_COMMON_ASSESSMENT_PERIOD);
  const sector = analyzeSector({
    ...PRESETS[0].inputs,
    incomeSources: sources,
    incomeAssessmentSnapshot: snapshot
  });

  assert.equal(sector.status, "MEMBER_DECLARED");
  assert.equal(sector.sourceCount, 3);
  const types = sector.livelihoodSources.map((item) => item.sourceType);
  assert.ok(types.includes("AGRICULTURE"));
  assert.ok(types.includes("CASUAL_LABOUR"));
  assert.ok(types.includes("SELF_EMPLOYMENT"));
  assert.equal(sector.sectorScore, null);
  assert.equal(sector.resilienceClassification, null);
});

test("Livelihood: missing income source declaration produces 'Not specified' and explicit zero yields 'No earned livelihood source declared'", () => {
  const missingSector = analyzeSector({
    householdHead: "Anonymous Member",
    incomeSources: [],
    monthlyNetEarnedIncome: null,
    hasNoEarnedIncome: false
  });
  assert.equal(missingSector.summaryLabel, "Not specified");
  assert.equal(missingSector.status, "NOT_SPECIFIED");

  const explicitZeroSector = analyzeSector({
    ...PRESETS[4].inputs,
    hasNoEarnedIncome: true,
    monthlyNetEarnedIncome: 0,
    incomeSources: []
  });
  assert.equal(explicitZeroSector.summaryLabel, "No earned livelihood source declared");
  assert.equal(explicitZeroSector.status, "MEMBER_DECLARED_NO_EARNED_INCOME");
});

// =========================================================================
// 2. CHP & ASSISTANCE ROUTING TESTS
// =========================================================================
test("CHP routing: zero low-season balance, elderly+car, declined consent, and missing digital footprint never trigger automatic CHP referrals", () => {
  const seasonalZero = calculateProposedModel({
    ...PRESETS[1].inputs,
    isSeasonalWorker: true,
    lowSeasonRetainedBalance: 0
  });
  assert.equal(seasonalZero.requiresChpVerification, false);
  assert.equal(seasonalZero.reviewRoutingStatus, REVIEW_ROUTING_STATUSES.NOT_REQUIRED);
  assert.equal(seasonalZero.externalReferralStatus, "EXTERNAL_REFERRAL_NOT_CONNECTED");
  assert.equal(typeof seasonalZero.monthlyContribution, "number");

  const elderlyCar = calculateProposedModel({
    ...PRESETS[4].inputs,
    headAge: 74,
    vehicles: [{ type: "SALOON" }]
  });
  assert.equal(elderlyCar.requiresChpVerification, false);
  assert.equal(elderlyCar.reviewRoutingStatus, REVIEW_ROUTING_STATUSES.NOT_REQUIRED);

  const consentDeclined = calculateProposedModel({
    ...PRESETS[1].inputs,
    optionalDataSharingChoice: OPTIONAL_DATA_SHARING_CHOICES.CONSENT_DECLINED,
    consentWithheld: true
  });
  assert.equal(consentDeclined.requiresChpVerification, false);

  const cashOnly = calculateProposedModel({
    ...PRESETS[1].inputs,
    grossMpesaMonthly: 0,
    avgRetainedBalance: 0,
    transactionCount: 0,
    assets: [],
    kraPinType: null
  });
  assert.equal(cashOnly.requiresChpVerification, false);
  assert.equal(cashOnly.isDigitalGhost, undefined);
});

test("CHP routing: optional memberAssistanceRequested marks MEMBER_ASSISTANCE_REQUESTED with illustrative non-transmitted notice", () => {
  const requested = calculateProposedModel({
    ...PRESETS[1].inputs,
    memberAssistanceRequested: true
  });

  assert.equal(requested.requiresChpVerification, false);
  assert.equal(requested.memberAssistanceRequested, true);
  assert.equal(requested.reviewRoutingStatus, REVIEW_ROUTING_STATUSES.MEMBER_ASSISTANCE_REQUESTED);
  assert.equal(requested.externalReferralStatus, "EXTERNAL_REFERRAL_NOT_CONNECTED");
  assert.match(
    requested.assistancePathwayNotice,
    /Illustrative assistance pathway only — no actual CHP referral has been transmitted/i
  );
});

// =========================================================================
// 3. CONSENT & DPA 2019 TESTS
// =========================================================================
test("DPA 2019: all five optional data-sharing states leave income, AGI, contributions, classification, routing, and assistance identical", () => {
  const baseInputs = {
    ...PRESETS[0].inputs,
    hasPriorOptionalConsentRecord: true,
    memberAssistanceRequested: false
  };
  const choices = Object.values(OPTIONAL_DATA_SHARING_CHOICES);
  const outcomes = choices.map((choice) => {
    const privacyFields = buildUpdatedPrivacyPreferenceFields(baseInputs, choice);
    return calculateProposedModel({
      ...baseInputs,
      ...privacyFields
    });
  });

  const baseline = outcomes[0];

  outcomes.forEach((res, idx) => {
    const choice = choices[idx];
    assert.equal(res.estimatedAnnualIncome, baseline.estimatedAnnualIncome, `${choice} must not alter annualised income`);
    assert.equal(res.adjustedGrossIncome, baseline.adjustedGrossIncome, `${choice} must not alter AGI`);
    assert.equal(res.monthlyContribution, baseline.monthlyContribution, `${choice} must not alter monthly contribution`);
    assert.equal(res.annualContribution, baseline.annualContribution, `${choice} must not alter annual contribution`);
    assert.equal(res.incomeClassification, baseline.incomeClassification, `${choice} must not alter income classification`);
    assert.equal(res.contributionClassification, baseline.contributionClassification, `${choice} must not alter contribution classification`);
    assert.equal(res.reviewRoutingStatus, baseline.reviewRoutingStatus, `${choice} must not alter review routing`);
    assert.equal(res.requiresChpVerification, false, `${choice} must not trigger CHP referral`);
    assert.equal(res.financialAssistanceStatus, "NOT_ASSESSED", `${choice} must not alter Reg 19 status`);
    assert.equal(res.optionalDataSharingChoice, choice);
    assert.equal(res.dataProtectionDeclaration.optionalSharingServiceConfigured, false);
    assert.equal(res.dataProtectionDeclaration.legallyOperativeConsent, false);
    assert.equal(res.dataProtectionDeclaration.isIllustrativePreferenceOnly, true);
    assert.equal(res.dataProtectionDeclaration.affectsCalculatedIncomeOrContribution, false);
    assert.equal(res.dataProtectionDeclaration.processingStoppedAutomatically, false);
    assert.match(res.dataProtectionDeclaration.prototypeNotice, /No optional external data-sharing service is currently connected/i);
    assert.match(res.dataProtectionDeclaration.prototypeLimitation, /No real data-protection request.*submitted to SHA|not submitted to SHA/i);
    assert.match(res.dataProtectionDeclaration.statutoryContext, /Section 26.*Section 32.*Section 35.*Section 36/);
  });
});

test("Privacy consistency: absent optional sharing config, hypothetical preferences, withdrawal guard, objection note, canonical UI state, and Logger metadata", () => {
  assert.equal(OPTIONAL_SHARING_SERVICE_CONFIGURED, false);
  assert.equal(OPTIONAL_DATA_SHARING_SECTION_TITLE, "OPTIONAL DATA SHARING — PROTOTYPE STATUS");

  // 1. Withdrawal cannot complete without a prior consent record
  const noPriorState = resolvePrivacyPreferenceState({
    optionalDataSharingChoice: OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN,
    hasPriorOptionalConsentRecord: false
  });
  assert.equal(noPriorState.withdrawalBlockedNoPriorConsent, true);
  assert.equal(noPriorState.completedWithdrawalRecorded, false);
  assert.equal(noPriorState.legacyConsentWithheld, false);
  assert.equal(noPriorState.effectiveStatus, "WITHDRAWAL_NOT_AVAILABLE_NO_PRIOR_CONSENT");

  const blockedUpdate = buildUpdatedPrivacyPreferenceFields(
    { optionalDataSharingChoice: OPTIONAL_DATA_SHARING_CHOICES.NO_REQUEST_MADE, hasPriorOptionalConsentRecord: false },
    OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN
  );
  assert.equal(blockedUpdate.optionalDataSharingChoice, OPTIONAL_DATA_SHARING_CHOICES.NO_REQUEST_MADE);
  assert.equal(blockedUpdate.consentWithheld, false);

  // 2. Granting hypothetical preference enables withdrawal of that session preference
  const grantedFields = buildUpdatedPrivacyPreferenceFields(
    { optionalDataSharingChoice: OPTIONAL_DATA_SHARING_CHOICES.NO_REQUEST_MADE, hasPriorOptionalConsentRecord: false },
    OPTIONAL_DATA_SHARING_CHOICES.CONSENT_GRANTED
  );
  assert.equal(grantedFields.hasPriorOptionalConsentRecord, true);
  assert.equal(grantedFields.consentWithheld, false);

  const withdrawnFields = buildUpdatedPrivacyPreferenceFields(
    grantedFields,
    OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN
  );
  assert.equal(withdrawnFields.optionalDataSharingChoice, OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN);
  assert.equal(withdrawnFields.consentWithheld, true);
  const withdrawnState = resolvePrivacyPreferenceState(withdrawnFields);
  assert.equal(withdrawnState.completedWithdrawalRecorded, true);
  assert.equal(withdrawnState.legallyOperativeConsent, false);

  // 3. Processing objection stays a demonstration-only record and NEVER sets consentWithheld = true
  const objectionFields = buildUpdatedPrivacyPreferenceFields(
    { optionalDataSharingChoice: OPTIONAL_DATA_SHARING_CHOICES.NO_REQUEST_MADE, hasPriorOptionalConsentRecord: false },
    OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED
  );
  assert.equal(objectionFields.consentWithheld, false);
  assert.equal(deriveLegacyConsentWithheld(OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED, true), false);

  const objectionModel = calculateProposedModel({ ...PRESETS[0].inputs, ...objectionFields });
  assert.equal(
    objectionModel.dataProtectionDeclaration.prototypeLimitation,
    "Demonstration record only — not submitted to SHA or the Office of the Data Protection Commissioner."
  );

  // 4. Declaration verification derives canonical consentWithheld consistently
  const verificationPayload = buildDeclarationVerificationPayload({
    inputs: {
      ...PRESETS[0].inputs,
      optionalDataSharingChoice: OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED,
      consentWithheld: true // even if stale legacy field passed, canonical state wins
    },
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    calculationResult: null
  });
  assert.equal(verificationPayload.householdIncomeInputs.optionalDataSharingChoice, OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED);
  assert.equal(verificationPayload.householdIncomeInputs.consentWithheld, false);

  // 5. App.jsx and PresentationV3.jsx use the canonical state & prototype notice without direct objection->consentWithheld mutation
  const appSrc = fs.readFileSync(path.join(SRC_ROOT, "App.jsx"), "utf8");
  const presSrc = fs.readFileSync(path.join(SRC_ROOT, "presentation", "PresentationV3.jsx"), "utf8");
  assert.match(appSrc, /buildUpdatedPrivacyPreferenceFields/);
  assert.match(appSrc, /OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE/);
  assert.match(presSrc, /OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE/);
  assert.doesNotMatch(presSrc, /upd\("consentWithheld"/);

  // 6. Logger.js & audit record retention wording make no DPA Section 39 compliance claim
  const loggerSrc = fs.readFileSync(path.join(SRC_ROOT, "lib", "Logger.js"), "utf8");
  assert.doesNotMatch(loggerSrc, /computes a DPA §39 retention schedule/i);
  assert.equal(
    AUDIT_RETENTION_NOTICE,
    "Prototype audit-retention metadata. Retention periods and lawful processing requirements require determination by the responsible data controller."
  );
  const currentRes = calculateCurrentModelContribution(PRESETS[0].inputs);
  const proposedRes = calculateProposedModel(PRESETS[0].inputs);
  const auditRec = createAuditRecord(PRESETS[0].inputs, currentRes, proposedRes, "demo-officer");
  assert.match(
    auditRec.retentionPolicy.policy,
    /^Prototype audit-retention metadata\. Retention periods and lawful processing requirements require determination by the responsible data controller\./
  );
  assert.equal(auditRec.retentionPolicy.backendRetentionImplemented, false);
});

// =========================================================================
// 4. FINANCIAL ASSISTANCE TESTS
// =========================================================================
test("Financial assistance (Reg 19): minimum floor, age>=65, and receivesAid remain NOT_ASSESSED with MEMBER_DECLARED context", () => {
  const floorCase = calculateProposedModel({
    ...PRESETS[4].inputs,
    headAge: 42,
    receivesAid: false
  });
  assert.equal(floorCase.monthlyContribution, 300);
  assert.equal(floorCase.isIndigent, null);
  assert.equal(floorCase.financialAssistanceStatus, "NOT_ASSESSED");
  assert.equal(floorCase.financialAssistanceSummary.authorisedDetermination, false);

  const elderlyAidCase = calculateProposedModel({
    ...PRESETS[4].inputs,
    headAge: 72,
    receivesAid: true,
    vehicles: [{ type: "PICKUP" }]
  });
  assert.equal(elderlyAidCase.financialAssistanceStatus, "NOT_ASSESSED");
  assert.equal(elderlyAidCase.isIndigent, null);
  assert.equal(elderlyAidCase.financialAssistanceSummary.status, "NOT_ASSESSED");
  assert.equal(elderlyAidCase.financialAssistanceSummary.externalReviewConnection, "NOT_CONNECTED");
  assert.ok(
    elderlyAidCase.financialAssistanceSummary.reportedContext.some(
      (item) => item.code === "SOCIAL_ASSISTANCE_REPORTED" && item.provenance === "MEMBER_DECLARED"
    )
  );
  assert.ok(
    elderlyAidCase.financialAssistanceSummary.reportedContext.some(
      (item) => item.code === "AGE_65_OR_OVER_REPORTED" && item.provenance === "MEMBER_DECLARED"
    )
  );
  assert.ok(!elderlyAidCase.financialAssistanceReviewReasons.includes("REQUIRES_AUTHORISED_REVIEW"));

  const elderlyResults = {
    d: {
      ...PRESETS[4].inputs,
      headAge: 72,
      receivesAid: true
    },
    current: calculateCurrentModelContribution({ ...PRESETS[4].inputs, headAge: 72, receivesAid: true }),
    next: elderlyAidCase,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD
  };
  const receipt = buildReceiptViewModel(elderlyResults);
  assert.equal(receipt.financialAssistanceSummary.status, "NOT_ASSESSED");
  const textStatement = formatV3TextStatement(elderlyResults, receipt);
  assert.match(textStatement, /NOT_ASSESSED/);
  assert.match(textStatement, /does not itself establish indigence or approval for financial assistance/i);
});

// =========================================================================
// 5. HISTORICAL AGI v2.1 BOUNDARY TESTS
// =========================================================================
test("Historical AGI v2.1 boundary: isolated output does not leak into current contribution or routing, and original file SHA-256 matches", () => {
  const originalPath = path.join(SRC_ROOT, "lib", "AlgorithmSimulation.original-agi-v2.1.js");
  const normalizedOriginal = fs.readFileSync(originalPath, "utf8").replace(/\r\n/g, "\n");
  const actualSha256 = crypto
    .createHash("sha256")
    .update(normalizedOriginal, "utf8")
    .digest("hex")
    .toUpperCase();
  assert.equal(actualSha256, EXPECTED_ORIGINAL_AGI_SHA256);

  const householdWithVehicleAndLand = {
    ...PRESETS[0].inputs,
    vehicles: [{ type: "SALOON" }],
    landAcreage: 10,
    livestockCount: 15,
    avgRetainedBalance: 120000
  };
  const versions = calculateProposedModelVersions(householdWithVehicleAndLand, {
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD
  });

  assert.equal(versions.originalAgi.id, HISTORICAL_ORIGINAL_AGI_MODEL_ID);
  assert.notEqual(
    versions.originalAgi.result.monthlyContribution,
    versions.declaredIncome.result.monthlyContribution,
    "Historical asset-aware AGI v2.1 differs from declared-income AGI v1.2 on undeclared-earning asset households"
  );
  // Ensure historical flags/decisions do not modify declaredIncome output
  const directDeclared = calculateProposedModel(householdWithVehicleAndLand, {
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD
  });
  assert.equal(versions.declaredIncome.result.monthlyContribution, directDeclared.monthlyContribution);
  assert.equal(versions.declaredIncome.result.financialAssistanceStatus, "NOT_ASSESSED");
  assert.equal(versions.declaredIncome.result.requiresChpVerification, false);

  const modelVersionsSource = fs.readFileSync(path.join(SRC_ROOT, "ModelVersionsTab.jsx"), "utf8");
  assert.match(modelVersionsSource, /HISTORICAL RESEARCH MODEL — AGI v2\.1/);
  assert.match(modelVersionsSource, /Historical Research Output \(AGI v2\.1\)/);
  assert.match(modelVersionsSource, /Current Declared-Income Model Output/);
  assert.match(modelVersionsSource, /Statutory Contribution Reference/);
});

// =========================================================================
// 6. DOCUMENTATION AUDIT TESTS
// =========================================================================
test("Documentation audit: README accurate counts/legal refs, no obsolete operational claims, broken links absent, historical notices present", () => {
  const readme = fs.readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
  assert.doesNotMatch(readme, /18-rule fraud-risk/i);
  assert.doesNotMatch(readme, /Fraud -- Digital Ghost --> CHP/);
  assert.match(readme, /36 deterministic engine/i);
  assert.match(readme, /26 test files/i);
  assert.match(readme, /Sections? 26|§§26/);
  assert.match(readme, /32/);
  assert.match(readme, /35/);
  assert.match(readme, /36/);
  assert.match(readme, /limitation to retention of personal data \(§39\)/i);
  assert.match(readme, /transfer outside Kenya \(§48\)/i);
  assert.doesNotMatch(readme, /cross-border transfer safeguards \(§39\)/i);
  assert.match(readme, /Regulation 17|18|19|21/);

  // Verify every local markdown file link in README.md resolves
  const linkMatches = [...readme.matchAll(/\[[^\]]+\]\(([^)#]+)\)/g)]
    .map((m) => m[1])
    .filter((target) => !target.startsWith("http"));
  for (const relTarget of linkMatches) {
    assert.equal(
      fs.existsSync(path.resolve(REPO_ROOT, relTarget)),
      true,
      `README link target missing: ${relTarget}`
    );
  }

  for (const docName of [
    "PHASE_6_2_REMEDIATION_REPORT.md",
    "PHASE_6_3_INTEGRATION_VERIFICATION.md",
    "FINAL_INTEGRITY_AUDIT.md"
  ]) {
    const content = fs.readFileSync(path.join(REPO_ROOT, "docs", docName), "utf8");
    assert.match(content, /HISTORICAL \/ SUPERSEDED REPORT NOTICE/);
    assert.match(content, /\.\.\/README\.md/);
  }
});

// =========================================================================
// 7. SUBSISTENCE PROXY REMOVAL, SNAPSHOT ISOLATION & WORDING TESTS
// =========================================================================
test("Subsistence proxy removal: mobile-money transaction volume does not infer subsistence status or alter any calculation output", () => {
  const lowVolumeInputs = {
    ...PRESETS[0].inputs,
    grossMpesaMonthly: 1000,
    avgRetainedBalance: 1500,
    transactionCount: 5
  };
  const highVelocityInputs = {
    ...PRESETS[0].inputs,
    grossMpesaMonthly: 60000,
    avgRetainedBalance: 1500,
    transactionCount: 300
  };

  const lowRes = calculateProposedModel(lowVolumeInputs);
  const highRes = calculateProposedModel(highVelocityInputs);

  assert.equal(highRes.estimatedAnnualIncome, lowRes.estimatedAnnualIncome);
  assert.equal(highRes.adjustedGrossIncome, lowRes.adjustedGrossIncome);
  assert.equal(highRes.monthlyContribution, lowRes.monthlyContribution);
  assert.equal(highRes.annualContribution, lowRes.annualContribution);
  assert.equal(highRes.financialAssistanceStatus, lowRes.financialAssistanceStatus);
  assert.equal(highRes.reviewRoutingStatus, lowRes.reviewRoutingStatus);
  assert.equal(highRes.requiresChpVerification, false);
  assert.deepEqual(analyzeSector(highVelocityInputs), analyzeSector(lowVolumeInputs));

  assert.ok(!highRes.factors.some((f) => f.name === "Subsistence Digital User"));
  const txFactor = highRes.factors.find((f) => f.name === "Transaction Activity Context");
  assert.ok(txFactor);
  assert.equal(txFactor.impact, "None");
  assert.match(
    txFactor.description,
    /Member-reported transaction activity — contextual information only\. Not used to determine livelihood, earned income, eligibility or contribution\./
  );

  const algoSrc = fs.readFileSync(path.join(SRC_ROOT, "lib", "AlgorithmSimulation.js"), "utf8");
  assert.doesNotMatch(algoSrc, /\bisSubsistenceUser\b/);
  assert.doesNotMatch(algoSrc, /Subsistence Digital User/);
  assert.doesNotMatch(algoSrc, /effectiveBalance \*= 0\.4/);
});

test("Snapshot isolation: mutating nested incomeSources/expenses/vehicles/landParcels after confirmation does not mutate stored snapshot or original fingerprint", () => {
  const inputs = {
    ...PRESETS[0].inputs,
    incomeSources: [
      {
        id: "src-kiosk",
        sourceType: "SELF_EMPLOYMENT",
        label: "Retail kiosk",
        amountReceivedKsh: 360000,
        openingStockKsh: 40000,
        stockPurchasesKsh: 180000,
        closingStockKsh: 30000,
        monthsObserved: 12,
        observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
        observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
        expenses: [
          { id: "exp-rent", category: "RENT_STALL", amountKsh: 24000, description: "Market stall fee" }
        ]
      }
    ],
    vehicles: [{ type: "COMMERCIAL", plate: "KAA-001X" }],
    landParcels: [{ acres: 2, isAsal: false, county: "Nakuru" }]
  };

  const record = createDeclarationVerificationRecord({
    inputs,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    calculationResult: null
  });

  // Unchanged declaration continues to match
  const matchedStatus = checkDeclarationVerificationStatus(record, {
    inputs,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    calculationResult: null
  });
  assert.equal(matchedStatus.isMatch, true);
  assert.equal(matchedStatus.status, "MATCHES_CONFIRMED_DECLARATION");

  // Mutate nested income source and expense in-place on live inputs
  inputs.incomeSources[0].amountReceivedKsh = 120000;
  inputs.incomeSources[0].expenses[0].amountKsh = 99000;

  assert.equal(record.snapshot.incomeSources[0].amountReceivedKsh, 360000);
  assert.equal(record.snapshot.incomeSources[0].expenses[0].amountKsh, 24000);
  assert.equal(fingerprintDeclaration(record.snapshot), record.fingerprint);

  const afterIncomeEdit = checkDeclarationVerificationStatus(record, {
    inputs,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    calculationResult: null
  });
  assert.equal(afterIncomeEdit.isMatch, false);
  assert.equal(afterIncomeEdit.status, "INVALIDATED_BY_SUBSEQUENT_EDIT");

  // Mutate nested vehicle and land-parcel objects in-place on live inputs
  inputs.vehicles[0].type = "LUXURY";
  inputs.landParcels[0].acres = 15;

  assert.equal(record.snapshot.householdIncomeInputs.vehicles[0].type, "COMMERCIAL");
  assert.equal(record.snapshot.householdIncomeInputs.landParcels[0].acres, 2);
  assert.equal(fingerprintDeclaration(record.snapshot), record.fingerprint);
});

test("Wording accuracy: Logger audit header and App.jsx remittance & transaction helper text match policy boundaries", () => {
  const loggerSrc = fs.readFileSync(path.join(SRC_ROOT, "lib", "Logger.js"), "utf8");
  assert.match(loggerSrc, /Structured prototype logging for local demonstration\./);
  assert.match(loggerSrc, /This module does not provide certified audit or regulatory compliance\./);
  assert.doesNotMatch(loggerSrc, /P-66 \(CAJ BLOCKER\)/);
  assert.doesNotMatch(loggerSrc, /Structured logging for audit compliance/i);

  const appSrc = fs.readFileSync(path.join(SRC_ROOT, "App.jsx"), "utf8");
  assert.doesNotMatch(appSrc, /to encourage inward flows/i);
  assert.doesNotMatch(appSrc, /high-velocity subsistence workers/i);
  assert.match(
    appSrc,
    /Non-earned transfer\. Excluded from the prototype's earned-income ledger; its relevance to overall household resources requires separate policy validation\./
  );
  assert.match(
    appSrc,
    /Member-reported transaction activity — contextual information only\. Not used to determine livelihood, earned income, eligibility or contribution\./
  );
});
