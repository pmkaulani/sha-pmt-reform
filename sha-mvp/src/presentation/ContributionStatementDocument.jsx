import React from "react";
import { STATUTORY_CITATIONS } from "../lib/statutory-citations.js";
import { formatKshAmount } from "../lib/contribution-calculation.js";

function amount(value, moneyNum) {
  return moneyNum(Number(value) || 0);
}

function StatementRow({ label, monthly, total, emphasis = "" }) {
  return (
    <tr className={emphasis}>
      <td>{label}</td>
      {monthly !== undefined && <td className="num">{monthly}</td>}
      {total !== undefined && <td className="num">{total}</td>}
    </tr>
  );
}

export default function ContributionStatementDocument({ receipt, results, formatKsh, moneyNum }) {
  if (!receipt) return null;

  const household = receipt.household || {};
  const contribution = receipt.contribution || {};
  const reconciliation = receipt.reconciliation || {};
  const periodMonths = Math.max(1, Number(receipt.commonAssessmentPeriod?.windowMonths ?? receipt.commonAssessmentPeriod?.months) || 12);
  const periodLabel = receipt.commonAssessmentPeriod?.label || "Declared observation period";
  const earned = receipt.incomeLines || [];
  const other = receipt.otherLines || [];
  const adjustments = receipt.adjustments || [];
  const evidence = receipt.evidenceItems || [];
  const flags = receipt.reviewFlags || [];

  const bucketLabel = (bucket) =>
    String(bucket || "NON_EARNED").replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

  return (
    <article className="v3-statement-document-page">
      <header className="v3-statement-document-heading">
        <div>
          <div className="v3-statement-kicker">Independent SHA research evaluation · Kenya</div>
          <h2>Taarifa ya Michango ya Mwanachama</h2>
          <p>Itemised household contribution assessment statement</p>
        </div>
        <div className="v3-statement-document-status">
          <span>RESEARCH PROTOTYPE</span>
          <strong>Not an official SHA assessment or payment demand</strong>
        </div>
      </header>

      <section className="v3-statement-identity">
        <div>
          <span className="v3-statement-label">Member / household head</span>
          <strong className="v3-statement-member">{household.headName || results?.d?.householdHead || "Not recorded"}</strong>
          <span>{household.activeScenario || "Custom declaration"}</span>
        </div>
        <div>
          <span className="v3-statement-label">Session reference</span>
          <strong>{receipt.reference}</strong>
          <span>Assessment date · {receipt.date}</span>
        </div>
        <div>
          <span className="v3-statement-label">Household</span>
          <strong>{household.size ?? "—"} members</strong>
          <span>{household.county || "County not recorded"}</span>
        </div>
        <div>
          <span className="v3-statement-label">Model</span>
          <strong>{receipt.model?.version || "Research prototype"}</strong>
          <span>{receipt.model?.ledgerVersionDisplay || ((receipt.model?.ledgerVersion && receipt.model.ledgerVersion !== "UNKNOWN_OR_MISSING_LEDGER_VERSION") ? receipt.model.ledgerVersion : "Not recorded")}</span>
        </div>
      </section>

      <section className="v3-statement-contribution">
        {receipt.isAssessmentBlocked || receipt.isContributionAvailable === false ? (
          <div>
            <span className="v3-statement-label">
              {receipt.isProvisionalHighCost
                ? "PROVISIONAL HIGH-COST ESTIMATE — SUPPORTING RECORDS REQUIRED"
                : (receipt.assessmentStatusTitle || "ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED")}
            </span>
            <div className="v3-statement-contribution-value">
              {receipt.isProvisionalHighCost && receipt.provisionalContribution?.annual != null
                ? <>Provisional ref.: {formatKshAmount(receipt.provisionalContribution.annual)} <small>per year (≈ {formatKsh(receipt.provisionalContribution.monthly)}/mo · pending review)</small></>
                : "Not determined — pending review"}
            </div>
            <span className="v3-statement-contribution-note">
              {receipt.isProvisionalHighCost
                ? "Experimental 90% cost-ratio check triggered. Legitimate low-margin traders can submit business records for review; this provisional estimate is not final or verified."
                : (receipt.assessmentPendingMessage || "ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED.")}
              {receipt.declarationFingerprint ? ` · Local change-detector ID: ${receipt.declarationFingerprint}` : ""}
            </span>
          </div>
        ) : (
          <>
            <div>
              <span className="v3-statement-label">
                {receipt.financialAssistanceBoundary?.isGovernmentAssistanceApproved
                  ? "Regulation 18(1) & (2) reference calculation (authorised government financial assistance recorded under Reg. 19)"
                  : receipt.financialAssistanceBoundary?.isAssistanceDeterminationPending
                    ? "Regulation 18(1) & (2) reference calculation (pending Reg. 19 assistance determination)"
                    : receipt.financialAssistanceBoundary?.isAssistanceRequested
                      ? "Regulation 18(1) & (2) reference calculation (assistance request recorded — NOT_ASSESSED)"
                      : "Calculated annual reference (illustrative)"}
              </span>
              <div className="v3-statement-contribution-value">
                {formatKshAmount(
                  contribution.authoritativeAnnualContribution ??
                    contribution.illustrativeAnnualEquivalent
                )}{" "}
                <small>per year</small>
              </div>
              <span className="v3-statement-contribution-note">
                {contribution.isMonthlyEquivalentRounded
                  ? `Approximate monthly equivalent: ~${formatKsh(contribution.finalMonthlyEquivalent)}/mo (exact: ${formatKshAmount(contribution.exactMonthlyEquivalent)}/mo · do not multiply rounded monthly by 12)`
                  : `Exact monthly equivalent: ${formatKshAmount(contribution.exactMonthlyEquivalent ?? contribution.finalMonthlyEquivalent)}/mo`}
                {receipt.declarationFingerprint ? ` · Local change-detector ID: ${receipt.declarationFingerprint}` : ""}
              </span>
              {receipt.financialAssistanceBoundary?.requiresAssistanceDisclaimer && (
                <div className="v3-statement-contribution-note" style={{ marginTop: 6 }}>
                  <strong>{receipt.financialAssistanceBoundary.obligationLabel}:</strong>{" "}
                  {receipt.financialAssistanceBoundary.obligationNotice}
                </div>
              )}
            </div>
            <div className="v3-statement-contribution-basis">
              <span>Rate: {STATUTORY_CITATIONS.annualRatePct} · {STATUTORY_CITATIONS.nonSalariedRate}</span>
              <span>Minimum: KSh {STATUTORY_CITATIONS.monthlyFloorKsh}/month · {STATUTORY_CITATIONS.nonSalariedFloor}</span>
              <span>Floor {contribution.minimumContributionFloorApplied ? "applied" : "not applied"}</span>
            </div>
          </>
        )}
      </section>

      <section className="v3-statement-section">
        <div className="v3-statement-section-heading">
          <span>01</span>
          <div><h3>Household particulars</h3><p>Information supplied for this synthetic assessment</p></div>
        </div>
        <dl className="v3-statement-particulars">
          <div><dt>Household head</dt><dd>{household.headName || "Not recorded"}</dd></div>
          <div><dt>County</dt><dd>{household.county || "Not recorded"}</dd></div>
          <div><dt>Household size</dt><dd>{household.size ?? "Not recorded"}</dd></div>
          <div><dt>Dependants</dt><dd>{household.dependantCount ?? "Not recorded"}</dd></div>
          <div><dt>Age / gender</dt><dd>{household.headDescription || "Not recorded"}</dd></div>
          <div><dt>Assessment period</dt><dd>{receipt.commonAssessmentPeriod?.datesMissing ? "Observation dates not supplied (provisional)" : `${periodLabel} (${receipt.commonAssessmentPeriod?.observedMonths ?? periodMonths} mo observed${receipt.commonAssessmentPeriod?.isAnnualised ? "; annualised" : ""})`}</dd></div>
          <div><dt>Dwelling / tenure</dt><dd>{[household.dwellingType, household.ownershipStatus].filter(Boolean).join(" · ") || "Not recorded"}</dd></div>
          <div><dt>Walls / roof / floor</dt><dd>{[household.wallMaterial, household.roofMaterial, results?.d?.floorMaterial].filter(Boolean).join(" · ") || "Not recorded"}</dd></div>
          <div><dt>Water / sanitation</dt><dd>{[household.waterSource, results?.d?.sanitationType].filter(Boolean).join(" · ") || "Not recorded"}</dd></div>
          <div><dt>Lighting / cooking</dt><dd>{[household.lightingEnergy, household.cookingEnergy].filter(Boolean).join(" · ") || "Not recorded"}</dd></div>
          <div><dt>Assets reported</dt><dd>{Array.isArray(household.assets) && household.assets.length ? household.assets.map((asset) => String(asset).replace(/_/g, " ")).join(", ") : "None recorded"}</dd></div>
          <div><dt>Land / livestock</dt><dd>{[household.landAcreage != null ? household.landAcreage + " acres" : null, household.livestockCount != null ? household.livestockCount + " head" : null].filter(Boolean).join(" · ") || "Not recorded"}</dd></div>
          <div><dt>Social assistance</dt><dd>{household.receivesAid ? "Reported recipient" : "Not reported"}</dd></div>
        </dl>
      </section>

      <section className="v3-statement-section">
        <div className="v3-statement-section-heading">
          <span>02</span>
          <div><h3>Declared earned income</h3><p>Source-by-source receipts, business costs and resolved earnings</p></div>
        </div>
        {earned.length ? earned.map((line, index) => {
          const months = Math.max(1, Number(line.observationMonths) || periodMonths);
          const hasInventory =
            line.openingStockKsh !== null ||
            line.closingStockKsh !== null ||
            Number(line.stockPurchasesKsh) > 0 ||
            Number(line.costOfGoodsSoldKsh) > 0;

          return (
            <div className="v3-statement-source" key={line.sourceId || index}>
              <div className="v3-statement-source-title">
                <strong>{String(index + 1).padStart(2, "0") + " · " + (line.label || "Earned income source")}</strong>
                <span>{line.sourceType || "Earned income"}</span>
              </div>
              <table className="v3-statement-table">
                <thead><tr><th>Description</th><th>Monthly average</th><th>Observed-period total</th></tr></thead>
                <tbody>
                  <StatementRow label="Gross receipts" monthly={amount(line.grossReceivedKsh / months, moneyNum)} total={amount(line.grossReceivedKsh, moneyNum)} />
                  {hasInventory && line.openingStockKsh !== null && (
                    <StatementRow label="Opening stock / inventory" monthly="—" total={amount(line.openingStockKsh, moneyNum)} />
                  )}
                  {hasInventory && Number(line.stockPurchasesKsh) > 0 && (
                    <StatementRow label="Stock purchases" monthly={amount(line.stockPurchasesKsh / months, moneyNum)} total={amount(line.stockPurchasesKsh, moneyNum)} />
                  )}
                  {hasInventory && line.closingStockKsh !== null && (
                    <StatementRow label="Less: closing stock / inventory" monthly="—" total={"(" + amount(line.closingStockKsh, moneyNum) + ")"} />
                  )}
                  {hasInventory && Number(line.costOfGoodsSoldKsh) > 0 && (
                    <StatementRow label="Cost of goods sold" monthly={amount(line.costOfGoodsSoldKsh / months, moneyNum)} total={amount(line.costOfGoodsSoldKsh, moneyNum)} />
                  )}
                  {Number(line.operatingCostsKsh) > 0 && (
                    <StatementRow label="Other direct operating costs" monthly={amount(line.operatingCostsKsh / months, moneyNum)} total={amount(line.operatingCostsKsh, moneyNum)} />
                  )}
                  {Number(line.costsKsh) > 0 && !hasInventory && (
                    <StatementRow label="Reported operating costs" monthly={"(" + amount(line.costsKsh / months, moneyNum) + ")"} total={"(" + amount(line.costsKsh, moneyNum) + ")"} />
                  )}
                  {hasInventory && (
                    <StatementRow label="Total reported business costs" monthly={"(" + amount(line.costsKsh / months, moneyNum) + ")"} total={"(" + amount(line.costsKsh, moneyNum) + ")"} emphasis="subtotal" />
                  )}
                  <StatementRow label="Net earned income" monthly={amount(line.monthlyNetKsh, moneyNum)} total={amount(line.netForObservationPeriodKsh, moneyNum)} emphasis="final" />
                  {(line.isDeclaredDuplicate || line.isDuplicate || line.isPartialDuplicate) && (
                    <StatementRow
                      label="Declared overlap (pending human review · KSh 0 deducted)"
                      monthly="Pending review"
                      total={formatKsh(line.claimedOverlapKsh ?? line.overlapKsh)}
                    />
                  )}
                </tbody>
              </table>
            </div>
          );
        }) : (
          <div className="v3-statement-empty-line">
            {receipt.isZeroIncomeConflict
              ? "Contradictory zero-income declaration detected while earned-income records exist. Reconcile the conflict before issuing a final statement."
              : results?.d?.hasNoEarnedIncome
                ? "Zero earned income was declared by the member (not independently verified)."
                : "No source-level earned-income ledger was supplied for this profile-only demonstration."}
          </div>
        )}
        <table className="v3-statement-table v3-statement-total-table">
          <tbody>
            <StatementRow label="Total gross earned receipts" monthly={formatKsh(receipt.totals.totalGrossMonthlyKsh)} total={formatKsh(receipt.totals.totalGrossAnnualKsh)} emphasis="subtotal" />
            <StatementRow label="Total reported costs" monthly={"(" + formatKsh(receipt.totals.totalExpensesMonthlyKsh) + ")"} total={"(" + formatKsh(receipt.totals.totalExpensesAnnualKsh) + ")"} />
            <StatementRow label="Total net earned income" monthly={formatKsh(receipt.totals.totalNetMonthlyKsh)} total={formatKsh(receipt.totals.totalNetAnnualKsh)} emphasis="final" />
          </tbody>
        </table>
      </section>

      <section className="v3-statement-section">
        <div className="v3-statement-section-heading">
          <span>03</span>
          <div><h3>Other money and cash-flow context</h3><p>Categorised by economic nature; M-Pesa/bank descriptions alone do not prove income or exclusion</p></div>
        </div>
        {other.length ? (
          <table className="v3-statement-table">
            <thead><tr><th>Source / description</th><th>Classification</th><th>Amount in period</th><th>Earned-income treatment</th></tr></thead>
            <tbody>
              {other.map((line, index) => (
                <tr key={line.sourceId || index}>
                  <td>{line.label || line.sourceType || "Other money"}</td>
                  <td>
                    {bucketLabel(line.classificationCode || line.bucket)}
                    {line.verificationProvenance === "DEMONSTRATION_ONLY" && " · Synthetic demo fixture (non-authoritative)"}
                  </td>
                  <td className="num">{formatKsh(line.grossReceivedKsh ?? line.monthlyNetKsh)}</td>
                  <td>{line.treatmentExplanation || (line.requiresFlowReview ? "Pending manual classification review" : "Excluded from earned-income base")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="v3-statement-empty-line">No separate non-earned or other-money sources recorded.</div>}
      </section>

      <section className="v3-statement-section">
        <div className="v3-statement-section-heading">
          <span>04</span>
          <div><h3>Declared information and verification status</h3><p>Evidence provenance is stated explicitly; no external records are implied</p></div>
        </div>
        <table className="v3-statement-table">
          <thead><tr><th>Information category</th><th>Recorded value</th><th>Source</th><th>Verification status</th></tr></thead>
          <tbody>
            {evidence.map((item, index) => (
              <tr key={item.category + "-" + index}>
                <td>{item.category}</td><td>{item.value}</td><td>{item.source}</td><td>{item.verification}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {flags.length > 0 && (
          <div className="v3-statement-review-flags">
            <strong>Review flags</strong>
            <ul>{flags.map((flag, index) => <li key={(flag.code || "flag") + "-" + index}>{flag.message || flag.code || "Review required"}</li>)}</ul>
          </div>
        )}
      </section>

      <section className="v3-statement-section">
        <div className="v3-statement-section-heading">
          <span>05</span>
          <div><h3>AGI reconciliation and contribution calculation</h3><p>{receipt.isAssessmentBlocked || receipt.isContributionAvailable === false ? "Final calculation paused pending review" : (reconciliation.isReconciled === true ? "Arithmetic reconciliation verified from calculation snapshot" : "Reconciliation status requires complete calculation snapshot")}</p></div>
        </div>
        {receipt.isAssessmentBlocked || receipt.isContributionAvailable === false ? (
          <div className="v3-statement-review-flags" role="status">
            <strong>{receipt.assessmentStatusTitle || "ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED"}</strong>
            <p>{receipt.assessmentPendingMessage || "ASSESSMENT PENDING REVIEW — CONTRIBUTION AMOUNT NOT YET DETERMINED."}</p>
          </div>
        ) : (
          <table className="v3-statement-table v3-statement-reconciliation">
            <tbody>
              <StatementRow label="Annualised net earned-income base" total={formatKsh(reconciliation.annualNetEarnedBase)} />
              {adjustments.map((item, index) => (
                <StatementRow key={(item.name || "adjustment") + "-" + index} label={"Less: " + (item.name || "Policy adjustment") + (item.reason ? " · " + item.reason : "")} total={"(" + formatKsh(item.amount) + ")"} />
              ))}
              <StatementRow label="Pre-floor adjusted income" total={formatKsh(reconciliation.preFloorAdjustedGrossIncome)} />
              <StatementRow label="Adjusted Gross Income (AGI)" total={formatKsh(reconciliation.adjustedGrossIncomeKsh)} emphasis="subtotal" />
              <StatementRow label={`Contribution at ${STATUTORY_CITATIONS.annualRatePct} · ${STATUTORY_CITATIONS.nonSalariedRate}`} total={formatKshAmount(contribution.annualContributionAtRate)} />
              <StatementRow
                label="Monthly equivalent before minimum floor (exact)"
                total={formatKshAmount(contribution.monthlyEquivalentBeforeFloor)}
              />
              <StatementRow label={`Minimum monthly floor · ${STATUTORY_CITATIONS.nonSalariedFloor}`} total={formatKshAmount(contribution.minimumMonthlyFloor ?? STATUTORY_CITATIONS.monthlyFloorKsh)} />
              <StatementRow
                label="Calculated annual reference (illustrative)"
                total={formatKshAmount(contribution.authoritativeAnnualContribution ?? contribution.illustrativeAnnualEquivalent)}
                emphasis="final"
              />
              <StatementRow
                label={
                  contribution.isMonthlyEquivalentRounded
                    ? `Approximate monthly equivalent (~rounded from ${formatKshAmount(contribution.exactMonthlyEquivalent)}/mo · do not multiply × 12)`
                    : "Monthly equivalent"
                }
                total={
                  contribution.isMonthlyEquivalentRounded
                    ? `~${formatKsh(contribution.finalMonthlyEquivalent)} / mo`
                    : `${formatKshAmount(contribution.exactMonthlyEquivalent ?? contribution.finalMonthlyEquivalent)} / mo`
                }
              />
            </tbody>
          </table>
        )}
        <div className="v3-statement-assistance">
          <strong>Financial assistance · {STATUTORY_CITATIONS.financialAssistance}</strong>
          <span>
            Status: {bucketLabel(receipt.financialAssistanceSummary?.status || receipt.financialAssistanceStatus)} ({receipt.financialAssistanceBoundary?.obligationNotice || `Not assessed — no authorised SHA financial-assistance determination service connected; KSh ${STATUTORY_CITATIONS.monthlyFloorKsh} floor does not establish indigence`})
          </span>
          {(receipt.financialAssistanceReviewReasons || []).length > 0 && (
            <ul>
              {(receipt.financialAssistanceSummary?.reportedContext || []).length > 0
                ? receipt.financialAssistanceSummary.reportedContext.map((item, index) => (
                    <li key={index}>{item.label} ({item.provenance})</li>
                  ))
                : receipt.financialAssistanceReviewReasons.map((reason, index) => <li key={index}>{reason} (Member-declared context)</li>)}
            </ul>
          )}
        </div>
      </section>

      <section className="v3-statement-payment">
        <div>
          <span className="v3-statement-label">Payment &amp; session storage status</span>
          <strong>Not paid · In-memory browser session only</strong>
          <span>This is a calculated research output, not a payment receipt. Refreshing the browser clears session declarations, corrections, complaints, and review records.</span>
        </div>
        <div>
          <span className="v3-statement-label">Payment initiated</span>
          <strong>NO</strong>
        </div>
        <div>
          <span className="v3-statement-label">Amount actually paid</span>
          <strong>KSh 0.00</strong>
        </div>
      </section>

      <footer className="v3-statement-document-footer">
        <p>{receipt.statutoryCitation?.prototypeBoundaryNote || "The prototype applies the statutory contribution-rate reference to an independently evaluated research AGI estimate. This estimate is not the SHA operational means-testing determination."}</p>
        <p>{receipt.disclaimer}</p>
        <span>Document generated from the calculation snapshot · No external data connection used</span>
      </footer>
    </article>
  );
}
