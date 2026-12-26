import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  PRESETS,
  calculateCurrentModelContribution,
  calculateProposedModel,
  evaluateAssessmentDiscrepancies,
  summarizeDiscrepancyStatistics,
  createSyntheticRegistryFixture,
  createAuditRecord,
  DISCREPANCY_REVIEW_STATES
} from "../src/lib/AlgorithmSimulation.js";
import * as AlgorithmSimulation from "../src/lib/AlgorithmSimulation.js";
import {
  calculateHouseholdIncome,
  createPreviousCompletedTwelveMonthPeriod
} from "../src/lib/household-income.js";
import {
  fingerprintDeclaration,
  createDeclarationVerificationRecord,
  checkDeclarationVerificationStatus
} from "../src/lib/declaration-verification.js";
import {
  CURRENT_DECLARED_INCOME_MODEL_ID,
  CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION,
  HISTORICAL_ORIGINAL_AGI_MODEL_ID,
  MISSING_MODEL_VERSION,
  MISSING_LEDGER_VERSION
} from "../src/lib/model-versions-constants.js";
import { buildAssessmentReview } from "../src/lib/assessment-flow.js";
import { createNormalizedChallengeDraft } from "../src/lib/appeal-workflow.js";
import { getIllustrativeImpactSimulation } from "../src/lib/review-workflow.js";
import {
  SCENARIO_LEDGER_SEEDS,
  applyPresentationScenarioSeed,
  bindScenarioToAssessmentPeriod
} from "../src/presentation/scenario-ledgers.js";
import {
  MODEL_VERSION_METADATA,
  calculateProposedModelVersions
} from "../src/lib/model-versioning.js";
import { STATUTORY_CITATIONS } from "../src/lib/statutory-citations.js";
import {
  buildReceiptViewModel,
  resolveDemoPaymentDisplay
} from "../src/presentation/receipt-view-model.js";
import { formatV3TextStatement } from "../src/presentation/v3-statement-formatter.js";
import { recalculateCorrectedSource } from "../src/presentation/recalculate-correction.js";
import { calculateAffordabilityMetrics } from "../src/lib/evaluation-metrics.js";
import { EVALUATION_MODES } from "../src/lib/evaluation-protocol.js";
import { runEmpiricalComparison } from "../src/lib/empirical-comparison-runner.js";
import { REGISTERED_EVALUATION_MODELS } from "../src/lib/evaluation-model-registry.js";
import {
  isMeetingPresentationMode,
  getEffectiveAdminParamsForMode
} from "../src/lib/meeting-mode.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ORIGINAL_AGI_PATH = path.resolve(
  __dirname,
  "../src/lib/AlgorithmSimulation.original-agi-v2.1.js"
);
// Canonical LF-normalized SHA-256 (Windows CRLF checkout: 4A2BE4D7583E57AB8D013784C30F96A0602BEDCB7A8E7E752D47C969B70D28D7)
const ORIGINAL_AGI_SHA256 =
  "8D6FB8E4FABF10432D7094CC35E9C8BB509AF51F6D8B4C6427CF147057A683EC";

test("Phase 2: Canonical statutory citations match Regulations 17, 18(1), 18(2), 19, 21 and clarify research AGI boundary", () => {
  assert.equal(STATUTORY_CITATIONS.salaried, "Regulation 17");
  assert.equal(STATUTORY_CITATIONS.nonSalariedRate, "Regulation 18(1)");
  assert.equal(STATUTORY_CITATIONS.nonSalariedFloor, "Regulation 18(2)");
  assert.equal(STATUTORY_CITATIONS.financialAssistance, "Regulation 19");
  assert.equal(STATUTORY_CITATIONS.meansTesting, "Regulation 21");

  const contrib = calculateCurrentModelContribution(270000);
  assert.ok(
    contrib.roundingNote.includes(
      "The prototype applies the statutory contribution-rate reference to an independently evaluated research AGI estimate. This estimate is not the SHA operational means-testing determination."
    )
  );
});

