import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  CONTRIBUTION_POLICY_CONFIG,
  DEFAULT_CONTRIBUTION_POLICY_VERSION,
  MAX_ANNUAL_CONTRIBUTION_BASE_KSH,
  calculateContributionFromAnnualBase,
  resolveContributionPolicy,
  resolveAssessmentContribution,
  formatNumericKsh,
  formatKshAmount,
  resolveFinancialAssistanceBoundary,
  buildIllustrativeContributionDisplay,
} from "../src/lib/contribution-calculation.js";
import {
  calculateProposedModel,
  calculateCurrentModelContribution,
} from "../src/lib/AlgorithmSimulation.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";
import {
  calculateHouseholdIncome,
  DEFAULT_COMMON_ASSESSMENT_PERIOD,
} from "../src/lib/household-income.js";
import { buildReceiptViewModel } from "../src/presentation/receipt-view-model.js";
import { formatV3TextStatement } from "../src/presentation/v3-statement-formatter.js";
import { recalculateCorrectedSource } from "../src/presentation/recalculate-correction.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mvpRoot = path.resolve(__dirname, "..");

function baseHousehold(overrides = {}) {
  return {
    householdHead: "Amina Otieno",
    county: "Kisumu",
    householdSize: 3,
    headAge: 36,
    headGender: "F",
    monthlyNetEarnedIncome: 20000,
    assets: [],
    vehicles: [],
    landParcels: [],
    rentalProperties: [],
    isOffline: false,
    commonAssessmentPeriod: DEFAULT_COMMON_ASSESSMENT_PERIOD,
    ...overrides,
  };
}

// ─── 1. BASIC ARITHMETIC & MINIMUM FLOOR ──────────────────────────────────────

test("contribution calculation: normal positive annual base (KSh 240,000 -> 6,600/yr, 550/mo)", () => {
  const res = calculateContributionFromAnnualBase(240000);
  assert.equal(res.isValid, true);
  assert.equal(res.isAvailable, true);
  assert.equal(res.status, "CALCULATED_RATE_BASED");
  assert.equal(res.policyVersion, DEFAULT_CONTRIBUTION_POLICY_VERSION);
  assert.equal(res.appliedRate, 0.0275);
  assert.equal(res.annualContributionBeforeMinimum, 6600);
  assert.equal(res.annualContributionAtRate, 6600);
  assert.equal(res.minimumContributionFloorApplied, false);
  assert.equal(res.appliedMinimumMonthly, null);
  assert.equal(res.appliedMinimumAnnual, null);
  assert.equal(res.authoritativeAnnualContribution, 6600);
  assert.equal(res.monthlyEquivalentBeforeFloor, 550);
  assert.equal(res.exactMonthlyEquivalent, 550);
  assert.equal(res.monthlyContribution, 550);
  assert.equal(res.isMonthlyEquivalentRounded, false);
});

test("contribution calculation: below minimum applies Regulation 18(2) floor (300/mo, 3,600/yr equiv)", () => {
  const res = calculateContributionFromAnnualBase(100000);
  assert.equal(res.isValid, true);
  assert.equal(res.status, "CALCULATED_MINIMUM_FLOOR");
  assert.equal(res.annualContributionBeforeMinimum, 2750);
  assert.equal(res.monthlyEquivalentBeforeFloor, 2750 / 12);
  assert.equal(res.minimumContributionFloorApplied, true);
  assert.equal(res.appliedMinimumMonthly, 300);
  assert.equal(res.appliedMinimumAnnual, 3600);
  assert.equal(res.authoritativeAnnualContribution, 3600);
  assert.equal(res.exactMonthlyEquivalent, 300);
  assert.equal(res.monthlyContribution, 300);
  assert.equal(res.isMonthlyEquivalentRounded, false);
});

test("contribution calculation: exact minimum boundary behaviour (130,909 vs 130,910 and exact break-even)", () => {
  const exactBreakEven = (300 * 12) / 0.0275; // 130909.0909...
  const atBreakEven = calculateContributionFromAnnualBase(exactBreakEven);
  assert.equal(atBreakEven.isValid, true);
  assert.equal(atBreakEven.minimumContributionFloorApplied, false);
  assert.equal(atBreakEven.authoritativeAnnualContribution, 3600);
  assert.equal(atBreakEven.monthlyContribution, 300);

  const justBelow = calculateContributionFromAnnualBase(130909);
  assert.equal(justBelow.minimumContributionFloorApplied, true);
  assert.equal(justBelow.authoritativeAnnualContribution, 3600);
  assert.equal(justBelow.monthlyContribution, 300);

  const justAbove = calculateContributionFromAnnualBase(130910);
  assert.equal(justAbove.minimumContributionFloorApplied, false);
  assert.equal(justAbove.authoritativeAnnualContribution, 3600.03);
  assert.equal(justAbove.monthlyContribution, 300);
  assert.equal(justAbove.isMonthlyEquivalentRounded, true);
});

// ─── 2. ANNUAL / MONTHLY CONSISTENCY & ROUNDING ───────────────────────────────

