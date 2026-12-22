import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  PRESETS,
  calculateProposedModel,
  validateAssessmentInputs
} from "../src/lib/AlgorithmSimulation.js";
import {
  calculateHouseholdIncome,
  createZeroEarnedIncomeAssessment,
  INCOME_SOURCE_RULES,
  DEFAULT_COMMON_ASSESSMENT_PERIOD
} from "../src/lib/household-income.js";
import { calculateProposedModelVersions } from "../src/lib/model-versioning.js";
import {
  MAIN_SLIDES,
  APPENDIX_SLIDES,
  ALL_DECK_SLIDES,
  resolveDeckKeyAction
} from "../src/presentation/presentation-slides.js";
import {
  SCENARIO_LEDGER_SEEDS,
  getPresentationScenarioMeta,
  applyPresentationScenarioSeed
} from "../src/presentation/scenario-ledgers.js";
import { buildReceiptViewModel } from "../src/presentation/receipt-view-model.js";
import { formatV3TextStatement } from "../src/presentation/v3-statement-formatter.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test("Deck structure: 12 main slides + 2 appendices with stable IDs and presenter notes", () => {
  assert.equal(MAIN_SLIDES.length, 12);
  assert.equal(APPENDIX_SLIDES.length, 2);
  assert.equal(ALL_DECK_SLIDES.length, 14);

  assert.deepEqual(
    MAIN_SLIDES.map((s) => s.id),
    [
      "intro",
      "question",
      "scenario",
      "household",
      "living",
      "income",
      "other",
      "verification",
      "review",
      "logic",
      "methods",
      "receipt"
    ]
  );
  const ids = MAIN_SLIDES.map((s) => s.id);
  assert.ok(ids.indexOf("verification") < ids.indexOf("review"));
  assert.ok(ids.indexOf("review") < ids.indexOf("logic"));
  assert.equal(APPENDIX_SLIDES[0].id, "correction");
  assert.equal(APPENDIX_SLIDES[0].number, "A1");
  assert.equal(APPENDIX_SLIDES[1].id, "complaint");
  assert.equal(APPENDIX_SLIDES[1].number, "A2");

  for (const slide of ALL_DECK_SLIDES) {
    assert.ok(slide.title && slide.title.length > 0, `Slide ${slide.id} needs title`);
    assert.ok(slide.note && slide.note.length > 20, `Slide ${slide.id} needs presenter note`);
    assert.ok(["light", "dark"].includes(slide.theme), `Slide ${slide.id} needs valid theme`);
  }
});

