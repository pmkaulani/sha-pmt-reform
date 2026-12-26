/**
 * Recalculate Source Correction Helper
 *
 * Implements a real calculation recalculation when a user questions an earned-income
 * source line. Operates on a deep clone of the original assessment input, preserving
 * immutability of the original inputs, snapshots, and calculation results.
 *
 * Reuses the existing core functions:
 * - resolveEffectiveIncomeSources
 * - calculateHouseholdIncome
 * - calculateProposedModelVersions
 */

import {
  INCOME_SOURCE_RULES,
  OPERATING_EXPENSE_CATEGORIES,
  resolveEffectiveIncomeSources,
  calculateHouseholdIncome,
  DEFAULT_COMMON_ASSESSMENT_PERIOD
} from "../lib/household-income.js";

import {
  calculateProposedModelVersions
} from "../lib/model-versioning.js";
import { STATUTORY_CITATIONS } from "../lib/statutory-citations.js";
import {
  resolveAssessmentContribution,
  parseStrictFiniteNumber,
  formatNumericKsh
} from "../lib/contribution-calculation.js";

function cloneData(value) {
  return JSON.parse(JSON.stringify(value));
}

function generateLocalCorrectionReference() {
  const now = new Date();
  const datePart = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`;
  const suffix = globalThis.crypto?.randomUUID?.()
    ? globalThis.crypto.randomUUID().slice(0, 6).toUpperCase()
    : Math.random().toString(36).slice(2, 8).toUpperCase();
  return `LOCAL-CORR-${datePart}-${suffix}`;
}

function hasSourceValue(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  return true;
}

function hasProvidedCorrectionValue(value) {
  return value !== undefined && value !== null;
}

/**
 * Parses a strictly valid non-negative monetary amount from a finite number
 * or ordinary non-negative decimal string (optional surrounding whitespace).
 * Rejects booleans, arrays, objects, hex, scientific notation, signs, NaN,
 * Infinity, empty strings, whitespace-only strings, and negative values.
 */
export function parseStrictNonNegativeAmount(value, label = "amount") {
  if (typeof value === "number") {
    const parsed = parseStrictFiniteNumber(value);
    if (parsed === null || parsed < 0) {
      throw new Error(`Enter a valid non-negative KSh amount for ${label}.`);
    }
    return parsed === 0 ? 0 : parsed;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "" || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
      throw new Error(`Enter a valid non-negative KSh amount for ${label}.`);
    }
    const parsed = parseStrictFiniteNumber(trimmed);
    if (parsed === null || parsed < 0) {
      throw new Error(`Enter a valid non-negative KSh amount for ${label}.`);
    }
    return parsed === 0 ? 0 : parsed;
  }
  throw new Error(`Enter a valid non-negative KSh amount for ${label}.`);
}

/**
 * Inspects an income source to determine whether costs are represented by
 * structured inventory/itemised expenses or a legacy scalar total.
 */
export function inspectSourceCostStructure(source) {
  const expenses = Array.isArray(source?.expenses) ? source.expenses : [];
  const hasItemisedExpenses = expenses.length > 0;
  const hasOpeningStock = hasSourceValue(source?.openingStockKsh);
  const hasClosingStock = hasSourceValue(source?.closingStockKsh);
  const hasInventoryBalances = hasOpeningStock || hasClosingStock;
  const stockPurchaseRows = expenses.filter((e) => e?.category === "STOCK_PURCHASES");
  const operatingExpenseRows = expenses.filter((e) => e?.category !== "STOCK_PURCHASES");
  const hasStockPurchaseLines = stockPurchaseRows.length > 0;
  const hasMultipleStockPurchaseLines = stockPurchaseRows.length > 1;
  const hasInventoryStructure = hasInventoryBalances || hasStockPurchaseLines;
  const isStructuredCostSource =
    hasItemisedExpenses || hasInventoryBalances || hasStockPurchaseLines;

    return {
    hasItemisedExpenses,
    hasOpeningStock,
    hasClosingStock,
    hasInventoryBalances,
    hasStockPurchaseLines,
    hasMultipleStockPurchaseLines,
    hasInventoryStructure,
    isStructuredCostSource,
    stockPurchaseRows,
    operatingExpenseRows
  };
}

function tryParseNonNegative(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  try {
    return parseStrictNonNegativeAmount(raw, "value");
  } catch {
    return null;
  }
}

/**
 * Builds an immutable form draft from an original income source object.
 * Never mutates the source object and preserves all expense IDs and descriptions.
 */
export function buildCorrectionDraft(source, { suggestedGross = null } = {}) {
  const structure = inspectSourceCostStructure(source);
  const origGross =
    suggestedGross !== null && suggestedGross !== undefined
      ? String(suggestedGross)
      : source?.amountReceivedKsh !== undefined && source?.amountReceivedKsh !== null
        ? String(source.amountReceivedKsh)
        : "0";

  const openingStock = structure.hasOpeningStock ? String(source.openingStockKsh) : "";
  const closingStock = structure.hasClosingStock ? String(source.closingStockKsh) : "";
  const stockPurchases =
    !structure.hasMultipleStockPurchaseLines && structure.stockPurchaseRows.length === 1
      ? String(structure.stockPurchaseRows[0].amountKsh ?? 0)
      : structure.hasInventoryBalances && structure.stockPurchaseRows.length === 0
        ? "0"
        : "";

  const editableExpenseRows = structure.hasMultipleStockPurchaseLines
    ? (Array.isArray(source?.expenses) ? source.expenses : []).map((exp, idx) => ({
        id: exp.id || `exp-row-${idx + 1}`,
        category: exp.category || "OTHER_OPERATING",
        description: exp.description || "",
        amountKsh:
          exp.amountKsh !== undefined && exp.amountKsh !== null ? String(exp.amountKsh) : "0"
      }))
    : structure.operatingExpenseRows.map((exp, idx) => ({
        id: exp.id || `exp-row-${idx + 1}`,
        category: exp.category || "OTHER_OPERATING",
        description: exp.description || "",
        amountKsh:
          exp.amountKsh !== undefined && exp.amountKsh !== null ? String(exp.amountKsh) : "0"
      }));

  const aggregateCosts = !structure.isStructuredCostSource
    ? source?.directCostsKsh !== undefined && source?.directCostsKsh !== null
      ? String(source.directCostsKsh)
      : "0"
    : "";

  return {
    grossReceipts: origGross,
    aggregateCosts,
    openingStock,
    closingStock,
    stockPurchases,
    expenseRows: editableExpenseRows,
    preservedStockPurchaseRow:
      !structure.hasMultipleStockPurchaseLines && structure.stockPurchaseRows.length === 1
        ? { ...structure.stockPurchaseRows[0] }
        : null,
    isStructuredCostSource: structure.isStructuredCostSource,
    hasInventoryStructure: structure.hasInventoryStructure,
    hasMultipleStockPurchaseLines: structure.hasMultipleStockPurchaseLines,
    hasOpeningStock: structure.hasOpeningStock,
    hasClosingStock: structure.hasClosingStock
  };
}

/**
 * Computes read-only derived COGS, operating expenses subtotal, and total costs
 * from the current correction draft.
 */
export function computeDraftCostSummary(source, draft) {
  const structure = inspectSourceCostStructure(source);
  if (!draft) {
    return {
      isStructuredCostSource: structure.isStructuredCostSource,
      hasInventoryStructure: structure.hasInventoryStructure,
      derivedCogs: null,
      cogsInvalid: false,
      operatingSubtotal: null,
      totalCalculatedCosts: null
    };
  }

  if (!structure.isStructuredCostSource) {
    const agg = tryParseNonNegative(draft.aggregateCosts);
    return {
      isStructuredCostSource: false,
      hasInventoryStructure: false,
      derivedCogs: null,
      cogsInvalid: false,
      operatingSubtotal: null,
      totalCalculatedCosts: agg
    };
  }

  const rows = Array.isArray(draft.expenseRows) ? draft.expenseRows : [];

  if (structure.hasMultipleStockPurchaseLines) {
    const openVal = structure.hasOpeningStock ? tryParseNonNegative(draft.openingStock) : 0;
    const closeVal = structure.hasClosingStock ? tryParseNonNegative(draft.closingStock) : 0;
    let stockSum = 0;
    let opSum = 0;
    let allValid = openVal !== null && closeVal !== null;
    for (const row of rows) {
      const amt = tryParseNonNegative(row.amountKsh);
      if (amt === null) {
        allValid = false;
        continue;
      }
      if (row.category === "STOCK_PURCHASES") stockSum += amt;
      else opSum += amt;
    }
    const cogsInvalid =
      structure.hasInventoryStructure && allValid && closeVal > openVal + stockSum;
    const derivedCogs =
      structure.hasInventoryStructure && allValid && !cogsInvalid
        ? openVal + stockSum - closeVal
        : null;
    const total =
      allValid && !cogsInvalid
        ? (structure.hasInventoryStructure ? derivedCogs : stockSum) + opSum
        : null;
    return {
      isStructuredCostSource: true,
      hasInventoryStructure: structure.hasInventoryStructure,
      derivedCogs,
      cogsInvalid,
      operatingSubtotal: allValid ? opSum : null,
      totalCalculatedCosts: total
    };
  }

  let opSum = 0;
  let opValid = true;
  for (const row of rows) {
    const amt = tryParseNonNegative(row.amountKsh);
    if (amt === null) {
      opValid = false;
    } else {
      opSum += amt;
    }
  }

  if (!structure.hasInventoryStructure) {
    return {
      isStructuredCostSource: true,
      hasInventoryStructure: false,
      derivedCogs: null,
      cogsInvalid: false,
      operatingSubtotal: opValid ? opSum : null,
      totalCalculatedCosts: opValid ? opSum : null
    };
  }

  const openVal =
    draft.openingStock !== ""
      ? tryParseNonNegative(draft.openingStock)
      : structure.hasOpeningStock
        ? null
        : 0;
  const closeVal =
    draft.closingStock !== ""
      ? tryParseNonNegative(draft.closingStock)
      : structure.hasClosingStock
        ? null
        : 0;
  const purchVal =
    draft.stockPurchases !== "" ? tryParseNonNegative(draft.stockPurchases) : 0;
  const invValid = openVal !== null && closeVal !== null && purchVal !== null;
  const cogsInvalid = invValid && closeVal > openVal + purchVal;
  const derivedCogs = invValid && !cogsInvalid ? openVal + purchVal - closeVal : null;
  const total = invValid && opValid && !cogsInvalid ? derivedCogs + opSum : null;

  return {
    isStructuredCostSource: true,
    hasInventoryStructure: true,
    derivedCogs,
    cogsInvalid,
    operatingSubtotal: opValid ? opSum : null,
    totalCalculatedCosts: total
  };
}

/**
 * Converts a form draft into arguments for recalculateCorrectedSource().
 * Preserves existing expense row IDs and descriptions, never double-counts
 * STOCK_PURCHASES, and never passes correctedCostsKsh for structured sources.
 */
export function buildCorrectionPayload(
  source,
  draft,
  { includeGross = true, includeCosts = true } = {}
) {
  const structure = inspectSourceCostStructure(source);
  const payload = {
    correctedAmountReceivedKsh: null,
    correctedCostsKsh: null,
    correctedOpeningStockKsh: null,
    correctedClosingStockKsh: null,
    correctedStockPurchasesKsh: null,
    correctedExpenses: null
  };

  if (includeGross) {
    payload.correctedAmountReceivedKsh = parseStrictNonNegativeAmount(
      draft?.grossReceipts,
      "gross receipts"
    );
  }

  if (!includeCosts) {
    return payload;
  }

  if (!structure.isStructuredCostSource) {
    payload.correctedCostsKsh = parseStrictNonNegativeAmount(
      draft?.aggregateCosts,
      "costs"
    );
    return payload;
  }

  if (structure.hasInventoryStructure) {
    if (structure.hasOpeningStock || String(draft?.openingStock ?? "").trim() !== "") {
      payload.correctedOpeningStockKsh = parseStrictNonNegativeAmount(
        draft?.openingStock,
        "opening stock"
      );
    }
    if (structure.hasClosingStock || String(draft?.closingStock ?? "").trim() !== "") {
      payload.correctedClosingStockKsh = parseStrictNonNegativeAmount(
        draft?.closingStock,
        "closing stock"
      );
    }
  }

  const draftRows = Array.isArray(draft?.expenseRows) ? draft.expenseRows : [];
  const normalizedOperatingRows = draftRows.map((row, idx) => {
    const label = `expense row ${idx + 1}`;
    if (!OPERATING_EXPENSE_CATEGORIES[row?.category]) {
      throw new Error(`Invalid expense category '${row?.category}' for ${label}.`);
    }
    const amt = parseStrictNonNegativeAmount(row?.amountKsh, label);
    return {
      id: row.id || `exp-corrected-${idx + 1}`,
      category: row.category,
      description: String(row.description ?? "").trim(),
      amountKsh: amt
    };
  });

  if (structure.hasMultipleStockPurchaseLines) {
    payload.correctedExpenses = normalizedOperatingRows;
    return payload;
  }

  if (structure.hasInventoryStructure) {
    const purchAmt = parseStrictNonNegativeAmount(
      draft?.stockPurchases,
      "stock purchases"
    );
    const baseExpenses = [];
    if (draft?.preservedStockPurchaseRow) {
      baseExpenses.push({
        ...draft.preservedStockPurchaseRow,
        category: "STOCK_PURCHASES",
        amountKsh: purchAmt
      });
    } else {
      baseExpenses.push({
        id: "exp-stock-purchases-corrected",
        category: "STOCK_PURCHASES",
        description: "Stock purchases (corrected)",
        amountKsh: purchAmt
      });
    }
    payload.correctedExpenses = [...baseExpenses, ...normalizedOperatingRows];
    return payload;
  }

  payload.correctedExpenses = normalizedOperatingRows;
  return payload;
}

/**
 * Normalizes contribution comparison fields returned by recalculateCorrectedSource().
 * Never substitutes 0 when a value is missing/unavailable; preserves legitimate 0.
 */
export function resolveCorrectionComparisonDisplay(recalcResult) {
  const comp = recalcResult?.comparison;
  if (!comp || typeof comp !== "object") {
    return {
      hasComparison: false,
      originalMonthly: null,
      revisedMonthly: null,
      monthlyDifference: null,
      originalAnnual: null,
      revisedAnnual: null,
      revisedIsMonthlyRounded: false,
      varianceDirection: "unavailable",
      varianceLabel: "Unavailable",
      explanationText: ""
    };
  }

  const toFiniteOrNull = (v) =>
    typeof v === "number" && Number.isFinite(v) ? v : null;

  const originalMonthly = toFiniteOrNull(comp.originalMonthlyContribution);
  const revisedMonthly = toFiniteOrNull(comp.revisedMonthlyContribution);
  const monthlyDifference = toFiniteOrNull(comp.monthlyDifference);
  const originalAnnual = toFiniteOrNull(comp.originalAuthoritativeAnnualContribution);
  const revisedAnnual = toFiniteOrNull(comp.revisedAuthoritativeAnnualContribution);

  let varianceDirection = "unavailable";
  let varianceLabel = "Unavailable";
  if (monthlyDifference !== null) {
    if (monthlyDifference < 0) {
      varianceDirection = "decrease";
      varianceLabel = `−KSh ${formatNumericKsh(Math.abs(monthlyDifference))}/mo (lower)`;
    } else if (monthlyDifference > 0) {
      varianceDirection = "increase";
      varianceLabel = `+KSh ${formatNumericKsh(monthlyDifference)}/mo (higher)`;
    } else {
      varianceDirection = "unchanged";
      varianceLabel = "KSh 0/mo (no change)";
    }
  }

  return {
    hasComparison:
      originalMonthly !== null || revisedMonthly !== null || monthlyDifference !== null,
    originalMonthly,
    revisedMonthly,
    monthlyDifference,
    originalAnnual,
    revisedAnnual,
    revisedIsMonthlyRounded: comp.revisedIsMonthlyEquivalentRounded === true,
    varianceDirection,
    varianceLabel,
    explanationText: String(comp.explanationText || "")
  };
}

export function recalculateCorrectedSource({
  originalInputs,
  originalResults,
  sourceId,
  correctedAmountReceivedKsh,
  correctedCostsKsh = null,
  correctedOpeningStockKsh = null,
  correctedClosingStockKsh = null,
  correctedStockPurchasesKsh = null,
  correctedExpenses = null,
  explanation = "",
  evidenceRef = "",
  adminParams = {}
}) {
  if (!originalInputs || !originalResults) {
    throw new Error("Original assessment data is missing.");
  }

  const hasGross = hasProvidedCorrectionValue(correctedAmountReceivedKsh);
  const hasCosts = hasProvidedCorrectionValue(correctedCostsKsh);
  const hasOpeningStock = hasProvidedCorrectionValue(correctedOpeningStockKsh);
  const hasClosingStock = hasProvidedCorrectionValue(correctedClosingStockKsh);
  const hasStockPurchases = hasProvidedCorrectionValue(correctedStockPurchasesKsh);
  const hasExpenses = correctedExpenses !== undefined && correctedExpenses !== null;
  const hasComponentCostCorrection =
    hasOpeningStock || hasClosingStock || hasStockPurchases || hasExpenses;

  if (!hasGross && !hasCosts && !hasComponentCostCorrection) {
    throw new Error("Enter a valid non-negative KSh amount.");
  }

  if (hasCosts && hasComponentCostCorrection) {
    throw new Error(
      "Provide either an aggregate correctedCostsKsh or component-level cost corrections (opening stock, closing stock, stock purchases, or expenses), not both."
    );
  }

  const correctedAmount = hasGross
    ? parseStrictNonNegativeAmount(correctedAmountReceivedKsh, "gross receipts")
    : null;
  const correctedCosts = hasCosts
    ? parseStrictNonNegativeAmount(correctedCostsKsh, "costs")
    : null;
  const openingStockValue = hasOpeningStock
    ? parseStrictNonNegativeAmount(correctedOpeningStockKsh, "opening stock")
    : null;
  const closingStockValue = hasClosingStock
    ? parseStrictNonNegativeAmount(correctedClosingStockKsh, "closing stock")
    : null;
  const stockPurchasesValue = hasStockPurchases
    ? parseStrictNonNegativeAmount(correctedStockPurchasesKsh, "stock purchases")
    : null;

  let normalizedCorrectedExpenses = null;
  if (hasExpenses) {
    if (!Array.isArray(correctedExpenses)) {
      throw new Error("Corrected expenses must be an array of expense records.");
    }
    normalizedCorrectedExpenses = correctedExpenses.map((exp, idx) => {
      if (!exp || typeof exp !== "object") {
        throw new Error(`Corrected expense ${idx + 1} must be a valid record.`);
      }
      if (!OPERATING_EXPENSE_CATEGORIES[exp.category]) {
        throw new Error(`Invalid expense category '${exp.category}' for corrected expense ${idx + 1}.`);
      }
      const amt = parseStrictNonNegativeAmount(exp.amountKsh, `expense ${idx + 1}`);
      return {
        ...cloneData(exp),
        id: exp.id || `exp-corrected-${idx + 1}`,
        category: exp.category,
        amountKsh: amt
      };
    });
  }

  // Work strictly on an independent deep copy. Never mutate original assessment.
  const correctedInputs = cloneData(originalInputs);

  const sources = Array.isArray(correctedInputs.incomeSources)
    ? correctedInputs.incomeSources
    : [];

  const sourceIndex = sources.findIndex(
    source => String(source.id) === String(sourceId)
  );

  if (sourceIndex === -1) {
    throw new Error("The selected income source could not be found.");
  }

  const selectedSource = sources[sourceIndex];
  const rule = INCOME_SOURCE_RULES[selectedSource.sourceType];

  if (rule?.bucket !== "EARNED") {
    throw new Error(
      "This demonstration only supports corrections to earned-income sources. Non-earned flows require specific policy classification."
    );
  }

  const originalSourceAmount = Number(selectedSource.amountReceivedKsh || 0);
  const originalSnapLine = originalResults.next?.incomeAssessmentSnapshot?.lines?.find(
    l => String(l.sourceId) === String(sourceId)
  );
  const originalSourceCosts =
    originalSnapLine?.totalReportedCostsKsh ??
    (Array.isArray(selectedSource.expenses) && selectedSource.expenses.length > 0
      ? selectedSource.expenses.reduce((s, e) => s + (Number(e.amountKsh) || 0), 0)
      : Number(selectedSource.directCostsKsh || 0));

  const { isStructuredCostSource } = inspectSourceCostStructure(selectedSource);
  const normalizedEvidenceRef = String(evidenceRef || "").trim() || null;

  // The corrected value is the total received or costs over this source's observation period
  const updatedSource = {
    ...selectedSource,
    correctionExplanation: explanation || null,
    correctionEvidenceRef: normalizedEvidenceRef,
    isCorrectedInDemo: true
  };

  if (hasGross) {
    updatedSource.amountReceivedKsh = correctedAmount;
  }

  if (hasCosts) {
    if (isStructuredCostSource) {
      if (Math.abs(correctedCosts - originalSourceCosts) >= 0.005) {
        throw new Error(
          "Cannot apply an aggregate correctedCostsKsh change to a source with inventory or itemised expenses. Correct opening stock, closing stock, stock purchases, or individual expense items instead so cost categories and COGS are preserved."
        );
      }
      // Aggregate total is unchanged: preserve original stock, COGS, and itemised expenses intact.
    } else {
      // Legacy scalar-cost source: update only directCostsKsh without inventing stock or expense rows.
      updatedSource.directCostsKsh = correctedCosts;
    }
  }

  if (hasComponentCostCorrection) {
    if (hasExpenses) {
      updatedSource.expenses = normalizedCorrectedExpenses;
    }
    if (hasOpeningStock) {
      updatedSource.openingStockKsh = openingStockValue;
    }
    if (hasClosingStock) {
      updatedSource.closingStockKsh = closingStockValue;
    }
    if (hasStockPurchases) {
      const currentExpenses = Array.isArray(updatedSource.expenses)
        ? [...updatedSource.expenses]
        : [];
      const stockPurchaseIndices = currentExpenses
        .map((exp, idx) => (exp?.category === "STOCK_PURCHASES" ? idx : -1))
        .filter(idx => idx !== -1);
      if (stockPurchaseIndices.length > 1) {
        throw new Error(
          "Multiple STOCK_PURCHASES entries exist on this source. Use correctedExpenses to update a specific purchase line without inventing an allocation."
        );
      }
      if (stockPurchaseIndices.length === 1) {
        const idx = stockPurchaseIndices[0];
        currentExpenses[idx] = {
          ...currentExpenses[idx],
          amountKsh: stockPurchasesValue
        };
      } else {
        currentExpenses.push({
          id: "exp-stock-purchases-corrected",
          category: "STOCK_PURCHASES",
          amountKsh: stockPurchasesValue,
          description: "Stock purchases (corrected)"
        });
      }
      updatedSource.expenses = currentExpenses;
    }

    // Keep legacy directCostsKsh consistent when present so component corrections
    // do not trigger a false COST_BREAKDOWN_DISCREPANCY flag.
    if (hasSourceValue(updatedSource.directCostsKsh)) {
      const updatedExpList = Array.isArray(updatedSource.expenses) ? updatedSource.expenses : [];
      const stockSum = updatedExpList
        .filter(e => e.category === "STOCK_PURCHASES")
        .reduce((sum, e) => sum + (Number(e.amountKsh) || 0), 0);
      const otherSum = updatedExpList
        .filter(e => e.category !== "STOCK_PURCHASES")
        .reduce((sum, e) => sum + (Number(e.amountKsh) || 0), 0);
      const hasInv =
        hasSourceValue(updatedSource.openingStockKsh) ||
        hasSourceValue(updatedSource.closingStockKsh) ||
        stockSum > 0;
      if (hasInv) {
        const openVal = hasSourceValue(updatedSource.openingStockKsh)
          ? Number(updatedSource.openingStockKsh)
          : null;
        const closeVal = hasSourceValue(updatedSource.closingStockKsh)
          ? Number(updatedSource.closingStockKsh)
          : null;
        if (openVal !== null && closeVal !== null) {
          updatedSource.directCostsKsh = Math.max(0, openVal + stockSum - closeVal) + otherSum;
        } else {
          delete updatedSource.directCostsKsh;
        }
      } else {
        updatedSource.directCostsKsh = otherSum;
      }
    }
  }

  sources[sourceIndex] = updatedSource;

  correctedInputs.incomeSources = sources;

  // Preserve the original assessment's reference period
  const assessmentPeriod =
    originalInputs.incomeAssessmentSnapshot?.commonAssessmentPeriod ||
    originalInputs.commonAssessmentPeriod ||
    DEFAULT_COMMON_ASSESSMENT_PERIOD;

  correctedInputs.commonAssessmentPeriod = assessmentPeriod;

  const effectiveSources = resolveEffectiveIncomeSources(
    sources,
    correctedInputs.hasNoEarnedIncome === true
  );

  // Rebuild the actual ledger using core engine logic
  const correctedSnapshot = calculateHouseholdIncome(
    effectiveSources,
    assessmentPeriod
  );

  if (!correctedSnapshot.isValid) {
    throw new Error(
      correctedSnapshot.errors?.join("; ") ||
      "The corrected income ledger is invalid."
    );
  }

  if (!correctedSnapshot.canPopulatePrototypeEarnedIncomeBase) {
    const flag = correctedSnapshot.reviewFlags?.[0];
    throw new Error(
      flag?.message ||
      "The corrected information requires further review and cannot proceed to an automated calculation."
    );
  }

  correctedInputs.monthlyNetEarnedIncome =
    correctedSnapshot.monthlyEarnedNetKsh;

  correctedInputs.incomeAssessmentSnapshot =
    correctedSnapshot;

  correctedInputs.assessmentInputMode =
    "STRUCTURED_LEDGER";

  // Run the same model versions using the saved admin research parameters
  const correctedVersions = calculateProposedModelVersions(
    correctedInputs,
    adminParams
  );

  const originalModelVersion =
    originalResults.next?.modelVersion ||
    originalResults.auditRecord?.algorithmVersion ||
    null;

  const isOriginalAgiSelected =
    originalModelVersion === correctedVersions.originalAgi.id;

  const revisedResult = isOriginalAgiSelected
    ? correctedVersions.originalAgi.result
    : correctedVersions.declaredIncome.result;

  const originalContribution = resolveAssessmentContribution(originalResults.next);
  const revisedContribution = resolveAssessmentContribution(revisedResult);

  const originalMonthly = originalContribution.finalMonthlyEquivalent;
  const revisedMonthly = revisedContribution.finalMonthlyEquivalent;

  const originalAGI =
    originalResults.next?.adjustedGrossIncome ?? 0;

  const revisedAGI =
    revisedResult.adjustedGrossIncome ?? 0;

  const originalNetMonthly =
    originalResults.next?.incomeAssessmentSnapshot?.monthlyEarnedNetKsh ??
    originalInputs.monthlyNetEarnedIncome ??
    0;

  const revisedNetMonthly =
    correctedSnapshot.monthlyEarnedNetKsh ?? 0;

  const monthlyDifference =
    originalMonthly !== null && revisedMonthly !== null
      ? revisedMonthly - originalMonthly
      : null;

  const originalFloorApplied =
    originalResults.next?.minimumContributionFloorApplied === true ||
    originalContribution.minimumContributionFloorApplied === true;
  const floorStillApplied =
    revisedResult.minimumContributionFloorApplied === true ||
    revisedContribution.minimumContributionFloorApplied === true;
  const originalAuthoritativeAnnual = originalContribution.authoritativeAnnualContribution;
  const revisedAuthoritativeAnnual = revisedContribution.authoritativeAnnualContribution;
  const revisedIsMonthlyRounded = revisedContribution.isMonthlyEquivalentRounded === true;
  const revisedExactMonthly = revisedContribution.exactMonthlyEquivalent ?? revisedMonthly;
  const contributionPolicyVersion = revisedContribution.policyVersion || null;

  const correctedSnapLineForText = correctedSnapshot.lines?.find(
    l => String(l.sourceId) === String(sourceId)
  );
  const effectiveCorrectedGross = hasGross ? correctedAmount : originalSourceAmount;
  const effectiveCorrectedCosts =
    correctedSnapLineForText?.totalReportedCostsKsh ??
    (hasCosts ? correctedCosts : originalSourceCosts);
  const grossChanged = Math.abs(effectiveCorrectedGross - originalSourceAmount) >= 0.005;
  const costsChanged = Math.abs(effectiveCorrectedCosts - originalSourceCosts) >= 0.005;
  const changePhrase =
    grossChanged && costsChanged
      ? "Adjusting the reported gross receipts and costs"
      : costsChanged
        ? effectiveCorrectedCosts > originalSourceCosts
          ? "Increasing the reported stock/operating costs"
          : "Reducing the reported stock/operating costs"
        : grossChanged
          ? effectiveCorrectedGross > originalSourceAmount
            ? "Increasing the reported gross receipts"
            : "Reducing the reported gross receipts"
          : "Applying the corrected source entries";

  // Plain-language explanation of why the result changed or stayed the same
  let explanationText = "";
  if (monthlyDifference === null) {
    explanationText = revisedMonthly !== null
      ? `Revised calculation completed: household Adjusted Gross Income is KSh ${revisedAGI.toLocaleString()}, giving a calculated monthly contribution of KSh ${revisedMonthly.toLocaleString()}/month.${floorStillApplied ? ` The ${STATUTORY_CITATIONS.nonSalariedFloor} statutory minimum floor of KSh ${STATUTORY_CITATIONS.monthlyFloorKsh}/month applies.` : ""}`
      : "Revised calculation completed without an authoritative contribution figure because the baseline or revised contribution could not be determined.";
  } else if (monthlyDifference === 0) {
    if (floorStillApplied) {
      explanationText =
        `Even after correcting the source entries, the calculated ${STATUTORY_CITATIONS.annualRatePct} contribution remains below the statutory minimum floor of KSh ${STATUTORY_CITATIONS.monthlyFloorKsh}/month (${STATUTORY_CITATIONS.nonSalariedFloor}). The ${STATUTORY_CITATIONS.nonSalariedFloor} reference monthly equivalent therefore remains KSh ${STATUTORY_CITATIONS.monthlyFloorKsh}/month.`;
    } else {
      explanationText =
        "The corrected entries produced identical net monthly earnings after accounting for expenses and observation periods.";
    }
  } else if (monthlyDifference < 0) {
    explanationText = `${changePhrase} lowered the household's annual Adjusted Gross Income from KSh ${originalAGI.toLocaleString()} to KSh ${revisedAGI.toLocaleString()}, reducing the calculated monthly contribution by KSh ${Math.abs(monthlyDifference).toLocaleString()} (from KSh ${originalMonthly.toLocaleString()} to KSh ${revisedMonthly.toLocaleString()}).${floorStillApplied ? ` The ${STATUTORY_CITATIONS.nonSalariedFloor} statutory minimum floor of KSh ${STATUTORY_CITATIONS.monthlyFloorKsh}/month was applied.` : ""}`;
  } else {
    explanationText = `${changePhrase} increased the household's annual Adjusted Gross Income from KSh ${originalAGI.toLocaleString()} to KSh ${revisedAGI.toLocaleString()}, increasing the calculated monthly contribution by KSh ${monthlyDifference.toLocaleString()} (from KSh ${originalMonthly.toLocaleString()} to KSh ${revisedMonthly.toLocaleString()}).${floorStillApplied ? ` The ${STATUTORY_CITATIONS.nonSalariedFloor} statutory minimum floor of KSh ${STATUTORY_CITATIONS.monthlyFloorKsh}/month still applies.` : ""}`;
  }

  // Construct a full results object for the revised state
  const revisedResults = {
    ...cloneData(originalResults),
    d: correctedInputs,
    next: {
      ...revisedResult,
      modelVersion: originalModelVersion || correctedVersions.declaredIncome.id,
      annualIncome: revisedResult.estimatedAnnualIncome,
      monthly: revisedResult.monthlyContribution,
      incomeAssessmentSnapshot: correctedSnapshot
    },
    modelVersions: correctedVersions
  };

  const correctedSnapLine = correctedSnapshot.lines?.find(
    l => String(l.sourceId) === String(sourceId)
  );
  const correctedSourceCostsFinal =
    correctedSnapLine?.totalReportedCostsKsh ??
    (hasCosts ? correctedCosts : originalSourceCosts);

  const origEarnedLines = (originalResults.next?.incomeAssessmentSnapshot?.lines || []).filter(
    l => l.bucket === "EARNED"
  );
  const corrEarnedLines = (correctedSnapshot.lines || []).filter(
    l => l.bucket === "EARNED"
  );
  const originalTotalGross = origEarnedLines.reduce(
    (sum, l) => sum + (Number(l.totalReceivedKsh) || 0),
    0
  );
  const originalTotalCosts = origEarnedLines.reduce(
    (sum, l) => sum + (Number(l.totalReportedCostsKsh) || 0),
    0
  );
  const revisedTotalGross = corrEarnedLines.reduce(
    (sum, l) => sum + (Number(l.totalReceivedKsh) || 0),
    0
  );
  const revisedTotalCosts = corrEarnedLines.reduce(
    (sum, l) => sum + (Number(l.totalReportedCostsKsh) || 0),
    0
  );

  const correctionReference = generateLocalCorrectionReference();

  return {
    correctionReference,
    correctionStatus: "LOCAL_RECALCULATION_AWAITING_REVIEW",
    isOfficiallyApproved: false,
    sourceId,
    explanation,
    evidenceRef: normalizedEvidenceRef,
    correctedInputs,
    correctedSnapshot,
    correctedVersions,
    revisedResult,
    revisedResults,
    comparison: {
      originalSourceAmount,
      correctedSourceAmount: hasGross ? correctedAmount : originalSourceAmount,
      sourceDifference: (hasGross ? correctedAmount : originalSourceAmount) - originalSourceAmount,

      originalSourceCosts,
      correctedSourceCosts: correctedSourceCostsFinal,
      costsDifference: correctedSourceCostsFinal - originalSourceCosts,

      originalTotalGross,
      revisedTotalGross,
      originalTotalCosts,
      revisedTotalCosts,

      originalNetMonthly,
      revisedNetMonthly,
      netMonthlyDifference: revisedNetMonthly - originalNetMonthly,

      originalAnnualBase: originalResults.next?.estimatedAnnualIncome ?? 0,
      revisedAnnualBase: revisedResult.estimatedAnnualIncome ?? 0,

      originalAGI,
      revisedAGI,
      agiDifference: revisedAGI - originalAGI,

      originalMonthlyContribution: originalMonthly,
      revisedMonthlyContribution: revisedMonthly,
      monthlyDifference,

      originalAuthoritativeAnnualContribution: originalAuthoritativeAnnual,
      revisedAuthoritativeAnnualContribution: revisedAuthoritativeAnnual,
      revisedExactMonthlyEquivalent: revisedExactMonthly,
      revisedIsMonthlyEquivalentRounded: revisedIsMonthlyRounded,
      contributionPolicyVersion,

      minimumFloorStillApplied: floorStillApplied,
      originalFloorApplied,

      explanationText
    }
  };
}