test("contribution calculation: fractional shilling cases preserve authoritative annual figure without 12x rounding drift", () => {
  // 270,000 * 0.0275 = 7,425/yr -> 618.75/mo -> ~619 displayed
  const case270 = calculateContributionFromAnnualBase(270000);
  assert.equal(case270.authoritativeAnnualContribution, 7425);
  assert.equal(case270.exactMonthlyEquivalent, 618.75);
  assert.equal(case270.monthlyContribution, 619);
  assert.equal(case270.isMonthlyEquivalentRounded, true);
  assert.notEqual(case270.monthlyContribution * 12, case270.authoritativeAnnualContribution);

  // 180,000 * 0.0275 = 4,950/yr -> 412.50/mo -> ~413 displayed
  const case180 = calculateContributionFromAnnualBase(180000);
  assert.equal(case180.authoritativeAnnualContribution, 4950);
  assert.equal(case180.exactMonthlyEquivalent, 412.5);
  assert.equal(case180.monthlyContribution, 413);
  assert.equal(case180.isMonthlyEquivalentRounded, true);

  // 360,000 * 0.0275 = 9,900/yr -> 825/mo exact whole shilling
  const case360 = calculateContributionFromAnnualBase(360000);
  assert.equal(case360.authoritativeAnnualContribution, 9900);
  assert.equal(case360.exactMonthlyEquivalent, 825);
  assert.equal(case360.monthlyContribution, 825);
  assert.equal(case360.isMonthlyEquivalentRounded, false);
  assert.equal(case360.monthlyContribution * 12, case360.authoritativeAnnualContribution);
});

// ─── 3. BOUNDARY & INVALID INPUTS ─────────────────────────────────────────────

test("contribution calculation: explicit zero is valid while missing/negative/non-finite inputs fail closed without becoming 0 or 300", () => {
  const zero = calculateContributionFromAnnualBase(0);
  assert.equal(zero.isValid, true);
  assert.equal(zero.minimumContributionFloorApplied, true);
  assert.equal(zero.authoritativeAnnualContribution, 3600);
  assert.equal(zero.monthlyContribution, 300);

  const invalidCases = [
    ["", "MISSING_ANNUAL_BASE"],
    ["   ", "MISSING_ANNUAL_BASE"],
    [null, "MISSING_ANNUAL_BASE"],
    [undefined, "MISSING_ANNUAL_BASE"],
    [-1, "NEGATIVE_ANNUAL_BASE"],
    [-25000, "NEGATIVE_ANNUAL_BASE"],
    [NaN, "INVALID_ANNUAL_BASE"],
    [Infinity, "INVALID_ANNUAL_BASE"],
    [-Infinity, "INVALID_ANNUAL_BASE"],
    ["0x10", "INVALID_ANNUAL_BASE"],
    [true, "INVALID_ANNUAL_BASE"],
    [[], "INVALID_ANNUAL_BASE"],
    [MAX_ANNUAL_CONTRIBUTION_BASE_KSH + 1, "EXCEEDS_MAX_ANNUAL_BASE"],
    [1e308, "EXCEEDS_MAX_ANNUAL_BASE"],
  ];

  for (const [badValue, expectedStatus] of invalidCases) {
    const res = calculateContributionFromAnnualBase(badValue);
    assert.equal(res.isValid, false, `Expected invalid for ${String(badValue)}`);
    assert.equal(res.isAvailable, false);
    assert.equal(res.status, expectedStatus);
    assert.equal(res.authoritativeAnnualContribution, null);
    assert.equal(res.monthlyContribution, null);
    assert.equal(res.contributionCalculation, null);
    assert.equal(res.minimumContributionFloorApplied, null);
  }

  // Very large valid input within prototype ceiling
  const large = calculateContributionFromAnnualBase(1_000_000_000);
  assert.equal(large.isValid, true);
  assert.equal(large.authoritativeAnnualContribution, 27_500_000);
  assert.equal(large.exactMonthlyEquivalent, 27_500_000 / 12);
  assert.equal(large.monthlyContribution, Math.round(27_500_000 / 12));

  // Unknown policy version fails closed
  const badPolicy = resolveContributionPolicy("nonexistent-policy");
  assert.equal(badPolicy.isValid, false);
  const badPolicyCalc = calculateContributionFromAnnualBase(240000, {
    policyVersion: "nonexistent-policy",
  });
  assert.equal(badPolicyCalc.isValid, false);
  assert.equal(badPolicyCalc.status, "INVALID_POLICY");
  assert.equal(badPolicyCalc.monthlyContribution, null);
});

// ─── 4. CONSUMER PARITY ───────────────────────────────────────────────────────

