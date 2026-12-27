// SHA Means-Testing Evaluation - v2.1 prototype rules engine
// The 2.75% contribution rate and KSh 300 monthly floor are statutory reference parameters
// for non-salaried households under Regulation 18(1) & (2) of the Social Health Insurance (General) Regulations, 2024 (Legal Notice No. 49 of 2024).
// Means testing is conducted pursuant to Regulation 21 using the criteria and mechanisms set out under the Regulations.
// Note: While the Regulations set out an urban/rural means-testing framework, complete operational parameters,
// coefficients, variable encodings, and production implementation details have not been fully disclosed.
// Current income estimations, illustrative deductions, and calculation rules are research prototype assumptions
// that require validation against SHA's official instrument, model parameters, and administrative implementation.
// Regulation 19 governs households in need of financial assistance (indigent households); applying the KSh 300
// minimum contribution under Regulation 18(2) does not constitute a statutory indigence determination.
//
// IMPORTANT (audit v2, read before citing this file to a technical reviewer):
// This entire module is a deterministic rules engine (if/else + fixed
// constants). Nothing here is "trained" and nothing "converges" — there is
// no model fitting, no loss function, no gradient step anywhere in this
// file. Any UI copy or doc that describes this as a trained/optimized model
// enforcing a learned constraint is describing software that does not
// exist. Disparity across groups (the closest thing to "equalized odds"
// this system has) is only ever known if testCurrentModelDisparityByCounty()
// below is actually run against real assessment data — it is not a property
// the formulas below guarantee by construction.

import { hashMsisdn } from './hash.js';
import {
  DEFAULT_COMMON_ASSESSMENT_PERIOD,
  INCOME_SOURCE_RULES
} from './household-income.js';
import { createDeclarationVerificationRecord } from './declaration-verification.js';
import { STATUTORY_CITATIONS } from './statutory-citations.js';
import {
  CONTRIBUTION_POLICY_CONFIG,
  MAX_MONTHLY_CONTRIBUTION_BASE_KSH,
  MAX_ANNUAL_CONTRIBUTION_BASE_KSH,
  parseStrictFiniteNumber,
  calculateContributionFromAnnualBase
} from './contribution-calculation.js';
import {
  CURRENT_DECLARED_INCOME_MODEL_ID,
  CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION
} from './model-versions-constants.js';
import {
  OPTIONAL_SHARING_SERVICE_CONFIGURED,
  OPTIONAL_DATA_SHARING_SECTION_TITLE,
  OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE,
  PROCESSING_OBJECTION_DEMO_NOTICE,
  OPTIONAL_DATA_SHARING_CHOICES,
  DATA_PROTECTION_DECLARATION_NOTE,
  normalizeOptionalDataSharingChoice,
  deriveLegacyConsentWithheld,
  resolvePrivacyPreferenceState,
  buildUpdatedPrivacyPreferenceFields
} from './privacy-preferences.js';

export {
  OPTIONAL_SHARING_SERVICE_CONFIGURED,
  OPTIONAL_DATA_SHARING_SECTION_TITLE,
  OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE,
  PROCESSING_OBJECTION_DEMO_NOTICE,
  OPTIONAL_DATA_SHARING_CHOICES,
  DATA_PROTECTION_DECLARATION_NOTE,
  normalizeOptionalDataSharingChoice,
  deriveLegacyConsentWithheld,
  resolvePrivacyPreferenceState,
  buildUpdatedPrivacyPreferenceFields
};

export const REVIEW_ROUTING_STATUSES = Object.freeze({
  NOT_REQUIRED: "NOT_REQUIRED",
  MEMBER_ASSISTANCE_REQUESTED: "MEMBER_ASSISTANCE_REQUESTED",
  EVIDENCE_UNAVAILABLE: "EVIDENCE_UNAVAILABLE",
  MANUAL_REVIEW_REQUIRED: "MANUAL_REVIEW_REQUIRED",
  EXTERNAL_REFERRAL_NOT_CONNECTED: "EXTERNAL_REFERRAL_NOT_CONNECTED"
});

export const MAX_MONTHLY_EARNED_INCOME_KSH = MAX_MONTHLY_CONTRIBUTION_BASE_KSH;
export const MAX_ANNUAL_INCOME_KSH = MAX_ANNUAL_CONTRIBUTION_BASE_KSH;

function getAssets(d) {
  return Array.isArray(d?.assets) ? d.assets : [];
}

// Shared helper (system design, post-audit-v2): derives the real vehicle
// list from either the new `d.vehicles` array or, for backward
// compatibility, the legacy single `d.assets`/`d.vehicleType` fields. Used
// by calculateProposedModel and discrepancy checks so both use the same vehicle list.
export function deriveVehicleList(d) {
  if (Array.isArray(d?.vehicles) && d.vehicles.length > 0) return d.vehicles;
  return getAssets(d).includes('CAR') ? [{ type: d?.vehicleType || 'STANDARD_OLD' }] : [];
}

/**
 * Validates household assessment inputs.
 * Ensures the authoritative declared net earned income is present, finite,
 * strictly numeric, non-negative, and within the prototype ceiling.
 */
export function validateAssessmentInputs(d) {
  const errors = [];
  if (!d || typeof d !== 'object') {
    return {
      isValid: false,
      errors: ['Household assessment input object is required.']
    };
  }
  if (
    d.monthlyNetEarnedIncome === null ||
    d.monthlyNetEarnedIncome === undefined ||
    (typeof d.monthlyNetEarnedIncome === 'string' && d.monthlyNetEarnedIncome.trim() === '')
  ) {
    errors.push('Declared monthly net earned income is required.');
  } else {
    const income = parseStrictFiniteNumber(d.monthlyNetEarnedIncome);
    if (income === null) {
      errors.push('Declared monthly net earned income must be a finite valid number.');
    } else if (income < 0) {
      errors.push('Declared monthly net earned income cannot be negative.');
    } else if (income > MAX_MONTHLY_EARNED_INCOME_KSH) {
      errors.push(`Declared monthly net earned income exceeds the prototype ceiling (KSh ${MAX_MONTHLY_EARNED_INCOME_KSH.toLocaleString()}).`);
    }
  }
  return {
    isValid: errors.length === 0,
    errors
  };
}

const ASAL_COUNTIES = {
  'Turkana': 'arid', 'Marsabit': 'arid', 'Wajir': 'arid', 'Mandera': 'arid', 
  'Garissa': 'arid', 'Isiolo': 'arid', 'Samburu': 'arid', 'Tana River': 'arid',
  'Baringo': 'semi-arid', 'West Pokot': 'semi-arid', 'Laikipia': 'semi-arid', 
  'Narok': 'semi-arid', 'Kajiado': 'semi-arid', 'Kitui': 'semi-arid', 
  'Makueni': 'semi-arid', 'Taita Taveta': 'semi-arid', 'Lamu': 'semi-arid', 
  'Kilifi': 'semi-arid', 'Kwale': 'semi-arid',
  'Embu': 'semi-arid', 'Tharaka-Nithi': 'semi-arid', 'Meru': 'semi-arid', 
  'Elgeyo Marakwet': 'semi-arid'
};

const URBAN_TIER_1 = ['Nairobi', 'Mombasa', 'Kisumu'];
const URBAN_TIER_2 = ['Nakuru', 'Uasin Gishu', 'Kiambu', 'Kisii', 'Nyeri', 'Machakos', 'Trans Nzoia'];

const COST_OF_LIVING = {
  TIER_1: 18000,
  TIER_2: 10000,
  RURAL: 4000
};

// Default rent ceilings for capping the rent deduction (can be overridden by adminParams)
const DEFAULT_MAX_RENT = {
  TIER_1: 35000,
  TIER_2: 20000,
  RURAL: 10000
};

/**
 * Author-created illustrative comparator — not SHA's instrument.
 * 
 * DISCLOSURE: This hand-authored comparator uses invented weights and demonstration constants
 * (e.g. gross M-Pesa volume factor, flat dwelling additions). It is NOT SHA's operational means-testing
 * instrument under Regulation 21(6) and the Fifth Schedule, and is NOT a reconstruction of SHA's 43-variable
 * regression. It exists solely as an illustrative baseline for software testing and interface demonstration.
 * A difference between this comparator and an AGI model does not demonstrate actual SHA overcharging.
 */
export function calculateCurrentModel(rawD) {
  const d = rawD && typeof rawD === 'object' ? rawD : {};
  const assets = getAssets(d);
  let score = 0;
  
  // Flaw 1: The Chama Trap (Velocity vs Liquidity)
  // Current model looks at gross M-Pesa volume as direct income
  if (d.grossMpesaMonthly) {
    score += (d.grossMpesaMonthly * 12) * 0.8;
  }

  // Housing Proxies
  if (d.wallMaterial === 'STONE' || d.wallMaterial === 'BRICK') score += 120000; // Flaw 11: Ancestral home trap
  if (d.roofMaterial === 'TILES') score += 150000;
  if (d.floorMaterial === 'TILES') score += 100000;
  
  // Flaw 18: Electricity as Luxury
  if (d.lightingEnergy === 'ELECTRICITY') score += 80000;

  // Assets (Flaw 7: Asset Age Ignorance - flat values regardless of depreciation)
  if (assets.includes('CAR')) score += 350000;
  if (assets.includes('MOTORCYCLE')) score += 150000;
  if (assets.includes('TV')) score += 40000;
  if (assets.includes('FRIDGE')) score += 60000;

  // Flaw 10: Arid Land Overcharge & Flaw 9: Livestock as Capital
  // Treats land and livestock identical everywhere in Kenya
  if (d.landAcreage) score += (d.landAcreage * 80000); 
  if (d.livestockCount) score += (d.livestockCount * 3800);

  // Flaw 16: Urban Penalty
  if (URBAN_TIER_1.includes(d.county) || URBAN_TIER_2.includes(d.county)) {
    score += 50000; // Penalizes urban dwellers by adding to their wealth score
  }

  // Flaw 14: Static Dependency Ratio
  score -= ((Number(d.householdSize) || 0) * 4000); 

  return Math.max(0, score);
}

/**
 * Converts a finite non-negative annual income / proxy score into a monthly
 * contribution schedule using the shared 2.75% rate and KSh 300 floor helper.
 * Returns an explicit INVALID_INPUT state when given non-finite, negative, or
 * non-numeric inputs instead of silently defaulting to the KSh 300 floor.
 */
export function calculateCurrentModelContribution(annualIncome) {
  const schedule = calculateContributionFromAnnualBase(annualIncome, {
    maxAnnualBase: MAX_ANNUAL_INCOME_KSH
  });
  if (!schedule.isValid) {
    return {
      isValid: false,
      error: 'Annual income must be a finite non-negative number within prototype limits.',
      annualIncome: null,
      monthly: null,
      contributionRate: schedule.contributionRate,
      minimumMonthlyContribution: schedule.minimumMonthlyContribution,
      contributionPolicyVersion: schedule.policyVersion,
      minimumContributionFloorApplied: null,
      contributionCalculation: null,
      contributionClassification: 'INVALID_INPUT',
      isIndigent: null,
      financialAssistanceStatus: 'NOT_ASSESSED',
      financialAssistanceSummary: {
        status: 'NOT_ASSESSED',
        reportedContext: [],
        authorisedDetermination: false,
        externalReviewConnection: 'NOT_CONNECTED',
        statutoryBoundaryNote:
          'Financial assistance under Regulation 19 is a separate statutory process and has not been assessed or determined by this prototype.'
      },
      tier: null
    };
  }

  return {
    isValid: true,
    annualIncome: schedule.annualContributionBase,
    monthly: schedule.monthlyContribution,
    annualContributionAtRate: schedule.annualContributionAtRate,
    authoritativeAnnualContribution: schedule.authoritativeAnnualContribution,
    exactMonthlyEquivalent: schedule.exactMonthlyEquivalent,
    isMonthlyEquivalentRounded: schedule.isMonthlyEquivalentRounded,
    roundingNote: schedule.roundingNote,
    contributionRate: schedule.contributionRate,
    minimumMonthlyContribution: schedule.minimumMonthlyContribution,
    contributionPolicyVersion: schedule.policyVersion,
    minimumContributionFloorApplied: schedule.minimumContributionFloorApplied,
    contributionCalculation: schedule.contributionCalculation,
    contributionClassification: schedule.contributionClassification,
    isIndigent: null,
    financialAssistanceStatus: 'NOT_ASSESSED',
    financialAssistanceSummary: {
      status: 'NOT_ASSESSED',
      reportedContext: [],
      authorisedDetermination: false,
      externalReviewConnection: 'NOT_CONNECTED',
      statutoryBoundaryNote:
        'Financial assistance under Regulation 19 is a separate statutory process and has not been assessed or determined by this prototype. Applying the Regulation 18(2) minimum floor does not establish indigence.'
    },
    tier: schedule.tier
  };
}