test("Deck keyboard navigation: advances, rewinds, respects Appendix boundary, and never hijacks form inputs", () => {
  assert.deepEqual(resolveDeckKeyAction({ key: "ArrowRight", activeSlideId: "intro" }), {
    type: "GO_MAIN",
    index: 1,
    slideId: "question"
  });
  assert.deepEqual(resolveDeckKeyAction({ key: " ", activeSlideId: "question" }), {
    type: "GO_MAIN",
    index: 2,
    slideId: "scenario"
  });
  assert.deepEqual(resolveDeckKeyAction({ key: "PageDown", activeSlideId: "scenario" }), {
    type: "GO_MAIN",
    index: 3,
    slideId: "household"
  });
  assert.deepEqual(resolveDeckKeyAction({ key: "ArrowLeft", activeSlideId: "question" }), {
    type: "GO_MAIN",
    index: 0,
    slideId: "intro"
  });
  assert.deepEqual(resolveDeckKeyAction({ key: "End", activeSlideId: "intro" }), {
    type: "GO_MAIN",
    index: 11,
    slideId: "receipt"
  });
  assert.deepEqual(resolveDeckKeyAction({ key: "Home", activeSlideId: "receipt" }), {
    type: "GO_MAIN",
    index: 0,
    slideId: "intro"
  });

  // Does not jump into Appendix A1 when pressing Next on last main slide
  assert.deepEqual(resolveDeckKeyAction({ key: "ArrowRight", activeSlideId: "receipt" }), {
    type: "GO_MAIN",
    index: 11,
    slideId: "receipt"
  });
  // From Appendix A1, Left returns to last main slide; Right stays null
  assert.deepEqual(resolveDeckKeyAction({ key: "ArrowLeft", activeSlideId: "correction" }), {
    type: "GO_MAIN",
    index: 11,
    slideId: "receipt"
  });
  assert.equal(resolveDeckKeyAction({ key: "ArrowRight", activeSlideId: "correction" }), null);
  assert.deepEqual(resolveDeckKeyAction({ key: "ArrowLeft", activeSlideId: "complaint" }), {
    type: "GO_MAIN",
    index: 11,
    slideId: "receipt"
  });
  assert.equal(resolveDeckKeyAction({ key: "ArrowRight", activeSlideId: "complaint" }), null);

  // Never hijacks form inputs, buttons, contentEditable, or modifier combos
  for (const tag of ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "input", "select"]) {
    assert.equal(
      resolveDeckKeyAction({ key: "ArrowRight", targetTagName: tag, activeSlideId: "household" }),
      null
    );
    assert.equal(
      resolveDeckKeyAction({ key: " ", targetTagName: tag, activeSlideId: "household" }),
      null
    );
    assert.equal(
      resolveDeckKeyAction({ key: "f", targetTagName: tag, activeSlideId: "household" }),
      null
    );
  }
  assert.equal(
    resolveDeckKeyAction({ key: " ", isContentEditable: true, activeSlideId: "household" }),
    null
  );
  assert.equal(
    resolveDeckKeyAction({ key: "ArrowRight", ctrlKey: true, activeSlideId: "intro" }),
    null
  );
  assert.equal(
    resolveDeckKeyAction({ key: "ArrowRight", altKey: true, activeSlideId: "intro" }),
    null
  );

  // Overlays & toggles
  assert.deepEqual(resolveDeckKeyAction({ key: "f", activeSlideId: "intro" }), {
    type: "TOGGLE_FULLSCREEN"
  });
  assert.deepEqual(resolveDeckKeyAction({ key: "n", activeSlideId: "intro" }), {
    type: "TOGGLE_NOTES"
  });
  assert.deepEqual(resolveDeckKeyAction({ key: "o", activeSlideId: "intro" }), {
    type: "TOGGLE_OVERVIEW"
  });
  assert.deepEqual(
    resolveDeckKeyAction({ key: "Escape", isOverviewOpen: true, activeSlideId: "intro" }),
    { type: "CLOSE_PANELS" }
  );
  // Leave Escape free for native browser fullscreen exit when panels are closed
  assert.equal(resolveDeckKeyAction({ key: "Escape", activeSlideId: "intro" }), null);
});