test("consumer parity: direct calculator, simulator, receipt view model, and correction agree on identical assessment bases", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;
  for (const annualNet of [60000, 240000, 270000, 360000]) {
    const sources = [
      {
        id: "src-1",
        sourceType: "SELF_EMPLOYMENT",
        label: "Shop",
        amountReceivedKsh: annualNet,
        directCostsKsh: 0,
        monthsObserved: 12,
        observationStartDate: period.startDate,
        observationEndDate: period.endDate,
      },
    ];
    const snapshot = calculateHouseholdIncome(sources, period);
    const inputs = baseHousehold({
      monthlyNetEarnedIncome: snapshot.monthlyEarnedNetKsh,
      incomeSources: sources,
      incomeAssessmentSnapshot: snapshot,
    });

    const direct = calculateContributionFromAnnualBase(annualNet);
    const currentComp = calculateCurrentModelContribution(annualNet);
    const proposed = calculateProposedModel(inputs);
    const receipt = buildReceiptViewModel({
      d: inputs,
      next: { ...proposed, incomeAssessmentSnapshot: snapshot },
    });
    const receiptFallbackFromAgi = buildReceiptViewModel({
      d: inputs,
      next: {
        adjustedGrossIncome: proposed.adjustedGrossIncome,
        modelVersion: proposed.modelVersion,
        incomeAssessmentSnapshot: snapshot,
      },
    });
    const correction = recalculateCorrectedSource({
      originalInputs: inputs,
      originalResults: {
        d: inputs,
        next: { ...proposed, incomeAssessmentSnapshot: snapshot },
        adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false },
      },
      sourceId: "src-1",
      correctedAmountReceivedKsh: annualNet,
      explanation: "No numeric change verification",
      adminParams: { enableExperimentalPolicyAdjustments: false },
    });

    assert.equal(currentComp.authoritativeAnnualContribution, direct.authoritativeAnnualContribution);
    assert.equal(currentComp.monthly, direct.monthlyContribution);
    assert.equal(currentComp.contributionPolicyVersion, direct.policyVersion);

    assert.equal(proposed.contributionCalculation.authoritativeAnnualContribution, direct.authoritativeAnnualContribution);
    assert.equal(proposed.monthlyContribution, direct.monthlyContribution);
    assert.equal(proposed.contributionRate, direct.appliedRate);
    assert.equal(proposed.minimumContributionFloorApplied, direct.minimumContributionFloorApplied);
    assert.equal(proposed.contributionPolicyVersion, direct.policyVersion);

    for (const r of [receipt, receiptFallbackFromAgi]) {
      assert.equal(r.contribution.authoritativeAnnualContribution, direct.authoritativeAnnualContribution);
      assert.equal(r.contribution.finalMonthlyEquivalent, direct.monthlyContribution);
      assert.equal(r.contribution.rate, direct.appliedRate);
      assert.equal(r.contribution.minimumContributionFloorApplied, direct.minimumContributionFloorApplied);
      assert.equal(r.contribution.policyVersion, direct.policyVersion);
    }

    assert.equal(correction.comparison.revisedAuthoritativeAnnualContribution, direct.authoritativeAnnualContribution);
    assert.equal(correction.comparison.revisedMonthlyContribution, direct.monthlyContribution);
    assert.equal(correction.comparison.minimumFloorStillApplied, direct.minimumContributionFloorApplied);
    assert.equal(correction.comparison.contributionPolicyVersion, direct.policyVersion);
  }
});

// ─── 5. HISTORICAL COMPATIBILITY ──────────────────────────────────────────────

test("historical compatibility: original AGI v2.1 hash, model version IDs, and historical indigence outputs remain preserved", () => {
  const originalPath = path.join(mvpRoot, "src/lib/AlgorithmSimulation.original-agi-v2.1.js");
  // Canonical LF-normalized SHA-256 (Windows CRLF checkout: 4A2BE4D7583E57AB8D013784C30F96A0602BEDCB7A8E7E752D47C969B70D28D7)
  const normalizedOriginal = fs.readFileSync(originalPath, "utf8").replace(/\r\n/g, "\n");
  const digest = crypto
    .createHash("sha256")
    .update(normalizedOriginal, "utf8")
    .digest("hex")
    .toUpperCase();
  assert.equal(
    digest,
    "8D6FB8E4FABF10432D7094CC35E9C8BB509AF51F6D8B4C6427CF147057A683EC"
  );

  const versions = calculateProposedModelVersions(
    baseHousehold({ monthlyNetEarnedIncome: 5000, landAcreage: 2 })
  );
  assert.equal(versions.originalAgi.id, "asset-liquidity-agi-v2.1");
  assert.equal(versions.declaredIncome.id, "declared-income-agi-v1.2");
  assert.equal(versions.declaredIncome.result.contributionPolicyVersion, CONTRIBUTION_POLICY_CONFIG.policyVersion);

  const resolvedHistorical = resolveAssessmentContribution(versions.originalAgi.result);
  assert.equal(resolvedHistorical.isAvailable, true);
  assert.equal(
    resolvedHistorical.finalMonthlyEquivalent,
    versions.originalAgi.result.monthlyContribution
  );
});

// ─── 6. CORRECTION WORKFLOW BEHAVIOUR ─────────────────────────────────────────

