import React, { useState } from "react";
import { OPERATING_EXPENSE_CATEGORIES } from "../lib/household-income.js";
import { formatNumericKsh } from "../lib/contribution-calculation.js";
import {
  buildCorrectionDraft,
  computeDraftCostSummary,
  buildCorrectionPayload,
  resolveCorrectionComparisonDisplay
} from "./recalculate-correction.js";

export {
  buildCorrectionDraft,
  computeDraftCostSummary,
  buildCorrectionPayload,
  resolveCorrectionComparisonDisplay
};

/**
 * Deduplicated operating expense category options derived from the canonical
 * OPERATING_EXPENSE_CATEGORIES registry.
 */
export const OPERATING_EXPENSE_SELECT_OPTIONS = Object.freeze(
  Object.entries(OPERATING_EXPENSE_CATEGORIES)
    .filter(([code]) => code !== "STOCK_PURCHASES")
    .reduce((acc, [value, meta]) => {
      if (!acc.some((opt) => opt.label === meta.label)) {
        acc.push({ value, label: meta.label });
      }
      return acc;
    }, [])
);

export const ALL_EXPENSE_SELECT_OPTIONS = Object.freeze(
  Object.entries(OPERATING_EXPENSE_CATEGORIES).reduce((acc, [value, meta]) => {
    if (!acc.some((opt) => opt.label === meta.label)) {
      acc.push({ value, label: meta.label });
    }
    return acc;
  }, [])
);

function getSafeCategoryOptions(currentCategory, allowStockPurchases = false) {
  const base = allowStockPurchases
    ? ALL_EXPENSE_SELECT_OPTIONS
    : OPERATING_EXPENSE_SELECT_OPTIONS;
  if (
    currentCategory &&
    OPERATING_EXPENSE_CATEGORIES[currentCategory] &&
    !base.some((opt) => opt.value === currentCategory)
  ) {
    return [
      { value: currentCategory, label: OPERATING_EXPENSE_CATEGORIES[currentCategory].label },
      ...base
    ];
  }
  return base;
}

/**
 * Shared read-only contribution recalculation summary rendered in Challenge drawers.
 */
