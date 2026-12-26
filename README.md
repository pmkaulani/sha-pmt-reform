# SHA PMT Reform — Prototype Proposal for Kenya

**Social Health Authority (SHA) Means-Testing Algorithm Reform**

An independent research prototype for evaluating declared-income ledger approaches to non-salaried household health contribution assessment under Kenya's Social Health Insurance framework. Intended for independent technical, legal and policy evaluation; it is not an official SHA assessment instrument, an approved replacement, or a certified compliant system.

---

## The Problem

Kenya's Social Health Authority deployed a linear-regression Proxy Means Test (PMT) algorithm—developed using the 2021 Kenya Continuous Household Survey (KCHS, ~17,000 households) with 43 variables across separate urban and rural submodels predicting log per-capita consumption. 

An independent econometric reconstruction of SHA's model by *Lighthouse Reports* (May 2026), in collaboration with *Africa Uncensored* and *The Guardian*, revealed severe structural inaccuracies:
- **Overpredicts consumption for the poorest:** Among the poorest households, approximately 16% are classified correctly, while about 80% have their consumption overpredicted—subjecting indigent families to premiums they cannot afford.
- **Severe rural-urban disparity:** The model achieves an $R^2$ of **0.66** for the urban submodel, but drops to **0.46** for the rural submodel, meaning more than half the variance in rural household living standards is unaccounted for.
- **Large-scale misclassification:** Among the bottom 40% of households, 39% are erroneously predicted to fall above that welfare band. In the bottom 25%, more than half are misclassified upward.
- **Systematic demographic penalties:** Poor households with basic electricity access and poor female-headed households are significantly more likely to be misclassified as non-poor (modeling in Lighthouse Reports' interactive audit identified exclusion errors reaching 56% for electrified poor households and 65% for female-headed poor households, compared to 34% for male-headed households).
- **Methodological caveats:** As noted by Lighthouse Reports, this analysis reflects an external reconstruction of the disclosed formula and variables; real-world self-reporting and field verification could affect live scores; and the study evaluated the existing regression without benchmarking PMT against alternative targeting architectures.

### Pre-Deployment Warnings & IDinsight Review

The model's inequities were documented before rollout:
- **Internal warnings:** A previously unpublished report by global advisory firm IDinsight, completed shortly before the October 2024 launch, found the model inequitable—particularly for low-income households—and warned that the 2021 KCHS training dataset was outdated.
- **Fundamentally flawed architecture:** Investigative reporting by *Africa Uncensored* revealed that consultants viewed the resulting inequities as structural deficiencies that could not fundamentally be corrected through minor parameter tuning.
- **Alternative design limitations:** Lighthouse Reports also tested IDinsight's proposed two-step logistic design and found it yielded lower overall classification accuracy (47% placed in the correct final band, compared to 54% for the linear OLS model), demonstrating that swapping statistical models without instituting statutory deduction baselines and procedural safeguards remains insufficient.

### Transparency & Algorithmic Opacity

- **Access to Information request (2025):** In August 2025, *Africa Uncensored* formally requested the model's mathematical formula, input variables, and weighting coefficients under the Access to Information Act.
- **Ombudsman direction:** After SHA failed to acknowledge the request, the Commission on Administrative Justice (CAJ / Ombudsman) ordered SHA to respond.
- **Withheld coefficients:** In November 2025, SHA disclosed the 43 variables and model formula, but withheld the regression coefficients, leaving the empirical weights used to assess household wealth concealed from the public.

### Parliamentary & Judicial Interventions

- **Health Committee findings (March 2026):** The National Assembly Health Committee cautioned SHA officials that the fund faces grave sustainability risks, reporting monthly collections of approximately KSh 7.4 billion against recurrent costs of roughly KSh 7.2 billion, leaving virtually no margin for operational shocks. An earlier committee inquiry found that SHA had failed to implement transparent means testing as required by Section 27(2)(c) of the Social Health Insurance Act, and noted that mandatory lump-sum annual premiums excluded low-income households. *(Note: This project argues that informal-sector non-compliance is driven in substantial part by unaffordable algorithmic assessments and procedural opacity).*
- **High Court structural interdict (March 19, 2026):** In a constitutional challenge to the rollout, Justice Bahati Mwamuye held that the October 2024 implementation violated constitutional rights to health and dignity. While declining to suspend the health scheme outright, the court issued a 90-day structural interdict ordering the Ministry of Health to file a comprehensive affidavit detailing corrective measures—including emergency-treatment safeguards—and criticised the transparency of the health technology procurement.

---

## The Solution — AGI Model (v2.1)

The AGI model proposes **7 research-informed deduction rules** to the assessed consumption base prior to calculating the statutory 2.75% contribution rate, adjusting the assessment base rather than the rate:

| Deduction | Description |
|---|---|
| ASAL Land Discount | 85% valuation reduction for arid and semi-arid land holdings |
| Dependency Allowance | 8% reduction per dependent, capped at 35–40% |
| CHE Exemption | Catastrophic health expenditure protection for households managing chronic illness |
| Digital Debt Exclusion | Mobile credit defaults (e.g. Fuliza, M-Shwari) deducted from asset calculations |
| Household Expense Float | County-level cost-of-living adjustments |
| Tools of Trade | Productive income-generating assets depreciated rather than penalised as luxury wealth |
| Fiduciary Exemption | Community group and chama savings excluded from personal income |

### Model version lineage and recovery

The repository now preserves two distinct proposed calculation models. They are alternative research designs, not sequential stages of one formula:

| Version | Calculation base | Treatment of assets and liquidity |
|---|---|---|
| **Original asset- and liquidity-aware AGI v2.1** | Recovered from `master` commit `c1a5a09` and preserved in `src/lib/AlgorithmSimulation.original-agi-v2.1.js` | Retained balances, seasonal liquidity, chama/fiduciary treatment, SACCO capital, commercial assets, rental activity, land and livestock can feed the constructed assessment base, subject to the model's adjustments. |
| **Declared-income AGI v1.2 (Hardened)** | The hardened declared-income engine in `src/lib/household-income.js` and `src/lib/AlgorithmSimulation.js` (`declared-income-agi-v1.2`) | Annualised declared net earned income is the base; assets, retained balances, and debt do not drive automatic livelihood labels, fraud scores, or CHP referrals. Descriptive multi-source livelihoods reflect only declared active earned sources, unresolved overlaps/inventory/flows fail closed, and Regulation 19 assistance remains `NOT_ASSESSED`. |

`src/lib/model-versioning.js` runs both versions against the same household input snapshot. The **AGI Model Versions** screen presents their separate bases, adjusted gross incomes, contribution outputs, deductions and contextual signals.

The existing financial comparison and member workflow continue to use the declared-income variant as their current primary demonstration output. Adding the recovered model does not silently switch contribution statements, member challenge drafts or officer-review records to a different formula. A later integration should explicitly decide how model versions are referenced in each immutable assessment snapshot.

**Governance boundary:** both engines are research prototypes. Neither is SHA's production Regulation 21(6) / Fifth Schedule means-testing instrument, neither can issue an official assessment, and differences between their outputs are not evidence that either one is empirically correct. The historical engine is preserved for traceability; future changes should create a new version rather than overwrite it.

### Assessment-Integrity Hardening & Demonstration Pass

The declared-income engine and demonstration interface have undergone an end-to-end hardening and integrity pass without altering the underlying architecture, destroying the recovered original AGI v2.1, or adding unnecessary platform bloat:

1. **Strict Income Calculation Gating (`canPopulatePrototypeEarnedIncomeBase`):**
   - Observations of 12-month resolved income proceed to the contribution engine (`CALCULATED_STANDARD`).
   - Observations of 3–11 months are marked `SHORT_WINDOW_PROVISIONAL`: reported amounts remain visible for review (`reviewOnlyMonthlyEarnedNetKsh`), but cannot populate the contribution base (`monthlyEarnedNetKsh = null`, `calculationStatus = "BLOCKED_SHORT_WINDOW_REVIEW"`).
   - Observation periods longer than 12 months trigger `BLOCKED_EXTENDED_OBSERVATION_PERIOD` and block automatic annualisation (`canPopulatePrototypeEarnedIncomeBase = false`, `monthlyEarnedNetKsh = null`), preserving review-only averages for manual inspection.
   - Incomplete seasonal earnings (<12 months), short windows (<3 months), unresolved stock accounting, and unverified reimbursement overlaps route to `BLOCKED_MANUAL_REVIEW`.
   - Reported unearned transfers (remittances, social assistance) set `PROVISIONAL_PENDING_POLICY` and hold the earned base at `null` pending formal SHA policy rules.

2. **Accurate Calendar-Month & Strict 12-Month Observation Windows:**
   - Completed previous 12-month reference periods are constructed via `createPreviousCompletedTwelveMonthPeriod(asOfDate)` in the `Africa/Nairobi` timezone, strictly covering the first calendar day of month $T-12$ to the final calendar day of month $T-1$.
   - Replaced 30-day rounding approximations with exact inclusive calendar-month calculations in UTC (`(end.year - start.year)*12 + end.month - start.month + 1`), rejecting impossible calendar dates (such as `2026-02-31`).
   - Strict calendar window validation via `isCompleteCalendarMonthWindow(start, end, 12)` verifies exact month boundaries.
   - Conflicting or misaligned income observation periods are blocked with `BLOCKED_PERIOD_ALIGNMENT` (`ASSESSMENT_PERIOD_MISMATCH`) to ensure consistent observation baselines across all declared sources.

3. **Standard Inventory Accounting (COGS) & Source-Specific Reimbursements:**
   - Small business deductions enforce **standard inventory accounting treatment**: $\text{COGS} = \text{Opening Stock} + \text{Purchases} - \text{Closing Stock}$.
   - Small businesses declaring stock purchases without opening or closing inventory trigger `INVENTORY_RECONCILIATION_REQUIRED` and block calculation rather than quietly deducting all purchases.
   - Validation rejects impossible inventory states where $\text{Closing Stock} > \text{Opening Stock} + \text{Purchases}$.
   - **Member-declared overlap — fail-closed review**: Duplicate-income overlap claims (`includedInSourceId`, `alreadyIncludedElsewhere`) do not automatically reduce earned income (`appliedOverlapAmountKsh = 0`). They enter `PENDING_HUMAN_REVIEW` and block final classification until reconciled through an external review process.
   - **Source-Specific Reimbursements & Flow Provenance**: Custodial funds, internal transfers, loans, savings movements, investment returns, remittances, social assistance, and personal reimbursements are separated from earned income via `flow-classification-guard.js`. Member-entered flags (`isCustodialVerified`, `isPersonalReimbursement`, `costEvidenceRef`) are treated strictly as unverified member claims rather than proof of authorised review.

4. **Separation of Statutory Contribution Floor from Indigence & Neutral Routing:**
   - In compliance with the Social Health Insurance (General) Regulations, 2024 (Legal Notice No. 49 of 2024), applying the statutory KSh 300/mo minimum contribution floor under **Regulation 18(2)** (and the 2.75% rate under **Regulation 18(1)**) does NOT constitute an automated determination of indigence or subsidy approval under **Regulation 19**. (**Regulation 17** governs salaried employment contributions; means-testing criteria are established pursuant to **Regulation 21**.)
   - The arbitrary KSh 131,000 threshold has been eliminated as an automated indigence determinant; active models return `isIndigent: null` and assign `minimumContributionFloorApplied: true` (`MINIMUM_CONTRIBUTION_FLOOR`).
   - Regulation 19 financial assistance is always reported as `financialAssistanceStatus: "NOT_ASSESSED"` (`authorisedDetermination: false`, `externalReviewConnection: "NOT_CONNECTED"`), with reported contextual indicators (such as `receivesAid`, age 65+, chronic illness, disability) separated in `financialAssistanceSummary.reportedContext` with `provenance: "MEMBER_DECLARED"`.
   - Automatic proxy CHP field referrals, the `Digital Ghost` trigger, and arbitrary low-season liquidity floors (`SEASONAL_FLOOR = 500`) have been removed. Optional `memberAssistanceRequested` triggers only an illustrative local routing notice (`MEMBER_ASSISTANCE_REQUESTED`: *"Illustrative assistance pathway only — no actual CHP referral has been transmitted."*, `externalReferralStatus: "EXTERNAL_REFERRAL_NOT_CONNECTED"`).

5. **Descriptive Declaration-Based Livelihoods & DPA 2019 Controls:**
   - `analyzeSector(d)` reports a descriptive multi-source `livelihoodSources` list derived strictly from active declared earned-income sources (no inference of `Salaried Employment` from vehicles, retained bank/M-Pesa balances, Fuliza defaults, KRA PIN types, household size, land, or livestock; `sectorScore`, `sustainability`, and `resilienceClassification` are `null`).
   - Optional additional data-sharing preferences (`optionalDataSharingChoice`) record distinct DPA 2019 choices (`NO_REQUEST_MADE`, `CONSENT_GRANTED`, `CONSENT_DECLINED`, `CONSENT_WITHDRAWN`, `PROCESSING_OBJECTION_RECORDED`) citing **Sections 26, 32, 35, and 36** with zero impact on AGI, contribution, review routing, or financial assistance.

6. **Neutral Model Output Comparison & Transparent Scenario Metrics:**
   - Evaluates prototype outputs via `calculateModelOutputDifference(current, proposed)` (`evalType: "PROTOTYPE_MODEL_COMPARISON"`), presenting objective mathematical differences in KSh and percentage variance without unsupported claims of bias, overcharge, or empirical fairness.
   - County disparity tests use descriptive diagnostics (`SYNTHETIC_ONLY_NOT_VALIDATED`) without arbitrary pass/fail thresholds.
   - Revenue scenarios use transparent arithmetic (`calculateIllustrativeRevenueScenario`) labeled `ILLUSTRATIVE_ARITHMETIC_ONLY`, removing unverified fixed subsidy cost assumptions (KSh 3.2B/mo), static latency claims, and speculative fraud-loss percentages.
   - Experimental policy deductions (cost of living, rent, dependency, chronic illness, disability) remain disabled by default (`enableExperimentalPolicyAdjustments: false`).

6. **Primary Institutional Demonstration Flow:**
   - **Unified 4-Stage Workflow:** Household Composition → Earned Income & Inventory → Other Money & Transfers → Complete Review.
   - **Compact Scenario Loader:** Preserves synthetic personas via a clean "Load example household" dropdown + "Custom Household" option, clearly labeled as synthetic test data.
   - **Central State Invalidation:** Any edit to household inputs immediately sets `results = null` and resets scenario tracking to "Custom", preventing stale calculation outputs from persisting.
   - **Calculation Receipt:** Calculating results presents a dedicated **Calculation Receipt** tab with itemised sections:
     - *Section A:* Assessment & Household Identification (Profile, County, Model Version, Reference Window).
     - *Section B:* Itemised Earned Income Breakdown (Gross receipts, itemised expenses, stock accounting, net earnings).
     - *Section C:* Annual Reconciliation & Statutory Basis (12-month rule, annualised AGI, excluded fiduciary/assistance flows).
     - *Section D:* Contribution Calculation & Statutory Floor Rules (2.75% rate under Regulation 18(1), Regulation 18(2) KSh 300 floor vs Regulation 19 financial assistance).
     - *Section E:* Assessment & Evidence Status (Review flags, provisional gating badges).
     - *Section F:* Plain-Language Summary Statement.
   - **Collapsible Research Sliders:** Admin parameters and policy toggles are cleanly housed under a collapsed "Advanced Research Parameters (Prototype Sliders — Experimental)" section beneath the assessment form.

### Revenue Modeling & Informal Sector Participation

- **Demographic baseline:** Kenya has approximately 16.7 million eligible informal-sector workers (drawn from an estimated 12–14 million total households, with 12.2 million recorded in the 2019 KNBS Census).
- **Current revenue imbalance:** Formal-sector PAYE employees (~3.3 million contributors) contribute roughly KSh 73 billion annually against SHA's KSh 102 billion target, while informal compliance has lagged severely (early administrative data reported fewer than 200,000 paying informal members contributing ~KSh 780 million).
- **Beyond nominal premium tiers:** In May 2026, SHA stated that 92% of assessed informal households are assigned premiums of KSh 850 or less (45% between KSh 300–500 and 47% between KSh 501–850). However, compliance is dictated not merely by the sticker price, but by citizen trust in the fairness of the assessment and how contributions are structured.
- **AGI revenue projection (Uncalibrated Illustrative Scenario):** If modeled under an illustrative benchmark of 60% informal-worker compliance (drawing on regional community-based health financing hypotheses), an average monthly assessment of **KSh 520** would mathematically yield an indicative **~KSh 58 billion annually**. *Essential Caveat:* This figure is an unverified, illustrative simulation and NOT an actuarial revenue projection or an empirically validated yield. Actual collections depend on empirical income distributions, collection costs, digital payment friction, and formal SHA administrative policy.

---

## Policy Context (2025–2026)

This reform aligns with major policy, judicial, and statistical developments across Kenya's healthcare transition:

- **Lipa SHA Pole Pole (Live since July 2025):** SHA's installment payment mechanism, integrated with the Hustler Fund's insurance premium financing platform, enables informal-sector members to spread annual premiums over up to 24 months. The program requires the first four months' premium upfront, with the remaining 20 months paid in daily, weekly, or monthly installments via M-Pesa Ratiba or USSD. However, individuals with existing SHA arrears or Hustler Fund loans overdue past 45 days are disqualified. At v2.1's projected KSh 520 average monthly assessment, an upfront four-month deposit (~KSh 2,080) remains a potential barrier for ultra-low-income households unless paired with zero-deposit or subsidized entry tiers.
- **Ombudsman Payment-Records Order (July 2026):** On an application dated Nov 19, 2025, the Commission on Administrative Justice ordered SHA to release within 21 days disaggregated hospital reimbursement records (NHIF disbursements from 2018–2024 and SHA/SHIF payments from 2025 onward). While that ruling enforces provider payment transparency, this repository delivers **algorithmic transparency** for household means testing.
- **KIHBS 2025/26 Recalibration Opportunity:** The Kenya National Bureau of Statistics (KNBS) commenced a 12-month national fieldwork campaign for the 2025/26 Kenya Integrated Household Budget Survey in July 2025 across 24,480 households and 960 refugee camp households. Once published, this survey will provide an updated empirical dataset to retrain national means-testing models, eliminating dependence on outdated 2021 survey data.

---

## Where SHA Stands Now (December 2026)

- **Defense of Means-Testing Tool:** Following the joint "Error by Design" investigative report (Africa Uncensored, Lighthouse Reports, and The Guardian in May 2026), SHA defended its Means Testing Instrument, stating that it continues to refine assessment models as more administrative and household data becomes available.
- **Appeals & Administrative Recalibration:** SHA announced initiatives to strengthen dispute resolution and appeals, including clearer communication on premium determinations, multi-channel dispute lodgement (digital and assisted CHP channels), shortened review timelines, and administrative adjustments for verified discrepancies.
- **Reported Premium Distribution:** In May 2026, SHA stated that 92% of assessed informal households are assigned premiums of KSh 850 or less (with 45% assessed between KSh 300–500 and 47% between KSh 501–850).
- **Transparency Gap Remains:** As of December 2026, neither the empirical regression coefficients nor a revised algorithm codebase has been published, leaving the computational basis of household means testing opaque to the public.
- **Operational Status:** County remittance compliance remains a significant operational bottleneck, with SHA reporting in September 2026 that only nine counties meet monthly statutory remittance deadlines, while cumulative disbursements to healthcare providers have reached KSh 215 billion since scheme inception.

---

## Repository Structure

```
├── .github/workflows/
│   └── sha-mvp-ci.yml              # CI test + Vite build workflow
│
├── docs/                           # Policy, legal, audit & financial documentation
│   ├── institutional-handover/     # Governance, pilot, model & risk handover pack
│   ├── archive/SUPERSEDED_NOTICE.md
│   └── ... (governance, audit, evaluation & briefing docs)
│
├── sha-mvp/                        # Interactive web MVP (Vite + React / JavaScript)
│   ├── src/
│   │   ├── App.jsx                        # Guided/workspace shell & 4-stage assessment UI
│   │   ├── DemoCalculationReceipt.jsx     # Workspace calculation receipt & challenge view
│   │   ├── AppealPreparationTab.jsx       # Local challenge-statement preparation demo
│   │   ├── ContributionStatementTab.jsx   # Structured member contribution statement tab
│   │   ├── OfficerReviewTab.jsx           # Local officer-review simulation tab
│   │   ├── EvaluationLabTab.jsx           # Synthetic empirical comparison & metrics lab
│   │   ├── EvidenceReadinessTab.jsx       # Data dictionary & SHA request readiness
│   │   ├── PilotReadinessTab.jsx          # Pilot governance & stage-gate checklist
│   │   ├── ModelVersionsTab.jsx           # Original AGI v2.1 vs Declared-Income AGI view
│   │   ├── presentation/                  # 11-slide interactive briefing deck + Appendices A1/A2
│   │   │   ├── PresentationV3.jsx         # Main deck slides & Appendix A1/A2 workflows
│   │   │   ├── DeckShell.jsx              # 16:9 stage, keyboard & fullscreen controller
│   │   │   ├── DeckControls.jsx           # Top utility bar & footer slide navigation
│   │   │   ├── SlideOverview.jsx          # On-demand thumbnail slide sorter
│   │   │   ├── PresenterNotes.jsx         # Presenter speaking-notes drawer
│   │   │   ├── ContributionStatementDocument.jsx
│   │   │   ├── scenario-ledgers.js        # Relative-window synthetic demonstration ledgers
│   │   │   ├── receipt-view-model.js      # Snapshot-to-statement view adapter
│   │   │   ├── v3-statement-formatter.js  # 100-col monospaced statement formatter
│   │   │   └── recalculate-correction.js  # Immutable cloned-snapshot correction preview
│   │   └── lib/                           # 36 deterministic engine, ledger & governance modules
│   │       ├── statutory-citations.js     # Canonical LN 49/2024 citation constants
│   │       ├── privacy-preferences.js     # Prototype-only privacy preference normalization (unconnected)
│   │       ├── household-income.js        # Declared-income ledger, COGS & window gating
│   │       ├── flow-classification-guard.js # Fail-closed custodial & reimbursement provenance guard
│   │       ├── declaration-verification.js # Client-side SHA-256 change detector (`DEMO-<hex>`)
│   │       ├── AlgorithmSimulation.js     # Declared-income AGI v1.2 engine & baseline comparator
│   │       ├── AlgorithmSimulation.original-agi-v2.1.js # Preserved historical AGI v2.1 snapshot
│   │       ├── model-versioning.js        # Dual-version runner
│   │       ├── assessment-flow.js         # Assessment step rules & visibility guards
│   │       ├── review-workflow.js / appeal-workflow.js # Local review & draft helpers
│   │       ├── evaluation-*.js / pilot-*.js / data-*.js / sha-*.js # Governance & readiness libs
│   │       ├── Logger.js                  # Browser-session audit buffer
│   │       └── hash.js                    # Client-side SHA-256 hashing utility
│   ├── tests/                             # 26 Node test suites (`node --test tests/*.test.js`)
│   ├── index.html / app.html              # Research landing page & React deck entry
│   ├── vercel.json                        # Production security headers
│   └── package.json
│
├── .gitignore
└── README.md
```

---

## Legal Design Mapping (Not Legal Certification)

| Legal Instrument | Requirement | v2.1 Status |
|---|---|---|
| Constitution Art. 27(4) | Protection against sex, economic, and regional discrimination | Design objective: demographic and regional impact must be tested on validated outcome data |
| DPA 2019 §§26, 32, 35, 36, 39, 48 | Data-subject rights (§26), conditions & withdrawal of consent (§32), automated individual decision-making (§35), right to object to processing (§36), limitation to retention of personal data (§39), and conditions for transfer outside Kenya (§48) | Design mapping only: optional sharing choices are recorded locally without penalising contribution calculations; no live consent portal, backend request submission, enforced retention schedule, DPIA approval, or legal compliance certification exists in this browser prototype |
| AI Bill 2026 | Algorithmic impact assessment, bias testing, and explainability | Design mapping only: no legal certification or independent algorithmic impact assessment has been completed |
| Ombudsman Direction (Nov 2025) | Access to Information compliance (Africa Uncensored FOI) | ⚠️ Partly complied by SHA: Model formula and 43 variables disclosed; regression coefficients withheld |
| High Court (Mwita, June 2025) | Salaried deduction double taxation observation | ℹ️ Judicial observation only; petition struck out as premature; Ministry continues salaried deductions noting tax-deductibility under Tax Laws (Amendment) Act 2024 |
| High Court (Mwamuye, March 19, 2026) | 90-day structural interdict on constitutional violations in rollout | 📋 Complementary: Open-source reference addressing means-testing transparency alongside the Ministry's mandated corrective affidavit process |

---

## Key Documents

- **Executive Summary** — One-page overview for decision-makers ([docs/EXECUTIVE_SUMMARY_ONE_PAGER.docx](docs/EXECUTIVE_SUMMARY_ONE_PAGER.docx))
- **Algorithm Documentation** — Full technical specification with formulae ([docs/SHA_Algorithm_v2.1_Documentation.docx](docs/SHA_Algorithm_v2.1_Documentation.docx))
- **AI Bill 2026 Compliance** — Regulatory compliance framework ([docs/AI_BILL_2026_COMPLIANCE.docx](docs/AI_BILL_2026_COMPLIANCE.docx))
- **Legal Ethical Architectural Evaluation** — Constitutional and statutory compliance framework ([docs/LEGAL_ETHICAL_ARCHITECTURAL_EVALUATION.docx](docs/LEGAL_ETHICAL_ARCHITECTURAL_EVALUATION.docx))
- **Calculation Receipts** — Proposed citizen-facing explanation framework ([docs/SHAP_DEDUCTION_RECEIPTS.docx](docs/SHAP_DEDUCTION_RECEIPTS.docx))
- **Privacy Policy** — Draft data protection policy for proposed deployment; not a compliance certification ([docs/PRIVACY_POLICY.docx](docs/PRIVACY_POLICY.docx))

---

## Running the MVP

**🌍 [Try the Live Interactive Demo Here](https://sha-pmt-reform.vercel.app/)**

Or run it locally:
```bash
cd sha-mvp
npm install
npm run dev
```

### Testing & Verification

The automated test suite across 26 test files (`sha-mvp/tests/*.test.js`) covers calculation integrity, 12-month calendar boundaries, inventory accounting, flow-classification provenance guards, fail-closed duplicate/receipt blocking, descriptive livelihood classification, DPA 2019 choice neutrality, financial-assistance non-assessment boundaries, and statutory citation consistency:

```bash
cd sha-mvp
npm test
npm run build
```

- **Test Suite:** Run `npm test` (`node --test tests/*.test.js`) to verify all suites pass with zero failures.
- **Production Build:** `npm run build` generates the Vite production bundle.

---

## Prototype Status, Scope & Limitations

This repository contains an **independent academic/policy demonstration prototype**, not a live SHA service. Interpret all screens and outputs within these six explicit boundaries:

1. **No production SHA integration:** Not SHA's Regulation 21(6) / Fifth Schedule operational instrument; never issues official assessments, indigence approvals, or payment demands.
2. **No live registry connections:** KRA, NTSA, IPRS, Lands, banks, M-Pesa, and CHP referral systems are **not** connected. External verification status is `NOT_CONNECTED`.
3. **No authenticated officer backend:** Local officer-review controls and synthetic demonstration flags (`mode: "DEMONSTRATION_ONLY"`) run client-side for demonstration only and cannot produce authoritative SHA determinations.
4. **No persistent database:** Assessment state, declaration change fingerprints (`DEMO-<SHA-256>`), review queues, and audit logs live strictly in browser memory and reset on reload.
5. **No real payment collection:** No M-Pesa STK push or contribution collection is executed; transaction codes only appear if a mock demonstration payment step is explicitly triggered.
6. **No legal or DPIA certification:** Statutory and Data Protection Act 2019 references describe policy/design mapping, not legal advice or completed regulatory/DPIA compliance certification.

Additional technical boundaries:
- **Illustrative baseline comparator:** the existing-system comparator is a hand-authored PMT-style approximation, not a reconstruction of SHA's disclosed 43-variable regression.
- **Proposed calculation:** the AGI implementation is a deterministic JavaScript rules engine using fixed rules and statutory-reference constants (not trained ML or Fairlearn).
- **Discrepancy records (no fraud scoring):** automated numeric fraud-risk scores and proxy sector classifications (`Salaried Employment` from assets/balances) have been removed. Unresolved overlaps, inventory gaps, and high-cost claims produce explicit discrepancy or manual-review states rather than fraud accusations.
- **Calculation explanation:** statements render exact rule-engine arithmetic from annualised net income to authoritative annual contribution and equivalent monthly figure (not SHAP/Shapley values).
- **Assessment challenge:** local draft downloads do not file appeals with SHA; members must use official SHA channels (`*147#` or `afyayangu.go.ke`).
- **Test data only:** do not enter real citizen identifiers, account numbers, mobile numbers, or sensitive personal/health information.

The repository's legal and policy tables describe **design intentions and questions for review**, not a legal opinion, certification, or confirmation that the prototype satisfies statutory requirements.

## Discrepancy Review & Evidence Boundaries

Rather than computing unvalidated numeric fraud scores from proxy assets, balances, or demographics, the declared-income engine records explicit **arithmetic discrepancies and evidence review states** whenever declared items cannot yet be reconciled:
- **Unverified overlap claims** (`includedInSourceId`) block final classification (`PENDING_HUMAN_REVIEW`, `appliedOverlapAmountKsh = 0`) instead of subtracting unverified deductions or labelling households fraudulent.
- **Incomplete or invalid inventory balances** (`COGS = Opening + Purchases - Closing`) block automatic net-income calculation until resolved.
- **Unverified custodial or reimbursement claims** (`flow-classification-guard.js`) and high-cost claims without reviewed evidence trigger `BLOCKED_MANUAL_REVIEW` rather than trusting self-asserted boolean flags or arbitrary `costEvidenceRef` text.
- **External CHP referrals & registry checks** are not implemented (`EXTERNAL_REFERRAL_NOT_CONNECTED`); any optional assistance request (`MEMBER_ASSISTANCE_REQUESTED`) renders strictly as an illustrative pathway notice.

---

## Provider Payments

This reform addresses the **contribution** side of the SHA equation (how non-salaried household income is declared, reconciled, and mapped to Regulation 18 contribution rules). Hospital **reimbursement** claims are outside the scope of this prototype.

---

## International Context & Architecture Boundaries

SHA's public commentary has referenced international welfare targeting instruments such as Colombia's **Sisbén IV** (administrative data integration with periodic recalibration) and Indonesia's **DTKS** (registry data paired with community verification).

Within this prototype, earlier conceptual ideas around multi-database proxy fallbacks (`kraPinType` confidence weighting, physical-asset fallback scoring, and the `Digital Ghost` mandatory CHP referral trigger) were **removed from active assessment logic** because inferring livelihoods or referral obligations from bank balances, vehicles, KRA PIN types, or absence of digital footprints penalised cash-based households without validated empirical evidence.

### Target System Architecture (Conceptual — Not Built in Prototype)

> **Note:** The diagram below illustrates how a declared-income workflow could sit alongside future authenticated integrations if built by SHA. **None** of the USSD, KRA/NTSA/MNO APIs, server-side officer authentication, persistent audit ledger, or CHP referral transport exist in this browser prototype; see [Prototype Status, Scope & Limitations](#prototype-status-scope--limitations) above.

```mermaid
flowchart TD
    Citizen([Citizen / Household Declaration]) --> App(Local Prototype Interface\nApp.jsx & PresentationV3.jsx)
    App --> Ledger[Household Income Ledger & Guards\nhousehold-income.js & flow-classification-guard.js]
    Ledger --> AGI[Declared-Income AGI v1.2 Engine\nAlgorithmSimulation.js]

    subgraph Conceptual External Layer — NOT CONNECTED
        AGI -. Not Connected .-> Registries[(KRA / NTSA / MNO APIs\nNot Connected)]
        AGI -. Not Connected .-> AuthOfficer[Authenticated Officer Backend\nNot Built]
        AGI -. Not Connected .-> CHP[Optional Assistance Pathway\nNo Referral Transmitted]
    end

    AGI -- Unresolved Overlaps / Inventory / Flows --> Blocked[Fail-Closed Review State\nNo Final Payable Amount]
    AGI -- Resolved 12-Month Net Income --> Calc[Authoritative Annual Contribution\nReg 18: 2.75% / KSh 3,600 Floor]
    Calc --> Statement[Itemised Arithmetic Statement\nReg 19 Financial Assistance: NOT_ASSESSED]
```

---

## Model Evaluation and Governance

Phase 3 introduces an isolated model evaluation and governance framework to establish how alternative means-testing assessment methods should be tested against independent evidence.

### 1. Why a Model Output Cannot Be Its Own Ground Truth
In scientific evaluation, a model cannot be tested against its own predictions. Evaluating an AGI rules engine or a PMT-style regression requires an independent reference outcome—such as consumption expenditure or poverty status measured by an independent statistical authority (e.g. KNBS)—not the candidate model's internal score, proposed tier, or classification flags.

### 2. Why a Difference in Contribution Amounts Does Not Prove Accuracy
If Model A calculates KSh 300/month while Model B calculates KSh 700/month for the same household, that numerical difference demonstrates that the models disagree; it does **not** establish which model is correct. Determining whether either assessment reflects true household capacity requires comparison against independently verified benchmark data.

### 3. Predictive Accuracy and Contribution Affordability Are Separate Questions
- **Predictive Accuracy:** How closely the assessment method measures a household's actual economic welfare or disposable capacity relative to independent ground truth (measured via Mean Absolute Error, Root Mean Squared Error, sensitivity, specificity, and classification error rates).
- **Contribution Affordability:** Whether the resulting statutory premium places an undue financial burden on a household relative to its available resources (measured via contribution-to-disposable-income burden ratios).
An assessment tool could predict consumption with statistical precision yet generate a tariff that is unaffordable for an informal household managing volatile cash flows. These two dimensions must be evaluated through separate metrics.

### 4. Current AGI Models Are Research Hypotheses
The two candidate engines in this repository:
- **Original Asset- and Liquidity-Aware AGI v2.1** (`src/lib/AlgorithmSimulation.original-agi-v2.1.js`)
- **Declared-Income AGI v1.2 (Hardened)** (`src/lib/household-income.js` & `src/lib/AlgorithmSimulation.js`)
are structured policy and software prototypes. They represent competing research hypotheses about how to assess informal-sector means fairly. They have not undergone national empirical validation and are not official SHA determinations.

### 5. The Illustrative PMT Comparator Is NOT SHA's Deployed Model
The baseline comparator in `src/lib/AlgorithmSimulation.js` is a simplified, illustrative 2-variable proxy regression constructed for demonstration. It is **not** a reconstruction of SHA's proprietary 43-variable regression model, and it does not contain SHA's actual empirical coefficients, categorical transformations, or calibration offsets. It cannot be used to benchmark or criticize the performance of SHA's live system.

### 6. Official SHA Baseline Parameters and KNBS Microdata Are Required
Comparative empirical evaluation of means-testing reform is strictly **BLOCKED** until two external dependencies are formally provided:
1. **Official SHA Model Disclosure:** Full regression coefficients, dummy encodings, regional intercepts, and statutory lookup tables under Section 27 and Regulations 18, 19, and 21(6). *(Note: Under the Social Health Insurance Regulations, 2024, Regulation 21(6) designates the Fifth Schedule, titled 'Means Testing', as the statutory formula; however, the complete operational model, variable encodings, and implementation parameters remain undisclosed by SHA; Regulation 62 is titled 'Zones').*
2. **Approved Survey Microdata:** Lawfully accessible, anonymised national household budget microdata (e.g. KNBS KIHBS) with verified sampling weights, cluster identifiers, and strata.

### 7. What Can and Cannot Be Concluded from Synthetic Demonstrations
- **What synthetic demonstrations can establish:** Software correctness, edge-case resilience, user-flow usability, input validation integrity, and calculation reproducibility across simulated scenarios.
- **What synthetic demonstrations CANNOT establish:** National accuracy, poverty targeting efficiency, demographic fairness, fiscal neutrality, or compliance with Article 27 of the Constitution. All synthetic evaluation runs are marked `DEMO_ONLY`.

---

## Author

**Peter M. Kaulani**  
pmkaulani@gmail.com

---

*This project addresses the algorithmic transparency and equity challenges highlighted in ongoing national healthcare debates, complementing the High Court's March 19, 2026 structural interdict (Justice Mwamuye), the Ombudsman's access-to-information rulings, and wider constitutional litigation regarding SHA and DHA statutory functions (such as the Awino petition transferred to Milimani in June 2026).*