/**
 * Calculates the proposed SHA PMT v2.1 Optimization using the AGI model.
 */
export function calculateProposedModel(d, rawAdminParams = {}) {
  const adminParams = rawAdminParams && typeof rawAdminParams === 'object' ? rawAdminParams : {};
  // 1. Authoritative input validation
  const validation = validateAssessmentInputs(d);
  if (!validation.isValid) {
    throw new Error(`Assessment input validation failed: ${validation.errors.join("; ")}`);
  }

  let factors = [];
  const postBaseDeductions = [];

  // Authoritative earned income base: annualised net declared earned income.
  // For complete 12-month structured ledgers, preserve the exact annualised ledger total.
  const useExactSnapshotAnnualTotal =
    d.incomeAssessmentSnapshot?.canPopulatePrototypeEarnedIncomeBase === true &&
    Number(d.incomeAssessmentSnapshot?.monthlyEarnedNetKsh) === Number(d.monthlyNetEarnedIncome) &&
    Number.isFinite(d.incomeAssessmentSnapshot?.annualisedEarnedNetKsh);
  const annualBaseTotal = useExactSnapshotAnnualTotal
    ? Math.round(d.incomeAssessmentSnapshot.annualisedEarnedNetKsh)
    : Math.round(Number(d.monthlyNetEarnedIncome) * 12);
  const annualBaseItems = [
    {
      description: "Declared net earned household income (annualised)",
      amount: annualBaseTotal,
      type: "DECLARED_EARNED_INCOME",
      explanation: "Average monthly net earnings × 12 months"
    }
  ];

  // --- CONTEXTUAL FACTORS: LIQUIDITY & TRANSACTION ACTIVITY ---
  // Assets, debts, and transaction activity are treated as contextual verification factors
  // rather than arbitrarily converted into annual earned income.
  let isOffline = adminParams.triangulationOffline || false;
  let effectiveBalance = isOffline ? 0 : (d.avgRetainedBalance || 0);
  
  if (!isOffline && d.isGroupTreasurer) {
    effectiveBalance *= 0.2; // Discount 80% for group funds (illustrative prototype policy assumption — requires SHA validation)
    factors.push({ name: 'Group Treasurer Context', impact: 'High', direction: 'neutral', description: 'Retained balance discounted 80% for group fund holding (illustrative prototype policy assumption — requires SHA validation)', isFlaw: false });
  }

  // Transaction activity is recorded solely as non-scoring contextual information.
  // It is never used to infer subsistence status, livelihood, earned income, or contribution.
  if (!isOffline && ((Number(d.grossMpesaMonthly) || 0) > 0 || (Number(d.transactionCount) || 0) > 0)) {
    factors.push({
      name: 'Transaction Activity Context',
      impact: 'None',
      direction: 'neutral',
      description: 'Member-reported transaction activity — contextual information only. Not used to determine livelihood, earned income, eligibility or contribution.',
      isFlaw: false
    });
  }

  if (!isOffline) {
    if (d.isSeasonalWorker && d.lowSeasonRetainedBalance !== undefined) {
      const reportedLowSeasonBalance = Math.max(0, Number(d.lowSeasonRetainedBalance) || 0);
      factors.push({
        name: 'Seasonal Livelihood Context',
        impact: 'Medium',
        direction: 'neutral',
        description: `Declared seasonal worker. Member-reported low-season retained liquidity: KSh ${reportedLowSeasonBalance.toLocaleString()} (contextual observation only; requires a 12-month structured ledger window for annualisation and creates no automatic field referral).`,
        isFlaw: false
      });
    } else {
      factors.push({ name: 'Retained Liquidity Context', impact: 'Medium', direction: 'neutral', description: `12-month rolling avg balance: KSh ${effectiveBalance.toLocaleString()} (used as liquidity context, not direct earned income)`, isFlaw: false });
    }

    // Diaspora Remittance Context
    if (d.diasporaRemittances && d.diasporaRemittances > 0) {
      factors.push({ name: 'Diaspora Exclusion', impact: 'Medium', direction: 'neutral', description: `Excluded monthly diaspora remittance of KSh ${d.diasporaRemittances.toLocaleString()} from earned income`, isFlaw: false });
    }
  } else {
    let saccoBypass = d.hasSaccoAccount ? 'SACCO/Bank history active.' : '';
    factors.push({ name: 'Fallback Protocol Active', impact: 'High', direction: 'neutral', description: `Triangulation offline. ${saccoBypass} Relying on Secondary Physical Proxies.`, isFlaw: false });
  }

  if (d.hasSaccoAccount && d.saccoShareCapital && d.saccoShareCapital > 0) {
    const totalSaccoCapital = Math.max(0, d.saccoShareCapital);
    factors.push({ name: 'SACCO Capital Holding', impact: 'Medium', direction: 'neutral', description: `Declared SACCO share capital: KSh ${totalSaccoCapital.toLocaleString()} (illiquid savings / wealth asset, excluded from annual earned income base)`, isFlaw: false });
  }

  // Informal Sub-landlord Income Context (Contextual Verification)
  // Subletting income is an earned income component already captured within declared monthly net earnings.
  // It is recorded here as a contextual factor and NOT added a second time to the annual earned income base.
  if (d.subletIncome && d.subletIncome > 0) {
    factors.push({
      name: 'Sublet Income Context',
      impact: 'Medium',
      direction: 'neutral',
      description: `Informal sublet income of KSh ${d.subletIncome.toLocaleString()}/mo recorded for contextual verification (already represented in declared net earnings; not added a second time to earned income base)`,
      isFlaw: false
    });
  }

  // Digital debt defaults strictly noted as financial obligation
  if (!isOffline && d.fulizaDefaults && d.fulizaDefaults > 0) {
    let cappedDefaults = Math.min(10, d.fulizaDefaults);
    factors.push({ name: 'Digital Debt Obligations', impact: 'Medium', direction: 'neutral', description: `${cappedDefaults} active digital debt default(s) noted as debt obligation / financial distress signal`, isFlaw: false });
  }

  // --- CAPITAL ASSETS (CONTEXTUAL VERIFICATION) ---
  let hasHighWealthSignal = (d.kraPinType && d.kraPinType !== 'NONE') || d.isNtsaVerified || effectiveBalance > 50000;

  // ---- Vehicles (cars) ----
  const vehicleList = deriveVehicleList(d);
  let carBaseValue = adminParams.carValue ?? 350000;
  const CAR_MULTIPLIERS = { STANDARD_OLD: 1.0, STANDARD_NEW: 3.0, LUXURY: 10.0, COMMERCIAL: 2.5 };

  let totalCarValue = 0;
  vehicleList.forEach((v) => {
    const vType = v.type || 'STANDARD_OLD';
    const vMultiplier = CAR_MULTIPLIERS[vType] ?? 1.0;
    let vValue = carBaseValue * vMultiplier;
    if (vValue > 0 && !hasHighWealthSignal && vType === 'STANDARD_OLD') {
      vValue *= 0.6;
    } else if (vValue > 0 && vType === 'COMMERCIAL') {
      vValue *= 0.5;
    }
    totalCarValue += vValue;
  });
  if (vehicleList.length > 0) {
    factors.push({
      name: vehicleList.length > 1 ? 'Multiple Vehicles' : 'Vehicle Ownership',
      impact: 'Medium',
      direction: 'neutral',
      description: `${vehicleList.length} vehicle(s) valued at KSh ${Math.round(totalCarValue).toLocaleString()} (capital asset, not added to earned income)`,
      isFlaw: false
    });
  }

  // Commercial fleet income context
  let fleetIncomeMonthly = 0;
  let fleetVehicleCount = 0;
  vehicleList.forEach(v => {
    if (v.type === 'COMMERCIAL' && v.isOwnerOperated === false) {
      fleetIncomeMonthly += Math.max(0, v.dailyTargetIncome || 0) * 26;
      fleetVehicleCount++;
    }
  });
  if (fleetVehicleCount > 0) {
    factors.push({
      name: 'Commercial Fleet Income',
      impact: 'Medium',
      direction: 'neutral',
      description: `${fleetVehicleCount} hired-driver commercial vehicle(s) generating daily target remittances (noted for verification)`,
      isFlaw: false,
    });
  }

  // ---- Motorcycles ----
  let motoBaseValue = adminParams.motoValue ?? 150000;
  const motoList = (Array.isArray(d.motorcycles) && d.motorcycles.length > 0)
    ? d.motorcycles
    : (getAssets(d).includes('MOTORCYCLE') ? [{ isCommercial: !!d.motorcycleIsCommercial }] : []);

  let totalMotoValue = 0;
  motoList.forEach((m) => {
    let mValue = motoBaseValue;
    if (mValue > 0 && m.isCommercial) {
      mValue *= 0.5;
    } else if (mValue > 0 && !hasHighWealthSignal) {
      mValue *= 0.6;
    }
    totalMotoValue += mValue;
  });
  if (motoList.length > 0) {
    factors.push({
      name: 'Motorcycle Asset Context',
      impact: 'Low',
      direction: 'neutral',
      description: `${motoList.length} motorcycle(s) valued at KSh ${Math.round(totalMotoValue).toLocaleString()} (tool of trade / capital asset)`,
      isFlaw: false
    });
  }

  // --- HOUSING & INFRASTRUCTURE ---
  factors.push({ name: 'Housing Variables (Wall/Roof/Floor)', impact: 'None', direction: 'neutral', description: 'EXCLUDED — intrusive PMT proxies proven unreliable by Error by Design investigation (Flaws 11, 18)', isFlaw: true, isIgnored: true });
  factors.push({ name: 'Electricity Connectivity', impact: 'None', direction: 'neutral', description: 'Excluded as wealth proxy (Last Mile Connectivity)', isFlaw: true, isIgnored: true });

  // ---- Rental properties (landlord business) ----
  const rentalProperties = Array.isArray(d.rentalProperties) ? d.rentalProperties : [];
  let rentalIncomeMonthly = 0;
  let vacantRentalImputedMonthly = 0;
  const imputedVacantRate = adminParams.vacantRentalImputedMonthly ?? 8000;
  rentalProperties.forEach(prop => {
    if (prop.isOccupied) {
      rentalIncomeMonthly += Math.max(0, prop.monthlyRentCharged || 0);
    } else {
      vacantRentalImputedMonthly += imputedVacantRate;
    }
  });
  if (rentalProperties.length > 0) {
    const occupiedCount = rentalProperties.filter(p => p.isOccupied).length;
    const vacantCount = rentalProperties.length - occupiedCount;
    factors.push({
      name: 'Rental Property Business',
      impact: 'High',
      direction: 'neutral',
      description: `${rentalProperties.length} rental unit(s): ${occupiedCount} occupied + ${vacantCount} vacant — recorded for commercial activity verification`,
      isFlaw: false,
    });
  }

  // --- LIVELIHOOD (LAND & LIVESTOCK) ---
  const landParcelList = (Array.isArray(d.landParcels) && d.landParcels.length > 0)
    ? d.landParcels
    : (d.landAcreage > 0 ? [{ acres: d.landAcreage, county: d.county }] : []);

  function landLivestockMultipliers(county) {
    if (ASAL_COUNTIES[county] === 'arid') return { land: 0.15, livestock: 0.3 };
    if (ASAL_COUNTIES[county] === 'semi-arid') return { land: 0.5, livestock: 0.6 };
    return { land: 1.0, livestock: 1.0 };
  }

  let totalLandValue = 0;
  landParcelList.forEach(parcel => {
    const { land: parcelLandMultiplier } = landLivestockMultipliers(parcel.county);
    const perAcreRate = parcel.marketValuePerAcre ?? (adminParams.landValuePerAcre ?? 80000);
    totalLandValue += (parcel.acres || 0) * perAcreRate * parcelLandMultiplier;
  });
  if (landParcelList.length > 0) {
    factors.push({
      name: landParcelList.length > 1 ? 'Multiple Land Parcels' : 'Land Ownership',
      impact: 'Medium',
      direction: 'neutral',
      description: `${landParcelList.length} parcel(s) total valuation KSh ${Math.round(totalLandValue).toLocaleString()} (immovable property, not added to earned income)`,
      isFlaw: false
    });
  }

  const { livestock: livestockMultiplier } = landLivestockMultipliers(d.county);
  if (d.livestockCount && d.livestockCount > 0) {
    const livestockVal = d.livestockCount * 3800 * livestockMultiplier;
    factors.push({
      name: 'Livestock Holdings',
      impact: 'Medium',
      direction: 'neutral',
      description: `${d.livestockCount} head of livestock (valuation KSh ${Math.round(livestockVal).toLocaleString()}; livelihood asset, not earned income)`,
      isFlaw: false
    });
  }

  // --- ILLUSTRATIVE HOUSEHOLD ADJUSTMENTS & ADJUSTED GROSS INCOME (AGI) ---
  const enableExperimentalPolicyAdjustments =
    adminParams.enableExperimentalPolicyAdjustments === true;

  let preFloorAdjustedGrossIncome = annualBaseTotal;

  // 1. Cost of Living Allowance & Rent Deduction
  const urbanTier = URBAN_TIER_1.includes(d.county) ? 'TIER_1'
    : URBAN_TIER_2.includes(d.county) ? 'TIER_2' : 'RURAL';

  const colOverrides = {
    TIER_1: adminParams.tier1CostOfLiving ?? adminParams.urbanCostOfLiving,
    TIER_2: adminParams.tier2CostOfLiving,
    RURAL: adminParams.ruralCostOfLiving,
  };

  const baseCol = enableExperimentalPolicyAdjustments
    ? (
        colOverrides[urbanTier] !== undefined
          ? colOverrides[urbanTier]
          : COST_OF_LIVING[urbanTier]
      )
    : 0;

  let colDeduction = 0;
  if (enableExperimentalPolicyAdjustments) {
    let colReason;
    if (d.ownershipStatus === 'RENTED' && d.monthlyRent > 0) {
      const tier1Cap = adminParams.tier1RentCap ?? DEFAULT_MAX_RENT.TIER_1;
      const tier2Cap = adminParams.tier2RentCap ?? DEFAULT_MAX_RENT.TIER_2;
      const ruralCap = adminParams.ruralRentCap ?? DEFAULT_MAX_RENT.RURAL;

      const maxRent = urbanTier === 'TIER_1' ? tier1Cap : urbanTier === 'TIER_2' ? tier2Cap : ruralCap;
      const cappedRent = Math.min(d.monthlyRent, maxRent);

      colDeduction = Math.max(baseCol, cappedRent) * 12;
      colReason = `Renter in ${urbanTier} — capped at KSh ${maxRent.toLocaleString()}/mo`;
      postBaseDeductions.push({
        name: 'Rent-Adjusted Cost of Living',
        amount: colDeduction,
        category: 'COST_OF_LIVING',
        reason: colReason,
        explanation: colReason
      });
    } else {
      colDeduction = baseCol * 12;
      colReason = `Basic survival threshold for ${urbanTier}`;
      postBaseDeductions.push({
        name: 'Cost of Living Allowance',
        amount: colDeduction,
        category: 'COST_OF_LIVING',
        reason: colReason,
        explanation: colReason
      });
    }
    preFloorAdjustedGrossIncome -= colDeduction;
  }

  // 2. Dependency Allowance
  let depDeduction = 0;
  if (enableExperimentalPolicyAdjustments && d.householdSize > 1) {
    let dependencyRatio = (d.householdSize - 1) * 0.08; // 8% deduction per dependent
    const cap = ASAL_COUNTIES[d.county] ? 0.40 : 0.35;
    dependencyRatio = Math.min(dependencyRatio, cap);
    depDeduction = Math.round(Math.max(0, preFloorAdjustedGrossIncome) * dependencyRatio);
    const depReason = `Dynamic per-capita scaling for ${d.householdSize} members (${Math.round(dependencyRatio * 100)}% of remaining income)`;
    postBaseDeductions.push({
      name: 'Dependency Allowance',
      amount: depDeduction,
      category: 'DEPENDENCY',
      reason: depReason,
      explanation: depReason
    });
    preFloorAdjustedGrossIncome -= depDeduction;
  }

  // 3. Catastrophic Health Expenditure (CHE) / Chronic Illness Adjustment
  let cheDeduction = 0;
  if (enableExperimentalPolicyAdjustments && d.hasChronicIllness) {
    cheDeduction = Math.round(Math.max(0, preFloorAdjustedGrossIncome) * 0.4);
    const cheReason = 'Chronic Illness Burden (40% adjustment: illustrative prototype policy assumption — requires SHA validation)';
    postBaseDeductions.push({
      name: 'Chronic Illness Adjustment (CHE)',
      amount: cheDeduction,
      category: 'HEALTH',
      reason: cheReason,
      explanation: cheReason
    });
    preFloorAdjustedGrossIncome -= cheDeduction;
    factors.push({ name: 'Chronic Illness Adjustment (CHE)', impact: 'High', direction: 'down', description: 'Chronic illness disposable income protection (40% adjustment: illustrative prototype policy assumption — requires SHA validation)', isFlaw: false });
  }

  // 4. Registered Disability Adjustment (Illustrative Assumption)
  let disabilityDeduction = 0;
  if (enableExperimentalPolicyAdjustments && d.hasRegisteredDisability) {
    disabilityDeduction = Math.round(Math.max(0, preFloorAdjustedGrossIncome) * 0.3);
    const disReason = 'Registered Person with Disability (30% adjustment: illustrative prototype policy assumption — requires SHA validation)';
    postBaseDeductions.push({
      name: 'Disability Adjustment (Illustrative Assumption)',
      amount: disabilityDeduction,
      category: 'DISABILITY',
      reason: disReason,
      explanation: disReason
    });
    preFloorAdjustedGrossIncome -= disabilityDeduction;
    factors.push({ name: 'Disability Adjustment', impact: 'High', direction: 'down', description: 'Reduced earning capacity adjustment (30%: illustrative prototype policy assumption — requires SHA validation)', isFlaw: false });
  }

  const annualBaseSum = annualBaseItems.reduce((sum, item) => sum + item.amount, 0);
  const baseReconciliationDifference = annualBaseTotal - annualBaseSum;

  const totalPostBaseDeductions = postBaseDeductions.reduce((sum, item) => sum + item.amount, 0);
  const expectedPreFloorAGI = annualBaseTotal - totalPostBaseDeductions;
  const preFloorReconciliationDifference = preFloorAdjustedGrossIncome - expectedPreFloorAGI;

  const expectedAGI = Math.max(0, expectedPreFloorAGI);
  const zeroFloorAdjustment = expectedAGI - expectedPreFloorAGI;
  const adjustedGrossIncome = Math.max(0, preFloorAdjustedGrossIncome);

  const isReconciled = (baseReconciliationDifference === 0) &&
                       (preFloorReconciliationDifference === 0) &&
                       (adjustedGrossIncome === expectedAGI);

  const reconciliation = {
    annualBaseTotal,
    annualBaseSum,
    baseReconciliationDifference,
    totalPostBaseDeductions,
    expectedPreFloorAGI,
    preFloorAdjustedGrossIncome,
    preFloorReconciliationDifference,
    zeroFloorAdjustment,
    expectedAGI,
    adjustedGrossIncome,
    isReconciled,
  };

  const calculationBreakdown = {
    annualBaseTotal,
    annualBaseItems,
    postBaseDeductions,
    totalPostBaseDeductions,
    preFloorAdjustedGrossIncome,
    zeroFloorAdjustment,
    adjustedGrossIncome,
    reconciliation,
    notes: [
      "Calculation integrity: Capital assets, transaction velocity, and debt are treated as contextual verification signals and are not added directly to annual earned income.",
      "Adjusted Gross Income is derived strictly from annualised net declared earned household income minus illustrative household adjustments.",
      "A zero floor ensures that Adjusted Gross Income cannot be negative in the prototype model."
    ]
  };

  // --- STATUTORY CONTRIBUTION AND FINANCIAL ASSISTANCE ASSESSMENT ---
  const schedule = calculateContributionFromAnnualBase(adjustedGrossIncome, {
    maxAnnualBase: MAX_ANNUAL_INCOME_KSH
  });
  if (!schedule.isValid) {
    throw new Error(`Contribution calculation failed: ${schedule.reason}`);
  }
  const {
    contributionRate,
    minimumMonthlyContribution,
    annualContributionAtRate,
    monthlyEquivalentBeforeFloor,
    roundedMonthlyEquivalentBeforeFloor,
    minimumContributionFloorApplied,
    monthlyContribution,
    contributionCalculation
  } = schedule;

  // Member-declared circumstances are recorded separately with provenance.
  // They do not determine Regulation 19 financial assistance or generate an authorised SHA review.
  const reportedFinancialAssistanceContext = [];

  if (d.receivesAid) {
    reportedFinancialAssistanceContext.push({
      code: "SOCIAL_ASSISTANCE_REPORTED",
      label: "Member reported social assistance receipt",
      provenance: "MEMBER_DECLARED"
    });
  }

  if (d.isRefugee) {
    reportedFinancialAssistanceContext.push({
      code: "REFUGEE_OR_DISPLACED_STATUS_REPORTED",
      label: "Member reported refugee or displaced status",
      provenance: "MEMBER_DECLARED"
    });
  }

  if (d.headAge >= 65) {
    reportedFinancialAssistanceContext.push({
      code: "AGE_65_OR_OVER_REPORTED",
      label: "Member reported household head aged 65 or over",
      provenance: "MEMBER_DECLARED"
    });
  }

  if (d.headAge < 21 && d.householdSize > 1) {
    reportedFinancialAssistanceContext.push({
      code: "YOUNG_HOUSEHOLD_HEAD_REPORTED",
      label: "Member reported household head under 21 with dependants",
      provenance: "MEMBER_DECLARED"
    });
  }

  const financialAssistanceStatus = "NOT_ASSESSED";
  const financialAssistanceSummary = {
    status: "NOT_ASSESSED",
    reportedContext: reportedFinancialAssistanceContext,
    authorisedDetermination: false,
    externalReviewConnection: "NOT_CONNECTED",
    statutoryBoundaryNote:
      "Financial assistance under Regulation 19 is a separate statutory process and has not been assessed or determined by this prototype. Applying the Regulation 18(2) KSh 300 minimum floor does not establish indigence or approve financial assistance."
  };
  const financialAssistanceReviewReasons = reportedFinancialAssistanceContext.map(item => item.code);

  if (minimumContributionFloorApplied) {
    factors.push({
      name: 'Minimum Contribution Rule',
      impact: 'Medium',
      direction: 'down',
      description: `Calculated contribution below statutory minimum (KSh ${STATUTORY_CITATIONS.monthlyFloorKsh}/mo) under ${STATUTORY_CITATIONS.nonSalariedFloor} — minimum contribution floor applied (not an indigence determination under ${STATUTORY_CITATIONS.financialAssistance})`,
      isFlaw: false
    });
  }

  if (d.headAge >= 65 && deriveVehicleList(d).length > 0) {
    factors.push({
      name: 'Older Household Head Vehicle Context',
      impact: 'Low',
      direction: 'neutral',
      description: 'Vehicle declared alongside age 65 or over. Recorded as member-reported household context only; does not adjust income, establish indigence, or trigger a CHP referral.',
      isFlaw: false
    });
  }

  // Optional data-sharing / privacy declaration (DPA 2019 §§26, 32, 35, 36).
  // Recorded separately from household income; never alters AGI, contribution, or review routing.
  const privacyState = resolvePrivacyPreferenceState(d);
  const optionalDataSharingChoice = privacyState.choice;
  const dataProtectionDeclaration = {
    optionalSharingServiceConfigured: OPTIONAL_SHARING_SERVICE_CONFIGURED,
    optionalDataSharingChoice,
    effectiveStatus: privacyState.effectiveStatus,
    statusDescription: privacyState.statusDescription,
    hasPriorConsentRecord: privacyState.hasPriorConsentRecord,
    completedWithdrawalRecorded: privacyState.completedWithdrawalRecorded,
    withdrawalBlockedNoPriorConsent: privacyState.withdrawalBlockedNoPriorConsent,
    legallyOperativeConsent: false,
    isIllustrativePreferenceOnly: true,
    statutoryContext:
      "Kenya Data Protection Act, 2019: Section 26 (data-subject rights), Section 32 (conditions and withdrawal of optional consent for a specified purpose), Section 35 (automated individual decision-making safeguards), Section 36 (objection to processing).",
    explanation: DATA_PROTECTION_DECLARATION_NOTE,
    prototypeNotice: OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE,
    prototypeLimitation:
      optionalDataSharingChoice === OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED
        ? PROCESSING_OBJECTION_DEMO_NOTICE
        : "No real data-protection request, consent grant, withdrawal, or Section 36 processing objection has been submitted to SHA or the Office of the Data Protection Commissioner.",
    affectsCalculatedIncomeOrContribution: false,
    processingStoppedAutomatically: false,
    controllerDeterminationRequired:
      privacyState.completedWithdrawalRecorded ||
      optionalDataSharingChoice === OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED
  };

  if (optionalDataSharingChoice !== OPTIONAL_DATA_SHARING_CHOICES.NO_REQUEST_MADE) {
    factors.push({
      name: OPTIONAL_DATA_SHARING_SECTION_TITLE,
      impact: 'None',
      direction: 'neutral',
      description: `${privacyState.effectiveStatus}: ${privacyState.statusDescription}`,
      isFlaw: false
    });
  }

  const hasIncomeReviewRequired =
    d.incomeAssessmentSnapshot?.requiresManualReview === true ||
    d.incomeAssessmentSnapshot?.canPopulatePrototypeEarnedIncomeBase === false;
  const memberAssistanceRequested =
    d.memberAssistanceRequested === true || d.requestAssistance === true;
  const hasUnavailableEvidence =
    isOffline ||
    (Array.isArray(d.incomeSources) &&
      d.incomeSources.some((src) => src?.evidenceRoute === "DIGITAL_EVIDENCE_UNAVAILABLE"));

  const reviewRoutingStatus = hasIncomeReviewRequired
    ? REVIEW_ROUTING_STATUSES.MANUAL_REVIEW_REQUIRED
    : memberAssistanceRequested
      ? REVIEW_ROUTING_STATUSES.MEMBER_ASSISTANCE_REQUESTED
      : hasUnavailableEvidence
        ? REVIEW_ROUTING_STATUSES.EVIDENCE_UNAVAILABLE
        : REVIEW_ROUTING_STATUSES.NOT_REQUIRED;

  const assistancePathwayNotice =
    "Illustrative assistance pathway only — no actual CHP referral has been transmitted.";

  const tier = schedule.tier;

  const policyAssumptionMode = enableExperimentalPolicyAdjustments
    ? "ILLUSTRATIVE_RESEARCH_ADJUSTMENTS_ENABLED"
    : "UNAPPROVED_ADJUSTMENTS_DISABLED";

  const evidenceCoverage = {
    householdIncome:
      "MEMBER_REPORTED",

    liquidityInformation:
      isOffline || !(d.grossMpesaMonthly > 0 || d.avgRetainedBalance > 0)
        ? "Evidence unavailable"
        : "Not checked (member-reported values only)",

    kraInformation:
      d.kraPinType && d.kraPinType !== "NONE"
        ? "Not checked (PIN type reported by member)"
        : "Evidence unavailable",

    vehicleInformation:
      d.isNtsaVerified || (deriveVehicleList(d).length > 0)
        ? "Not checked (no independent NTSA registry connection)"
        : "Not checked",

    externalVerification:
      "NOT_CONNECTED",
  };

  return {
    estimatedAnnualIncome: annualBaseTotal,
    adjustedGrossIncome: adjustedGrossIncome,
    monthlyContribution: monthlyContribution,
    band: minimumContributionFloorApplied ? 1 : 2,
    tier: tier,

    // Do not falsely declare indigence based on the contribution floor.
    isIndigent: null,

    minimumContributionFloorApplied,
    contributionRate,
    minimumMonthlyContribution,
    contributionPolicyVersion: schedule.policyVersion,
    contributionCalculation,
    contributionClassification: minimumContributionFloorApplied
      ? "MINIMUM_CONTRIBUTION_FLOOR"
      : "RATE_BASED_CONTRIBUTION",

    financialAssistanceStatus,
    financialAssistanceSummary,
    financialAssistanceReviewReasons,

    policyAssumptionMode,
    isOperationalPolicyApproved: false,

    optionalDataSharingChoice,
    dataProtectionDeclaration,

    reviewRoutingStatus,
    externalReferralStatus: REVIEW_ROUTING_STATUSES.EXTERNAL_REFERRAL_NOT_CONNECTED,
    memberAssistanceRequested,
    assistancePathwayNotice,
    // Deprecated compatibility flag: prototype never generates automatic CHP referrals
    requiresChpVerification: false,
    factors: factors,
    modelVersion: CURRENT_DECLARED_INCOME_MODEL_ID,
    modelName: `Declared-income AGI rules engine (${CURRENT_DECLARED_INCOME_MODEL_ID})`,
    deductions: postBaseDeductions,
    calculationBreakdown: calculationBreakdown,
    evidenceCoverage,
    // No calibrated statistical confidence interval is available.
    confidenceTier: null,
    agiRangeLow: null,
    agiRangeHigh: null
  };
}

