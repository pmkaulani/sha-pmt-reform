import { DEFAULT_COMMON_ASSESSMENT_PERIOD } from "../lib/household-income.js";

/**
 * Synthetic Presentation Ledger Seed Registry
 *
 * Documents explicit software-demonstration income records for the SHA research
 * presentation deck without disturbing underlying preset profiles or inferring
 * zero-cost business gross receipts from a monthly net figure.
 *
 * ALL VALUES ARE SYNTHETIC DEMONSTRATION DATA ONLY.
 * No live SHA, KRA, NTSA, bank, or M-Pesa data is represented or connected.
 */

export const SCENARIO_LEDGER_SEEDS = Object.freeze({
  "Wanjiru — Retail Market Trader": Object.freeze({
    id: "wanjiru-retail-trader",
    presetName: "Wanjiru — Retail Market Trader",
    displayLabel: "Wanjiru — Retail Market Trader",
    shortRole: "Retail market trader · Nakuru",
    demoType: "structured-ledger",
    synthetic: true,
    isSalariedControl: false,
    expectedMonthlyNetKsh: 30000,
    expectedAnnualNetKsh: 360000,
    syntheticSeedNote:
      "Author-created retail market trader demonstration profile with explicit opening/closing stock, purchases, COGS, and operating expenses (KSh 540,000 gross − KSh 180,000 costs = KSh 360,000 annual net).",
    householdHead: "Wanjiru",
    dependantCount: 4,
    hasNoEarnedIncome: false,
    // Wanjiru already carries the authoritative structured ledger on PRESETS.
    usePresetIncomeSources: true
  }),

  "Mama Wanjiku — Chama Treasurer": Object.freeze({
    id: "mama-wanjiku-chama-treasurer",
    presetName: "Mama Wanjiku — Chama Treasurer",
    displayLabel: "Mama Wanjiku — Chama Treasurer",
    shortRole: "Rural shopkeeper & chama treasurer · Kakamega",
    demoType: "structured-ledger",
    synthetic: true,
    isSalariedControl: false,
    expectedMonthlyNetKsh: 18000,
    expectedAnnualNetKsh: 216000,
    syntheticSeedNote:
      "Synthetic software-demonstration shop ledger seeded to reconcile to KSh 18,000/month net earnings (KSh 420,000 gross − KSh 204,000 costs = KSh 216,000/year). High M-Pesa velocity (KSh 120,000/mo) and balance (KSh 110,000) remain separated as chama/treasurer context.",
    householdHead: "Mama Wanjiku (Chama Treasurer)",
    dependantCount: 3,
    hasNoEarnedIncome: false,
    incomeSources: Object.freeze([
      Object.freeze({
        id: "src-chama-treasurer-shop",
        sourceType: "SELF_EMPLOYMENT",
        label: "Rural retail shop (synthetic demo ledger)",
        amountReceivedKsh: 420000,
        directCostsKsh: 204000,
        monthsObserved: 12,
        observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
        observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
        openingStockKsh: 12000,
        closingStockKsh: 12000,
        expenses: Object.freeze([
          Object.freeze({ id: "exp-chama-stock", category: "STOCK_PURCHASES", amountKsh: 168000 }),
          Object.freeze({ id: "exp-chama-ops", category: "OTHER_OPERATING", amountKsh: 36000 })
        ])
      })
    ])
  }),

  "Mama Wanjiku": Object.freeze({
    id: "mama-wanjiku-subsistence-farmer",
    presetName: "Mama Wanjiku",
    displayLabel: "Mama Wanjiku — Subsistence Farmer",
    shortRole: "Subsistence farmer (seasonal 12-mo) · Meru",
    demoType: "structured-ledger",
    synthetic: true,
    isSalariedControl: false,
    expectedMonthlyNetKsh: 5000,
    expectedAnnualNetKsh: 60000,
    syntheticSeedNote:
      "Synthetic 12-month agriculture demonstration ledger using agricultural input and casual farm labour expense categories (KSh 96,000 produce sales − KSh 36,000 farm costs = KSh 60,000/year = KSh 5,000/month net).",
    householdHead: "Mama Wanjiku (Subsistence Farmer)",
    dependantCount: 4,
    hasNoEarnedIncome: false,
    incomeSources: Object.freeze([
      Object.freeze({
        id: "src-wanjiku-subsistence-farm",
        sourceType: "AGRICULTURE",
        label: "Smallholder crop & produce sales (synthetic 12-mo ledger)",
        amountReceivedKsh: 96000,
        directCostsKsh: 36000,
        monthsObserved: 12,
        observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
        observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
        isSeasonal: true,
        expenses: Object.freeze([
          Object.freeze({ id: "exp-farm-inputs", category: "RAW_MATERIALS_INPUTS", amountKsh: 24000 }),
          Object.freeze({ id: "exp-farm-labour", category: "LABOUR_PAYMENTS", amountKsh: 12000 })
        ])
      })
    ])
  }),

  "Informal Settlement": Object.freeze({
    id: "informal-settlement-hawker",
    presetName: "Informal Settlement",
    displayLabel: "Informal Settlement — Nairobi Hawker",
    shortRole: "Nairobi hawker · Digital debt context",
    demoType: "structured-ledger",
    synthetic: true,
    isSalariedControl: false,
    expectedMonthlyNetKsh: 7000,
    expectedAnnualNetKsh: 84000,
    syntheticSeedNote:
      "Synthetic daily vending demonstration ledger authored to reconcile to KSh 7,000/month net earnings (KSh 204,000 gross − KSh 120,000 stock & county levy costs = KSh 84,000/year). M-Pesa turnover and Fuliza defaults remain contextual only.",
    householdHead: "Nairobi Hawker (Synthetic)",
    dependantCount: 2,
    hasNoEarnedIncome: false,
    incomeSources: Object.freeze([
      Object.freeze({
        id: "src-hawker-vending",
        sourceType: "SELF_EMPLOYMENT",
        label: "Street vending stall (synthetic demo ledger)",
        amountReceivedKsh: 204000,
        directCostsKsh: 120000,
        monthsObserved: 12,
        observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
        observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
        openingStockKsh: 4000,
        closingStockKsh: 4000,
        expenses: Object.freeze([
          Object.freeze({ id: "exp-hawker-stock", category: "STOCK_PURCHASES", amountKsh: 102000 }),
          Object.freeze({ id: "exp-hawker-fees", category: "FEES_LICENCES", amountKsh: 18000 })
        ])
      })
    ])
  }),

  "Samuel (Bodaboda)": Object.freeze({
    id: "samuel-bodaboda-rider",
    presetName: "Samuel (Bodaboda)",
    displayLabel: "Samuel — Bodaboda Rider",
    shortRole: "Motorcycle taxi operator · Nakuru",
    demoType: "structured-ledger",
    synthetic: true,
    isSalariedControl: false,
    expectedMonthlyNetKsh: 15000,
    expectedAnnualNetKsh: 180000,
    syntheticSeedNote:
      "Synthetic commercial transport ledger authored to reconcile to KSh 15,000/month net (KSh 312,000 gross fares − KSh 96,000 fuel − KSh 24,000 repairs − KSh 12,000 licences = KSh 180,000/year).",
    householdHead: "Samuel",
    dependantCount: 2,
    hasNoEarnedIncome: false,
    incomeSources: Object.freeze([
      Object.freeze({
        id: "src-samuel-bodaboda",
        sourceType: "SELF_EMPLOYMENT",
        label: "Motorcycle taxi fares (synthetic demo ledger)",
        amountReceivedKsh: 312000,
        directCostsKsh: 132000,
        monthsObserved: 12,
        observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
        observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
        expenses: Object.freeze([
          Object.freeze({ id: "exp-boda-fuel", category: "FUEL_TRANSPORT", amountKsh: 96000 }),
          Object.freeze({ id: "exp-boda-repairs", category: "REPAIRS_MAINTENANCE", amountKsh: 24000 }),
          Object.freeze({ id: "exp-boda-fees", category: "FEES_LICENCES", amountKsh: 12000 })
        ])
      })
    ])
  }),

  "Urban Middle Class": Object.freeze({
    id: "urban-middle-class-salaried-control",
    presetName: "Urban Middle Class",
    displayLabel: "Urban Middle Class — Salaried Control Example",
    shortRole: "Salaried PAYE control example · Nairobi",
    demoType: "structured-ledger",
    synthetic: true,
    isSalariedControl: true,
    expectedMonthlyNetKsh: 120000,
    expectedAnnualNetKsh: 1440000,
    syntheticSeedNote:
      "Salaried control case using EMPLOYMENT_WAGES (costs disallowed under prototype rules; no business expenses fabricated) to contrast salaried payroll deductions against non-salaried means testing.",
    householdHead: "Salaried Control Case",
    dependantCount: 2,
    hasNoEarnedIncome: false,
    incomeSources: Object.freeze([
      Object.freeze({
        id: "src-urban-control-wages",
        sourceType: "EMPLOYMENT_WAGES",
        label: "Salaried employment wages (synthetic control case)",
        amountReceivedKsh: 1440000,
        directCostsKsh: 0,
        monthsObserved: 12,
        observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
        observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate
      })
    ])
  }),

  "Mzee Kamau": Object.freeze({
    id: "mzee-kamau-explicit-zero",
    presetName: "Mzee Kamau",
    displayLabel: "Mzee Kamau — Explicit Zero Earned Income",
    shortRole: "Elderly citizen (explicit zero earned income) · Nyeri",
    demoType: "explicit-zero",
    synthetic: true,
    isSalariedControl: false,
    expectedMonthlyNetKsh: 0,
    expectedAnnualNetKsh: 0,
    syntheticSeedNote:
      "Tests explicit zero earned income (hasNoEarnedIncome: true) with older-person review flags and chronic illness context. Demonstrates why KSh 300/month under Regulation 17(2) is NOT equivalent to statutory indigence / financial assistance under Regulation 18.",
    householdHead: "Mzee Kamau",
    dependantCount: 1,
    hasNoEarnedIncome: true,
    incomeSources: Object.freeze([])
  }),

  "Urban Satellite Renter": Object.freeze({
    id: "urban-satellite-renter-profile-only",
    presetName: "Urban Satellite Renter",
    displayLabel: "Urban Satellite Renter — Profile-Only Example",
    shortRole: "Kiambu renter · Profile-only example",
    demoType: "profile-only",
    synthetic: true,
    isSalariedControl: false,
    expectedMonthlyNetKsh: 35000,
    expectedAnnualNetKsh: 420000,
    syntheticSeedNote:
      "Profile-only demonstration example: the original preset specifies a synthetic KSh 35,000/month baseline and KSh 16,000 Kiambu rent without attributing a specific trade or cost breakdown. Gross receipts are intentionally not fabricated from net earnings.",
    householdHead: "Urban Satellite Renter",
    dependantCount: 3,
    hasNoEarnedIncome: false,
    incomeSources: Object.freeze([])
  }),

  "Landlord (Multi-Property)": Object.freeze({
    id: "landlord-multi-property-profile-only",
    presetName: "Landlord (Multi-Property)",
    displayLabel: "Landlord (Multi-Property) — Profile-Only Example",
    shortRole: "Multi-property landlord · Profile-only example",
    demoType: "profile-only",
    synthetic: true,
    isSalariedControl: false,
    expectedMonthlyNetKsh: 95000,
    expectedAnnualNetKsh: 1140000,
    syntheticSeedNote:
      "Profile-only demonstration example: lists 4 rental houses (3 occupied totalling KSh 60,000/month gross rent) alongside a KSh 95,000/month baseline without documented non-rental earnings or repair costs. Kept honestly profile-only rather than inventing bridging receipts.",
    householdHead: "Landlord (Multi-Property)",
    dependantCount: 2,
    hasNoEarnedIncome: false,
    incomeSources: Object.freeze([])
  })
});