test("Scenario ledger seeds: all 9 presets covered, Chama vs Farmer distinguished, and structured ledgers reconcile", () => {
  assert.equal(PRESETS.length, 9);

  for (const preset of PRESETS) {
    const seed = SCENARIO_LEDGER_SEEDS[preset.name];
    assert.ok(seed, `Missing SCENARIO_LEDGER_SEEDS entry for '${preset.name}'`);
    assert.equal(seed.synthetic, true);
    assert.ok(seed.syntheticSeedNote && seed.syntheticSeedNote.length > 20);

    const beforeSnapshot = JSON.stringify(preset.inputs);
    const merged = applyPresentationScenarioSeed(preset.name, {
      ...preset.inputs,
      activeScenario: preset.name
    });
    assert.equal(JSON.stringify(preset.inputs), beforeSnapshot, "Preset fixture must stay immutable");

    if (seed.demoType === "structured-ledger") {
      assert.ok(Array.isArray(merged.incomeSources) && merged.incomeSources.length >= 1);
      const snapshot = calculateHouseholdIncome(
        merged.incomeSources,
        DEFAULT_COMMON_ASSESSMENT_PERIOD
      );
      assert.equal(snapshot.isValid, true, `${preset.name} ledger failed validation`);
      assert.equal(
        snapshot.canPopulatePrototypeEarnedIncomeBase,
        true,
        `${preset.name} ledger cannot populate earned base`
      );
      assert.equal(
        snapshot.monthlyEarnedNetKsh,
        seed.expectedMonthlyNetKsh,
        `${preset.name} monthly net mismatch`
      );
      assert.equal(
        snapshot.annualisedEarnedNetKsh,
        seed.expectedAnnualNetKsh,
        `${preset.name} annual net mismatch`
      );
      assert.equal(
        snapshot.monthlyEarnedNetKsh,
        preset.inputs.monthlyNetEarnedIncome,
        `${preset.name} ledger must agree with preset baseline net`
      );

      if (seed.isSalariedControl) {
        assert.equal(merged.incomeSources[0].sourceType, "EMPLOYMENT_WAGES");
        assert.equal(INCOME_SOURCE_RULES.EMPLOYMENT_WAGES.costsAllowed, false);
      }
    } else if (seed.demoType === "explicit-zero") {
      assert.equal(merged.hasNoEarnedIncome, true);
      assert.equal(merged.monthlyNetEarnedIncome, 0);
      assert.deepEqual(merged.incomeSources, []);
      const zeroSnapshot = createZeroEarnedIncomeAssessment(DEFAULT_COMMON_ASSESSMENT_PERIOD);
      assert.equal(zeroSnapshot.isValid, true);
      assert.equal(zeroSnapshot.monthlyEarnedNetKsh, 0);
    } else if (seed.demoType === "profile-only") {
      assert.deepEqual(
        merged.incomeSources,
        [],
        `${preset.name} profile-only preset must not fabricate fake gross/cost ledgers`
      );
    }
  }

  // Explicitly distinguish Mama Wanjiku scenarios and Urban Middle Class salaried control
  const chamaMeta = getPresentationScenarioMeta("Mama Wanjiku — Chama Treasurer");
  const farmerMeta = getPresentationScenarioMeta("Mama Wanjiku");
  const salariedMeta = getPresentationScenarioMeta("Urban Middle Class");
  assert.notEqual(chamaMeta.displayLabel, farmerMeta.displayLabel);
  assert.ok(chamaMeta.displayLabel.includes("Chama Treasurer"));
  assert.ok(farmerMeta.displayLabel.includes("Subsistence Farmer"));
  assert.ok(salariedMeta.displayLabel.includes("Salaried Control"));
});

test("Wanjiru baseline invariant & Mzee Kamau explicit-zero pathway", () => {
  // 1. Wanjiru with experimental adjustments OFF
  const wanjiruPreset = PRESETS.find((p) => p.name === "Wanjiru — Retail Market Trader");
  const wanjiruSeeded = applyPresentationScenarioSeed(wanjiruPreset.name, {
    ...wanjiruPreset.inputs,
    activeScenario: wanjiruPreset.name
  });
  const wanjiruLedger = calculateHouseholdIncome(
    wanjiruSeeded.incomeSources,
    DEFAULT_COMMON_ASSESSMENT_PERIOD
  );
  assert.equal(wanjiruLedger.lines[0].totalReceivedKsh, 540000);
  assert.equal(wanjiruLedger.lines[0].stockPurchasesKsh, 120000);
  assert.equal(wanjiruLedger.lines[0].openingStockKsh, 15000);
  assert.equal(wanjiruLedger.lines[0].closingStockKsh, 15000);
  assert.equal(wanjiruLedger.lines[0].costOfGoodsSoldKsh, 120000);
  assert.equal(wanjiruLedger.lines[0].otherOperatingCostsKsh, 60000);
  assert.equal(wanjiruLedger.lines[0].totalReportedCostsKsh, 180000);
  assert.equal(wanjiruLedger.annualisedEarnedNetKsh, 360000);

  const versions = calculateProposedModelVersions(wanjiruSeeded, {
    enableExperimentalPolicyAdjustments: false
  });
  assert.equal(versions.declaredIncome.result.adjustedGrossIncome, 360000);
  assert.equal(versions.declaredIncome.result.monthlyContribution, 825);
  assert.equal(versions.declaredIncome.result.minimumContributionFloorApplied, false);

  // 2. Mzee Kamau explicit zero income
  const kamauPreset = PRESETS.find((p) => p.name === "Mzee Kamau");
  const kamauSeeded = applyPresentationScenarioSeed(kamauPreset.name, {
    ...kamauPreset.inputs,
    activeScenario: kamauPreset.name
  });
  assert.equal(validateAssessmentInputs(kamauSeeded).isValid, true);
  const kamauRes = calculateProposedModel(kamauSeeded, {
    enableExperimentalPolicyAdjustments: false
  });
  assert.equal(kamauRes.adjustedGrossIncome, 0);
  assert.equal(kamauRes.monthlyContribution, 300);
  assert.equal(kamauRes.minimumContributionFloorApplied, true);
  assert.equal(kamauRes.financialAssistanceStatus, "REQUIRES_AUTHORISED_REVIEW");
  assert.equal(kamauRes.isIndigent, null);
});

