/**
 * PresentationV3.jsx
 * 12-Slide Interactive Research Presentation Deck + Appendices A1 & A2
 * Layered directly over shared App state and the live calculation engine.
 */
import React, { useMemo, useState, useEffect, useRef } from "react";
import "./presentation-v3.css";
import ContributionStatementDocument from "./ContributionStatementDocument.jsx";
import {
  calculateHouseholdIncome,
  calculateIncomeSourcePreview,
  calculateMonthsFromDates,
  createZeroEarnedIncomeAssessment,
  INCOME_SOURCE_RULES,
  OPERATING_EXPENSE_CATEGORIES,
  EVIDENCE_ROUTE_OPTIONS,
  EVIDENCE_ROUTE_PLACEHOLDER,
  EVIDENCE_ROUTE_HELPER_TEXT,
  evaluateZeroIncomeConsistency,
  resolveEffectiveIncomeSources,
  DEFAULT_COMMON_ASSESSMENT_PERIOD
} from "../lib/household-income.js";
import {
  EARNED_SOURCE_TYPES,
  OTHER_MONEY_SOURCE_TYPES,
  getIncomeSourceUiRules
} from "../lib/assessment-flow.js";
import {
  CURRENT_DECLARED_INCOME_MODEL_ID,
  CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION
} from "../lib/model-versions-constants.js";
import {
  validateAssessmentInputs,
  OPTIONAL_DATA_SHARING_CHOICES,
  OPTIONAL_DATA_SHARING_SECTION_TITLE,
  OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE,
  PROCESSING_OBJECTION_DEMO_NOTICE,
  normalizeOptionalDataSharingChoice,
  resolvePrivacyPreferenceState
} from "../lib/AlgorithmSimulation.js";
import {
  createDeclarationVerificationRecord,
  checkDeclarationVerificationStatus,
  DECLARATION_VERIFICATION_DISCLAIMER
} from "../lib/declaration-verification.js";
import { buildReceiptViewModel } from "./receipt-view-model.js";
import { formatKshAmount } from "../lib/contribution-calculation.js";
import { recalculateCorrectedSource } from "./recalculate-correction.js";
import SourceCorrectionFields, {
  buildCorrectionDraft,
  buildCorrectionPayload,
  resolveCorrectionComparisonDisplay
} from "./SourceCorrectionFields.jsx";
import {
  DWELLING_LABELS,
  OWNERSHIP_LABELS,
  WATER_LABELS,
  LIGHTING_LABELS,
  formatEnumLabel,
  formatAssetsSummary,
  formatKsh,
  formatV3TextStatement
} from "./v3-statement-formatter.js";
import DeckShell from "./DeckShell.jsx";
import SlideOverview from "./SlideOverview.jsx";
import PresenterNotes from "./PresenterNotes.jsx";
import {
  CoverProcessDiagram,
  CaseStudyIllustration,
  CashFlowBranchDiagram
} from "./PresentationGraphics.jsx";
import {
  SCENARIO_LEDGER_SEEDS,
  getPresentationScenarioMeta,
  getUnifiedScenarioCatalog
} from "./scenario-ledgers.js";

const ALL_ASSET_OPTIONS = [
  ["RADIO", "Radio"],
  ["SMARTPHONE", "Smartphone"],
  ["TV", "TV"],
  ["FRIDGE", "Fridge"],
  ["COMPUTER", "Computer"],
  ["FEATURE_PHONE", "Feature phone"],
  ["MOTORCYCLE", "Motorcycle"],
  ["CAR", "Car"],
  ["BICYCLE", "Bicycle"]
];

const OPERATING_EXPENSE_OPTIONS = Object.entries(OPERATING_EXPENSE_CATEGORIES)
  .filter(([category]) => category !== "STOCK_PURCHASES")
  .reduce((options, [value, item]) => {
    if (!options.some((option) => option.label === item.label)) {
      options.push({ value, label: item.label });
    }
    return options;
  }, []);

const COMPLAINT_ISSUE_OPTIONS = [
  { value: "HOUSEHOLD_DETAILS", label: "Household particulars are incorrect" },
  { value: "HOUSEHOLD_SIZE", label: "Household size or dependants are incorrect" },
  { value: "GROSS_INCOME", label: "Income, sales or receipts are incorrect" },
  { value: "BUSINESS_COSTS", label: "Business costs or stock figures are incorrect" },
  { value: "OTHER_MONEY", label: "Other money was classified incorrectly" },
  { value: "AGI_ADJUSTMENT", label: "An income adjustment or AGI item is incorrect" },
  { value: "CONTRIBUTION", label: "The contribution amount or minimum is incorrect" },
  { value: "PAYMENT_STATUS", label: "The payment status is incorrect" },
  { value: "OTHER", label: "Another item on the statement is incorrect" }
];

function moneyNum(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n).toLocaleString("en-KE") : "0";
}

function getStockPurchases(src) {
  if (!Array.isArray(src?.expenses)) return 0;
  return src.expenses
    .filter((e) => e.category === "STOCK_PURCHASES")
    .reduce((s, e) => s + (Number(e.amountKsh) || 0), 0);
}

function getIncomeObservationPeriod(src) {
  const startDate = src?.observationStartDate || "";
  const endDate = src?.observationEndDate || "";
  if (!startDate || !endDate) {
    return {
      startDate,
      endDate,
      months: null,
      isComplete: false
    };
  }
  const computedMonths = calculateMonthsFromDates(startDate, endDate);
  const manualMonths =
    Number.isFinite(Number(src?.monthsObserved)) && Number(src.monthsObserved) > 0
      ? Number(src.monthsObserved)
      : null;

  return {
    startDate,
    endDate,
    months: manualMonths || computedMonths || null,
    isComplete: true
  };
}

function hasInventoryLedger(src) {
  if (!src) return false;
  const hasStockPurchase =
    Array.isArray(src.expenses) && src.expenses.some((e) => e.category === "STOCK_PURCHASES");
  const hasStockField =
    (src.openingStockKsh !== undefined && src.openingStockKsh !== null) ||
    (src.closingStockKsh !== undefined && src.closingStockKsh !== null);
  return hasStockPurchase || hasStockField;
}

function demoTypeBadgeLabel(meta) {
  if (!meta) return "Synthetic";
  if (meta.isSalariedControl) return "Salaried control";
  if (meta.demoType === "structured-ledger") return "Structured ledger";
  if (meta.demoType === "explicit-zero") return "Explicit zero income";
  if (meta.demoType === "profile-only") return "Profile-only example";
  return "Manual entry";
}