export function getPresentationScenarioMeta(scenarioName) {
  if (!scenarioName || scenarioName === "Custom") {
    return {
      id: "custom-household",
      presetName: "Custom",
      displayLabel: "Custom Household (Manual Entry)",
      shortRole: "Presenter-entered household profile",
      demoType: "custom",
      synthetic: true,
      isSalariedControl: false,
      syntheticSeedNote:
        "Blank manual assessment entry. Enter structured earned-income sources or explicitly declare zero earned income before confirming."
    };
  }
  return SCENARIO_LEDGER_SEEDS[scenarioName] || {
    id: "unknown-scenario",
    presetName: scenarioName,
    displayLabel: scenarioName,
    shortRole: "Synthetic scenario profile",
    demoType: "profile-only",
    synthetic: true,
    isSalariedControl: false,
    syntheticSeedNote: "Profile-only scenario."
  };
}

/**
 * Merges presentation scenario seed fields into base preset inputs on load
 * using deep copies so preset fixtures remain immutable.
 */
export function applyPresentationScenarioSeed(scenarioName, mergedInputs) {
  const seed = SCENARIO_LEDGER_SEEDS[scenarioName];
  if (!seed) return mergedInputs;

  const next = {
    ...mergedInputs,
    householdHead: mergedInputs.householdHead || seed.householdHead || "",
    dependantCount:
      mergedInputs.dependantCount !== null && mergedInputs.dependantCount !== undefined
        ? mergedInputs.dependantCount
        : (seed.dependantCount ?? null),
    hasNoEarnedIncome: Boolean(seed.hasNoEarnedIncome)
  };

  if (seed.hasNoEarnedIncome) {
    next.monthlyNetEarnedIncome = 0;
    next.incomeSources = [];
  } else if (seed.usePresetIncomeSources && Array.isArray(mergedInputs.incomeSources)) {
    next.incomeSources = JSON.parse(JSON.stringify(mergedInputs.incomeSources));
  } else if (Array.isArray(seed.incomeSources)) {
    next.incomeSources = JSON.parse(JSON.stringify(seed.incomeSources));
  }

  return next;
}