test("Timestamp integrity & no hard-coded statement date or convertDirectPresetToLedger", () => {
  const wanjiru = PRESETS.find((p) => p.name === "Wanjiru — Retail Market Trader");
  const snapshot = calculateHouseholdIncome(
    wanjiru.inputs.incomeSources,
    DEFAULT_COMMON_ASSESSMENT_PERIOD
  );
  const versions = calculateProposedModelVersions(wanjiru.inputs, {
    enableExperimentalPolicyAdjustments: false
  });
  const baseResults = {
    d: { ...wanjiru.inputs, activeScenario: wanjiru.name },
    next: {
      ...versions.declaredIncome.result,
      modelVersion: versions.declaredIncome.id,
      incomeAssessmentSnapshot: snapshot
    },
    adminParamsSnapshot: { enableExperimentalPolicyAdjustments: false },
    auditRecord: { localAssessmentId: "LOCAL-TEST-001" }
  };

  // Without timestamp: must read "Not recorded", never hard-coded "28 November 2026"
  const unrecordedReceipt = buildReceiptViewModel(baseResults);
  assert.equal(unrecordedReceipt.date, "Not recorded");
  const unrecordedText = formatV3TextStatement(baseResults, unrecordedReceipt);
  assert.ok(unrecordedText.includes("Assessment Date: Not recorded"));
  assert.equal(unrecordedText.includes("28 November 2026"), false);

  // With valid ISO timestamp: formats dynamically
  const datedResults = { ...baseResults, calculatedAt: "2026-04-15T10:30:00.000Z" };
  const datedReceipt = buildReceiptViewModel(datedResults);
  assert.equal(datedReceipt.date, "15 April 2026");
  const datedText = formatV3TextStatement(datedResults, datedReceipt);
  assert.ok(datedText.includes("Assessment Date: 15 April 2026"));

  // Check source files no longer contain forbidden anti-patterns
  const presentationSource = fs.readFileSync(
    path.resolve(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  assert.equal(
    presentationSource.includes("convertDirectPresetToLedger"),
    false,
    "convertDirectPresetToLedger must be removed"
  );
  assert.equal(
    presentationSource.includes("28 November 2026"),
    false,
    "Literal statement date must be removed"
  );
  assert.equal(
    presentationSource.includes("v3-rail"),
    false,
    "Permanent left rail sidebar must be removed from PresentationV3"
  );

  // Check App.jsx sets calculatedAt, applies presentation seeds, and invalidates stale results on change
  const appSource = fs.readFileSync(path.resolve(__dirname, "../src/App.jsx"), "utf8");
  assert.match(appSource, /calculatedAt:\s*new Date\(\)\.toISOString\(\)/);
  assert.match(appSource, /applyPresentationScenarioSeed/);
  assert.match(appSource, /const loadScenario[\s\S]*?setResults\(null\)/);
  assert.match(appSource, /const upd=[\s\S]*?setResults\(null\)/);
});

test("Blocked review conditions prevent ledger from populating earned-income base", () => {
  // Short observation window (< 3 months) must block calculation
  const shortSource = calculateHouseholdIncome(
    [
      {
        id: "src-short",
        sourceType: "SELF_EMPLOYMENT",
        amountReceivedKsh: 20000,
        directCostsKsh: 5000,
        monthsObserved: 2
      }
    ],
    DEFAULT_COMMON_ASSESSMENT_PERIOD
  );
  assert.equal(shortSource.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(shortSource.requiresManualReview, true);

  // Unresolved policy review transfer must block base population pending policy decision
  const policyPending = calculateHouseholdIncome(
    [
      {
        id: "src-remit",
        sourceType: "REMITTANCES",
        amountReceivedKsh: 60000,
        monthsObserved: 12
      }
    ],
    DEFAULT_COMMON_ASSESSMENT_PERIOD
  );
  assert.equal(policyPending.canPopulatePrototypeEarnedIncomeBase, false);
  assert.equal(policyPending.requiresPolicyDecision, true);
});


test("Presentation whitespace: slide typography, form controls and content panels use a generous spacing scale", () => {
  const presentationSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  const shellSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/DeckShell.jsx"),
    "utf8"
  );
  const cssSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/presentation-v3.css"),
    "utf8"
  );

  assert.match(shellSource, /data-slide-id=\{activeSlideId\}/);
  assert.match(presentationSource, /Enter the household details/);
  assert.match(cssSource, /--sha-paper:\s*#FFFFFF/);
  assert.match(cssSource, /font-display:\s*"Times New Roman"/);
  assert.match(cssSource, /\.v3-slide-title\s*\{[^}]*font:\s*500 clamp\(/s);
  assert.match(cssSource, /\.v3-form-grid\s*\{[^}]*gap:\s*17px 26px/s);
  assert.match(cssSource, /\.v3-field input,[\s\S]*?min-height:\s*42px/s);
  assert.ok(cssSource.includes("font: 500 24px/1.1 var(--font-display)"));
  assert.match(cssSource, /\.v3-deck-shell\s*\{[^}]*grid-template-rows:\s*56px minmax\(0, 1fr\) 48px/s);
  assert.match(cssSource, /\.v3-slide-stage\s*\{[^}]*box-shadow:\s*none/s);
});

test("Meeting presentation uses a clean white opening and large, familiar input layouts", () => {
  const presentationSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  const slidesSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/presentation-slides.js"),
    "utf8"
  );
  const cssSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/presentation-v3.css"),
    "utf8"
  );

  const introStart = slidesSource.indexOf('id: "intro"');
  const questionStart = slidesSource.indexOf('id: "question"');
  const introMetadata = slidesSource.slice(introStart, questionStart);
  assert.ok(introStart >= 0 && questionStart > introStart);
  assert.ok(introMetadata.includes('theme: "light"'));
  assert.doesNotMatch(presentationSource, /v3-cover-monolith|ACTIVE DEMONSTRATION CASE/);
  assert.ok(presentationSource.includes("v3-household-form-banner"));
  assert.ok(presentationSource.includes('<form'));
  assert.ok(presentationSource.includes('aria-label="Household registration and assessment form"'));
  assert.ok(!presentationSource.includes('className="v3-two-col-grid v3-household-layout"'));
  assert.ok(presentationSource.includes("Household registration and assessment form"));
  assert.ok(presentationSource.includes("v3-income-reporting-intro"));
  assert.ok(presentationSource.includes("Report the household's actual figures"));
  assert.ok(presentationSource.includes("v3-income-report"));
  assert.ok(presentationSource.includes("Average net earned income per month"));
  assert.ok(presentationSource.includes("Business or income source name"));
  assert.ok(presentationSource.includes("Reporting period start date"));
  assert.ok(presentationSource.includes("Reporting period end date"));
  assert.ok(presentationSource.includes("v3-other-form"));
  assert.ok(presentationSource.includes("M-PESA transaction activity"));
  assert.ok(presentationSource.includes("v3-calculation-walkthrough"));
  assert.ok(presentationSource.includes("v3-calculation-step-number"));
  assert.ok(presentationSource.includes('screen === "complaint"'));
  assert.ok(presentationSource.includes('navigate("complaint")'));
  assert.ok(presentationSource.includes("Select the type of problem"));
  assert.ok(presentationSource.includes("What should it say instead?"));
  assert.ok(presentationSource.includes("Explain why you believe this is wrong"));
  assert.ok(presentationSource.includes("Supporting evidence reference (optional)"));
  assert.ok(presentationSource.includes("Submit complaint in this demo"));
  assert.ok(presentationSource.includes("not transmitted to SHA"));
  assert.ok(slidesSource.includes('id: "complaint"'));
  assert.ok(slidesSource.includes('number: "A2"'));
  assert.ok(cssSource.includes("--sha-paper: #FFFFFF;"));
  assert.ok(cssSource.includes(".v3-household-form .v3-field input,"));
  assert.ok(cssSource.includes("--font-body: Arial, Helvetica, sans-serif;"));
  assert.ok(cssSource.includes("--font-display: \"Times New Roman\", Times, serif;"));
  assert.ok(cssSource.includes(".v3-statement-document-page {"));
  assert.ok(cssSource.includes("font: 15px/1.4 \"Times New Roman\", Times, serif;"));
  assert.ok(cssSource.includes("font-size: 18px;"));
  assert.ok(cssSource.includes(".v3-income-field input,"));
  assert.ok(cssSource.includes("font: 18px/1.3 Arial, Helvetica, sans-serif;"));
  assert.ok(cssSource.includes(".v3-review-line {"));
  assert.ok(cssSource.includes(".v3-calculation-step-explanation p {"));
});


test("Slides 02 and 03 explain the statement problem and organise household selection without showing money previews", () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  const css = fs.readFileSync(
    path.resolve(__dirname, "../src/presentation/presentation-v3.css"),
    "utf8"
  );
  const slide2Start = source.indexOf('{screen === "question" && (');
  const slide3Start = source.indexOf('{screen === "scenario" && (', slide2Start);
  const slide4Start = source.indexOf('{screen === "household" && (', slide3Start);
  assert.ok(slide2Start >= 0 && slide3Start > slide2Start && slide4Start > slide3Start);

  const slide2 = source.slice(slide2Start, slide3Start);
  const slide3 = source.slice(slide3Start, slide4Start);

  assert.match(slide2, /A statement should explain the assessment/);
  assert.match(slide2, /What information was recorded/);
  assert.match(slide2, /How was each item treated/);
  assert.match(slide2, /How was the assessment reached/);
  assert.match(slide2, /What happens when something is wrong/);
  assert.match(slide2, /itemised and reviewable assessment statement/);
  assert.doesNotMatch(slide2, /liveGrossAnnual|liveCostsAnnual|liveNetAnnual|formatKsh\(/);

  assert.match(slide3, /Declared-earnings households/);
  assert.match(slide3, /Reference cases/);
  assert.match(slide3, /Profile-only examples/);
  assert.match(slide3, /Continue to household form/);
  assert.doesNotMatch(slide3, /expectedMonthlyNetKsh|scenarioMeta\.syntheticSeedNote|v3-scenario-net/);
  assert.match(source, /const scenarioGroups =/);
  assert.match(source, /const scenarioSelectionSummary =/);

  assert.match(css, /\.v3-problem-list\s*\{/);
  assert.match(css, /\.v3-scenario-groups\s*\{/);
  assert.match(css, /\.v3-scenario-option\.is-selected\s*\{/);
});

test("Living slide moves secondary asset details into a dedicated editable panel", () => {
  const presentationSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  const livingStart = presentationSource.indexOf('{screen === "living" && (');
  const incomeStart = presentationSource.indexOf('{screen === "income" && (', livingStart);
  const livingSlide = presentationSource.slice(livingStart, incomeStart);

  assert.ok(livingStart >= 0 && incomeStart > livingStart);
  assert.ok(livingSlide.includes("Edit assets, land & livestock"));
  assert.ok(!livingSlide.includes('id="v3-land"'));
  assert.ok(presentationSource.includes("showAssetsEditor"));
  assert.ok(presentationSource.includes('aria-label="Edit household assets and property context"'));
  assert.ok(presentationSource.includes('id="v3-land"'));
  assert.ok(presentationSource.includes('id="v3-livestock"'));
  assert.ok(presentationSource.includes('aria-label="Household assets"'));
});

test("All presentation slides use dedicated 16:9 fit rules and presenter document view is separate", () => {
  const presentationSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  const shellSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/DeckShell.jsx"),
    "utf8"
  );
  const cssSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/presentation-v3.css"),
    "utf8"
  );

  for (const id of [
    "intro", "question", "scenario", "household", "living",
    "income", "other", "verification", "review", "logic", "methods"
  ]) {
    assert.ok(
      cssSource.includes('.v3-slide[data-slide-id="' + id + '"]'),
      "Missing slide-specific layout rule for " + id
    );
  }

  assert.ok(shellSource.includes("data-slide-id={activeSlideId}"));
  assert.ok(presentationSource.includes("{monospacedStatementText}"));
  assert.ok(presentationSource.includes("v3-statement-dialog"));
  assert.equal((presentationSource.match(/<ContributionStatementDocument/g) || []).length, 2,
    "The inline statement and clean print view use the same structured document renderer.");
  assert.ok(presentationSource.includes("setStatementTableView(true)"));
  assert.ok(presentationSource.includes("Complete statement ·"));
  assert.ok(cssSource.includes(".v3-statement-dialog"));
  assert.ok(cssSource.includes(".v3-statement-document"));
  assert.ok(cssSource.includes(".v3-statement-dialog-toolbar{display:none!important}"));
});

test("Contribution and payment labels are unambiguous in the presentation deck", () => {
  const presentationSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );

  assert.ok(!presentationSource.includes("Regulation 17"));
  assert.ok(!presentationSource.includes("Reg. 17"));
  assert.ok(presentationSource.includes("Regulation 18(1)"));
  assert.ok(presentationSource.includes("Regulation 18(2)"));
  assert.ok(presentationSource.includes("Regulation 19."));
  const statementDocumentSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/ContributionStatementDocument.jsx"),
    "utf8"
  );
  assert.ok(statementDocumentSource.includes("Payment initiated"));
  assert.ok(statementDocumentSource.includes("Amount actually paid"));
});