export function CorrectionComparisonSummary({ recalcResult }) {
  const display = resolveCorrectionComparisonDisplay(recalcResult);
  const memberReason = String(recalcResult?.explanation || "").trim();
  const evidenceRef = String(recalcResult?.evidenceRef || "").trim();

  if (!display.hasComparison) {
    return (
      <div className="challenge-recalc-box" style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
        <div style={{ fontSize: 12, color: "#475569" }}>
          Illustrative contribution comparison is unavailable for this recalculation result.
        </div>
        {recalcResult?.correctionReference && (
          <div style={{ fontSize: 12, color: "#64748b" }}>
            Local reference: <strong>{recalcResult.correctionReference}</strong> (awaiting human review)
          </div>
        )}
      </div>
    );
  }

  const badgeStyle =
    display.varianceDirection === "decrease"
      ? { background: "#ecfdf5", color: "#15803d" }
      : display.varianceDirection === "increase"
        ? { background: "#fef2f2", color: "#b91c1c" }
        : { background: "#f1f5f9", color: "#334155" };

  return (
    <div
      className="challenge-recalc-box"
      style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div>
          <span style={{ fontSize: 12, color: "#475569" }}>Original illustrative ref.: </span>
          <strong>
            {display.originalMonthly !== null
              ? `KSh ${formatNumericKsh(display.originalMonthly)}/mo`
              : "Unavailable"}
          </strong>
          <span style={{ margin: "0 8px" }}>→</span>
          <span style={{ fontSize: 12, color: "#475569" }}>Revised illustrative ref.: </span>
          <strong style={{ color: "#0284c7" }}>
            {display.revisedMonthly !== null
              ? `${display.revisedIsMonthlyRounded ? "~" : ""}KSh ${formatNumericKsh(display.revisedMonthly)}/mo`
              : "Unavailable"}
          </strong>
        </div>
        <span className="challenge-variance-badge" style={badgeStyle}>
          Variance: {display.varianceLabel}
        </span>
      </div>

      {(display.originalAnnual !== null || display.revisedAnnual !== null) && (
        <div style={{ fontSize: 12, color: "#475569" }}>
          Calculated annual reference (illustrative):{" "}
          <strong>
            {display.originalAnnual !== null ? `KSh ${formatNumericKsh(display.originalAnnual)}` : "Unavailable"}
          </strong>
          {" → "}
          <strong>
            {display.revisedAnnual !== null ? `KSh ${formatNumericKsh(display.revisedAnnual)}` : "Unavailable"}
          </strong>
          {" · "}
          <span>Illustrative recalculation only — not a payment demand or approved obligation.</span>
        </div>
      )}

      {display.explanationText && (
        <div style={{ fontSize: 12, color: "#334155", lineHeight: 1.45 }}>
          {display.explanationText}
        </div>
      )}

      {(memberReason || evidenceRef) && (
        <div style={{ fontSize: 12, color: "#475569", borderTop: "1px solid #cbd5e1", paddingTop: 6, lineHeight: 1.45 }}>
          {memberReason && (
            <div>
              <strong>Member explanation:</strong> {memberReason}
            </div>
          )}
          {evidenceRef && (
            <div>
              <strong>Member-supplied evidence reference:</strong> {evidenceRef}{" "}
              <span style={{ color: "#64748b" }}>(supporting information only — not independently verified)</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Shared component-level correction controls for both Appendix A1 and
 * the Workspace Calculation Receipt.
 */
export default function SourceCorrectionFields({
  source,
  draft,
  onChangeDraft,
  idPrefix = "corr",
  includeGross = true,
  originalGrossLabel = null
}) {
  const [confirmRemoveId, setConfirmRemoveId] = useState(null);
  if (!source || !draft) return null;

  const summary = computeDraftCostSummary(source, draft);
  const expenseRows = Array.isArray(draft.expenseRows) ? draft.expenseRows : [];

  const updateField = (field, value) => {
    onChangeDraft({ ...draft, [field]: value });
  };

  const updateExpenseRow = (rowId, field, value) => {
    const nextRows = expenseRows.map((row) =>
      row.id === rowId ? { ...row, [field]: value } : row
    );
    onChangeDraft({ ...draft, expenseRows: nextRows });
  };

  const addExpenseRow = () => {
    const suffix = `${Date.now().toString(36)}-${expenseRows.length + 1}`;
    const nextRows = [
      ...expenseRows,
      {
        id: `exp-added-${suffix}`,
        category: "OTHER_OPERATING",
        description: "",
        amountKsh: "0"
      }
    ];
    onChangeDraft({ ...draft, expenseRows: nextRows });
  };

  const removeExpenseRow = (rowId) => {
    const nextRows = expenseRows.filter((row) => row.id !== rowId);
    setConfirmRemoveId(null);
    onChangeDraft({ ...draft, expenseRows: nextRows });
  };

  const fieldStyle = { display: "flex", flexDirection: "column", gap: 4 };
  const inputStyle = {
    width: "100%",
    padding: "6px 8px",
    fontSize: 12,
    border: "1px solid #cbd5e1",
    borderRadius: 4,
    boxSizing: "border-box",
    background: "#ffffff"
  };
  const readonlyStyle = {
    ...inputStyle,
    background: "#f1f5f9",
    color: "#334155",
    fontWeight: 600
  };
  const labelStyle = { fontSize: 12, fontWeight: 600, color: "#1e293b" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {includeGross && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
          {originalGrossLabel && (
            <div style={fieldStyle}>
              <label style={labelStyle}>Original gross receipts</label>
              <input type="text" value={originalGrossLabel} readOnly style={readonlyStyle} />
            </div>
          )}
          <div style={fieldStyle}>
            <label htmlFor={`${idPrefix}-gross`} style={labelStyle}>
              Corrected gross receipts (KSh)
            </label>
            <input
              id={`${idPrefix}-gross`}
              type="text"
              inputMode="decimal"
              value={draft.grossReceipts}
              onChange={(e) => updateField("grossReceipts", e.target.value)}
              style={inputStyle}
            />
          </div>
        </div>
      )}

      {!summary.isStructuredCostSource ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
          <div style={fieldStyle}>
            <label htmlFor={`${idPrefix}-costs`} style={labelStyle}>
              Corrected total costs (KSh)
            </label>
            <input
              id={`${idPrefix}-costs`}
              type="text"
              inputMode="decimal"
              value={draft.aggregateCosts}
              onChange={(e) => updateField("aggregateCosts", e.target.value)}
              style={inputStyle}
            />
            <span style={{ fontSize: 12, color: "#475569" }}>
              Legacy scalar-cost source: enter the revised total directly. No stock or expense breakdown is fabricated.
            </span>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, border: "1px solid #cbd5e1", borderRadius: 6, padding: 12, background: "#f8fafc" }}>
          <div style={{ fontSize: 12, color: "#334155", lineHeight: 1.45 }}>
            <strong>Structured cost source:</strong> Update the underlying stock and/or expense items below. The aggregate total cost cannot be edited directly so cost categories and COGS are preserved.
          </div>

          {summary.hasInventoryStructure && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#0f172a" }}>Inventory &amp; Cost of Goods Sold (COGS)</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
                <div style={fieldStyle}>
                  <label htmlFor={`${idPrefix}-opening-stock`} style={labelStyle}>
                    Opening stock (KSh)
                  </label>
                  <input
                    id={`${idPrefix}-opening-stock`}
                    type="text"
                    inputMode="decimal"
                    value={draft.openingStock}
                    onChange={(e) => updateField("openingStock", e.target.value)}
                    style={inputStyle}
                  />
                </div>
                {!draft.hasMultipleStockPurchaseLines && (
                  <div style={fieldStyle}>
                    <label htmlFor={`${idPrefix}-stock-purchases`} style={labelStyle}>
                      Stock purchases (KSh)
                    </label>
                    <input
                      id={`${idPrefix}-stock-purchases`}
                      type="text"
                      inputMode="decimal"
                      value={draft.stockPurchases}
                      onChange={(e) => updateField("stockPurchases", e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                )}
                <div style={fieldStyle}>
                  <label htmlFor={`${idPrefix}-closing-stock`} style={labelStyle}>
                    Closing stock (KSh)
                  </label>
                  <input
                    id={`${idPrefix}-closing-stock`}
                    type="text"
                    inputMode="decimal"
                    value={draft.closingStock}
                    onChange={(e) => updateField("closingStock", e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <div style={fieldStyle}>
                  <label htmlFor={`${idPrefix}-derived-cogs`} style={labelStyle}>
                    Derived COGS (read-only)
                  </label>
                  <input
                    id={`${idPrefix}-derived-cogs`}
                    type="text"
                    readOnly
                    value={
                      summary.cogsInvalid
                        ? "Invalid (closing > opening + purchases)"
                        : summary.derivedCogs !== null
                          ? `KSh ${formatNumericKsh(summary.derivedCogs)}`
                          : "—"
                    }
                    style={{
                      ...readonlyStyle,
                      color: summary.cogsInvalid ? "#b91c1c" : "#334155"
                    }}
                  />
                </div>
              </div>
              {draft.hasMultipleStockPurchaseLines && (
                <div style={{ fontSize: 12, color: "#475569" }}>
                  This source has multiple stock purchase lines. Edit each purchase line individually in the expense list below.
                </div>
              )}
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "#0f172a" }}>
                {draft.hasMultipleStockPurchaseLines
                  ? "Itemised stock purchases & operating expenses"
                  : "Itemised operating expenses"}
              </span>
              <button
                type="button"
                className="challenge-btn"
                id={`${idPrefix}-add-expense`}
                onClick={addExpenseRow}
              >
                + Add expense row
              </button>
            </div>

            {expenseRows.length === 0 ? (
              <div style={{ fontSize: 12, color: "#64748b" }}>
                No operating expense rows listed. Add a row above if applicable.
              </div>
            ) : (
              expenseRows.map((row, idx) => {
                const options = getSafeCategoryOptions(
                  row.category,
                  draft.hasMultipleStockPurchaseLines
                );
                return (
                  <div
                    key={row.id}
                    data-expense-row={row.id}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(150px, 1.2fr) minmax(130px, 1.2fr) minmax(100px, 0.8fr) auto",
                      gap: 8,
                      alignItems: "end",
                      background: "#ffffff",
                      border: "1px solid #e2e8f0",
                      borderRadius: 4,
                      padding: 8
                    }}
                  >
                    <div style={fieldStyle}>
                      <label htmlFor={`${idPrefix}-exp-cat-${idx}`} style={labelStyle}>
                        Category
                      </label>
                      <select
                        id={`${idPrefix}-exp-cat-${idx}`}
                        value={row.category}
                        onChange={(e) => updateExpenseRow(row.id, "category", e.target.value)}
                        style={inputStyle}
                      >
                        {options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div style={fieldStyle}>
                      <label htmlFor={`${idPrefix}-exp-desc-${idx}`} style={labelStyle}>
                        Description
                      </label>
                      <input
                        id={`${idPrefix}-exp-desc-${idx}`}
                        type="text"
                        value={row.description}
                        placeholder="Optional note"
                        onChange={(e) => updateExpenseRow(row.id, "description", e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                    <div style={fieldStyle}>
                      <label htmlFor={`${idPrefix}-exp-amt-${idx}`} style={labelStyle}>
                        Amount (KSh)
                      </label>
                      <input
                        id={`${idPrefix}-exp-amt-${idx}`}
                        type="text"
                        inputMode="decimal"
                        value={row.amountKsh}
                        onChange={(e) => updateExpenseRow(row.id, "amountKsh", e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 4 }}>
                      {confirmRemoveId === row.id ? (
                        <>
                          <button
                            type="button"
                            className="challenge-btn"
                            id={`${idPrefix}-exp-confirm-remove-${idx}`}
                            style={{ color: "#b91c1c", borderColor: "#fca5a5" }}
                            onClick={() => removeExpenseRow(row.id)}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="challenge-btn"
                            onClick={() => setConfirmRemoveId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="challenge-btn"
                          id={`${idPrefix}-exp-remove-${idx}`}
                          onClick={() => setConfirmRemoveId(row.id)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div style={{ ...fieldStyle, maxWidth: 320 }}>
            <label htmlFor={`${idPrefix}-total-costs`} style={labelStyle}>
              Calculated total costs (read-only)
            </label>
            <input
              id={`${idPrefix}-total-costs`}
              type="text"
              readOnly
              value={
                summary.totalCalculatedCosts !== null
                  ? `KSh ${formatNumericKsh(summary.totalCalculatedCosts)}`
                  : "Incomplete or invalid component"
              }
              style={readonlyStyle}
            />
            <span style={{ fontSize: 12, color: "#475569" }}>
              Calculated automatically from the stock and expense entries above.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