test("correction behaviour: recalculates contribution cleanly, preserves original & policy, and rejects invalid corrected inputs", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;
  const origSources = [
    {
      id: "src-biz",
      sourceType: "SELF_EMPLOYMENT",
      label: "Retail stall",
      amountReceivedKsh: 240000,
      directCostsKsh: 0,
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate,
    },
  ];
  const origSnapshot = calculateHouseholdIncome(origSources, period);
  const origInputs = baseHousehold({
    monthlyNetEarnedIncome: origSnapshot.monthlyEarnedNetKsh,
    incomeSources: origSources,
    incomeAssessmentSnapshot: origSnapshot,
  });
  const origProposed = calculateProposedModel(origInputs);
  const origResults = {
    d: origInputs,
    next: { ...origProposed, incomeAssessmentSnapshot: origSnapshot },
    adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false },
  };

  // Correct 240,000 -> 360,000
  const upgraded = recalculateCorrectedSource({
    originalInputs: origInputs,
    originalResults: origResults,
    sourceId: "src-biz",
    correctedAmountReceivedKsh: 360000,
    explanation: "Added missing M-Pesa sales",
    adminParams: origResults.adminParamsSnapshot,
  });
  assert.equal(upgraded.comparison.originalMonthlyContribution, 550);
  assert.equal(upgraded.comparison.originalAuthoritativeAnnualContribution, 6600);
  assert.equal(upgraded.comparison.revisedMonthlyContribution, 825);
  assert.equal(upgraded.comparison.revisedAuthoritativeAnnualContribution, 9900);
  assert.equal(upgraded.comparison.monthlyDifference, 275);
  assert.equal(upgraded.comparison.contributionPolicyVersion, DEFAULT_CONTRIBUTION_POLICY_VERSION);
  assert.equal(upgraded.revisedResults.next.modelVersion, origProposed.modelVersion);
  // Original untouched
  assert.equal(origInputs.incomeSources[0].amountReceivedKsh, 240000);

  // Invalid corrected values fail closed without inventing contribution figures
  for (const badAmount of [-500, "not-a-number", Infinity]) {
    assert.throws(() =>
      recalculateCorrectedSource({
        originalInputs: origInputs,
        originalResults: origResults,
        sourceId: "src-biz",
        correctedAmountReceivedKsh: badAmount,
        explanation: "Invalid check",
        adminParams: origResults.adminParamsSnapshot,
      })
    );
  }

  // Missing original contribution does not silently default to 300
  const withoutOrigContrib = recalculateCorrectedSource({
    originalInputs: origInputs,
    originalResults: {
      next: { modelVersion: origProposed.modelVersion },
      adminParamsSnapshot: origResults.adminParamsSnapshot,
    },
    sourceId: "src-biz",
    correctedAmountReceivedKsh: 240000,
    explanation: "Baseline metadata check",
    adminParams: origResults.adminParamsSnapshot,
  });
  assert.equal(withoutOrigContrib.comparison.originalMonthlyContribution, null);
  assert.equal(withoutOrigContrib.comparison.originalAuthoritativeAnnualContribution, null);
  assert.equal(withoutOrigContrib.comparison.monthlyDifference, null);
  assert.equal(withoutOrigContrib.comparison.revisedMonthlyContribution, 550);
  assert.doesNotMatch(withoutOrigContrib.comparison.explanationText, /\bnull\b/);
});

// ─── 7. FINAL POLISH: HISTORICAL GUARD, FORMATTING & REG. 19 BOUNDARY ─────────

test("historical detection guard: requires explicit 'SHA PMT v2.1 Optimization' modelName for indigence fallback", () => {
  // Actual historical v2.1 indigent output preserved
  const v21Indigent = calculateProposedModelVersions(
    baseHousehold({ monthlyNetEarnedIncome: 5000, landAcreage: 0 })
  ).originalAgi.result;
  const resolvedIndigent = resolveAssessmentContribution(v21Indigent);
  assert.equal(v21Indigent.modelName, "SHA PMT v2.1 Optimization");
  assert.equal(v21Indigent.isIndigent, true);
  assert.equal(resolvedIndigent.status, "HISTORICAL_INDIGENT_BAND_PRESERVED");
  assert.equal(resolvedIndigent.finalMonthlyEquivalent, 300);
  assert.equal(resolvedIndigent.authoritativeAnnualContribution, 3600);

  // Actual historical v2.1 non-indigent output preserved (historical v2.1 reads avgRetainedBalance)
  const v21NonIndigent = calculateProposedModelVersions(
    baseHousehold({ householdSize: 1, monthlyNetEarnedIncome: 22500, avgRetainedBalance: 60000, landAcreage: 0 })
  ).originalAgi.result;
  const resolvedNonIndigent = resolveAssessmentContribution(v21NonIndigent);
  assert.equal(v21NonIndigent.isIndigent, false);
  assert.equal(v21NonIndigent.adjustedGrossIncome, 504000);
  assert.equal(v21NonIndigent.monthlyContribution, 1155);
  assert.equal(resolvedNonIndigent.finalMonthlyEquivalent, v21NonIndigent.monthlyContribution);

  // Current assessment carrying spurious isIndigent: true still uses its complete contributionCalculation
  const currentInputs = baseHousehold({ monthlyNetEarnedIncome: 22500 });
  const currentWithSpuriousFlag = {
    ...calculateProposedModel(currentInputs),
    isIndigent: true,
    monthlyContribution: 300,
  };
  const resolvedCurrent = resolveAssessmentContribution(currentWithSpuriousFlag);
  assert.equal(resolvedCurrent.status, "CALCULATED_RATE_BASED");
  assert.equal(resolvedCurrent.authoritativeAnnualContribution, 7425);
  assert.equal(resolvedCurrent.finalMonthlyEquivalent, 619);

  // Partial current assessment (no contributionCalculation) carrying spurious isIndigent: true must NOT enter historical fallback
  const partialCurrent = {
    modelVersion: "declared-income-agi-v1.2",
    modelName: "Declared-income AGI rules engine (declared-income-agi-v1.2)",
    adjustedGrossIncome: 270000,
    isIndigent: true,
    monthlyContribution: 300,
  };
  const resolvedPartial = resolveAssessmentContribution(partialCurrent);
  assert.equal(resolvedPartial.status, "CALCULATED_RATE_BASED");
  assert.notEqual(resolvedPartial.status, "HISTORICAL_INDIGENT_BAND_PRESERVED");
  assert.equal(resolvedPartial.authoritativeAnnualContribution, 7425);
  assert.equal(resolvedPartial.finalMonthlyEquivalent, 619);
});