test("Slides remain scrollable and the complete receipt is visible on slide 12", () => {
  const presentationSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/PresentationV3.jsx"),
    "utf8"
  );
  const cssSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/presentation-v3.css"),
    "utf8"
  );

  const receiptStart = presentationSource.indexOf('{screen === "receipt" && (');
  const appendixStart = presentationSource.indexOf('APPENDIX A1', receiptStart);
  const receiptSlide = presentationSource.slice(receiptStart, appendixStart);

  assert.ok(receiptStart >= 0 && appendixStart > receiptStart);
  assert.ok(receiptSlide.includes("<ContributionStatementDocument"));
  assert.ok(receiptSlide.includes("Copy statement"));
  assert.ok(receiptSlide.includes("Open clean print view"));
  const statementDocumentSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/ContributionStatementDocument.jsx"),
    "utf8"
  );
  assert.ok(statementDocumentSource.includes("Declared earned income"));
  assert.ok(statementDocumentSource.includes("Other money and cash-flow context"));
  assert.ok(statementDocumentSource.includes("Declared information and verification status"));
  assert.ok(statementDocumentSource.includes("AGI reconciliation and contribution calculation"));
  assert.ok(statementDocumentSource.includes("STATUTORY_CITATIONS.financialAssistance"));
  assert.ok(statementDocumentSource.includes("Amount actually paid"));
  assert.match(cssSource, /\.v3-slide\s*\{[^}]*overflow-y:\s*auto\s*!important/s);
  assert.match(cssSource, /\.v3-slide\[data-slide-id="receipt"\]\s*\{[^}]*overflow-y:\s*auto\s*!important/s);
  assert.match(cssSource, /\.v3-receipt-inline-document\s*\{[^}]*overflow-x:\s*auto/s);
});

test("Statement printing keeps the React root visible and prints only the statement document", () => {
  const cssSource = fs.readFileSync(
    path.join(__dirname, "../src/presentation/presentation-v3.css"),
    "utf8"
  );

  assert.match(cssSource, /\.v3-root\s*\{[^}]*display:\s*block\s*!important/s);
  assert.match(cssSource, /\.v3-root \.v3-statement-dialog\.v3-no-print\s*\{[^}]*display:\s*block\s*!important/s);
  assert.match(cssSource, /\.v3-root > \.v3-deck-shell[\s\S]*?display:\s*none\s*!important/s);
});
