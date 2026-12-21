import test from "node:test";
import assert from "node:assert/strict";
import {
  VERIFICATION_REVIEW_DECISIONS,
  buildDemoVerificationChecks,
  createDeclarationSnapshot,
  createInitialDeclarationVerificationState,
  fingerprintDeclaration,
  getVerificationReadiness,
  validateMpesaReconciliation,
  validateVehicleExplanation
} from "../src/lib/declaration-verification.js";

function makeSnapshot(overrides = {}) {
  const inputs = {
    householdHead: "Synthetic Household",
    county: "Nairobi",
    householdSize: 4,
    dependantCount: 2,
    headAge: 42,
    headGender: "FEMALE",
    assets: ["FEATURE_PHONE"],
    landAcreage: 0,
    grossMpesaMonthly: 65000,
    avgRetainedBalance: 4000,
    incomeSources: [{
      id: "income-1",
      label: "Synthetic kiosk",
      sourceType: "RETAIL_TRADE",
      amountReceivedKsh: 500000,
      monthsObserved: 12,
      openingStockKsh: 100000,
      closingStockKsh: 80000,
      expenses: [{ category: "STOCK_PURCHASES", amountKsh: 300000 }]
    }],
    ...overrides
  };
  return createDeclarationSnapshot({
    inputs,
    annualGrossReceiptsKsh: 500000,
    activeScenario: "Synthetic kiosk",
    version: 1,
    submittedAt: "2026-12-02T10:00:00.000Z",
    hasSourceLevelIncomeBase: true
  });
}

test("submitted declaration version retains the same income-base flag and fingerprint", () => {
  const inputs = {
    householdSize: 4,
    hasNoEarnedIncome: false,
    incomeSources: [{
      id: "income-1",
      sourceType: "SELF_EMPLOYMENT",
      amountReceivedKsh: 500000,
      monthsObserved: 12,
      directCostsKsh: 100000,
      expenses: [{ category: "STOCK_PURCHASES", amountKsh: 300000 }]
    }]
  };
  const currentForm = createDeclarationSnapshot({
    inputs,
    annualGrossReceiptsKsh: 500000,
    activeScenario: "Synthetic kiosk",
    hasSourceLevelIncomeBase: true,
    version: 1,
    submittedAt: "2026-12-02T10:00:00.000Z"
  });
  const submittedVersion = createDeclarationSnapshot({
    inputs,
    annualGrossReceiptsKsh: 500000,
    activeScenario: "Synthetic kiosk",
    hasSourceLevelIncomeBase: true,
    version: 2,
    submittedAt: "2026-12-02T10:00:00.000Z"
  });
  assert.equal(submittedVersion.fingerprint, currentForm.fingerprint);
  assert.equal(submittedVersion.snapshotData.hasSourceLevelIncomeBase, true);
});

test("declaration fingerprint changes when a declared cost is edited", () => {
  const first = makeSnapshot();
  const second = makeSnapshot({
    incomeSources: [{
      id: "income-1",
      label: "Synthetic kiosk",
      sourceType: "RETAIL_TRADE",
      amountReceivedKsh: 500000,
      monthsObserved: 12,
      openingStockKsh: 100000,
      closingStockKsh: 80000,
      expenses: [{ category: "STOCK_PURCHASES", amountKsh: 330000 }]
    }]
  });
  assert.notEqual(first.fingerprint, second.fingerprint);
});

test("declaration fingerprint changes when an asset is added", () => {
  const first = makeSnapshot();
  const second = makeSnapshot({ assets: ["FEATURE_PHONE", "MOTORCYCLE"] });
  assert.notEqual(first.fingerprint, second.fingerprint);
  assert.equal(fingerprintDeclaration(first.snapshotData), first.fingerprint);
});