export default function PresentationV3({
  inputs,
  upd,
  toggleAsset,
  addListItem,
  updListItem,
  removeListItem,
  activeScenario,
  scenarios,
  loadScenario,
  onSelectCustom,
  adminParams,
  setAdminParams,
  results,
  onRunCalculation,
  classifying,
  formError,
  setHasAcknowledgedDemo,
  onSwitchToWorkspace,
  counties = [],
  isMeetingMode = false
}) {
  const [screen, setScreen] = useState("intro");
  const [statementTableView, setStatementTableView] = useState(true);
  const [copiedStatement, setCopiedStatement] = useState(false);
  const [showFullStatement, setShowFullStatement] = useState(false);
  const [showAssetsEditor, setShowAssetsEditor] = useState(false);
  const [verifiedDeclarationRecord, setVerifiedDeclarationRecord] = useState(null);
  const assetsDialogRef = useRef(null);
  const fullStatementDialogRef = useRef(null);

  useEffect(() => {
    if (showAssetsEditor) {
      assetsDialogRef.current?.focus?.();
    }
  }, [showAssetsEditor]);

  useEffect(() => {
    if (showFullStatement) {
      fullStatementDialogRef.current?.focus?.();
    }
  }, [showFullStatement]);

  // Presenter overlay state
  const [showDeckNotes, setShowDeckNotes] = useState(false);
  const [showDeckOverview, setShowDeckOverview] = useState(false);

  // Interactive exhibit UI state (strictly view state; never feeds calculation inputs)
  const [coverStage, setCoverStage] = useState("ledger");
  const [openQuestionId, setOpenQuestionId] = useState("01");
  const [livingSectionsOpen, setLivingSectionsOpen] = useState({
    dwelling: true,
    utilities: true
  });
  const [activeWaterfallStage, setActiveWaterfallStage] = useState("net");
  const [activeFlowCategory, setActiveFlowCategory] = useState("chama");
  const [activeProvenanceStep, setActiveProvenanceStep] = useState("CALCULATED");
  const [showFingerprintDetails, setShowFingerprintDetails] = useState(false);
  const [reviewSectionsExpanded, setReviewSectionsExpanded] = useState(true);
  const [activeCalcStep, setActiveCalcStep] = useState(1);
  const [complaintStep, setComplaintStep] = useState(1);

  // Appendix A1 correction state (F-09: always start blank — never prefill member claim or evidence ref)
  const [selectedCorrectionSourceId, setSelectedCorrectionSourceId] = useState("");
  const [correctionDraft, setCorrectionDraft] = useState(null);
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionEvidenceRef, setCorrectionEvidenceRef] = useState("");
  const [showCorrectedStatement, setShowCorrectedStatement] = useState(false);
  const correctedStatementRef = useRef(null);

  // Citizen complaint / correction request demonstration (local to this presentation session).
  const [complaintCategory, setComplaintCategory] = useState("");
  const [complaintEntry, setComplaintEntry] = useState("");
  const [complaintCurrentValue, setComplaintCurrentValue] = useState("");
  const [complaintCorrectValue, setComplaintCorrectValue] = useState("");
  const [complaintComment, setComplaintComment] = useState("");
  const [complaintEvidenceRef, setComplaintEvidenceRef] = useState("");
  const [complaintError, setComplaintError] = useState("");
  const [complaintSubmission, setComplaintSubmission] = useState(null);

  const resetComplaintForm = () => {
    setComplaintCategory("");
    setComplaintEntry("");
    setComplaintCurrentValue("");
    setComplaintCorrectValue("");
    setComplaintComment("");
    setComplaintEvidenceRef("");
    setComplaintError("");
    setComplaintSubmission(null);
  };

  const navigate = (id) => {
    setScreen(id);
  };

  const scenarioMeta = useMemo(
    () => getPresentationScenarioMeta(activeScenario),
    [activeScenario]
  );

  const allSources = Array.isArray(inputs.incomeSources) ? inputs.incomeSources : [];
  const effectiveSources = useMemo(
    () => resolveEffectiveIncomeSources(allSources, inputs.hasNoEarnedIncome === true),
    [allSources, inputs.hasNoEarnedIncome]
  );

  const earnedEntries = useMemo(
    () =>
      allSources
        .map((src, originalIndex) => ({ src, originalIndex }))
        .filter(({ src }) => {
          const rule = INCOME_SOURCE_RULES[src.sourceType] || INCOME_SOURCE_RULES.OTHER_EARNED;
          return rule.bucket === "EARNED";
        }),
    [allSources]
  );

  const otherMoneyEntries = useMemo(
    () =>
      allSources
        .map((src, originalIndex) => ({ src, originalIndex }))
        .filter(({ src }) => {
          const rule = INCOME_SOURCE_RULES[src.sourceType] || INCOME_SOURCE_RULES.OTHER_EARNED;
          return rule.bucket !== "EARNED";
        }),
    [allSources]
  );

  const hasStructuredSources = effectiveSources.length > 0;
  const assessmentPeriod = inputs.commonAssessmentPeriod || DEFAULT_COMMON_ASSESSMENT_PERIOD;

  // Live household income ledger preview (calculation engine runs only after Review confirmation)
  const liveIncomeSnapshot = useMemo(() => {
    if (hasStructuredSources || (inputs.hasNoEarnedIncome === true && allSources.length > 0)) {
      return calculateHouseholdIncome(effectiveSources, assessmentPeriod, {
        hasNoEarnedIncome: inputs.hasNoEarnedIncome === true,
        requireObservationDates: true
      });
    }
    if (inputs.hasNoEarnedIncome) {
      return createZeroEarnedIncomeAssessment(assessmentPeriod);
    }
    const monthly = Number(inputs.monthlyNetEarnedIncome || 0);
    return {
      isValid: true,
      calculationStatus: "PROFILE_ONLY_BASELINE",
      canPopulatePrototypeEarnedIncomeBase: true,
      canIssueFormalStatement: false,
      monthlyEarnedNetKsh: monthly,
      reviewOnlyMonthlyEarnedNetKsh: monthly,
      annualisedEarnedNetKsh: monthly * 12,
      reviewOnlyAnnualisedEarnedNetKsh: monthly * 12,
      lines: [],
      reviewFlags: [
        {
          code: "DIRECT_ENTRY_DEMO_BASELINE",
          message:
            "Profile-only synthetic baseline: monthly net figure without an authored trade or expense ledger."
        }
      ],
      duplicateRelationships: [],
      monthlyPolicyReviewResourcesKsh: 0,
      monthlyNonEarnedFlowsKsh: 0,
      monthlyFiduciaryFlowsKsh: 0,
      requiresManualReview: false,
      requiresPolicyDecision: false,
      assessmentInputMode: "PROFILE_ONLY_DEMO",
      calculationVersion: CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION
    };
  }, [hasStructuredSources, allSources.length, effectiveSources, assessmentPeriod, inputs.hasNoEarnedIncome, inputs.monthlyNetEarnedIncome]);

  const zeroIncomeConsistency = useMemo(
    () => evaluateZeroIncomeConsistency(allSources, inputs.hasNoEarnedIncome === true),
    [allSources, inputs.hasNoEarnedIncome]
  );

  const verificationModelVersion =
    results?.next?.modelVersion || CURRENT_DECLARED_INCOME_MODEL_ID;
  const verificationCalculationVersion =
    liveIncomeSnapshot?.calculationVersion || CURRENT_HOUSEHOLD_INCOME_LEDGER_VERSION;

  const verificationStatus = useMemo(
    () =>
      checkDeclarationVerificationStatus(verifiedDeclarationRecord, {
        inputs,
        commonAssessmentPeriod: assessmentPeriod,
        adminParams,
        calculationResult: liveIncomeSnapshot,
        modelVersion: verificationModelVersion,
        calculationVersion: verificationCalculationVersion
      }),
    [
      verifiedDeclarationRecord,
      inputs,
      assessmentPeriod,
      adminParams,
      liveIncomeSnapshot,
      verificationModelVersion,
      verificationCalculationVersion
    ]
  );

  const inputValidation = useMemo(() => {
    const previewInputs = {
      ...inputs,
      monthlyNetEarnedIncome: inputs.hasNoEarnedIncome
        ? 0
        : hasStructuredSources
          ? liveIncomeSnapshot.monthlyEarnedNetKsh ?? liveIncomeSnapshot.reviewOnlyMonthlyEarnedNetKsh ?? 0
          : inputs.monthlyNetEarnedIncome
    };
    return validateAssessmentInputs(previewInputs);
  }, [inputs, hasStructuredSources, liveIncomeSnapshot]);

  const earnedLinesLive = (liveIncomeSnapshot.lines || []).filter(
    (l) => l.bucket === "EARNED" && l.isActive !== false
  );
  const isProfileOnlyScenario =
    !inputs.hasNoEarnedIncome &&
    earnedEntries.length === 0 &&
    activeScenario !== "Custom" &&
    scenarioMeta.demoType === "profile-only";

  const liveGrossAnnual =
    earnedLinesLive.length > 0
      ? earnedLinesLive.reduce((s, l) => s + (l.totalReceivedKsh || 0), 0)
      : inputs.hasNoEarnedIncome
        ? 0
        : isProfileOnlyScenario
          ? null
          : Number(inputs.monthlyNetEarnedIncome || 0) * 12;

  const liveCostsAnnual =
    earnedLinesLive.length > 0
      ? earnedLinesLive.reduce((s, l) => s + (l.totalReportedCostsKsh || 0), 0)
      : inputs.hasNoEarnedIncome
        ? 0
        : null;

  const hasInventoryReview = (liveIncomeSnapshot.reviewFlags || []).some(
    (flag) => flag.code === "INVENTORY_RECONCILIATION_REQUIRED"
  );

  const liveNetAnnual =
    earnedLinesLive.length > 0
      ? earnedLinesLive.reduce((s, l) => s + (l.reportedNetKsh || 0), 0)
      : inputs.hasNoEarnedIncome
        ? 0
        : Number(inputs.monthlyNetEarnedIncome || 0) * 12;

  // Immutable receipt view model once results exist
  const receipt = useMemo(() => {
    if (!results?.next) return null;
    try {
      return buildReceiptViewModel(results);
    } catch {
      return null;
    }
  }, [results]);

  const monospacedStatementText = useMemo(() => {
    if (!results || !receipt) return "";
    return formatV3TextStatement(results, receipt);
  }, [results, receipt]);

  useEffect(() => {
    setShowFullStatement(false);
    setShowAssetsEditor(false);
    setVerifiedDeclarationRecord(null);
    setCorrectionReason("");
    setCorrectionEvidenceRef("");
    resetComplaintForm();
  }, [activeScenario]);

  useEffect(() => {
    resetComplaintForm();
    setCorrectionReason("");
    setCorrectionEvidenceRef("");
  }, [results]);

  // Reset Appendix A1 correction defaults when results update
  useEffect(() => {
    if (!receipt) {
      setSelectedCorrectionSourceId("");
      setCorrectionDraft(null);
      setShowCorrectedStatement(false);
      return;
    }
    const primary = receipt.incomeLines?.[0];
    if (primary) {
      setSelectedCorrectionSourceId(String(primary.sourceId));
      const suggestedGross =
        primary.grossReceivedKsh >= 540000
          ? primary.grossReceivedKsh - 20000
          : primary.grossReceivedKsh;
      const rawSource = (Array.isArray(results?.d?.incomeSources) ? results.d.incomeSources : []).find(
        (s) => String(s?.id) === String(primary.sourceId)
      );
      setCorrectionDraft(
        rawSource ? buildCorrectionDraft(rawSource, { suggestedGross }) : null
      );
    } else {
      setSelectedCorrectionSourceId("");
      setCorrectionDraft(null);
    }
    setShowCorrectedStatement(false);
  }, [results, receipt]);

  const selectedCorrectionRawSource = useMemo(() => {
    if (!results?.d?.incomeSources || !selectedCorrectionSourceId) return null;
    return (
      results.d.incomeSources.find(
        (s) => String(s?.id) === String(selectedCorrectionSourceId)
      ) || null
    );
  }, [results, selectedCorrectionSourceId]);

  // Live Appendix A1 correction via immutable cloned snapshot
  const correctionPreview = useMemo(() => {
    if (!results?.next || !receipt || !selectedCorrectionSourceId || !selectedCorrectionRawSource || !correctionDraft) {
      return { error: null, output: null };
    }

    try {
      const payload = buildCorrectionPayload(selectedCorrectionRawSource, correctionDraft, {
        includeGross: true,
        includeCosts: true
      });
      const output = recalculateCorrectedSource({
        originalInputs: results.d,
        originalResults: results,
        sourceId: selectedCorrectionSourceId,
        ...payload,
        explanation: correctionReason.trim(),
        evidenceRef: correctionEvidenceRef,
        adminParams: results.adminParamsSnapshot || adminParams
      });
      return { error: null, output };
    } catch (err) {
      return { error: err.message, output: null };
    }
  }, [
    results,
    receipt,
    selectedCorrectionSourceId,
    selectedCorrectionRawSource,
    correctionDraft,
    correctionReason,
    correctionEvidenceRef,
    adminParams
  ]);

  const correctedReceipt = useMemo(() => {
    if (!correctionPreview.output?.revisedResults) return null;
    try {
      return buildReceiptViewModel(correctionPreview.output.revisedResults);
    } catch {
      return null;
    }
  }, [correctionPreview]);

  const correctedStatementText = useMemo(() => {
    if (!correctionPreview.output?.revisedResults || !correctedReceipt) return "";
    return formatV3TextStatement(correctionPreview.output.revisedResults, correctedReceipt);
  }, [correctionPreview, correctedReceipt]);

  // Display labels
  const headName =
    inputs.householdHead?.trim() ||
    (activeScenario && activeScenario !== "Custom"
      ? scenarioMeta.displayLabel.split("—")[0].trim()
      : "Household");
  const countyDisplay = inputs.county || "Not recorded";
  const genderDisplay =
    inputs.headGender === "FEMALE" || inputs.headGender === "F"
      ? "Female"
      : inputs.headGender === "MALE" || inputs.headGender === "M"
        ? "Male"
        : "Not stated";

  const isCustomWithoutDirect =
    activeScenario === "Custom" &&
    !inputs.hasNoEarnedIncome &&
    earnedEntries.length === 0 &&
    inputs.allowDemoDirectEntry !== true;

  const isProvisionalPolicy = liveIncomeSnapshot.calculationStatus === "PROVISIONAL_PENDING_POLICY";
  const isBlockedReview =
    !liveIncomeSnapshot.isValid ||
    liveIncomeSnapshot.canPopulatePrototypeEarnedIncomeBase === false ||
    liveIncomeSnapshot.calculationStatus?.startsWith("BLOCKED_") ||
    isCustomWithoutDirect ||
    !inputValidation.isValid;

  const handleConfirmAndCalculate = (extraOpts = {}) => {
    const allowProvisionalHighCost =
      extraOpts?.allowProvisionalHighCostReview === true &&
      liveIncomeSnapshot.isProvisionalHighCostReview === true;
    if ((isBlockedReview && !allowProvisionalHighCost) || classifying) return;
    setHasAcknowledgedDemo(true);
    onRunCalculation({
      allowProvisionalHighCostReview: allowProvisionalHighCost,
      onComplete: () => {
        navigate("logic");
      }
    });
  };

  const handleCopyStatement = async () => {
    const textToCopy =
      screen === "correction" && correctedStatementText
        ? correctedStatementText
        : monospacedStatementText;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedStatement(true);
      setTimeout(() => setCopiedStatement(false), 1800);
    } catch {
      setCopiedStatement(false);
    }
  };

  const handleComplaintSubmit = (event) => {
    event.preventDefault();
    const requiredFields = [
      complaintCategory,
      complaintEntry,
      complaintCurrentValue,
      complaintCorrectValue,
      complaintComment
    ];
    if (requiredFields.some((value) => !String(value || "").trim())) {
      setComplaintError("Complete the issue type, statement entry, current value, correct information and explanation before submitting.");
      return;
    }

    const issue = COMPLAINT_ISSUE_OPTIONS.find((option) => option.value === complaintCategory);
    const submittedAt = new Intl.DateTimeFormat("en-KE", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Nairobi"
    }).format(new Date());

    setComplaintSubmission({
      reference: `DEMO-CR-${Date.now().toString(36).toUpperCase()}`,
      status: "LOCAL_COMPLAINT_AWAITING_REVIEW",
      isOfficialSubmission: false,
      receiptReference: receipt?.reference || "No statement reference",
      memberName: receipt?.household?.headName || headName || "Household",
      issueLabel: issue?.label || "Other statement issue",
      entry: complaintEntry.trim(),
      currentValue: complaintCurrentValue.trim(),
      correctValue: complaintCorrectValue.trim(),
      comment: complaintComment.trim(),
      evidenceRef: complaintEvidenceRef.trim(),
      submittedAt
    });
    setComplaintError("");
  };

  // Ledger helper: update stock purchases OR individual expense rows cleanly
  const updateStockPurchases = (originalIndex, rawValue) => {
    const src = allSources[originalIndex];
    if (!src) return;
    const numericVal = rawValue === "" ? "" : Math.max(0, Number(rawValue) || 0);
    const existing = Array.isArray(src.expenses) ? [...src.expenses] : [];
    const stockIdx = existing.findIndex((e) => e.category === "STOCK_PURCHASES");

    const updatedExpenses =
      stockIdx >= 0
        ? existing.map((e, i) => (i === stockIdx ? { ...e, amountKsh: numericVal } : e))
        : [
            {
              id: `exp-stock-${src.id || originalIndex}`,
              category: "STOCK_PURCHASES",
              amountKsh: numericVal,
              description: "Stock purchases"
            },
            ...existing
          ];

    const totalDirect = updatedExpenses.reduce((sum, e) => sum + (Number(e.amountKsh) || 0), 0);
    updListItem("incomeSources", originalIndex, "expenses", updatedExpenses);
    updListItem("incomeSources", originalIndex, "directCostsKsh", totalDirect);
  };

  const updateExpenseItemAmount = (originalIndex, expenseIndex, rawValue) => {
    const src = allSources[originalIndex];
    if (!src) return;
    const numericVal = rawValue === "" ? "" : Math.max(0, Number(rawValue) || 0);
    const existing = Array.isArray(src.expenses) ? [...src.expenses] : [];
    const updatedExpenses = existing.map((e, i) =>
      i === expenseIndex ? { ...e, amountKsh: numericVal } : e
    );
    const totalDirect = updatedExpenses.reduce((sum, e) => sum + (Number(e.amountKsh) || 0), 0);
    updListItem("incomeSources", originalIndex, "expenses", updatedExpenses);
    updListItem("incomeSources", originalIndex, "directCostsKsh", totalDirect);
  };

  const updateExpenseItemCategory = (originalIndex, expenseIndex, category) => {
    const src = allSources[originalIndex];
    if (!src) return;
    const updatedExpenses = (Array.isArray(src.expenses) ? src.expenses : []).map((expense, i) =>
      i === expenseIndex ? { ...expense, category } : expense
    );
    updListItem("incomeSources", originalIndex, "expenses", updatedExpenses);
  };

  const addOperatingExpense = (originalIndex) => {
    const src = allSources[originalIndex];
    if (!src) return;
    const existingExpenses = Array.isArray(src.expenses) ? [...src.expenses] : [];
    if (existingExpenses.length === 0 && Number(src.directCostsKsh) > 0) {
      existingExpenses.push({
        id: `exp-operating-legacy-${src.id || originalIndex}-${Date.now()}`,
        category: "OTHER_OPERATING",
        amountKsh: Number(src.directCostsKsh),
        description: "Previously reported business costs"
      });
    }
    const updatedExpenses = [
      ...existingExpenses,
      {
        id: `exp-operating-${src.id || originalIndex}-${Date.now()}`,
        category: "OTHER_OPERATING",
        amountKsh: 0,
        description: "Reported business expense"
      }
    ];
    const totalDirect = updatedExpenses.reduce((sum, expense) => sum + (Number(expense.amountKsh) || 0), 0);
    updListItem("incomeSources", originalIndex, "expenses", updatedExpenses);
    updListItem("incomeSources", originalIndex, "directCostsKsh", totalDirect);
  };

  const removeOperatingExpense = (originalIndex, expenseIndex) => {
    const src = allSources[originalIndex];
    if (!src) return;
    const updatedExpenses = (Array.isArray(src.expenses) ? src.expenses : []).filter((_, i) => i !== expenseIndex);
    const totalDirect = updatedExpenses.reduce((sum, expense) => sum + (Number(expense.amountKsh) || 0), 0);
    updListItem("incomeSources", originalIndex, "expenses", updatedExpenses);
    updListItem("incomeSources", originalIndex, "directCostsKsh", totalDirect);
  };

  const enableInventoryReporting = (originalIndex) => {
    const src = allSources[originalIndex];
    if (!src) return;
    const existingExpenses = Array.isArray(src.expenses) ? [...src.expenses] : [];
    const hadExpenses = existingExpenses.length > 0;
    const hasStockPurchases = existingExpenses.some((expense) => expense.category === "STOCK_PURCHASES");
    if (!hasStockPurchases) {
      existingExpenses.unshift({
        id: `exp-stock-${src.id || originalIndex}-${Date.now()}`,
        category: "STOCK_PURCHASES",
        amountKsh: 0,
        description: "Stock purchases"
      });
    }
    if (!hadExpenses && Number(src.directCostsKsh) > 0) {
      existingExpenses.push({
        id: `exp-operating-${src.id || originalIndex}-${Date.now()}`,
        category: "OTHER_OPERATING",
        amountKsh: Number(src.directCostsKsh),
        description: "Previously reported operating costs"
      });
    }
    const totalDirect = existingExpenses.reduce((sum, expense) => sum + (Number(expense.amountKsh) || 0), 0);
    updListItem("incomeSources", originalIndex, "openingStockKsh", src.openingStockKsh ?? 0);
    updListItem("incomeSources", originalIndex, "closingStockKsh", src.closingStockKsh ?? 0);
    updListItem("incomeSources", originalIndex, "expenses", existingExpenses);
    updListItem("incomeSources", originalIndex, "directCostsKsh", totalDirect);
  };

  const renderCalculationGate = (screenTitle) => (
    <div className="v3-gate-card">
      <div className="v3-slide-eyebrow">Confirmation required before computation</div>
      <h2 className="v3-slide-subtitle">
        Confirm the household declaration on Slide 09 before viewing {screenTitle.toLowerCase()}.
      </h2>
      <p className="v3-slide-copy" style={{ fontSize: 16 }}>
        Nothing is computed until the room reviews the entered household profile, living context,
        earned-income ledger, and separated cash flows. That guarantees every trace and statement
        matches a confirmed snapshot.
      </p>
      <div className="v3-slide-actions">
        <button type="button" className="v3-btn" onClick={() => navigate("review")}>
          Go to Review declaration (09)
        </button>
        {!isBlockedReview && (
          <button
            type="button"
            className="v3-btn primary"
            disabled={classifying}
            onClick={handleConfirmAndCalculate}
          >
            {classifying ? "Calculating..." : "Confirm & run calculation now →"}
          </button>
        )}
      </div>
    </div>
  );

  const scenarioGroups = getUnifiedScenarioCatalog(scenarios);
  const scenarioSelectionSummary =
    scenarioMeta.demoType === "structured-ledger"
      ? "A preloaded earned-income record is available to inspect and edit on the next screens."
      : scenarioMeta.demoType === "explicit-zero"
        ? "This example begins with an explicit declaration of no earned income. You can inspect the household information before review."
        : scenarioMeta.demoType === "profile-only"
          ? "This profile has no source-level business ledger. The prototype will not invent gross receipts or itemised costs."
          : "A blank household form is ready for manual entry. No sample household information has been loaded.";

  return (
    <>
      <DeckShell
        activeSlideId={screen}
        setActiveSlideId={navigate}
        results={results}
        activeScenario={activeScenario}
        scenarios={scenarios}
        onSelectScenario={loadScenario}
        onSelectCustom={onSelectCustom}
        onExitToWorkspace={onSwitchToWorkspace}
        showNotes={showDeckNotes}
        setShowNotes={setShowDeckNotes}
        showOverview={showDeckOverview}
        setShowOverview={setShowDeckOverview}
        isMeetingMode={isMeetingMode}
      >
        {/* ════════════════════════════════════════════════════════════════
            SLIDE 01 · OPENING (LIGHT EDITORIAL EXHIBIT COVER)
           ════════════════════════════════════════════════════════════════ */}
        {screen === "intro" && (
          <div className="v3-slide-body v3-slide-intro">
            <div className="v3-cover-exhibit-grid">
              <div className="v3-cover-lead">
                <div className="v3-cover-kicker-row">
                  <span className="v3-folio-num">01 / 12</span>
                  <span className="v3-folio-eyebrow">INDEPENDENT RESEARCH · KENYA</span>
                  <span className="v3-folio-badge v3-folio-badge--gold">
                    Synthetic demonstration data
                  </span>
                </div>

                <h1 className="v3-cover-headline">
                  Understanding household income, beyond turnover.
                </h1>

                <p className="v3-cover-subcopy">
                  A structured research exhibit examining how non-salaried Kenyan households earn,
                  spend, and contribute — separating gross business turnover from allowable costs and
                  keeping custodial funds separate from earned income.
                </p>

                <div className="v3-cover-pill-row">
                  <span className="v3-folio-badge v3-folio-badge--blue">Research prototype</span>
                  <span className="v3-folio-badge">
                    No live SHA, KRA, NTSA, bank, or M-Pesa API
                  </span>
                </div>

                <div className="v3-cover-actions">
                  <button
                    type="button"
                    className="v3-btn primary"
                    onClick={() => navigate("question")}
                  >
                    Begin the briefing →
                  </button>
                  <button
                    type="button"
                    className="v3-btn"
                    onClick={() => navigate("scenario")}
                  >
                    Choose a household (03)
                  </button>
                </div>
              </div>

              <div className="v3-cover-diagram-card">
                <div className="v3-cover-kicker-row" style={{ justifyContent: "space-between", width: "100%" }}>
                  <span className="v3-folio-eyebrow">Assessment method · 01 — 04</span>
                  <span className="v3-folio-badge v3-folio-badge--green">{scenarioMeta.displayLabel}</span>
                </div>

                <CoverProcessDiagram
                  activeStage={coverStage}
                  onSelectStage={setCoverStage}
                />

                <div className="v3-cover-stage-note">
                  {coverStage === "household" && (
                    <>
                      <strong>01 · Household context</strong>
                      <p>Captures household composition, location, and dependants without turning dwelling features into silent income.</p>
                    </>
                  )}
                  {coverStage === "sources" && (
                    <>
                      <strong>02 · Separate income sources</strong>
                      <p>Each trade, casual wage, farm harvest, and non-earned cash transfer is recorded separately within one common period.</p>
                    </>
                  )}
                  {coverStage === "ledger" && (
                    <>
                      <strong>03 · Accounting ledger</strong>
                      <p>Computes cost of goods sold from opening stock, purchases, and closing stock before subtracting verified operating costs.</p>
                    </>
                  )}
                  {coverStage === "statement" && (
                    <>
                      <strong>04 · Itemised statement</strong>
                      <p>Produces a reviewable record showing what was declared, calculated, blocked for review, or open to citizen correction.</p>
                    </>
                  )}
                </div>

                <div className="v3-cover-live-strip">
                  <span>Live ledger net annualised base</span>
                  <strong>
                    KSh {moneyNum(liveNetAnnual ?? liveIncomeSnapshot.annualisedEarnedNetKsh ?? liveIncomeSnapshot.reviewOnlyAnnualisedEarnedNetKsh ?? 0)}
                  </strong>
                </div>
              </div>
            </div>

            <div className="v3-cover-index-strip">
              <div className="v3-cover-index-item">
                <strong>01 · Question</strong>
                <span>Why turnover ≠ earnings for informal households</span>
              </div>
              <div className="v3-cover-index-item">
                <strong>02 · Record</strong>
                <span>Editable profile, inventory ledger, and separated cash flows</span>
              </div>
              <div className="v3-cover-index-item">
                <strong>03 · Confirm</strong>
                <span>Fail-closed review checks and mandatory confirmation gate</span>
              </div>
              <div className="v3-cover-index-item">
                <strong>04 · Explain</strong>
                <span>Statutory steps, itemised statement, and correction audit</span>
              </div>
            </div>

            <div className="v3-slide-folio-foot">
              <span>01 / OPENING · CONTEXT &amp; SCOPE</span>
              <span>Prototype research model — not an official SHA assessment</span>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 02 · THE ASSESSMENT QUESTION
           ════════════════════════════════════════════════════════════════ */}
        {screen === "question" && (
          <div className="v3-slide-body v3-problem-slide">
            <div className="v3-folio-header">
              <div>
                <div className="v3-folio-eyebrow">02 / The assessment problem</div>
                <h1 className="v3-folio-title v3-slide-title">
                  A statement should explain the assessment — not just show a figure.
                </h1>
              </div>
              <div className="v3-folio-meta">
                <span className="v3-folio-badge v3-folio-badge--blue">Explainability · itemisation · review</span>
              </div>
            </div>

            <div className="v3-question-layout">
              <aside className="v3-question-thesis">
                <div className="v3-folio-eyebrow">Why explanation matters</div>
                <h2>Transparency before calculation.</h2>
                <p>
                  A household should be able to understand how its assessment was reached. The statement
                  should make the information, treatment and reasoning visible so that a member or
                  reviewer can follow the decision and identify an error.
                </p>
                <div className="v3-problem-outcome" style={{ marginTop: 18 }}>
                  <span>THE RESEARCH OBJECTIVE</span>
                  <strong>
                    An understandable, itemised and reviewable assessment statement — from declared
                    information to final outcome.
                  </strong>
                </div>
              </aside>

              <div className="v3-problem-list v3-disclosure-stack" aria-label="Problems the research prototype is designed to address">
                {[
                  {
                    id: "01",
                    tag: "INFORMATION",
                    heading: "What information was recorded?",
                    summary: "The household profile, declared income sources, business costs and other cash flows should be visible in one coherent record.",
                    detail: "Instead of collapsing household attributes into an opaque score, every declared input remains identifiable by source, date range, and ownership."
                  },
                  {
                    id: "02",
                    tag: "TREATMENT",
                    heading: "How was each item treated?",
                    summary: "The statement should distinguish what was included, excluded or held for review — and explain the reason for that treatment.",
                    detail: "Loans, custodial chama deposits, and unverified duplicate-income claims cannot silently alter earned income without documented human review."
                  },
                  {
                    id: "03",
                    tag: "CALCULATION",
                    heading: "How was the assessment reached?",
                    summary: "The calculation path, assumptions and adjustments should be presented in order, rather than hidden behind one unexplained result.",
                    detail: "Gross sales, cost of goods sold, operating expenses, annualisation, and statutory contribution rules appear step by step."
                  },
                  {
                    id: "04",
                    tag: "CORRECTION",
                    heading: "What happens when something is wrong?",
                    summary: "A member and reviewer should be able to inspect the source information, record a correction and see what changed.",
                    detail: "Corrections recalculate against the original frozen 12-month period without overwriting the original record."
                  }
                ].map((item) => {
                  const isOpen = openQuestionId === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`v3-problem-point v3-disclosure-item${isOpen ? " is-open" : ""}`}
                    >
                      <button
                        type="button"
                        className="v3-disclosure-trigger"
                        aria-expanded={isOpen}
                        onClick={() => setOpenQuestionId(isOpen ? "" : item.id)}
                      >
                        <span className="v3-disclosure-head">
                          <span className="v3-problem-index v3-disclosure-code">
                            {item.id} · {item.tag}
                          </span>
                          <h2 className="v3-disclosure-title">{item.heading}</h2>
                        </span>
                        <span className="v3-disclosure-toggle">
                          {isOpen ? "Hide note −" : "Inspect note +"}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="v3-disclosure-panel">
                          <p>{item.summary}</p>
                          <p>{item.detail}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="v3-slide-actions">
              <button type="button" className="v3-btn" onClick={() => navigate("intro")}>
                ← Opening
              </button>
              <button type="button" className="v3-btn primary" onClick={() => navigate("scenario")}>
                Choose a test household →
              </button>
            </div>
          </div>
        )}
        {/* ════════════════════════════════════════════════════════════════
            SLIDE 03 · CHOOSE A HOUSEHOLD
           ════════════════════════════════════════════════════════════════ */}
        {screen === "scenario" && (
          <div className="v3-slide-body v3-scenario-slide">
            <div className="v3-folio-header">
              <div>
                <div className="v3-folio-eyebrow">03 / Select a demonstration household</div>
                <h1 className="v3-folio-title v3-slide-title">Choose a household to walk through the process.</h1>
                <p className="v3-slide-copy v3-scenario-intro">
                  Select a synthetic example to prefill the assessment. You will inspect and can edit
                  its information before the prototype calculates anything.
                </p>
              </div>
              <button
                type="button"
                className={`v3-btn${activeScenario === "Custom" ? " primary" : ""}`}
                onClick={onSelectCustom}
              >
                {activeScenario === "Custom" ? "✓ Blank manual entry selected" : "Start with a blank form"}
              </button>
            </div>

            {/* Featured visual case study index */}
            <div className="v3-case-showcase-grid" aria-label="Featured synthetic household illustrations">
              {(() => {
                const preferredKeys = [
                  "Wanjiru — Retail Market Trader",
                  "Mama Wanjiku",
                  "Samuel (Bodaboda)"
                ];
                const picked = preferredKeys.filter((k) => scenarioGroups.earningCases.includes(k));
                const featuredKeys = picked.length === 3 ? picked : scenarioGroups.earningCases.slice(0, 3);
                return featuredKeys;
              })().map((name) => {
                const seed = SCENARIO_LEDGER_SEEDS[name];
                const isSelected = activeScenario === name;
                return (
                  <button
                    key={name}
                    type="button"
                    className={`v3-case-feature-card${isSelected ? " is-selected" : ""}`}
                    onClick={() => loadScenario(name)}
                    aria-pressed={isSelected}
                  >
                    <CaseStudyIllustration scenarioKey={name} label={seed.displayLabel} />
                    <div className="v3-case-feature-meta">
                      <span className="v3-folio-badge v3-folio-badge--blue">{demoTypeBadgeLabel(seed)}</span>
                      {isSelected && <span className="v3-folio-badge v3-folio-badge--green">Selected</span>}
                    </div>
                    <strong className="v3-case-feature-title">{seed.displayLabel}</strong>
                    <span className="v3-case-feature-desc">{seed.shortRole}</span>
                  </button>
                );
              })}
            </div>

            <div className="v3-scenario-groups" aria-label="Demonstration household categories">
              <section className="v3-scenario-group v3-scenario-group--primary">
                <div className="v3-scenario-group-heading">
                  <span>GROUP 01</span>
                  <h2>Declared-earnings households</h2>
                  <p>Examples with an income source record to inspect and edit.</p>
                </div>
                <div className="v3-scenario-options" role="list" aria-label="Declared-earnings households">
                  {scenarioGroups.earningCases.map((name, index) => {
                    const seed = SCENARIO_LEDGER_SEEDS[name];
                    const isSelected = activeScenario === name;
                    return (
                      <button
                        key={name}
                        type="button"
                        role="listitem"
                        className={`v3-scenario-option${isSelected ? " is-selected" : ""}`}
                        onClick={() => loadScenario(name)}
                        aria-pressed={isSelected}
                      >
                        <span className="v3-scenario-option-index">{String(index + 1).padStart(2, "0")}</span>
                        <span className="v3-scenario-option-content">
                          <span className="v3-scenario-option-kind">{demoTypeBadgeLabel(seed)}</span>
                          <strong>{seed.displayLabel}</strong>
                          <small>{seed.shortRole}</small>
                        </span>
                        <span className="v3-scenario-option-state" aria-hidden="true">{isSelected ? "✓" : "＋"}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <div className="v3-scenario-groups-secondary">
                <section className="v3-scenario-group">
                  <div className="v3-scenario-group-heading">
                    <span>GROUP 02</span>
                    <h2>Reference cases</h2>
                    <p>Different assessment conditions for comparison.</p>
                  </div>
                  <div className="v3-scenario-options" role="list" aria-label="Reference households">
                    {scenarioGroups.referenceCases.map((name, index) => {
                      const seed = SCENARIO_LEDGER_SEEDS[name];
                      const isSelected = activeScenario === name;
                      return (
                        <button
                          key={name}
                          type="button"
                          role="listitem"
                          className={`v3-scenario-option${isSelected ? " is-selected" : ""}`}
                          onClick={() => loadScenario(name)}
                          aria-pressed={isSelected}
                        >
                          <span className="v3-scenario-option-index">{String(index + 1).padStart(2, "0")}</span>
                          <span className="v3-scenario-option-content">
                            <span className="v3-scenario-option-kind">{demoTypeBadgeLabel(seed)}</span>
                            <strong>{seed.displayLabel}</strong>
                            <small>{seed.shortRole}</small>
                          </span>
                          <span className="v3-scenario-option-state" aria-hidden="true">{isSelected ? "✓" : "＋"}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="v3-scenario-group v3-scenario-group--profile">
                  <div className="v3-scenario-group-heading">
                    <span>GROUP 03</span>
                    <h2>Profile-only examples</h2>
                    <p>Household details without an invented source-level business ledger.</p>
                  </div>
                  <div className="v3-scenario-options" role="list" aria-label="Profile-only examples">
                    {scenarioGroups.profileOnly.map((name, index) => {
                      const seed = SCENARIO_LEDGER_SEEDS[name];
                      const isSelected = activeScenario === name;
                      return (
                        <button
                          key={name}
                          type="button"
                          role="listitem"
                          className={`v3-scenario-option${isSelected ? " is-selected" : ""}`}
                          onClick={() => loadScenario(name)}
                          aria-pressed={isSelected}
                        >
                          <span className="v3-scenario-option-index">{String(index + 1).padStart(2, "0")}</span>
                          <span className="v3-scenario-option-content">
                            <span className="v3-scenario-option-kind">{demoTypeBadgeLabel(seed)}</span>
                            <strong>{seed.displayLabel}</strong>
                            <small>{seed.shortRole}</small>
                          </span>
                          <span className="v3-scenario-option-state" aria-hidden="true">{isSelected ? "✓" : "＋"}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>

            <div className="v3-scenario-selection">
              <div>
                <span className="v3-scenario-selection-label">CURRENT SELECTION</span>
                <strong>{scenarioMeta.displayLabel}</strong>
                <p>{scenarioSelectionSummary}</p>
              </div>
              <button type="button" className="v3-btn primary" onClick={() => navigate("household")}>
                Continue to household form →
              </button>
            </div>
          </div>
        )}
        {/* ════════════════════════════════════════════════════════════════
            SLIDE 04 · HOUSEHOLD PROFILE
           ════════════════════════════════════════════════════════════════ */}
        {screen === "household" && (
          <div className="v3-slide-body">
            <div className="v3-folio-header">
              <div>
                <div className="v3-folio-eyebrow">04 / Household profile</div>
                <h1 className="v3-folio-title v3-slide-title">Enter the household details.</h1>
              </div>
              <div className="v3-folio-meta">
                <span className="v3-folio-badge v3-folio-badge--blue">Synthetic profile · Editable</span>
              </div>
            </div>

            <div className="v3-household-editorial-grid">
              <form
                className="v3-form-sheet v3-household-form"
                aria-label="Household registration and assessment form"
                onSubmit={(event) => event.preventDefault()}
              >
                <div className="v3-household-form-banner">
                  <div>
                    <span>SOCIAL HEALTH CONTRIBUTION RESEARCH · DATA CAPTURE</span>
                    <strong>Household registration and assessment form</strong>
                    <p>Enter each detail in the labelled field. Use information declared by the household; leave unknown details unrecorded rather than estimating them.</p>
                  </div>
                  <b>FORM 01 · PROFILE</b>
                </div>
                <div className="v3-form-section">
                  <div className="v3-form-section-title">
                    <strong>1. Household identification and composition</strong>
                    <span>Enter the member and household details below</span>
                  </div>
                  <div className="v3-form-grid">
                    <div className="v3-field">
                      <label htmlFor="v3-head-name">Full name of household head</label>
                      <input
                        id="v3-head-name"
                        value={inputs.householdHead ?? ""}
                        placeholder="e.g. Wanjiru"
                        onChange={(e) => upd("householdHead", e.target.value)}
                      />
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-county">County</label>
                      <select
                        id="v3-county"
                        value={inputs.county || "Nakuru"}
                        onChange={(e) => upd("county", e.target.value)}
                      >
                        {counties.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-hh-size">Total number of people in household</label>
                      <input
                        id="v3-hh-size"
                        type="number"
                        min={1}
                        max={20}
                        value={inputs.householdSize === "" ? "" : (inputs.householdSize ?? "")}
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("householdSize", raw === "" ? "" : Math.max(1, Math.round(Number(raw) || 1)));
                        }}
                        onBlur={() => {
                          if (!inputs.householdSize || Number(inputs.householdSize) < 1) {
                            upd("householdSize", 1);
                          }
                        }}
                      />
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-dependants">Number of dependants declared</label>
                      <input
                        id="v3-dependants"
                        type="number"
                        min={0}
                        max={20}
                        value={inputs.dependantCount === "" || inputs.dependantCount === null || inputs.dependantCount === undefined ? "" : inputs.dependantCount}
                        placeholder="Not recorded"
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("dependantCount", raw === "" ? null : Math.max(0, Math.round(Number(raw) || 0)));
                        }}
                      />
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-head-age">Age of household head</label>
                      <input
                        id="v3-head-age"
                        type="number"
                        min={15}
                        max={110}
                        value={inputs.headAge === "" ? "" : (inputs.headAge ?? "")}
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("headAge", raw === "" ? "" : Math.max(0, Math.round(Number(raw) || 0)));
                        }}
                        onBlur={() => {
                          const n = Number(inputs.headAge);
                          if (!Number.isFinite(n) || n < 15) upd("headAge", 15);
                          else if (n > 110) upd("headAge", 110);
                        }}
                      />
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-head-gender">Gender of household head</label>
                      <select
                        id="v3-head-gender"
                        value={inputs.headGender || "FEMALE"}
                        onChange={(e) => upd("headGender", e.target.value)}
                      >
                        <option value="FEMALE">Female</option>
                        <option value="MALE">Male</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="v3-form-section">
                  <div className="v3-form-section-title">
                    <strong>2. Support and vulnerability information</strong>
                    <span>Record only what the household declares</span>
                  </div>
                  <div className="v3-form-grid">
                    <div className="v3-field">
                      <label htmlFor="v3-aid">Social assistance recipient?</label>
                      <select
                        id="v3-aid"
                        value={inputs.receivesAid ? "Yes" : "No"}
                        onChange={(e) => upd("receivesAid", e.target.value === "Yes")}
                      >
                        <option value="No">No</option>
                        <option value="Yes">Yes (Inua Jamii / cash transfer)</option>
                      </select>
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-chronic">Chronic illness / disability</label>
                      <select
                        id="v3-chronic"
                        value={
                          inputs.hasChronicIllness && inputs.hasRegisteredDisability
                            ? "BOTH"
                            : inputs.hasChronicIllness
                              ? "CHRONIC"
                              : inputs.hasRegisteredDisability
                                ? "DISABILITY"
                                : "NONE"
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          upd("hasChronicIllness", val === "CHRONIC" || val === "BOTH");
                          upd("hasRegisteredDisability", val === "DISABILITY" || val === "BOTH");
                        }}
                      >
                        <option value="NONE">None reported</option>
                        <option value="CHRONIC">Chronic illness (CHE context)</option>
                        <option value="DISABILITY">Registered disability (NCPWD)</option>
                        <option value="BOTH">Both reported</option>
                      </select>
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-data-sharing">{OPTIONAL_DATA_SHARING_SECTION_TITLE}</label>
                      <select
                        id="v3-data-sharing"
                        value={normalizeOptionalDataSharingChoice(inputs)}
                        onChange={(e) => {
                          upd("optionalDataSharingChoice", e.target.value);
                        }}
                      >
                        <option value={OPTIONAL_DATA_SHARING_CHOICES.NO_REQUEST_MADE}>No optional sharing request</option>
                        <option value={OPTIONAL_DATA_SHARING_CHOICES.CONSENT_GRANTED}>Demonstration preference granted (hypothetical scenario only — not actual consent)</option>
                        <option value={OPTIONAL_DATA_SHARING_CHOICES.CONSENT_DECLINED}>Demonstration preference declined (hypothetical scenario only)</option>
                        <option
                          value={OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN}
                          disabled={inputs.hasPriorOptionalConsentRecord !== true}
                        >
                          {inputs.hasPriorOptionalConsentRecord === true
                            ? "Demonstration preference withdrawn (relative to prior session preference)"
                            : "Withdrawal unavailable (no prior demonstration preference recorded)"}
                        </option>
                        <option value={OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED}>Draft processing-objection note — Demonstration record only (not submitted to SHA or ODPC)</option>
                      </select>
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-assistance-request">Optional assistance pathway</label>
                      <select
                        id="v3-assistance-request"
                        value={inputs.memberAssistanceRequested ? "Yes" : "No"}
                        onChange={(e) => upd("memberAssistanceRequested", e.target.value === "Yes")}
                      >
                        <option value="No">Not requested</option>
                        <option value="Yes">Request optional assistance (illustrative only)</option>
                      </select>
                    </div>
                  </div>
                  <p style={{ marginTop: 10, marginBottom: 0, fontSize: 12.5, color: "var(--sha-ink-secondary)", lineHeight: 1.45 }}>
                    <strong>{OPTIONAL_DATA_SHARING_SECTION_TITLE}:</strong>{" "}
                    {normalizeOptionalDataSharingChoice(inputs) === OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED
                      ? `${PROCESSING_OBJECTION_DEMO_NOTICE} `
                      : ""}
                    {OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE}
                    {inputs.memberAssistanceRequested
                      ? " Illustrative assistance pathway only — no actual CHP referral has been transmitted."
                      : ""}
                  </p>
                </div>
            </form>

            <aside className="v3-household-summary-panel" aria-label="Live household summary">
              <div className="v3-folio-eyebrow">Live declaration summary</div>
              <h3>{inputs.householdHead || headName || "Unassigned household head"}</h3>
              <dl className="v3-summary-dl">
                <div>
                  <dt>County</dt>
                  <dd>{inputs.county || "Not entered"}</dd>
                </div>
                <div>
                  <dt>Household size</dt>
                  <dd>{inputs.householdSize || 1} member(s)</dd>
                </div>
                <div>
                  <dt>Dependants</dt>
                  <dd>{inputs.dependantCount ?? 0}</dd>
                </div>
                <div>
                  <dt>Social assistance</dt>
                  <dd>{inputs.receivesAid ? "Yes (Cash transfer)" : "No"}</dd>
                </div>
                <div>
                  <dt>Health / disability flag</dt>
                  <dd>
                    {inputs.hasChronicIllness && inputs.hasRegisteredDisability
                      ? "Chronic illness & disability"
                      : inputs.hasChronicIllness
                        ? "Chronic illness"
                        : inputs.hasRegisteredDisability
                          ? "Registered disability"
                          : "None reported"}
                  </dd>
                </div>
                <div>
                  <dt>Privacy preference (demo)</dt>
                  <dd>{resolvePrivacyPreferenceState(inputs).effectiveStatus}</dd>
                </div>
                <div>
                  <dt>Assistance pathway</dt>
                  <dd>{inputs.memberAssistanceRequested ? "Requested (illustrative only)" : "Not requested"}</dd>
                </div>
              </dl>
              <span className="v3-folio-badge v3-folio-badge--gold">
                Profile edits reset any stale calculated output
              </span>
            </aside>
            </div>

            <div className="v3-slide-actions">
              <button type="button" className="v3-btn" onClick={() => navigate("scenario")}>
                ← Choose household
              </button>
              <button type="button" className="v3-btn primary" onClick={() => navigate("living")}>
                Living circumstances →
              </button>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 05 · LIVING CIRCUMSTANCES
           ════════════════════════════════════════════════════════════════ */}
        {screen === "living" && (
          <div className="v3-slide-body">
            <div className="v3-folio-header">
              <div>
                <div className="v3-folio-eyebrow">05 / Living circumstances</div>
                <h1 className="v3-folio-title v3-slide-title">Where and how does the household live?</h1>
              </div>
              <div className="v3-folio-meta">
                <span className="v3-folio-badge v3-folio-badge--blue">Context only · not converted into income</span>
              </div>
            </div>

            <div className="v3-two-col-grid">
              <div className="v3-form-sheet" style={{ display: "grid", gap: 16 }}>
                <div className="v3-collapsible-section">
                  <button
                    type="button"
                    className="v3-collapsible-trigger"
                    aria-expanded={livingSectionsOpen.dwelling}
                    onClick={() =>
                      setLivingSectionsOpen((prev) => ({ ...prev, dwelling: !prev.dwelling }))
                    }
                  >
                    <h3>Dwelling &amp; tenure</h3>
                    <span className="v3-disclosure-toggle">
                      {livingSectionsOpen.dwelling ? "Collapse −" : "Expand +"}
                    </span>
                  </button>
                  {livingSectionsOpen.dwelling && (
                    <div className="v3-collapsible-body">
                      <div className="v3-form-grid">
                        <div className="v3-field">
                          <label htmlFor="v3-dwelling">Dwelling type</label>
                          <select
                            id="v3-dwelling"
                            value={inputs.dwellingType || "BUNGALOW"}
                            onChange={(e) => upd("dwellingType", e.target.value)}
                          >
                            <option value="BUNGALOW">Bungalow</option>
                            <option value="APARTMENT">Flat / Apartment</option>
                            <option value="TRADITIONAL">Traditional</option>
                            <option value="SHANTY">Informal / Shanty</option>
                            <option value="ROOM">Single room</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                        <div className="v3-field">
                          <label htmlFor="v3-ownership">Ownership status</label>
                          <select
                            id="v3-ownership"
                            value={inputs.ownershipStatus || "OWNED"}
                            onChange={(e) => upd("ownershipStatus", e.target.value)}
                          >
                            <option value="OWNED">Owner-occupied</option>
                            <option value="RENTED">Rented</option>
                            <option value="FAMILY">Family-owned</option>
                          </select>
                        </div>
                        {inputs.ownershipStatus === "RENTED" && (
                          <div className="v3-field">
                            <label htmlFor="v3-rent">Monthly rent paid (KSh)</label>
                            <input
                              id="v3-rent"
                              type="number"
                              min={0}
                              value={inputs.monthlyRent === "" ? "" : (inputs.monthlyRent ?? "")}
                              onChange={(e) => {
                                const raw = e.target.value;
                                upd("monthlyRent", raw === "" ? "" : Math.max(0, Number(raw) || 0));
                              }}
                              onBlur={() => {
                                if (inputs.monthlyRent === "") upd("monthlyRent", 0);
                              }}
                            />
                          </div>
                        )}
                        <div className="v3-field">
                          <label htmlFor="v3-wall">Wall construction</label>
                          <select
                            id="v3-wall"
                            value={inputs.wallMaterial || "STONE"}
                            onChange={(e) => upd("wallMaterial", e.target.value)}
                          >
                            <option value="STONE">Stone</option>
                            <option value="BRICK">Brick</option>
                            <option value="WOOD">Wood</option>
                            <option value="IRON_SHEETS">Iron sheets</option>
                            <option value="MUD">Mud</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="v3-collapsible-section">
                  <button
                    type="button"
                    className="v3-collapsible-trigger"
                    aria-expanded={livingSectionsOpen.utilities}
                    onClick={() =>
                      setLivingSectionsOpen((prev) => ({ ...prev, utilities: !prev.utilities }))
                    }
                  >
                    <h3>Household utilities &amp; energy</h3>
                    <span className="v3-disclosure-toggle">
                      {livingSectionsOpen.utilities ? "Collapse −" : "Expand +"}
                    </span>
                  </button>
                  {livingSectionsOpen.utilities && (
                    <div className="v3-collapsible-body">
                      <div className="v3-form-grid">
                        <div className="v3-field">
                          <label htmlFor="v3-water">Water source</label>
                          <select
                            id="v3-water"
                            value={inputs.waterSource || "PUBLIC_TAP"}
                            onChange={(e) => upd("waterSource", e.target.value)}
                          >
                            <option value="PUBLIC_TAP">Public tap</option>
                            <option value="PIPED_DWELLING">Piped into dwelling</option>
                            <option value="PIPED_YARD">Piped into yard</option>
                            <option value="BOREHOLE">Borehole</option>
                            <option value="WELL">Protected well</option>
                            <option value="RIVER">River / stream</option>
                          </select>
                        </div>
                        <div className="v3-field">
                          <label htmlFor="v3-lighting">Lighting energy</label>
                          <select
                            id="v3-lighting"
                            value={inputs.lightingEnergy || "ELECTRICITY"}
                            onChange={(e) => upd("lightingEnergy", e.target.value)}
                          >
                            <option value="ELECTRICITY">Electricity</option>
                            <option value="SOLAR">Solar</option>
                            <option value="KEROSENE">Kerosene</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                        <div className="v3-field">
                          <label htmlFor="v3-cooking">Cooking fuel</label>
                          <select
                            id="v3-cooking"
                            value={inputs.cookingEnergy || "CHARCOAL"}
                            onChange={(e) => upd("cookingEnergy", e.target.value)}
                          >
                            <option value="CHARCOAL">Charcoal</option>
                            <option value="LPG">LPG / gas</option>
                            <option value="ELECTRICITY">Electricity</option>
                            <option value="FIREWOOD">Firewood</option>
                            <option value="KEROSENE">Kerosene</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <aside className="v3-side-note v3-surface-blue" style={{ padding: 20 }}>
                <div className="v3-note-label">PMTI vs Declared-Income treatment</div>
                <h4>A stone house or smartphone is not liquid earnings.</h4>
                <p>
                  Some proxy instruments use housing and service characteristics in statistical prediction.
                  This prototype records living circumstances separately from declared cash earnings,
                  so they remain visible for review without being treated as monthly cash income.
                </p>
                <div className="v3-mini-rule" />
                <div className="v3-note-label">Recorded summary</div>
                <ul>
                  <li>
                    {formatEnumLabel(inputs.dwellingType, DWELLING_LABELS)} ·{" "}
                    {formatEnumLabel(inputs.ownershipStatus, OWNERSHIP_LABELS).toLowerCase()}
                  </li>
                  <li>
                    Water: {formatEnumLabel(inputs.waterSource, WATER_LABELS)} ·{" "}
                    {formatEnumLabel(inputs.lightingEnergy, LIGHTING_LABELS)}
                  </li>
                  <li>Assets: {formatAssetsSummary(inputs.assets)}</li>
                </ul>
                <button
                  type="button"
                  className="v3-btn v3-assets-open-link"
                  style={{ marginTop: 10 }}
                  onClick={() => setShowAssetsEditor(true)}
                >
                  Edit assets, land & livestock →
                </button>
              </aside>
            </div>

            <div className="v3-slide-actions">
              <button type="button" className="v3-btn" onClick={() => navigate("household")}>
                ← Household profile
              </button>
              <button type="button" className="v3-btn primary" onClick={() => navigate("income")}>
                Income reporting form →
              </button>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 06 · INCOME REPORTING FORM
           ════════════════════════════════════════════════════════════════ */}
        {screen === "income" && (
          <div className="v3-slide-body">
            <div className="v3-slide-header">
              <div>
                <div className="v3-slide-eyebrow">06 / Income reporting</div>
                <h1 className="v3-slide-title">Record what the household reports.</h1>
              </div>
              <span className="v3-period-chip">Enter figures for each income source</span>
            </div>

            <div className="v3-income-reporting-intro">
              <strong>First: Report the household's actual figures</strong>
              <p>Use the labelled fields below. Enter the total amounts for the number of months covered. The income report underneath each form is prepared automatically; do not enter figures into that report.</p>
            </div>

            <label className="v3-zero-toggle">
              <input
                type="checkbox"
                checked={Boolean(inputs.hasNoEarnedIncome)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  upd("hasNoEarnedIncome", checked);
                  const nextConsistency = evaluateZeroIncomeConsistency(allSources, checked);
                  if (checked && !nextConsistency.hasConflict) {
                    upd("monthlyNetEarnedIncome", 0);
                  }
                }}
              />
              <span>
                <strong>Household declares zero earned income</strong>. Only applicable when the
                household has no active positive earned-income records under Regulation 18(2).
              </span>
            </label>

            {inputs.hasNoEarnedIncome && zeroIncomeConsistency.hasConflict ? (
              <div className="v3-alert-box" role="alert">
                <strong>Conflicting declaration (F-01):</strong>{" "}
                {zeroIncomeConsistency.message}
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="v3-btn"
                    onClick={() => upd("hasNoEarnedIncome", false)}
                  >
                    Keep populated income sources (uncheck zero declaration)
                  </button>
                  <button
                    type="button"
                    className="v3-btn"
                    onClick={() => {
                      upd("incomeSources", []);
                      upd("monthlyNetEarnedIncome", 0);
                    }}
                  >
                    Clear earned sources &amp; confirm zero income
                  </button>
                </div>
              </div>
            ) : inputs.hasNoEarnedIncome ? (
              <div className="v3-formula-note">
                <b>Zero earned income declared (Mzee Kamau / zero-earnings pathway · not independently verified)</b>
                <p>
                  Earned-income base is KSh 0/month per member declaration. Under Regulation 18(2),
                  non-salaried households default to the KSh 300/month minimum reference. Applying
                  KSh 300/month does <strong>not</strong> constitute an approval for financial
                  assistance under Regulation 19.
                </p>
              </div>
            ) : earnedEntries.length > 0 ? (
              <>
                {earnedEntries.map(({ src, originalIndex }, idx) => {
                const rule = INCOME_SOURCE_RULES[src.sourceType] || INCOME_SOURCE_RULES.OTHER_EARNED;
                const uiRules = getIncomeSourceUiRules(src);
                const preview = calculateIncomeSourcePreview(src, effectiveSources, assessmentPeriod, {
                  snapshot: liveIncomeSnapshot
                });
                const period = getIncomeObservationPeriod(src);
                const months = preview.observationMonths;
                const datesMissing = !period.isComplete;
                const gross = preview.totalReceivedKsh;
                const showInventory = uiRules.showOperatingExpenses && (preview.hasInventory || hasInventoryLedger(src));
                const opening = preview.openingStockKsh ?? (Number(src.openingStockKsh) || 0);
                const purchases = preview.stockPurchasesKsh ?? getStockPurchases(src);
                const closing = preview.closingStockKsh ?? (Number(src.closingStockKsh) || 0);
                const hasInvalidClosingStock = preview.hasInvalidClosingStock;
                const inventoryNeedsReview = showInventory && preview.inventoryNeedsReview;
                const cogs = preview.costOfGoodsSoldKsh;
                const nonStockExpenses = Array.isArray(src.expenses)
                  ? src.expenses
                      .map((expense, expenseIndex) => ({ expense, expenseIndex }))
                      .filter(({ expense }) => expense.category !== "STOCK_PURCHASES")
                  : [];
                const otherOperatingCosts = preview.otherOperatingCostsKsh;
                const totalCosts = preview.totalReportedCostsKsh;
                const net = preview.reportedNetKsh;
                const averageMonthlyNetKsh = preview.averageMonthlyNetKsh;
                const previewAwaiting = !preview.isPreviewResolved;
                const sourceLabel = src.label || rule.label;
                const grossFieldLabel =
                  src.sourceType === "EMPLOYMENT_WAGES"
                    ? "Gross wages received during the period"
                    : "Gross sales or receipts during the period";

                return (
                  <section key={src.id || originalIndex} className="v3-income-source">
                    <div className="v3-income-source-head">
                      <div>
                        <span className="v3-income-source-kicker">Income source {idx + 1}</span>
                        <h3>{sourceLabel}</h3>
                      </div>
                      {earnedEntries.length > 1 && (
                        <button
                          type="button"
                          className="v3-text-link v3-danger-link"
                          onClick={() => removeListItem("incomeSources", originalIndex)}
                        >
                          Remove source
                        </button>
                      )}
                    </div>

                    <div className="v3-income-form-section">
                      <h4>1. Identify the income source</h4>
                      <div className="v3-income-form-grid">
                        <label className="v3-income-field" htmlFor={`income-source-name-${idx}`}>
                          <span>Business or income source name</span>
                          <input
                            id={`income-source-name-${idx}`}
                            type="text"
                            value={src.label || ""}
                            placeholder="Enter the business or work name"
                            onChange={(e) => updListItem("incomeSources", originalIndex, "label", e.target.value)}
                          />
                        </label>
                        <label className="v3-income-field" htmlFor={`income-source-type-${idx}`}>
                          <span>Type of income</span>
                          <select
                            id={`income-source-type-${idx}`}
                            value={src.sourceType}
                            onChange={(e) => {
                              const nextType = e.target.value;
                              updListItem("incomeSources", originalIndex, "sourceType", nextType);
                              if (!INCOME_SOURCE_RULES[nextType]?.costsAllowed) {
                                updListItem("incomeSources", originalIndex, "directCostsKsh", 0);
                                updListItem("incomeSources", originalIndex, "expenses", []);
                              }
                            }}
                          >
                            {EARNED_SOURCE_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {INCOME_SOURCE_RULES[type]?.label || type}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="v3-income-field" htmlFor={`income-evidence-route-${idx}`}>
                          <span>Recordkeeping / evidence basis</span>
                          <select
                            id={`income-evidence-route-${idx}`}
                            value={src.evidenceRoute || ""}
                            onChange={(e) => updListItem("incomeSources", originalIndex, "evidenceRoute", e.target.value || null)}
                          >
                            <option value="">{EVIDENCE_ROUTE_PLACEHOLDER}</option>
                            {EVIDENCE_ROUTE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                          <small style={{ color: "var(--sha-muted)", fontSize: 12, lineHeight: 1.35, marginTop: 4 }}>
                            {EVIDENCE_ROUTE_HELPER_TEXT}
                          </small>
                        </label>
                        <label className="v3-income-field" htmlFor={`income-period-start-${idx}`}>
                          <span>Reporting period start date</span>
                          <input
                            id={`income-period-start-${idx}`}
                            type="date"
                            max={period.endDate || undefined}
                            value={period.startDate}
                            onChange={(e) => {
                              const nextDate = e.target.value;
                              updListItem("incomeSources", originalIndex, "observationStartDate", nextDate || "");
                              if (!nextDate || !src.observationEndDate) {
                                updListItem("incomeSources", originalIndex, "monthsObserved", null);
                              } else {
                                const calcM = calculateMonthsFromDates(nextDate, src.observationEndDate);
                                if (calcM) updListItem("incomeSources", originalIndex, "monthsObserved", calcM);
                              }
                            }}
                          />
                        </label>
                        <label className="v3-income-field" htmlFor={`income-period-end-${idx}`}>
                          <span>Reporting period end date</span>
                          <input
                            id={`income-period-end-${idx}`}
                            type="date"
                            min={period.startDate || undefined}
                            value={period.endDate}
                            onChange={(e) => {
                              const nextDate = e.target.value;
                              updListItem("incomeSources", originalIndex, "observationEndDate", nextDate || "");
                              if (!nextDate || !src.observationStartDate) {
                                updListItem("incomeSources", originalIndex, "monthsObserved", null);
                              } else {
                                const calcM = calculateMonthsFromDates(src.observationStartDate, nextDate);
                                if (calcM) updListItem("incomeSources", originalIndex, "monthsObserved", calcM);
                              }
                            }}
                          />
                        </label>
                      </div>
                      {datesMissing && (
                        <div className="v3-alert-box warn" style={{ marginTop: 10 }}>
                          <strong>Observation dates missing (provisional):</strong> Both a start and end date are required. The prototype will not fabricate a 12-month window.
                        </div>
                      )}
                    </div>

                    <div className="v3-income-form-section">
                      <h4>2. Report money received</h4>
                      <div className="v3-income-form-grid v3-income-form-grid--single">
                        <label className="v3-income-field" htmlFor={`income-gross-${idx}`}>
                          <span>{grossFieldLabel} (KSh)</span>
                          <input
                            id={`income-gross-${idx}`}
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            value={src.amountReceivedKsh ?? ""}
                            placeholder="Enter total received in KSh"
                            onChange={(e) => {
                              const raw = e.target.value;
                              updListItem(
                                "incomeSources",
                                originalIndex,
                                "amountReceivedKsh",
                                raw === "" ? "" : Math.max(0, Number(raw) || 0)
                              );
                            }}
                          />
                          <small>Enter the total received across the full period, not a monthly estimate.</small>
                        </label>
                      </div>
                    </div>

                    {uiRules.showOperatingExpenses && (
                      <div className="v3-income-form-section">
                        <div className="v3-income-section-heading">
                          <div>
                            <h4>3. Report stock and business costs</h4>
                            <p>Only enter costs that relate to earning this income.</p>
                          </div>
                          {!showInventory && (
                            <button
                              type="button"
                              className="v3-text-link"
                              onClick={() => enableInventoryReporting(originalIndex)}
                            >
                              + Add stock / inventory details
                            </button>
                          )}
                        </div>

                        {showInventory && (
                          <>
                            <div className="v3-income-form-grid v3-income-stock-grid">
                              <label className="v3-income-field" htmlFor={`income-opening-stock-${idx}`}>
                                <span>Value of stock at the start (KSh)</span>
                                <input
                                  id={`income-opening-stock-${idx}`}
                                  type="number"
                                  min={0}
                                  step={1}
                                  inputMode="numeric"
                                  value={src.openingStockKsh ?? ""}
                                  placeholder="Enter opening stock value"
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    updListItem(
                                      "incomeSources",
                                      originalIndex,
                                      "openingStockKsh",
                                      raw === "" ? "" : Math.max(0, Number(raw) || 0)
                                    );
                                  }}
                                />
                                <small>Value of goods available when the reporting period began.</small>
                              </label>
                              <label className="v3-income-field" htmlFor={`income-stock-purchases-${idx}`}>
                                <span>Total stock purchases during the period (KSh)</span>
                                <input
                                  id={`income-stock-purchases-${idx}`}
                                  type="number"
                                  min={0}
                                  step={1}
                                  inputMode="numeric"
                                  value={src.expenses?.find((expense) => expense.category === "STOCK_PURCHASES")?.amountKsh ?? ""}
                                  placeholder="Enter total spent on stock"
                                  onChange={(e) => updateStockPurchases(originalIndex, e.target.value)}
                                />
                                <small>Total paid for goods bought for resale during the period.</small>
                              </label>
                              <label className="v3-income-field" htmlFor={`income-closing-stock-${idx}`}>
                                <span>Value of stock remaining at the end (KSh)</span>
                                <input
                                  id={`income-closing-stock-${idx}`}
                                  type="number"
                                  min={0}
                                  step={1}
                                  inputMode="numeric"
                                  value={src.closingStockKsh ?? ""}
                                  placeholder="Enter closing stock value"
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    updListItem(
                                      "incomeSources",
                                      originalIndex,
                                      "closingStockKsh",
                                      raw === "" ? "" : Math.max(0, Number(raw) || 0)
                                    );
                                  }}
                                />
                                <small>Value of goods still unsold at the end of the period.</small>
                              </label>
                            </div>
                            <p className="v3-income-help">
                              Opening and closing stock are values of goods at two points in time. They are not monthly income figures.
                            </p>
                          </>
                        )}

                        <div className="v3-income-expenses-heading">
                          <h5>Other operating expenses</h5>
                          <span>Examples: rent, transport, labour, repairs and licence fees.</span>
                        </div>

                        {nonStockExpenses.length > 0 ? (() => {
                          const sigCounts = new Map();
                          nonStockExpenses.forEach(({ expense }) => {
                            const amt = Number(expense.amountKsh) || 0;
                            if (amt > 0) {
                              const sig = `${expense.category}|${amt}|${String(expense.description || "").trim().toLowerCase()}`;
                              sigCounts.set(sig, (sigCounts.get(sig) || 0) + 1);
                            }
                          });
                          return (
                          <div className="v3-income-expense-list">
                            {nonStockExpenses.map(({ expense, expenseIndex }, itemIndex) => {
                              const amt = Number(expense.amountKsh) || 0;
                              const sig = `${expense.category}|${amt}|${String(expense.description || "").trim().toLowerCase()}`;
                              const isDuplicateGroup = amt > 0 && (sigCounts.get(sig) || 0) > 1;
                              return (
                              <div key={expense.id || expenseIndex} style={{ display: "grid", gap: 6 }}>
                                <div className="v3-income-expense-row">
                                  <label className="v3-income-field" htmlFor={`income-expense-category-${idx}-${itemIndex}`}>
                                    <span>Expense category</span>
                                    <select
                                      id={`income-expense-category-${idx}-${itemIndex}`}
                                      value={expense.category}
                                      onChange={(e) => updateExpenseItemCategory(originalIndex, expenseIndex, e.target.value)}
                                    >
                                      {OPERATING_EXPENSE_OPTIONS.map((option) => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                      ))}
                                    </select>
                                  </label>
                                  <label className="v3-income-field" htmlFor={`income-expense-amount-${idx}-${itemIndex}`}>
                                    <span>Amount paid during the period (KSh)</span>
                                    <input
                                      id={`income-expense-amount-${idx}-${itemIndex}`}
                                      type="number"
                                      min={0}
                                      step={1}
                                      inputMode="numeric"
                                      value={expense.amountKsh ?? ""}
                                      placeholder="Enter expense total"
                                      onChange={(e) => updateExpenseItemAmount(originalIndex, expenseIndex, e.target.value)}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    className="v3-text-link v3-danger-link v3-income-expense-remove"
                                    onClick={() => removeOperatingExpense(originalIndex, expenseIndex)}
                                  >
                                    Remove
                                  </button>
                                </div>
                                {isDuplicateGroup && (
                                  <div className="v3-alert-box warn" style={{ fontSize: 12.5, padding: "8px 12px" }}>
                                    <div>
                                      <strong>Possible duplicate expense row:</strong> This row matches another expense with the same category and amount (KSh {amt.toLocaleString()}). Repeated transactions can be genuine — confirm below rather than deleting if separate.
                                    </div>
                                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 6, fontWeight: 600 }}>
                                      <input
                                        type="checkbox"
                                        checked={expense.confirmedSeparateTransaction === true}
                                        onChange={(e) => {
                                          const checked = e.target.checked;
                                          const updated = (Array.isArray(src.expenses) ? src.expenses : []).map((row, rIdx) => {
                                            const rowSig = `${row.category}|${Number(row.amountKsh) || 0}|${String(row.description || "").trim().toLowerCase()}`;
                                            return rIdx === expenseIndex || rowSig === sig
                                              ? { ...row, confirmedSeparateTransaction: checked }
                                              : row;
                                          });
                                          updListItem("incomeSources", originalIndex, "expenses", updated);
                                        }}
                                      />
                                      Confirm separate transaction (not an accidental duplicate)
                                    </label>
                                  </div>
                                )}
                              </div>
                              );
                            })}
                          </div>
                          );
                        })() : !showInventory && src.directCostsKsh !== undefined && src.directCostsKsh !== null ? (
                          <label className="v3-income-field v3-income-legacy-cost" htmlFor={`income-direct-costs-${idx}`}>
                            <span>Total other reported business costs (KSh)</span>
                            <input
                              id={`income-direct-costs-${idx}`}
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              value={src.directCostsKsh ?? ""}
                              placeholder="Enter total business costs"
                              onChange={(e) =>
                                updListItem(
                                  "incomeSources",
                                  originalIndex,
                                  "directCostsKsh",
                                  e.target.value === "" ? "" : Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                            />
                            <small>Use this when the costs have not been split into separate categories.</small>
                          </label>
                        ) : (
                          <p className="v3-income-empty">
                            No other operating expenses have been entered for this source.
                          </p>
                        )}

                        <button
                          type="button"
                          className="v3-text-link v3-income-add-expense"
                          onClick={() => addOperatingExpense(originalIndex)}
                        >
                          + Add another business expense
                        </button>
                      </div>
                    )}

                    {!uiRules.showOperatingExpenses && (
                      <div className="v3-income-cost-rule">
                        <strong>Business costs are not deducted for this income type.</strong>
                        <span>The prototype treats reported wages as earned income without business-expense deductions.</span>
                      </div>
                    )}

                    <section className="v3-income-report" aria-label={`Calculated income report for ${sourceLabel}`}>
                      <div className="v3-income-report-head">
                        <div>
                          <span>Automatically prepared report</span>
                          <h4>Income report</h4>
                        </div>
                        <p>These results are calculated from the entries above. You do not type into this section.</p>
                      </div>
                      <div className="v3-income-report-period">
                        <span>Reporting period</span>
                        <strong>{period.startDate} to {period.endDate}</strong>
                        <small>{months} calendar month{months === 1 ? "" : "s"} used for the monthly average.</small>
                      </div>
                      <div className="v3-income-report-lines">
                        <div>
                          <span>Gross receipts reported</span>
                          <strong>{gross !== null ? formatKsh(gross) : "Awaiting valid amount"}</strong>
                        </div>
                        {showInventory && (
                          <div className={inventoryNeedsReview ? "v3-income-report-pending" : ""}>
                            <span>Cost of goods sold</span>
                            <strong>{inventoryNeedsReview || cogs === null ? "Pending stock review" : formatKsh(cogs)}</strong>
                            <small>
                              {hasInvalidClosingStock
                                ? "Closing stock cannot exceed opening stock plus purchases."
                                : inventoryNeedsReview
                                  ? "Enter the opening and closing stock values before this cost can be confirmed."
                                  : `${formatKsh(opening)} opening stock + ${formatKsh(purchases)} stock purchases minus ${formatKsh(closing)} closing stock`}
                            </small>
                          </div>
                        )}
                        {uiRules.showOperatingExpenses ? (
                          <div>
                            <span>Other operating expenses</span>
                            <strong>{otherOperatingCosts !== null ? formatKsh(otherOperatingCosts) : "Awaiting valid costs"}</strong>
                          </div>
                        ) : (
                          <div>
                            <span>Business expenses</span>
                            <strong>Not deducted for this income type</strong>
                          </div>
                        )}
                        <div className={previewAwaiting ? "v3-income-report-pending" : ""}>
                          <span>Total business costs</span>
                          <strong>{inventoryNeedsReview ? "Pending stock review" : totalCosts !== null ? formatKsh(totalCosts) : "Awaiting valid costs"}</strong>
                        </div>
                        <div className={`v3-income-report-net ${previewAwaiting ? "v3-income-report-pending" : preview.hasNegativeNet ? "v3-income-report-negative" : ""}`}>
                          <span>Net earned income for the period</span>
                          <strong>{inventoryNeedsReview ? "Pending stock review" : net !== null ? formatKsh(net) : "Awaiting valid inputs"}</strong>
                          <small>
                            {inventoryNeedsReview
                              ? "The report cannot confirm net income until the stock figures are completed."
                              : previewAwaiting
                                ? preview.previewMessage
                                : preview.hasNegativeNet
                                  ? (!preview.isDeclaredDuplicate && preview.previewMessage
                                      ? preview.previewMessage
                                      : "Operating costs exceed reported receipts; manual review required.")
                                  : preview.isDeclaredDuplicate
                                    ? preview.previewMessage
                                    : "Gross receipts minus total business costs"}
                          </small>
                        </div>
                        <div className={`v3-income-report-monthly ${previewAwaiting ? "v3-income-report-pending" : preview.hasNegativeNet ? "v3-income-report-negative" : ""}`}>
                          <span>Average net earned income per month</span>
                          <strong>{inventoryNeedsReview ? "Pending stock review" : averageMonthlyNetKsh !== null ? formatKsh(averageMonthlyNetKsh) : "Awaiting valid inputs"}</strong>
                          <small>
                            {inventoryNeedsReview
                              ? "Complete the stock details to calculate the monthly average."
                              : previewAwaiting
                                ? preview.previewMessage
                                : preview.hasNegativeNet
                                  ? `${formatKsh(net)} divided by ${months} months (${!preview.isDeclaredDuplicate && preview.previewMessage ? preview.previewMessage : "Operating costs exceed reported receipts; manual review required."})`
                                  : `${formatKsh(net)} divided by ${months} months`}
                          </small>
                        </div>
                      </div>
                      {showInventory && (
                        <p className="v3-income-report-note">
                          Opening and closing stock are inventory balances, not monthly income. They are included only to work out the cost of goods sold.
                        </p>
                      )}
                    </section>
                  </section>
                );
              })}
                <div style={{ marginBottom: 14 }}>
                  <button
                    type="button"
                    className="v3-text-link"
                    onClick={() =>
                      addListItem("incomeSources", {
                        id: `src-extra-${Date.now()}`,
                        sourceType: "CASUAL_LABOUR",
                        label: "Additional earned income",
                        monthsObserved: 12,
                        observationStartDate: assessmentPeriod.startDate,
                        observationEndDate: assessmentPeriod.endDate,
                        amountReceivedKsh: 0,
                        directCostsKsh: 0,
                        expenses: []
                      })
                    }
                  >
                    + Add another earned-income source
                  </button>
                </div>
              </>
            ) : isProfileOnlyScenario ? (
              <div className="v3-profile-only-box">
                <div className="v3-slide-eyebrow">Profile-only synthetic example</div>
                <h3>
                  Preset monthly net baseline: {formatKsh(inputs.monthlyNetEarnedIncome || 0)} / month
                </h3>
                <p>
                  {scenarioMeta.syntheticSeedNote} Gross turnover and expenses are{" "}
                  <strong>not fabricated</strong> from monthly net earnings.
                </p>
                <div style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="v3-btn"
                    onClick={() =>
                      addListItem("incomeSources", {
                        id: `src-manual-${Date.now()}`,
                        sourceType: "SELF_EMPLOYMENT",
                        label: "Live entered trade or enterprise",
                        monthsObserved: 12,
                        observationStartDate: assessmentPeriod.startDate,
                        observationEndDate: assessmentPeriod.endDate,
                        amountReceivedKsh: 0,
                        directCostsKsh: 0,
                        openingStockKsh: 0,
                        closingStockKsh: 0,
                        expenses: [
                          { id: `exp-stock-${Date.now()}`, category: "STOCK_PURCHASES", amountKsh: 0 },
                          { id: `exp-ops-${Date.now()}`, category: "OTHER_OPERATING", amountKsh: 0 }
                        ]
                      })
                    }
                  >
                    + Author a live structured source instead
                  </button>
                </div>
              </div>
            ) : (
              <div className="v3-profile-only-box">
                <div className="v3-slide-eyebrow">Custom household entry</div>
                <h3>No earned-income sources recorded yet.</h3>
                <p>
                  Add a source ledger to itemise gross receipts and allowable costs, or declare
                  zero earned income above.
                </p>
                <button
                  type="button"
                  className="v3-btn primary"
                  onClick={() =>
                    addListItem("incomeSources", {
                      id: `src-custom-${Date.now()}`,
                      sourceType: "SELF_EMPLOYMENT",
                      label: "Small business / trade",
                      monthsObserved: 12,
                      observationStartDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.startDate,
                      observationEndDate: DEFAULT_COMMON_ASSESSMENT_PERIOD.endDate,
                      amountReceivedKsh: 0,
                      directCostsKsh: 0,
                      openingStockKsh: 0,
                      closingStockKsh: 0,
                      expenses: [
                        { id: `exp-stock-${Date.now()}`, category: "STOCK_PURCHASES", amountKsh: 0 },
                        { id: `exp-ops-${Date.now()}`, category: "OTHER_OPERATING", amountKsh: 0 }
                      ]
                    })
                  }
                >
                  + Add earned-income source
                </button>
              </div>
            )}

            {(!liveIncomeSnapshot.isValid ||
              (liveIncomeSnapshot.reviewFlags || []).some(
                (f) => f.code !== "DIRECT_ENTRY_DEMO_BASELINE"
              )) && (
              <div className="v3-alert-box">
                {!liveIncomeSnapshot.isValid
                  ? (liveIncomeSnapshot.errors || []).join(" ")
                  : liveIncomeSnapshot.reviewFlags
                      .filter((f) => f.code !== "DIRECT_ENTRY_DEMO_BASELINE")
                      .map((f) => f.message)
                      .join(" ")}
              </div>
            )}

            {/* Interactive Accounting Waterfall & Workbook Table */}
            <div className="v3-waterfall-panel" aria-label="Accounting reconciliation waterfall">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
                <div className="v3-folio-eyebrow">Accounting waterfall · Turnover to net earnings</div>
                <span className="v3-folio-badge v3-folio-badge--green">
                  Click any stage to inspect the formula
                </span>
              </div>
              <div className="v3-waterfall-steps">
                {[
                  {
                    id: "gross",
                    label: "1. Gross receipts",
                    value: liveGrossAnnual !== null ? formatKsh(liveGrossAnnual) : "Profile-only"
                  },
                  {
                    id: "cogs",
                    label: "2. Cost of goods sold",
                    value: hasInventoryReview
                      ? "Pending stock"
                      : formatKsh(earnedLinesLive.reduce((s, l) => s + (l.costOfGoodsSoldKsh || 0), 0))
                  },
                  {
                    id: "ops",
                    label: "3. Operating costs",
                    value: formatKsh(earnedLinesLive.reduce((s, l) => s + (l.otherOperatingCostsKsh || 0), 0))
                  },
                  {
                    id: "net",
                    label: "4. Annual net income",
                    value: hasInventoryReview ? "Pending stock" : formatKsh(liveNetAnnual)
                  },
                  {
                    id: "monthly",
                    label: "5. Monthly average",
                    value: hasInventoryReview ? "Pending stock" : formatKsh((liveNetAnnual || 0) / 12)
                  }
                ].map((stage) => (
                  <button
                    key={stage.id}
                    type="button"
                    className={`v3-waterfall-step${activeWaterfallStage === stage.id ? " is-active" : ""}`}
                    onClick={() => setActiveWaterfallStage(stage.id)}
                    aria-pressed={activeWaterfallStage === stage.id}
                  >
                    <small>{stage.label}</small>
                    <strong>{stage.value}</strong>
                  </button>
                ))}
              </div>
              <div className="v3-waterfall-explain">
                {activeWaterfallStage === "gross" && "Gross sales and wages across active sources over the common 12-month period before any deductions."}
                {activeWaterfallStage === "cogs" && "Computed strictly as Opening Stock + Stock Purchases − Closing Stock. Missing or impossible stock values pause final classification."}
                {activeWaterfallStage === "ops" && "Allowable itemised direct business costs (e.g., transport, stall fees, fuel, repairs) declared separately from stock purchases."}
                {activeWaterfallStage === "net" && "Gross receipts minus allowable business costs, keeping full-year precision before statutory calculation."}
                {activeWaterfallStage === "monthly" && "Illustrative monthly equivalent derived from the annual net earned income total."}
              </div>

              {earnedLinesLive.length > 0 && (
                <table className="v3-income-workbook-table" aria-label="Household earned income workbook summary">
                  <thead>
                    <tr>
                      <th>Source</th>
                      <th>Period</th>
                      <th className="num">Gross</th>
                      <th className="num">COGS / Costs</th>
                      <th className="num">Net Earnings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earnedLinesLive.map((line) => (
                      <tr key={line.sourceId}>
                        <td>{line.label}</td>
                        <td>{line.observationMonths || 12} mo</td>
                        <td className="num">{formatKsh(line.totalReceivedKsh || 0)}</td>
                        <td className="num">
                          {line.requiresInventoryReview ? "Pending stock" : formatKsh(line.totalReportedCostsKsh || 0)}
                        </td>
                        <td className="num">
                          {line.requiresInventoryReview ? "Pending review" : formatKsh(line.reportedNetKsh || 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="v3-ledger-summary">
              <div>
                <span>Total gross receipts (annualised)</span>
                <strong>{liveGrossAnnual !== null ? formatKsh(liveGrossAnnual) : "Profile-only"}</strong>
              </div>
              <div>
                <span>Total business costs (annualised)</span>
                <strong>{hasInventoryReview ? "Pending stock review" : liveCostsAnnual !== null ? formatKsh(liveCostsAnnual) : "Not itemised"}</strong>
              </div>
              <div>
                <span>Net earned income (annualised)</span>
                <strong>{hasInventoryReview ? "Pending stock review" : formatKsh(liveNetAnnual)}</strong>
              </div>
            </div>

            <div className="v3-slide-actions">
              <button type="button" className="v3-btn" onClick={() => navigate("living")}>
                ← Living circumstances
              </button>
              <button type="button" className="v3-btn primary" onClick={() => navigate("other")}>
                Other money &amp; context →
              </button>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 07 · OTHER MONEY & CONTEXT
           ════════════════════════════════════════════════════════════════ */}
        {screen === "other" && (
          <div className="v3-slide-body">
            <div className="v3-folio-header">
              <div>
                <div className="v3-folio-eyebrow">07 / Other money and context</div>
                <h1 className="v3-folio-title v3-slide-title">Not every movement of money is income.</h1>
              </div>
              <div className="v3-folio-meta">
                <span className="v3-folio-badge v3-folio-badge--gold">Strictly separated from earned income</span>
              </div>
            </div>

            <div className="v3-cashflow-diagram-grid">
              <CashFlowBranchDiagram
                selectedCategory={activeFlowCategory}
                onSelectCategory={setActiveFlowCategory}
              />
              <aside className="v3-cashflow-inspector" aria-live="polite">
                <span className="v3-folio-eyebrow">Classification treatment</span>
                {activeFlowCategory === "earned" && (
                  <>
                    <h3>Earned trade &amp; services</h3>
                    <p>Enters the Slide 06 ledger where receipts minus verified COGS and business operating expenses establish net earned income.</p>
                  </>
                )}
                {activeFlowCategory === "chama" && (
                  <>
                    <h3>Custodial / Chama funds</h3>
                    <p>Money held on behalf of other members is excluded only when verified. Unconfirmed custodial claims remain flagged for human review.</p>
                  </>
                )}
                {activeFlowCategory === "credit" && (
                  <>
                    <h3>Loans &amp; SACCO credit</h3>
                    <p>Borrowed money and member debt repayments represent liquidity financing, never new household earned income.</p>
                  </>
                )}
                {activeFlowCategory === "transfers" && (
                  <>
                    <h3>Remittances &amp; social transfers</h3>
                    <p>Internal household transfers, diaspora remittances, and cash assistance remain visibly documented without inflating business turnover.</p>
                  </>
                )}
              </aside>
            </div>

            <div className="v3-other-form">
              <div className="v3-other-form-intro">
                <strong>Other money, transfers and financial context</strong>
                <p>Enter what the household reports. These are separate declaration fields, not additions to the earned-income total. Use monthly amounts where stated and the current balance for retained funds.</p>
              </div>

              <section className="v3-other-form-section">
                <div className="v3-other-section-heading">
                  <div>
                    <h2>Transaction activity and liquidity</h2>
                    <p>These figures help describe cash movement and available balances. Transaction volume is not the same as personal earnings.</p>
                  </div>
                </div>
                <div className="v3-other-form-grid">
                  <label className="v3-other-field" htmlFor="mpesa-volume">
                    <span className="v3-other-field-label">M-PESA transaction activity</span>
                    <div className="v3-other-input-wrap">
                      <span>KSh / month</span>
                      <input
                        id="mpesa-volume"
                        type="number"
                        min={0}
                        aria-label="M-PESA transaction activity per month"
                        value={inputs.grossMpesaMonthly === "" ? "" : (inputs.grossMpesaMonthly ?? "")}
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("grossMpesaMonthly", raw === "" ? "" : Math.max(0, Number(raw) || 0));
                        }}
                        onBlur={() => {
                          if (inputs.grossMpesaMonthly === "") upd("grossMpesaMonthly", 0);
                        }}
                      />
                    </div>
                    <small>Total transaction volume passing through the account. Not automatically treated as income.</small>
                    <span className="v3-other-status">Recorded as transaction context only</span>
                  </label>

                  <label className="v3-other-field" htmlFor="retained-balance">
                    <span className="v3-other-field-label">Average retained balance</span>
                    <div className="v3-other-input-wrap">
                      <span>KSh balance</span>
                      <input
                        id="retained-balance"
                        type="number"
                        min={0}
                        aria-label="Average retained balance"
                        value={inputs.avgRetainedBalance === "" ? "" : (inputs.avgRetainedBalance ?? "")}
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("avgRetainedBalance", raw === "" ? "" : Math.max(0, Number(raw) || 0));
                        }}
                        onBlur={() => {
                          if (inputs.avgRetainedBalance === "") upd("avgRetainedBalance", 0);
                        }}
                      />
                    </div>
                    <small>Money typically left in accounts or wallets. A balance is not new income.</small>
                    <span className="v3-other-status">Recorded as liquidity context only</span>
                  </label>

                  <label className="v3-other-field" htmlFor="remittances">
                    <span className="v3-other-field-label">Family / diaspora remittances</span>
                    <div className="v3-other-input-wrap">
                      <span>KSh / month</span>
                      <input
                        id="remittances"
                        type="number"
                        min={0}
                        aria-label="Family and diaspora remittances per month"
                        value={inputs.diasporaRemittances === "" ? "" : (inputs.diasporaRemittances ?? "")}
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("diasporaRemittances", raw === "" ? "" : Math.max(0, Number(raw) || 0));
                        }}
                        onBlur={() => {
                          if (inputs.diasporaRemittances === "") upd("diasporaRemittances", 0);
                        }}
                      />
                    </div>
                    <small>Support received from relatives or people living outside the household.</small>
                    <span className="v3-other-status review">Kept separate · policy classification required</span>
                  </label>
                </div>
              </section>

              <section className="v3-other-form-section">
                <div className="v3-other-section-heading">
                  <div>
                    <h2>Debt and membership context</h2>
                    <p>Record these facts without treating borrowing or account membership as earned income.</p>
                  </div>
                </div>
                <div className="v3-other-form-grid v3-other-form-grid--two">
                  <label className="v3-other-field" htmlFor="fuliza-defaults">
                    <span className="v3-other-field-label">Fuliza defaults recorded</span>
                    <div className="v3-other-input-wrap">
                      <span>Number of defaults</span>
                      <input
                        id="fuliza-defaults"
                        type="number"
                        min={0}
                        max={50}
                        aria-label="Number of Fuliza defaults"
                        value={inputs.fulizaDefaults === "" ? "" : (inputs.fulizaDefaults ?? "")}
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("fulizaDefaults", raw === "" ? "" : Math.max(0, Math.round(Number(raw) || 0)));
                        }}
                        onBlur={() => {
                          if (inputs.fulizaDefaults === "") upd("fulizaDefaults", 0);
                        }}
                      />
                    </div>
                    <small>Enter the number of defaults reported for the recorded period.</small>
                    <span className="v3-other-status">Debt-distress context only</span>
                  </label>

                  <label className="v3-other-field" htmlFor="sacco-account">
                    <span className="v3-other-field-label">Active SACCO account</span>
                    <select
                      id="sacco-account"
                      aria-label="Has active SACCO account"
                      value={inputs.hasSaccoAccount ? "Yes" : "No"}
                      onChange={(e) => upd("hasSaccoAccount", e.target.value === "Yes")}
                    >
                      <option value="No">No</option>
                      <option value="Yes">Yes</option>
                    </select>
                    <small>Membership is recorded as context and is not a measure of disposable income.</small>
                    <span className="v3-other-status">Membership context only</span>
                  </label>
                </div>
              </section>

              {inputs.isGroupTreasurer && (
                <div className="v3-other-notice">
                  <strong>Group / chama treasurer role recorded</strong>
                  <span>Money held in a group wallet is treated as custodial funds unless a personal beneficial amount is separately established.</span>
                </div>
              )}

              <section className="v3-other-form-section">
                <div className="v3-other-section-heading v3-other-section-heading--actions">
                  <div>
                    <h2>Other declared cash flows</h2>
                    <p>Loans, reimbursements, chama funds and other non-earned flows can be recorded separately for review.</p>
                  </div>
                  <button
                    type="button"
                    className="v3-btn"
                    onClick={() =>
                      addListItem("incomeSources", {
                        id: `flow-${Date.now()}`,
                        sourceType: "GROUP_FUNDS",
                        label: "Other declared cash flow",
                        monthsObserved: 12,
                        observationStartDate: assessmentPeriod.startDate,
                        observationEndDate: assessmentPeriod.endDate,
                        amountReceivedKsh: 0,
                        directCostsKsh: 0,
                        expenses: []
                      })
                    }
                  >
                    + Add a cash-flow entry
                  </button>
                </div>

                {otherMoneyEntries.length > 0 ? (
                  <div className="v3-other-flow-list">
                    {otherMoneyEntries.map(({ src, originalIndex }, flowIndex) => {
                      const rule = INCOME_SOURCE_RULES[src.sourceType] || {};
                      const bucketExplanation =
                        rule.treatmentDescription ||
                        (rule.bucket === "FIDUCIARY_FLOW"
                          ? "Custodial funds held for other group members; not personal earned income."
                          : rule.bucket === "POLICY_REVIEW"
                            ? "Transfer or capital return recorded separately; its treatment requires an explicit SHA policy decision."
                            : rule.bucket === "PENDING_CLASSIFICATION"
                              ? "Ambiguous receipt; neither auto-included nor auto-excluded — requires manual classification review."
                              : "Loan, internal transfer, savings withdrawal, or reimbursement; kept outside the earned-income total.");
                      return (
                        <div className="v3-other-flow-item" key={src.id || originalIndex}>
                          <div className="v3-other-flow-heading">
                            <strong>Cash-flow record {flowIndex + 1}</strong>
                            <button
                              type="button"
                              className="v3-text-link v3-danger-link"
                              onClick={() => removeListItem("incomeSources", originalIndex)}
                            >
                              Remove entry
                            </button>
                          </div>
                          <div className="v3-other-flow-grid">
                            <label className="v3-other-field" htmlFor={`other-flow-type-${flowIndex}`}>
                              <span className="v3-other-field-label">Cash-flow category</span>
                              <select
                                id={`other-flow-type-${flowIndex}`}
                                value={src.sourceType}
                                onChange={(e) =>
                                  updListItem("incomeSources", originalIndex, "sourceType", e.target.value)
                                }
                              >
                                {OTHER_MONEY_SOURCE_TYPES.map((k) => (
                                  <option key={k} value={k}>
                                    {INCOME_SOURCE_RULES[k]?.label || k}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="v3-other-field" htmlFor={`other-flow-label-${flowIndex}`}>
                              <span className="v3-other-field-label">Description / source</span>
                              <input
                                id={`other-flow-label-${flowIndex}`}
                                type="text"
                                value={src.label || ""}
                                placeholder="e.g. family loan or chama funds"
                                onChange={(e) =>
                                  updListItem("incomeSources", originalIndex, "label", e.target.value)
                                }
                              />
                            </label>
                            <label className="v3-other-field" htmlFor={`other-flow-amount-${flowIndex}`}>
                              <span className="v3-other-field-label">Total received in period</span>
                              <div className="v3-other-input-wrap">
                                <span>KSh total</span>
                                <input
                                  id={`other-flow-amount-${flowIndex}`}
                                  type="number"
                                  min={0}
                                  value={src.amountReceivedKsh === "" ? "" : (src.amountReceivedKsh ?? "")}
                                  onChange={(e) =>
                                    updListItem(
                                      "incomeSources",
                                      originalIndex,
                                      "amountReceivedKsh",
                                      e.target.value === "" ? "" : Math.max(0, Number(e.target.value) || 0)
                                    )
                                  }
                                />
                              </div>
                            </label>
                            <label className="v3-other-field" htmlFor={`other-flow-months-${flowIndex}`}>
                              <span className="v3-other-field-label">Months observed</span>
                              <input
                                id={`other-flow-months-${flowIndex}`}
                                type="number"
                                min={1}
                                max={12}
                                value={src.monthsObserved ?? 12}
                                onChange={(e) =>
                                  updListItem(
                                    "incomeSources",
                                    originalIndex,
                                    "monthsObserved",
                                    e.target.value === "" ? "" : Math.min(12, Math.max(1, Math.round(Number(e.target.value) || 1)))
                                  )
                                }
                              />
                            </label>
                          </div>
                          <div className="v3-other-flow-rule">
                            <strong>Classification:</strong> {bucketExplanation}
                            <span>Not added to the earned-income base on this slide.</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="v3-other-empty">No separate non-earned cash flows have been entered. Add a record only where the household reports one.</div>
                )}
              </section>

              <div className="v3-other-boundary">
                <div>
                  <span>Proposed earned-income base</span>
                  <strong>{formatKsh(liveNetAnnual)} per year</strong>
                  <p>Carried forward from the earned-income worksheet on Slide 06.</p>
                </div>
                <div>
                  <span>Separate contextual records</span>
                  <strong>Not added to earned income</strong>
                  <p>M-PESA activity, retained balances, loans, reimbursements and custodial chama funds remain separately identified.</p>
                </div>
              </div>
            </div>

            <div className="v3-slide-actions">
              <button type="button" className="v3-btn" onClick={() => navigate("income")}>
                ← Earned income
              </button>
              <button type="button" className="v3-btn primary" onClick={() => navigate("verification")}>
                Declaration verification →
              </button>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 08 · DECLARATION VERIFICATION & CHANGE DETECTOR
           ════════════════════════════════════════════════════════════════ */}
        {screen === "verification" && (
          <div className="v3-slide-body">
            <div className="v3-slide-header">
              <div>
                <div className="v3-slide-eyebrow">08 / Declaration verification &amp; change detection</div>
                <h1 className="v3-slide-title">Check declaration integrity before formal review.</h1>
              </div>
              <span
                className={`v3-review-check ${
                  verificationStatus.status === "INVALIDATED_BY_SUBSEQUENT_EDIT"
                    ? "error"
                    : verificationStatus.isMatch
                      ? ""
                      : "warn"
                }`}
              >
                {verificationStatus.status === "MATCHES_CONFIRMED_DECLARATION"
                  ? "Snapshot confirmed (local)"
                  : verificationStatus.status === "INVALIDATED_BY_SUBSEQUENT_EDIT"
                    ? "Edited after confirmation"
                    : "Awaiting local confirmation"}
              </span>
            </div>

            {/* 4-stage provenance sequence */}
            <div className="v3-provenance-pipeline" role="tablist" aria-label="Declaration provenance stages">
              {[
                {
                  id: "DECLARED",
                  title: "Member Declared",
                  sub: "Profile, receipts, and overlap claims",
                  desc: "All household inputs originate from declared answers in the prototype session and remain visible without silent alterations."
                },
                {
                  id: "RECORDED",
                  title: "Ledger Recorded",
                  sub: "Frozen 12-month window & balances",
                  desc: "Captured against the frozen common assessment period (" + assessmentPeriod.startDate + " to " + assessmentPeriod.endDate + ")."
                },
                {
                  id: "CALCULATED",
                  title: "Engine Calculated",
                  sub: "Fail-closed duplicate & stock checks",
                  desc: "Unverified duplicate-overlap claims and incomplete stock balances halt automated classification rather than subtracting unverified claims."
                },
                {
                  id: "REVIEWED",
                  title: "Human Review",
                  sub: "No live external API or officer backend",
                  desc: "Local SHA-256 declaration fingerprint detects any subsequent input edit; it is not a digital signature, and official approval requires an authenticated server-side SHA reviewer workflow."
                }
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  role="tab"
                  aria-selected={activeProvenanceStep === st.id}
                  className={`v3-provenance-stage-btn${activeProvenanceStep === st.id ? " is-active" : ""}`}
                  onClick={() => setActiveProvenanceStep(st.id)}
                >
                  <span>{st.id}</span>
                  <strong>{st.title}</strong>
                  <small>{st.sub}</small>
                </button>
              ))}
            </div>

            <div className="v3-waterfall-explain">
              {activeProvenanceStep === "DECLARED" && "Stage 1 · Member Declared: Household figures and overlap or custodial claims are stored transparently as claims, never treated as pre-approved verification."}
              {activeProvenanceStep === "RECORDED" && `Stage 2 · Ledger Recorded: Frozen window ${assessmentPeriod.startDate} to ${assessmentPeriod.endDate} prevents retrospective window shifting.`}
              {activeProvenanceStep === "CALCULATED" && "Stage 3 · Engine Calculated: Arithmetic reconciliation and fail-closed guards block classification whenever stock or flow review is pending."}
              {activeProvenanceStep === "REVIEWED" && "Stage 4 · Human Review Boundary: Local browser-only SHA-256 declaration fingerprint (DEMO-<64-hex>) detects changes client-side; it is not a digital signature or tamper-proof/server-authenticated record, and no live KRA/SHA/M-Pesa API is attached."}
            </div>

            <div className="v3-verification-grid">
              <div className="v3-verification-card">
                <div className="v3-slide-eyebrow">External verification boundary</div>
                <h2>No live external registry is connected</h2>
                <p>
                  This prototype does <strong>not</strong> connect to SHA, KRA, NTSA, Lands Registry,
                  commercial banks, or M-Pesa APIs. Any discrepancy or overlap declared by the household
                  remains unverified pending human review.
                </p>
                <div className="v3-review-line">
                  <span>Assessment period (frozen)</span>
                  <b>{assessmentPeriod.startDate} to {assessmentPeriod.endDate}</b>
                </div>
                <div className="v3-review-line">
                  <span>Duplicate overlap claims</span>
                  <b>
                    {liveIncomeSnapshot.hasUnverifiedDuplicateOverlaps
                      ? `${(liveIncomeSnapshot.duplicateRelationships || []).length} pending human review (KSh 0 deducted)`
                      : "None declared"}
                  </b>
                </div>
              </div>

              <div className="v3-verification-card">
                <div className="v3-slide-eyebrow">Local demonstration change detector</div>
                <h2>Deterministic snapshot fingerprint</h2>
                <div className="v3-verification-fingerprint">
                  <span>Current fingerprint</span>
                  <strong>{verificationStatus.currentFingerprint}</strong>
                </div>
                {verificationStatus.verifiedFingerprint && (
                  <div className="v3-review-line">
                    <span>Confirmed fingerprint</span>
                    <b>{verificationStatus.verifiedFingerprint}</b>
                  </div>
                )}
                <p>{verificationStatus.reason}</p>
                <p className="v3-verification-disclaimer">
                  <strong>Important:</strong> {DECLARATION_VERIFICATION_DISCLAIMER} Stored in browser memory for this session only (resets on page refresh). Production integrity requires server-side authenticated records with HMAC or digital signature controls.
                </p>
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="v3-text-link"
                    aria-expanded={showFingerprintDetails}
                    onClick={() => setShowFingerprintDetails((v) => !v)}
                  >
                    {showFingerprintDetails ? "Hide fingerprinted fields −" : "Inspect what this fingerprint checks +"}
                  </button>
                  {showFingerprintDetails && (
                    <div className="v3-surface-blue" style={{ marginTop: 10, padding: "10px 14px", fontSize: 13 }}>
                      Canonical SHA-256 declaration fingerprint covers: household profile fields, monthly net input, common frozen assessment period, all source receipts/stock/expenses, overlap/reimbursement claims, active flags, admin policy parameters, and calculation review status. Client-side change detection only — this is not a digital signature or a tamper-proof or server-authenticated audit record.
                    </div>
                  )}
                </div>
                <div style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="v3-btn primary"
                    onClick={() =>
                      setVerifiedDeclarationRecord(
                        createDeclarationVerificationRecord({
                          inputs,
                          commonAssessmentPeriod: assessmentPeriod,
                          adminParams,
                          calculationResult: liveIncomeSnapshot,
                          modelVersion: verificationModelVersion,
                          calculationVersion: verificationCalculationVersion
                        })
                      )
                    }
                  >
                    {verificationStatus.isMatch
                      ? "Re-confirm declaration fingerprint"
                      : "Confirm declaration snapshot"}
                  </button>
                </div>
              </div>
            </div>

            <div className="v3-slide-actions">
              <button type="button" className="v3-btn" onClick={() => navigate("other")}>
                ← Other money
              </button>
              <button type="button" className="v3-btn primary" onClick={() => navigate("review")}>
                Review declaration →
              </button>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 09 · REVIEW DECLARATION
           ════════════════════════════════════════════════════════════════ */}
        {screen === "review" && (
          <div className="v3-slide-body">
            <div className="v3-folio-header">
              <div>
                <div className="v3-folio-eyebrow">09 / Declaration review &amp; confirmation</div>
                <h1 className="v3-folio-title v3-slide-title">Confirm the declaration before calculating.</h1>
              </div>
              <div className="v3-folio-meta" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <button
                  type="button"
                  className="v3-btn"
                  aria-expanded={reviewSectionsExpanded}
                  onClick={() => setReviewSectionsExpanded((v) => !v)}
                >
                  {reviewSectionsExpanded ? "Collapse details −" : "Expand all details +"}
                </button>
                <span
                  className={`v3-review-check ${
                    isBlockedReview ? (isProvisionalPolicy ? "warn" : "error") : ""
                  }`}
                >
                  {isBlockedReview
                    ? isProvisionalPolicy
                      ? "Provisional — policy rule pending"
                      : "Review required — calculation blocked"
                    : "Ready for confirmation"}
                </span>
              </div>
            </div>

            <div className="v3-review-board">
              <div className="v3-review-block">
                <div className="v3-review-block-head">
                  <strong>04 · Household profile</strong>
                  <button type="button" onClick={() => navigate("household")}>
                    Edit profile ↗
                  </button>
                </div>
                {reviewSectionsExpanded && (
                  <>
                    <div className="v3-review-line">
                      <span>Household head</span>
                      <b>{headName} · {genderDisplay} · {inputs.headAge || "—"} yrs</b>
                    </div>
                    <div className="v3-review-line">
                      <span>County &amp; size</span>
                      <b>
                        {countyDisplay} · {inputs.householdSize || "—"} members
                        {inputs.dependantCount != null ? ` (${inputs.dependantCount} dep.)` : ""}
                      </b>
                    </div>
                  </>
                )}
              </div>

              <div className="v3-review-block">
                <div className="v3-review-block-head">
                  <strong>05 · Living circumstances</strong>
                  <button type="button" onClick={() => navigate("living")}>
                    Edit living ↗
                  </button>
                </div>
                {reviewSectionsExpanded && (
                  <>
                    <div className="v3-review-line">
                      <span>Dwelling &amp; tenure</span>
                      <b>
                        {formatEnumLabel(inputs.dwellingType, DWELLING_LABELS)} ·{" "}
                        {formatEnumLabel(inputs.ownershipStatus, OWNERSHIP_LABELS).toLowerCase()}
                      </b>
                    </div>
                    <div className="v3-review-line">
                      <span>Services &amp; assets</span>
                      <b>{formatAssetsSummary(inputs.assets)}</b>
                    </div>
                  </>
                )}
              </div>

              <div className="v3-review-block">
                <div className="v3-review-block-head">
                  <strong>06 · Earned income</strong>
                  <button type="button" onClick={() => navigate("income")}>
                    Edit ledger ↗
                  </button>
                </div>
                {reviewSectionsExpanded && (
                  <>
                    <div className="v3-review-line">
                      <span>Pathway</span>
                      <b>
                        {inputs.hasNoEarnedIncome
                          ? "Explicit zero earned income"
                          : earnedLinesLive.length > 0
                            ? `${earnedLinesLive.length} structured source(s)`
                            : "Profile-only baseline (no trade ledger)"}
                      </b>
                    </div>
                    <div className="v3-review-line">
                      <span>Annual net earned base</span>
                      <b>{formatKsh(liveNetAnnual)} / year</b>
                    </div>
                  </>
                )}
              </div>

              <div className="v3-review-block">
                <div className="v3-review-block-head">
                  <strong>07 · Other money &amp; policy</strong>
                  <button type="button" onClick={() => navigate("other")}>
                    Edit context ↗
                  </button>
                </div>
                {reviewSectionsExpanded && (
                  <>
                    <div className="v3-review-line">
                      <span>M-PESA / retained bal.</span>
                      <b>
                        {formatKsh(inputs.grossMpesaMonthly || 0)}/mo ·{" "}
                        {formatKsh(inputs.avgRetainedBalance || 0)}
                      </b>
                    </div>
                    <div className="v3-review-line">
                      <span>Experimental deductions</span>
                      <b>
                        {adminParams.enableExperimentalPolicyAdjustments
                          ? "ENABLED (unapproved research mode)"
                          : "DISABLED (baseline)"}
                      </b>
                    </div>
                  </>
                )}
              </div>
            </div>

            {(formError ||
              isBlockedReview ||
              (liveIncomeSnapshot.reviewFlags || []).some(
                (f) => f.code !== "DIRECT_ENTRY_DEMO_BASELINE"
              )) && (
              <div
                className={`v3-alert-box ${
                  isProvisionalPolicy && !liveIncomeSnapshot.requiresManualReview ? "warn" : ""
                }`}
              >
                <strong>{isBlockedReview ? "Calculation blocked: " : "Ledger note: "}</strong>
                {formError ||
                  (isCustomWithoutDirect
                    ? "Custom or modified entries without a structured ledger must add an earned-income source on Slide 06 or explicitly declare zero earned income."
                    : !liveIncomeSnapshot.isValid
                      ? (liveIncomeSnapshot.errors || []).join(" ")
                      : (liveIncomeSnapshot.reviewFlags || [])
                          .filter((f) => f.code !== "DIRECT_ENTRY_DEMO_BASELINE")
                          .map((f) => f.message)
                          .join(" "))}
              </div>
            )}

            <div className="v3-review-footnote">
              <span>
                Experimental household deductions (COL, dependency, chronic illness, disability):{" "}
                <strong>
                  {adminParams.enableExperimentalPolicyAdjustments ? "ENABLED" : "DISABLED (baseline)"}
                </strong>
              </span>
              {!isMeetingMode ? (
                <label className="v3-policy-toggle">
                  <input
                    type="checkbox"
                    checked={Boolean(adminParams.enableExperimentalPolicyAdjustments)}
                    onChange={(e) =>
                      setAdminParams((prev) => ({
                        ...prev,
                        enableExperimentalPolicyAdjustments: e.target.checked
                      }))
                    }
                  />
                  Test experimental deductions (unapproved policy assumption)
                </label>
              ) : (
                <span className="v3-policy-locked-note">
                  Locked to baseline in Meeting Mode (experimental deductions disabled)
                </span>
              )}
            </div>

            <div className="v3-slide-actions">
              <button type="button" className="v3-btn" onClick={() => navigate("verification")}>
                ← Declaration verification
              </button>
              {liveIncomeSnapshot.isProvisionalHighCostReview && liveIncomeSnapshot.provisionalMonthlyContribution != null && (
                <button
                  type="button"
                  className="v3-btn"
                  disabled={classifying}
                  onClick={() => handleConfirmAndCalculate({ allowProvisionalHighCostReview: true })}
                >
                  Inspect provisional outcome ({formatKsh(liveIncomeSnapshot.provisionalMonthlyContribution)}/mo · pending records review) →
                </button>
              )}
              <button
                type="button"
                className="v3-btn primary"
                disabled={classifying || isBlockedReview}
                onClick={() => handleConfirmAndCalculate()}
              >
                {classifying ? "Running calculation engine..." : "Confirm & calculate contribution →"}
              </button>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 10 · CALCULATION & EXPLANATION
           ════════════════════════════════════════════════════════════════ */}
        {screen === "logic" && (
          <div className="v3-slide-body">
            <div className="v3-slide-header">
              <div>
                <div className="v3-slide-eyebrow">10 / Calculation</div>
                <h1 className="v3-slide-title">From confirmed declaration to contribution.</h1>
              </div>
              {receipt && (
                <span className="v3-period-chip">
                  {receipt.model.version}
                  {receipt.model.ledgerVersionDisplay ? ` · ${receipt.model.ledgerVersionDisplay}` : ""} ·{" "}
                  {receipt.date}
                </span>
              )}
            </div>

            {!results?.next || !receipt ? (
              renderCalculationGate("Calculation trace")
            ) : receipt.isAssessmentBlocked ? (
              <div className={`v3-gate-card ${receipt.isProvisionalHighCost ? "v3-surface-amber" : "v3-surface-red"}`} role="status" style={{ padding: 26 }}>
                <div className={`v3-folio-badge ${receipt.isProvisionalHighCost ? "v3-folio-badge--gold" : "v3-folio-badge--red"}`}>
                  {receipt.isProvisionalHighCost ? "Provisional high-cost review" : "Classification exception · Blocked"}
                </div>
                <div className="v3-slide-eyebrow" style={{ marginTop: 12, color: receipt.isProvisionalHighCost ? "var(--sha-gold)" : "var(--sha-red)" }}>
                  {receipt.isProvisionalHighCost
                    ? "PROVISIONAL HIGH-COST ESTIMATE — SUPPORTING BUSINESS RECORDS REQUIRED"
                    : (receipt.assessmentStatusTitle || "ASSESSMENT PENDING CLASSIFICATION REVIEW")}
                </div>
                <h2 className="v3-slide-subtitle" style={{ color: "var(--sha-ink)" }}>
                  {receipt.isProvisionalHighCost && receipt.provisionalContribution?.monthly != null
                    ? `Provisional ref.: ${formatKsh(receipt.provisionalContribution.annual)}/yr (~${formatKsh(receipt.provisionalContribution.monthly)}/mo · not final)`
                    : (receipt.assessmentPendingMessage || "No final contribution amount has been calculated because one or more income classifications require review.")}
                </h2>
                <p className="v3-slide-copy" style={{ fontSize: 15 }}>
                  {receipt.isProvisionalHighCost
                    ? "An experimental 90% cost-ratio check triggered. Legitimate low-margin businesses receive this clearly labelled provisional estimate while supporting records are reviewed."
                    : "Unverified duplicate-income overlaps, incomplete inventory records, or conflicting declarations halt automated calculation rather than deducting unverified claims or guessing a payable figure."}
                </p>
                <div className="v3-slide-actions">
                  <button type="button" className="v3-btn" onClick={() => navigate("income")}>
                    Inspect income ledger (06)
                  </button>
                  <button type="button" className="v3-btn primary" onClick={() => navigate("receipt")}>
                    View itemised pending statement →
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="v3-calculation-result">
                  <div>
                    <span>ILLUSTRATIVE ANNUAL CONTRIBUTION REFERENCE</span>
                    <strong>
                      {formatKsh(
                        receipt.contribution.authoritativeAnnualContribution ??
                          receipt.contribution.illustrativeAnnualEquivalent
                      )}
                    </strong>
                    <small>
                      {receipt.contribution.isMonthlyEquivalentRounded
                        ? `≈ ${formatKsh(receipt.contribution.finalMonthlyEquivalent)}/mo (exact ${Number(receipt.contribution.exactMonthlyEquivalent).toFixed(2)}/mo · do not multiply ~${formatKsh(receipt.contribution.finalMonthlyEquivalent)} × 12)`
                        : `${formatKsh(receipt.contribution.finalMonthlyEquivalent)} per month · research calculation only`}
                    </small>
                  </div>
                  <p>
                    This result is not guessed from household assets. It follows from the
                    household's recorded earned income, allowable costs, the resulting AGI,
                    and the statutory contribution rate and minimum. {receipt.contribution.roundingNote || ""}
                  </p>
                </div>

                <div className="v3-calculation-walkthrough" aria-label="Step-by-step contribution calculation">
                  <section className="v3-calculation-step">
                    <div className="v3-calculation-step-number">1</div>
                    <div className="v3-calculation-step-explanation">
                      <h3>Start with the money received</h3>
                      <p>{receipt.incomeLines.length > 0 ? "All declared earned receipts for the assessment period, before business costs are deducted." : "The member-declared monthly net figure is carried forward and annualised. This profile-only case has no source-level receipts ledger."}</p>
                    </div>
                    <div className="v3-calculation-step-value">
                      <span>{receipt.incomeLines.length > 0 ? "Gross earned receipts" : "Declared net baseline · annualised"}</span>
                      <strong>{formatKsh(receipt.incomeLines.length > 0 ? receipt.totals.totalGrossAnnualKsh : receipt.annualIncomeBaseKsh)}</strong>
                    </div>
                  </section>

                  <section className="v3-calculation-step">
                    <div className="v3-calculation-step-number">2</div>
                    <div className="v3-calculation-step-explanation">
                      <h3>Subtract the cost of earning that money</h3>
                      <p>{receipt.incomeLines.length > 0 ? "Stock and inventory costs, plus eligible direct operating expenses recorded in the ledger." : "No inventory or operating-cost amounts are invented where a detailed source ledger has not been supplied."}</p>
                    </div>
                    <div className="v3-calculation-step-value">
                      <span>{receipt.incomeLines.length > 0 ? "Less · business costs" : "Source-level costs"}</span>
                      <strong>{receipt.incomeLines.length > 0 ? "(" + formatKsh(receipt.totals.totalExpensesAnnualKsh) + ")" : "Not itemised"}</strong>
                    </div>
                  </section>

                  <section className="v3-calculation-step">
                    <div className="v3-calculation-step-number">3</div>
                    <div className="v3-calculation-step-explanation">
                      <h3>Find the net earned-income base</h3>
                      <p>{receipt.incomeLines.length > 0 ? "Gross receipts minus business costs. This is the household's annualised net earnings before any separately enabled research adjustments." : "For this profile-only example, the declared monthly net figure is multiplied by 12. No source-level gross receipts or costs are assumed."}</p>
                      <div className="v3-calculation-equation">
                        {receipt.incomeLines.length > 0 ? (
                          <>
                            {formatKsh(receipt.totals.totalGrossAnnualKsh)}
                            <span>−</span>
                            {formatKsh(receipt.totals.totalExpensesAnnualKsh)}
                            <span>=</span>
                          </>
                        ) : (
                          <span>Annualised declared net income</span>
                        )}
                        <strong>{formatKsh(receipt.reconciliation.annualNetEarnedBase)}</strong>
                      </div>
                    </div>
                    <div className="v3-calculation-step-value">
                      <span>Net earned-income base</span>
                      <strong>{formatKsh(receipt.reconciliation.annualNetEarnedBase)}</strong>
                      <small>{formatKsh(receipt.reconciliation.annualNetEarnedBase / 12)} average per month</small>
                    </div>
                  </section>

                  <section className="v3-calculation-step">
                    <div className="v3-calculation-step-number">4</div>
                    <div className="v3-calculation-step-explanation">
                      <h3>Arrive at Adjusted Gross Income (AGI)</h3>
                      <p>Any enabled research adjustments are shown separately. The baseline demonstration keeps unapproved adjustments switched off.</p>
                      {receipt.adjustments.length > 0 ? (
                        <div className="v3-calculation-adjustments">
                          {receipt.adjustments.map((adj, i) => (
                            <div key={i}><span>{adj.name}</span><strong>({formatKsh(adj.amount)})</strong></div>
                          ))}
                        </div>
                      ) : (
                        <div className="v3-calculation-no-adjustments">No experimental deductions applied in this baseline.</div>
                      )}
                    </div>
                    <div className="v3-calculation-step-value v3-calculation-step-value--agi">
                      <span>Final AGI used</span>
                      <strong>{formatKsh(receipt.reconciliation.adjustedGrossIncomeKsh)}</strong>
                    </div>
                  </section>

                  <section className="v3-calculation-step v3-calculation-step--final">
                    <div className="v3-calculation-step-number">5</div>
                    <div className="v3-calculation-step-explanation">
                      <h3>Apply the contribution rate and minimum</h3>
                      <p>Calculate 2.75% of AGI, divide the annual amount by 12, then compare the monthly result with the KSh 300 minimum under Regulation 18(2).</p>
                      <div className="v3-calculation-formula">
                        <div><span>AGI × 2.75% · Regulation 18(1)</span><strong>{formatKshAmount(receipt.reconciliation.adjustedGrossIncomeKsh)} × 0.0275 = {formatKshAmount(receipt.contribution.annualContributionAtRate)} per year</strong></div>
                        <div><span>Annual contribution ÷ 12</span><strong>{formatKshAmount(receipt.contribution.annualContributionAtRate)} ÷ 12 = {formatKshAmount(receipt.contribution.monthlyEquivalentBeforeFloor)} per month</strong></div>
                        <div><span>KSh 300 monthly minimum · Regulation 18(2)</span><strong>{receipt.contribution.minimumContributionFloorApplied ? "The calculated amount is below KSh 300, so the minimum applies (KSh 3,600/yr equiv)." : "The calculated amount is at or above KSh 300, so the minimum does not change it."}</strong></div>
                        <div><span>Calculated annual reference</span><strong>{formatKshAmount(receipt.contribution.authoritativeAnnualContribution ?? receipt.contribution.illustrativeAnnualEquivalent)} per year</strong></div>
                      </div>
                    </div>
                    <div className="v3-calculation-step-value v3-calculation-step-value--final">
                      <span>{receipt.contribution.isMonthlyEquivalentRounded ? "Approx. monthly equivalent" : "Monthly equivalent"}</span>
                      <strong>
                        {receipt.contribution.isMonthlyEquivalentRounded ? "~" : ""}
                        {formatKsh(receipt.contribution.finalMonthlyEquivalent)}
                      </strong>
                      {receipt.contribution.isMonthlyEquivalentRounded && (
                        <small>Exact: {formatKshAmount(receipt.contribution.exactMonthlyEquivalent)}/mo · do not multiply rounded monthly by 12</small>
                      )}
                      {receipt.financialAssistanceBoundary?.requiresAssistanceDisclaimer && (
                        <small>{receipt.financialAssistanceBoundary.obligationLabel}</small>
                      )}
                    </div>
                  </section>
                </div>

                <div className="v3-calculation-disclaimer">
                  This is the amount calculated by the research prototype. No payment has been initiated or received.
                </div>

                <div className="v3-slide-actions">
                  <button type="button" className="v3-btn" onClick={() => navigate("review")}>
                    ← Review declaration
                  </button>
                  <button type="button" className="v3-btn primary" onClick={() => navigate("methods")}>
                    Compare with current SHA method →
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 11 · METHOD COMPARISON (LIGHT EDITORIAL TWO-COLUMN)
           ════════════════════════════════════════════════════════════════ */}
        {screen === "methods" && (
          <div className="v3-slide-body">
            <div className="v3-folio-header">
              <div>
                <div className="v3-folio-eyebrow">11 / Method comparison</div>
                <h1 className="v3-folio-title v3-slide-title">
                  Two instruments. Different questions. Different evidence.
                </h1>
              </div>
              <div className="v3-folio-meta">
                <span className="v3-folio-badge v3-folio-badge--blue">Structural policy comparison</span>
              </div>
            </div>

            <div className="v3-methods-light-grid">
              <article className="v3-method-panel-blue">
                <span className="v3-folio-badge v3-folio-badge--blue">Current statutory framework</span>
                <h3>Proxy Means Testing Instrument (Reg. 21)</h3>
                <ul className="v3-method-list">
                  <li>
                    <b>Inputs:</b> 43 socio-economic characteristics (housing walls/floor, lighting,
                    appliances, assets, location).
                  </li>
                  <li>
                    <b>Method:</b> Urban and rural proxy regression estimating latent economic rank.
                  </li>
                  <li>
                    <b>Operational secrecy:</b> Full production coefficients and weights are not
                    publicly replicated in this prototype.
                  </li>
                </ul>
                <div className="v3-method-result" style={{ marginTop: 16 }}>
                  <b>Status here:</b> Structural comparison only. No official SHA PMTI score is
                  computed or invented for {headName}.
                </div>
              </article>

              <article className="v3-method-panel-green">
                <span className="v3-folio-badge v3-folio-badge--green">Proposed research alternative</span>
                <h3>Declared-Income AGI Rules Engine</h3>
                <ul className="v3-method-list">
                  <li>
                    <b>Inputs:</b> Declared earned receipts, itemised COGS/operating costs, and
                    explicitly separated transfers/M-PESA context.
                  </li>
                  <li>
                    <b>Method:</b> Exact arithmetic reconciliation from annualised net income through
                    Regulation 18(1)–(2) rates.
                  </li>
                  <li>
                    <b>Transparency:</b> Every deduction and review flag is auditable on an itemised
                    statement.
                  </li>
                </ul>
                <div className="v3-method-result" style={{ marginTop: 16 }}>
                  {receipt?.isAssessmentBlocked ? (
                    <>
                      <b>Snapshot for {headName}:</b>{" "}
                      Pending classification review — final AGI and contribution remain blocked until resolved.
                    </>
                  ) : receipt ? (
                    <>
                      <b>Snapshot for {headName}:</b>{" "}
                      {formatKsh(receipt.reconciliation.adjustedGrossIncomeKsh)} AGI →{" "}
                      {receipt.contribution.isMonthlyEquivalentRounded ? "~" : ""}
                      {formatKsh(receipt.contribution.finalMonthlyEquivalent)} / month (
                      {receipt.model.version}).
                    </>
                  ) : (
                    <>
                      <b>Preview earned base:</b> {formatKsh(liveNetAnnual)}/yr. Confirm on Slide 09
                      for locked output.
                    </>
                  )}
                </div>
              </article>
            </div>

            <div className="v3-method-policy-banner">
              <strong>Disclosure:</strong> This repository’s synthetic PMT-style comparator (accessible
              in Full Workspace) uses author-authored weights and is <strong>not</strong> SHA’s
              official production instrument. Operating-cost deductions require policy approval.
            </div>

            <div className="v3-slide-actions">
              <button
                type="button"
                className="v3-btn"
                onClick={() => navigate("logic")}
              >
                ← Calculation trace
              </button>
              <button
                type="button"
                className="v3-btn primary"
                onClick={() => navigate("receipt")}
              >
                Open itemised statement →
              </button>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            SLIDE 12 · ITEMISED CONTRIBUTION STATEMENT
           ════════════════════════════════════════════════════════════════ */}
        {screen === "receipt" && (
          <div className="v3-slide-body v3-receipt-slide" id="v3-receipt">
            {!results?.next || !receipt ? (
              renderCalculationGate("Itemised statement")
            ) : (
              <>
                <div className="v3-slide-header">
                  <div>
                    <div className="v3-slide-eyebrow">12 / Itemised member contribution statement</div>
                    <h1 className="v3-slide-title">The full calculation, in a statement you can inspect.</h1>
                    <p className="v3-slide-copy v3-receipt-slide-copy">
                      {receipt.reference} · {receipt.date} · {receipt.model.version}
                    </p>
                  </div>
                  <span className="v3-case-chip">Synthetic · Not an official SHA payment receipt</span>
                </div>

                <div className="v3-receipt-inline-toolbar">
                  <div>
                    <strong>Itemised statement</strong>
                    <span>Itemised calculation, evidence and payment status · Complete document below.</span>
                  </div>
                  <div className="v3-receipt-inline-actions">
                    <button type="button" className="v3-btn" onClick={handleCopyStatement}>
                      {copiedStatement ? "Copied" : "Copy statement"}
                    </button>
                    <button
                      type="button"
                      className="v3-btn primary"
                      onClick={() => {
                        setStatementTableView(true);
                        setShowFullStatement(true);
                      }}
                    >
                      Open clean print view ↗
                    </button>
                  </div>
                </div>

                {receipt.isProfileOnlyAssessment ? (
                  <div className="v3-gate-card" role="status" style={{ padding: 26 }}>
                    <div className="v3-folio-badge v3-folio-badge--gold">Profile-only example · Statement withheld</div>
                    <div className="v3-slide-eyebrow" style={{ marginTop: 12 }}>
                      NO DECLARED-INCOME LEDGER SUPPLIED
                    </div>
                    <h2 className="v3-slide-subtitle" style={{ color: "var(--sha-ink)" }}>
                      Formal itemised member contribution statement withheld for profile-only example.
                    </h2>
                    <p className="v3-slide-copy" style={{ fontSize: 15 }}>
                      This demonstration preset carries a synthetic baseline profile ({formatKsh(receipt.annualIncomeBaseKsh)}/yr illustrative baseline) without an itemised source-level income ledger. To generate an itemised contribution statement, add earned-income sources on Slide 06.
                    </p>
                    <div className="v3-slide-actions">
                      <button type="button" className="v3-btn primary" onClick={() => navigate("income")}>
                        Add income ledger on Slide 06 →
                      </button>
                    </div>
                  </div>
                ) : (
                <div className="v3-receipt-exhibit-layout">
                  <div className="v3-receipt-inline-document" aria-label="Complete itemised contribution statement">
                    <ContributionStatementDocument
                      receipt={receipt}
                      results={results}
                      formatKsh={formatKsh}
                      moneyNum={moneyNum}
                    />
                  </div>

                  <aside className="v3-receipt-sidebar" aria-label="Statement provenance and explanation">
                    <div className="v3-folio-eyebrow">Provenance &amp; reading guide</div>
                    <h3>How to read this document</h3>
                    <dl className="v3-summary-dl">
                      <div>
                        <dt>Reference</dt>
                        <dd>{receipt.reference}</dd>
                      </div>
                      <div>
                        <dt>Frozen period</dt>
                        <dd>
                          {receipt.commonAssessmentPeriod?.datesMissing
                            ? "Observation dates not supplied (provisional)"
                            : `${receipt.commonAssessmentPeriod?.startDate || assessmentPeriod.startDate} to ${receipt.commonAssessmentPeriod?.endDate || assessmentPeriod.endDate}`}
                        </dd>
                      </div>
                      <div>
                        <dt>Verification status</dt>
                        <dd>{verificationStatus.isMatch ? "Confirmed (local)" : "Pending"}</dd>
                      </div>
                      <div>
                        <dt>Classification status</dt>
                        <dd>
                          {receipt.isProvisionalHighCost
                            ? "Provisional (supporting records review required)"
                            : receipt.isAssessmentBlocked
                              ? "Blocked pending review"
                              : "Calculated"}
                        </dd>
                      </div>
                    </dl>
                    <p style={{ margin: 0, fontSize: 13.5, color: "var(--sha-ink-secondary)", lineHeight: 1.5 }}>
                      Declared figures come directly from the household session; no figure is fetched from live SHA, KRA, or mobile-money registries.
                    </p>
                    <button
                      type="button"
                      className="v3-btn"
                      onClick={() => navigate("correction")}
                    >
                      Inspect correction audit (A1) →
                    </button>
                  </aside>
                </div>
                )}

                <div className="v3-receipt-payment-disclosure">
                  <strong>Payment status: not paid</strong>
                  <span>Payment initiated: NO · Amount actually paid: KSh 0.00 · This is a calculation output, not a payment receipt.</span>
                </div>

                <section className="v3-citizen-complaint-cta" aria-label="Report an incorrect statement">
                  <div>
                    <span>Citizen review and correction</span>
                    <h2>Notice something wrong on this statement?</h2>
                    <p>Select the item you disagree with, enter what it should say, and explain the issue. The complaint form will show a recorded demonstration case.</p>
                  </div>
                  <button type="button" className="v3-btn primary" onClick={() => navigate("complaint")}>
                    File a complaint / request correction →
                  </button>
                </section>

                <div className="v3-slide-actions">
                  <button type="button" className="v3-btn" onClick={() => navigate("methods")}>
                    ← Method comparison
                  </button>
                  <div className="v3-receipt-slide-actions-right">
                    <button
                      type="button"
                      className="v3-btn"
                      onClick={() => {
                        setStatementTableView(true);
                        setShowFullStatement(true);
                      }}
                    >
                      Open table version
                    </button>
                    <button
                      type="button"
                      className="v3-btn primary"
                      onClick={() => {
                        setStatementTableView(false);
                        setShowFullStatement(true);
                      }}
                    >
                      Print / Save PDF →
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            APPENDIX A1 · CORRECTION HISTORY & AUDIT TRAIL
           ════════════════════════════════════════════════════════════════ */}
        {screen === "correction" && (
          <div className="v3-slide-body">
            <div className="v3-slide-header">
              <div>
                <div className="v3-slide-eyebrow">Appendix A1 / Audit &amp; correction trail</div>
                <h1 className="v3-slide-title">Revise the record without erasing history.</h1>
              </div>
              <button type="button" className="v3-btn" onClick={() => navigate("receipt")}>
                ← Return to Statement (12)
              </button>
            </div>

            {!results?.next || !receipt ? (
              renderCalculationGate("Correction audit")
            ) : receipt.incomeLines.length === 0 ? (
              <div className="v3-gate-card">
                <div className="v3-slide-eyebrow">Structured source required</div>
                <h2 className="v3-slide-subtitle">
                  Source-level correction applies to structured earned-income ledgers.
                </h2>
                <p className="v3-slide-copy" style={{ fontSize: 16 }}>
                  Select a structured scenario (Slide 03) or add an earned source on Slide 06 to
                  demonstrate an immutable snapshot correction.
                </p>
              </div>
            ) : (
              <>
                <div className="v3-timeline-rail" aria-label="Correction audit lifecycle">
                  <div className="v3-timeline-node">
                    <span className="v3-folio-eyebrow">Step 01</span>
                    <strong style={{ display: "block", marginTop: 4 }}>Original snapshot</strong>
                    <small style={{ color: "var(--sha-ink-secondary)" }}>
                      Frozen period {assessmentPeriod.startDate}–{assessmentPeriod.endDate} preserved intact.
                    </small>
                  </div>
                  <div className="v3-timeline-node is-gold">
                    <span className="v3-folio-eyebrow">Step 02</span>
                    <strong style={{ display: "block", marginTop: 4 }}>Disputed input</strong>
                    <small style={{ color: "var(--sha-ink-secondary)" }}>
                      Member or reviewer identifies altered gross receipts or allowable costs.
                    </small>
                  </div>
                  <div className="v3-timeline-node is-green">
                    <span className="v3-folio-eyebrow">Step 03</span>
                    <strong style={{ display: "block", marginTop: 4 }}>Isolated clone</strong>
                    <small style={{ color: "var(--sha-ink-secondary)" }}>
                      Recalculates in an independent deep clone against the same frozen window.
                    </small>
                  </div>
                  <div className="v3-timeline-node">
                    <span className="v3-folio-eyebrow">Step 04</span>
                    <strong style={{ display: "block", marginTop: 4 }}>Awaiting review</strong>
                    <small style={{ color: "var(--sha-ink-secondary)" }}>
                      {correctionPreview.output ? `${correctionPreview.output.correctionReference} (local only)` : "Pending submission"}
                    </small>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <div className="v3-form-sheet">
                  {receipt.incomeLines.length > 1 && (
                    <div className="v3-field" style={{ marginBottom: 12 }}>
                      <label htmlFor="v3-corr-source">Earned-income source to correct</label>
                      <select
                        id="v3-corr-source"
                        value={selectedCorrectionSourceId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedCorrectionSourceId(nextId);
                          const nextRaw = (Array.isArray(results?.d?.incomeSources) ? results.d.incomeSources : []).find(
                            (s) => String(s?.id) === nextId
                          );
                          setCorrectionDraft(nextRaw ? buildCorrectionDraft(nextRaw) : null);
                        }}
                      >
                        {receipt.incomeLines.map((l) => (
                          <option key={l.sourceId} value={l.sourceId}>
                            {l.label} ({formatKsh(l.grossReceivedKsh)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {(() => {
                    const origLine =
                      receipt.incomeLines.find(
                        (l) => String(l.sourceId) === String(selectedCorrectionSourceId)
                      ) || receipt.incomeLines[0];
                    return (
                      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        <SourceCorrectionFields
                          source={selectedCorrectionRawSource}
                          draft={correctionDraft}
                          onChangeDraft={setCorrectionDraft}
                          idPrefix="corrected"
                          includeGross={true}
                          originalGrossLabel={formatKsh(origLine.grossReceivedKsh)}
                        />
                        <div className="v3-form-grid">
                          <div className="v3-field">
                            <label htmlFor="correction-evidence">Evidence reference (optional, member-supplied)</label>
                            <input
                              id="correction-evidence"
                              value={correctionEvidenceRef}
                              placeholder="Optional reference (e.g. notebook, receipt book)"
                              onChange={(e) => setCorrectionEvidenceRef(e.target.value)}
                            />
                            <small style={{ color: "var(--sha-muted)", fontSize: 12 }}>
                              Supporting information only — does not prove independent verification.
                            </small>
                          </div>
                          <div className="v3-field">
                            <label htmlFor="correction-reason">Reason for correction</label>
                            <input
                              id="correction-reason"
                              value={correctionReason}
                              placeholder="Explain why a figure changed (member-supplied)"
                              onChange={(e) => setCorrectionReason(e.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {correctionPreview.error && (
                    <div role="alert" className="v3-alert-box" style={{ marginTop: 12 }}>
                      {correctionPreview.error}
                    </div>
                  )}

                  {correctedStatementText && (
                    <div style={{ marginTop: 14, display: "flex", gap: 10 }}>
                      <button
                        type="button"
                        className="v3-btn"
                        onClick={() => setShowCorrectedStatement((v) => !v)}
                      >
                        {showCorrectedStatement ? "Hide revised statement" : "Preview revised statement"}
                      </button>
                      <button type="button" className="v3-btn primary" onClick={handleCopyStatement}>
                        {copiedStatement ? "Copied" : "Copy revised statement"}
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <div className="v3-correction-grid" style={{ marginTop: 0 }}>
                    <div className="v3-correction-pane old">
                      <h3>Original snapshot</h3>
                      <div className="v3-review-line">
                        <span>Gross</span>
                        <b>{formatKsh(receipt.totals.totalGrossAnnualKsh)}</b>
                      </div>
                      <div className="v3-review-line">
                        <span>Costs</span>
                        <b>{formatKsh(receipt.totals.totalExpensesAnnualKsh)}</b>
                      </div>
                      <div className="v3-review-line">
                        <span>AGI</span>
                        <b>{formatKsh(receipt.reconciliation.adjustedGrossIncomeKsh)}</b>
                      </div>
                      <div className="v3-review-line">
                        <span>Annual (illustrative ref.)</span>
                        <b>
                          {formatKsh(
                            receipt.contribution.authoritativeAnnualContribution ??
                              receipt.contribution.illustrativeAnnualEquivalent
                          )}
                        </b>
                      </div>
                      <div className="v3-review-line">
                        <span>Monthly equiv.</span>
                        <b>
                          {receipt.contribution.isMonthlyEquivalentRounded ? "~" : ""}
                          {formatKsh(receipt.contribution.finalMonthlyEquivalent)}
                        </b>
                      </div>
                    </div>

                    <div className="v3-correction-pane new">
                      <h3>Revised clone (local preview)</h3>
                      {correctionPreview.output ? (() => {
                        const compDisplay = resolveCorrectionComparisonDisplay(correctionPreview.output);
                        return (
                        <>
                          <div className="v3-review-line">
                            <span>Correction ref</span>
                            <b>{correctionPreview.output.correctionReference}</b>
                          </div>
                          <div className="v3-review-line">
                            <span>Status</span>
                            <b>Awaiting human review (not approved · in-memory session only)</b>
                          </div>
                          <div className="v3-review-line">
                            <span>Household gross</span>
                            <b>{formatKsh(correctionPreview.output.comparison.revisedTotalGross)}</b>
                          </div>
                          <div className="v3-review-line">
                            <span>Household costs</span>
                            <b>{formatKsh(correctionPreview.output.comparison.revisedTotalCosts)}</b>
                          </div>
                          <div className="v3-review-line">
                            <span>AGI</span>
                            <b>{formatKsh(correctionPreview.output.comparison.revisedAGI)}</b>
                          </div>
                          <div className="v3-review-line">
                            <span>Annual (illustrative ref.)</span>
                            <b>
                              {compDisplay.revisedAnnual !== null
                                ? formatKsh(compDisplay.revisedAnnual)
                                : "Unavailable"}
                            </b>
                          </div>
                          <div className="v3-review-line">
                            <span>Monthly equiv.</span>
                            <b>
                              {compDisplay.revisedMonthly !== null ? (
                                <>
                                  {compDisplay.revisedIsMonthlyRounded ? "~" : ""}
                                  {formatKsh(compDisplay.revisedMonthly)}
                                  {compDisplay.monthlyDifference !== null &&
                                    compDisplay.monthlyDifference !== 0 && (
                                    <span style={{ marginLeft: 5 }}>
                                      ({compDisplay.monthlyDifference > 0 ? "+" : "−"}
                                      {formatKsh(compDisplay.monthlyDifference, { abs: true })})
                                    </span>
                                  )}
                                </>
                              ) : (
                                "Unavailable"
                              )}
                            </b>
                          </div>
                          {correctionPreview.output.explanation && (
                            <div className="v3-review-line">
                              <span>Member reason</span>
                              <b>{correctionPreview.output.explanation}</b>
                            </div>
                          )}
                          {correctionPreview.output.evidenceRef && (
                            <div className="v3-review-line">
                              <span>Evidence ref (member-supplied)</span>
                              <b>{correctionPreview.output.evidenceRef} — not independently verified</b>
                            </div>
                          )}
                        </>
                        );
                      })() : (
                        <p style={{ fontSize: 13, color: "var(--sha-muted)" }}>
                          Enter corrected figures to recalculate via live engine.
                        </p>
                      )}
                    </div>
                  </div>
                  {correctionPreview.output && (
                    <div className="v3-formula-note">
                      <b>Engine recalculation</b>
                      <p>{correctionPreview.output.comparison.explanationText}</p>
                    </div>
                  )}
                </div>
                </div>
                {results?.next && receipt && showCorrectedStatement && correctedStatementText && (
                  <div ref={correctedStatementRef} style={{ marginTop: 20 }}>
                    <div className="v3-receipt-ascii">
                      <pre>{correctedStatementText}</pre>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            APPENDIX A2 · CITIZEN COMPLAINT / CORRECTION REQUEST
           ════════════════════════════════════════════════════════════════ */}
        {screen === "complaint" && (
          <div className="v3-slide-body v3-citizen-complaint-slide">
            <div className="v3-slide-header">
              <div>
                <div className="v3-slide-eyebrow">Appendix A2 / Citizen review</div>
                <h1 className="v3-slide-title">Tell us what is wrong with the statement.</h1>
                <p className="v3-slide-copy">
                  A citizen can identify an incorrect entry, provide the correct information and explain why the statement should be reviewed.
                </p>
              </div>
              <button type="button" className="v3-btn" onClick={() => navigate("receipt")}>
                ← Return to Statement (12)
              </button>
            </div>

            {!results?.next || !receipt ? (
              renderCalculationGate("Citizen complaint form")
            ) : (
              <>
                <div className="v3-complaint-receipt-context">
                  <div>
                    <span>Member / household</span>
                    <strong>{receipt.household?.headName || headName || "Household"}</strong>
                  </div>
                  <div>
                    <span>Statement reference</span>
                    <strong>{receipt.reference}</strong>
                  </div>
                  <div>
                    <span>Review type</span>
                    <strong>Citizen complaint / correction request</strong>
                  </div>
                </div>

                {complaintSubmission ? (
                  <section className="v3-complaint-confirmation" aria-live="polite">
                    <div className="v3-complaint-confirmation-heading">
                      <span>DEMONSTRATION COMPLAINT RECORD</span>
                      <h2>Your complaint has been recorded in this demo.</h2>
                      <p>This is a local in-memory presentation record only (clears on browser refresh). It has not been sent to SHA or any complaints office.</p>
                    </div>
                    <div className="v3-complaint-reference">
                      <span>Demonstration reference</span>
                      <strong>{complaintSubmission.reference}</strong>
                      <small>{complaintSubmission.submittedAt}</small>
                    </div>
                    <dl className="v3-complaint-summary">
                      <div><dt>Statement</dt><dd>{complaintSubmission.receiptReference}</dd></div>
                      <div><dt>Issue selected</dt><dd>{complaintSubmission.issueLabel}</dd></div>
                      <div><dt>Statement entry</dt><dd>{complaintSubmission.entry}</dd></div>
                      <div><dt>What the statement shows</dt><dd>{complaintSubmission.currentValue}</dd></div>
                      <div><dt>Correct information supplied</dt><dd>{complaintSubmission.correctValue}</dd></div>
                      <div><dt>Citizen explanation</dt><dd>{complaintSubmission.comment}</dd></div>
                      <div><dt>Evidence reference</dt><dd>{complaintSubmission.evidenceRef || "Not supplied"}</dd></div>
                    </dl>
                    <div className="v3-complaint-next-step">
                      <strong>Illustrative next step</strong>
                      <p>An authorised reviewer would compare the complaint with the original declaration and any supporting evidence, record a reasoned outcome, and issue a corrected statement where a change is justified.</p>
                    </div>
                    <div className="v3-slide-actions">
                      <button type="button" className="v3-btn" onClick={resetComplaintForm}>
                        Record another complaint
                      </button>
                      <button type="button" className="v3-btn primary" onClick={() => navigate("receipt")}>
                        Return to the citizen's statement →
                      </button>
                    </div>
                  </section>
                ) : (
                  <div className="v3-complaint-exhibit-grid">
                    <form className="v3-citizen-complaint-form" onSubmit={handleComplaintSubmit}>
                      <div className="v3-complaint-form-heading">
                        <div>
                          <span>COMPLAINT FORM · CITIZEN COPY</span>
                          <h2>What do you believe is incorrect?</h2>
                          <p>Follow Steps 1–3 below using the statement in front of you when describing the entry.</p>
                        </div>
                        <strong>FORM 02 · REVIEW</strong>
                      </div>

                      <div className="v3-timeline-rail" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginBottom: 16 }}>
                        <button
                          type="button"
                          className={`v3-timeline-node${complaintStep === 1 ? " is-green" : ""}`}
                          style={{ textAlign: "left" }}
                          onClick={() => setComplaintStep(1)}
                        >
                          <span className="v3-folio-eyebrow">Step 1</span>
                          <strong style={{ display: "block" }}>Problem category</strong>
                        </button>
                        <button
                          type="button"
                          className={`v3-timeline-node${complaintStep === 2 ? " is-green" : ""}`}
                          style={{ textAlign: "left" }}
                          onClick={() => setComplaintStep(2)}
                        >
                          <span className="v3-folio-eyebrow">Step 2</span>
                          <strong style={{ display: "block" }}>Entry &amp; correction</strong>
                        </button>
                        <button
                          type="button"
                          className={`v3-timeline-node${complaintStep === 3 ? " is-green" : ""}`}
                          style={{ textAlign: "left" }}
                          onClick={() => setComplaintStep(3)}
                        >
                          <span className="v3-folio-eyebrow">Step 3</span>
                          <strong style={{ display: "block" }}>Explanation &amp; evidence</strong>
                        </button>
                      </div>

                      {complaintError && <div className="v3-alert-box" role="alert">{complaintError}</div>}

                      <div className="v3-complaint-form-grid">
                        <label className="v3-complaint-field" htmlFor="v3-complaint-category">
                          <span>1. Select the type of problem</span>
                          <select
                            id="v3-complaint-category"
                            value={complaintCategory}
                            required
                            onFocus={() => setComplaintStep(1)}
                            onChange={(event) => {
                              setComplaintCategory(event.target.value);
                              if (event.target.value) setComplaintStep(2);
                            }}
                          >
                            <option value="">Choose problem category</option>
                            {COMPLAINT_ISSUE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                          </select>
                        </label>

                        <label className="v3-complaint-field" htmlFor="v3-complaint-entry">
                          <span>2. Which entry or line on the statement?</span>
                          <input
                            id="v3-complaint-entry"
                            value={complaintEntry}
                            required
                            placeholder="e.g. Gross receipts for my market business"
                            onFocus={() => setComplaintStep(2)}
                            onChange={(event) => setComplaintEntry(event.target.value)}
                          />
                        </label>

                        <label className="v3-complaint-field" htmlFor="v3-complaint-current">
                          <span>3. What does the statement currently show?</span>
                          <input
                            id="v3-complaint-current"
                            value={complaintCurrentValue}
                            required
                            placeholder="Enter the figure or information printed"
                            onFocus={() => setComplaintStep(2)}
                            onChange={(event) => setComplaintCurrentValue(event.target.value)}
                          />
                        </label>

                        <label className="v3-complaint-field" htmlFor="v3-complaint-correct">
                          <span>4. What should it say instead?</span>
                          <textarea
                            id="v3-complaint-correct"
                            value={complaintCorrectValue}
                            required
                            rows={3}
                            placeholder="Enter the correct figure or information"
                            onFocus={() => setComplaintStep(2)}
                            onChange={(event) => setComplaintCorrectValue(event.target.value)}
                          />
                        </label>

                        <label className="v3-complaint-field v3-complaint-field-wide" htmlFor="v3-complaint-comment">
                          <span>5. Explain why you believe this is wrong</span>
                          <textarea
                            id="v3-complaint-comment"
                            value={complaintComment}
                            required
                            rows={4}
                            placeholder="Describe what happened and why the statement should be reviewed"
                            onFocus={() => setComplaintStep(3)}
                            onChange={(event) => setComplaintComment(event.target.value)}
                          />
                        </label>

                        <label className="v3-complaint-field v3-complaint-field-wide" htmlFor="v3-complaint-evidence">
                          <span>6. Supporting evidence reference (optional)</span>
                          <input
                            id="v3-complaint-evidence"
                            value={complaintEvidenceRef}
                            placeholder="e.g. sales notebook page, receipt number or document title"
                            onFocus={() => setComplaintStep(3)}
                            onChange={(event) => setComplaintEvidenceRef(event.target.value)}
                          />
                          <small>This demonstration records a reference only; it does not upload or verify documents.</small>
                        </label>
                      </div>

                      <div className="v3-complaint-disclosure">
                        <strong>Important: demonstration only</strong>
                        <p>Submitting this form creates a sample complaint record in the current presentation session. It is not transmitted to SHA, is not an official complaint reference, and does not change the assessment or contribution.</p>
                      </div>

                      <div className="v3-slide-actions">
                        <button type="button" className="v3-btn" onClick={() => navigate("receipt")}>
                          Cancel and return to statement
                        </button>
                        <button type="submit" className="v3-btn primary">
                          Submit complaint in this demo →
                        </button>
                      </div>
                    </form>

                    <aside className="v3-complaint-preview-card" aria-label="Live complaint summary preview">
                      <div className="v3-folio-eyebrow">Draft preview · Step {complaintStep} of 3</div>
                      <h3 style={{ margin: 0, fontFamily: "var(--sha-display)", fontSize: 20 }}>
                        Statement complaint summary
                      </h3>
                      <dl className="v3-summary-dl">
                        <div>
                          <dt>Category</dt>
                          <dd>
                            {COMPLAINT_ISSUE_OPTIONS.find((o) => o.value === complaintCategory)?.label || "Not selected"}
                          </dd>
                        </div>
                        <div>
                          <dt>Line cited</dt>
                          <dd>{complaintEntry || "Pending"}</dd>
                        </div>
                        <div>
                          <dt>Printed value</dt>
                          <dd>{complaintCurrentValue || "Pending"}</dd>
                        </div>
                        <div>
                          <dt>Requested correction</dt>
                          <dd>{complaintCorrectValue || "Pending"}</dd>
                        </div>
                      </dl>
                      <span className="v3-folio-badge v3-folio-badge--gold">
                        Session-only demo record · clears on reload
                      </span>
                    </aside>
                  </div>
                )}
              </>
            )}
          </div>
        )}

      </DeckShell>
      {showAssetsEditor && (
        <div
          ref={assetsDialogRef}
          tabIndex={-1}
          className="v3-context-dialog v3-no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Edit household assets and property context"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") setShowAssetsEditor(false);
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowAssetsEditor(false);
          }}
        >
          <div className="v3-context-dialog-panel" onClick={(event) => event.stopPropagation()}>
            <header className="v3-context-dialog-header">
              <div>
                <span className="v3-slide-eyebrow">Household context · Optional detail</span>
                <h2>Assets &amp; landholdings</h2>
                <p>Record what the household reports. These items are not added to earned cash income.</p>
              </div>
              <button
                type="button"
                className="v3-context-dialog-close"
                onClick={() => setShowAssetsEditor(false)}
                aria-label="Close asset editor"
              >
                ×
              </button>
            </header>
            <div className="v3-context-dialog-content">
<div className="v3-form-section">
                  <div className="v3-form-section-title">
                    <strong>Assets &amp; landholdings</strong>
                    <span>Verification context only</span>
                  </div>
                  <div className="v3-asset-chips" role="group" aria-label="Household assets">
                    {ALL_ASSET_OPTIONS.map(([key, label]) => {
                      const on = Array.isArray(inputs.assets) && inputs.assets.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`v3-asset-chip${on ? " is-on" : ""}`}
                          aria-pressed={on}
                          onClick={() => toggleAsset(key)}
                        >
                          {on ? "✓ " : ""}{label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="v3-form-grid" style={{ marginTop: 14 }}>
                    <div className="v3-field">
                      <label htmlFor="v3-land">Land owned (acres)</label>
                      <input
                        id="v3-land"
                        type="number"
                        min={0}
                        step={0.5}
                        value={inputs.landAcreage === "" ? "" : (inputs.landAcreage ?? "")}
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("landAcreage", raw === "" ? "" : Math.max(0, Number(raw) || 0));
                        }}
                        onBlur={() => {
                          if (inputs.landAcreage === "") upd("landAcreage", 0);
                        }}
                      />
                    </div>
                    <div className="v3-field">
                      <label htmlFor="v3-livestock">Livestock count</label>
                      <input
                        id="v3-livestock"
                        type="number"
                        min={0}
                        value={inputs.livestockCount === "" ? "" : (inputs.livestockCount ?? "")}
                        onChange={(e) => {
                          const raw = e.target.value;
                          upd("livestockCount", raw === "" ? "" : Math.max(0, Math.round(Number(raw) || 0)));
                        }}
                        onBlur={() => {
                          if (inputs.livestockCount === "") upd("livestockCount", 0);
                        }}
                      />
                    </div>
                  </div>
                </div>
            </div>
            <footer className="v3-context-dialog-footer">
              <span>These details remain separate from the earned-income ledger.</span>
              <button type="button" className="v3-btn primary" onClick={() => setShowAssetsEditor(false)}>
                Done
              </button>
            </footer>
          </div>
        </div>
      )}
      {showFullStatement && results?.next && receipt && (
        <div ref={fullStatementDialogRef} className="v3-statement-dialog v3-no-print" role="dialog" aria-modal="true" aria-label="Complete itemised member contribution statement" tabIndex={-1}
          onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") setShowFullStatement(false); }}>
          <header className="v3-statement-dialog-toolbar">
            <div><span className="v3-slide-eyebrow">Complete statement · {receipt.reference}</span><strong>{headName} · {receipt.date}</strong></div>
            <div className="v3-statement-dialog-actions">
              <button type="button" className="v3-btn-white" onClick={() => setStatementTableView((current) => !current)}>
                {statementTableView ? "Monospaced statement" : "Table layout"}
              </button>
              <button type="button" className="v3-btn-white" onClick={handleCopyStatement}>{copiedStatement ? "Copied" : "Copy statement"}</button>
              <button type="button" className="v3-btn-white primary" onClick={() => window.print()}>Print / Save PDF</button>
              <button type="button" className="v3-btn-white" onClick={() => setShowFullStatement(false)} aria-label="Close full statement">Close ✕</button>
            </div>
          </header>
          <div className="v3-statement-document">
            {!statementTableView ? (
              <div className="v3-receipt-ascii v3-statement-ascii"><pre>{monospacedStatementText}</pre></div>
            ) : (
<ContributionStatementDocument
                receipt={receipt}
                results={results}
                formatKsh={formatKsh}
                moneyNum={moneyNum}
              />
            )}
          </div>
        </div>
      )}
      {showDeckOverview && (
        <SlideOverview
          activeSlideId={screen}
          onSelect={navigate}
          onClose={() => setShowDeckOverview(false)}
          hasResults={Boolean(results?.next)}
        />
      )}

      {showDeckNotes && (
        <PresenterNotes
          activeSlideId={screen}
          onClose={() => setShowDeckNotes(false)}
          hasResults={Boolean(results?.next)}
          scenarioDisplayLabel={scenarioMeta.displayLabel}
        />
      )}
    </>
  );
}
