/**
 * Household income assessment — research prototype (v1.1 hardened).
 *
 * Purpose:
 * - Separate earned income from other household financial flows.
 * - Itemise reported business operating expenses with category controls.
 * - Track explicit observation windows and common assessment reference periods.
 * - Prevent duplicate income counting with verified relationship references.
 * - Reconcile reimbursements against reported operating expenses.
 * - Preserve seasonal income observation safeguards.
 * - Flag cases requiring review instead of inventing an income estimate.
 *
 * This is an income-ledger calculator, NOT an approved SHA means-testing
 * instrument. Transfer treatment and allowable cost rules require SHA policy
 * and legal approval before operational use.
 */

import { STATUTORY_CITATIONS } from "./statutory-citations.js";
import { CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION } from "./model-versions-constants.js";
import {
  FLOW_GUARD_STATUS,
  FLOW_GUARD_REASON,
  evaluateCustodialFlow,
  evaluateReimbursementFlow,
} from "./flow-classification-guard.js";

/**
 * Separate synthetic overlap decision lookup.
 * Member-submitted flags (overlapReviewStatus, isVerified, reviewerName, etc.)
 * inside `source` are strictly ignored.
 */
function getDemonstrationOverlapDecision(source, options = {}) {
  if (options?.allowDemonstrationDecisions !== true) {
    return null;
  }
  const sourceId = String(source?.id ?? "").trim();
  const decision = sourceId ? options?.demonstrationOverlapDecisions?.[sourceId] : null;
  if (decision?.mode !== "DEMONSTRATION_ONLY" || decision?.status !== "APPROVED") {
    return null;
  }
  return decision;
}

/**
 * Separate synthetic cost-evidence approval lookup.
 * A member-typed `costEvidenceRef` string is unverified metadata, NOT proof.
 */
function hasDemonstrationCostEvidenceApproval(source, options = {}) {
  if (options?.allowDemonstrationDecisions !== true) {
    return false;
  }
  const sourceId = String(source?.id ?? "").trim();
  const decision = sourceId ? options?.demonstrationCostEvidenceDecisions?.[sourceId] : null;
  return decision?.mode === "DEMONSTRATION_ONLY" && decision?.status === "APPROVED";
}

export const MAX_PLAUSIBLE_SOURCE_RECEIPTS_KSH = 100_000_000;

export const UNSPECIFIED_EVIDENCE_ROUTE = "";
export const EVIDENCE_ROUTE_PLACEHOLDER = "Select recordkeeping basis (optional)";
export const DEFAULT_EVIDENCE_ROUTE = UNSPECIFIED_EVIDENCE_ROUTE;
export const EVIDENCE_ROUTE_HELPER_TEXT =
  "Optional. Records how this source is documented. Leaving this unselected does not mean records are unavailable, and selecting a route does not verify figures, change income, or indicate fraud.";

export const EVIDENCE_ROUTE_OPTIONS = Object.freeze([
  Object.freeze({
    value: "DIGITAL_EVIDENCE_UNAVAILABLE",
    label: "Digital records unavailable (manual declaration)"
  }),
  Object.freeze({
    value: "CASHBOOK",
    label: "Paper cashbook / sales notebook"
  }),
  Object.freeze({
    value: "MANUAL_BUSINESS_RECORDS",
    label: "Manual business records / receipts"
  }),
  Object.freeze({
    value: "ASSISTED_DECLARATION",
    label: "Assisted declaration (no formal records)"
  })
]);

export const FLOW_CLASSIFICATION_BOUNDARY_NOTE =
  "M-Pesa or bank transaction descriptions alone do not establish economic nature. Custodial funds, internal transfers, loans, savings withdrawals, investment returns, remittances, and ambiguous flows are separated and referred for manual or SHA policy review rather than auto-treated as earned income.";

export const INCOME_SOURCE_RULES = Object.freeze({
  EMPLOYMENT_WAGES: {
    label: "Employment / regular wages",
    bucket: "EARNED",
    classificationCode: "EARNED_INCOME",
    costsAllowed: false,
    economicNature: "Earned wage or salaried work",
    earnedBaseTreatment: "INCLUDED_IN_EARNED_BASE",
    description: "Salaried or contracted regular wages with or without pay slip.",
    treatmentDescription: "Enters the proposed earned-income base; direct business operating deductions do not apply."
  },

  CASUAL_LABOUR: {
    label: "Casual / daily labour",
    bucket: "EARNED",
    classificationCode: "EARNED_INCOME",
    costsAllowed: false,
    economicNature: "Earned day-wage or piece-rate manual work",
    earnedBaseTreatment: "INCLUDED_IN_EARNED_BASE",
    description: "Day-wage, piece-rate, or seasonal manual work.",
    treatmentDescription: "Enters the proposed earned-income base over its observed period."
  },

  SELF_EMPLOYMENT: {
    label: "Self-employment / small business",
    bucket: "EARNED",
    classificationCode: "EARNED_INCOME",
    costsAllowed: true,
    economicNature: "Active trade, micro-enterprise, or self-employment",
    earnedBaseTreatment: "INCLUDED_IN_EARNED_BASE",
    description: "Micro-enterprise, retail shop, kiosk, market trade, artisan.",
    treatmentDescription: "Enters the proposed earned-income base after deducting documented COGS and allowable operating expenses."
  },

  AGRICULTURE: {
    label: "Agriculture / livestock activity",
    bucket: "EARNED",
    classificationCode: "EARNED_INCOME",
    costsAllowed: true,
    economicNature: "Seasonal farming, dairy, or livestock enterprise",
    earnedBaseTreatment: "INCLUDED_IN_EARNED_BASE",
    description: "Crop farming, dairy, pastoral livestock, horticulture.",
    treatmentDescription: "Enters the proposed earned-income base only when a full 12-month seasonal observation window is declared."
  },

  RENTAL_INCOME: {
    label: "Rental income",
    bucket: "EARNED",
    classificationCode: "EARNED_INCOME",
    costsAllowed: true,
    economicNature: "Net earnings from leased property or rooms",
    earnedBaseTreatment: "INCLUDED_IN_EARNED_BASE",
    description: "Income derived from leased rooms, land, or properties.",
    treatmentDescription: "Enters the proposed earned-income base after deducting documented maintenance and operating costs."
  },

  OTHER_EARNED: {
    label: "Other earned income",
    bucket: "EARNED",
    classificationCode: "EARNED_INCOME",
    costsAllowed: true,
    economicNature: "Other active economic earnings",
    earnedBaseTreatment: "INCLUDED_IN_EARNED_BASE",
    description: "Other reported active economic earnings.",
    treatmentDescription: "Enters the proposed earned-income base net of allowable operating expenses."
  },

  REMITTANCES: {
    label: "Family / diaspora remittances",
    bucket: "POLICY_REVIEW",
    classificationCode: "REMITTANCE_OR_ASSISTANCE",
    costsAllowed: false,
    economicNature: "Unilateral household support transfers from relatives or diaspora",
    earnedBaseTreatment: "POLICY_REVIEW_REQUIRED",
    description: "Transfers from relatives or diaspora support.",
    treatmentDescription: "Excluded from active business/work earnings and held in a separate Policy Review bucket; requires an explicit SHA policy rule rather than being silently grouped with earned income."
  },

  SOCIAL_ASSISTANCE: {
    label: "Social assistance / support",
    bucket: "POLICY_REVIEW",
    classificationCode: "REMITTANCE_OR_ASSISTANCE",
    costsAllowed: false,
    economicNature: "Public, NGO, or faith-based social protection cash transfers",
    earnedBaseTreatment: "POLICY_REVIEW_REQUIRED",
    description: "Inua Jamii, cash transfers, NGO or church assistance.",
    treatmentDescription: "Excluded from active earnings and flagged under LN 49/2024 Reg. 19/21 policy review; requires formal SHA policy determination."
  },

  INVESTMENT_RETURNS: {
    label: "Investment returns / dividends / interest",
    bucket: "POLICY_REVIEW",
    classificationCode: "INVESTMENT_RETURNS",
    costsAllowed: false,
    economicNature: "Returns, dividends, or interest on capital or chama/SACCO shares",
    earnedBaseTreatment: "POLICY_REVIEW_REQUIRED",
    description: "Dividends, interest, chama share-out surplus, or capital returns.",
    treatmentDescription: "Held outside active earned wages/trade income and flagged for SHA policy classification on passive capital returns."
  },

  INTERNAL_TRANSFER: {
    label: "Internal household transfer",
    bucket: "NON_EARNED_FLOW",
    classificationCode: "INTERNAL_TRANSFER",
    costsAllowed: false,
    economicNature: "Movement of existing money between accounts owned by the same household",
    earnedBaseTreatment: "EXCLUDED_NON_EARNED",
    description: "Transfer between the household's own bank, M-Pesa, or wallet accounts.",
    treatmentDescription: "Excluded from the earned-income base because moving existing household funds between own accounts does not generate new earnings."
  },

  SAVINGS_MOVEMENT: {
    label: "Savings contribution / withdrawal",
    bucket: "NON_EARNED_FLOW",
    classificationCode: "SAVINGS_MOVEMENT",
    costsAllowed: false,
    economicNature: "Deposit or withdrawal of existing household savings (including own chama principal)",
    earnedBaseTreatment: "EXCLUDED_NON_EARNED",
    description: "Withdrawal of member's own savings principal or chama savings payout (excluding surplus returns).",
    treatmentDescription: "Excluded from earned income because withdrawing saved principal returns existing funds. Any dividend or interest surplus must be recorded separately."
  },

  LOAN_PROCEEDS: {
    label: "Loan proceeds",
    bucket: "NON_EARNED_FLOW",
    classificationCode: "LOAN_PROCEEDS",
    costsAllowed: false,
    economicNature: "Borrowed capital creating a repayment obligation",
    earnedBaseTreatment: "EXCLUDED_NON_EARNED",
    description: "Borrowed capital from SACCO, bank, M-Shwari, or Fuliza.",
    treatmentDescription: "Excluded from earned income because borrowed funds carry an obligation to repay."
  },

  REIMBURSEMENT: {
    label: "Refunds / reimbursements",
    bucket: "NON_EARNED_FLOW",
    classificationCode: "REIMBURSEMENT",
    costsAllowed: false,
    economicNature: "Repayment of out-of-pocket costs incurred on behalf of another person",
    earnedBaseTreatment: "EXCLUDED_NON_EARNED",
    description: "Repayment of out-of-pocket costs incurred on behalf of others.",
    treatmentDescription: "Excluded from earned income only after confirming the underlying outlay was not also deducted as a business operating expense."
  },

  GROUP_FUNDS: {
    label: "Chama / group funds held for others",
    bucket: "FIDUCIARY_FLOW",
    classificationCode: "CUSTODIAL_FUNDS",
    costsAllowed: false,
    economicNature: "Custodial money held on behalf of other members without beneficial ownership",
    earnedBaseTreatment: "EXCLUDED_CUSTODIAL",
    description: "Merry-go-round, table banking, or welfare fund custodial balances held for others.",
    treatmentDescription: "Excluded from personal earned income when verified as third-party custodial balances. Unverified or mixed chama receipts require manual review."
  },

  AMBIGUOUS_TRANSFER: {
    label: "Ambiguous / unclassified transfer or chama receipt",
    bucket: "PENDING_CLASSIFICATION",
    classificationCode: "AMBIGUOUS_FLOW",
    costsAllowed: false,
    economicNature: "Receipt whose M-Pesa, bank, or cash description alone does not establish economic nature",
    earnedBaseTreatment: "PENDING_CLASSIFICATION_REVIEW",
    description: "Unclassified mobile-money transfer, bank deposit, or mixed chama receipt awaiting clarification.",
    treatmentDescription: "Neither automatically included nor automatically excluded. Manual human review and SHA policy clarification are required before classification."
  },
});

export const OPERATING_EXPENSE_CATEGORIES = Object.freeze({
  STOCK_PURCHASES: {
    code: "STOCK_PURCHASES",
    label: "Stock purchases / goods for resale",
    isAllowablePrototype: true,
    description: "Wholesale goods, inventory, commercial stock for trading."
  },
  RAW_MATERIALS_INPUTS: {
    code: "RAW_MATERIALS_INPUTS",
    label: "Raw materials and agricultural inputs",
    isAllowablePrototype: true,
    description: "Seeds, fertilizer, animal feed, fabrication materials."
  },
  RAW_MATERIALS: {
    code: "RAW_MATERIALS",
    label: "Raw materials and agricultural inputs",
    isAllowablePrototype: true,
    description: "Seeds, fertilizer, animal feed, fabrication materials."
  },
  FUEL_TRANSPORT: {
    code: "FUEL_TRANSPORT",
    label: "Fuel and business transport",
    isAllowablePrototype: true,
    description: "Fuel for commercial vehicle/generator, freight, cargo transit."
  },
  TRANSPORT: {
    code: "TRANSPORT",
    label: "Fuel and business transport",
    isAllowablePrototype: true,
    description: "Fuel for commercial vehicle/generator, freight, cargo transit."
  },
  REPAIRS_MAINTENANCE: {
    code: "REPAIRS_MAINTENANCE",
    label: "Repairs and equipment maintenance",
    isAllowablePrototype: true,
    description: "Tools, machinery servicing, vehicle servicing for work."
  },
  EQUIPMENT_REPAIRS: {
    code: "EQUIPMENT_REPAIRS",
    label: "Repairs and equipment maintenance",
    isAllowablePrototype: true,
    description: "Tools, machinery servicing, vehicle servicing for work."
  },
  LABOUR_PAYMENTS: {
    code: "LABOUR_PAYMENTS",
    label: "Wages paid to casual / hired labour",
    isAllowablePrototype: true,
    description: "Wages paid to non-household workers directly engaged in business."
  },
  LABOUR_PAID: {
    code: "LABOUR_PAID",
    label: "Wages paid to casual / hired labour",
    isAllowablePrototype: true,
    description: "Wages paid to non-household workers directly engaged in business."
  },
  RENT_UTILITIES: {
    code: "RENT_UTILITIES",
    label: "Business premises rent and utilities",
    isAllowablePrototype: true,
    description: "Market stall fees, shop rent, business electricity/water."
  },
  FEES_LICENCES: {
    code: "FEES_LICENCES",
    label: "County fees and statutory licences",
    isAllowablePrototype: true,
    description: "Single business permits, cess, market levies."
  },
  FEES_LICENSES: {
    code: "FEES_LICENSES",
    label: "County fees and statutory licences",
    isAllowablePrototype: true,
    description: "Single business permits, cess, market levies."
  },
  OTHER_OPERATING: {
    code: "OTHER_OPERATING",
    label: "Other reported direct operating costs",
    isAllowablePrototype: true,
    description: "Miscellaneous business operating costs subject to review."
  }
});

