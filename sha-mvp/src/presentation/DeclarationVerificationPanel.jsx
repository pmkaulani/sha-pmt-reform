import React, { useMemo } from "react";
import {
  VERIFICATION_REVIEW_DECISIONS,
  buildDemoVerificationChecks,
  createVerificationAuditEvent,
  getVerificationReadiness,
  validateMpesaReconciliation,
  validateVehicleExplanation
} from "../lib/declaration-verification.js";

const styles = {
  page: { display: "grid", gap: 18, color: "#172033", fontSize: 15, lineHeight: 1.5 },
  banner: { background: "#F1F7FB", border: "1px solid #B8D9EA", padding: 16, borderRadius: 8 },
  section: { background: "#FFFFFF", border: "1px solid #D7DEE7", padding: 18, borderRadius: 8 },
  h2: { margin: "0 0 8px", fontSize: 21, lineHeight: 1.25, color: "#10243A" },
  h3: { margin: "0 0 8px", fontSize: 17, color: "#10243A" },
  muted: { color: "#586779", fontSize: 14 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 },
  label: { display: "block", fontSize: 13, fontWeight: 700, marginBottom: 5, color: "#34465A" },
  input: { width: "100%", minHeight: 42, border: "1px solid #AEBBC9", borderRadius: 6, padding: "9px 11px", font: "inherit", fontSize: 15, color: "#172033", background: "#FFFFFF" },
  textarea: { width: "100%", minHeight: 76, border: "1px solid #AEBBC9", borderRadius: 6, padding: "9px 11px", font: "inherit", fontSize: 15, color: "#172033", background: "#FFFFFF", resize: "vertical" },
  button: { border: "1px solid #0E5A7A", background: "#0E5A7A", color: "#FFFFFF", padding: "10px 16px", borderRadius: 6, fontSize: 14, fontWeight: 700, cursor: "pointer" },
  secondary: { border: "1px solid #7C8B9A", background: "#FFFFFF", color: "#23384D", padding: "9px 14px", borderRadius: 6, fontSize: 14, fontWeight: 700, cursor: "pointer" },
  status: { display: "inline-block", border: "1px solid #AEBBC9", padding: "3px 8px", borderRadius: 4, fontSize: 12, fontWeight: 800, letterSpacing: ".02em" },
  row: { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 },
  divider: { border: 0, borderTop: "1px solid #E1E6EC", margin: "14px 0" }
};

const money = (amount) => `KSh ${Math.round(Number(amount) || 0).toLocaleString("en-KE")}`;

function Field({ label, value, onChange, type = "text", note, ...rest }) {
  return (
    <label style={{ display: "block" }}>
      <span style={styles.label}>{label}</span>
      <input style={styles.input} type={type} value={value ?? ""} onChange={(event) => onChange(event.target.value)} {...rest} />
      {note && <span style={{ ...styles.muted, display: "block", marginTop: 4 }}>{note}</span>}
    </label>
  );
}

function TextArea({ label, value, onChange, note }) {
  return (
    <label style={{ display: "block" }}>
      <span style={styles.label}>{label}</span>
      <textarea style={styles.textarea} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />
      {note && <span style={{ ...styles.muted, display: "block", marginTop: 4 }}>{note}</span>}
    </label>
  );
}

function DecisionBadge({ value }) {
  const label = value === VERIFICATION_REVIEW_DECISIONS.ACCEPTED
    ? "REVIEWER ACCEPTED"
    : value === VERIFICATION_REVIEW_DECISIONS.MORE_INFORMATION
      ? "MORE INFORMATION REQUESTED"
      : "AWAITING REVIEW";
  return <span style={styles.status}>{label}</span>;
}