test("Phase 3: Cash-only household with zero digital footprint is not flagged as Digital Ghost or routed to CHP review by digital absence", () => {
  const cashOnlyHousehold = {
    ...PRESETS[1].inputs,
    monthlyNetEarnedIncome: 15000,
    evidenceRoute: "CASHBOOK",
    grossMpesaMonthly: 0,
    avgRetainedBalance: 0,
    transactionCount: 0,
    assets: [],
    hasSaccoAccount: false,
    isSeasonalWorker: false,
    consentWithheld: false,
    headAge: 34,
    isRefugee: false
  };

  const res = calculateProposedModel(cashOnlyHousehold);
  assert.equal(res.isDigitalGhost, undefined);
  assert.equal(res.requiresChpVerification, false);
  assert.equal(res.evidenceCoverage.liquidityInformation, "Evidence unavailable");
  assert.equal(res.evidenceCoverage.kraInformation, "Evidence unavailable");
});

test("Phase 4: Declaration fingerprinting uses full 64-hex SHA-256 and detects newly added calculation fields", () => {
  const fp = fingerprintDeclaration({ hello: "world" });
  assert.match(fp, /^DEMO-[0-9A-F]{64}$/);

  const period = createPreviousCompletedTwelveMonthPeriod(new Date("2026-12-24T10:00:00Z"));
  const baseSource = {
    id: "src-1",
    sourceType: "SELF_EMPLOYMENT",
    amountReceivedKsh: 200000,
    directCostsKsh: 10000,
    monthsObserved: 12,
    observationStartDate: period.startDate,
    observationEndDate: period.endDate,
    customCalculationHint: "alpha"
  };

  const record = createDeclarationVerificationRecord({
    inputs: { incomeSources: [baseSource], county: "Nakuru", householdSize: 3 },
    commonAssessmentPeriod: period
  });

  assert.match(record.fingerprint, /^DEMO-[0-9A-F]{64}$/);
  assert.equal(record.isCryptographicProof, false);

  const edited = checkDeclarationVerificationStatus(record, {
    inputs: {
      incomeSources: [{ ...baseSource, customCalculationHint: "beta" }],
      county: "Nakuru",
      householdSize: 3
    },
    commonAssessmentPeriod: period
  });
  assert.equal(edited.status, "INVALIDATED_BY_SUBSEQUENT_EDIT");
});