export function createPreviousCompletedTwelveMonthPeriod(asOfDate = new Date()) {
  const date = asOfDate instanceof Date ? asOfDate : new Date(asOfDate);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "numeric",
  });
  const parts = formatter.formatToParts(date);
  const year = parseInt(parts.find(p => p.type === "year").value, 10);
  const month = parseInt(parts.find(p => p.type === "month").value, 10);

  let endYear = year;
  let endMonth = month - 1;
  if (endMonth === 0) {
    endMonth = 12;
    endYear -= 1;
  }

  let startYear = endYear - 1;
  let startMonth = endMonth + 1;
  if (startMonth > 12) {
    startMonth = 1;
    startYear += 1;
  }

  const lastDayOfEndMonth = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();

  const startStr = `${startYear}-${String(startMonth).padStart(2, "0")}-01`;
  const endStr = `${endYear}-${String(endMonth).padStart(2, "0")}-${String(lastDayOfEndMonth).padStart(2, "0")}`;

  return Object.freeze({
    assessmentStartedAt: date.toISOString(),
    startDate: startStr,
    endDate: endStr,
    windowMonths: 12,
    label: `Previous 12 completed months (${startStr} to ${endStr})`,
    basis: "COMPLETED_CALENDAR_YEAR_WINDOW",
    timezone: "Africa/Nairobi",
    enforceReferenceWindow: true
  });
}

const INITIAL_TWELVE_MONTH_PERIOD = createPreviousCompletedTwelveMonthPeriod();

export const DEFAULT_COMMON_ASSESSMENT_PERIOD = Object.freeze({
  assessmentStartedAt: INITIAL_TWELVE_MONTH_PERIOD.assessmentStartedAt,
  windowMonths: INITIAL_TWELVE_MONTH_PERIOD.windowMonths,
  label: INITIAL_TWELVE_MONTH_PERIOD.label,
  basis: INITIAL_TWELVE_MONTH_PERIOD.basis,
  timezone: INITIAL_TWELVE_MONTH_PERIOD.timezone,
  startDate: INITIAL_TWELVE_MONTH_PERIOD.startDate,
  endDate: INITIAL_TWELVE_MONTH_PERIOD.endDate,
  enforceReferenceWindow: true
});

const roundKsh = (value) => Math.round(value);

function readAmount(value) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }

  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    return null;
  }

  return number;
}

function parseDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  // Reject invalid dates such as 2026-02-31.
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}

/**
 * Counts inclusive calendar months in a date range.
 * Example: 2026-01-01 through 2026-06-30 = 6 months.
 */
export function calculateMonthsFromDates(startDate, endDate) {
  const start = parseDateOnly(startDate);
  const end = parseDateOnly(endDate);

  if (!start || !end || start > end) {
    return null;
  }

  return (
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    end.getUTCMonth() -
    start.getUTCMonth() +
    1
  );
}

/**
 * Validates whether a date range represents a complete calendar month window.
 * Day 1 of start month to last day of end month, matching expectedMonths if provided.
 */
export function isCompleteCalendarMonthWindow(startDate, endDate, expectedMonths = 12) {
  const start = parseDateOnly(startDate);
  const end = parseDateOnly(endDate);

  if (!start || !end || start > end) {
    return false;
  }

  // Must begin on the 1st of the month
  if (start.getUTCDate() !== 1) {
    return false;
  }

  // Must end on the last day of the month (next day is 1st of next month)
  const nextDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() + 1));
  if (nextDay.getUTCDate() !== 1) {
    return false;
  }

  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 1;
  if (expectedMonths !== null && expectedMonths !== undefined) {
    return months === expectedMonths;
  }
  return months >= 1;
}

export function checkIncomePeriodAlignment(sources, commonAssessmentPeriod = null) {
  const activeEarnedSources = sources.filter(source => {
    const rule = INCOME_SOURCE_RULES[source.sourceType];

    return (
      source.isActive !== false &&
      rule?.bucket === "EARNED"
    );
  });

  const datedSources = activeEarnedSources.filter(source =>
    source.observationStartDate && source.observationEndDate
  );

  if (
    datedSources.length > 0 &&
    datedSources.length !== activeEarnedSources.length
  ) {
    return "Some earned-income sources have dates while others do not. Their observation periods cannot be confirmed as aligned.";
  }

  const periodKeys = new Set(
    datedSources.map(source =>
      `${source.observationStartDate}|${source.observationEndDate}`
    )
  );

  if (periodKeys.size > 1) {
    return "Earned-income sources cover different date ranges. Use the same assessment reference period before combining them.";
  }

  if (commonAssessmentPeriod?.enforceReferenceWindow && commonAssessmentPeriod.startDate && commonAssessmentPeriod.endDate) {
    for (const src of datedSources) {
      const calcMonths = calculateMonthsFromDates(src.observationStartDate, src.observationEndDate);
      if (calcMonths !== null && calcMonths > 12) {
        // Extended (>12-month) periods are blocked separately with BLOCKED_EXTENDED_OBSERVATION_PERIOD.
        continue;
      }
      if (
        calcMonths !== null &&
        calcMonths < 12 &&
        src.observationStartDate >= commonAssessmentPeriod.startDate &&
        src.observationEndDate <= commonAssessmentPeriod.endDate
      ) {
        // Partial windows inside the current reference period route to SHORT_WINDOW_PROVISIONAL / SEASONAL_INCOMPLETE.
        continue;
      }
      if (src.observationStartDate !== commonAssessmentPeriod.startDate || src.observationEndDate !== commonAssessmentPeriod.endDate) {
        return `Earned-income sources (${src.observationStartDate} to ${src.observationEndDate}) do not align with the common assessment reference period (${commonAssessmentPeriod.startDate} to ${commonAssessmentPeriod.endDate}).`;
      }
    }
  }

  return null;
}

export const REVIEW_TRIGGER_CATEGORY = Object.freeze({
  MATHEMATICALLY_INVALID: "MATHEMATICALLY_INVALID",
  INCOMPLETE_INFORMATION: "INCOMPLETE_INFORMATION",
  UNUSUAL_LEGITIMATE: "UNUSUAL_LEGITIMATE",
  UNRESOLVED_OVERLAP_OR_FLOW: "UNRESOLVED_OVERLAP_OR_FLOW"
});

/**
 * Classifies a review flag code into a transparent review category (F-07).
 */
export function classifyReviewTriggerCategory(code) {
  switch (code) {
    case "COST_BREAKDOWN_DISCREPANCY":
    case "NEGATIVE_REPORTED_NET":
    case "ZERO_INCOME_LEDGER_CONFLICT":
      return REVIEW_TRIGGER_CATEGORY.MATHEMATICALLY_INVALID;
    case "INVENTORY_RECONCILIATION_REQUIRED":
    case "OBSERVATION_DATES_MISSING":
    case "ASSESSMENT_PERIOD_MISMATCH":
    case "SEASONAL_PERIOD_INCOMPLETE":
    case "LIMITED_OBSERVATION_PERIOD":
    case "SHORT_WINDOW_PROVISIONAL":
    case "EXTENDED_OBSERVATION_PERIOD":
      return REVIEW_TRIGGER_CATEGORY.INCOMPLETE_INFORMATION;
    case "HIGH_COST_RATIO_UNEVIDENCED":
    case "DUPLICATE_EXPENSE_ENTRY":
    case "IMPLAUSIBLE_INCOME_VALUE":
      return REVIEW_TRIGGER_CATEGORY.UNUSUAL_LEGITIMATE;
    case "UNVERIFIED_OVERLAP_CLAIM":
    case "DUPLICATE_OVERLAP_REQUIRES_REVIEW":
    case "FLOW_CLASSIFICATION_REQUIRES_REVIEW":
    case "TRANSFER_TREATMENT_REQUIRES_POLICY":
    default:
      return REVIEW_TRIGGER_CATEGORY.UNRESOLVED_OVERLAP_OR_FLOW;
  }
}

/**
 * Canonical zero-income declaration consistency check (F-01).
 * Distinguishes:
 *  - NO_EARNED_SOURCES: no earned source records present
 *  - EXPLICIT_ZERO_DECLARATION: declared zero with no conflicting earned sources
 *  - ZERO_ACTIVITY_SOURCES: earned sources present, all with KSh 0 receipts and KSh 0 costs
 *  - CONFLICT_POSITIVE_OR_ACTIVE_LEDGER: zero declared while populated earned sources exist
 *  - POSITIVE_EARNED_LEDGER: zero not declared
 */
export function evaluateZeroIncomeConsistency(sources = [], hasNoEarnedIncome = false) {
  const list = Array.isArray(sources) ? sources : [];
  const earnedSources = list.filter((s) => {
    if (!s || typeof s !== "object") return false;
    const rule = INCOME_SOURCE_RULES[s.sourceType];
    return rule?.bucket === "EARNED";
  });

  const declaredZero =
    hasNoEarnedIncome === true ||
    earnedSources.some((s) => s.inactiveReason === "ZERO_EARNED_INCOME_DECLARED");

  if (!declaredZero) {
    return {
      isConsistent: true,
      hasConflict: false,
      state: earnedSources.length === 0 ? "NO_EARNED_SOURCES" : "POSITIVE_EARNED_LEDGER",
      conflictingSourceIds: [],
      message: null
    };
  }

  if (earnedSources.length === 0) {
    return {
      isConsistent: true,
      hasConflict: false,
      state: "EXPLICIT_ZERO_DECLARATION",
      conflictingSourceIds: [],
      message: null
    };
  }

  const conflicting = earnedSources.filter((s) => {
    const received = Number(s.amountReceivedKsh);
    const directCosts = Number(s.directCostsKsh);
    const expSum = Array.isArray(s.expenses)
      ? s.expenses.reduce((sum, e) => sum + (Number(e?.amountKsh) || 0), 0)
      : 0;
    const hasReceived = Number.isFinite(received) && received > 0;
    const hasCosts = (Number.isFinite(directCosts) && directCosts > 0) || expSum > 0;
    const hasStock =
      (s.openingStockKsh !== undefined && s.openingStockKsh !== null && Number(s.openingStockKsh) > 0) ||
      (s.closingStockKsh !== undefined && s.closingStockKsh !== null && Number(s.closingStockKsh) > 0);
    return hasReceived || hasCosts || hasStock;
  });

  if (conflicting.length > 0) {
    const totalGross = conflicting.reduce((sum, s) => sum + (Number(s.amountReceivedKsh) || 0), 0);
    return {
      isConsistent: false,
      hasConflict: true,
      state: "CONFLICT_POSITIVE_OR_ACTIVE_LEDGER",
      conflictingSourceIds: conflicting.map((s) => s.id || s.label || "earned-source"),
      conflictingGrossKsh: roundKsh(totalGross),
      message: `Zero-income declaration conflicts with ${conflicting.length} populated earned-income record(s) (gross receipts: KSh ${roundKsh(totalGross).toLocaleString()}). Uncheck the zero-income declaration to calculate from the ledger, or remove/reconcile the conflicting earned-income source record(s) before continuing.`
    };
  }

  return {
    isConsistent: true,
    hasConflict: false,
    state: "ZERO_ACTIVITY_SOURCES",
    conflictingSourceIds: [],
    message: null
  };
}

function resolveSourceObservationPeriodDetails(source) {
  let months = null;
  let dateError = null;
  let contradictionError = null;
  const hasStart = Boolean(source?.observationStartDate && String(source.observationStartDate).trim() !== "");
  const hasEnd = Boolean(source?.observationEndDate && String(source.observationEndDate).trim() !== "");
  const datesMissing = !hasStart || !hasEnd;

  if (hasStart && hasEnd) {
    const s = parseDateOnly(source.observationStartDate);
    const e = parseDateOnly(source.observationEndDate);
    if (!s || !e) {
      dateError = "Observation start date or end date is invalid.";
    } else if (s > e) {
      dateError = "Observation start date must be before end date.";
    } else {
      const calcMonths = calculateMonthsFromDates(source.observationStartDate, source.observationEndDate);
      months = calcMonths;
      if (source.monthsObserved !== undefined && source.monthsObserved !== null) {
        const rawMonths = Number(source.monthsObserved);
        if (source.manuallyEditedDuration || (rawMonths !== calcMonths && rawMonths !== 12)) {
          contradictionError = `Manually entered observation duration (${rawMonths} months) contradicts observation dates (${calcMonths} months).`;
        }
      }
    }
  } else if (hasStart !== hasEnd) {
    dateError = "Both observation start date and end date are required when supplying dates.";
  } else if (source?.monthsObserved !== undefined && source?.monthsObserved !== null) {
    const rawMonths = Number(source.monthsObserved);
    if (Number.isInteger(rawMonths) && rawMonths >= 1) {
      months = rawMonths;
    }
  }

  return {
    months,
    datesMissing,
    hasStart,
    hasEnd,
    dateError,
    contradictionError
  };
}