test("consistent currency formatting preserves fractional cents for KSh 270,000 and KSh 130,910", () => {
  assert.equal(formatNumericKsh(7425), "7,425");
  assert.equal(formatKshAmount(618.75), "KSh 618.75");
  assert.equal(formatKshAmount(3600.03), "KSh 3,600.03");
  assert.equal(formatKshAmount(300.0025), "KSh 300.0025");

  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;
  for (const [annualNet, expectedAnnualText, expectedExactMoText, expectedApproxMoText] of [
    [270000, "KSh 7,425", "KSh 618.75", "~KSh 619"],
    [130910, "KSh 3,600.03", "KSh 300.0025", "~KSh 300"],
  ]) {
    const src = [
      {
        id: `src-${annualNet}`,
        sourceType: "SELF_EMPLOYMENT",
        label: "Shop",
        amountReceivedKsh: annualNet,
        directCostsKsh: 0,
        monthsObserved: 12,
        observationStartDate: period.startDate,
        observationEndDate: period.endDate,
      },
    ];
    const snap = calculateHouseholdIncome(src, period);
    const inputs = baseHousehold({
      monthlyNetEarnedIncome: snap.monthlyEarnedNetKsh,
      incomeSources: src,
      incomeAssessmentSnapshot: snap,
    });
    const next = { ...calculateProposedModel(inputs), incomeAssessmentSnapshot: snap };
    const receipt = buildReceiptViewModel({ d: inputs, next });
    const text = formatV3TextStatement({ d: inputs, next }, receipt);

    assert.ok(text.includes(`CALCULATED ANNUAL REFERENCE (ILLUSTRATIVE): ${expectedAnnualText}`), `Missing ${expectedAnnualText}`);
    assert.ok(text.includes(`exact: ${expectedExactMoText}`), `Missing exact ${expectedExactMoText}`);
    assert.ok(text.includes(expectedApproxMoText), `Missing approx ${expectedApproxMoText}`);
    assert.ok(text.includes("Do not multiply"), "Missing non-reconstruction rounding note");
  }
});