export const PRESETS = [
  {
    name: 'Mama Wanjiku — Chama Treasurer',
    description: 'Rural shopkeeper who manages her chama\'s M-Pesa. High turnover, zero profit.',
    icon: '👩‍🌾',
    badge: 'Group Fund Context',
    badgeColor: '#059669',
    inputs: {
      monthlyNetEarnedIncome: 18000,
      county: 'Kakamega',
      householdSize: 5,
      headGender: 'FEMALE',
      headAge: 48,
      dwellingType: 'BUNGALOW',
      wallMaterial: 'STONE',
      roofMaterial: 'IRON_SHEETS',
      floorMaterial: 'CEMENT',
      rooms: 3,
      ownershipStatus: 'OWNED',
      monthlyRent: 0,
      subletIncome: 0,
      waterSource: 'RIVER',
      sanitationType: 'PIT_LATRINE',
      cookingEnergy: 'FIREWOOD',
      lightingEnergy: 'ELECTRICITY',
      assets: ['RADIO', 'SMARTPHONE'],
      motorcycleIsCommercial: false,
      landAcreage: 0.5,
      livestockCount: 2,
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 120000,
      avgRetainedBalance: 110000,
      isSeasonalWorker: false,
      lowSeasonRetainedBalance: 0,
      diasporaRemittances: 0,
      fulizaDefaults: 0,
      kraPinType: 'NONE',
      isNtsaVerified: false,
      hasSaccoAccount: false,
      hasChronicIllness: false,
      hasRegisteredDisability: false,
      isGroupTreasurer: true,
      vehicleType: 'STANDARD_OLD',
      consentWithheld: false
    },
  },
  {
    name: 'Mama Wanjiku',
    description: 'Subsistence farmer with a stone house but zero cash liquidity.',
    icon: '🌽',
    badge: 'Ancestral Home',
    badgeColor: '#d97706',
    inputs: {
      monthlyNetEarnedIncome: 5000,
      county: 'Meru',
      householdSize: 6,
      headGender: 'MALE',
      headAge: 55,
      dwellingType: 'BUNGALOW',
      wallMaterial: 'STONE',
      roofMaterial: 'IRON_SHEETS',
      floorMaterial: 'CEMENT',
      rooms: 4,
      ownershipStatus: 'FAMILY',
      monthlyRent: 0,
      subletIncome: 0,
      waterSource: 'PUBLIC_TAP',
      sanitationType: 'PIT_LATRINE',
      cookingEnergy: 'FIREWOOD',
      lightingEnergy: 'ELECTRICITY',
      assets: ['RADIO', 'FEATURE_PHONE', 'BICYCLE'],
      motorcycleIsCommercial: false,
      landAcreage: 2,
      livestockCount: 5,
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 8000,
      avgRetainedBalance: 1200,
      isSeasonalWorker: true,
      lowSeasonRetainedBalance: 200,
      diasporaRemittances: 0,
      fulizaDefaults: 0,
      kraPinType: 'NONE',
      isNtsaVerified: false,
      hasSaccoAccount: false,
      hasChronicIllness: false,
      hasRegisteredDisability: false,
      isGroupTreasurer: false,
      vehicleType: 'STANDARD_NEW',
      consentWithheld: false
    },
  },
  {
    name: 'Informal Settlement',
    description: 'Nairobi hawker. High M-Pesa velocity but trapped in digital debt.',
    icon: '🏙️',
  // F-16: Removed withdrawn model rule badge "Digital Debt Penalty".
    badge: 'Digital Debt Context',
    badgeColor: '#dc2626',
    inputs: {
      monthlyNetEarnedIncome: 7000,
      county: 'Nairobi',
      householdSize: 4,
      headGender: 'FEMALE',
      headAge: 29,
      dwellingType: 'SHANTY',
      wallMaterial: 'IRON_SHEETS',
      roofMaterial: 'IRON_SHEETS',
      floorMaterial: 'MUD',
      rooms: 1,
      ownershipStatus: 'RENTED',
      monthlyRent: 6000,
      subletIncome: 0,
      waterSource: 'PUBLIC_TAP',
      sanitationType: 'VIP_LATRINE',
      cookingEnergy: 'CHARCOAL',
      lightingEnergy: 'KEROSENE',
      assets: ['SMARTPHONE', 'TV'],
      motorcycleIsCommercial: false,
      landAcreage: 0,
      livestockCount: 0,
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 60000,
      avgRetainedBalance: 500,
      isSeasonalWorker: false,
      lowSeasonRetainedBalance: 0,
      diasporaRemittances: 0,
      fulizaDefaults: 3,
      kraPinType: 'NONE',
      isNtsaVerified: false,
      hasSaccoAccount: false,
      hasChronicIllness: false,
      hasRegisteredDisability: false,
      isGroupTreasurer: false,
      vehicleType: 'STANDARD_OLD',
      consentWithheld: false
    },
  },
  {
    name: 'Urban Middle Class',
    description: 'Salaried professional in Nairobi. High liquidity, registered assets.',
    icon: '💼',
    badge: 'Revenue Target',
    badgeColor: '#0284c7',
    inputs: {
      monthlyNetEarnedIncome: 120000,
      county: 'Nairobi',
      householdSize: 3,
      headGender: 'MALE',
      headAge: 35,
      dwellingType: 'APARTMENT',
      wallMaterial: 'STONE',
      roofMaterial: 'TILES',
      floorMaterial: 'TILES',
      rooms: 3,
      ownershipStatus: 'RENTED',
      monthlyRent: 45000,
      subletIncome: 0,
      waterSource: 'PIPED_DWELLING',
      sanitationType: 'FLUSH_TOILET',
      cookingEnergy: 'LPG',
      lightingEnergy: 'ELECTRICITY',
      assets: ['SMARTPHONE', 'TV', 'FRIDGE', 'CAR', 'COMPUTER'],
      motorcycleIsCommercial: false,
      landAcreage: 0,
      livestockCount: 0,
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 150000,
      avgRetainedBalance: 85000,
      isSeasonalWorker: false,
      lowSeasonRetainedBalance: 0,
      diasporaRemittances: 0,
      fulizaDefaults: 0,
      kraPinType: 'PAYE',
      isNtsaVerified: true,
      hasSaccoAccount: true,
      hasChronicIllness: false,
      hasRegisteredDisability: false,
      isGroupTreasurer: false,
      vehicleType: 'STANDARD_NEW',
      consentWithheld: false
    },
  },
  {
    name: 'Mzee Kamau',
    description: 'Elderly citizen in Nyeri. Has assets but zero monthly income.',
    icon: '🧓',
  // F-16: Removed withdrawn model rule badge "Age Override".
    badge: 'Elderly Zero-Income Case',
    badgeColor: '#7c3aed',
    inputs: {
      monthlyNetEarnedIncome: 0,
      county: 'Nyeri',
      householdSize: 2,
      headGender: 'MALE',
      headAge: 72,
      dwellingType: 'BUNGALOW',
      wallMaterial: 'STONE',
      roofMaterial: 'TILES',
      floorMaterial: 'CEMENT',
      rooms: 4,
      ownershipStatus: 'OWNED',
      monthlyRent: 0,
      subletIncome: 0,
      waterSource: 'PIPED_YARD',
      sanitationType: 'PIT_LATRINE',
      cookingEnergy: 'LPG',
      lightingEnergy: 'ELECTRICITY',
      assets: ['RADIO', 'FEATURE_PHONE', 'TV'],
      motorcycleIsCommercial: false,
      landAcreage: 1,
      livestockCount: 2,
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 1500,
      avgRetainedBalance: 800,
      isSeasonalWorker: false,
      lowSeasonRetainedBalance: 0,
      diasporaRemittances: 0,
      fulizaDefaults: 0,
      kraPinType: 'NONE',
      isNtsaVerified: false,
      hasSaccoAccount: false,
      hasChronicIllness: true,
      hasRegisteredDisability: false,
      isGroupTreasurer: false,
      vehicleType: 'STANDARD_NEW',
      consentWithheld: false
    },
  },
  {
    name: 'Urban Satellite Renter',
    description: 'Kiambu resident renting in Ruaka. Moderate income but high rent burden misclassified as rural.',
    icon: '🏘️',
    badge: 'Rent Gap Protected',
    badgeColor: '#7c3aed',
    inputs: {
      monthlyNetEarnedIncome: 35000,
      county: 'Kiambu',
      householdSize: 4,
      headGender: 'FEMALE',
      headAge: 32,
      dwellingType: 'APARTMENT',
      wallMaterial: 'STONE',
      roofMaterial: 'IRON_SHEETS',
      floorMaterial: 'CEMENT',
      rooms: 2,
      ownershipStatus: 'RENTED',
      monthlyRent: 16000,
      subletIncome: 0,
      waterSource: 'PIPED_DWELLING',
      sanitationType: 'FLUSH_TOILET',
      cookingEnergy: 'LPG',
      lightingEnergy: 'ELECTRICITY',
      assets: ['SMARTPHONE', 'TV'],
      motorcycleIsCommercial: false,
      landAcreage: 0,
      livestockCount: 0,
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 35000,
      avgRetainedBalance: 8000,
      isSeasonalWorker: false,
      lowSeasonRetainedBalance: 0,
      diasporaRemittances: 0,
      fulizaDefaults: 1,
      kraPinType: 'NONE',
      isNtsaVerified: false,
      hasSaccoAccount: false,
      hasChronicIllness: false,
      hasRegisteredDisability: false,
      isGroupTreasurer: false,
      vehicleType: 'STANDARD_OLD',
      consentWithheld: false
    },
  },
  {
    name: 'Landlord (Multi-Property)',
    description: 'Nakuru resident who owns 4 rental houses (3 tenanted, 1 vacant) plus a personal car and a rural plot, and has not registered for rental income tax.',
    icon: '🏘️',
    badge: 'New: Multi-Item',
    badgeColor: '#0369a1',
    inputs: {
      monthlyNetEarnedIncome: 95000,
      county: 'Nakuru',
      householdSize: 3,
      headGender: 'MALE',
      headAge: 52,
      dwellingType: 'BUNGALOW',
      wallMaterial: 'STONE',
      roofMaterial: 'IRON_SHEETS',
      floorMaterial: 'CEMENT',
      rooms: 4,
      ownershipStatus: 'OWNED',
      monthlyRent: 0,
      subletIncome: 0,
      waterSource: 'PIPED',
      sanitationType: 'FLUSH',
      cookingEnergy: 'GAS',
      lightingEnergy: 'ELECTRICITY',
      assets: ['CAR', 'TV', 'FRIDGE'],
      vehicles: [{ type: 'STANDARD_NEW' }],
      motorcycleIsCommercial: false,
      landParcels: [{ acres: 3, county: 'Nakuru' }],
      landAcreage: 3,
      livestockCount: 0,
      rentalProperties: [
        { monthlyRentCharged: 22000, isOccupied: true },
        { monthlyRentCharged: 20000, isOccupied: true },
        { monthlyRentCharged: 18000, isOccupied: true },
        { monthlyRentCharged: 0, isOccupied: false },
      ],
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 40000,
      avgRetainedBalance: 60000,
      isSeasonalWorker: false,
      lowSeasonRetainedBalance: 0,
      diasporaRemittances: 0,
      fulizaDefaults: 0,
      kraPinType: 'NONE',
      isNtsaVerified: true,
      hasSaccoAccount: false,
      hasChronicIllness: false,
      hasRegisteredDisability: false,
      isGroupTreasurer: false,
      vehicleType: 'STANDARD_NEW',
      consentWithheld: false
    },
  },
  {
    name: 'Samuel (Bodaboda)',
    description: 'Motorcycle taxi rider. Earns daily, high digital transactions but low net retention.',
    icon: '🏍️',
    badge: 'Tools of Trade',
    badgeColor: '#16a34a',
    inputs: {
      monthlyNetEarnedIncome: 15000,
      county: 'Nakuru',
      householdSize: 3,
      headGender: 'MALE',
      headAge: 26,
      dwellingType: 'ROOM',
      wallMaterial: 'IRON_SHEETS',
      roofMaterial: 'IRON_SHEETS',
      floorMaterial: 'CEMENT',
      rooms: 1,
      ownershipStatus: 'RENTED',
      monthlyRent: 3500,
      subletIncome: 0,
      waterSource: 'PUBLIC_TAP',
      sanitationType: 'PIT_LATRINE',
      cookingEnergy: 'CHARCOAL',
      lightingEnergy: 'ELECTRICITY',
      assets: ['SMARTPHONE', 'MOTORCYCLE'],
      motorcycleIsCommercial: true,
      landAcreage: 0,
      livestockCount: 0,
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 45000,
      avgRetainedBalance: 1500,
      isSeasonalWorker: false,
      lowSeasonRetainedBalance: 0,
      diasporaRemittances: 0,
      fulizaDefaults: 1,
      kraPinType: 'NONE',
      isNtsaVerified: true,
      hasSaccoAccount: false,
      hasChronicIllness: false,
      hasRegisteredDisability: false,
      isGroupTreasurer: false,
      vehicleType: 'STANDARD_OLD',
      consentWithheld: false
    },
  },
  {
    name: 'Wanjiru — Retail Market Trader',
    description: 'Retail market trader in Nakuru with 4 dependants, KSh 540k annual turnover, KSh 180k operating expenses.',
    icon: '🛒',
    badge: 'Retail Trade',
    badgeColor: '#0284c7',
    inputs: {
      householdHead: 'Wanjiru',
      monthlyNetEarnedIncome: 30000,
      monthlyGrossIncome: 45000,
      county: 'Nakuru',
      householdSize: 5,
      dependantCount: 4,
      headGender: 'FEMALE',
      headAge: 38,
      dwellingType: 'BUNGALOW',
      wallMaterial: 'STONE',
      roofMaterial: 'IRON_SHEETS',
      floorMaterial: 'CEMENT',
      rooms: 3,
      ownershipStatus: 'OWNED',
      monthlyRent: 0,
      subletIncome: 0,
      waterSource: 'PUBLIC_TAP',
      sanitationType: 'PIT_LATRINE',
      cookingEnergy: 'CHARCOAL',
      lightingEnergy: 'ELECTRICITY',
      assets: ['RADIO', 'SMARTPHONE'],
      motorcycleIsCommercial: false,
      landAcreage: 0,
      livestockCount: 0,
      receivesAid: false,
      isRefugee: false,
      grossMpesaMonthly: 45000,
      avgRetainedBalance: 8000,
      isSeasonalWorker: false,
      lowSeasonRetainedBalance: 0,
      diasporaRemittances: 0,
      fulizaDefaults: 0,
      kraPinType: 'NONE',
      isNtsaVerified: false,
      hasSaccoAccount: false,
      hasChronicIllness: false,
      hasRegisteredDisability: false,
      isGroupTreasurer: false,
      vehicleType: 'NONE',
      consentWithheld: false,
      incomeSources: [
        {
          id: 'src-wanjiru-retail',
          sourceType: 'SELF_EMPLOYMENT',
          label: 'Retail Market Trader',
          amountReceivedKsh: 540000,
          directCostsKsh: 180000,
          monthsObserved: 12,
          observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
          observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
          expenses: [
            { id: 'exp-stock', category: 'STOCK_PURCHASES', amountKsh: 120000 },
            { id: 'exp-ops', category: 'OTHER_OPERATING', amountKsh: 60000 }
          ],
          openingStockKsh: 15000,
          closingStockKsh: 15000
        }
      ]
    }
  }
];