function evaluateSourceCostsAndInventory(source, rule) {
  let itemisedExpenses = [];
  let costs = 0;
  let costOfGoodsSoldKsh = null;
  let stockPurchasesKsh = 0;
  let otherOperatingCostsKsh = 0;
  const hasOpeningInput =
    source?.openingStockKsh !== undefined &&
    source?.openingStockKsh !== null &&
    String(source.openingStockKsh).trim() !== "";
  const hasClosingInput =
    source?.closingStockKsh !== undefined &&
    source?.closingStockKsh !== null &&
    String(source.closingStockKsh).trim() !== "";
  const openingStockKsh = readAmount(source?.openingStockKsh);
  const closingStockKsh = readAmount(source?.closingStockKsh);
  let inventoryReviewRequired = false;
  let inventoryUnresolvedReason = null;
  const costFlags = [];

  if (!rule?.costsAllowed) {
    return {
      itemisedExpenses,
      costs,
      costOfGoodsSoldKsh,
      stockPurchasesKsh,
      otherOperatingCostsKsh,
      openingStockKsh,
      closingStockKsh,
      hasInventory: false,
      inventoryReviewRequired,
      inventoryUnresolvedReason,
      costFlags
    };
  }

  const hasItemisedExpenses = Array.isArray(source?.expenses) && source.expenses.length > 0;
  const hasInventoryBalances = hasOpeningInput || hasClosingInput;

  if (hasItemisedExpenses || hasInventoryBalances) {
    itemisedExpenses = (Array.isArray(source.expenses) ? source.expenses : []).map(e => ({
      id: e.id || `exp-${globalThis.crypto?.randomUUID?.() || Date.now()}`,
      category: e.category,
      categoryLabel: OPERATING_EXPENSE_CATEGORIES[e.category]?.label || e.category,
      amountKsh: Number(e.amountKsh || 0),
      isAllowablePrototype: OPERATING_EXPENSE_CATEGORIES[e.category]?.isAllowablePrototype !== false,
      description: e.description || ""
    }));

    const hasStockPurchases = itemisedExpenses.some(e => e.category === "STOCK_PURCHASES");

    if (hasStockPurchases || hasInventoryBalances) {
      const expenseTotals = calculateBusinessExpenseTotals(source, itemisedExpenses);
      stockPurchasesKsh = expenseTotals.stockPurchasesKsh;
      costOfGoodsSoldKsh = expenseTotals.costOfGoodsSoldKsh;
      otherOperatingCostsKsh = expenseTotals.otherOperatingCostsKsh;
      costs = expenseTotals.totalCostsKsh;

      if (!expenseTotals.isResolved) {
        inventoryReviewRequired = true;
        inventoryUnresolvedReason = expenseTotals.unresolvedReason || "MISSING_INVENTORY_VALUES";
        costFlags.push({
          code: "INVENTORY_RECONCILIATION_REQUIRED",
          sourceId: source.id,
          message: expenseTotals.unresolvedReason === "MISSING_INVENTORY_VALUES"
            ? `${rule.label} declared ${stockPurchasesKsh > 0 ? `stock purchases of KSh ${stockPurchasesKsh.toLocaleString()}` : "inventory balances"} without complete opening and closing inventory values. Cost of goods sold cannot be verified; manual inventory review required.`
            : `${rule.label} declared closing stock exceeding opening stock plus stock purchases. Cost of goods sold cannot be negative.`
        });
      }
    } else {
      costs = itemisedExpenses.reduce((sum, e) => sum + (e.isAllowablePrototype ? e.amountKsh : 0), 0);
      otherOperatingCostsKsh = costs;
    }

    // F-13: Detect all possible duplicate expense rows (including blank-description repeats).
    // Never silently delete or drop a row; respect explicit member confirmation.
    const expenseSignatureGroups = new Map();
    for (const exp of itemisedExpenses) {
      const descNorm = String(exp.description || "").trim().toLowerCase();
      if (exp.amountKsh > 0) {
        const sig = `${exp.category}|${exp.amountKsh}|${descNorm}`;
        if (!expenseSignatureGroups.has(sig)) expenseSignatureGroups.set(sig, []);
        expenseSignatureGroups.get(sig).push(exp);
      }
    }
    for (const group of expenseSignatureGroups.values()) {
      if (group.length > 1) {
        const allConfirmedSeparate = group.every(
          (g) => g.confirmedSeparateTransaction === true
        );
        const rawSourceMatch = Array.isArray(source?.expenses)
          ? source.expenses.filter((se) =>
              group.some((g) => g.id && se?.id && String(g.id) === String(se.id))
            )
          : [];
        const confirmedInRaw =
          rawSourceMatch.length === group.length &&
          rawSourceMatch.every((se) => se?.confirmedSeparateTransaction === true);
        if (!allConfirmedSeparate && !confirmedInRaw) {
          const sample = group[0];
          const descLabel = String(sample.description || "").trim()
            ? `"${sample.description}"`
            : "(no description)";
          costFlags.push({
            code: "DUPLICATE_EXPENSE_ENTRY",
            category: REVIEW_TRIGGER_CATEGORY.UNUSUAL_LEGITIMATE,
            sourceId: source.id,
            duplicateExpenseIds: group.map((g) => g.id),
            expenseCategory: sample.category,
            amountKsh: sample.amountKsh,
            occurrenceCount: group.length,
            isBlocking: true,
            message: `${rule.label} has ${group.length} identical-looking expense entries (${sample.category}: KSh ${sample.amountKsh.toLocaleString()} — ${descLabel}). Identical transactions can be legitimate; confirm they are separate entries rather than accidental duplicates (not a fraud finding).`
          });
        }
      }
    }

    if (
      source.directCostsKsh !== undefined &&
      source.directCostsKsh !== null &&
      String(source.directCostsKsh).trim() !== ""
    ) {
      const declaredDirect = readAmount(source.directCostsKsh);
      const itemisedTotal = itemisedExpenses.reduce((sum, e) => sum + e.amountKsh, 0);
      const expectedCompareTotal = hasInventoryBalances && costOfGoodsSoldKsh !== null
        ? costs
        : itemisedTotal;
      if (
        declaredDirect !== null &&
        declaredDirect > 0 &&
        Math.abs(declaredDirect - itemisedTotal) > 1 &&
        Math.abs(declaredDirect - expectedCompareTotal) > 1
      ) {
        costFlags.push({
          code: "COST_BREAKDOWN_DISCREPANCY",
          sourceId: source.id,
          message: `${rule.label} declared total direct costs of KSh ${declaredDirect.toLocaleString()}, which differs from calculated business costs (KSh ${expectedCompareTotal.toLocaleString()}). Manual reconciliation required.`
        });
      }
    }

    return {
      itemisedExpenses,
      costs,
      costOfGoodsSoldKsh,
      stockPurchasesKsh,
      otherOperatingCostsKsh,
      openingStockKsh,
      closingStockKsh,
      hasInventory: hasStockPurchases || hasInventoryBalances,
      inventoryReviewRequired,
      inventoryUnresolvedReason,
      costFlags
    };
  }

  if (source.directCostsKsh !== undefined && source.directCostsKsh !== null) {
    costs = Number(source.directCostsKsh || 0);
    otherOperatingCostsKsh = costs;
    itemisedExpenses = [{
      id: `exp-legacy-${source.id}`,
      category: "OTHER_OPERATING",
      categoryLabel: OPERATING_EXPENSE_CATEGORIES.OTHER_OPERATING.label,
      amountKsh: costs,
      isAllowablePrototype: true,
      description: "Reported direct operating costs (member-declared and unverified)"
    }];
  }

  return {
    itemisedExpenses,
    costs,
    costOfGoodsSoldKsh,
    stockPurchasesKsh,
    otherOperatingCostsKsh,
    openingStockKsh,
    closingStockKsh,
    hasInventory: false,
    inventoryReviewRequired,
    inventoryUnresolvedReason,
    costFlags
  };
}

function calculateBusinessExpenseTotals(source, itemisedExpenses) {
  const stockPurchasesKsh = itemisedExpenses
    .filter(exp => exp.category === "STOCK_PURCHASES")
    .reduce((sum, exp) => sum + exp.amountKsh, 0);

  const otherOperatingCostsKsh = itemisedExpenses
    .filter(exp => exp.category !== "STOCK_PURCHASES")
    .filter(exp => exp.isAllowablePrototype)
    .reduce((sum, exp) => sum + exp.amountKsh, 0);

  const openingStockKsh = readAmount(source.openingStockKsh);
  const closingStockKsh = readAmount(source.closingStockKsh);

  if (
    stockPurchasesKsh === 0 &&
    openingStockKsh === null &&
    closingStockKsh === null
  ) {
    return {
      isResolved: true,
      stockPurchasesKsh: 0,
      costOfGoodsSoldKsh: 0,
      otherOperatingCostsKsh,
      totalCostsKsh: otherOperatingCostsKsh,
      openingStockKsh,
      closingStockKsh
    };
  }

  // Inventory balances must be complete.
  if (openingStockKsh === null || closingStockKsh === null) {
    return {
      isResolved: false,
      stockPurchasesKsh,
      costOfGoodsSoldKsh: null,
      otherOperatingCostsKsh,
      totalCostsKsh: otherOperatingCostsKsh,
      openingStockKsh,
      closingStockKsh,
      unresolvedReason: "MISSING_INVENTORY_VALUES"
    };
  }

  const costOfGoodsSoldKsh =
    openingStockKsh + stockPurchasesKsh - closingStockKsh;

  if (costOfGoodsSoldKsh < 0) {
    return {
      isResolved: false,
      stockPurchasesKsh,
      costOfGoodsSoldKsh: null,
      otherOperatingCostsKsh,
      totalCostsKsh: otherOperatingCostsKsh,
      openingStockKsh,
      closingStockKsh,
      unresolvedReason: "CLOSING_STOCK_EXCEEDS_AVAILABLE"
    };
  }

  return {
    isResolved: true,
    stockPurchasesKsh,
    costOfGoodsSoldKsh,
    otherOperatingCostsKsh,
    totalCostsKsh: costOfGoodsSoldKsh + otherOperatingCostsKsh,
    openingStockKsh,
    closingStockKsh
  };
}

/**
 * Resolves active/inactive state of income sources based on zero-earned-income declaration.
 * Pure helper function ensuring calculation, UI, review and audit snapshots share
 * identical resolved state.
 */
export function resolveEffectiveIncomeSources(incomeSources = [], hasNoEarnedIncome = false) {
  if (!Array.isArray(incomeSources)) return [];
  return incomeSources.map((source) => {
    const rule = INCOME_SOURCE_RULES[source.sourceType] || INCOME_SOURCE_RULES.OTHER_EARNED;
    const isEarned = (rule?.bucket ?? "EARNED") === "EARNED";
    if (hasNoEarnedIncome && isEarned) {
      return {
        ...source,
        isActive: false,
        inactiveReason: "ZERO_EARNED_INCOME_DECLARED",
      };
    }
    return {
      ...source,
      isActive: true,
      inactiveReason: null,
    };
  });
}

/**
 * Validates the full array of income sources, including:
 * - Common assessment reference periods
 * - Date ranges and manual duration contradiction checks
 * - Itemised operating expenses and inventory constraints
 * - Duplicate relationships via `includedInSourceId` and `overlapAmountKsh`
 * - Non-circular references
 */