test("Regulation 19 zero-income distinction separates explicit declaration, deduction-clamped zero, missing, invalid, and blocked bases", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;

  // 1. Explicit no-earned-income declaration (valid)
  const zeroInputs = baseHousehold({
    monthlyNetEarnedIncome: 0,
    hasNoEarnedIncome: true,
    incomeSources: [],
  });
  const zeroNext = calculateProposedModel(zeroInputs);
  const zeroReceipt = buildReceiptViewModel({ d: zeroInputs, next: zeroNext });
  const zeroText = formatV3TextStatement({ d: zeroInputs, next: zeroNext }, zeroReceipt);
  assert.equal(zeroNext.monthlyContribution, 300);
  assert.equal(zeroNext.isIndigent, null);
  assert.equal(zeroReceipt.financialAssistanceBoundary.zeroIncomeClassification, "EXPLICIT_NO_EARNED_INCOME_DECLARED");
  assert.equal(zeroReceipt.financialAssistanceBoundary.hasExplicitNoEarnedIncomeDeclaration, true);
  assert.equal(zeroReceipt.financialAssistanceBoundary.hasZeroCalculatedBase, false);
  assert.equal(zeroReceipt.financialAssistanceBoundary.pathway, "REGULATION_18_REFERENCE_ZERO_EARNINGS_SCREENING_REQUIRED");
  assert.equal(zeroReceipt.financialAssistanceBoundary.requiresAssistanceDisclaimer, true);
  assert.equal(zeroReceipt.financialAssistanceBoundary.isMemberPaymentObligationEstablished, false);
  assert.match(zeroText, /REGULATION 19 BOUNDARY:/);
  assert.match(zeroText, /does NOT establish indigence/i);

  // 2. Positive earned income reduced to zero AGI by experimental deductions — NOT zero declared income!
  const clampedInputs = baseHousehold({
    monthlyNetEarnedIncome: 10000,
    householdSize: 4,
    hasNoEarnedIncome: false,
  });
  const clampedNext = calculateProposedModel(clampedInputs, {
    enableExperimentalPolicyAdjustments: true,
  });
  assert.equal(clampedNext.estimatedAnnualIncome, 120000);
  assert.equal(clampedNext.adjustedGrossIncome, 0);
  assert.equal(clampedNext.isIndigent, null);
  const clampedBoundary = resolveFinancialAssistanceBoundary(clampedNext, clampedInputs);
  assert.equal(clampedBoundary.zeroIncomeClassification, "ZERO_BASE_AFTER_DEDUCTIONS");
  assert.equal(clampedBoundary.hasExplicitNoEarnedIncomeDeclaration, false);
  assert.equal(clampedBoundary.hasZeroCalculatedBase, true);
  assert.equal(clampedBoundary.pathway, "REGULATION_18_REFERENCE_ZERO_CALCULATED_BASE");
  assert.equal(clampedBoundary.requiresAssistanceDisclaimer, true);
  assert.doesNotMatch(clampedBoundary.obligationLabel, /zero declared earned income/i);

  // 3. Zero calculated base without explicit zero-earned-income declaration
  const numericZeroInputs = baseHousehold({
    monthlyNetEarnedIncome: 0,
    hasNoEarnedIncome: false,
  });
  const numericZeroNext = calculateProposedModel(numericZeroInputs);
  const numericZeroBoundary = resolveFinancialAssistanceBoundary(numericZeroNext, numericZeroInputs);
  assert.equal(numericZeroBoundary.zeroIncomeClassification, "ZERO_CALCULATED_BASE_NO_DECLARATION");
  assert.equal(numericZeroBoundary.hasExplicitNoEarnedIncomeDeclaration, false);
  assert.equal(numericZeroBoundary.hasZeroCalculatedBase, true);
  assert.equal(numericZeroBoundary.pathway, "REGULATION_18_REFERENCE_ZERO_CALCULATED_BASE");

  // 4. Missing/null or invalid AGI never coerces to zero or triggers zero-income screening
  for (const badAgi of [null, undefined, "", NaN, -500]) {
    const b = resolveFinancialAssistanceBoundary(
      { adjustedGrossIncome: badAgi },
      baseHousehold({ hasNoEarnedIncome: false })
    );
    assert.equal(b.zeroIncomeClassification, "MISSING_OR_INVALID_BASE");
    assert.equal(b.hasZeroCalculatedBase, false);
    assert.equal(b.pathway, "REGULATION_18_REFERENCE_MISSING_OR_INVALID_BASE");
    assert.equal(b.isMemberPaymentObligationEstablished, false);
  }

  // 5. Negative-net blocked assessment takes precedence even if caller passes zero AGI
  const negSnap = calculateHouseholdIncome(
    [
      {
        id: "neg-src",
        sourceType: "SELF_EMPLOYMENT",
        amountReceivedKsh: 50000,
        expenses: [{ id: "e1", category: "RENT_UTILITIES", amountKsh: 80000 }],
        monthsObserved: 12,
        observationStartDate: period.startDate,
        observationEndDate: period.endDate,
      },
    ],
    period
  );
  const negBoundary = resolveFinancialAssistanceBoundary(
    { adjustedGrossIncome: 0, incomeAssessmentSnapshot: negSnap },
    baseHousehold({ hasNoEarnedIncome: true })
  );
  assert.equal(negBoundary.isAssessmentBlocked, true);
  assert.equal(negBoundary.zeroIncomeClassification, "NOT_ESTABLISHED_BLOCKED");
  assert.equal(negBoundary.pathway, "ASSESSMENT_BLOCKED_PENDING_REVIEW");
  assert.equal(negBoundary.requiresAssistanceDisclaimer, false);
  assert.equal(negBoundary.isGovernmentAssistanceApproved, false);
});

