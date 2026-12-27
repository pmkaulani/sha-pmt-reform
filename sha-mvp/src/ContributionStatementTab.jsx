import { useState } from "react";
import { Printer, CheckCircle2, AlertTriangle, CreditCard, ShieldAlert } from "lucide-react";
import { STATUTORY_CITATIONS } from "./lib/statutory-citations.js";
import {
  resolveAssessmentContribution,
  resolveFinancialAssistanceBoundary,
  formatNumericKsh
} from "./lib/contribution-calculation.js";

function money(val) {
  return formatNumericKsh(val);
}

export default function ContributionStatementTab({ results, demoPaymentEntries = [], onAddDemoPayment }) {
  const [payAmount, setPayAmount] = useState("");
  const [payChannel, setPayChannel] = useState("M-Pesa (Demo)");
  const [payNotes, setPayNotes] = useState("");
  const [receiptMsg, setReceiptMsg] = useState("");

  if (!results || !results.next) {
    return (
      <div style={{ padding: 24, textAlign: "center", color: "#64748B" }}>
        No assessment results available. Please run an assessment first.
      </div>
    );
  }

  const d = results.d || {};
  const next = results.next || {};
  const breakdown = next.calculationBreakdown || {
    annualBaseTotal: next.estimatedAnnualIncome || 0,
    annualBaseItems: [
      {
        description: "Declared net earned household income (annualised)",
        amount: next.estimatedAnnualIncome || 0,
        type: "DECLARED_EARNED_INCOME",
        explanation: "Average monthly net earnings × 12 months"
      }
    ],
    postBaseDeductions: next.deductions || [],
    totalPostBaseDeductions: (next.deductions || []).reduce((s, x) => s + (x.amount || 0), 0),
    preFloorAdjustedGrossIncome: (next.estimatedAnnualIncome || 0) - (next.deductions || []).reduce((s, x) => s + (x.amount || 0), 0),
    zeroFloorAdjustment: Math.max(0, -((next.estimatedAnnualIncome || 0) - (next.deductions || []).reduce((s, x) => s + (x.amount || 0), 0))),
    adjustedGrossIncome: next.adjustedGrossIncome || 0,
    reconciliation: {
      annualBaseTotal: next.estimatedAnnualIncome || 0,
      annualBaseSum: next.estimatedAnnualIncome || 0,
      baseReconciliationDifference: null,
      totalPostBaseDeductions: (next.deductions || []).reduce((s, x) => s + (x.amount || 0), 0),
      expectedPreFloorAGI: (next.estimatedAnnualIncome || 0) - (next.deductions || []).reduce((s, x) => s + (x.amount || 0), 0),
      preFloorAdjustedGrossIncome: (next.estimatedAnnualIncome || 0) - (next.deductions || []).reduce((s, x) => s + (x.amount || 0), 0),
      preFloorReconciliationDifference: null,
      zeroFloorAdjustment: Math.max(0, -((next.estimatedAnnualIncome || 0) - (next.deductions || []).reduce((s, x) => s + (x.amount || 0), 0))),
      expectedAGI: next.adjustedGrossIncome || 0,
      adjustedGrossIncome: next.adjustedGrossIncome || 0,
      isReconciled: false,
    },
    notes: []
  };

  const snap = d.incomeAssessmentSnapshot || {};
  const isAssessmentBlocked =
    snap.calculationStatus === "BLOCKED_MANUAL_REVIEW" ||
    snap.calculationStatus === "BLOCKED_ZERO_INCOME_CONFLICT" ||
    snap.calculationStatus === "BLOCKED_EXTENDED_OBSERVATION_PERIOD" ||
    snap.calculationStatus === "BLOCKED_SHORT_WINDOW_REVIEW" ||
    snap.calculationStatus === "PROVISIONAL_DATES_MISSING" ||
    snap.calculationStatus === "VALIDATION_FAILED" ||
    snap.calculationStatus === "BLOCKED_PERIOD_ALIGNMENT" ||
    snap.canPopulatePrototypeEarnedIncomeBase === false ||
    snap.requiresManualReview === true ||
    snap.requiresPolicyDecision === true;

  const rec = breakdown.reconciliation || {};
  const sessionReference = results.auditRecord?.localAssessmentId || "LOCAL-DEMO-SESSION";
  const resolvedContribution = resolveAssessmentContribution(next, {
    isBlocked: isAssessmentBlocked
  });
  const assistanceBoundary = resolveFinancialAssistanceBoundary(next, d, {
    isBlocked: isAssessmentBlocked
  });
  const monthlyDue = resolvedContribution.finalMonthlyEquivalent;
  const authoritativeAnnual = resolvedContribution.authoritativeAnnualContribution;
  const isContributionUnavailable =
    isAssessmentBlocked || !resolvedContribution.isAvailable || monthlyDue === null;
  const isReconciled =
    !isAssessmentBlocked &&
    rec.isReconciled === true &&
    Number.isFinite(rec.baseReconciliationDifference) &&
    Number.isFinite(rec.preFloorReconciliationDifference) &&
    rec.baseReconciliationDifference === 0 &&
    rec.preFloorReconciliationDifference === 0;

  const handleRecordPayment = (e) => {
    e.preventDefault();
    const amountNum = parseFloat(payAmount || monthlyDue);
    if (isNaN(amountNum) || amountNum <= 0) {
      setReceiptMsg("Please enter a valid positive payment amount.");
      return;
    }

    if (onAddDemoPayment) {
      onAddDemoPayment({
        amount: amountNum,
        channel: payChannel,
        notes: payNotes.trim()
      });
      setPayAmount("");
      setPayNotes("");
      setReceiptMsg(`Unverified demonstration entry of KSh ${money(amountNum)} recorded in browser session.`);
      setTimeout(() => setReceiptMsg(""), 4000);
    }
  };

  const printStatement = () => {
    window.print();
  };

  return (
    <div className="statement-container" style={{ display: "grid", gap: 24, maxWidth: 960, margin: "0 auto" }}>
      <style>{`
        @media print {
          body { background: #FFFFFF !important; color: #000000 !important; }
          .no-print { display: none !important; }
          .statement-card { border: 1px solid #94A3B8 !important; box-shadow: none !important; }
          .statement-header { border-bottom: 2px solid #000000 !important; }
          @page { size: A4 portrait; margin: 12mm; }
        }
        .statement-card {
          background: #FFFFFF;
          border: 1px solid #CBD5E1;
          border-radius: 10px;
          padding: 24px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.05);
        }
        .table-custom {
          width: 100%;
          border-collapse: collapse;
          margin-top: 10px;
          font-size: 13px;
        }
        .table-custom th {
          background: #F1F5F9;
          color: #334155;
          text-align: left;
          padding: 8px 12px;
          font-weight: 600;
          border-bottom: 2px solid #CBD5E1;
        }
        .table-custom td {
          padding: 9px 12px;
          border-bottom: 1px solid #E2E8F0;
          color: #0F172A;
        }
        .table-custom tr:last-child td {
          border-bottom: none;
        }
      `}</style>

      {/* Action / Print Bar */}
      <div className="no-print" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#FFFFFF", padding: "14px 20px", borderRadius: 8, border: "1px solid #E2E8F0" }}>
        <div>
          <span style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>Itemised Member Contribution Statement (Prototype)</span>
          <span style={{ marginLeft: 8, fontSize: 12, color: "#64748B" }}>Demonstration document</span>
        </div>
        <button
          onClick={printStatement}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "9px 16px",
            background: "#0284C7",
            color: "#FFFFFF",
            border: "none",
            borderRadius: 6,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          <Printer size={16} /> Print Statement (A4)
        </button>
      </div>

      {/* Main Printable Statement Document */}
      <div className="statement-card">
        {/* Prominent Prototype Banner */}
        <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 6, padding: "10px 14px", marginBottom: 16, display: "flex", alignItems: "center", gap: 10 }}>
          <ShieldAlert size={18} color="#DC2626" style={{ flexShrink: 0 }} />
          <div style={{ fontSize: 12, fontWeight: 700, color: "#991B1B", textTransform: "uppercase", letterSpacing: "0.5px" }}>
            PROTOTYPE DEMONSTRATION ONLY — NOT AN SHA-ISSUED STATEMENT
          </div>
        </div>

        {/* Document Header */}
        <div className="statement-header" style={{ borderBottom: "2px solid #0F172A", paddingBottom: 16, marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#0F172A", letterSpacing: "-0.3px", textTransform: "uppercase" }}>
                SHA PMT Reform Evaluation Prototype
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#0284C7", marginTop: 2 }}>
                Taarifa ya Michango ya Mwanachama — Illustrative Member Contribution Statement
              </div>
              <div style={{ fontSize: 12, color: "#64748B", marginTop: 4 }}>
                { `Proposed AGI Rules Engine Evaluation (${next.modelVersion || results.auditRecord?.algorithmVersion || "Research Prototype"})` }
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ display: "inline-block", padding: "4px 10px", background: "#FEF3C7", border: "1px solid #F59E0B", borderRadius: 4, fontSize: 11, fontWeight: 700, color: "#92400E" }}>
                UNVERIFIED PROTOTYPE EVALUATION
              </div>
              <div style={{ fontSize: 11, color: "#64748B", marginTop: 6 }}>
                Session Reference: <strong style={{ color: "#0F172A" }}>{sessionReference}</strong>
              </div>
              <div style={{ fontSize: 11, color: "#64748B" }}>
                Date: {new Date().toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "numeric" })}
              </div>
            </div>
          </div>
        </div>

        {/* Provisional Policy Decision Callout */}
        {d.incomeAssessmentSnapshot?.requiresPolicyDecision && (
          <div style={{ background: "#FFFBEB", border: "1px solid #FCD34D", borderRadius: 6, padding: "10px 14px", marginBottom: 16, display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 10, fontWeight: 800, padding: "2px 8px", background: "#D97706", color: "#FFF", borderRadius: 4 }}>
              PROVISIONAL_PENDING_POLICY
            </span>
            <div style={{ fontSize: 12, color: "#92400E" }}>
              <strong>Policy Decision Required:</strong> Household declared transfers, remittances or social assistance. {d.incomeAssessmentSnapshot.policyDecisionSummary || "Treatment in means-testing requires SHA policy determination."} Output is provisional and non-binding.
            </div>
          </div>
        )}

        {/* Provisional Short Window Extrapolation Callout */}
        {d.incomeAssessmentSnapshot?.hasProvisionalShortWindowSources && (
          <div style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: 6, padding: "10px 14px", marginBottom: 16, display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 10, fontWeight: 800, padding: "2px 8px", background: "#DC2626", color: "#FFF", borderRadius: 4 }}>
              PROVISIONAL_SHORT_WINDOW_EXTRAPOLATION
            </span>
            <div style={{ fontSize: 12, color: "#991B1B" }}>
              <strong>Provisional Short-Window Extrapolation:</strong> Household reported income sources observed over fewer than 12 months (3–11 months). Annualisation is an uncalibrated provisional extrapolation and cannot be treated as an official binding SHA determination.
            </div>
          </div>
        )}

        {/* Member Profile Snapshot */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, background: "#F8FAFC", padding: 14, borderRadius: 8, border: "1px solid #E2E8F0", marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#64748B", textTransform: "uppercase" }}>County of Residence</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>{d.county || "Not specified"}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#64748B", textTransform: "uppercase" }}>Household Composition</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>{d.householdSize || 1} members (Head: {d.headAge || "—"} yrs, {d.headGender || "—"})</div>
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#64748B", textTransform: "uppercase" }}>Prototype Tier Classification</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: next.minimumContributionFloorApplied ? "#059669" : "#0284C7" }}>
              {next.minimumContributionFloorApplied ? `Minimum Contribution Assessment (${STATUTORY_CITATIONS.nonSalariedFloor} Minimum Rule: KSh ${STATUTORY_CITATIONS.monthlyFloorKsh} Floor)` : `Standard Assessment Tier (${next.tier || "Standard"})`}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#64748B", textTransform: "uppercase" }}>
              {isContributionUnavailable ? "ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED" : "Illustrative Annual & Monthly Equivalent"}
            </div>
            {isContributionUnavailable ? (
              <>
                <div style={{ fontSize: 15, fontWeight: 800, color: "#991B1B" }}>
                  Not determined — assessment pending review
                </div>
                <div style={{ fontSize: 11, color: "#991B1B" }}>
                  ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED. No final contribution amount has been calculated because one or more income classifications require review or calculation data is incomplete.
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 16, fontWeight: 800, color: next.minimumContributionFloorApplied ? "#059669" : "#0F172A" }}>
                  {authoritativeAnnual != null ? `KSh ${money(authoritativeAnnual)}/yr` : "Pending"}
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#0F172A" }}>
                  {resolvedContribution.isMonthlyEquivalentRounded
                    ? `≈ KSh ${money(monthlyDue)}/mo (exact KSh ${money(resolvedContribution.exactMonthlyEquivalent)}/mo · do not multiply × 12)`
                    : `KSh ${money(monthlyDue)}/mo`}
                </div>
                {assistanceBoundary.requiresAssistanceDisclaimer && (
                  <div style={{ fontSize: 11, color: "#92400E", marginTop: 4, fontWeight: 600 }}>
                    {assistanceBoundary.obligationLabel}
                  </div>
                )}
                <div style={{ fontSize: 10, color: "#64748B" }}>
                  Unverified model assumption · In-memory only
                </div>
              </>
            )}
          </div>
        </div>

        {/* Section 1: Annual Earned Income Base */}
        <div style={{ marginBottom: 22 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#0F172A", textTransform: "uppercase", letterSpacing: "0.4px", borderBottom: "1px solid #E2E8F0", paddingBottom: 6 }}>
            1. Declared Household Net Earned Income Base (Prototype Input)
          </div>
          <table className="table-custom">
            <thead>
              <tr>
                <th>Description</th>
                <th>Category</th>
                <th>Basis / Frequency</th>
                <th style={{ textAlign: "right" }}>Annual Amount (KSh)</th>
              </tr>
            </thead>
            <tbody>
              {breakdown.annualBaseItems.map((item, idx) => (
                <tr key={idx}>
                  <td style={{ fontWeight: 600 }}>{item.description}</td>
                  <td><span style={{ fontSize: 11, padding: "2px 6px", background: "#E0F2FE", color: "#0369A1", borderRadius: 4 }}>{item.type}</span></td>
                  <td style={{ color: "#64748B", fontSize: 12 }}>{item.explanation}</td>
                  <td style={{ textAlign: "right", fontWeight: 700 }}>{money(item.amount)}</td>
                </tr>
              ))}
              <tr style={{ background: "#F8FAFC", fontWeight: 700 }}>
                <td colSpan={3}>Total Annual Earned Income Base (A)</td>
                <td style={{ textAlign: "right", color: "#0284C7" }}>KSh {money(breakdown.annualBaseTotal)}</td>
              </tr>
            </tbody>
          </table>
          <div style={{ fontSize: 11, color: "#64748B", marginTop: 4, fontStyle: "italic" }}>
            * Calculation integrity principle: Capital assets (vehicles, land, livestock), transaction velocity, and debt are treated as contextual verification signals and are NOT added to the earned income base.
          </div>
          {d.incomeAssessmentSnapshot && Array.isArray(d.incomeAssessmentSnapshot.lines) && d.incomeAssessmentSnapshot.lines.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", textTransform: "uppercase", letterSpacing: "0.4px", marginBottom: 6 }}>
                Itemised Reported Income & Financial Flows ({d.incomeAssessmentSnapshot.lines.length} sources)
              </div>
              <table className="table-custom">
                <thead>
                  <tr>
                    <th>Source Type</th>
                    <th>Classification</th>
                    <th>Observed Period</th>
                    <th style={{ textAlign: "right" }}>Reported Gross (KSh)</th>
                    <th style={{ textAlign: "right" }}>Operating Costs (KSh)</th>
                    <th style={{ textAlign: "right" }}>Reported Net (KSh)</th>
                  </tr>
                </thead>
                <tbody>
                  {d.incomeAssessmentSnapshot.lines.map((ln, lIdx) => (
                    <tr key={lIdx}>
                      <td style={{ fontWeight: 600 }}>{ln.label}</td>
                      <td>
                        <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, background: ln.bucket === "EARNED" ? "#ECFDF5" : ln.requiresFlowReview ? "#FEE2E2" : "#FEF3C7", color: ln.bucket === "EARNED" ? "#065F46" : ln.requiresFlowReview ? "#991B1B" : "#92400E" }}>
                          {ln.bucket === "EARNED"
                            ? (ln.isDeclaredDuplicate
                                ? "Declared overlap (Pending review)"
                                : (ln.countedInEarnedIncome ? "Counted in Earned Base" : "Excluded"))
                            : `${ln.classificationCode || ln.bucket}${ln.verificationProvenance === "DEMONSTRATION_ONLY" ? " (Synthetic demo only)" : ""}`}
                        </span>
                        {ln.treatmentExplanation && (
                          <div style={{ fontSize: 10, color: "#64748B", marginTop: 2 }}>{ln.treatmentExplanation}</div>
                        )}
                      </td>
                      <td style={{ color: "#64748B", fontSize: 12 }}>{ln.observationMonths} months {ln.isSeasonal ? "(Seasonal)" : ""}</td>
                      <td style={{ textAlign: "right" }}>{money(ln.totalReceivedKsh)}</td>
                      <td style={{ textAlign: "right", color: ln.totalReportedCostsKsh > 0 ? "#DC2626" : "#64748B" }}>
                        {ln.totalReportedCostsKsh > 0 ? `- ${money(ln.totalReportedCostsKsh)}` : "—"}
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{money(ln.reportedNetKsh)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Section 2: Illustrative Household Adjustments */}
        <div style={{ marginBottom: 22 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#0F172A", textTransform: "uppercase", letterSpacing: "0.4px", borderBottom: "1px solid #E2E8F0", paddingBottom: 6 }}>
            2. Illustrative household adjustments used by this prototype
          </div>
          <table className="table-custom">
            <thead>
              <tr>
                <th>Illustrative Adjustment</th>
                <th>Category</th>
                <th>Model Assumption / Basis</th>
                <th style={{ textAlign: "right" }}>Annual Amount (KSh)</th>
              </tr>
            </thead>
            <tbody>
              {breakdown.postBaseDeductions.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: "center", color: "#94A3B8" }}>No post-base adjustments applied by this prototype scenario.</td>
                </tr>
              ) : (
                breakdown.postBaseDeductions.map((ded, idx) => (
                  <tr key={idx}>
                    <td style={{ fontWeight: 600 }}>{ded.name}</td>
                    <td><span style={{ fontSize: 11, padding: "2px 6px", background: "#FEF3C7", color: "#92400E", borderRadius: 4 }}>ILLUSTRATIVE_ADJUSTMENT</span></td>
                    <td style={{ color: "#64748B", fontSize: 12 }}>{ded.reason || ded.explanation}</td>
                    <td style={{ textAlign: "right", fontWeight: 700, color: "#DC2626" }}>- {money(ded.amount)}</td>
                  </tr>
                ))
              )}
              <tr style={{ background: "#F8FAFC", fontWeight: 700 }}>
                <td colSpan={3}>Total Illustrative Adjustments (B)</td>
                <td style={{ textAlign: "right", color: "#DC2626" }}>- KSh {money(breakdown.totalPostBaseDeductions)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Section 3: Mathematical Reconciliation Summary */}
        <div style={{ marginBottom: 22, background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#0F172A", textTransform: "uppercase", letterSpacing: "0.4px", marginBottom: 10 }}>
            3. Net Calculation Reconciliation
          </div>
          {isContributionUnavailable ? (
            <div style={{ padding: 12, borderRadius: 6, background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B", fontSize: 12 }}>
              <strong>ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED:</strong> No final contribution amount has been calculated because one or more income classifications require review or calculation details are incomplete.
            </div>
          ) : (
            <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 12 }}>
            <div style={{ background: "#FFFFFF", padding: 12, borderRadius: 6, border: "1px solid #E2E8F0" }}>
              <div style={{ fontSize: 11, color: "#64748B" }}>Annual Base Total (A)</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: "#0F172A" }}>KSh {money(rec.annualBaseTotal)}</div>
            </div>
            <div style={{ background: "#FFFFFF", padding: 12, borderRadius: 6, border: "1px solid #E2E8F0" }}>
              <div style={{ fontSize: 11, color: "#64748B" }}>Less Adjustments (B)</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: "#DC2626" }}>- KSh {money(rec.totalPostBaseDeductions)}</div>
            </div>
            <div style={{ background: "#FFFFFF", padding: 12, borderRadius: 6, border: "1px solid #E2E8F0" }}>
              <div style={{ fontSize: 11, color: "#64748B" }}>Pre-Floor Net Amount</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: rec.preFloorAdjustedGrossIncome < 0 ? "#DC2626" : "#0F172A" }}>
                KSh {money(rec.preFloorAdjustedGrossIncome)}
              </div>
            </div>
            <div style={{ background: "#FFFFFF", padding: 12, borderRadius: 6, border: "1px solid #E2E8F0" }}>
              <div style={{ fontSize: 11, color: "#64748B" }}>Zero-Floor Adjustment</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: rec.zeroFloorAdjustment > 0 ? "#059669" : "#64748B" }}>
                + KSh {money(rec.zeroFloorAdjustment)}
              </div>
            </div>
            <div style={{ background: "#FFFFFF", padding: 12, borderRadius: 6, border: "2px solid #0284C7" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#0284C7", textTransform: "uppercase" }}>Adjusted Gross Income (AGI)</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#0284C7" }}>KSh {money(rec.adjustedGrossIncome)}</div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, borderTop: "1px solid #E2E8F0", paddingTop: 10 }}>
            {isReconciled ? (
              <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#059669", fontSize: 12, fontWeight: 600 }}>
                <CheckCircle2 size={16} />
                Mathematical Reconciliation Verified: Base Diff = {rec.baseReconciliationDifference} · Pre-Floor Diff = {rec.preFloorReconciliationDifference} (Independent Arithmetic Checked)
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#DC2626", fontSize: 12, fontWeight: 600 }}>
                <AlertTriangle size={16} />
                Reconciliation Unavailable or Discrepancy: Base Diff = {rec.baseReconciliationDifference ?? "N/A"} · Pre-Floor Diff = {rec.preFloorReconciliationDifference ?? "N/A"}
              </div>
            )}
            <div style={{ fontSize: 12, color: "#475569" }}>
              Statutory Contribution Reference ({STATUTORY_CITATIONS.nonSalariedContribution}, read with {STATUTORY_CITATIONS.meansTesting}): <strong>{STATUTORY_CITATIONS.annualRatePct} of evaluated income</strong> = <strong>{authoritativeAnnual != null ? `KSh ${money(authoritativeAnnual)}/yr` : "Not determined"}</strong> ({resolvedContribution.isMonthlyEquivalentRounded ? `≈ KSh ${money(monthlyDue)}/mo approx., exact KSh ${money(resolvedContribution.exactMonthlyEquivalent)}/mo — do not multiply rounded monthly by 12` : `KSh ${money(monthlyDue)}/mo`}; KSh {STATUTORY_CITATIONS.monthlyFloorKsh}/mo minimum floor).
              {assistanceBoundary.requiresAssistanceDisclaimer ? ` ${assistanceBoundary.obligationNotice}` : ""}
            </div>
          </div>
          </>
          )}
        </div>

        {/* Section 4: Contextual Information */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#475569", textTransform: "uppercase", letterSpacing: "0.4px", marginBottom: 6 }}>
            4. Contextual Information Supplied to the Demonstration
          </div>
          <div style={{ fontSize: 12, color: "#64748B", lineHeight: 1.6, background: "#F1F5F9", padding: 12, borderRadius: 6 }}>
            <div>• <strong>Review &amp; Assistance Status:</strong> {next.reviewRoutingStatus === "MEMBER_ASSISTANCE_REQUESTED" || next.memberAssistanceRequested ? `Member assistance requested (${next.assistancePathwayNotice || "Illustrative assistance pathway only — no actual CHP referral has been transmitted."})` : next.reviewRoutingStatus === "MANUAL_REVIEW_REQUIRED" ? "Unresolved income classification or evidence review required (no external CHP referral transmitted)." : next.reviewRoutingStatus === "EVIDENCE_UNAVAILABLE" ? "Evidence unavailable for some items (recorded neutrally; no external CHP referral transmitted)." : "No automatic field referral triggered (external CHP referral service not connected)."}</div>
            <div>• <strong>Financial Assistance ({STATUTORY_CITATIONS.financialAssistance}):</strong> {next.financialAssistanceSummary?.status || next.financialAssistanceStatus || "NOT_ASSESSED"} — Not assessed by this prototype (separate statutory process; KSh {STATUTORY_CITATIONS.monthlyFloorKsh} floor under {STATUTORY_CITATIONS.nonSalariedFloor} is not an indigence determination).</div>
            <div>• <strong>Observation Window:</strong> {snap.commonAssessmentPeriod?.label || `${snap.commonAssessmentPeriod?.startDate || "—"} to ${snap.commonAssessmentPeriod?.endDate || "—"}`} ({snap.observedMonths ?? snap.commonAssessmentPeriod?.windowMonths ?? "—"} months observed{snap.isAnnualised ? "; annualised to 12 months" : ""}).</div>
            <div>• <strong>Evidence Status:</strong> Member-reported (The prototype has no live agency verification or calibrated statistical confidence interval).</div>
            <div>• <strong>Household Earner Context:</strong> {d.isSeasonalWorker ? "Seasonal worker baseline applied to avoid peak harvest extrapolation." : "Non-seasonal declaration."}</div>
          </div>
        </div>

        {/* Prototype Legal Notice */}
        <div style={{ borderTop: "1px dashed #CBD5E1", paddingTop: 12, fontSize: 11, color: "#64748B", lineHeight: 1.5 }}>
          <strong>PROTOTYPE DEMONSTRATION NOTICE:</strong> This document is an illustrative output produced solely for technical demonstration and policy evaluation of the proposed AGI rules engine. The prototype applies the statutory contribution-rate reference to an independently evaluated research AGI estimate. This estimate is not the SHA operational means-testing determination. While the {STATUTORY_CITATIONS.annualRatePct} annual rate and KSh {STATUTORY_CITATIONS.monthlyFloorKsh}/mo floor reflect statutory reference parameters under {STATUTORY_CITATIONS.nonSalariedContribution} of the {STATUTORY_CITATIONS.regulationsTitle} ({STATUTORY_CITATIONS.legalNotice}) for non-salaried households, this prototype does NOT implement or represent the official means-testing instrument under {STATUTORY_CITATIONS.meansTesting}. Note: Applying the KSh {STATUTORY_CITATIONS.monthlyFloorKsh} minimum contribution rule under {STATUTORY_CITATIONS.nonSalariedFloor} does not constitute a determination of indigence or an approval for financial assistance under {STATUTORY_CITATIONS.financialAssistance}. All income estimations, illustrative deductions, and model rules are research assumptions that require validation against SHA's official instrument, parameters, and administrative implementation. It is NOT an official determination, statement, demand note, or invoice issued by the Social Health Authority (SHA) of Kenya. Official premiums, determinations, and appeals must be processed exclusively through SHA's authorized channels (*147# or afyayangu.go.ke).
        </div>
      </div>

      {/* Demonstration Payment Acknowledgement Workflow */}
      <div className="no-print statement-card" style={{ borderLeft: "4px solid #059669" }}>
        <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#DC2626", fontWeight: 800, padding: "8px 12px", borderRadius: 6, marginBottom: 14, fontSize: 12 }}>
          SIMULATED PAYMENT RECORD — NOT VERIFIED AGAINST SHA OR M-PESA
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <CreditCard size={20} color="#059669" />
          <div style={{ fontSize: 16, fontWeight: 700, color: "#0F172A" }}>Demonstration Payment Acknowledgement Workflow</div>
        </div>
        <div style={{ fontSize: 13, color: "#64748B", lineHeight: 1.5, marginBottom: 16 }}>
          For meeting demonstration and walkthrough purposes only, this component simulates how an itemised acknowledgement could be recorded. All entries below are UNVERIFIED DEMONSTRATION ENTRIES stored strictly in local browser memory. They do not connect to M-Pesa, banks, or SHA systems, and do NOT represent official monetary transfers or valid SHA receipts.
        </div>

        <form onSubmit={handleRecordPayment} style={{ display: "grid", gap: 14, background: "#F8FAFC", padding: 16, borderRadius: 8, border: "1px solid #E2E8F0" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
            <div>
              <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#64748B", textTransform: "uppercase", marginBottom: 4 }}>
                Contribution Amount (KSh)
              </label>
              <input
                type="number"
                min="1"
                step="1"
                placeholder={`Assessed monthly: ${monthlyDue}`}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                style={{ width: "100%", padding: "9px 12px", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: 13 }}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#64748B", textTransform: "uppercase", marginBottom: 4 }}>
                Payment Method / Channel
              </label>
              <select
                value={payChannel}
                onChange={(e) => setPayChannel(e.target.value)}
                style={{ width: "100%", padding: "9px 12px", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: 13, background: "#FFFFFF" }}
              >
                <option value="M-Pesa (Demo)">M-Pesa Paybill (Demo)</option>
                <option value="Bank Transfer (Demo)">KCB / Equity Bank (Demo)</option>
                <option value="Huduma Centre (Demo)">Huduma Centre Cash Desk (Demo)</option>
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#64748B", textTransform: "uppercase", marginBottom: 4 }}>
                Member Note / Memo (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. November 2026 contribution"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                style={{ width: "100%", padding: "9px 12px", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: 13 }}
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <button
              type="submit"
              style={{
                padding: "9px 18px",
                background: "#059669",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 6,
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Record Demonstration Payment Entry
            </button>
            {receiptMsg && (
              <span style={{ fontSize: 13, fontWeight: 600, color: "#059669" }}>
                ✓ {receiptMsg}
              </span>
            )}
          </div>
        </form>

        {/* Demonstration Payment Receipts Table */}
        <div style={{ marginTop: 18 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#0F172A", marginBottom: 8 }}>
            Recorded Demonstration Payment Acknowledgements ({demoPaymentEntries.length})
          </div>
          {demoPaymentEntries.length === 0 ? (
            <div style={{ fontSize: 12, color: "#94A3B8", fontStyle: "italic", padding: "12px 0" }}>
              No demonstration payments recorded for this assessment session yet.
            </div>
          ) : (
            <table className="table-custom">
              <thead>
                <tr>
                  <th>Mock Receipt Reference</th>
                  <th>Date & Time</th>
                  <th>Channel (Demo)</th>
                  <th style={{ textAlign: "right" }}>Amount (KSh)</th>
                  <th style={{ textAlign: "center" }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {demoPaymentEntries.map((entry, idx) => (
                  <tr key={idx}>
                    <td style={{ fontFamily: "monospace", fontWeight: 700, color: "#0F172A" }}>{entry.receiptNumber}</td>
                    <td style={{ fontSize: 12, color: "#64748B" }}>{new Date(entry.timestamp).toLocaleString("en-GB")}</td>
                    <td>{entry.channel}</td>
                    <td style={{ textAlign: "right", fontWeight: 700 }}>{money(entry.amount)}</td>
                    <td style={{ textAlign: "center" }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", background: "#FEF3C7", color: "#92400E", borderRadius: 4 }}>
                        {entry.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