export const DISCREPANCY_REVIEW_STATES = Object.freeze({
  OPEN: "OPEN",
  EXPLAINED: "EXPLAINED",
  EVIDENCE_REQUESTED: "EVIDENCE_REQUESTED",
  ACCEPTED: "ACCEPTED",
  RESOLVED: "RESOLVED"
});

export function createSyntheticRegistryFixture(overrides = {}) {
  return Object.freeze({
    provenance: "SYNTHETIC_DEMO_RECORD",
    isSyntheticFixture: true,
    isLiveGovernmentRegistry: false,
    originNote: "Separately stored synthetic demonstration fixture; independent from member-entered declaration fields.",
    ntsa: overrides.ntsa ?? null,
    kra: overrides.kra ?? null,
    iprs: overrides.iprs ?? null
  });
}

/**
 * Evaluates structured discrepancy records strictly between member-declared data
 * and separately supplied external/synthetic registry records.
 *
 * Uncalibrated proxy fraud probabilities and heuristic scores based on household size,
 * Fuliza usage, chama role, age, or absent mobile-money / formal records have been removed.
 * Discrepancies never alter the calculated contribution (`effectOnCalculation: "NONE_UNTIL_REVIEWED"`).
 */
export function evaluateAssessmentDiscrepancies(d = {}, registryRecords = null) {
  const discrepancies = [];
  const registry =
    registryRecords && typeof registryRecords === "object"
      ? registryRecords
      : null;

  const declaredVehicles = deriveVehicleList(d);
  const declaredCar = getAssets(d).includes("CAR") || declaredVehicles.length > 0;

  let ntsaCheckStatus = "NOT CHECKED — NO INDEPENDENT REGISTRY RECORD AVAILABLE";
  const ntsaRecord = registry?.ntsa && typeof registry.ntsa === "object" ? registry.ntsa : null;

  if (ntsaRecord) {
    const provenance =
      registry?.provenance === "SYNTHETIC_DEMO_RECORD" || ntsaRecord.provenance === "SYNTHETIC_DEMO_RECORD"
        ? "SYNTHETIC_DEMO_RECORD"
        : "EXTERNAL_RECORD";
    ntsaCheckStatus = `CHECKED (${provenance})`;

    const recordedVehicleCount = Number.isFinite(Number(ntsaRecord.vehicleCount))
      ? Number(ntsaRecord.vehicleCount)
      : (ntsaRecord.carExists === true ? 1 : (ntsaRecord.carExists === false ? 0 : null));

    if (recordedVehicleCount !== null && (Boolean(declaredCar) !== (recordedVehicleCount > 0) || recordedVehicleCount !== declaredVehicles.length)) {
      discrepancies.push({
        id: "DISC-NTSA-VEHICLES",
        field: "vehicleOwnership",
        declaredValue: `${declaredVehicles.length} vehicle(s) declared`,
        recordedValue: `${recordedVehicleCount} vehicle(s) in ${provenance === "SYNTHETIC_DEMO_RECORD" ? "synthetic fixture" : "NTSA record"}`,
        source: "NTSA TIMS (demonstration adapter)",
        provenance,
        reviewStatus: DISCREPANCY_REVIEW_STATES.OPEN,
        memberExplanation: "",
        evidenceRequested: "Logbook copy or clarification of vehicle ownership / disposal",
        resolution: null,
        effectOnCalculation: "NONE_UNTIL_REVIEWED"
      });
    }

    const ntsaCategories = Array.isArray(ntsaRecord.vehicleCategories) ? ntsaRecord.vehicleCategories : [];
    declaredVehicles.forEach((v, idx) => {
      const recordedCat = ntsaCategories[idx] ?? (idx === 0 ? ntsaRecord.vehicleCategory : undefined);
      if (v?.type === "COMMERCIAL" && recordedCat && recordedCat !== "COMMERCIAL") {
        discrepancies.push({
          id: `DISC-NTSA-CAT-${idx + 1}`,
          field: `vehicles[${idx}].type`,
          declaredValue: "COMMERCIAL",
          recordedValue: String(recordedCat),
          source: "NTSA TIMS (demonstration adapter)",
          provenance,
          reviewStatus: DISCREPANCY_REVIEW_STATES.OPEN,
          memberExplanation: "",
          evidenceRequested: "PSV / commercial registration or ride-hailing operator evidence",
          resolution: null,
          effectOnCalculation: "NONE_UNTIL_REVIEWED"
        });
      }
    });
  }

  let kraCheckStatus = "NOT CHECKED — NO INDEPENDENT REGISTRY RECORD AVAILABLE";
  const kraRecord = registry?.kra && typeof registry.kra === "object" ? registry.kra : null;
  if (kraRecord) {
    const provenance =
      registry?.provenance === "SYNTHETIC_DEMO_RECORD" || kraRecord.provenance === "SYNTHETIC_DEMO_RECORD"
        ? "SYNTHETIC_DEMO_RECORD"
        : "EXTERNAL_RECORD";
    kraCheckStatus = `CHECKED (${provenance})`;

    if (
      Number.isFinite(Number(kraRecord.annualIncomeKsh)) &&
      Number.isFinite(Number(d.monthlyNetEarnedIncome)) &&
      Math.abs(Number(kraRecord.annualIncomeKsh) - Number(d.monthlyNetEarnedIncome) * 12) > 120000
    ) {
      discrepancies.push({
        id: "DISC-KRA-INCOME",
        field: "annualEarnedIncome",
        declaredValue: `KSh ${(Number(d.monthlyNetEarnedIncome) * 12).toLocaleString()} / yr`,
        recordedValue: `KSh ${Number(kraRecord.annualIncomeKsh).toLocaleString()} / yr`,
        source: "KRA iTax (demonstration adapter)",
        provenance,
        reviewStatus: DISCREPANCY_REVIEW_STATES.OPEN,
        memberExplanation: "",
        evidenceRequested: "Recent business cashbook or KRA filing reconciliation",
        resolution: null,
        effectOnCalculation: "NONE_UNTIL_REVIEWED"
      });
    }
  }

  const iprsRecord = registry?.iprs && typeof registry.iprs === "object" ? registry.iprs : null;
  let iprsCheckStatus = "NOT CHECKED — NO INDEPENDENT REGISTRY RECORD AVAILABLE";
  if (iprsRecord) {
    const provenance =
      registry?.provenance === "SYNTHETIC_DEMO_RECORD" || iprsRecord.provenance === "SYNTHETIC_DEMO_RECORD"
        ? "SYNTHETIC_DEMO_RECORD"
        : "EXTERNAL_RECORD";
    iprsCheckStatus = `CHECKED (${provenance})`;
    if (iprsRecord.county && d.county && String(iprsRecord.county) !== String(d.county)) {
      discrepancies.push({
        id: "DISC-IPRS-COUNTY",
        field: "county",
        declaredValue: String(d.county),
        recordedValue: String(iprsRecord.county),
        source: "IPRS (demonstration adapter)",
        provenance,
        reviewStatus: DISCREPANCY_REVIEW_STATES.OPEN,
        memberExplanation: "",
        evidenceRequested: "Current residence or tenancy clarification",
        resolution: null,
        effectOnCalculation: "NONE_UNTIL_REVIEWED"
      });
    }
  }

  return {
    discrepancyRecords: discrepancies,
    discrepancyCount: discrepancies.length,
    effectOnCalculation: "NONE_UNTIL_REVIEWED",
    registryCheckStatus: {
      ntsa: ntsaCheckStatus,
      kra: kraCheckStatus,
      iprs: iprsCheckStatus
    },
    notice: discrepancies.length > 0
      ? "Discrepancy records identify differences between member declarations and a separate synthetic/external source for human review. Unresolved discrepancies never establish fraud and never alter the calculated contribution."
      : "No independent registry mismatches recorded. Missing external registries are marked Not checked, not treated as suspicious.",
    timestamp: new Date().toISOString()
  };
}

