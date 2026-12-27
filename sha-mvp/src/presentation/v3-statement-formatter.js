/**
 * Fixed-width (100-column) monospaced statement formatter & label helpers
 * for the Presentation Redesign v3.
 *
 * Pure formatting module: reads exclusively from the live engine `results`
 * and `receipt` view model without altering or fabricating any values.
 */

import { DEFAULT_COMMON_ASSESSMENT_PERIOD } from "../lib/household-income.js";
import { CURRENT_DECLARED_INCOME_MODEL_ID } from "../lib/model-versions-constants.js";
import { STATUTORY_CITATIONS } from "../lib/statutory-citations.js";
import { formatKshAmount } from "../lib/contribution-calculation.js";

export const DWELLING_LABELS = Object.freeze({
  BUNGALOW: "Bungalow",
  APARTMENT: "Flat / Apartment",
  TRADITIONAL: "Traditional",
  SHANTY: "Informal / Shanty",
  ROOM: "Single room",
  OTHER: "Other"
});

export const OWNERSHIP_LABELS = Object.freeze({
  OWNED: "Owner-occupied",
  RENTED: "Rented",
  FAMILY: "Family-owned"
});

export const WALL_LABELS = Object.freeze({
  STONE: "Stone",
  BRICK: "Brick",
  IRON_SHEETS: "Iron sheets",
  MUD: "Mud",
  WOOD: "Wood",
  OTHER: "Other"
});

export const ROOF_LABELS = Object.freeze({
  IRON_SHEETS: "Iron sheets",
  TILES: "Tiles",
  CONCRETE: "Concrete",
  GRASS: "Grass / thatch",
  OTHER: "Other"
});

export const WATER_LABELS = Object.freeze({
  PIPED_DWELLING: "Piped into dwelling",
  PIPED_YARD: "Piped into yard",
  PIPED: "Piped water",
  PUBLIC_TAP: "Public tap",
  BOREHOLE: "Borehole",
  WELL: "Protected well",
  RIVER: "River / stream"
});

export const LIGHTING_LABELS = Object.freeze({
  ELECTRICITY: "Electricity",
  SOLAR: "Solar",
  KEROSENE: "Kerosene",
  OTHER: "Other"
});

export const COOKING_LABELS = Object.freeze({
  CHARCOAL: "Charcoal",
  LPG: "LPG / gas",
  GAS: "LPG / gas",
  ELECTRICITY: "Electricity",
  FIREWOOD: "Firewood",
  KEROSENE: "Kerosene"
});

export const ASSET_LABELS = Object.freeze({
  RADIO: "Radio",
  TV: "TV",
  FRIDGE: "Fridge",
  COMPUTER: "Computer",
  SMARTPHONE: "Smartphone",
  FEATURE_PHONE: "Feature phone",
  MOTORCYCLE: "Motorcycle",
  CAR: "Car",
  BICYCLE: "Bicycle"
});

export function formatEnumLabel(value, map, fallback = "Not recorded") {
  if (!value) return fallback;
  return map[value] || String(value).replace(/_/g, " ");
}

export function formatAssetsSummary(assets) {
  if (!Array.isArray(assets) || assets.length === 0) return "None reported";
  return assets.map((a) => ASSET_LABELS[a] || a).join(", ");
}

export function formatKsh(n, { abs = false } = {}) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "KSh 0";
  const val = abs ? Math.abs(num) : num;
  return `KSh ${Math.round(val).toLocaleString("en-KE")}`;
}

export function formatSignedKsh(n) {
  const num = Number(n) || 0;
  if (num < 0) return `(${formatKsh(num, { abs: true })})`;
  return formatKsh(num);
}

const W = 100;
const RULE = "=".repeat(W);
const DASH = "-".repeat(W);

function padRight(v, n) {
  const s = String(v ?? "");
  return s.length > n ? s.slice(0, n) : s.padEnd(n, " ");
}

function padLeft(v, n) {
  const s = String(v ?? "");
  return s.padStart(n, " ");
}

function tableRow(label, col2, col3) {
  return `${padRight(label, 48)} ${padLeft(col2, 22)} ${padLeft(col3, 22)}`;
}

function kvLine(label, value, totalWidth = 72) {
  const left = padRight(label, totalWidth - String(value).length - 1);
  return `${left} ${value}`;
}