test("Regulation 19 request vs determination vs authorised approval provenance", () => {
  const lowInputs = baseHousehold({ monthlyNetEarnedIncome: 5000, hasNoEarnedIncome: false });
  const lowNext = calculateProposedModel(lowInputs);

  // 1. No assistance status or request
  const noneBoundary = resolveFinancialAssistanceBoundary(lowNext, lowInputs);
  assert.equal(noneBoundary.pathway, "REGULATION_18_REFERENCE_ONLY");
  assert.equal(noneBoundary.isAssistanceRequested, false);
  assert.equal(noneBoundary.isAssistanceDeterminationPending, false);
  assert.equal(noneBoundary.isGovernmentAssistanceApproved, false);
  assert.equal(noneBoundary.requiresAssistanceDisclaimer, false);
  assert.equal(noneBoundary.approvalProvenanceStatus, "NO_APPROVAL_RECORDED");

  // 2. Member requests assistance — NOT an agency pending determination or approval
  const reqInputs = baseHousehold({
    monthlyNetEarnedIncome: 5000,
    memberAssistanceRequested: true,
  });
  const reqNext = calculateProposedModel(reqInputs);
  const reqReceipt = buildReceiptViewModel({ d: reqInputs, next: reqNext });
  const reqText = formatV3TextStatement({ d: reqInputs, next: reqNext }, reqReceipt);
  assert.equal(reqNext.financialAssistanceStatus, "NOT_ASSESSED");
  assert.equal(reqNext.financialAssistanceSummary.authorisedDetermination, false);
  assert.equal(reqReceipt.financialAssistanceBoundary.pathway, "REGULATION_19_ASSISTANCE_REQUESTED_NOT_ASSESSED");
  assert.equal(reqReceipt.financialAssistanceBoundary.isAssistanceRequested, true);
  assert.equal(reqReceipt.financialAssistanceBoundary.isAssistanceDeterminationPending, false);
  assert.equal(reqReceipt.financialAssistanceBoundary.isGovernmentAssistanceApproved, false);
  assert.equal(reqReceipt.financialAssistanceBoundary.requiresAssistanceDisclaimer, true);
  assert.match(reqText, /Reference monthly equivalent \(not out-of-pocket obligation\):/);

  // 3. Pending and referred agency determinations
  for (const status of ["PENDING", "PENDING_DETERMINATION", "REFERRED"]) {
    const b = resolveFinancialAssistanceBoundary(
      {
        ...lowNext,
        financialAssistanceStatus: status,
        financialAssistanceSummary: { status, authorisedDetermination: false },
      },
      lowInputs
    );
    assert.equal(b.pathway, "REGULATION_19_DETERMINATION_PENDING");
    assert.equal(b.isAssistanceDeterminationPending, true);
    assert.equal(b.isGovernmentAssistanceApproved, false);
    assert.equal(b.requiresAssistanceDisclaimer, true);
  }

  // 4. Generic ELIGIBLE or unverified approval token without authorisedDetermination: true
  for (const unverifiedStatus of ["ELIGIBLE", "APPROVED", "GOVERNMENT_FUNDED"]) {
    const b = resolveFinancialAssistanceBoundary(
      {
        ...lowNext,
        financialAssistanceStatus: unverifiedStatus,
        financialAssistanceSummary: { status: unverifiedStatus, authorisedDetermination: false },
      },
      lowInputs
    );
    assert.equal(b.isGovernmentAssistanceApproved, false);
    assert.equal(b.approvalProvenanceStatus, "UNVERIFIED_STATUS_NO_AUTHORISED_DETERMINATION");
    assert.equal(b.pathway, "REGULATION_18_REFERENCE_UNVERIFIED_ASSISTANCE_STATUS");
    assert.equal(b.requiresAssistanceDisclaimer, true);
  }

  // 5. Authorised government-assistance determination (illustrative/external test fixture)
  const approvedNext = {
    ...lowNext,
    financialAssistanceStatus: "GOVERNMENT_FUNDED",
    financialAssistanceSummary: {
      status: "GOVERNMENT_FUNDED",
      authorisedDetermination: true,
    },
  };
  const approvedReceipt = buildReceiptViewModel({ d: lowInputs, next: approvedNext });
  const approvedText = formatV3TextStatement({ d: lowInputs, next: approvedNext }, approvedReceipt);
  assert.equal(approvedReceipt.financialAssistanceBoundary.pathway, "REGULATION_19_GOVERNMENT_ASSISTANCE_APPROVED");
  assert.equal(approvedReceipt.financialAssistanceBoundary.isGovernmentAssistanceApproved, true);
  assert.equal(approvedReceipt.financialAssistanceBoundary.authorisedDetermination, true);
  assert.equal(approvedReceipt.financialAssistanceBoundary.requiresAssistanceDisclaimer, true);
  assert.equal(approvedReceipt.financialAssistanceBoundary.isMemberPaymentObligationEstablished, false);
  assert.match(approvedReceipt.financialAssistanceBoundary.obligationNotice, /not a household out-of-pocket payment obligation/i);
  assert.match(approvedText, /Reference monthly equivalent \(not out-of-pocket obligation\):/);
});