test("declaration fingerprint changes when a duplicate relationship or overlap changes", () => {
  const base = makeSnapshot();
  const linked = makeSnapshot({
    incomeSources: [{
      id: "income-1",
      label: "Synthetic kiosk",
      sourceType: "RETAIL_TRADE",
      amountReceivedKsh: 500000,
      monthsObserved: 12,
      openingStockKsh: 100000,
      closingStockKsh: 80000,
      includedInSourceId: "income-parent",
      overlapAmountKsh: 120000,
      expenses: [{ category: "STOCK_PURCHASES", amountKsh: 300000 }]
    }]
  });
  const changedOverlap = makeSnapshot({
    incomeSources: [{
      id: "income-1",
      label: "Synthetic kiosk",
      sourceType: "RETAIL_TRADE",
      amountReceivedKsh: 500000,
      monthsObserved: 12,
      openingStockKsh: 100000,
      closingStockKsh: 80000,
      includedInSourceId: "income-parent",
      overlapAmountKsh: 90000,
      expenses: [{ category: "STOCK_PURCHASES", amountKsh: 300000 }]
    }]
  });

  assert.notEqual(base.fingerprint, linked.fingerprint);
  assert.notEqual(linked.fingerprint, changedOverlap.fingerprint);
});

test("declaration fingerprint is stable when object key insertion order changes", () => {
  assert.equal(
    fingerprintDeclaration({ source: { amount: 100, category: "sales" }, id: "one" }),
    fingerprintDeclaration({ id: "one", source: { category: "sales", amount: 100 } })
  );
});

test("profile-only net estimates cannot be compared to gross incoming transactions", () => {
  const snapshot = createDeclarationSnapshot({
    inputs: { householdSize: 3, assets: ["FEATURE_PHONE"], incomeSources: [], hasNoEarnedIncome: false },
    annualGrossReceiptsKsh: 0,
    activeScenario: "Profile-only synthetic example",
    version: 1,
    submittedAt: "2026-12-02T10:00:00.000Z"
  });
  const checks = buildDemoVerificationChecks(snapshot);
  assert.equal(checks.mpesa.status, "BASE_NOT_DECLARED");
  assert.equal(checks.mpesa.declaredGrossReceiptsKsh, null);
  assert.equal(checks.mpesa.observedIncomingKsh, null);
  const state = createInitialDeclarationVerificationState();
  state.submittedDeclaration = snapshot;
  state.checks = checks;
  state.verificationRunAt = "2026-12-02T10:01:00.000Z";
  assert.equal(
    getVerificationReadiness({ state, currentFingerprint: snapshot.fingerprint }).status,
    "DECLARATION_BASE_REQUIRED"
  );
});

test("a synthetic motorcycle record does not match a car declaration", () => {
  const snapshot = makeSnapshot({ assets: ["CAR"] });
  const checks = buildDemoVerificationChecks(snapshot);
  assert.equal(checks.ntsa.discrepancy, true);
  assert.equal(checks.ntsa.declaredMotorcycleCount, 0);
});

test("M-PESA inflow difference is not automatically treated as earned income", () => {
  const snapshot = makeSnapshot();
  const checks = buildDemoVerificationChecks(snapshot);
  assert.equal(checks.mpesa.declaredGrossReceiptsKsh, 500000);
  assert.equal(checks.mpesa.observedIncomingKsh, 680000);
  assert.equal(checks.mpesa.differenceKsh, 180000);
  assert.match(checks.mpesa.detail, /not automatically treated as earned income/i);
});