/**
 * Summarizes discrepancy records across a synthetic population without assigning
 * uncalibrated fraud scores or fabricated loss amounts.
 */
export function summarizeDiscrepancyStatistics(populationSample = []) {
  const totalAssessments = populationSample.length;
  let casesWithDiscrepancies = 0;
  let openCount = 0;
  const byField = {};

  populationSample.forEach((assessment) => {
    const records = assessment.discrepancyReport?.discrepancyRecords || [];
    if (records.length > 0) {
      casesWithDiscrepancies++;
      records.forEach((rec) => {
        if (rec.reviewStatus === DISCREPANCY_REVIEW_STATES.OPEN) openCount++;
        byField[rec.field] = (byField[rec.field] || 0) + 1;
      });
    }
  });

  return {
    totalAssessments,
    casesWithDiscrepancies,
    openCount,
    discrepancyRate: totalAssessments > 0 ? `${((casesWithDiscrepancies / totalAssessments) * 100).toFixed(2)}%` : "0.00%",
    mostCommonDiscrepancies: Object.entries(byField)
      .map(([field, count]) => ({ field, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
  };
}

/**
 * Builds a descriptive, declaration-based livelihood summary strictly from active
 * member-declared earned income sources. Never infers employment or livelihood
 * from assets, retained bank/mobile balances, borrowing defaults, KRA PIN type,
 * land acreage, or livestock counts, and never emits unvalidated sector scores.
 */
export function analyzeSector(d = {}) {
  const snapshot = d?.incomeAssessmentSnapshot && typeof d.incomeAssessmentSnapshot === "object"
    ? d.incomeAssessmentSnapshot
    : null;
  const snapshotLines = Array.isArray(snapshot?.lines) ? snapshot.lines : [];
  const rawSources = Array.isArray(d?.incomeSources) ? d.incomeSources : [];

  const earnedEntries = snapshotLines.length > 0
    ? snapshotLines.filter(
        (line) =>
          line?.isActive !== false &&
          (line.bucket === "EARNED" || INCOME_SOURCE_RULES[line?.sourceType]?.bucket === "EARNED")
      )
    : rawSources.filter(
        (src) =>
          src?.isActive !== false &&
          INCOME_SOURCE_RULES[src?.sourceType]?.bucket === "EARNED"
      );

  const livelihoodSources = earnedEntries.map((entry) => {
    const rule = INCOME_SOURCE_RULES[entry.sourceType] || INCOME_SOURCE_RULES.OTHER_EARNED;
    const rawLabel = String(entry.label || "").trim();
    const assessmentStatus =
      entry.periodStatus ||
      snapshot?.calculationStatus ||
      "DECLARED_PENDING_CALCULATION";

    return {
      sourceId: entry.sourceId || entry.id || null,
      sourceType: entry.sourceType,
      label: rule.label,
      declaredTitle: rawLabel && rawLabel !== rule.label ? rawLabel : null,
      observationMonths: entry.observationMonths ?? entry.monthsObserved ?? null,
      isSeasonal: entry.isSeasonal === true,
      provenance: "MEMBER_DECLARED",
      assessmentStatus
    };
  });

  const hasExplicitZero =
    d?.hasNoEarnedIncome === true ||
    snapshot?.hasDeclaredNoEarnedIncome === true ||
    snapshot?.calculationStatus === "CALCULATED_EXPLICIT_ZERO_EARNED";

  const status =
    livelihoodSources.length > 0
      ? "MEMBER_DECLARED"
      : hasExplicitZero
        ? "MEMBER_DECLARED_NO_EARNED_INCOME"
        : "NOT_SPECIFIED";

  const uniqueLabels = [...new Set(livelihoodSources.map((s) => s.label))];
  const summaryLabel =
    uniqueLabels.length > 0
      ? uniqueLabels.join(" + ")
      : hasExplicitZero
        ? "No earned livelihood source declared"
        : "Not specified";

  return {
    status,
    summaryLabel,
    sector: summaryLabel,
    livelihoodSources,
    sourceCount: livelihoodSources.length,
    sectorScore: null,
    sustainability: null,
    resilienceClassification: null,
    vulnerabilities: [],
    opportunities: [],
    externalVerification: "NOT_CONNECTED",
    explanation:
      "Livelihood categories reflect reported income sources and are descriptive only. These livelihood descriptions are based on information supplied for the prototype assessment. They do not independently establish employment, business registration, asset ownership or income sustainability.",
    recommendation: null
  };
}

/**
 * Calculates model output differences between illustrative baseline and proposed models.
 * Replaces unvalidated fairness/overcharge assertions with transparent comparative metrics.
 */
export function calculateModelOutputDifference(current, proposed) {
  const currentCharge = current?.monthly || current?.monthlyContribution || 0;
  const proposedCharge = proposed?.monthly || proposed?.monthlyContribution || 0;
  const differenceKsh = currentCharge - proposedCharge;
  const percentageDifference = currentCharge > 0 ? ((differenceKsh / currentCharge) * 100) : 0;
  const direction = differenceKsh > 0
    ? 'BASELINE_HIGHER'
    : differenceKsh < 0
      ? 'PROPOSED_HIGHER'
      : 'IDENTICAL';

  return {
    evalType: "PROTOTYPE_MODEL_COMPARISON",
    currentMonthlyContributionKsh: Math.round(currentCharge),
    proposedMonthlyContributionKsh: Math.round(proposedCharge),
    differenceKsh: Math.round(differenceKsh),
    absoluteDifferenceKsh: Math.round(Math.abs(differenceKsh)),
    percentageDifference: Math.round(percentageDifference * 10) / 10,
    direction,
    breakdown: {
      baselineAnnualAssessedKsh: Math.round(
        current?.annualIncome ||
        (currentCharge * CONTRIBUTION_POLICY_CONFIG.annualisationMonths) / CONTRIBUTION_POLICY_CONFIG.rate
      ),
      proposedAnnualEstimatedKsh: Math.round(proposed?.estimatedAnnualIncome || proposed?.annualIncome || 0),
      baselineMonthlyFloorApplied:
        current?.minimumContributionFloorApplied ??
        (currentCharge === CONTRIBUTION_POLICY_CONFIG.monthlyMinimumKsh),
      proposedMonthlyFloorApplied:
        proposed?.minimumContributionFloorApplied ??
        (proposedCharge === CONTRIBUTION_POLICY_CONFIG.monthlyMinimumKsh),
    },
    summary: differenceKsh > 0
      ? `Illustrative baseline calculates KSh ${Math.round(differenceKsh).toLocaleString()} more per month than the proposed model.`
      : differenceKsh < 0
        ? `Proposed model calculates KSh ${Math.round(Math.abs(differenceKsh)).toLocaleString()} more per month than the illustrative baseline.`
        : "Both models calculate identical monthly contributions.",
    caveat: "Synthetic model comparison only; not a measure of actual overcharge or empirical fairness"
  };
}

/**
 * Backward compatibility alias for calculateModelOutputDifference
 */
export function calculateFairnessMetrics(current, proposed) {
  return calculateModelOutputDifference(current, proposed);
}

/**
 * P-30 (CAJ BLOCKER): Handles API failures gracefully.
 * If KRA/NTSA/Safaricom API calls fail, the system falls back to
 * an "Unverified, Low Trust" pathway rather than crashing.
 * @param {string} apiName - Name of the API that failed (e.g., 'KRA', 'NTSA', 'SAFARICOM')
 * @param {Error} error - The error object from the failed call
 * @param {Object} d - The household data being assessed
 * @returns {Object} Fallback assessment context with reduced trust signals
 */
export function handleApiFailure(apiName, error, d) {
  const timestamp = new Date().toISOString();
  const fallback = {
    apiName,
    status: 'UNVERIFIED',
    trustLevel: 'LOW',
    timestamp,
    errorType: error?.message || 'Unknown error',
    fallbackAction: 'PROCEED_WITH_REDUCED_TRUST',
    additionalFlags: [
      `${apiName} data unavailable — using self-reported values only`,
      'Assessment marked for manual review within 14 days',
      'Citizen notified of unverified status'
    ],
    fraudDetectionAdjustment: {
      addFlags: [`${apiName}_UNAVAILABLE`],
      trustPenalty: 0.15,
      requiresManualReview: true
    }
  };
  
  // Log the failure for audit purposes
  console.warn(`[SHA-PMT] API Fallback triggered for ${apiName}:`, {
    timestamp,
    error: error?.message,
    household_county: d?.county,
    action: 'Proceeding with unverified pathway'
  });
  
  return fallback;
}

/**
 * P-39 (CAJ BLOCKER).
 * FIX (audit v2) — three corrections to this docstring/function itself:
 *  1. Threshold said 5% here but the code enforced 3% — now both say 3%.
 *  2. "Tests for equalized odds" overclaimed what this measures. A "false
 *     positive" here is defined as "proposed model says indigent AND current
 *     (Lasso) model said non-indigent" — i.e. it measures disparity in how
 *     often the OLD model's known bias shows up across groups, using the OLD
 *     model as a stand-in for ground truth. It is NOT a formal equalized-odds
 *     test against real outcomes (that needs a ground-truth dataset from the
 *     pilot). Renamed framing below to match what it actually does.
 *  3. No minimum group size was enforced, so a single case in a
 *     small-population county could swing maxDisparity on noise alone.
 *     Groups below MIN_GROUP_SIZE are now excluded from the disparity
 *     calculation and reported separately instead of silently counted.
 *
 * Compares disparity in current-model overcharging (per this function's
 * specific definition above) across demographic groups.
 * Ensures the disparity does not exceed 3% across any adequately-sized grouping.
 * @param {Array} assessments - Array of { inputs, currentResult, proposedResult } objects
 * @param {string} groupingKey - The demographic key to group by (e.g., 'county', 'headGender')
 * @param {number} minGroupSize - Groups smaller than this are excluded from disparity math (default 30)
 * @returns {Object} { passed: boolean, maxDisparity: number, groupResults: Object, excludedGroups: Array, report: string }
 */
/**
 * Descriptive diagnostic of model disagreement across demographic groupings in synthetic data.
 * Does not assert empirical pass/fail, real-world fairness, or false-positive error rates.
 */
export function testCurrentModelDisparityByCounty(assessments, groupingKey = 'county', minGroupSize = 30) {
  if (!assessments || assessments.length === 0) {
    return {
      evaluationType: "SYNTHETIC_ONLY_NOT_VALIDATED",
      maxDisparity: 0,
      groupResults: {},
      excludedGroups: [],
      report: 'No assessments provided',
      caveat: 'Descriptive synthetic diagnostic only; ground truth does not exist to establish false positive rates or legal compliance.'
    };
  }

  // Group assessments by the demographic key
  const groups = {};
  assessments.forEach(a => {
    const key = a.inputs[groupingKey] || 'UNKNOWN';
    if (!groups[key]) groups[key] = { total: 0, disagreements: 0 };
    groups[key].total++;
    // Disagreement here means: proposed model applied floor while current model charged rate-based
    const propFloor = a.proposedResult?.minimumContributionFloorApplied === true || a.proposedResult?.monthlyContribution === 300;
    const curRateBased = a.currentResult?.minimumContributionFloorApplied === false || a.currentResult?.monthly > 300;
    if (propFloor && curRateBased) {
      groups[key].disagreements++;
    }
  });

  // Calculate disagreement rate per group, gated on sample size
  const groupResults = {};
  const excludedGroups = [];
  let maxRate = 0;
  let minRate = 1;
  Object.entries(groups).forEach(([key, data]) => {
    const rate = data.total > 0 ? data.disagreements / data.total : 0;
    const entry = {
      total: data.total,
      disagreements: data.disagreements,
      disagreementRate: Math.round(rate * 10000) / 100
    };
    if (data.total < minGroupSize) {
      excludedGroups.push({ key, ...entry, reason: `Below minGroupSize (${minGroupSize}) — excluded to avoid noise-driven disparity` });
      return;
    }
    groupResults[key] = entry;
    if (rate > maxRate) maxRate = rate;
    if (rate < minRate) minRate = rate;
  });

  const groupCount = Object.keys(groupResults).length;
  if (groupCount === 0) {
    return {
      evaluationType: "SYNTHETIC_ONLY_NOT_VALIDATED",
      maxDisparity: 0,
      groupResults,
      excludedGroups,
      groupCount: 0,
      report: `No ${groupingKey} group reached minGroupSize (${minGroupSize}); disparity cannot be assessed.`,
      caveat: 'Descriptive synthetic diagnostic only; ground truth does not exist to establish false positive rates or legal compliance.'
    };
  }

  const maxDisparity = Math.round((maxRate - minRate) * 10000) / 100;

  return {
    evaluationType: "SYNTHETIC_ONLY_NOT_VALIDATED",
    maxDisparity,
    groupResults,
    excludedGroups,
    groupCount,
    report: `Descriptive Diagnostic: Maximum model disagreement disparity across ${groupingKey} groups (N≥${minGroupSize}) is ${maxDisparity}%. (Synthetic diagnostic only; no empirical ground truth or pass/fail verdict).`,
    caveat: 'Synthetic demonstration only. Real administrative ground truth and representative sampling are required to measure demographic disparity or equalized odds.'
  };
}

/**
 * Calculates transparent scenario arithmetic for revenue projections.
 * Illustrative arithmetic only; does not predict real-world fiscal outcomes or assert unverified subsidy deductions.
 */
export function calculateIllustrativeRevenueScenario({
  eligibleMembers = 15500000,
  participationRate = 0.60,
  averageMonthlyContribution = 520
} = {}) {
  const activeMembers = Math.round(eligibleMembers * participationRate);
  const monthlyRevenueKsh = activeMembers * averageMonthlyContribution;
  const annualRevenueKsh = monthlyRevenueKsh * 12;

  return {
    scenarioType: "ILLUSTRATIVE_ARITHMETIC_ONLY",
    eligibleMembers,
    participationRate,
    activeMembers,
    averageMonthlyContribution,
    monthlyRevenueKsh,
    annualRevenueKsh,
    monthlyRevenueBillions: Math.round((monthlyRevenueKsh / 1e9) * 100) / 100,
    annualRevenueBillions: Math.round((annualRevenueKsh / 1e9) * 100) / 100,
    citationNotice: "Arithmetic projection only based on stated assumptions. Does not predict real-world fiscal outcomes or incorporate unverified subsidy deductions.",
  };
}

/**
 * Generates illustrative revenue sensitivity analysis across participation scenarios.
 * Transparent scenario arithmetic without unverified fixed subsidy deductions.
 */
export function generateRevenueStressTest(totalPopulation = 15500000, avgContribution = 520) {
  const scenarios = [
    { rate: 0.30, label: 'Pessimistic', source: 'NHIF low-engagement baseline' },
    { rate: 0.45, label: 'Conservative', source: 'ILO Asia informal sector studies' },
    { rate: 0.60, label: 'Target', source: 'Rwanda CBHI achieved rate' },
    { rate: 0.75, label: 'Optimistic', source: 'Ethiopia CBHI peak enrollment' },
    { rate: 0.90, label: 'Aspirational', source: 'Universal coverage target (2030)' },
  ];

  const results = scenarios.map(s => {
    const sc = calculateIllustrativeRevenueScenario({
      eligibleMembers: totalPopulation,
      participationRate: s.rate,
      averageMonthlyContribution: avgContribution
    });
    return {
      ...s,
      enrolledPopulation: sc.activeMembers,
      monthlyRevenueBillions: sc.monthlyRevenueBillions,
      annualRevenueBillions: sc.annualRevenueBillions,
    };
  });

  return {
    scenarioType: "ILLUSTRATIVE_ARITHMETIC_ONLY",
    scenarios: results,
    assumptions: {
      totalEligiblePopulation: totalPopulation,
      averageMonthlyContribution: avgContribution,
      contributionRate: '2.75% of AGI',
      source: 'KNBS 2024 informal population estimates + SHA Act 2023 rate'
    },
    summary: `At target participation (60%), illustrative annual collection is KSh ${results[2].annualRevenueBillions}B based on transparent arithmetic projection.`
  };
}

/**
 * Creates a demo assessment-record object for the current browser application.
 * The object contains selected inputs/outputs and prototype audit-retention metadata, but the app does
 * not persist it to a backend. This is not an immutable or durable statutory audit record.
 * @param {Object} inputs - The household data (d)
 * @param {Object} currentResult - Result from calculateCurrentModel
 * @param {Object} proposedResult - Result from calculateProposedModel
 * @param {Object} discrepancyReport - Result from evaluateAssessmentDiscrepancies
 * @param {string} officerId - ID of the officer conducting the assessment (default: 'SYSTEM')
 * @returns {Object} Immutable audit record
 */
export function createAuditRecord(inputs, currentResult, proposedResult, discrepancyReport = null, officerId = 'SYSTEM', modelVersions = null, adminParams = {}) {
  const now = new Date();
  // FIX (audit v2): Math.random() is not appropriate for an "immutable audit
  // record" ID (not cryptographically secure, theoretically guessable).
  // crypto.randomUUID() is available in all evergreen browsers + Node 19+.
  const uid = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID().split('-')[0].toUpperCase()
    : Math.random().toString(36).substring(2, 10).toUpperCase(); // last-resort fallback only
  const datePart = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
  const localAssessmentId = `LOCAL-ASSESSMENT-${datePart}-${uid}`;

  // This browser-only prototype has not submitted or registered an SHA case.
  const reproducibleInputSnapshot = JSON.parse(JSON.stringify(inputs || {}));
  delete reproducibleInputSnapshot.msisdn;

  const frozenPeriod =
    inputs?.incomeAssessmentSnapshot?.commonAssessmentPeriod ||
    inputs?.commonAssessmentPeriod ||
    DEFAULT_COMMON_ASSESSMENT_PERIOD;

  const calculationResultSnapshot =
    inputs?.incomeAssessmentSnapshot &&
    typeof inputs.incomeAssessmentSnapshot === "object"
      ? inputs.incomeAssessmentSnapshot
      : null;

  const declarationVerification = createDeclarationVerificationRecord({
    inputs: reproducibleInputSnapshot,
    commonAssessmentPeriod: frozenPeriod,
    adminParams,
    calculationResult: calculationResultSnapshot,
    modelVersion:
      modelVersions?.declaredIncome?.id ||
      proposedResult?.modelVersion ||
      CURRENT_DECLARED_INCOME_MODEL_ID,
    calculationVersion:
      calculationResultSnapshot?.calculationVersion ||
      CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION
  });

  return {
    localAssessmentId,
    // FIX (audit v2): this used to be the literal string "SHA256(1234****)"
    // — the first 4 real digits of the phone number wrapped in a label that
    // implied hashing had occurred. It hadn't. This now runs a real,
    // test-vector-verified SHA-256 (see lib/hash.js). See that file's
    // docstring for the remaining server-side-pepper caveat.
    citizenIdHash: hashMsisdn(inputs.msisdn),
    createdAt: now.toISOString(),
    algorithmVersion: modelVersions?.declaredIncome?.id || proposedResult?.modelVersion || CURRENT_DECLARED_INCOME_MODEL_ID,
    status: 'LOCAL_DEMONSTRATION',
    isOfficialSubmission: false,
    appealStatus: null,
    declarationVerification,
    // Full calculation inputs (excluding direct phone identifier) and the
    // administrative parameters used by both engines make this result reproducible.
    assessmentInputSnapshot: reproducibleInputSnapshot,
    incomeAssessmentSnapshot: inputs.incomeAssessmentSnapshot ? JSON.parse(JSON.stringify(inputs.incomeAssessmentSnapshot)) : null,
    modelParametersSnapshot: JSON.parse(JSON.stringify(adminParams || {})),
    inputs: {
      monthlyNetEarnedIncome: inputs.monthlyNetEarnedIncome,
      incomeSources: Array.isArray(inputs.incomeSources) ? JSON.parse(JSON.stringify(inputs.incomeSources)) : [],
      county: inputs.county,
      householdSize: inputs.householdSize,
      headAge: inputs.headAge,
      headGender: inputs.headGender,
      ownershipStatus: inputs.ownershipStatus,
      hasChronicIllness: inputs.hasChronicIllness,
      hasRegisteredDisability: inputs.hasRegisteredDisability,
      isRefugee: inputs.isRefugee,
      receivesAid: inputs.receivesAid,
      // Sensitive fields are marked for encryption
      _encrypted: ['avgRetainedBalance', 'grossMpesaMonthly', 'fulizaDefaults', 'landAcreage', 'livestockCount', 'monthlyRent', 'subletIncome', 'diasporaRemittances']
    },
    outputs: {
      currentModel: {
        annualIncome: currentResult.annualIncome || currentResult,
        monthlyContribution: currentResult.monthly || currentResult.monthlyContribution,
        minimumContributionFloorApplied: currentResult.minimumContributionFloorApplied ?? null,
        contributionClassification: currentResult.contributionClassification ?? null,
        isIndigent: null,
        tier: currentResult.tier
      },
      proposedModel: {
        version: modelVersions?.declaredIncome?.id || proposedResult?.modelVersion || CURRENT_DECLARED_INCOME_MODEL_ID,
        adjustedGrossIncome: proposedResult.adjustedGrossIncome,
        monthlyContribution: proposedResult.monthly || proposedResult.monthlyContribution,
        minimumContributionFloorApplied: proposedResult.minimumContributionFloorApplied ?? null,
        contributionClassification: proposedResult.contributionClassification ?? null,
        isIndigent: null,
        tier: proposedResult.tier
      },
      proposedModelVersions: modelVersions ? {
        originalAgi: {
          id: modelVersions.originalAgi.id,
          version: modelVersions.originalAgi.version,
          sourceCommit: modelVersions.originalAgi.sourceCommit,
          estimatedAnnualIncome: modelVersions.originalAgi.result.estimatedAnnualIncome,
          adjustedGrossIncome: modelVersions.originalAgi.result.adjustedGrossIncome,
          monthlyContribution: modelVersions.originalAgi.result.monthlyContribution,
          isIndigent: modelVersions.originalAgi.result.isIndigent
        },
        declaredIncome: {
          id: modelVersions.declaredIncome.id,
          version: modelVersions.declaredIncome.version,
          sourceCommit: modelVersions.declaredIncome.sourceCommit,
          estimatedAnnualIncome: modelVersions.declaredIncome.result.estimatedAnnualIncome,
          adjustedGrossIncome: modelVersions.declaredIncome.result.adjustedGrossIncome,
          monthlyContribution: modelVersions.declaredIncome.result.monthlyContribution,
          minimumContributionFloorApplied: modelVersions.declaredIncome.result.minimumContributionFloorApplied,
          isIndigent: null
        }
      } : null
    },
    discrepancyRecords: discrepancyReport?.discrepancyRecords || [],
    registryCheckStatus: discrepancyReport?.registryCheckStatus || {
      ntsa: "NOT CHECKED — NO INDEPENDENT REGISTRY RECORD AVAILABLE",
      kra: "NOT CHECKED — NO INDEPENDENT REGISTRY RECORD AVAILABLE",
      iprs: "NOT CHECKED — NO INDEPENDENT REGISTRY RECORD AVAILABLE"
    },
    createdBy: officerId,
    modifiedHistory: [],
    retentionPolicy: {
      policy: 'Prototype audit-retention metadata. Retention periods and lawful processing requirements require determination by the responsible data controller. Browser session memory only (cleared on reload unless exported).',
      backendRetentionImplemented: false,
      deletionEnforced: false
    }
  };
}

/**
 * FIX (audit v2, addresses the "CAJ BLOCKER functions are never called"
 * finding): testCurrentModelDisparityByCounty(), generateFraudStatistics(),
 * and generateRevenueStressTest() all existed but nothing in App.jsx ever
 * ran them — the live product never actually demonstrated the compliance
 * evidence it claimed. There is no real production dataset yet (pre-pilot),
 * so this generates a synthetic-but-plausible population so those three
 * functions have something real to compute over instead of sitting unused.
 * This is clearly labeled SYNTHETIC everywhere it surfaces in the UI —
 * treat its disparity/fraud numbers as "the pipeline works and produces
 * this shape of output", not as real evidence about the real system. Swap
 * in real assessment records the moment a pilot produces any.
 *
 * NOTE: the county list below is duplicated from App.jsx's COUNTIES const
 * rather than imported from one shared source — pre-existing pattern in
 * this codebase (see BANDS/PROPOSED_BANDS duplication note elsewhere), not
 * introduced here, but worth consolidating into one shared constants file
 * next time either list needs to change, so they can't drift apart.
 */
const SYNTHETIC_COUNTIES = ["Baringo","Bomet","Bungoma","Busia","Elgeyo Marakwet","Embu","Garissa","Homa Bay","Isiolo","Kajiado","Kakamega","Kericho","Kiambu","Kilifi","Kirinyaga","Kisii","Kisumu","Kitui","Kwale","Laikipia","Lamu","Machakos","Makueni","Mandera","Marsabit","Meru","Migori","Mombasa","Murang'a","Nairobi","Nakuru","Nandi","Narok","Nyandarua","Nyamira","Nyeri","Samburu","Siaya","Taita Taveta","Tana River","Tharaka-Nithi","Trans Nzoia","Turkana","Uasin Gishu","Vihiga","Wajir","West Pokot"];

function randChoice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function randInt(min, max) { return Math.floor(min + Math.random() * (max - min + 1)); }
function randBool(pTrue) { return Math.random() < pTrue; }

export function generateSyntheticHousehold(rng = Math.random) {
  const rChoice = (arr) => arr[Math.floor(rng() * arr.length)];
  const rInt = (min, max) => Math.floor(min + rng() * (max - min + 1));
  const rBool = (pTrue) => rng() < pTrue;
  const county = rChoice(SYNTHETIC_COUNTIES);
  const isUrban = ['Nairobi', 'Mombasa', 'Kisumu', 'Nakuru', 'Uasin Gishu', 'Kiambu', 'Kisii', 'Nyeri', 'Machakos', 'Trans Nzoia'].includes(county);
  const headGender = rChoice(['MALE', 'FEMALE']);
  const headAge = rInt(19, 78);
  const householdSize = Math.max(1, Math.round(1 + rng() * 5 + (rng() < 0.08 ? rng() * 10 : 0)));
  const hasCar = rBool(isUrban ? 0.22 : 0.08);
  const hasMoto = rBool(isUrban ? 0.15 : 0.28);
  const assets = [
    ...(hasCar ? ['CAR'] : []),
    ...(hasMoto ? ['MOTORCYCLE'] : []),
    ...(rBool(0.55) ? ['TV'] : []),
    ...(rBool(0.4) ? ['FRIDGE'] : []),
    ...(rBool(0.7) ? ['FEATURE_PHONE'] : []),
  ];
  const grossMpesaMonthly = Math.round(Math.exp(6 + rng() * 4)); // log-spread ~400 to ~90,000
  const monthlyNetEarnedIncome = Math.max(0, Math.round(grossMpesaMonthly * (0.2 + rng() * 0.6)));
  const ownershipStatus = isUrban && rBool(0.5) ? 'RENTED' : 'OWNED';

  const vehicleTypes = ['STANDARD_OLD', 'STANDARD_NEW', 'LUXURY', 'COMMERCIAL'];
  const numVehicles = hasCar ? (rBool(0.15) ? rInt(2, 3) : 1) : 0;
  const vehicles = Array.from({ length: numVehicles }, () => ({ type: rChoice(vehicleTypes) }));

  const totalLandAcreage = isUrban ? (rBool(0.1) ? rInt(1, 2) : 0) : rInt(0, 8);
  const splitLand = totalLandAcreage > 0 && rBool(0.08);
  const landParcels = splitLand
    ? [{ acres: Math.round(totalLandAcreage * 0.6), county }, { acres: Math.round(totalLandAcreage * 0.4), county: rChoice(SYNTHETIC_COUNTIES) }]
    : [];

  const isLandlord = rBool(0.05);
  const rentalProperties = isLandlord
    ? Array.from({ length: rInt(1, 5) }, () => rBool(0.85) ? { monthlyRentCharged: rInt(5000, 35000), isOccupied: true } : { monthlyRentCharged: 0, isOccupied: false })
    : [];

  return {
    county, headGender, headAge, householdSize,
    dwellingType: 'TRADITIONAL',
    wallMaterial: rChoice(['MUD', 'IRON_SHEETS', 'STONE', 'BRICK']),
    roofMaterial: rChoice(['GRASS_THATCH', 'IRON_SHEETS', 'TILES']),
    floorMaterial: rChoice(['EARTH', 'CEMENT', 'TILES']),
    rooms: rInt(1, 5),
    ownershipStatus,
    monthlyRent: ownershipStatus === 'RENTED' ? rInt(2000, 25000) : 0,
    subletIncome: rBool(0.05) ? rInt(1000, 8000) : 0,
    waterSource: rChoice(['BOREHOLE', 'PIPED', 'RIVER']),
    sanitationType: rChoice(['PIT_LATRINE', 'FLUSH']),
    cookingEnergy: rChoice(['FIREWOOD', 'CHARCOAL', 'GAS']),
    lightingEnergy: rChoice(['NONE', 'SOLAR', 'ELECTRICITY']),
    assets,
    vehicleType: hasCar ? rChoice(vehicleTypes) : 'STANDARD_OLD',
    vehicles,
    motorcycleIsCommercial: hasMoto ? rBool(0.5) : false,
    landAcreage: totalLandAcreage,
    landParcels,
    rentalProperties,
    livestockCount: isUrban ? 0 : (rBool(0.6) ? rInt(0, 25) : 0),
    receivesAid: rBool(0.06),
    isRefugee: rBool(0.02),
    grossMpesaMonthly,
    transactionCount: rInt(10, 200),
    avgRetainedBalance: Math.round(grossMpesaMonthly * (0.02 + rng() * 0.15)),
    isSeasonalWorker: rBool(0.15),
    lowSeasonRetainedBalance: 0,
    monthlyNetEarnedIncome,
    diasporaRemittances: rBool(0.04) ? rInt(5000, 40000) : 0,
    fulizaDefaults: rBool(0.05) ? rInt(1, 3) : 0,
    kraPinType: rBool(0.2) ? rChoice(['PAYE', 'BUSINESS']) : 'NONE',
    isNtsaVerified: hasCar ? rBool(0.7) : false,
    hiddenWealthDiscovered: false,
    hasSaccoAccount: rBool(0.18),
    saccoShareCapital: 0,
    hasChronicIllness: rBool(0.09),
    hasRegisteredDisability: rBool(0.05),
    isGroupTreasurer: false,
    consentWithheld: rBool(0.03),
    msisdn: `2547${rInt(10000000, 99999999)}`,
  };
}

function createSeededRng(seed = 20261227) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function generateSyntheticPopulation(n = 300, adminParams = {}, seed = null) {
  const rng = seed !== null && seed !== undefined ? createSeededRng(Number(seed)) : Math.random;
  const population = [];
  for (let i = 0; i < n; i++) {
    const inputs = generateSyntheticHousehold(rng);
    const lassoAnnual = calculateCurrentModel(inputs);
    const currentResult = calculateCurrentModelContribution(lassoAnnual);
    const proposedResult = calculateProposedModel(inputs, adminParams);
    const discrepancyReport = evaluateAssessmentDiscrepancies(inputs, null);
    population.push({ inputs, currentResult, proposedResult, discrepancyReport });
  }
  return population;
}

/**
 * Runs both models over a synthetic population and computes population-level
 * model disagreement metrics for simulation and scenario demonstration.
 *
 * IMPORTANT METHODOLOGICAL NOTICE:
 * This function compares two algorithmic candidate models on synthetic data.
 * It does NOT measure true classification error, targeting accuracy, or real-world
 * exclusion/inclusion error against verified ground truth. The proposed model
 * cannot serve as ground truth for evaluating itself or another model.
 *
 * Output is strictly labelled SYNTHETIC_DEMO_ONLY.
 *
 * @param {number} n  Population size (default 500 for stable percentages)
 * @returns {Object} Synthetic disagreement metrics
 */
export function calculatePopulationErrorRates(n = 500, seed = 20261227) {
  const pop = generateSyntheticPopulation(n, {}, seed);
  let floorDisagreement = 0; // proposed on floor, current above floor
  let rateDisagreement = 0;  // proposed above floor, current on floor
  let totalDisagreements = 0;
  let totalCurrentContributions = 0;
  let totalProposedContributions = 0;

  for (const { currentResult, proposedResult } of pop) {
    const curFloor = currentResult.minimumContributionFloorApplied === true || currentResult.monthly === 300;
    const propFloor = proposedResult.minimumContributionFloorApplied === true || proposedResult.monthlyContribution === 300;
    if (propFloor && !curFloor) floorDisagreement++;
    if (!propFloor && curFloor) rateDisagreement++;
    if (currentResult.monthly !== proposedResult.monthlyContribution) totalDisagreements++;
    totalCurrentContributions += currentResult.monthly;
    totalProposedContributions += proposedResult.monthlyContribution;
  }

  const disagreementRate = Math.round((totalDisagreements / n) * 1000) / 10;
  const floorDisagreementRate = Math.round((floorDisagreement / n) * 1000) / 10;
  const rateDisagreementRate = Math.round((rateDisagreement / n) * 1000) / 10;

  return {
    evaluationType: "SYNTHETIC_DEMO_ONLY",
    n,
    totalDisagreements,
    disagreementRate,
    floorDisagreementCount: floorDisagreement,
    floorDisagreementRate,
    rateDisagreementCount: rateDisagreement,
    rateDisagreementRate,
    // Scenario comparison aliases
    exclusionRate: floorDisagreementRate,
    inclusionRate: rateDisagreementRate,
    payoutRatio: totalCurrentContributions > 0
      ? Math.round((totalProposedContributions / totalCurrentContributions) * 1000) / 10
      : 0,
    disclaimer: "SYNTHETIC_DEMO_ONLY: Model comparisons on synthetic personas reflect algorithmic differences between candidate formulations, NOT verified real-world targeting error or statutory indigence classification."
  };
}