test("Phase 4: Overlap claims and >=90% cost ratios reject member-supplied approvals and arbitrary costEvidenceRef", () => {
  const period = createPreviousCompletedTwelveMonthPeriod(new Date("2026-12-24T10:00:00Z"));

  // Unverified overlap with member-supplied overlapReviewStatus: "APPROVED" must remain blocked
  const overlapSources = [
    {
      id: "parent-1",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 300000,
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate
    },
    {
      id: "child-1",
      sourceType: "OTHER_EARNED",
      amountReceivedKsh: 120000,
      includedInSourceId: "parent-1",
      overlapAmountKsh: 120000,
      overlapReviewStatus: "APPROVED",
      isVerified: true,
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate
    }
  ];

  const blockedOverlap = calculateHouseholdIncome(overlapSources, period);
  assert.equal(blockedOverlap.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(blockedOverlap.monthlyEarnedNetKsh, null);
  assert.ok(blockedOverlap.reviewFlags.some((f) => f.code === "UNVERIFIED_OVERLAP_CLAIM"));

  // Separate demonstration-only opt-in decision allows demo continuation with authoritative: false
  const demoOverlap = calculateHouseholdIncome(overlapSources, period, {
    allowDemonstrationDecisions: true,
    demonstrationOverlapDecisions: {
      "child-1": {
        flowId: "child-1",
        decisionId: "DEMO-OVL-001",
        status: "APPROVED",
        mode: "DEMONSTRATION_ONLY",
        reviewerSubject: "demo-reviewer",
        decidedAt: "2026-12-24T09:00:00Z",
        reviewBasis: "Synthetic demo fixture"
      }
    }
  });
  assert.equal(demoOverlap.duplicateRelationships[0].authoritative, false);
  assert.equal(demoOverlap.duplicateRelationships[0].mode, "DEMONSTRATION_ONLY");
  assert.equal(demoOverlap.monthlyEarnedNetKsh, 25000);

  // High cost ratio (>= 90%) with arbitrary typed costEvidenceRef still triggers review
  const highCostSources = [
    {
      id: "biz-hc",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 100000,
      directCostsKsh: 92000,
      costEvidenceRef: "Member typed fake receipt #999",
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate
    }
  ];
  const blockedCost = calculateHouseholdIncome(highCostSources, period);
  assert.equal(blockedCost.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(blockedCost.requiresManualReview, true);
  assert.ok(blockedCost.reviewFlags.some((f) => f.code === "HIGH_COST_RATIO_UNEVIDENCED"));
});

test("Phase 5: Assessment periods freeze dynamically, annualise unrounded observed net, and preserve frozen window on corrections", () => {
  const period = createPreviousCompletedTwelveMonthPeriod(new Date("2026-12-24T12:00:00Z"));
  assert.equal(period.startDate, "2025-12-01");
  assert.equal(period.endDate, "2026-11-30");
  assert.ok(period.assessmentStartedAt);

  // Exact 6-month partial window with 2026-06-01..2026-11-30 inside Dec 2025..Nov 2026 window
  const partialSources = [
    {
      id: "part-1",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 100000,
      directCostsKsh: 0,
      monthsObserved: 6,
      observationStartDate: "2026-06-01",
      observationEndDate: "2026-11-30"
    }
  ];
  const partialCalc = calculateHouseholdIncome(partialSources, period);
  assert.equal(partialCalc.observedMonths, 6);
  assert.equal(partialCalc.isAnnualised, true);
  assert.equal(partialCalc.calculationStatus, "BLOCKED_SHORT_WINDOW_REVIEW");
  assert.equal(partialCalc.reviewOnlyAnnualisedEarnedNetKsh, 200000);
  assert.equal(partialCalc.canPopulatePrototypeEarnedIncomeBase, false);

  // Correction preserves original frozen period even if current clock shifts
  const originalInputs = {
    county: "Nakuru",
    householdSize: 3,
    assets: [],
    commonAssessmentPeriod: period,
    incomeSources: [
      {
        id: "kiosk-1",
        sourceType: "SELF_EMPLOYMENT",
        amountReceivedKsh: 360000,
        directCostsKsh: 0,
        monthsObserved: 12,
        observationStartDate: period.startDate,
        observationEndDate: period.endDate
      }
    ]
  };
  const corrected = recalculateCorrectedSource({
    originalInputs,
    originalResults: {
      adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false }
    },
    sourceId: "kiosk-1",
    correctedAmountReceivedKsh: 240000,
    correctedCostsKsh: 0,
    explanation: "Lower turnover"
  });
  assert.equal(corrected.correctedSnapshot.commonAssessmentPeriod.startDate, "2025-12-01");
  assert.equal(corrected.correctedSnapshot.commonAssessmentPeriod.endDate, "2026-11-30");
  assert.equal(corrected.correctedSnapshot.annualisedEarnedNetKsh, 240000);
});

test("Phase 6-7: Annual contribution preserves exact arithmetic (4950 vs ~413/mo), applies floor at 100k, and fails closed on missing reconciliation or blocked contributions", () => {
  // 180,000 * 0.0275 = 4,950/yr -> 412.50/mo -> ~413 display, NOT 413*12 = 4,956
  const mid = calculateCurrentModelContribution(180000);
  assert.equal(mid.authoritativeAnnualContribution, 4950);
  assert.equal(mid.exactMonthlyEquivalent, 412.5);
  assert.equal(mid.monthly, 413);
  assert.equal(mid.isMonthlyEquivalentRounded, true);
  assert.equal(mid.contributionCalculation.illustrativeAnnualEquivalent, 4950);

  // 100,000 * 0.0275 = 2,750/yr -> statutory floor 300/mo & 3,600/yr
  const low = calculateCurrentModelContribution(100000);
  assert.equal(low.minimumContributionFloorApplied, true);
  assert.equal(low.authoritativeAnnualContribution, 3600);
  assert.equal(low.monthly, 300);

  // Missing breakdown.reconciliation fails closed (isReconciled: false) and never invents 300
  const unavailReceipt = buildReceiptViewModel({
    d: { householdSize: 2, county: "Kisumu", monthlyNetEarnedIncome: 10000 },
    next: {
      incomeAssessmentSnapshot: {
        calculationStatus: "CALCULATED_STANDARD",
        canPopulatePrototypeEarnedIncomeBase: true
      }
    }
  });
  assert.equal(unavailReceipt.reconciliation.isReconciled, false);
  assert.equal(unavailReceipt.isContributionAvailable, false);
  assert.equal(unavailReceipt.contribution.finalMonthlyEquivalent, null);
  assert.match(
    unavailReceipt.assessmentStatusTitle,
    /ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED/
  );

  const blockedText = formatV3TextStatement(
    { d: { householdSize: 2, county: "Kisumu" }, next: {} },
    unavailReceipt,
    { enableExperimentalPolicyAdjustments: false }
  );
  assert.match(blockedText, /ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED/);
});

test("Phase 8-9: Proxy fraud scores are removed and discrepancy records track open states without altering calculation", () => {
  assert.equal("calculateFraudRisk" in AlgorithmSimulation, false);
  assert.equal("generateFraudStatistics" in AlgorithmSimulation, false);

  const absent = evaluateAssessmentDiscrepancies(PRESETS[0].inputs, null);
  assert.equal(absent.discrepancyCount, 0);
  assert.equal(absent.registryCheckStatus.ntsa, "NOT CHECKED — NO INDEPENDENT REGISTRY RECORD AVAILABLE");
  assert.equal(absent.effectOnCalculation, "NONE_UNTIL_REVIEWED");

  const fixture = createSyntheticRegistryFixture({
    ntsa: { vehicleCount: 2 },
    kra: { annualIncomeKsh: 600000 },
    iprs: { county: "Mombasa" }
  });
  assert.equal(fixture.provenance, "SYNTHETIC_DEMO_RECORD");

  const disc = evaluateAssessmentDiscrepancies(
    { county: "Nakuru", monthlyNetEarnedIncome: 15000, assets: [] },
    fixture
  );
  assert.equal(disc.discrepancyCount, 3);
  assert.ok(disc.discrepancyRecords.every((r) => r.reviewStatus === DISCREPANCY_REVIEW_STATES.OPEN));
  assert.ok(disc.discrepancyRecords.every((r) => r.effectOnCalculation === "NONE_UNTIL_REVIEWED"));

  const stats = summarizeDiscrepancyStatistics([{ discrepancyReport: disc }]);
  assert.equal(stats.totalAssessments, 1);
  assert.equal(stats.casesWithDiscrepancies, 1);
  assert.equal(stats.openCount, 3);
});

test("Phase 10-12: Even-sample median, common-cohort affordability, ?meeting helper, and authoritative v1.2/v1.3 versioning", () => {
  // Even-sample median check: 4 burdens of [0.02, 0.04, 0.08, 0.12] -> median = 0.06
  const afford = calculateAffordabilityMetrics([
    { proposedContributionMonthly: 200, measuredMonthlyResources: 10000 }, // 2400 / 120000 = 0.02
    { proposedContributionMonthly: 400, measuredMonthlyResources: 10000 }, // 0.04
    { proposedContributionMonthly: 800, measuredMonthlyResources: 10000 }, // 0.08
    { proposedContributionMonthly: 1200, measuredMonthlyResources: 10000 }, // 0.12
    { proposedContributionMonthly: 300, measuredMonthlyResources: 0 } // isolated zero resource
  ]);
  assert.equal(afford.sampleSize, 4);
  assert.equal(afford.zeroOrNegativeCount, 1);
  assert.equal(afford.metrics.medianContributionBurdenRatio, 0.06);

  // Common cohort comparison excludes row where Model B lacks prediction so both models use identical denominator
  const comp = runEmpiricalComparison({
    comparisonMode: EVALUATION_MODES.AFFORDABILITY,
    candidateModelIds: [
      REGISTERED_EVALUATION_MODELS.AGI_ORIGINAL_V2_1.id,
      REGISTERED_EVALUATION_MODELS.AGI_DECLARED_INCOME_V1.id
    ],
    datasetManifest: { id: "SYNTH-COHORT", datasetType: "SYNTHETIC_DEMO" },
    evaluationRecords: [
      {
        id: "HH-1",
        measuredMonthlyResources: 20000,
        modelPredictions: {
          [REGISTERED_EVALUATION_MODELS.AGI_ORIGINAL_V2_1.id]: { monthlyContribution: 550 },
          [REGISTERED_EVALUATION_MODELS.AGI_DECLARED_INCOME_V1.id]: { monthlyContribution: 500 }
        }
      },
      {
        id: "HH-2-MISSING-ONE",
        measuredMonthlyResources: 15000,
        modelPredictions: {
          [REGISTERED_EVALUATION_MODELS.AGI_ORIGINAL_V2_1.id]: { monthlyContribution: 600 }
        }
      },
      {
        id: "HH-3-ZERO-RES",
        measuredMonthlyResources: 0,
        modelPredictions: {
          [REGISTERED_EVALUATION_MODELS.AGI_ORIGINAL_V2_1.id]: { monthlyContribution: 300 },
          [REGISTERED_EVALUATION_MODELS.AGI_DECLARED_INCOME_V1.id]: { monthlyContribution: 300 }
        }
      }
    ]
  });
  assert.equal(comp.pairedSampleSize, 1);
  assert.equal(comp.zeroOrNegativeResourcesSummary.count, 1);
  assert.equal(
    comp.affordabilitySummary[REGISTERED_EVALUATION_MODELS.AGI_ORIGINAL_V2_1.id].metrics.sampleSize,
    1
  );
  assert.equal(
    comp.affordabilitySummary[REGISTERED_EVALUATION_MODELS.AGI_DECLARED_INCOME_V1.id].metrics.sampleSize,
    1
  );

  // ?meeting helper
  assert.equal(isMeetingPresentationMode("?meeting"), true);
  assert.equal(isMeetingPresentationMode("?meeting=1"), true);
  assert.equal(isMeetingPresentationMode(""), false);
  const lockedParams = getEffectiveAdminParamsForMode(
    { enableExperimentalPolicyAdjustments: true, tier1CostOfLiving: 18000 },
    true
  );
  assert.equal(lockedParams.enableExperimentalPolicyAdjustments, false);

  // Unified current version constants & byte-for-byte unchanged original AGI v2.1
  assert.equal(CURRENT_DECLARED_INCOME_MODEL_ID, "declared-income-agi-v1.2");
  assert.equal(CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION, "household-income-ledger-v1.3");
  assert.equal(MODEL_VERSION_METADATA.declaredIncome.id, CURRENT_DECLARED_INCOME_MODEL_ID);
  assert.equal(MODEL_VERSION_METADATA.originalAgi.id, HISTORICAL_ORIGINAL_AGI_MODEL_ID);

  const origBytes = Buffer.from(
    fs.readFileSync(ORIGINAL_AGI_PATH, "utf8").replace(/\r\n/g, "\n"),
    "utf8"
  );
  const origHash = crypto.createHash("sha256").update(origBytes).digest("hex").toUpperCase();
  assert.equal(origHash, ORIGINAL_AGI_SHA256);

  // Audit record records new version cleanly
  const versions = calculateProposedModelVersions(PRESETS[0].inputs);
  const noRegistry = evaluateAssessmentDiscrepancies(PRESETS[0].inputs, null);
  const audit = createAuditRecord(
    PRESETS[0].inputs,
    versions.originalAgi.result,
    versions.declaredIncome.result,
    noRegistry,
    "TEST",
    versions,
    { enableExperimentalPolicyAdjustments: false }
  );
  assert.equal(audit.algorithmVersion, CURRENT_DECLARED_INCOME_MODEL_ID);
});

test("Final Fix 1 (A-H): bindScenarioToAssessmentPeriod keeps scenario sources aligned across month boundaries without mutating originals or changing amounts", () => {
  const janPeriod = createPreviousCompletedTwelveMonthPeriod(new Date("2026-01-15T10:00:00Z"));
  const decPeriod = createPreviousCompletedTwelveMonthPeriod(new Date("2026-12-24T10:00:00Z"));
  const feb2027Period = createPreviousCompletedTwelveMonthPeriod(new Date("2027-02-05T10:00:00Z"));

  assert.equal(janPeriod.startDate, "2025-01-01");
  assert.equal(janPeriod.endDate, "2025-12-31");
  assert.equal(feb2027Period.startDate, "2026-02-01");
  assert.equal(feb2027Period.endDate, "2027-01-31");

  const origSeedJson = JSON.stringify(SCENARIO_LEDGER_SEEDS["Mama Wanjiku"]);
  const wanjiruPreset = PRESETS.find((p) => p.name === "Wanjiru — Retail Market Trader");
  const origWanjiruJson = JSON.stringify(wanjiruPreset.inputs);

  // A & B: Binding same scenario to two different periods moves eligible ledger dates without retaining stale import dates
  const boundJan = applyPresentationScenarioSeed("Mama Wanjiku", {
    monthlyNetEarnedIncome: 5000,
    commonAssessmentPeriod: janPeriod
  });
  const boundFeb2027 = applyPresentationScenarioSeed("Mama Wanjiku", {
    monthlyNetEarnedIncome: 5000,
    commonAssessmentPeriod: feb2027Period
  });

  assert.equal(boundJan.incomeSources[0].observationStartDate, janPeriod.startDate);
  assert.equal(boundJan.incomeSources[0].observationEndDate, janPeriod.endDate);
  assert.equal(boundFeb2027.incomeSources[0].observationStartDate, feb2027Period.startDate);
  assert.equal(boundFeb2027.incomeSources[0].observationEndDate, feb2027Period.endDate);

  // E: Seasonal flags and original income/cost amounts preserved identically
  assert.equal(boundFeb2027.incomeSources[0].isSeasonal, true);
  assert.equal(boundFeb2027.incomeSources[0].amountReceivedKsh, 96000);
  assert.equal(boundFeb2027.incomeSources[0].directCostsKsh, 36000);

  // F: Preset-backed Wanjiru also rebinds cleanly to a shifted period and stays period-aligned
  const boundWanjiruFeb2027 = applyPresentationScenarioSeed("Wanjiru — Retail Market Trader", {
    ...wanjiruPreset.inputs,
    commonAssessmentPeriod: feb2027Period
  });
  assert.equal(boundWanjiruFeb2027.incomeSources[0].observationStartDate, feb2027Period.startDate);
  assert.equal(boundWanjiruFeb2027.incomeSources[0].observationEndDate, feb2027Period.endDate);
  const wanjiruLedger = calculateHouseholdIncome(
    boundWanjiruFeb2027.incomeSources,
    boundWanjiruFeb2027.commonAssessmentPeriod
  );
  assert.equal(wanjiruLedger.isValid, true);
  assert.equal(wanjiruLedger.calculationStatus, "CALCULATED_STANDARD");
  assert.equal(wanjiruLedger.annualisedEarnedNetKsh, 360000);

  // C: Original scenario fixtures unmutated
  assert.equal(JSON.stringify(SCENARIO_LEDGER_SEEDS["Mama Wanjiku"]), origSeedJson);
  assert.equal(JSON.stringify(wanjiruPreset.inputs), origWanjiruJson);

  // D: Partial seasonal duration & relative offset preserved inside target period
  const partialScenario = {
    commonAssessmentPeriod: decPeriod,
    incomeSources: [
      {
        id: "src-partial",
        sourceType: "AGRICULTURE",
        amountReceivedKsh: 60000,
        monthsObserved: 6,
        observationStartDate: "2026-03-01",
        observationEndDate: "2026-08-31",
        isSeasonal: true
      }
    ]
  };
  const reboundPartial = bindScenarioToAssessmentPeriod(partialScenario, feb2027Period);
  assert.equal(reboundPartial.incomeSources[0].monthsObserved, 6);
  assert.equal(reboundPartial.incomeSources[0].isSeasonal, true);
  assert.equal(reboundPartial.incomeSources[0].amountReceivedKsh, 60000);
  // Shifted +2 months (from Dec 2025..Nov 2026 offset=3 -> Feb 2026..Jan 2027 offset=3 = May 2026..Oct 2026)
  assert.equal(reboundPartial.incomeSources[0].observationStartDate, "2026-05-01");
  assert.equal(reboundPartial.incomeSources[0].observationEndDate, "2026-10-31");

  // G: Correction continues using the original frozen period
  const corrected = recalculateCorrectedSource({
    originalInputs: boundWanjiruFeb2027,
    originalResults: {
      adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false }
    },
    sourceId: "src-wanjiru-retail",
    correctedAmountReceivedKsh: 480000,
    correctedCostsKsh: 180000,
    explanation: "Updated receipts"
  });
  assert.equal(corrected.correctedSnapshot.commonAssessmentPeriod.startDate, feb2027Period.startDate);
  assert.equal(corrected.correctedSnapshot.commonAssessmentPeriod.endDate, feb2027Period.endDate);

  // H: All structured scenarios align cleanly with any bound period
  for (const [name, seed] of Object.entries(SCENARIO_LEDGER_SEEDS)) {
    if (seed.demoType === "structured-ledger" && !seed.usePresetIncomeSources) {
      const bound = applyPresentationScenarioSeed(name, {
        monthlyNetEarnedIncome: seed.expectedMonthlyNetKsh,
        commonAssessmentPeriod: feb2027Period
      });
      const calc = calculateHouseholdIncome(bound.incomeSources, bound.commonAssessmentPeriod);
      assert.equal(calc.isValid, true, `${name} must remain valid when rebound`);
      assert.equal(calc.calculationStatus, "CALCULATED_STANDARD", `${name} must align cleanly`);
      assert.equal(calc.annualisedEarnedNetKsh, seed.expectedAnnualNetKsh);
    }
  }
});

