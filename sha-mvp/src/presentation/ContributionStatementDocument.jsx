import React from "react";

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
  const periodMonths = Math.max(1, Number(receipt.commonAssessmentPeriod?.months) || 12);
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
          <span>{receipt.model?.ledgerVersion || "Ledger version not recorded"}</span>
        </div>
      </section>

      <section className="v3-statement-contribution">
        <div>
          <span className="v3-statement-label">Calculated prototype contribution</span>
          <div className="v3-statement-contribution-value">
            {formatKsh(contribution.finalMonthlyEquivalent)} <small>per month</small>
          </div>
          <span className="v3-statement-contribution-note">
            Illustrative annual equivalent: {formatKsh(contribution.illustrativeAnnualEquivalent)}
          </span>
        </div>
        <div className="v3-statement-contribution-basis">
          <span>Rate: 2.75% · Regulation 18(1)</span>
          <span>Minimum: KSh 300/month · Regulation 18(2)</span>
          <span>Floor {contribution.minimumContributionFloorApplied ? "applied" : "not applied"}</span>
        </div>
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
          <div><dt>Assessment period</dt><dd>{periodLabel}</dd></div>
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
                  {(line.isDuplicate || line.isPartialDuplicate) && (
                    <StatementRow label="Duplicate / overlap review" monthly="Manual review" total={formatKsh(line.overlapKsh)} />
                  )}
                </tbody>
              </table>
            </div>
          );
        }) : (
          <div className="v3-statement-empty-line">
            {results?.d?.hasNoEarnedIncome ? "Zero earned income was explicitly declared." : "No source-level earned-income ledger was supplied for this profile-only demonstration."}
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
          <div><h3>Other money and cash-flow context</h3><p>Recorded separately; not counted as earned income in this ledger</p></div>
        </div>
        {other.length ? (
          <table className="v3-statement-table">
            <thead><tr><th>Source / description</th><th>Classification</th><th>Monthly amount</th><th>Earned-income treatment</th></tr></thead>
            <tbody>
              {other.map((line, index) => (
                <tr key={line.sourceId || index}>
                  <td>{line.label || line.sourceType || "Other money"}</td>
                  <td>{bucketLabel(line.bucket)}</td>
                  <td className="num">{formatKsh(line.monthlyNetKsh)}</td>
                  <td>Excluded from earned-income total</td>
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
          <div><h3>AGI reconciliation and contribution calculation</h3><p>Values are carried through from the calculation snapshot</p></div>
        </div>
        <table className="v3-statement-table v3-statement-reconciliation">
          <tbody>
            <StatementRow label="Annualised net earned-income base" total={formatKsh(reconciliation.annualNetEarnedBase)} />
            {adjustments.map((item, index) => (
              <StatementRow key={(item.name || "adjustment") + "-" + index} label={"Less: " + (item.name || "Policy adjustment") + (item.reason ? " · " + item.reason : "")} total={"(" + formatKsh(item.amount) + ")"} />
            ))}
            <StatementRow label="Pre-floor adjusted income" total={formatKsh(reconciliation.preFloorAdjustedGrossIncome)} />
            <StatementRow label="Adjusted Gross Income (AGI)" total={formatKsh(reconciliation.adjustedGrossIncomeKsh)} emphasis="subtotal" />
            <StatementRow label="Contribution at 2.75% · Regulation 18(1)" total={formatKsh(contribution.annualContributionAtRate)} />
            <StatementRow label="Monthly equivalent before minimum floor" total={formatKsh(contribution.monthlyEquivalentBeforeFloor)} />
            <StatementRow label="Minimum monthly floor · Regulation 18(2)" total={formatKsh(contribution.minimumMonthlyFloor ?? 300)} />
            <StatementRow label="Final illustrative monthly contribution" total={formatKsh(contribution.finalMonthlyEquivalent)} emphasis="final" />
            <StatementRow label="Illustrative annual equivalent" total={formatKsh(contribution.illustrativeAnnualEquivalent)} />
          </tbody>
        </table>
        <div className="v3-statement-assistance">
          <strong>Financial assistance · Regulation 19</strong>
          <span>Status: {bucketLabel(receipt.financialAssistanceStatus)}</span>
          {(receipt.financialAssistanceReviewReasons || []).length > 0 && (
            <ul>{receipt.financialAssistanceReviewReasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul>
          )}
        </div>
      </section>

      <section className="v3-statement-payment">
        <div>
          <span className="v3-statement-label">Payment status</span>
          <strong>Not paid</strong>
          <span>This is a calculated research output, not a payment receipt.</span>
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
        <p>{receipt.disclaimer}</p>
        <span>Document generated from the calculation snapshot · No external data connection used</span>
      </footer>
    </article>
  );
}