test("M-PESA classification passes only when difference is reconciled with evidence references", () => {
  const valid = validateMpesaReconciliation({
    chamaKsh: "90000",
    loanKsh: "50000",
    remittanceKsh: "40000",
    chamaEvidenceRef: "CHAMA-001",
    loanEvidenceRef: "LOAN-002",
    remittanceEvidenceRef: "REMIT-003",
    memberExplanation: "These are group collections, a loan and family support."
  }, 180000);
  assert.equal(valid.isValid, true);
  assert.equal(valid.remainingKsh, 0);
  assert.equal(valid.classifiedTotalKsh, 180000);

  const missingEvidence = validateMpesaReconciliation({
    chamaKsh: "90000",
    loanKsh: "50000",
    remittanceKsh: "40000",
    chamaEvidenceRef: "",
    loanEvidenceRef: "LOAN-002",
    remittanceEvidenceRef: "REMIT-003",
    memberExplanation: "These are group collections, a loan and family support."
  }, 180000);
  assert.equal(missingEvidence.isValid, false);
  assert.ok(missingEvidence.errors.some((error) => /evidence reference/i.test(error)));

  const unexplained = validateMpesaReconciliation({
    chamaKsh: "90000",
    loanKsh: "50000",
    remittanceKsh: "20000",
    chamaEvidenceRef: "CHAMA-001",
    loanEvidenceRef: "LOAN-002",
    remittanceEvidenceRef: "REMIT-003",
    memberExplanation: "Some incoming amounts were family support."
  }, 180000);
  assert.equal(unexplained.isValid, false);
  assert.equal(unexplained.remainingKsh, 20000);
});

test("vehicle explanation requires a reason and supporting evidence reference", () => {
  assert.equal(validateVehicleExplanation({
    disposition: "SOLD_BEFORE_PERIOD",
    memberExplanation: "Vehicle was sold before the assessment window.",
    evidenceRef: "SALE-AGREEMENT-001"
  }).isValid, true);

  assert.equal(validateVehicleExplanation({
    disposition: "SOLD_BEFORE_PERIOD",
    memberExplanation: "Vehicle was sold before the assessment window.",
    evidenceRef: ""
  }).isValid, false);
});

test("verification gate stays closed until identity, mismatch response and review are complete", () => {
  const snapshot = makeSnapshot();
  const state = createInitialDeclarationVerificationState();
  state.submittedDeclaration = snapshot;
  state.checks = buildDemoVerificationChecks(snapshot);
  state.verificationRunAt = "2026-12-02T10:01:00.000Z";

  let readiness = getVerificationReadiness({ state, currentFingerprint: snapshot.fingerprint });
  assert.equal(readiness.isReady, false);
  assert.equal(readiness.status, "INCOME_RECONCILIATION_REQUIRED");

  state.mpesa.responseSubmitted = true;
  state.mpesa.reviewerDecision = VERIFICATION_REVIEW_DECISIONS.ACCEPTED;
  readiness = getVerificationReadiness({ state, currentFingerprint: snapshot.fingerprint });
  assert.equal(readiness.isReady, false);
  assert.equal(readiness.status, "ASSET_RECONCILIATION_REQUIRED");

  state.vehicle.responseSubmitted = true;
  state.vehicle.reviewerDecision = VERIFICATION_REVIEW_DECISIONS.ACCEPTED;
  readiness = getVerificationReadiness({ state, currentFingerprint: snapshot.fingerprint });
  assert.equal(readiness.isReady, true);
  assert.equal(readiness.status, "VERIFICATION_COMPLETE");
});

test("verification gate invalidates checks when declaration is changed after submission", () => {
  const submitted = makeSnapshot();
  const edited = makeSnapshot({ householdSize: 5 });
  const state = createInitialDeclarationVerificationState();
  state.submittedDeclaration = submitted;
  state.checks = buildDemoVerificationChecks(submitted);
  state.verificationRunAt = "2026-12-02T10:01:00.000Z";
  state.mpesa.responseSubmitted = true;
  state.mpesa.reviewerDecision = VERIFICATION_REVIEW_DECISIONS.ACCEPTED;
  state.vehicle.responseSubmitted = true;
  state.vehicle.reviewerDecision = VERIFICATION_REVIEW_DECISIONS.ACCEPTED;

  const readiness = getVerificationReadiness({ state, currentFingerprint: edited.fingerprint });
  assert.equal(readiness.isReady, false);
  assert.equal(readiness.status, "DECLARATION_CHANGED");
});