test("Final Fix 2: Slide 08 presentation copy & slide notes use SHA-256 non-signature wording without FNV-1a claims", () => {
  const presSource = fs.readFileSync(
    path.resolve(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  const slidesSource = fs.readFileSync(
    path.resolve(__dirname, "../src/presentation/presentation-slides.js"),
    "utf8"
  );
  assert.doesNotMatch(presSource, /FNV-1a/i);
  assert.doesNotMatch(slidesSource, /FNV-1a/i);
  assert.match(presSource, /Canonical SHA-256 declaration fingerprint covers:/);
  assert.match(presSource, /not a digital signature/i);
});

test("Final Fix 3: Absent demonstration payment generates NO fake M-Pesa reference and keeps simulated paid at KSh 0", () => {
  const emptyDisplay = resolveDemoPaymentDisplay(null);
  assert.equal(emptyDisplay.hasSimulatedPayment, false);
  assert.equal(emptyDisplay.receiptReference, "NO DEMONSTRATION PAYMENT TRANSACTION GENERATED");
  assert.equal(emptyDisplay.amountPaidKsh, 0);

  const realDemoDisplay = resolveDemoPaymentDisplay({
    receiptReference: "DEMO-RCPT-20261224-ABC123",
    channel: "M-Pesa Paybill (Demo)",
    amount: 825
  });
  assert.equal(realDemoDisplay.hasSimulatedPayment, true);
  assert.equal(realDemoDisplay.receiptReference, "DEMO-RCPT-20261224-ABC123");
  assert.equal(realDemoDisplay.amountPaidKsh, 825);
  assert.match(realDemoDisplay.referenceLabel, /no M-Pesa contact/i);

  const receiptSrc = fs.readFileSync(
    path.resolve(__dirname, "../src/DemoCalculationReceipt.jsx"),
    "utf8"
  );
  assert.doesNotMatch(receiptSrc, /DEMO-MPESA-20261123-98421/);
});

test("Final Fix 4: Model version fallbacks preserve historical IDs while flagging missing version metadata rather than mislabeling v1/v1.1", () => {
  // Missing version metadata never silently labels as historical v1 or ledger v1.1
  const missingReview = buildAssessmentReview({
    inputs: { county: "Nakuru", householdSize: 3 },
    incomeAssessmentSnapshot: { isValid: true, lines: [] }
  });
  assert.equal(missingReview.calculationVersion, MISSING_LEDGER_VERSION);

  const missingReceipt = buildReceiptViewModel({
    d: { householdSize: 2, county: "Nakuru", monthlyNetEarnedIncome: 15000 },
    next: { monthlyContribution: 300, adjustedGrossIncome: 120000 }
  });
  assert.equal(missingReceipt.model.version, MISSING_MODEL_VERSION);
  assert.equal(missingReceipt.model.ledgerVersion, MISSING_LEDGER_VERSION);

  const unversionedDraft = createNormalizedChallengeDraft(
    {
      assessment: { receivedDate: "2026-12-20", assessedMonthlyContribution: 500 },
      disputes: [{ fieldKey: "household_size", valueAsPresented: "2", correctedValue: "4", explanation: "Missing dependants" }],
      generalExplanation: "Household size error."
    },
    { county: "Nakuru", householdSize: 2 }
  );
  assert.equal(unversionedDraft.modelVersionId, MISSING_MODEL_VERSION);

  // Simulated fallback documents missing metadata and uses current engine rather than claiming v1
  const unversionedSim = getIllustrativeImpactSimulation({
    ...unversionedDraft,
    assessmentInputSnapshot: { ...PRESETS[1].inputs, householdSize: 2 }
  });
  assert.equal(unversionedSim.canSimulate, true);
  assert.equal(unversionedSim.modelVersionId, CURRENT_DECLARED_INCOME_MODEL_ID);
  assert.equal(unversionedSim.recordedModelVersionId, MISSING_MODEL_VERSION);
  assert.equal(unversionedSim.usedCurrentVersionFallback, true);

  // Explicitly stored historical appeal preserves historical version ID verbatim
  const historicalAppeal = createNormalizedChallengeDraft(
    {
      assessment: { receivedDate: "2025-11-15", assessedMonthlyContribution: 600 },
      disputes: [{ fieldKey: "household_size", valueAsPresented: "2", correctedValue: "4", explanation: "Dependants" }],
      generalExplanation: "Historical v1 import.",
      modelVersionId: "declared-income-agi-v1"
    },
    { county: "Meru", householdSize: 2 }
  );
  assert.equal(historicalAppeal.modelVersionId, "declared-income-agi-v1");

  // Correction preserves the assessment's recorded model version
  const period = createPreviousCompletedTwelveMonthPeriod(new Date("2026-12-24T10:00:00Z"));
  const origInputs = applyPresentationScenarioSeed("Wanjiru — Retail Market Trader", {
    ...PRESETS.find((p) => p.name === "Wanjiru — Retail Market Trader").inputs,
    commonAssessmentPeriod: period
  });
  const historicalCorrection = recalculateCorrectedSource({
    originalInputs: origInputs,
    originalResults: {
      next: { modelVersion: "declared-income-agi-v1.1" },
      adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false }
    },
    sourceId: "src-wanjiru-retail",
    correctedAmountReceivedKsh: 480000,
    explanation: "Adjusted turnover"
  });
  assert.equal(historicalCorrection.revisedResults.next.modelVersion, "declared-income-agi-v1.1");
});
