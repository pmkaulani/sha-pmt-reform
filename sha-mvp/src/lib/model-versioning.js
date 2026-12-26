import {
  calculateProposedModel as calculateOriginalAssetLiquidityAgi
} from "./AlgorithmSimulation.original-agi-v2.1.js";
import {
  calculateProposedModel as calculateDeclaredIncomeAgi
} from "./AlgorithmSimulation.js";
import {
  CURRENT_DECLARED_INCOME_MODEL_ID,
  CURRENT_DECLARED_INCOME_MODEL_VERSION,
  CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION,
  HISTORICAL_ORIGINAL_AGI_MODEL_ID
} from "./model-versions-constants.js";

export {
  CURRENT_DECLARED_INCOME_MODEL_ID,
  CURRENT_DECLARED_INCOME_MODEL_VERSION,
  CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION,
  HISTORICAL_ORIGINAL_AGI_MODEL_ID
};

// The models are intentionally separate. Do not merge their formulas or share
// intermediate annual-base calculations: they encode different policy hypotheses.
export const MODEL_VERSION_METADATA = Object.freeze({
  originalAgi: Object.freeze({
    id: HISTORICAL_ORIGINAL_AGI_MODEL_ID,
    version: "2.1 historical snapshot",
    label: "Original asset- and liquidity-aware AGI (historical)",
    sourceCommit: "c1a5a09cdfff15035c5bf012acc3ff932786e87a",
    baseMeaning: "A constructed assessment base using retained liquidity, eligible declared flows, capital-asset valuations and adjustments.",
    methodology: "Historical research snapshot: retained balances and seasonal liquidity; chama/fiduciary treatment; remittance and debt adjustments; SACCO capital; commercial vehicles and motorcycles; rental activity; location-adjusted land and livestock; household and vulnerability deductions.",
    institutionalApprovalStatus: "HISTORICAL_RESEARCH_SNAPSHOT_UNAPPROVED",
    notes: "Recovered historical research snapshot; indigence rules and deductions represent historical experimental assumptions and not approved statutory eligibility decisions."
  }),
  declaredIncome: Object.freeze({
    id: CURRENT_DECLARED_INCOME_MODEL_ID,
    version: CURRENT_DECLARED_INCOME_MODEL_VERSION,
    ledgerVersion: CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION,
    label: "Hardened declared-income AGI engine",
    sourceCommit: "b8095765247dce9751fc4f32bf35f0611f86ce52",
    baseMeaning: "Annualised declared net earned household income from resolved sources. Assets, retained balances, transaction activity and debt are contextual verification signals rather than direct additions to that base.",
    methodology: "Unrounded observation-period annualisation (net/months * 12) with strict income ledger integrity, authoritative annual contribution schedule, separation of review decisions from member declarations, unapproved policy deductions isolated/default-disabled, separation of contribution floor from statutory indigence, and removal of Digital Ghost / uncalibrated proxy fraud scores.",
    institutionalApprovalStatus: "RESEARCH_PROTOTYPE_UNAPPROVED",
    isOperationalPolicyApproved: false
  })
});

/**
 * Runs both proposed research models against the same household snapshot.
 * The returned objects remain separate so the UI, audit trail and research
 * comparisons cannot accidentally treat one model's base as the other's.
 *
 * Neither output is an official SHA assessment or a substitute for SHA's
 * production Regulation 21 means-testing instrument.
 */
export function calculateProposedModelVersions(inputs, adminParams = {}) {
  const originalResult = calculateOriginalAssetLiquidityAgi(inputs, adminParams);
  const declaredIncomeResult = calculateDeclaredIncomeAgi(inputs, adminParams);

  return {
    originalAgi: {
      ...MODEL_VERSION_METADATA.originalAgi,
      result: originalResult
    },
    declaredIncome: {
      ...MODEL_VERSION_METADATA.declaredIncome,
      result: declaredIncomeResult
    },
    comparison: {
      monthlyContributionDifference:
        declaredIncomeResult.monthlyContribution - originalResult.monthlyContribution,
      adjustedGrossIncomeDifference:
        declaredIncomeResult.adjustedGrossIncome - originalResult.adjustedGrossIncome,
      annualBaseDifference:
        declaredIncomeResult.estimatedAnnualIncome - originalResult.estimatedAnnualIncome
    }
  };
}