test("blocked assessments take precedence over assistance notices and payment UI hides payable demands", () => {
  const period = DEFAULT_COMMON_ASSESSMENT_PERIOD;

  // Unverified GROUP_FUNDS blocked snapshot
  const chamaBlockedSnap = calculateHouseholdIncome(
    [
      {
        id: "chama-1",
        sourceType: "GROUP_FUNDS",
        amountReceivedKsh: 60000,
        monthsObserved: 12,
        isCustodialVerified: true,
        observationStartDate: period.startDate,
        observationEndDate: period.endDate,
      },
    ],
    period
  );
  // Incomplete inventory blocked snapshot
  const invBlockedSnap = calculateHouseholdIncome(
    [
      {
        id: "shop-inc",
        sourceType: "SELF_EMPLOYMENT",
        amountReceivedKsh: 180000,
        openingStockKsh: 25000,
        monthsObserved: 12,
        observationStartDate: period.startDate,
        observationEndDate: period.endDate,
      },
    ],
    period
  );

  for (const snap of [chamaBlockedSnap, invBlockedSnap]) {
    const blockedDisplay = buildIllustrativeContributionDisplay(
      {
        adjustedGrossIncome: 270000,
        monthlyContribution: 619,
        financialAssistanceStatus: "GOVERNMENT_FUNDED",
        financialAssistanceSummary: { status: "GOVERNMENT_FUNDED", authorisedDetermination: true },
        incomeAssessmentSnapshot: snap,
      },
      baseHousehold({ hasNoEarnedIncome: true, memberAssistanceRequested: true })
    );
    assert.equal(blockedDisplay.showAmount, false);
    assert.equal(blockedDisplay.boundary.isAssessmentBlocked, true);
    assert.equal(blockedDisplay.boundary.pathway, "ASSESSMENT_BLOCKED_PENDING_REVIEW");
    assert.equal(blockedDisplay.boundary.isGovernmentAssistanceApproved, false);
    assert.doesNotMatch(blockedDisplay.title + blockedDisplay.statusLine + blockedDisplay.disclaimer, /pay now|due this month/i);
  }

  // Standard completed assessment (KSh 270,000 -> 7,425/yr, ~619/mo)
  const stdInputs = baseHousehold({ monthlyNetEarnedIncome: 22500 });
  const stdNext = calculateProposedModel(stdInputs);
  const stdDisplay = buildIllustrativeContributionDisplay(stdNext, stdInputs);
  assert.equal(stdDisplay.showAmount, true);
  assert.equal(stdDisplay.monthlyEquivalent, 619);
  assert.equal(stdDisplay.authoritativeAnnualContribution, 7425);
  assert.equal(stdDisplay.isMonthlyEquivalentRounded, true);
  assert.match(stdDisplay.monthlyLabel, /~KSh 619\/mo/);
  assert.match(stdDisplay.monthlyLabel, /exact: KSh 618\.75\/mo/);
  assert.match(stdDisplay.disclaimer, /not a live payment request/i);
  assert.doesNotMatch(stdDisplay.title + stdDisplay.statusLine + stdDisplay.monthlyLabel + stdDisplay.disclaimer, /pay now|due this month/i);

  // Requested, pending, and approved government assistance hide amount on illustrative payment screen
  const lowInputs = baseHousehold({ monthlyNetEarnedIncome: 5000 });
  const lowNext = calculateProposedModel(lowInputs);
  for (const [resObj, inpObj] of [
    [calculateProposedModel({ ...lowInputs, memberAssistanceRequested: true }), { ...lowInputs, memberAssistanceRequested: true }],
    [{ ...lowNext, financialAssistanceStatus: "PENDING_DETERMINATION", financialAssistanceSummary: { status: "PENDING_DETERMINATION", authorisedDetermination: false } }, lowInputs],
    [{ ...lowNext, financialAssistanceStatus: "GOVERNMENT_FUNDED", financialAssistanceSummary: { status: "GOVERNMENT_FUNDED", authorisedDetermination: true } }, lowInputs],
  ]) {
    const disp = buildIllustrativeContributionDisplay(resObj, inpObj);
    assert.equal(disp.showAmount, false);
    assert.doesNotMatch(disp.title + disp.statusLine + disp.disclaimer, /pay now|due this month/i);
  }

  // Correction explanation avoids "payable amount" wording on minimum floor
  const floorSources = [
    {
      id: "src-floor",
      sourceType: "SELF_EMPLOYMENT",
      label: "Small kiosk",
      amountReceivedKsh: 60000,
      directCostsKsh: 0,
      monthsObserved: 12,
      observationStartDate: period.startDate,
      observationEndDate: period.endDate,
    },
  ];
  const floorSnap = calculateHouseholdIncome(floorSources, period);
  const floorInputs = baseHousehold({
    monthlyNetEarnedIncome: floorSnap.monthlyEarnedNetKsh,
    incomeSources: floorSources,
    incomeAssessmentSnapshot: floorSnap,
  });
  const floorNext = { ...calculateProposedModel(floorInputs), incomeAssessmentSnapshot: floorSnap };
  const floorCorr = recalculateCorrectedSource({
    originalInputs: floorInputs,
    originalResults: { d: floorInputs, next: floorNext, adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false } },
    sourceId: "src-floor",
    correctedAmountReceivedKsh: 80000,
    explanation: "Adjusted receipts still under floor",
    adminParams: { enableExperimentalPolicyAdjustments: false },
  });
  assert.doesNotMatch(floorCorr.comparison.explanationText, /payable amount/i);
  assert.match(floorCorr.comparison.explanationText, /Regulation 18\(2\) reference monthly equivalent/i);
});