function twoColLines(leftText, rightText, colWidth = 39) {
  const left = String(leftText ?? "");
  const right = String(rightText ?? "");
  if (left.length < colWidth) {
    return [left.padEnd(colWidth, " ") + right];
  }
  return [left, right];
}

function centred(v) {
  const s = String(v ?? "");
  const left = Math.max(0, Math.floor((W - s.length) / 2));
  return " ".repeat(left) + s;
}

/**
 * Generates the exact 100-column monospaced statement bound to the live
 * calculation snapshot and receipt view model.
 */
export function formatV3TextStatement(results, receipt) {
  if (!results?.next || !receipt) {
    return "";
  }

  const d = results.d || {};
  const next = results.next || {};
  const experimentalEnabled =
    results.adminParamsSnapshot?.enableExperimentalPolicyAdjustments === true;

  const headName =
    d.householdHead ||
    (receipt.household.activeScenario
      ? receipt.household.activeScenario.split("—")[0].trim()
      : "Household Head");

  const profileDesc = d.activeScenario || `${headName} — Household Demonstration`;
  const county = receipt.household.county || "Not recorded";
  const size = receipt.household.size != null ? `${receipt.household.size} members` : "Not recorded";
  const genderLabel =
    d.headGender === "FEMALE" || d.headGender === "F"
      ? "Female"
      : d.headGender === "MALE" || d.headGender === "M"
      ? "Male"
      : "Not stated";
  const headText = d.headAge ? `${genderLabel}, ${d.headAge} years` : genderLabel;

  const obsStart = receipt.commonAssessmentPeriod?.startDate || null;
  const obsEnd = receipt.commonAssessmentPeriod?.endDate || null;
  const obsPeriodText = obsStart && obsEnd ? `${obsStart} – ${obsEnd}` : "Not supplied (incomplete observation period)";

  const ref = receipt.reference || "DEMO-WANJIRU-RETAIL-001";
  const dateLabel = receipt.date || "Not recorded";
  const modelVersion = receipt.model?.version || CURRENT_DECLARED_INCOME_MODEL_ID;
  const ledgerVersion = receipt.model?.ledgerVersionDisplay || receipt.model?.ledgerVersion || null;

  const monthlyContrib = receipt.contribution.finalMonthlyEquivalent;
  const authoritativeAnnualContrib =
    receipt.contribution.authoritativeAnnualContribution ??
    (receipt.contribution.minimumContributionFloorApplied
      ? receipt.contribution.floorAnnualEquivalent ?? monthlyContrib * 12
      : receipt.contribution.annualContributionAtRate);
  const isRoundedMonthly = receipt.contribution.isMonthlyEquivalentRounded === true;

  const dwellingLabel = formatEnumLabel(d.dwellingType, DWELLING_LABELS);
  const ownershipLabel = formatEnumLabel(d.ownershipStatus, OWNERSHIP_LABELS).toLowerCase();
  const housingDisplay =
    d.dwellingType || d.ownershipStatus
      ? `${dwellingLabel} · ${ownershipLabel}`
      : "Not recorded";
  const waterDisplay = formatEnumLabel(d.waterSource, WATER_LABELS);
  const lightingDisplay = formatEnumLabel(d.lightingEnergy, LIGHTING_LABELS);
  const assetsDisplay = formatAssetsSummary(d.assets);

  const lines = [
    RULE,
    centred("INDEPENDENT SHA RESEARCH EVALUATION — SYNTHETIC DEMONSTRATION"),
    centred("TAARIFA YA MICHANGO YA MWANACHAMA"),
    centred(`ITEMISED MEMBER CONTRIBUTION STATEMENT · ${String(modelVersion).toUpperCase()}`),
    RULE,
    padRight(`Session Reference: ${ref}`, 63) + `Assessment Date: ${dateLabel}`,
    padRight(`Member Profile:    ${profileDesc}`, 63) + `County: ${county}`,
    padRight(`Household Size:    ${size}`, 63) + `Household Head: ${headText}`,
    padRight(`Observation Period: ${obsPeriodText}`, 63) +
      `Model: ${modelVersion}${ledgerVersion ? ` (${ledgerVersion})` : ""}`,
    `Policy Configuration: ${
      experimentalEnabled
        ? "Experimental household deductions ENABLED (illustrative research scenario)"
        : "Experimental household deductions DISABLED for this baseline run"
    }`,
    "Document Status: RESEARCH PROTOTYPE — NOT AN OFFICIAL SHA ASSESSMENT",
    DASH,
    ...(receipt.isAssessmentBlocked
      ? [
          centred(receipt.assessmentStatusTitle || "ASSESSMENT PENDING CLASSIFICATION REVIEW"),
          centred(
            receipt.assessmentPendingMessage ||
              "No final contribution amount has been calculated because one or more income classifications require review."
          )
        ]
      : [
          centred(
            isRoundedMonthly
              ? `CALCULATED ANNUAL REFERENCE (ILLUSTRATIVE): ${formatKshAmount(authoritativeAnnualContrib)} PER YEAR · APPROX. MONTHLY EQUIVALENT: ~${formatKsh(monthlyContrib)}/MO`
              : `CALCULATED PROTOTYPE CONTRIBUTION: ${formatKsh(monthlyContrib)} PER MONTH · ${formatKshAmount(
                  authoritativeAnnualContrib
                )} PER YEAR`
          ),
          ...(receipt.financialAssistanceBoundary?.requiresAssistanceDisclaimer
            ? [
                centred(
                  `REGULATION 19 BOUNDARY: ${receipt.financialAssistanceBoundary.obligationLabel.toUpperCase()}`
                )
              ]
            : [])
        ]),
    DASH,
    "",
    "01. HOUSEHOLD AND ASSESSMENT PARTICULARS",
    DASH,
    ...twoColLines(`County: ${county}`, `Household size: ${size}`),
    ...twoColLines(`Housing: ${housingDisplay}`, `Water: ${waterDisplay} · Lighting: ${lightingDisplay}`),
    ...twoColLines(`Assets reported: ${assetsDisplay}`, "External records: Not connected"),
    "Assessment type: Synthetic non-salaried household demonstration",
    "",
    "02. DECLARED EARNED INCOME — SOURCE-BY-SOURCE LEDGER",
    DASH,
    tableRow("Income / expense description", "Monthly average", "12-month total"),
    DASH
  ];

  // F-01: Never print zero-income declaration label when ledger conflicts with it
  if (receipt.isZeroIncomeConflict) {
    lines.push(tableRow("CONFLICT: zero declared vs populated earned ledger", "BLOCKED", "Reconcile required"));
  } else if (d.hasNoEarnedIncome && receipt.incomeLines.length === 0) {
    lines.push(tableRow("Zero earned income explicitly declared", "KSh 0", "KSh 0"));
  } else if (receipt.incomeLines.length > 0) {
    receipt.incomeLines.forEach((line, idx) => {
      const months = Number(line.observationMonths) || 12;
      const gross = Number(line.grossReceivedKsh) || 0;
      const hasStock =
        line.openingStockKsh !== null ||
        line.closingStockKsh !== null ||
        (line.stockPurchasesKsh || 0) > 0 ||
        (line.costOfGoodsSoldKsh || 0) > 0;
      const descTitle = `${line.label || "Earned income source"} — gross receipts (${months} mo)`;

      lines.push(tableRow(descTitle, formatKsh(gross / months), formatKsh(gross)));

      if (hasStock) {
        const opening = Number(line.openingStockKsh) || 0;
        const purchases = Number(line.stockPurchasesKsh) || 0;
        const closing = Number(line.closingStockKsh) || 0;
        const cogs = Number(line.costOfGoodsSoldKsh) || 0;
        const otherOps = Number(line.operatingCostsKsh) || 0;
        const totalCosts = Number(line.costsKsh) || 0;
        const net = Number(line.netForObservationPeriodKsh) || 0;

        lines.push(tableRow("Opening stock (inventory at period start)", "—", formatKsh(opening)));
        lines.push(tableRow("Stock purchases during the period", formatKsh(purchases / months), formatKsh(purchases)));
        lines.push(tableRow("Less: closing stock (inventory at period end)", "—", formatSignedKsh(-closing)));
        lines.push(tableRow("COST OF GOODS SOLD", formatKsh(cogs / months), formatKsh(cogs)));
        lines.push(tableRow("Other direct operating costs", formatKsh(otherOps / months), formatKsh(otherOps)));
        lines.push(tableRow("TOTAL REPORTED OPERATING COSTS", formatSignedKsh(-totalCosts / months), formatSignedKsh(-totalCosts)));
        lines.push(tableRow("NET EARNED BUSINESS INCOME", formatKsh(net / months), formatKsh(net)));
      } else {
        const costs = Number(line.costsKsh) || 0;
        const net = Number(line.netForObservationPeriodKsh) || 0;
        if (costs > 0) {
          lines.push(tableRow("Direct operating costs", formatSignedKsh(-costs / months), formatSignedKsh(-costs)));
        }
        lines.push(
          tableRow(
            receipt.incomeLines.length > 1 ? `NET EARNED (${idx + 1})` : "NET EARNED INCOME",
            formatKsh(net / months),
            formatKsh(net)
          )
        );
      }
    });

    if (receipt.incomeLines.length > 1) {
      lines.push(DASH);
      lines.push(
        tableRow(
          "COMBINED RESOLVED NET EARNED INCOME",
          formatKsh(receipt.monthlyNetIncomeKsh),
          formatKsh(receipt.annualIncomeBaseKsh)
        )
      );
    }
  } else {
    lines.push(
      tableRow(
        "Direct monthly baseline (profile-only demo; no itemised ledger)",
        formatKsh(receipt.monthlyNetIncomeKsh),
        formatKsh(receipt.annualIncomeBaseKsh)
      )
    );
  }

  lines.push(DASH);

  // Inventory & net equations for primary stock source if applicable
  const firstStockLine = receipt.incomeLines.find(
    (l) => l.openingStockKsh !== null || l.closingStockKsh !== null || (l.stockPurchasesKsh || 0) > 0
  );
  if (firstStockLine) {
    const opening = Number(firstStockLine.openingStockKsh) || 0;
    const purchases = Number(firstStockLine.stockPurchasesKsh) || 0;
    const closing = Number(firstStockLine.closingStockKsh) || 0;
    const cogs = Number(firstStockLine.costOfGoodsSoldKsh) || 0;
    const otherOps = Number(firstStockLine.operatingCostsKsh) || 0;
    const totalCosts = Number(firstStockLine.costsKsh) || 0;
    const gross = Number(firstStockLine.grossReceivedKsh) || 0;
    const net = Number(firstStockLine.netForObservationPeriodKsh) || 0;

    lines.push("Inventory reconciliation formula:");
    lines.push("COGS = Opening Stock + Purchases − Closing Stock");
    lines.push(`COGS = ${formatKsh(opening)} + ${formatKsh(purchases)} − ${formatKsh(closing)} = ${formatKsh(cogs)}`);
    lines.push("Total operating costs = COGS + Other operating costs");
    lines.push(`Total operating costs = ${formatKsh(cogs)} + ${formatKsh(otherOps)} = ${formatKsh(totalCosts)}`);
    lines.push("Net earned business income = Gross receipts − Total operating costs");
    lines.push(`Net earned business income = ${formatKsh(gross)} − ${formatKsh(totalCosts)} = ${formatKsh(net)}`);
  } else if (receipt.incomeLines.length > 0) {
    lines.push(
      `Net earned income = Gross receipts (${formatKsh(receipt.totals.totalGrossAnnualKsh)}) − Operating costs (${formatKsh(
        receipt.totals.totalExpensesAnnualKsh
      )}) = ${formatKsh(receipt.totals.totalNetAnnualKsh)}`
    );
  }

  // Section 03: Other money and contextual financial information
  const remitVal =
    d.diasporaRemittances > 0 ? `${formatKsh(d.diasporaRemittances)} / month` : "KSh 0 reported";
  const aidVal = d.receivesAid ? "Yes (reported)" : "Not reported";
  const mpesaVal =
    d.grossMpesaMonthly != null ? `${formatKsh(d.grossMpesaMonthly)} / month` : "Not recorded";
  const balVal = d.avgRetainedBalance != null ? formatKsh(d.avgRetainedBalance) : "Not recorded";

  lines.push("");
  lines.push("03. OTHER MONEY AND CONTEXTUAL FINANCIAL INFORMATION");
  lines.push(DASH);
  lines.push(tableRow("Information item", "Reported value", "Treatment"));
  lines.push(DASH);
  if (receipt.otherLines.length > 0) {
    receipt.otherLines.forEach((l) => {
      const flowTreatment = l.requiresFlowReview
        ? "Pending manual review"
        : l.verificationProvenance === "DEMONSTRATION_ONLY"
          ? "Demo exclusion (synthetic only)"
          : l.bucket === "POLICY_REVIEW"
            ? "SHA policy review"
            : l.bucket === "FIDUCIARY_FLOW"
              ? "Custodial — excluded"
              : "Non-earned — excluded";
      lines.push(tableRow(`${l.label || l.sourceType}`, formatKsh(l.grossReceivedKsh), flowTreatment));
    });
  } else {
    lines.push(tableRow("Custodial / transfers / loans / savings", "No flow record", "Separately classified"));
  }
  lines.push(tableRow("Family / diaspora remittances (profile)", remitVal, "Policy review category"));
  lines.push(tableRow("Social assistance (profile)", aidVal, "Policy review category"));
  lines.push(tableRow("M-PESA transaction activity", mpesaVal, "Context only"));
  lines.push(tableRow("Average retained balance", balVal, "Liquidity context only"));
  lines.push(tableRow("Reported household assets", assetsDisplay, "Asset context only"));
  if ((d.fulizaDefaults || 0) > 0) {
    lines.push(tableRow("Fuliza defaults", `${d.fulizaDefaults} recorded`, "Debt / distress context only"));
  }
  if (d.hasSaccoAccount) {
    lines.push(
      tableRow(
        "SACCO account / share capital",
        d.saccoShareCapital ? formatKsh(d.saccoShareCapital) : "Active account",
        "Illiquid asset context only"
      )
    );
  }
  lines.push("M-PESA or bank descriptions alone do not prove economic nature; unclear flows require review.");
  lines.push("M-PESA activity and retained balances are NOT added to the earned-income base.");
  lines.push("No live KRA, NTSA, bank or mobile-network verification was connected.");

  // Section 04: Annualised Net Earned-Income Base
  const monthlyResolved = receipt.monthlyNetIncomeKsh;
  const annualBase = receipt.reconciliation.annualNetEarnedBase;
  const obsMonths = receipt.commonAssessmentPeriod?.observedMonths ?? null;
  lines.push("");
  lines.push("04. ANNUALISED NET EARNED-INCOME BASE");
  lines.push(DASH);
  if (receipt.isAssessmentBlocked || receipt.isContributionAvailable === false) {
    lines.push(kvLine("Final monthly net earned income:", "Pending review"));
    lines.push(kvLine("ANNUALISED NET EARNED-INCOME BASE (A):", "Pending review"));
  } else {
    lines.push(kvLine("Monthly resolved net earned income:", formatKsh(monthlyResolved)));
    lines.push(kvLine("Number of completed observation months:", obsMonths != null ? String(obsMonths) : "Not supplied"));
    lines.push(
      obsMonths === 12
        ? `Calculation: exact 12-month total = ${formatKsh(annualBase)} (monthly avg: ${formatKsh(monthlyResolved)})`
        : obsMonths != null
          ? `Annualisation: (${obsMonths}-month observed net ÷ ${obsMonths}) × 12 = ${formatKsh(annualBase)}`
          : `Observation period not supplied — annualised baseline = ${formatKsh(annualBase)} (illustrative)`
    );
    lines.push(kvLine("ANNUALISED NET EARNED-INCOME BASE (A):", formatKsh(annualBase)));
  }

  // Section 05: Household Adjustments and Policy Assumptions
  const col = receipt.colAdjustment;
  const dep = receipt.depAdjustment;
  const cheAdj = receipt.otherAdjustments.find((a) => a.category === "HEALTH");
  const disAdj = receipt.otherAdjustments.find((a) => a.category === "DISABILITY");
  const colSetting = experimentalEnabled
    ? col.isApplied
      ? "Enabled · experimental"
      : "Enabled · KSh 0"
    : "Disabled · experimental";
  const depSetting = experimentalEnabled
    ? dep.isApplied
      ? "Enabled · experimental"
      : "Not applied"
    : "Disabled · experimental";
  const cheSetting = experimentalEnabled
    ? cheAdj
      ? "Enabled · experimental"
      : "Not reported"
    : "Not reported / disabled";
  const disSetting = experimentalEnabled
    ? disAdj
      ? "Enabled · experimental"
      : "Not reported"
    : "Not reported / disabled";

  lines.push("");
  lines.push("05. HOUSEHOLD ADJUSTMENTS AND POLICY ASSUMPTIONS");
  lines.push(DASH);
  lines.push(tableRow("Adjustment", "Presentation setting", "Amount applied"));
  lines.push(DASH);
  lines.push(tableRow("Cost-of-living adjustment", colSetting, formatKsh(col.amount)));
  lines.push(tableRow("Dependency adjustment", depSetting, formatKsh(dep.amount)));
  lines.push(tableRow("Chronic illness adjustment", cheSetting, formatKsh(cheAdj?.amount || 0)));
  lines.push(tableRow("Disability adjustment", disSetting, formatKsh(disAdj?.amount || 0)));
  lines.push(tableRow("TOTAL POST-BASE ADJUSTMENTS (B)", "—", formatKsh(receipt.totalAdjustmentsKsh)));
  if (!experimentalEnabled) {
    lines.push("The baseline run intentionally excludes unapproved cost-of-living and dependency deductions.");
    lines.push("These experimental assumptions can be demonstrated separately and must be labelled as such.");
  } else {
    lines.push("WARNING: Experimental deductions are ENABLED for this scenario. They are NOT approved SHA policy.");
  }

  // Section 06: Adjusted Gross Income — Full Reconciliation
  const rec = receipt.reconciliation;
  lines.push("");
  lines.push("06. ADJUSTED GROSS INCOME — FULL RECONCILIATION");
  lines.push(DASH);
  if (receipt.isAssessmentBlocked || receipt.isContributionAvailable === false) {
    lines.push("ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED");
    lines.push("No final annual base, Adjusted Gross Income, or contribution has been calculated.");
  } else {
    lines.push(kvLine("Annualised net earned-income base (A):", formatKsh(rec.annualNetEarnedBase)));
    lines.push(kvLine("Less: total post-base adjustments (B):", `(${padLeft(formatKsh(receipt.totalAdjustmentsKsh), 11)})`));
    lines.push("                                                             ------------");
    lines.push(kvLine("Pre-floor adjusted income (A − B):", formatKsh(rec.preFloorAdjustedGrossIncome)));
    lines.push(kvLine("Zero-floor adjustment (if pre-floor amount is negative):", `+${formatKsh(rec.zeroFloorAdjustment)}`));
    lines.push("                                                             ------------");
    lines.push(kvLine("FINAL ADJUSTED GROSS INCOME (AGI):", formatKsh(rec.adjustedGrossIncomeKsh)));
    lines.push("");
    lines.push(
      kvLine(
        "Base reconciliation difference:",
        `${rec.baseReconciliationDifference != null ? formatKsh(rec.baseReconciliationDifference) : "Unavailable"} · ${rec.isReconciled === true && rec.baseReconciliationDifference === 0 ? "PASSED" : "UNVERIFIED"}`,
        81
      )
    );
    lines.push(
      kvLine(
        "Pre-floor reconciliation difference:",
        `${rec.preFloorReconciliationDifference != null ? formatKsh(rec.preFloorReconciliationDifference) : "Unavailable"} · ${rec.isReconciled === true && rec.preFloorReconciliationDifference === 0 ? "PASSED" : "UNVERIFIED"}`,
        81
      )
    );
    lines.push("AGI formula: max(0, annualised earned-income base − post-base adjustments)");
    lines.push(
      `AGI = max(0, ${formatKsh(rec.annualNetEarnedBase)} − ${formatKsh(receipt.totalAdjustmentsKsh)}) = ${formatKsh(
        rec.adjustedGrossIncomeKsh
      )}`
    );
  }

  // Section 07: Non-Salaried Contribution Calculation
  const c = receipt.contribution;
  lines.push("");
  lines.push("07. NON-SALARIED CONTRIBUTION CALCULATION");
  lines.push(DASH);
  if (receipt.isAssessmentBlocked || receipt.isContributionAvailable === false) {
    lines.push("ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED");
    lines.push("No final contribution amount has been calculated because one or more income classifications require review or calculation details are incomplete.");
    lines.push(DASH);
  } else {
    const monthlyRawStr = formatKshAmount(c.monthlyEquivalentBeforeFloor);
    const exactMonthlyStr = formatKshAmount(c.exactMonthlyEquivalent ?? c.finalMonthlyEquivalent);
    lines.push(kvLine("Adjusted Gross Income:", formatKshAmount(rec.adjustedGrossIncomeKsh)));
    lines.push(kvLine(`Annual contribution rate (${STATUTORY_CITATIONS.nonSalariedRate}):`, STATUTORY_CITATIONS.annualRatePct));
    lines.push(
      kvLine(
        `Annual contribution = ${formatKshAmount(rec.adjustedGrossIncomeKsh)} × ${STATUTORY_CITATIONS.annualRate} =`,
        formatKshAmount(c.annualContributionAtRate)
      )
    );
    lines.push(
      kvLine(
        `Monthly equivalent = ${formatKshAmount(c.annualContributionAtRate)} ÷ 12 =`,
        monthlyRawStr
      )
    );
    lines.push(kvLine(`Minimum monthly floor (${STATUTORY_CITATIONS.nonSalariedFloor}):`, `KSh ${STATUTORY_CITATIONS.monthlyFloorKsh}`));
    lines.push(
      `Floor test: ${monthlyRawStr} ${
        c.minimumContributionFloorApplied ? "<" : ">"
      } KSh 300 — minimum floor ${c.minimumContributionFloorApplied ? "APPLIED" : "NOT applied"}`
    );
    lines.push(DASH);
    lines.push(kvLine("CALCULATED ANNUAL REFERENCE (ILLUSTRATIVE):", formatKshAmount(authoritativeAnnualContrib)));
    lines.push(
      kvLine(
        isRoundedMonthly ? "APPROXIMATE MONTHLY EQUIVALENT (ROUNDED):" : "FINAL ILLUSTRATIVE MONTHLY CONTRIBUTION:",
        isRoundedMonthly ? `~${formatKsh(c.finalMonthlyEquivalent)} (exact: ${exactMonthlyStr})` : formatKsh(c.finalMonthlyEquivalent)
      )
    );
    if (isRoundedMonthly) {
      lines.push(
        `Rounding note: ${formatKshAmount(authoritativeAnnualContrib)}/year ÷ 12 = ${exactMonthlyStr}/mo (displayed as ~${formatKsh(c.finalMonthlyEquivalent)}/mo). Do not multiply ${formatKsh(c.finalMonthlyEquivalent)} × 12.`
      );
    }
    if (receipt.financialAssistanceBoundary?.requiresAssistanceDisclaimer) {
      lines.push(`Financial assistance qualification: ${receipt.financialAssistanceBoundary.obligationNotice}`);
    }
    lines.push(DASH);
  }

  // Section 08: Evidence, Review and Reconciliation Status
  const isBlocked = receipt.requiresManualReview || receipt.requiresPolicyDecision;
  lines.push("");
  lines.push("08. EVIDENCE, REVIEW AND RECONCILIATION STATUS");
  lines.push(DASH);
  lines.push("Income declaration: Member-reported synthetic data");
  lines.push(
    `Observation window: ${
      receipt.isZeroIncomeConflict
        ? "CONFLICT — zero-income declaration conflicts with populated earned-income ledger · BLOCKED"
        : d.hasNoEarnedIncome && receipt.incomeLines.length === 0
          ? "Explicit zero earned income declared (not independently verified)"
          : receipt.incomeLines.length === 0
            ? "Profile-only demonstration baseline (no itemised ledger window)"
            : receipt.status === "BLOCKED_EXTENDED_OBSERVATION_PERIOD" || receipt.status === "BLOCKED_SHORT_WINDOW_REVIEW" || receipt.status === "PROVISIONAL_DATES_MISSING"
              ? `${receipt.status} · REVIEW REQUIRED`
              : obsMonths != null
                ? `${obsMonths} completed months (${receipt.commonAssessmentPeriod?.startDate || "Not supplied"} to ${receipt.commonAssessmentPeriod?.endDate || "Not supplied"})${receipt.commonAssessmentPeriod?.isAnnualised ? "; annualised" : ""} · PASSED`
                : "Not supplied · INCOMPLETE"
    }`
  );
  lines.push(
    `Inventory accounting: ${
      receipt.hasInventoryReview
        ? "REVIEW REQUIRED"
        : firstStockLine
          ? "Resolved · PASSED"
          : "Not applicable (no inventory/resale stock reported)"
    }`
  );
  lines.push(
    `Duplicate / overlap checks: ${
      receipt.hasUnverifiedDuplicateOverlaps || receipt.duplicateRelationships?.length > 0
        ? `${receipt.duplicateRelationships.length} declared overlap claim(s) PENDING HUMAN REVIEW (KSh 0 deducted)`
        : "No blocking ledger flag"
    }`
  );
  lines.push(
    `Reimbursement reconciliation: ${
      receipt.hasUnresolvedReimbursements
        ? "Reconciliation required · BLOCKED"
        : "No unresolved reimbursement conflict"
    }`
  );
  lines.push("External verification: Not connected");
  lines.push(`Review / assistance pathway: ${receipt.reviewRoutingStatus || "NOT_REQUIRED"} (${receipt.assistancePathwayNotice || "Illustrative assistance pathway only — no actual CHP referral has been transmitted."})`);
  lines.push(`Manual review: ${isBlocked ? "Review flags present" : "No blocking income-ledger flag"}`);
  lines.push(`Financial assistance (Reg. 19): ${receipt.financialAssistanceSummary?.status || receipt.financialAssistanceStatus || "NOT_ASSESSED"} (Separate statutory process; not determined by this prototype)`);

  // Section 09: Payment Status — Not a Payment Receipt
  lines.push("");
  lines.push("09. PAYMENT STATUS — NOT A PAYMENT RECEIPT");
  lines.push(DASH);
  const boundary = receipt.financialAssistanceBoundary;
  const isReferenceOnlyObligation =
    boundary?.isGovernmentAssistanceApproved ||
    boundary?.isAssistanceDeterminationPending ||
    boundary?.isAssistanceRequested;
  const sec09Label = isReferenceOnlyObligation
    ? "Reference monthly equivalent (not out-of-pocket obligation):"
    : isRoundedMonthly
      ? "Approximate monthly equivalent:"
      : "Calculated monthly contribution:";
  lines.push(
    kvLine(
      sec09Label,
      receipt.isAssessmentBlocked || receipt.isContributionAvailable === false
        ? "Not determined — assessment pending review"
        : isRoundedMonthly
          ? `~${formatKsh(c.finalMonthlyEquivalent)} (exact: ${formatKshAmount(c.exactMonthlyEquivalent)})`
          : formatKsh(c.finalMonthlyEquivalent)
    )
  );
  if (!receipt.isAssessmentBlocked && isReferenceOnlyObligation) {
    lines.push(`Status note: ${boundary.obligationLabel}`);
  }
  lines.push("Payment initiated: NO");
  lines.push(kvLine("Payment remitted in this prototype:", "KSh 0.00"));
  lines.push("M-PESA confirmation: Not available");
  lines.push("Transaction reference: Not generated");
  lines.push("Payment status: NOT INITIATED");

  // Legal Notice
  lines.push("");
  lines.push(RULE);
  lines.push(centred("PROTOTYPE DISCLOSURE AND LEGAL NOTICE"));
  lines.push(RULE);
  lines.push("This is an illustrative calculation generated by an independent research prototype using synthetic");
  lines.push("data. It is not an official SHA assessment, demand note, invoice, statement of account or payment");
  lines.push(`receipt. The prototype (${receipt.model?.version || CURRENT_DECLARED_INCOME_MODEL_ID}) is not SHA’s operational Proxy Means Testing Instrument.`);
  lines.push("The prototype applies the statutory contribution-rate reference to an independently evaluated");
  lines.push("research AGI estimate. This estimate is not the SHA operational means-testing determination.");
  lines.push("Operating-cost treatment and experimental deductions require formal policy and legal validation.");
  lines.push(`${STATUTORY_CITATIONS.nonSalariedContribution} governs non-salaried household contributions (${STATUTORY_CITATIONS.annualRatePct} and KSh ${STATUTORY_CITATIONS.monthlyFloorKsh} monthly minimum);`);
  lines.push(`${STATUTORY_CITATIONS.financialAssistance} concerns financial assistance; ${STATUTORY_CITATIONS.meansTesting} governs means testing. The KSh ${STATUTORY_CITATIONS.monthlyFloorKsh}`);
  lines.push("minimum contribution does not itself establish indigence or approval for financial assistance.");
  lines.push("");
  lines.push(
    experimentalEnabled
      ? "Policy configuration note: Experimental household deductions were explicitly ENABLED for this run."
      : "Policy configuration note: Experimental household deductions are DISABLED for this baseline run."
  );
  lines.push(RULE);
  lines.push(centred("END OF STATEMENT — NOT AN OFFICIAL SHA DOCUMENT"));
  lines.push(RULE);

  return lines.join("\n");
}