export default function DeclarationVerificationPanel({
  inputs,
  activeScenario,
  currentSnapshot,
  verificationState,
  onVerificationStateChange,
  onSubmitDeclaration,
  onRunChecks,
  onContinue,
  onBack
}) {
  const state = verificationState || {};
  const submitted = state.submittedDeclaration;
  const checks = state.checks;
  const currentFingerprint = currentSnapshot?.fingerprint || "";
  const hasSubmitted = Boolean(submitted);
  const declarationChanged = hasSubmitted && submitted.fingerprint !== currentFingerprint;
  const checksCurrent = Boolean(checks && state.verificationRunAt && !declarationChanged);
  const mpesaDifference = checksCurrent ? Number(checks.mpesa?.differenceKsh || 0) : 0;
  const mpesaValidation = useMemo(
    () => validateMpesaReconciliation(state.mpesa || {}, mpesaDifference),
    [state.mpesa, mpesaDifference]
  );
  const vehicleValidation = useMemo(
    () => validateVehicleExplanation(state.vehicle || {}),
    [state.vehicle]
  );
  const readiness = getVerificationReadiness({ state, currentFingerprint });

  const updateField = (section, key, value) => {
    const isMemberEvidenceField = key !== "reviewerNote";
    onVerificationStateChange((previous) => {
      const currentSection = previous[section] || {};
      const shouldReopenReview = isMemberEvidenceField && currentSection.responseSubmitted;
      const event = shouldReopenReview
        ? createVerificationAuditEvent({
            type: "MEMBER_RESPONSE_CHANGED",
            actor: "Household / Presenter",
            detail: "A previously submitted " + section + " explanation was edited. The prior reviewer decision has been cleared and the explanation must be resubmitted."
          })
        : null;
      return {
        ...previous,
        [section]: {
          ...currentSection,
          [key]: value,
          ...(shouldReopenReview ? {
            responseSubmitted: false,
            reviewerDecision: VERIFICATION_REVIEW_DECISIONS.PENDING
          } : {})
        },
        ...(event ? { events: [...(previous.events || []), event] } : {})
      };
    });
  };

  const appendEvent = (type, detail) => {
    const event = createVerificationAuditEvent({
      type,
      actor: type.startsWith("REVIEWER_") ? (state.reviewerName || "Demonstration Reviewer") : "Household / Presenter",
      detail
    });
    onVerificationStateChange((previous) => ({
      ...previous,
      events: [...(previous.events || []), event]
    }));
  };

  const submitMpesaResponse = () => {
    if (!mpesaValidation.isValid) return;
    const summary = [
      `Chama ${money(state.mpesa.chamaKsh)} [${state.mpesa.chamaEvidenceRef}]`,
      `loan ${money(state.mpesa.loanKsh)} [${state.mpesa.loanEvidenceRef}]`,
      `remittance ${money(state.mpesa.remittanceKsh)} [${state.mpesa.remittanceEvidenceRef}]`
    ].join("; ");
    onVerificationStateChange((previous) => ({
      ...previous,
      mpesa: {
        ...previous.mpesa,
        responseSubmitted: true,
        reviewerDecision: VERIFICATION_REVIEW_DECISIONS.PENDING
      },
      events: [...(previous.events || []), createVerificationAuditEvent({
        type: "MEMBER_EXPLANATION_SUBMITTED",
        actor: "Household / Presenter",
        detail: `M-PESA inflow difference classified as ${summary}. ${previous.mpesa.memberExplanation}`
      })]
    }));
  };

  const submitVehicleResponse = () => {
    if (!vehicleValidation.isValid) return;
    onVerificationStateChange((previous) => ({
      ...previous,
      vehicle: {
        ...previous.vehicle,
        responseSubmitted: true,
        reviewerDecision: VERIFICATION_REVIEW_DECISIONS.PENDING
      },
      events: [...(previous.events || []), createVerificationAuditEvent({
        type: "MEMBER_ASSET_EXPLANATION_SUBMITTED",
        actor: "Household / Presenter",
        detail: `Vehicle disposition: ${previous.vehicle.disposition}. Evidence: ${previous.vehicle.evidenceRef}. ${previous.vehicle.memberExplanation}`
      })]
    }));
  };

  const reviewDecision = (section, decision) => {
    if (!state[section]?.responseSubmitted) return;
    const note = String(state[section]?.reviewerNote || "").trim();
    if (!note) return;
    onVerificationStateChange((previous) => ({
      ...previous,
      [section]: { ...previous[section], reviewerDecision: decision },
      events: [...(previous.events || []), createVerificationAuditEvent({
        type: decision === VERIFICATION_REVIEW_DECISIONS.ACCEPTED ? "REVIEWER_EXPLANATION_ACCEPTED" : "REVIEWER_MORE_INFORMATION_REQUESTED",
        actor: previous.reviewerName || "Demonstration Reviewer",
        detail: `${section === "mpesa" ? "Transaction reconciliation" : "Vehicle record"}: ${decision}. ${note}`
      })]
    }));
  };

  const submitNewVersion = () => {
    if (!state.noticeAcknowledged) return;
    onSubmitDeclaration();
  };

  const runDemoChecks = () => {
    if (!submitted || declarationChanged) return;
    onRunChecks(buildDemoVerificationChecks(submitted));
  };

  return (
    <div style={styles.page}>
      <div style={styles.banner}>
        <div style={styles.row}>
          <strong style={{ fontSize: 17, color: "#123D59" }}>Demonstration verification workflow</strong>
          <span style={styles.status}>SYNTHETIC DATA ONLY</span>
        </div>
        <p style={{ margin: "8px 0 0", color: "#284B63" }}>
          This screen demonstrates how a declaration could be reconciled before assessment. It does not query live National Registration Bureau, SHA, KRA, NTSA, Business Registration Service, Land Registry, bank or M-PESA systems. No real national ID number, biometric, bank or mobile-money data is collected here.
        </p>
      </div>

      <section style={styles.section}>
        <div style={styles.row}>
          <h2 style={styles.h2}>1. Tell the member what may be checked</h2>
          <span style={styles.status}>NOTICE FIRST</span>
        </div>
        <p style={styles.muted}>
          The member should be told what information is checked, the purpose, the relevant source, how mismatches are handled, who can see the result, and how to challenge an incorrect record. This checkbox records a demonstration acknowledgement only. It is not a legal conclusion that consent alone authorises every data exchange.
        </p>
        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, marginTop: 12, fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={Boolean(state.noticeAcknowledged)}
            onChange={(event) => onVerificationStateChange((previous) => ({
              ...previous,
              noticeAcknowledged: event.target.checked
            }))}
            style={{ width: 20, height: 20, marginTop: 2 }}
          />
          I have shown the member the planned data-use notice for this demonstration.
        </label>
      </section>

      <section style={styles.section}>
        <div style={styles.row}>
          <h2 style={styles.h2}>2. Submit and lock this declaration version</h2>
          <span style={styles.status}>{hasSubmitted ? `VERSION ${submitted.version}` : "NOT YET SUBMITTED"}</span>
        </div>
        <p style={styles.muted}>
          The submitted values are preserved as a snapshot. The fingerprint is a browser-demo change detector, not a cryptographic signature. If the member or officer edits any checked field later, a new version must be submitted and checked again.
        </p>
        <div style={styles.grid}>
          <div><span style={styles.label}>Selected household example</span><strong>{activeScenario || "Custom"}</strong></div>
          <div><span style={styles.label}>Declared household size</span><strong>{inputs?.householdSize ?? "Not entered"}</strong></div>
          <div><span style={styles.label}>Annual gross receipts declared</span><strong>{currentSnapshot?.snapshotData?.declaredAnnualGrossReceiptsKsh == null ? "Not available" : money(currentSnapshot.snapshotData.declaredAnnualGrossReceiptsKsh)}</strong></div>
          <div><span style={styles.label}>Current form fingerprint</span><strong style={{ fontFamily: "monospace" }}>{currentFingerprint || "Not available"}</strong></div>
        </div>
        {(state.declarationVersions || []).length > 0 && (
          <div style={{ marginTop: 14, borderTop: "1px solid #E1E6EC", paddingTop: 12 }}>
            <strong>Submitted declaration history</strong>
            <ol style={{ margin: "8px 0 0 20px", display: "grid", gap: 5 }}>
              {[...(state.declarationVersions || [])].reverse().map((version) => (
                <li key={version.version}>
                  Version {version.version} · {new Date(version.submittedAt).toLocaleString("en-KE")} · <span style={{ fontFamily: "monospace" }}>{version.fingerprint}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {hasSubmitted && (
          <div style={{ ...styles.banner, marginTop: 14, background: declarationChanged ? "#FFF7ED" : "#F0FDF4", borderColor: declarationChanged ? "#E7B36A" : "#A7D9B6" }}>
            <strong>{declarationChanged ? "The declaration has changed since submission." : "The current form matches the submitted version."}</strong>
            <div style={{ ...styles.muted, marginTop: 4 }}>
              Submitted: {new Date(submitted.submittedAt).toLocaleString("en-KE")} · Fingerprint: {submitted.fingerprint}
            </div>
            {declarationChanged && <p style={{ margin: "8px 0 0" }}>The previous verification result is no longer valid for the current form. Submit a new declaration version and repeat the checks.</p>}
          </div>
        )}
        <div style={{ ...styles.row, marginTop: 14 }}>
          <button type="button" style={styles.button} disabled={!state.noticeAcknowledged} onClick={submitNewVersion}>
            {hasSubmitted ? "Submit a new declaration version" : "Submit declaration and lock version"}
          </button>
          {hasSubmitted && <span style={styles.muted}>Previous version remains in the local event history.</span>}
        </div>
      </section>

      <section style={styles.section}>
        <div style={styles.row}>
          <h2 style={styles.h2}>3. Run the verification checks</h2>
          <span style={styles.status}>{checksCurrent ? "CHECKS RUN" : "WAITING FOR CURRENT VERSION"}</span>
        </div>
        <p style={styles.muted}>The demo runs a fixed identity match, a synthetic mobile-money reconciliation difference and a synthetic NTSA vehicle discrepancy. It does not fetch or infer real government data.</p>
        <button type="button" style={styles.button} disabled={!hasSubmitted || declarationChanged} onClick={runDemoChecks}>
          Run simulated identity and source checks
        </button>
        {checksCurrent && (
          <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
            <div style={{ borderTop: "1px solid #E1E6EC", paddingTop: 12 }}>
              <div style={styles.row}>
                <h3 style={styles.h3}>Identity link</h3>
                <span style={styles.status}>{checks.identity?.status || "NOT RUN"}</span>
              </div>
              <div style={styles.muted}>{checks.identity?.source} · Demo token: <strong>{checks.identity?.token}</strong></div>
              <div style={styles.grid}>
                <div><span style={styles.label}>Household members declared</span><strong>{checks.identity?.declaredHouseholdMembers ?? "Not shown"}</strong></div>
                <div><span style={styles.label}>Member-count linkage (simulated)</span><strong>{checks.identity?.linkedHouseholdMembers ?? "Not shown"} · {checks.identity?.householdLinkageStatus || "NOT CHECKED"}</strong></div>
              </div>
              <p style={{ margin: "6px 0 0" }}>{checks.identity?.detail}</p>
              <p style={{ margin: "6px 0 0", ...styles.muted }}>Production design: verify the person against an authorised identity service and link household members using verified identifiers. The result confirms identity only; it does not confirm income, ownership or ability to pay.</p>
            </div>

            <div style={{ borderTop: "1px solid #E1E6EC", paddingTop: 12 }}>
              <div style={styles.row}>
                <h3 style={styles.h3}>Mobile-money inflow reconciliation</h3>
                <span style={styles.status}>{checks.mpesa?.status || "NOT RUN"}</span>
              </div>
              <div style={styles.grid}>
                <div><span style={styles.label}>Declared annual gross receipts</span><strong>{checks.mpesa?.declaredGrossReceiptsKsh == null ? "No source ledger" : money(checks.mpesa.declaredGrossReceiptsKsh)}</strong></div>
                <div><span style={styles.label}>Synthetic observed incoming transfers</span><strong>{checks.mpesa?.observedIncomingKsh == null ? "Not compared" : money(checks.mpesa.observedIncomingKsh)}</strong></div>
                <div><span style={styles.label}>Difference requiring classification</span><strong>{checks.mpesa?.differenceKsh == null ? "Not calculated" : money(checks.mpesa.differenceKsh)}</strong></div>
              </div>
              <p style={{ ...styles.muted, marginTop: 8 }}>{checks.mpesa?.detail}</p>
              {checks.mpesa?.status === "BASE_NOT_DECLARED" ? (
                <div style={{ ...styles.banner, marginTop: 12 }}>
                  <strong>A source-level income declaration is required before this comparison.</strong>
                  <p style={{ margin: "6px 0 0" }}>{checks.mpesa?.detail}</p>
                  <p style={{ margin: "6px 0 0" }}>Return to the income reporting form and record the business/source ledger, or explicitly declare zero earned income. Do not convert a profile-only monthly estimate into gross turnover.</p>
                </div>
              ) : (
                <>
              <p style={{ margin: "8px 0 12px", fontWeight: 700 }}>Classify the difference. Do not treat all incoming money as earned income.</p>
              <div style={styles.grid}>
                <Field label="Chama / group funds (KSh)" type="number" value={state.mpesa?.chamaKsh} onChange={(value) => updateField("mpesa", "chamaKsh", value)} />
                <Field label="Loan disbursements (KSh)" type="number" value={state.mpesa?.loanKsh} onChange={(value) => updateField("mpesa", "loanKsh", value)} />
                <Field label="Family remittances (KSh)" type="number" value={state.mpesa?.remittanceKsh} onChange={(value) => updateField("mpesa", "remittanceKsh", value)} />
              </div>
              <div style={{ ...styles.grid, marginTop: 12 }}>
                <Field label="Chama evidence reference" value={state.mpesa?.chamaEvidenceRef} onChange={(value) => updateField("mpesa", "chamaEvidenceRef", value)} />
                <Field label="Loan evidence reference" value={state.mpesa?.loanEvidenceRef} onChange={(value) => updateField("mpesa", "loanEvidenceRef", value)} />
                <Field label="Remittance evidence reference" value={state.mpesa?.remittanceEvidenceRef} onChange={(value) => updateField("mpesa", "remittanceEvidenceRef", value)} />
              </div>
              <div style={{ marginTop: 12 }}>
                <TextArea label="Member explanation" value={state.mpesa?.memberExplanation} onChange={(value) => updateField("mpesa", "memberExplanation", value)} />
              </div>
              <div style={{ ...styles.banner, marginTop: 12, background: mpesaValidation.isValid ? "#F0FDF4" : "#FFF7ED", borderColor: mpesaValidation.isValid ? "#A7D9B6" : "#E7B36A" }}>
                <strong>Classification total: {money(mpesaValidation.classifiedTotalKsh)} · Unexplained remainder: {money(mpesaValidation.remainingKsh)}</strong>
                {!mpesaValidation.isValid && <ul style={{ margin: "6px 0 0 18px" }}>{mpesaValidation.errors.map((error) => <li key={error}>{error}</li>)}</ul>}
                {state.mpesa?.responseSubmitted && <p style={{ margin: "6px 0 0" }}>Member explanation submitted · <DecisionBadge value={state.mpesa.reviewerDecision} /></p>}
              </div>
              <button type="button" style={{ ...styles.secondary, marginTop: 12 }} disabled={!mpesaValidation.isValid || Boolean(state.mpesa?.responseSubmitted)} onClick={submitMpesaResponse}>
                {state.mpesa?.responseSubmitted ? "Transaction explanation submitted" : "Submit transaction explanation for review"}
              </button>
              {state.mpesa?.responseSubmitted && (
                <div style={{ borderTop: "1px solid #E1E6EC", paddingTop: 12, marginTop: 14 }}>
                  <h3 style={styles.h3}>Reviewer decision — transaction explanation</h3>
                  <Field label="Reviewer name / role (demonstration)" value={state.reviewerName} onChange={(value) => onVerificationStateChange((previous) => ({ ...previous, reviewerName: value }))} />
                  <Field label="Reviewer note / reason" value={state.mpesa?.reviewerNote} onChange={(value) => updateField("mpesa", "reviewerNote", value)} />
                  <div style={{ ...styles.row, marginTop: 10 }}>
                    <button type="button" style={styles.button} onClick={() => reviewDecision("mpesa", VERIFICATION_REVIEW_DECISIONS.ACCEPTED)}>Accept explanation</button>
                    <button type="button" style={styles.secondary} onClick={() => reviewDecision("mpesa", VERIFICATION_REVIEW_DECISIONS.MORE_INFORMATION)}>Request more information</button>
                    <DecisionBadge value={state.mpesa.reviewerDecision} />
                  </div>
                </div>
              )}

                </>
              )}
            </div>

            <div style={{ borderTop: "1px solid #E1E6EC", paddingTop: 12 }}>
              <div style={styles.row}>
                <h3 style={styles.h3}>Vehicle ownership reconciliation</h3>
                <span style={styles.status}>{checks.ntsa?.status || "NOT RUN"}</span>
              </div>
              <p style={{ margin: "4px 0 8px" }}>{checks.ntsa?.detail}</p>
              {checks.ntsa?.discrepancy ? (
                <>
                  <div style={styles.banner}>
                    <strong>A mismatch is a question to resolve — not a fraud finding.</strong>
                    <p style={{ margin: "5px 0 0" }}>A registration record does not establish that the household currently controls the vehicle, earns income from it, or can convert it into cash.</p>
                  </div>
                  <div style={{ ...styles.grid, marginTop: 12 }}>
                    <label>
                      <span style={styles.label}>How should this record be explained?</span>
                      <select style={styles.input} value={state.vehicle?.disposition || "OTHER"} onChange={(event) => updateField("vehicle", "disposition", event.target.value)}>
                        <option value="SOLD_BEFORE_PERIOD">Sold before the assessment period</option>
                        <option value="CURRENTLY_OWNED">Currently owned</option>
                        <option value="REGISTERED_IN_ERROR">Registered in error / dispute</option>
                        <option value="OTHER">Other explanation</option>
                      </select>
                    </label>
                    <Field label="Supporting evidence reference" value={state.vehicle?.evidenceRef} onChange={(value) => updateField("vehicle", "evidenceRef", value)} />
                  </div>
                  <div style={{ marginTop: 12 }}>
                    <TextArea label="Member explanation" value={state.vehicle?.memberExplanation} onChange={(value) => updateField("vehicle", "memberExplanation", value)} />
                  </div>
                  {!vehicleValidation.isValid && <ul style={{ margin: "6px 0 0 18px", color: "#8A341A" }}>{vehicleValidation.errors.map((error) => <li key={error}>{error}</li>)}</ul>}
                  {state.vehicle?.responseSubmitted && <p style={{ marginTop: 8 }}>Member explanation submitted · <DecisionBadge value={state.vehicle.reviewerDecision} /></p>}
                  <button type="button" style={{ ...styles.secondary, marginTop: 10 }} disabled={!vehicleValidation.isValid || Boolean(state.vehicle?.responseSubmitted)} onClick={submitVehicleResponse}>
                    {state.vehicle?.responseSubmitted ? "Vehicle explanation submitted" : "Submit vehicle explanation for review"}
                  </button>
                  {state.vehicle?.responseSubmitted && (
                    <div style={{ borderTop: "1px solid #E1E6EC", paddingTop: 12, marginTop: 14 }}>
                      <h3 style={styles.h3}>Reviewer decision — vehicle record</h3>
                      <Field label="Reviewer name / role (demonstration)" value={state.reviewerName} onChange={(value) => onVerificationStateChange((previous) => ({ ...previous, reviewerName: value }))} />
                      <Field label="Reviewer note / reason" value={state.vehicle?.reviewerNote} onChange={(value) => updateField("vehicle", "reviewerNote", value)} />
                      <div style={{ ...styles.row, marginTop: 10 }}>
                        <button type="button" style={styles.button} onClick={() => reviewDecision("vehicle", VERIFICATION_REVIEW_DECISIONS.ACCEPTED)}>Accept explanation</button>
                        <button type="button" style={styles.secondary} onClick={() => reviewDecision("vehicle", VERIFICATION_REVIEW_DECISIONS.MORE_INFORMATION)}>Request more information</button>
                        <DecisionBadge value={state.vehicle.reviewerDecision} />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p style={styles.muted}>No vehicle mismatch is present in this synthetic example. In production, vehicle ownership records would remain contextual unless a separate policy rule establishes relevance to contribution capacity.</p>
              )}
            </div>

            <div style={{ borderTop: "1px solid #E1E6EC", paddingTop: 12 }}>
              <h3 style={styles.h3}>Other corroboration sources — not queried in this demo</h3>
              <div style={styles.grid}>
                {[
                  ["KRA", checks.kra?.detail],
                  ["Business Registration Service", checks.businessRegistry?.detail],
                  ["Land Registry", checks.landRegistry?.detail]
                ].map(([label, detail]) => (
                  <div key={label} style={{ border: "1px solid #E1E6EC", borderRadius: 6, padding: 12 }}>
                    <strong>{label} · NOT CONNECTED</strong>
                    <p style={styles.muted}>{detail}</p>
                  </div>
                ))}
              </div>
              <p style={styles.muted}>A formal record can corroborate a particular fact; it does not, by itself, prove disposable household income. Missing formal records do not prove that an informal livelihood or business does not exist.</p>
            </div>
          </div>
        )}
      </section>

      <section style={styles.section}>
        <div style={styles.row}>
          <h2 style={styles.h2}>4. Verification event history</h2>
          <span style={styles.status}>LOCAL DEMO LOG</span>
        </div>
        {(state.events || []).length === 0 ? (
          <p style={styles.muted}>No verification actions have been recorded yet.</p>
        ) : (
          <ol style={{ margin: "8px 0 0", paddingLeft: 22, display: "grid", gap: 9 }}>
            {[...(state.events || [])].reverse().map((event) => (
              <li key={event.eventId}>
                <strong>{event.type.replaceAll("_", " ")}</strong> · {event.actor}
                <div style={styles.muted}>{new Date(event.occurredAt).toLocaleString("en-KE")}</div>
                <div>{event.detail}</div>
                <div style={{ ...styles.muted, fontSize: 12 }}>{event.disclaimer}</div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section style={{ ...styles.section, borderLeft: readiness.isReady ? "5px solid #23834D" : "5px solid #D18A29" }}>
        <div style={styles.row}>
          <h2 style={styles.h2}>5. Can this declaration move to calculation?</h2>
          <span style={styles.status}>{readiness.status.replaceAll("_", " ")}</span>
        </div>
        <p>{readiness.reason}</p>
        <p style={styles.muted}>A discrepancy is not a fraud determination. An unresolved discrepancy is held for clarification or a human decision; it is not silently converted into extra income or a higher contribution.</p>
        <div style={{ ...styles.row, marginTop: 12 }}>
          <button type="button" style={styles.secondary} onClick={onBack}>← Back to other money</button>
          <button type="button" style={styles.button} disabled={!readiness.isReady} onClick={onContinue}>Continue to declaration review →</button>
        </div>
      </section>
    </div>
  );
}