export function validateIncomeSources(sources, commonAssessmentPeriod = null, options = {}) {
  const errors = [];

  if (!Array.isArray(sources) || sources.length === 0) {
    return {
      isValid: false,
      errors: ["At least one income or financial-flow source is required."],
    };
  }

  const allMarkedInactive = sources.every((s) => s && s.isActive === false);
  const hasExplicitZeroDeclaration =
    options?.hasNoEarnedIncome === true ||
    sources.some((s) => s && s.inactiveReason === "ZERO_EARNED_INCOME_DECLARED");
  if (allMarkedInactive && !hasExplicitZeroDeclaration) {
    errors.push(
      "All income sources are marked inactive without an explicit zero-earned-income declaration."
    );
  }

  if (commonAssessmentPeriod) {
    if (commonAssessmentPeriod.startDate && commonAssessmentPeriod.endDate) {
      const s = parseDateOnly(commonAssessmentPeriod.startDate);
      const e = parseDateOnly(commonAssessmentPeriod.endDate);
      if (!s || !e) {
        errors.push("Assessment reference period dates are invalid.");
      } else if (s > e) {
        errors.push("Assessment reference period start date cannot be after end date.");
      }
    }
  }

  const seenIds = new Set();
  const sourceMap = new Map();

  sources.forEach((source, index) => {
    const prefix = `Source ${index + 1}`;

    if (!source || typeof source !== "object") {
      errors.push(`${prefix}: Invalid source record.`);
      return;
    }

    const id = String(source.id ?? "").trim();

    if (!id) {
      errors.push(`${prefix}: A source identifier is required.`);
    } else if (seenIds.has(id)) {
      errors.push(`${prefix}: Duplicate source identifier '${id}'.`);
    } else {
      seenIds.add(id);
      sourceMap.set(id, source);
    }

    const rule = INCOME_SOURCE_RULES[source.sourceType];

    if (!rule) {
      errors.push(`${prefix}: Select a valid income source type.`);
      return;
    }

    // Observation period calculation: dates take precedence when present
    const periodDetails = resolveSourceObservationPeriodDetails(source);
    if (periodDetails.dateError) {
      errors.push(`${prefix}: ${periodDetails.dateError}`);
    } else if (periodDetails.contradictionError) {
      errors.push(`${prefix}: ${periodDetails.contradictionError}`);
    }
    const months = periodDetails.months;

    const allowMissingDatesProvisional =
      options?.requireObservationDates === true &&
      periodDetails.datesMissing &&
      !periodDetails.dateError &&
      !periodDetails.contradictionError;

    if (months === null && !allowMissingDatesProvisional) {
      errors.push(
        `${prefix}: Observation period must be between 1 and 12 months (or longer with documented dates), or valid start/end dates must be provided.`
      );
    }

    const received = readAmount(source.amountReceivedKsh);

    if (received === null) {
      errors.push(
        `${prefix}: Amount received must be a valid non-negative KSh amount.`
      );
    }

    // Itemised expenses validation
    if (Array.isArray(source.expenses) && source.expenses.length > 0) {
      if (!rule.costsAllowed) {
        errors.push(`${prefix}: Operating costs are not permitted for ${rule.label}.`);
      } else {
        const seenExpenseIds = new Set();
        source.expenses.forEach((exp, expIdx) => {
          const expPrefix = `${prefix} Expense ${expIdx + 1}`;
          if (!exp || typeof exp !== "object") {
            errors.push(`${expPrefix}: Invalid expense record.`);
            return;
          }
          const expId = exp.id !== undefined && exp.id !== null ? String(exp.id).trim() : "";
          if (expId) {
            if (seenExpenseIds.has(expId)) {
              errors.push(`${expPrefix}: Duplicate expense identifier '${expId}'.`);
            } else {
              seenExpenseIds.add(expId);
            }
          }
          if (!OPERATING_EXPENSE_CATEGORIES[exp.category]) {
            errors.push(`${expPrefix}: Invalid expense category '${exp.category}'.`);
          }
          const amt = readAmount(exp.amountKsh);
          if (amt === null) {
            errors.push(`${expPrefix}: Expense amount must be a valid non-negative KSh amount.`);
          }
        });
      }
    } else {
      // Legacy single direct-cost field backward compatibility
      const directCosts = source.directCostsKsh === undefined || source.directCostsKsh === null
        ? 0
        : readAmount(source.directCostsKsh);

      if (directCosts === null) {
        errors.push(`${prefix}: Reported costs must be a valid non-negative KSh amount.`);
      } else if (!rule.costsAllowed && directCosts > 0) {
        errors.push(`${prefix}: This source type does not accept operating costs in this prototype.`);
      }
    }

    // Inventory validation
    const hasOpeningStock = source.openingStockKsh !== undefined && source.openingStockKsh !== null && String(source.openingStockKsh).trim() !== "";
    const hasClosingStock = source.closingStockKsh !== undefined && source.closingStockKsh !== null && String(source.closingStockKsh).trim() !== "";

    if (hasOpeningStock && readAmount(source.openingStockKsh) === null) {
      errors.push(`${prefix}: Opening stock must be a valid non-negative KSh amount.`);
    }
    if (hasClosingStock && readAmount(source.closingStockKsh) === null) {
      errors.push(`${prefix}: Closing stock must be a valid non-negative KSh amount.`);
    }

    if (hasOpeningStock && hasClosingStock) {
      const openAmt = readAmount(source.openingStockKsh);
      const closeAmt = readAmount(source.closingStockKsh);
      const stockPurchasesAmt = Array.isArray(source.expenses)
        ? source.expenses.filter(e => e.category === "STOCK_PURCHASES").reduce((s, e) => s + (Number(e.amountKsh) || 0), 0)
        : 0;
      if (openAmt !== null && closeAmt !== null && closeAmt > openAmt + stockPurchasesAmt) {
        errors.push(`${prefix}: Closing stock (KSh ${closeAmt.toLocaleString()}) cannot exceed opening stock plus purchases (KSh ${(openAmt + stockPurchasesAmt).toLocaleString()}).`);
      }
    }

    // Duplicate relationship validation (`includedInSourceId`)
    if (source.includedInSourceId) {
      const parentId = String(source.includedInSourceId).trim();
      if (parentId === id) {
        errors.push(`${prefix}: Self-reference error: Source cannot refer to itself as parent.`);
      }
      if (source.overlapAmountKsh !== undefined && source.overlapAmountKsh !== null && String(source.overlapAmountKsh).trim() !== "") {
        const overlapAmt = readAmount(source.overlapAmountKsh);
        if (overlapAmt === null) {
          errors.push(`${prefix}: Overlap amount must be a valid non-negative KSh amount.`);
        } else if (received !== null && overlapAmt > received) {
          errors.push(`${prefix}: Declared overlap amount (KSh ${overlapAmt.toLocaleString()}) cannot exceed total received amount (KSh ${received.toLocaleString()}).`);
        }
      }
    } else {
      if (source.alreadyIncludedElsewhere === true && !source.includedInSourceId) {
        errors.push(`${prefix}: Source is marked as included elsewhere but does not specify a parent source ID.`);
      }
      if (source.overlapAmountKsh !== undefined && source.overlapAmountKsh !== null && String(source.overlapAmountKsh).trim() !== "") {
        errors.push(`${prefix}: An overlap amount was declared but no parent source ID was specified.`);
      }
    }
  });

  // Second pass: validate parent exists and detect circular references
  for (const [id, source] of sourceMap.entries()) {
    if (source.includedInSourceId) {
      const parentId = String(source.includedInSourceId).trim();
      if (!sourceMap.has(parentId)) {
        errors.push(`Source '${id}' references parent source '${parentId}' which does not exist in this assessment.`);
      } else {
        // Detect circular references
        const visited = new Set([id]);
        let curr = parentId;
        while (curr && sourceMap.has(curr)) {
          if (visited.has(curr)) {
            errors.push(`Circular duplicate relationship detected: Source '${id}' refers back to itself via '${curr}'.`);
            break;
          }
          visited.add(curr);
          curr = sourceMap.get(curr).includedInSourceId ? String(sourceMap.get(curr).includedInSourceId).trim() : null;
        }
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Calculates household income across all reported sources.
 * Enforces period alignment, duplicate deduction safeguards, expense itemisation,
 * stock accounting (COGS), and reimbursement reconciliation.
 */
export function calculateHouseholdIncome(sources, commonAssessmentPeriod = DEFAULT_COMMON_ASSESSMENT_PERIOD, options = {}) {
  const validation = validateIncomeSources(sources, commonAssessmentPeriod, options);

  if (!validation.isValid) {
    return {
      isValid: false,
      canPopulatePrototypeEarnedIncomeBase: false,
      calculationStatus: "VALIDATION_FAILED",
      errors: validation.errors,
      lines: [],
      reviewFlags: [],
      duplicateRelationships: [],
      monthlyEarnedNetKsh: null,
      reviewOnlyMonthlyEarnedNetKsh: null,
      annualisedEarnedNetKsh: null,
      reviewOnlyAnnualisedEarnedNetKsh: null,
      monthlyPolicyReviewResourcesKsh: null,
      monthlyNonEarnedFlowsKsh: null,
      monthlyFiduciaryFlowsKsh: null,
      monthlyAmbiguousFlowsKsh: null,
      requiresManualReview: false,
      requiresPolicyDecision: false,
      hasAmbiguousFlows: false,
      hasUnverifiedDuplicateOverlaps: false,
      flowClassificationBoundaryNote: FLOW_CLASSIFICATION_BOUNDARY_NOTE,
      calculationVersion: CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION,
    };
  }

  // F-01: Zero-income declaration must NEVER silently override a populated earned-income ledger.
  const zeroConsistency = evaluateZeroIncomeConsistency(
    sources,
    options?.hasNoEarnedIncome === true
  );
  if (zeroConsistency.hasConflict) {
    return {
      isValid: true,
      calculationStatus: "BLOCKED_ZERO_INCOME_CONFLICT",
      canPopulatePrototypeEarnedIncomeBase: false,
      requiresManualReview: true,
      hasZeroIncomeConflict: true,
      zeroIncomeConsistency: zeroConsistency,
      hasUnverifiedDuplicateOverlaps: false,
      monthlyEarnedNetKsh: null,
      reviewOnlyMonthlyEarnedNetKsh: null,
      annualisedEarnedNetKsh: null,
      reviewOnlyAnnualisedEarnedNetKsh: null,
      monthlyPolicyReviewResourcesKsh: null,
      monthlyNonEarnedFlowsKsh: null,
      monthlyFiduciaryFlowsKsh: null,
      monthlyAmbiguousFlowsKsh: null,
      reviewFlags: [{
        code: "ZERO_INCOME_LEDGER_CONFLICT",
        category: REVIEW_TRIGGER_CATEGORY.MATHEMATICALLY_INVALID,
        isBlocking: true,
        conflictingSourceIds: zeroConsistency.conflictingSourceIds,
        conflictingGrossKsh: zeroConsistency.conflictingGrossKsh,
        message: zeroConsistency.message
      }],
      errors: [],
      lines: [],
      duplicateRelationships: [],
      observedMonths: null,
      expectedDurationMonths: commonAssessmentPeriod?.windowMonths ?? 12,
      commonAssessmentPeriod: commonAssessmentPeriod || DEFAULT_COMMON_ASSESSMENT_PERIOD,
      flowClassificationBoundaryNote: FLOW_CLASSIFICATION_BOUNDARY_NOTE,
      calculationVersion: CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION
    };
  }

  const periodAlignmentError = checkIncomePeriodAlignment(sources, commonAssessmentPeriod);

  if (periodAlignmentError) {
    return {
      isValid: true,
      calculationStatus: "BLOCKED_PERIOD_ALIGNMENT",
      canPopulatePrototypeEarnedIncomeBase: false,
      requiresManualReview: true,
      hasUnverifiedDuplicateOverlaps: false,
      monthlyEarnedNetKsh: null,
      reviewOnlyMonthlyEarnedNetKsh: null,
      annualisedEarnedNetKsh: null,
      reviewOnlyAnnualisedEarnedNetKsh: null,
      reviewFlags: [{
        code: "ASSESSMENT_PERIOD_MISMATCH",
        message: periodAlignmentError
      }],
      errors: [],
      lines: [],
      duplicateRelationships: [],
      calculationVersion: CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION
    };
  }

  let monthlyEarnedTotal = 0;
  let annualisedFromUnroundedTotal = 0;
  let hasIncompleteAnnualCoverage = false;
  let monthlyPolicyReviewTotal = 0;
  let monthlyNonEarnedTotal = 0;
  let monthlyFiduciaryTotal = 0;
  let monthlyAmbiguousFlowsTotal = 0;

  let requiresManualReview = false;
  let requiresPolicyDecision = false;
  let hasUnverifiedDuplicateOverlaps = false;
  let hasAmbiguousFlows = false;
  let hasUnresolvedReimbursements = false;

  // Separate opt-in demonstration fixtures only (never read from member-submitted source objects).
  const demonstrationFlowDecisions =
    options?.allowDemonstrationDecisions === true &&
    options?.demonstrationFlowDecisions &&
    typeof options.demonstrationFlowDecisions === "object" &&
    !Array.isArray(options.demonstrationFlowDecisions)
      ? options.demonstrationFlowDecisions
      : null;

  const reviewFlags = [];
  const duplicateRelationships = [];

  // Index sources for parent lookup
  const sourceMap = new Map();
  sources.forEach(s => sourceMap.set(String(s.id).trim(), s));

  // Collect reported business expenses to reconcile against any claimed reimbursements
  let totalDeductedBusinessExpenses = 0;
  let totalReportedReimbursements = 0;

  const lines = sources.map((source) => {
    const rule = INCOME_SOURCE_RULES[source.sourceType];

    const periodDetails = resolveSourceObservationPeriodDetails(source);
    let months = periodDetails.months;
    if (months === null && source.monthsObserved) {
      months = Number(source.monthsObserved);
    }
    const effectiveMonthsForMath = months && months > 0 ? months : 12;
    const isDatesMissing = periodDetails.datesMissing === true;

    const received = Number(source.amountReceivedKsh || 0);

    // Calculate total expenses from itemised ledger or legacy field via shared helper
    const costDetails = evaluateSourceCostsAndInventory(source, rule);
    const {
      itemisedExpenses,
      costs,
      costOfGoodsSoldKsh,
      stockPurchasesKsh,
      otherOperatingCostsKsh,
      openingStockKsh,
      closingStockKsh,
      inventoryReviewRequired,
      costFlags
    } = costDetails;

    if (rule.costsAllowed) {
      if (costFlags.length > 0) {
        const hasBlockingCostFlag = costFlags.some((f) => f.isBlocking !== false);
        if (hasBlockingCostFlag) {
          requiresManualReview = true;
        }
        reviewFlags.push(...costFlags);
      }
      if (source.isActive !== false) {
        totalDeductedBusinessExpenses += costs;
      }
    }

    // Inactive handling (e.g. zero-earned-income declared while retaining draft records)
    const isInactive = source.isActive === false;

    // A duplicate declaration is a claim, not an approved deduction.
    // Never allow member-supplied overlapReviewStatus, isVerified, reviewerName, or timestamps to approve a deduction.
    let isDeclaredDuplicate = false;
    let isDuplicate = false;
    let isPartialDuplicate = false;
    let parentSourceId = null;
    let duplicateOverlapAmountKsh = 0;
    let appliedOverlapAmountKsh = 0;
    let countedReceivedKsh = received;
    let duplicateReviewStatus = null;

    const hasDuplicateClaim =
      Boolean(source.includedInSourceId) || source.alreadyIncludedElsewhere === true;

    const overlapDecision = hasDuplicateClaim
      ? getDemonstrationOverlapDecision(source, options)
      : null;

    const parentName =
      source.includedInSourceId && sourceMap.has(String(source.includedInSourceId).trim())
        ? `${INCOME_SOURCE_RULES[sourceMap.get(String(source.includedInSourceId).trim()).sourceType]?.label || String(source.includedInSourceId).trim()} (ID: ${String(source.includedInSourceId).trim()})`
        : "another declared source";

    if (hasDuplicateClaim) {
      isDeclaredDuplicate = true;
      parentSourceId = source.includedInSourceId
        ? String(source.includedInSourceId).trim()
        : null;

      const hasDeclaredOverlap =
        source.overlapAmountKsh !== undefined &&
        source.overlapAmountKsh !== null &&
        String(source.overlapAmountKsh).trim() !== "";

      duplicateOverlapAmountKsh = hasDeclaredOverlap
        ? (readAmount(source.overlapAmountKsh) ?? 0)
        : received;

      const parentSource = parentSourceId ? sourceMap.get(parentSourceId) : null;
      const parentLabel = parentSource
        ? (INCOME_SOURCE_RULES[parentSource.sourceType]?.label || parentSource.sourceType)
        : parentSourceId;

      isPartialDuplicate = duplicateOverlapAmountKsh < received;
      isDuplicate = duplicateOverlapAmountKsh >= received;

      if (overlapDecision && !isInactive) {
        appliedOverlapAmountKsh = Math.min(duplicateOverlapAmountKsh, received);
        countedReceivedKsh = Math.max(0, received - appliedOverlapAmountKsh);
        duplicateReviewStatus = "DEMONSTRATION_APPROVED_NON_AUTHORITATIVE";

        duplicateRelationships.push({
          childSourceId: source.id,
          duplicateSourceId: source.id,
          duplicateSourceLabel: rule.label,
          parentSourceId,
          parentSourceLabel: parentLabel,
          claimedOverlapAmountKsh: roundKsh(duplicateOverlapAmountKsh),
          overlapAmountKsh: roundKsh(duplicateOverlapAmountKsh),
          appliedOverlapAmountKsh: roundKsh(appliedOverlapAmountKsh),
          isPartial: isPartialDuplicate,
          status: "DEMONSTRATION_APPROVED_NON_AUTHORITATIVE",
          authoritative: false,
          mode: "DEMONSTRATION_ONLY",
          reviewDecisionId: overlapDecision.decisionId || null,
          isApplied: true,
          treatment: `Synthetic demonstration overlap decision (${overlapDecision.decisionId || "DEMO"}) deducted KSh ${Math.round(appliedOverlapAmountKsh).toLocaleString()} (authoritative: false).`,
          reason: "Explicit opt-in demonstration overlap review — not an official SHA approval"
        });
      } else {
        hasUnverifiedDuplicateOverlaps = true;
        requiresManualReview = true;
        duplicateReviewStatus = "PENDING_HUMAN_REVIEW";

        // Never subtract an unverified overlap.
        appliedOverlapAmountKsh = 0;
        countedReceivedKsh = received;

        duplicateRelationships.push({
          childSourceId: source.id,
          duplicateSourceId: source.id,
          duplicateSourceLabel: rule.label,
          parentSourceId,
          parentSourceLabel: parentLabel,
          claimedOverlapAmountKsh: roundKsh(duplicateOverlapAmountKsh),
          overlapAmountKsh: roundKsh(duplicateOverlapAmountKsh),
          appliedOverlapAmountKsh: 0,
          isPartial: isPartialDuplicate,
          status: "PENDING_HUMAN_REVIEW",
          authoritative: false,
          isApplied: false,
          treatment: `Declared overlap of KSh ${Math.round(duplicateOverlapAmountKsh).toLocaleString()} is unverified and was NOT deducted (KSh 0 applied; full KSh ${Math.round(received).toLocaleString()} retained in review-only calculation pending human reconciliation).`,
          reason: "Member-declared overlap — unverified pending supporting evidence and independent review decision"
        });

        if (rule.bucket === "EARNED" && source.includedInSourceId) {
          reviewFlags.push({
            code: "UNVERIFIED_OVERLAP_CLAIM",
            sourceId: source.id,
            parentSourceId,
            claimedOverlapAmountKsh: roundKsh(duplicateOverlapAmountKsh),
            appliedOverlapAmountKsh: 0,
            message: `${rule.label}: the claim that this income is already counted elsewhere requires independent review.`
          });
        }

        reviewFlags.push({
          code: "DUPLICATE_OVERLAP_REQUIRES_REVIEW",
          sourceId: source.id,
          parentSourceId,
          claimedOverlapAmountKsh: roundKsh(duplicateOverlapAmountKsh),
          appliedOverlapAmountKsh: 0,
          message: `The declared overlap has not been deducted for ${rule.label} (ID: ${source.id}) against ${parentName}. Human reconciliation is required before classification.`
        });
      }
    }

    // Separate cost-evidence check: a member-entered costEvidenceRef is unverified text, not proof.
    const rawCostEvidenceRef =
      typeof source.costEvidenceRef === "string" && source.costEvidenceRef.trim() !== ""
        ? source.costEvidenceRef.trim()
        : null;
    const costRatio = countedReceivedKsh > 0 ? costs / countedReceivedKsh : 0;
    const hasReviewedCostEvidence = hasDemonstrationCostEvidenceApproval(source, options);
    const hasHighCostTrigger =
      !isInactive &&
      rule.bucket === "EARNED" &&
      countedReceivedKsh > 0 &&
      costRatio >= 0.9;
    const costEvidenceVerificationStatus = !hasHighCostTrigger
      ? (hasReviewedCostEvidence
          ? "DEMONSTRATION_APPROVED_NON_AUTHORITATIVE"
          : (rawCostEvidenceRef ? "MEMBER_REF_UNVERIFIED" : "NOT_REQUIRED"))
      : (hasReviewedCostEvidence
          ? "DEMONSTRATION_APPROVED_NON_AUTHORITATIVE"
          : (rawCostEvidenceRef ? "PENDING_EVIDENCE_REVIEW_REF_UNVERIFIED" : "PENDING_EVIDENCE_REVIEW"));

    if (hasHighCostTrigger && !hasReviewedCostEvidence) {
      requiresManualReview = true;
      reviewFlags.push({
        code: "HIGH_COST_RATIO_UNEVIDENCED",
        category: REVIEW_TRIGGER_CATEGORY.UNUSUAL_LEGITIMATE,
        isBlocking: false,
        isProvisionalTrigger: true,
        sourceId: source.id,
        costRatio: Math.round(costRatio * 1000) / 1000,
        memberCostEvidenceRefIgnored: rawCostEvidenceRef !== null,
        message: `${rule.label}: costs are 90% or more of receipts (${Math.round(costRatio * 100)}%). This experimental threshold flags unusually thin margins for supporting-record review — it is NOT a fraud finding. A provisional calculation is shown so legitimate low-margin businesses can proceed to review.`
      });
    }

    const reportedNet = countedReceivedKsh - costs;
    const monthlyReceived = countedReceivedKsh / effectiveMonthsForMath;
    const monthlyCosts = costs / effectiveMonthsForMath;
    const monthlyNet = reportedNet / effectiveMonthsForMath;

    let countedInEarnedIncome = false;

    if (isInactive) {
      // Inactive sources are preserved in ledger output but NOT counted
      countedInEarnedIncome = false;
    } else if (rule.bucket === "EARNED") {
      monthlyEarnedTotal += monthlyNet;
      annualisedFromUnroundedTotal += effectiveMonthsForMath === 12 ? reportedNet : (reportedNet / effectiveMonthsForMath) * 12;
      if (months !== 12 || isDatesMissing) {
        hasIncompleteAnnualCoverage = true;
      }
      countedInEarnedIncome = true;
    }

    let flowClassificationReviewRequired = false;
    let flowTreatment = null;
    const flowLookupId = String(source.id ?? source.sourceId ?? "").trim();
    const demonstrationDecision =
      demonstrationFlowDecisions &&
      flowLookupId &&
      Object.prototype.hasOwnProperty.call(demonstrationFlowDecisions, flowLookupId)
        ? demonstrationFlowDecisions[flowLookupId]
        : null;

    if (!isInactive) {
      if (source.sourceType === "GROUP_FUNDS") {
        flowTreatment = evaluateCustodialFlow(source, demonstrationDecision);
        if (flowTreatment.requiresFlowReview) {
          flowClassificationReviewRequired = true;
          monthlyAmbiguousFlowsTotal += monthlyReceived;
          requiresManualReview = true;
          hasAmbiguousFlows = true;

          reviewFlags.push({
            code: flowTreatment.reason,
            flowId: source.id,
            sourceId: source.id,
            status: "BLOCKED_MANUAL_REVIEW",
            memberClaimIgnored: flowTreatment.memberClaimIgnored === true,
            message:
              flowTreatment.reason === FLOW_GUARD_REASON.CUSTODIAL_UNCONFIRMED
                ? `${rule.label} (ID: ${source.id}) includes a member custodial verification claim that has not been confirmed by an independent review decision. This receipt is awaiting classification review before the assessment can be finalised.`
                : `${rule.label} (ID: ${source.id}) requires classification review before the assessment can be finalised. Selecting a group-funds category is a member declaration, not independent verification.`,
          });
        } else {
          monthlyFiduciaryTotal += monthlyReceived;
        }
      } else if (source.sourceType === "REIMBURSEMENT") {
        totalReportedReimbursements += received;
        flowTreatment = evaluateReimbursementFlow(source, demonstrationDecision);
        if (flowTreatment.requiresFlowReview) {
          flowClassificationReviewRequired = true;
          hasUnresolvedReimbursements = true;
          monthlyAmbiguousFlowsTotal += monthlyReceived;
          requiresManualReview = true;
          hasAmbiguousFlows = true;

          reviewFlags.push({
            code: flowTreatment.reason,
            flowId: source.id,
            sourceId: source.id,
            status: "BLOCKED_MANUAL_REVIEW",
            memberClaimIgnored: flowTreatment.memberClaimIgnored === true,
            requiresExpenseReconciliation: flowTreatment.requiresExpenseReconciliation === true,
            message:
              flowTreatment.reason === FLOW_GUARD_REASON.BUSINESS_REIMBURSEMENT
                ? `Reimbursement '${rule.label}' (ID: ${source.id}) is classified as a business expense reimbursement and requires expense reconciliation before final classification.`
                : flowTreatment.reason === FLOW_GUARD_REASON.REIMBURSEMENT_UNCONFIRMED
                  ? `Reimbursement '${rule.label}' (ID: ${source.id}) carries a member personal-reimbursement claim without an independent review decision. This receipt is awaiting classification review.`
                  : `Reimbursement '${rule.label}' (ID: ${source.id}) requires classification review before it can be excluded from the assessment.`,
          });
        } else {
          monthlyNonEarnedTotal += monthlyReceived;
        }
      } else if (rule.bucket === "PENDING_CLASSIFICATION") {
        flowClassificationReviewRequired = true;
        monthlyAmbiguousFlowsTotal += monthlyReceived;
        requiresManualReview = true;
        hasAmbiguousFlows = true;

        reviewFlags.push({
          code: "FLOW_CLASSIFICATION_REQUIRES_REVIEW",
          sourceId: source.id,
          message: `${rule.label} (ID: ${source.id}) has not been established as custodial, savings principal, loan, transfer, or earned income. An M-Pesa or bank description alone does not prove economic nature; manual review and SHA policy clarification are required before classification.`,
        });
      } else if (rule.bucket === "POLICY_REVIEW") {
        monthlyPolicyReviewTotal += monthlyReceived;
        requiresPolicyDecision = true;

        reviewFlags.push({
          code: "TRANSFER_TREATMENT_REQUIRES_POLICY",
          sourceId: source.id,
          message: `${rule.label} is displayed separately (${rule.classificationCode}). Its treatment in the final means-testing income definition requires an approved SHA policy rule.`,
        });
      } else if (rule.bucket === "NON_EARNED_FLOW") {
        monthlyNonEarnedTotal += monthlyReceived;
      } else if (rule.bucket === "FIDUCIARY_FLOW") {
        monthlyFiduciaryTotal += monthlyReceived;
      }
    }

    // Observation period safeguards (only for active sources)
    const requiresFullYear = source.sourceType === "AGRICULTURE" || source.isSeasonal === true;
    let periodStatus = "FULL_ANNUAL";

    if (!isInactive) {
      if (flowClassificationReviewRequired) {
        periodStatus = "FLOW_CLASSIFICATION_REQUIRED";
      } else if (inventoryReviewRequired) {
        periodStatus = "INVENTORY_RECONCILIATION_REQUIRED";
      } else if (isDatesMissing && rule.bucket === "EARNED" && options?.requireObservationDates === true) {
        requiresManualReview = true;
        periodStatus = "DATES_MISSING_PROVISIONAL";
        reviewFlags.push({
          code: "OBSERVATION_DATES_MISSING",
          category: REVIEW_TRIGGER_CATEGORY.INCOMPLETE_INFORMATION,
          isBlocking: false,
          isProvisionalTrigger: true,
          sourceId: source.id,
          message: `${rule.label} has no observation start/end dates supplied. The prototype will not invent a 12-month window; supply valid dates or treat any calculation as provisional.`
        });
      } else if (months > 12) {
        periodStatus = "BLOCKED_EXTENDED_OBSERVATION_PERIOD";
        reviewFlags.push({
          code: "EXTENDED_OBSERVATION_PERIOD",
          sourceId: source.id,
          message: `${rule.label} covers ${months} observed months (longer than standard 12-month window). Extended observation periods are blocked from automated annualisation; manual review required.`,
        });
      } else if (requiresFullYear && months < 12) {
        requiresManualReview = true;
        periodStatus = "SEASONAL_INCOMPLETE";
        reviewFlags.push({
          code: "SEASONAL_PERIOD_INCOMPLETE",
          sourceId: source.id,
          message: `${rule.label} has only ${months} observed months. Full 12-month coverage is required for seasonal activities to prevent peak harvest extrapolation.`,
        });
      } else if (!requiresFullYear && months < 3) {
        if (rule.bucket === "EARNED") {
          requiresManualReview = true;
          periodStatus = "LIMITED_OBSERVATION_PERIOD";
          reviewFlags.push({
            code: "LIMITED_OBSERVATION_PERIOD",
            sourceId: source.id,
            message: `${rule.label} has fewer than 3 observed months. This observation window cannot establish a reliable pattern and requires manual review.`,
          });
        } else {
          // Non-earned and fiduciary flows (loans, reimbursements, chama funds, transfers)
          // are non-earned flows excluded from earned income. Their observation period does
          // not block calculation of valid earned income.
          periodStatus = "SHORT_FLOW_RECORDED";
        }
      } else if (!requiresFullYear && months < 12) {
        if (rule.bucket === "EARNED") {
          periodStatus = "SHORT_WINDOW_PROVISIONAL";
          reviewFlags.push({
            code: "SHORT_WINDOW_PROVISIONAL",
            sourceId: source.id,
            message: `${rule.label} covers ${months} observed months. Monthly average is provisional and not an established annual pattern.`,
          });
        } else {
          periodStatus = "SHORT_FLOW_RECORDED";
        }
      }

      if (rule.bucket === "EARNED" && received > MAX_PLAUSIBLE_SOURCE_RECEIPTS_KSH) {
        requiresManualReview = true;
        reviewFlags.push({
          code: "IMPLAUSIBLE_INCOME_VALUE",
          sourceId: source.id,
          message: `${rule.label} reported receipts of KSh ${received.toLocaleString()}, exceeding the prototype plausibility threshold (KSh ${MAX_PLAUSIBLE_SOURCE_RECEIPTS_KSH.toLocaleString()}). Manual review required.`
        });
      }

      if (rule.bucket === "EARNED" && reportedNet < 0) {
        requiresManualReview = true;
        reviewFlags.push({
          code: "NEGATIVE_REPORTED_NET",
          sourceId: source.id,
          message: `${rule.label} has reported operating costs exceeding receipts (KSh ${reportedNet.toLocaleString()}). Manual review required.`,
        });
      }
    } else {
      periodStatus = "INACTIVE_RECORD";
    }

    const earnedBaseTreatment = isInactive
      ? "EXCLUDED_INACTIVE"
      : rule.bucket === "EARNED"
        ? (isDeclaredDuplicate ? "INCLUDED_PENDING_OVERLAP_REVIEW" : "INCLUDED_IN_EARNED_BASE")
        : flowTreatment
          ? flowTreatment.earnedBaseTreatment
          : flowClassificationReviewRequired
            ? "PENDING_CLASSIFICATION_REVIEW"
            : (rule.earnedBaseTreatment || "EXCLUDED_NON_EARNED");

    const treatmentExplanation = flowTreatment
      ? (flowTreatment.requiresFlowReview
          ? `Awaiting classification review (${flowTreatment.reason}): member-declared status cannot exclude receipts without an independent review decision.`
          : `Synthetic demonstration flow classification (${flowTreatment.reviewDecisionId}) — excluded from earned-income base for demonstration only (not an official SHA approval).`)
      : flowClassificationReviewRequired
        ? "Pending manual review: cannot automatically include or exclude until economic nature (custodial vs savings payout vs return vs earnings) is established."
        : (rule.treatmentDescription || rule.description);

    return {
      sourceId: source.id,
      sourceType: source.sourceType,
      label: rule.label,
      bucket: flowClassificationReviewRequired ? "PENDING_CLASSIFICATION" : rule.bucket,
      classificationCode:
        flowTreatment?.classificationCode ||
        (flowClassificationReviewRequired
          ? "AMBIGUOUS_FLOW"
          : (rule.classificationCode || source.sourceType)),
      economicNature: rule.economicNature || rule.description,
      earnedBaseTreatment,
      treatmentExplanation,
      entersEarnedIncomeBase: countedInEarnedIncome,
      requiresFlowReview: flowClassificationReviewRequired,
      flowReviewStatus: flowTreatment?.status ?? null,
      flowReviewReason: flowTreatment?.reason ?? null,
      memberClaimIgnored: flowTreatment?.memberClaimIgnored === true,
      reviewDecisionId: flowTreatment?.reviewDecisionId ?? null,
      demonstrationReviewerLabel: flowTreatment?.demonstrationReviewerLabel ?? null,
      authoritative: flowTreatment?.authoritative === true,
      decidedAt: flowTreatment?.decidedAt ?? null,
      reviewBasis: flowTreatment?.reviewBasis ?? null,
      flowDecisionWarning: flowTreatment?.warning ?? null,
      verificationProvenance:
        flowTreatment?.verificationProvenance ?? (source.provenance || "MEMBER_DECLARED_UNVERIFIED"),
      observationMonths: isDatesMissing && options?.requireObservationDates === true ? null : months,
      observationDatesMissing: isDatesMissing,
      observationStartDate: source.observationStartDate || null,
      observationEndDate: source.observationEndDate || null,
      periodStatus,

      totalReceivedKsh: roundKsh(received),
      totalReportedCostsKsh: roundKsh(costs),
      reportedNetKsh: roundKsh(reportedNet),
      itemisedExpenses,

      openingStockKsh,
      closingStockKsh,
      stockPurchasesKsh: roundKsh(stockPurchasesKsh),
      costOfGoodsSoldKsh: costOfGoodsSoldKsh !== null ? roundKsh(costOfGoodsSoldKsh) : null,
      otherOperatingCostsKsh: roundKsh(otherOperatingCostsKsh),

      overlapAmountKsh: duplicateOverlapAmountKsh > 0 ? roundKsh(duplicateOverlapAmountKsh) : null,
      claimedOverlapAmountKsh: duplicateOverlapAmountKsh > 0 ? roundKsh(duplicateOverlapAmountKsh) : null,
      appliedOverlapAmountKsh: roundKsh(appliedOverlapAmountKsh),
      countedReceivedKsh: roundKsh(countedReceivedKsh),

      costEvidenceRef: rawCostEvidenceRef,
      costEvidenceVerificationStatus,
      ...(() => {
        const memberSelectedEvidenceRoute =
          typeof source.evidenceRoute === "string" && source.evidenceRoute.trim() !== ""
            ? source.evidenceRoute.trim()
            : null;
        const legacyFallbackEvidenceRoute = rawCostEvidenceRef
          ? "MEMBER_REFERENCE_ONLY"
          : "ASSISTED_DECLARATION";
        return {
          evidenceRoute: memberSelectedEvidenceRoute || legacyFallbackEvidenceRoute,
          memberSelectedEvidenceRoute,
          evidenceRouteSource: memberSelectedEvidenceRoute
            ? "MEMBER_SELECTED"
            : "LEGACY_FALLBACK"
        };
      })(),

      averageMonthlyReceivedKsh: roundKsh(monthlyReceived),
      averageMonthlyCostsKsh: roundKsh(monthlyCosts),
      averageMonthlyNetKsh: roundKsh(monthlyNet),

      countedInEarnedIncome,
      isDeclaredDuplicate,
      isDuplicate,
      isPartialDuplicate,
      duplicateReviewStatus,
      includedInSourceId: parentSourceId,
      alreadyIncludedElsewhere: isDeclaredDuplicate,

      isActive: !isInactive,
      inactiveReason: isInactive ? (source.inactiveReason || "ZERO_EARNED_INCOME_DECLARED") : null,

      isSeasonal: source.isSeasonal === true,
      provenance: source.provenance || "MEMBER_DECLARED_UNVERIFIED",
    };
  });

  // Safeguard: Source-specific reimbursement double-counting check
  // Never trust a member-supplied isPersonalReimbursement or reimbursementCategory
  // flag as proof; only a validated non-earned personal demonstration decision clears this check.
  const reimbursementLines = lines.filter(l => l.sourceType === "REIMBURSEMENT" && l.isActive);
  const earnedLinesWithExpenses = lines.filter(l => l.isActive && l.bucket === "EARNED" && l.totalReportedCostsKsh > 0);

  if (reimbursementLines.length > 0 && earnedLinesWithExpenses.length > 0) {
    reimbursementLines.forEach(rLine => {
      if (
        rLine.flowReviewStatus === FLOW_GUARD_STATUS.DEMONSTRATION_ONLY &&
        rLine.earnedBaseTreatment === "EXCLUDE_DEMONSTRATION_PERSONAL_REIMBURSEMENT"
      ) {
        return; // Confirmed via explicit synthetic personal-reimbursement demonstration fixture
      }

      const rawSource = sourceMap.get(rLine.sourceId);
      const targetSourceId = rawSource?.targetSourceId || rawSource?.reimbursementTargetSourceId;

      if (targetSourceId) {
        const targetLine = lines.find(l => l.sourceId === String(targetSourceId).trim());
        if (targetLine && targetLine.totalReportedCostsKsh > 0) {
          hasUnresolvedReimbursements = true;
          rLine.periodStatus = "REIMBURSEMENT_RECONCILIATION_REQUIRED";
          reviewFlags.push({
            code: "REIMBURSEMENT_RECONCILIATION_REQUIRED",
            sourceId: rLine.sourceId,
            targetSourceId: targetSourceId,
            message: `Reimbursement '${rLine.label}' (ID: ${rLine.sourceId}) is linked to business source '${targetLine.label}' (ID: ${targetSourceId}) with deducted operating expenses of KSh ${targetLine.totalReportedCostsKsh.toLocaleString()}. Confirm whether any reimbursed expense was already deducted.`
          });
        } else {
          hasUnresolvedReimbursements = true;
          rLine.periodStatus = "REIMBURSEMENT_RECONCILIATION_REQUIRED";
          reviewFlags.push({
            code: "REIMBURSEMENT_RECONCILIATION_REQUIRED",
            sourceId: rLine.sourceId,
            targetSourceId: targetSourceId,
            message: `Reimbursement '${rLine.label}' (ID: ${rLine.sourceId}) coexists with deducted business operating expenses. Reconciliation is required before this assessment can proceed.`
          });
        }
      } else {
        // Target source is unspecified while business expenses exist
        hasUnresolvedReimbursements = true;
        rLine.periodStatus = "REIMBURSEMENT_RECONCILIATION_REQUIRED";
        reviewFlags.push({
          code: "REIMBURSEMENT_RECONCILIATION_REQUIRED",
          sourceId: rLine.sourceId,
          message: "Reported reimbursements coexist with deducted business operating expenses, but no confirmed personal-reimbursement review or target expense reconciliation exists. Manual reconciliation is required."
        });
      }
    });
  }

  if (hasUnresolvedReimbursements) {
    requiresManualReview = true;
  }

  const hasExtendedPeriod = lines.some(
    line => line.periodStatus === "BLOCKED_EXTENDED_OBSERVATION_PERIOD" || line.periodStatus === "EXTENDED_PERIOD"
  );

  const hasProvisionalShortWindowSources = lines.some(
    line => line.periodStatus === "SHORT_WINDOW_PROVISIONAL"
  );

  const hasInventoryReview = lines.some(
    line => line.periodStatus === "INVENTORY_RECONCILIATION_REQUIRED"
  );

  const canPopulatePrototypeEarnedIncomeBase =
    !requiresManualReview &&
    !hasProvisionalShortWindowSources &&
    !hasInventoryReview &&
    !hasUnresolvedReimbursements &&
    !hasExtendedPeriod &&
    !requiresPolicyDecision &&
    !hasUnverifiedDuplicateOverlaps &&
    !hasAmbiguousFlows;

  const reviewOnlyMonthlyEarnedNetKsh = roundKsh(monthlyEarnedTotal);
  const reviewOnlyAnnualisedEarnedNetKsh = roundKsh(annualisedFromUnroundedTotal);

  const monthlyEarnedNetKsh = canPopulatePrototypeEarnedIncomeBase
    ? reviewOnlyMonthlyEarnedNetKsh
    : null;

  const hasOnlyExplicitZeroEarned =
    lines.some(line => line.inactiveReason === "ZERO_EARNED_INCOME_DECLARED") &&
    lines.every(line => line.bucket !== "EARNED" || !line.isActive);

  const normalizedReviewFlags = reviewFlags.map((flag) => ({
    ...flag,
    category: flag.category || classifyReviewTriggerCategory(flag.code)
  }));
  const hasHighCostProvisionalOnly =
    normalizedReviewFlags.some((f) => f.code === "HIGH_COST_RATIO_UNEVIDENCED") &&
    !hasExtendedPeriod &&
    !hasInventoryReview &&
    !hasUnresolvedReimbursements &&
    !hasUnverifiedDuplicateOverlaps &&
    !hasAmbiguousFlows &&
    !hasProvisionalShortWindowSources &&
    normalizedReviewFlags.every(
      (f) =>
        f.code === "HIGH_COST_RATIO_UNEVIDENCED" ||
        f.code === "DUPLICATE_EXPENSE_ENTRY"
    );

  const hasMissingDatesOnly =
    normalizedReviewFlags.some((f) => f.code === "OBSERVATION_DATES_MISSING") &&
    !hasExtendedPeriod &&
    !hasInventoryReview &&
    !hasUnresolvedReimbursements &&
    !hasUnverifiedDuplicateOverlaps &&
    !hasAmbiguousFlows &&
    !hasProvisionalShortWindowSources &&
    normalizedReviewFlags.every(
      (f) =>
        f.code === "OBSERVATION_DATES_MISSING" ||
        (f.code === "DUPLICATE_EXPENSE_ENTRY" && !f.isBlocking)
    );

  let calculationStatus = hasOnlyExplicitZeroEarned ? "CALCULATED_EXPLICIT_ZERO_EARNED" : "CALCULATED_STANDARD";

  if (hasExtendedPeriod) {
    calculationStatus = "BLOCKED_EXTENDED_OBSERVATION_PERIOD";
  } else if (hasMissingDatesOnly) {
    calculationStatus = "PROVISIONAL_DATES_MISSING";
  } else if (requiresManualReview || hasInventoryReview || hasUnresolvedReimbursements) {
    calculationStatus = "BLOCKED_MANUAL_REVIEW";
  } else if (hasProvisionalShortWindowSources) {
    calculationStatus = "BLOCKED_SHORT_WINDOW_REVIEW";
  } else if (requiresPolicyDecision) {
    calculationStatus = "PROVISIONAL_PENDING_POLICY";
  }

  const isProvisionalReviewEligible =
    hasHighCostProvisionalOnly &&
    Number.isFinite(reviewOnlyAnnualisedEarnedNetKsh) &&
    reviewOnlyAnnualisedEarnedNetKsh >= 0;
  const provisionalAnnualAtRate = isProvisionalReviewEligible
    ? Math.round(reviewOnlyAnnualisedEarnedNetKsh * 0.0275 * 100) / 100
    : null;
  const provisionalAnnualContribution = isProvisionalReviewEligible
    ? Math.max(3600, provisionalAnnualAtRate)
    : null;
  const provisionalMonthlyContribution = isProvisionalReviewEligible
    ? Math.max(300, Math.round(provisionalAnnualContribution / 12))
    : null;

  const snapshot = JSON.parse(JSON.stringify(sources));
  const activeEarnedMonths = lines
    .filter((l) => l.isActive && l.bucket === "EARNED")
    .map((l) => l.observationMonths);
  const effectiveAssessmentPeriod = commonAssessmentPeriod || DEFAULT_COMMON_ASSESSMENT_PERIOD;

  return {
    isValid: true,
    calculationVersion: CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION,
    timestamp: new Date().toISOString(),
    assessmentStartedAt: effectiveAssessmentPeriod.assessmentStartedAt || new Date().toISOString(),
    expectedDurationMonths: effectiveAssessmentPeriod.windowMonths ?? 12,
    observedMonths: activeEarnedMonths.length === 1
      ? activeEarnedMonths[0]
      : activeEarnedMonths.length > 1
        ? (activeEarnedMonths.some((m) => m === null) ? null : Math.min(...activeEarnedMonths))
        : 0,
    isAnnualised: hasIncompleteAnnualCoverage,
    isProvisional: isProvisionalReviewEligible || hasMissingDatesOnly,
    isProvisionalHighCostReview: hasHighCostProvisionalOnly,
    provisionalStatus: hasHighCostProvisionalOnly
      ? "PROVISIONAL_HIGH_COST_REVIEW"
      : hasMissingDatesOnly
        ? "PROVISIONAL_DATES_MISSING"
        : null,
    provisionalMonthlyContribution,
    provisionalAnnualContribution,
    hasDuplicateExpenseWarnings: normalizedReviewFlags.some((f) => f.code === "DUPLICATE_EXPENSE_ENTRY"),
    hasZeroIncomeConflict: false,
    zeroIncomeConsistency: zeroConsistency,

    calculationStatus,
    canPopulatePrototypeEarnedIncomeBase,

    commonAssessmentPeriod: commonAssessmentPeriod || DEFAULT_COMMON_ASSESSMENT_PERIOD,

    lines,
    duplicateRelationships,
    reproducibleInputSnapshot: snapshot,

    monthlyEarnedNetKsh,
    reviewOnlyMonthlyEarnedNetKsh,

    annualisedEarnedNetKsh:
      monthlyEarnedNetKsh === null
        ? null
        : reviewOnlyAnnualisedEarnedNetKsh,

    reviewOnlyAnnualisedEarnedNetKsh,

    monthlyPolicyReviewResourcesKsh: roundKsh(monthlyPolicyReviewTotal),
    monthlyNonEarnedFlowsKsh: roundKsh(monthlyNonEarnedTotal),
    monthlyFiduciaryFlowsKsh: roundKsh(monthlyFiduciaryTotal),
    monthlyAmbiguousFlowsKsh: roundKsh(monthlyAmbiguousFlowsTotal),

    requiresManualReview,
    requiresPolicyDecision,
    policyDecisionSummary: requiresPolicyDecision
      ? "Transfers and social assistance require approved SHA policy rules regarding means-testing inclusion or exclusion (including remittances and investment returns)."
      : null,

    reviewFlags: normalizedReviewFlags,

    hasExtendedPeriod,
    hasProvisionalShortWindowSources,
    hasInventoryReview,
    hasUnresolvedReimbursements,
    hasUnverifiedDuplicateOverlaps,
    hasAmbiguousFlows,
    flowClassificationBoundaryNote: FLOW_CLASSIFICATION_BOUNDARY_NOTE,

    annualisationReliability: !canPopulatePrototypeEarnedIncomeBase
      ? "NOT_APPROVED_FOR_CLASSIFICATION"
      : "STANDARD_ANNUAL_ESTIMATE",

    allowableCostsPolicyNotice: "Reported operating cost deductions represent research prototype assumptions for informal-sector net earnings. Formal deduction categories, caps, and verification guidelines require statutory approval by SHA and MoH.",
    reimbursementReconciliationNotice: hasUnresolvedReimbursements
      ? "Reimbursements detected alongside deducted operating expenses. Assessment blocked pending reconciliation to prevent double recovery."
      : (totalReportedReimbursements > 0 ? "Reimbursements reported with no deducted operating expenses." : "No reimbursements reported."),

    calculationScope: "PROTOTYPE_EARNED_INCOME_SUBTOTAL_ONLY",

    disclaimer:
      "This calculation estimates a reported net earned-income subtotal under prototype rules. It is not an official SHA means-testing determination or government subsidy approval. Other household resources, allowable deductions and transfer treatment require formal SHA policy and legal evaluation.",
  };
}

/**
 * Creates an authoritative, valid explicit zero-earned-income assessment state.
 * Used when a household explicitly declares having no earned income from active livelihoods.
 */
export function createZeroEarnedIncomeAssessment(commonAssessmentPeriod = null) {
  const effectivePeriod = commonAssessmentPeriod || DEFAULT_COMMON_ASSESSMENT_PERIOD;
  return {
    isValid: true,
    calculationVersion: CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION,
    timestamp: new Date().toISOString(),
    assessmentStartedAt: effectivePeriod.assessmentStartedAt || new Date().toISOString(),
    expectedDurationMonths: effectivePeriod.windowMonths ?? 12,
    observedMonths: effectivePeriod.startDate && effectivePeriod.endDate ? (effectivePeriod.windowMonths ?? 12) : null,
    isAnnualised: false,
    calculationStatus: "CALCULATED_EXPLICIT_ZERO_EARNED",
    canPopulatePrototypeEarnedIncomeBase: true,
    hasDeclaredNoEarnedIncome: true,
    commonAssessmentPeriod: commonAssessmentPeriod || DEFAULT_COMMON_ASSESSMENT_PERIOD,
    lines: [],
    duplicateRelationships: [],
    reproducibleInputSnapshot: [],
    monthlyEarnedNetKsh: 0,
    reviewOnlyMonthlyEarnedNetKsh: 0,
    annualisedEarnedNetKsh: 0,
    reviewOnlyAnnualisedEarnedNetKsh: 0,
    monthlyPolicyReviewResourcesKsh: 0,
    monthlyNonEarnedFlowsKsh: 0,
    monthlyFiduciaryFlowsKsh: 0,
    requiresManualReview: false,
    requiresPolicyDecision: false,
    policyDecisionSummary: null,
    reviewFlags: [
      {
        code: "EXPLICIT_ZERO_EARNED_INCOME",
        message: "Household has explicitly declared no earned income from active livelihoods.",
      }
    ],
    hasExtendedPeriod: false,
    hasProvisionalShortWindowSources: false,
    hasInventoryReview: false,
    hasUnresolvedReimbursements: false,
    hasUnverifiedDuplicateOverlaps: false,
    annualisationReliability: "EXPLICIT_ZERO_ANNUAL_ESTIMATE",
    allowableCostsPolicyNotice: "Operating expense rules reflect research assumptions. Official deduction allowances require SHA approval.",
    reimbursementReconciliationNotice: "No reimbursements reported.",
    calculationScope: "PROTOTYPE_EARNED_INCOME_SUBTOTAL_ONLY",
    disclaimer: `Household explicitly declared zero earned income from active livelihoods. Under statutory rules (${STATUTORY_CITATIONS.nonSalariedFloor}), the minimum contribution rule of KSh 300/mo applies. This minimum contribution does not constitute a determination of indigence or an approval for financial assistance under ${STATUTORY_CITATIONS.financialAssistance}.`
  };
}

/**
 * Reproduces the exact household income calculation from a saved snapshot.
 */
export function reproduceHouseholdIncome(snapshot, commonAssessmentPeriod = null, options = {}) {
  if (snapshot && typeof snapshot === "object" && snapshot.hasDeclaredNoEarnedIncome === true) {
    return createZeroEarnedIncomeAssessment(commonAssessmentPeriod);
  }
  return calculateHouseholdIncome(snapshot, commonAssessmentPeriod, options);
}

/**
 * Computes an authoritative per-source preview derived directly from the same
 * eligibility, observation-window, COGS/inventory, operating-expense, and flow
 * classification rules used by calculateHouseholdIncome().
 *
 * Never resolves a numeric net figure when inputs are missing/invalid or when
 * inventory reconciliation is unresolved (missing or closing > available).
 */
export function calculateIncomeSourcePreview(
  source,
  allSources = [],
  commonAssessmentPeriod = DEFAULT_COMMON_ASSESSMENT_PERIOD,
  options = {}
) {
  const sourceId = source?.id ?? null;
  const rule = INCOME_SOURCE_RULES[source?.sourceType] || null;
  const isInactive = source?.isActive === false;
  const hasDeclaredOverlapClaim =
    Boolean(source?.includedInSourceId && String(source.includedInSourceId).trim()) ||
    source?.alreadyIncludedElsewhere === true;
  const snapshotLines = Array.isArray(options?.snapshot?.lines) ? options.snapshot.lines : [];
  const matchedLine = sourceId != null
    ? snapshotLines.find((line) => String(line.sourceId) === String(sourceId))
    : null;

  const periodDetails = resolveSourceObservationPeriodDetails(source);
  const months = matchedLine?.observationMonths ?? periodDetails.months;

  if (!rule) {
    return {
      sourceId,
      sourceType: source?.sourceType ?? null,
      label: source?.label || "Unknown source",
      bucket: "PENDING_CLASSIFICATION",
      effectiveBucket: "PENDING_CLASSIFICATION",
      isActive: !isInactive,
      entersEarnedIncomeBase: false,
      observationMonths: months,
      totalReceivedKsh: null,
      hasInventory: false,
      openingStockKsh: null,
      closingStockKsh: null,
      stockPurchasesKsh: 0,
      costOfGoodsSoldKsh: null,
      otherOperatingCostsKsh: null,
      totalReportedCostsKsh: null,
      reportedNetKsh: null,
      averageMonthlyReceivedKsh: null,
      averageMonthlyNetKsh: null,
      exactMonthlyNetKsh: null,
      isPreviewResolved: false,
      inventoryNeedsReview: false,
      hasMissingInventoryValues: false,
      hasInvalidClosingStock: false,
      inventoryUnresolvedReason: null,
      isDeclaredDuplicate: hasDeclaredOverlapClaim,
      hasNegativeNet: false,
      previewStatus: "AWAITING_INPUT",
      previewMessage: "Select a valid income or financial-flow category."
    };
  }

  const received = readAmount(source?.amountReceivedKsh);
  const costDetails = evaluateSourceCostsAndInventory(source, rule);
  const hasInvalidPeriod =
    Boolean(periodDetails.dateError) ||
    Boolean(periodDetails.contradictionError) ||
    months === null ||
    months < 1;

  // Validate expense items strictly matching validateIncomeSources()
  let hasInvalidCosts = false;
  if (Array.isArray(source?.expenses) && source.expenses.length > 0) {
    if (!rule.costsAllowed) {
      hasInvalidCosts = true;
    } else {
      hasInvalidCosts = source.expenses.some(
        (exp) =>
          !exp ||
          !OPERATING_EXPENSE_CATEGORIES[exp.category] ||
          readAmount(exp.amountKsh) === null
      );
    }
  } else if (
    source?.directCostsKsh !== undefined &&
    source?.directCostsKsh !== null &&
    String(source.directCostsKsh).trim() !== ""
  ) {
    const dc = readAmount(source.directCostsKsh);
    if (dc === null || (!rule.costsAllowed && dc > 0)) {
      hasInvalidCosts = true;
    }
  }

  const hasInvalidStockInput =
    (source?.openingStockKsh !== undefined &&
      source?.openingStockKsh !== null &&
      String(source.openingStockKsh).trim() !== "" &&
      readAmount(source.openingStockKsh) === null) ||
    (source?.closingStockKsh !== undefined &&
      source?.closingStockKsh !== null &&
      String(source.closingStockKsh).trim() !== "" &&
      readAmount(source.closingStockKsh) === null);

  const hasMissingInventoryValues =
    costDetails.inventoryUnresolvedReason === "MISSING_INVENTORY_VALUES" ||
    hasInvalidStockInput;
  const hasInvalidClosingStock =
    costDetails.inventoryUnresolvedReason === "CLOSING_STOCK_EXCEEDS_AVAILABLE";
  const inventoryNeedsReview =
    costDetails.inventoryReviewRequired === true ||
    hasMissingInventoryValues ||
    hasInvalidClosingStock;

  // Try obtaining the authoritative engine line from matched snapshot or an isolated single-source evaluation
  let authoritativeLine = matchedLine;
  if (!authoritativeLine && !hasInvalidPeriod && received !== null && !hasInvalidCosts && !hasInvalidClosingStock && !hasInvalidStockInput) {
    const sourceList = Array.isArray(allSources) ? allSources : [];
    const parentId = source?.includedInSourceId ? String(source.includedInSourceId).trim() : null;
    const parentSource = parentId
      ? sourceList.find((s) => String(s?.id || "").trim() === parentId && String(s?.id || "").trim() !== String(sourceId || "").trim())
      : null;
    const targetId = source?.targetSourceId || source?.reimbursementTargetSourceId;
    const targetSource = targetId
      ? sourceList.find((s) => String(s?.id || "").trim() === String(targetId).trim())
      : null;
    const evalSources = [source];
    if (parentSource) evalSources.push(parentSource);
    if (targetSource && !evalSources.includes(targetSource)) evalSources.push(targetSource);

    // Evaluate with commonAssessmentPeriod disabled on isolated preview ONLY if dates across siblings differ,
    // preserving exact source-level period/COGS/flow computation without failing on sibling mismatches.
    const isolatedSnapshot = calculateHouseholdIncome(
      evalSources,
      { ...(commonAssessmentPeriod || DEFAULT_COMMON_ASSESSMENT_PERIOD), enforceReferenceWindow: false },
      options
    );
    if (isolatedSnapshot?.isValid && Array.isArray(isolatedSnapshot.lines)) {
      authoritativeLine = isolatedSnapshot.lines.find((l) => String(l.sourceId) === String(sourceId)) || isolatedSnapshot.lines[0] || null;
    }
  }

  const effectiveMonths = authoritativeLine?.observationMonths ?? months;
  const totalReceivedKsh = authoritativeLine?.totalReceivedKsh ?? (received !== null ? roundKsh(received) : null);
  const averageMonthlyReceivedKsh =
    authoritativeLine?.averageMonthlyReceivedKsh ??
    (received !== null && effectiveMonths ? roundKsh(received / effectiveMonths) : null);

  if (isInactive) {
    return {
      sourceId,
      sourceType: source.sourceType,
      label: source.label || rule.label,
      bucket: rule.bucket,
      effectiveBucket: authoritativeLine?.bucket || rule.bucket,
      isActive: false,
      entersEarnedIncomeBase: false,
      observationMonths: effectiveMonths,
      totalReceivedKsh,
      hasInventory: costDetails.hasInventory,
      openingStockKsh: costDetails.openingStockKsh,
      closingStockKsh: costDetails.closingStockKsh,
      stockPurchasesKsh: roundKsh(costDetails.stockPurchasesKsh),
      costOfGoodsSoldKsh: null,
      otherOperatingCostsKsh: null,
      totalReportedCostsKsh: null,
      reportedNetKsh: null,
      averageMonthlyReceivedKsh,
      averageMonthlyNetKsh: null,
      exactMonthlyNetKsh: null,
      isPreviewResolved: false,
      inventoryNeedsReview: false,
      hasMissingInventoryValues: false,
      hasInvalidClosingStock: false,
      inventoryUnresolvedReason: null,
      isDeclaredDuplicate: false,
      hasNegativeNet: false,
      previewStatus: "EXCLUDED_INACTIVE",
      previewMessage: "Inactive (excluded because household declared zero earned income)."
    };
  }

  const isEarned = rule.bucket === "EARNED";
  if (!isEarned) {
    const flowBucket = authoritativeLine?.bucket || rule.bucket;
    return {
      sourceId,
      sourceType: source.sourceType,
      label: source.label || rule.label,
      bucket: rule.bucket,
      effectiveBucket: flowBucket,
      isActive: true,
      entersEarnedIncomeBase: false,
      observationMonths: effectiveMonths,
      totalReceivedKsh,
      hasInventory: false,
      openingStockKsh: null,
      closingStockKsh: null,
      stockPurchasesKsh: 0,
      costOfGoodsSoldKsh: null,
      otherOperatingCostsKsh: 0,
      totalReportedCostsKsh: 0,
      reportedNetKsh: null,
      averageMonthlyReceivedKsh,
      averageMonthlyNetKsh: null,
      exactMonthlyNetKsh: null,
      isPreviewResolved: received !== null && !hasInvalidPeriod,
      inventoryNeedsReview: false,
      hasMissingInventoryValues: false,
      hasInvalidClosingStock: false,
      inventoryUnresolvedReason: null,
      isDeclaredDuplicate: Boolean(authoritativeLine?.isDeclaredDuplicate || hasDeclaredOverlapClaim),
      hasNegativeNet: false,
      previewStatus: flowBucket,
      previewMessage:
        authoritativeLine?.treatmentExplanation ||
        rule.treatmentDescription ||
        "Non-earned or policy-review flow (excluded from earned-income base)."
    };
  }

  if (received === null || hasInvalidPeriod || hasInvalidCosts) {
    return {
      sourceId,
      sourceType: source.sourceType,
      label: source.label || rule.label,
      bucket: rule.bucket,
      effectiveBucket: rule.bucket,
      isActive: true,
      entersEarnedIncomeBase: true,
      observationMonths: effectiveMonths,
      totalReceivedKsh,
      hasInventory: costDetails.hasInventory,
      openingStockKsh: costDetails.openingStockKsh,
      closingStockKsh: costDetails.closingStockKsh,
      stockPurchasesKsh: roundKsh(costDetails.stockPurchasesKsh),
      costOfGoodsSoldKsh: inventoryNeedsReview ? null : (costDetails.costOfGoodsSoldKsh !== null ? roundKsh(costDetails.costOfGoodsSoldKsh) : null),
      otherOperatingCostsKsh: roundKsh(costDetails.otherOperatingCostsKsh),
      totalReportedCostsKsh: null,
      reportedNetKsh: null,
      averageMonthlyReceivedKsh,
      averageMonthlyNetKsh: null,
      exactMonthlyNetKsh: null,
      isPreviewResolved: false,
      inventoryNeedsReview,
      hasMissingInventoryValues,
      hasInvalidClosingStock,
      inventoryUnresolvedReason: costDetails.inventoryUnresolvedReason,
      isDeclaredDuplicate: Boolean(authoritativeLine?.isDeclaredDuplicate || hasDeclaredOverlapClaim),
      hasNegativeNet: false,
      previewStatus: "AWAITING_INPUT",
      previewMessage: periodDetails.contradictionError || periodDetails.dateError || "Enter valid gross receipts and observation dates to calculate net income."
    };
  }

  if (inventoryNeedsReview) {
    return {
      sourceId,
      sourceType: source.sourceType,
      label: source.label || rule.label,
      bucket: rule.bucket,
      effectiveBucket: authoritativeLine?.bucket || rule.bucket,
      isActive: true,
      entersEarnedIncomeBase: true,
      observationMonths: effectiveMonths,
      totalReceivedKsh,
      hasInventory: costDetails.hasInventory,
      openingStockKsh: costDetails.openingStockKsh,
      closingStockKsh: costDetails.closingStockKsh,
      stockPurchasesKsh: roundKsh(costDetails.stockPurchasesKsh),
      costOfGoodsSoldKsh: null,
      otherOperatingCostsKsh: roundKsh(costDetails.otherOperatingCostsKsh),
      totalReportedCostsKsh: null,
      reportedNetKsh: null,
      averageMonthlyReceivedKsh,
      averageMonthlyNetKsh: null,
      exactMonthlyNetKsh: null,
      isPreviewResolved: false,
      inventoryNeedsReview: true,
      hasMissingInventoryValues,
      hasInvalidClosingStock,
      inventoryUnresolvedReason: costDetails.inventoryUnresolvedReason,
      isDeclaredDuplicate: Boolean(authoritativeLine?.isDeclaredDuplicate || hasDeclaredOverlapClaim),
      hasNegativeNet: false,
      previewStatus: hasInvalidClosingStock ? "INVALID_INVENTORY" : "INCOMPLETE_INVENTORY",
      previewMessage: hasInvalidClosingStock
        ? "Closing stock cannot exceed opening stock plus purchases."
        : "Complete opening and closing stock values to calculate cost of goods sold and net income."
    };
  }

  const totalCosts = authoritativeLine?.totalReportedCostsKsh ?? roundKsh(costDetails.costs);
  const net = authoritativeLine?.reportedNetKsh ?? roundKsh(received - totalCosts);
  const exactMonthlyNet = (authoritativeLine ? authoritativeLine.countedReceivedKsh - authoritativeLine.totalReportedCostsKsh : received - totalCosts) / effectiveMonths;
  const averageMonthlyNetKsh = authoritativeLine?.averageMonthlyNetKsh ?? roundKsh(exactMonthlyNet);
  // Preserve source-declared overlap claims even when full-household and isolated evaluations cannot produce a line.
  const isDeclaredDuplicate = authoritativeLine?.isDeclaredDuplicate === true || hasDeclaredOverlapClaim;

  return {
    sourceId,
    sourceType: source.sourceType,
    label: source.label || rule.label,
    bucket: rule.bucket,
    effectiveBucket: authoritativeLine?.bucket || rule.bucket,
    isActive: true,
    entersEarnedIncomeBase: true,
    observationMonths: effectiveMonths,
    totalReceivedKsh,
    hasInventory: costDetails.hasInventory,
    openingStockKsh: authoritativeLine?.openingStockKsh ?? costDetails.openingStockKsh,
    closingStockKsh: authoritativeLine?.closingStockKsh ?? costDetails.closingStockKsh,
    stockPurchasesKsh: authoritativeLine?.stockPurchasesKsh ?? roundKsh(costDetails.stockPurchasesKsh),
    costOfGoodsSoldKsh: authoritativeLine?.costOfGoodsSoldKsh ?? (costDetails.costOfGoodsSoldKsh !== null ? roundKsh(costDetails.costOfGoodsSoldKsh) : 0),
    otherOperatingCostsKsh: authoritativeLine?.otherOperatingCostsKsh ?? roundKsh(costDetails.otherOperatingCostsKsh),
    totalReportedCostsKsh: totalCosts,
    reportedNetKsh: net,
    averageMonthlyReceivedKsh,
    averageMonthlyNetKsh,
    exactMonthlyNetKsh: exactMonthlyNet,
    isPreviewResolved: true,
    inventoryNeedsReview: false,
    hasMissingInventoryValues: false,
    hasInvalidClosingStock: false,
    inventoryUnresolvedReason: null,
    isDeclaredDuplicate,
    hasNegativeNet: net < 0,
    previewStatus: isDeclaredDuplicate ? "PENDING_OVERLAP_REVIEW" : "RESOLVED_EARNED",
    previewMessage: isDeclaredDuplicate
      ? "Declared overlap not deducted — human review required before final classification."
      : net < 0
        ? "Operating costs exceed reported receipts; manual review required."
        : "Calculated from authoritative household-income ledger rules."
  };
}

export function calculateIncomeSourcesPreviewMap(
  sources = [],
  commonAssessmentPeriod = DEFAULT_COMMON_ASSESSMENT_PERIOD,
  options = {}
) {
  const list = Array.isArray(sources) ? sources : [];
  const effectiveSnapshot =
    options?.snapshot ??
    (list.length > 0 ? calculateHouseholdIncome(list, commonAssessmentPeriod, options) : null);

  const map = new Map();
  list.forEach((source, index) => {
    const preview = calculateIncomeSourcePreview(source, list, commonAssessmentPeriod, {
      ...options,
      snapshot: effectiveSnapshot
    });
    const key = source?.id != null && String(source.id).trim() !== ""
      ? String(source.id)
      : `__idx_${index}`;
    map.set(key, preview);
  });
  return map;
}
