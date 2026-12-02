# Declaration verification and reconciliation workflow

**Purpose:** close the self-declaration gaming vulnerability by making a declaration an evidenced, versioned input that is reconciled before it can be used for a contribution calculation.

**Scope:** product and technical design for the SHA informal-sector household assessment research prototype. This document is not a statement of current SHA production capability or policy, and it is not legal advice.

---

## 1. What this feature changes

The prototype previously collected household, income and asset details and proceeded to calculation after the declaration review. The new flow inserts a verification and reconciliation stage between the income/cash-flow forms and the final declaration confirmation.

The governing product rule is:

> A self-declaration is a claim to be checked, not a verified fact. A database match is evidence about a specific fact, not proof of household income or contribution capacity.

This is not a fraud-scoring feature. A mismatch may be a timing issue, stale government record, jointly held asset, pass-through transaction, loan, remittance, business closure, seasonal income pattern, data-entry error, or deliberate omission. The system should distinguish these cases rather than treat every variance as fraud.

### Included in the current prototype branch

- Notice acknowledgement recorded as a demonstration step.
- Versioned declaration snapshot and a fingerprint that detects edits to the covered fields.
- Simulated identity-register match using a demo token, not a real ID number or biometric.
- Simulated transaction-summary variance of KSh 180,000 against reported annual gross receipts.
- A reconciliation form that classifies the variance into chama/group funds, loan disbursements and family remittances, with an evidence reference for each non-zero item.
- Simulated NTSA vehicle record that may not match the declaration.
- Member explanation and supporting-evidence reference for the vehicle record.
- Reviewer actions to accept an explanation or request more information.
- A local event history showing declaration submission, checks, member responses and reviewer decisions.
- A calculation gate that remains closed while a declaration version is stale or any required discrepancy is unresolved.
- The later citizen complaint record carries the declaration version, fingerprint and source-check statuses.

### Explicitly not included

- No live National Registration Bureau, SHA, KRA, NTSA, Business Registration Service, Land Registry, Social Protection, bank or mobile-money integration.
- No live ID validation, biometric matching or household relationship lookup.
- No document upload, OCR, e-signature or remote evidence validation. The current form records evidence references only.
- No secure server-side record store, access control, cryptographic signature, tamper-proof audit store or production complaint submission.
- No automated premium adjustment from an external data match.
- No fraud label or fraud score.

The current fingerprint is a non-cryptographic browser change detector; the event list is local session state. Neither is a production security/audit control.

---

## 2. Target end-to-end workflow

1. **Give a data-use notice.** Tell the household which categories may be checked, for what purpose, from which institution, for what period, who can access the result, how a mismatch is handled, and how to challenge an error. Record acknowledgement separately from the legal basis for processing.
2. **Capture the declaration.** Capture each income source, period, gross receipts, inventory, costs, other cash flows, household members and relevant asset/property claims. Keep loans, remittances, refunds, transfers and pooled group money distinct from earned income.
3. **Submit a declaration version.** Preserve the submitted values and the evidence list. Assign a version number, timestamp and cryptographic digest on the production server. Do not overwrite the prior version.
4. **Verify identity and household links.** Verify the person, then separately verify each household member/relationship using an authorised authoritative source where legally and technically available. Do not treat identity verification as income verification.
5. **Run purpose-specific corroboration checks.** Query only authorised sources and only the fields needed for an identified check. Record the source institution, record identifier, query time, effective date, period covered, match quality and limitations.
6. **Compare like with like.** Align reporting periods, household member identity, ownership dates and cash-flow categories. Detect own-account transfers, reversals, refunds, group collections, loan proceeds and duplicated transaction records before interpreting inflows as sales.
7. **Create a discrepancy item.** Show the household exactly what was declared, what source record appears to say, the difference, the source/date/window and why the difference matters. A discrepancy should not be described as fraud.
8. **Invite explanation and evidence.** The household can confirm the source record, explain it, dispute it, provide a document or seek an offline/assisted review. Do not require a smartphone or formal bookkeeping as a condition of access.
9. **Human reconciliation.** A trained officer records a reasoned outcome: accept declaration, accept correction, request more evidence, refer for field verification, or mark the source unavailable/stale/contested. The original declaration remains visible.
10. **Calculate from an approved version.** The calculator receives only the exact declaration version and only those resolved inputs allowed by the approved policy. Every applied adjustment identifies the evidence and reviewer decision. Unresolved cases follow an explicit policy route rather than silently defaulting to a higher income.
11. **Issue an itemised statement.** Show declared amount, corroborating source (where used), accepted correction, excluded transfers, unresolved items and calculation treatment.
12. **Appeal/correction.** The appeal points back to the exact declaration version, evidence item, verification result, statement line and reviewer decision. A successful appeal creates a new version and a revised calculation snapshot; it does not erase the original.

---

## 3. Evidence model and source-of-truth rules

Use a field-level evidence record rather than one household-wide "verified" flag. A suggested production evidence record:

- `evidenceId`, `householdCaseId`, `declarationVersion`
- `fieldPath` and `claimType` (identity, household member, gross sales, cost, rent, vehicle, land, etc.)
- `declaredValue`, `corroboratedValue`, `normalizedValue` (only if a reviewer accepts a change)
- `sourceInstitution`, `sourceDataset`, `sourceRecordReference`
- `sourceEffectiveDate`, `queryTimestamp`, `periodStart`, `periodEnd`
- `matchMethod`, `matchQuality`, `dataFreshness`
- `memberExplanation`, `evidenceReference`, `reviewerFinding`, `reviewerDecision`
- `reasonCode`, `decidedBy`, `decidedAt`, `supersedesEvidenceId`

Suggested evidence states:

| State | Meaning | Permitted treatment |
|---|---|---|
| Member declared | Only the member's declaration is available | Show as declared; no claim of independent verification |
| Corroborated | A trusted source supports the particular field and period | May be used subject to approved policy |
| Partially corroborated | Some aspects match, but period/ownership/member linkage is incomplete | Keep limitations visible; review if material |
| Reconciliation required | Sources disagree or records need interpretation | Ask member; hold the affected field if policy requires |
| Member explanation received | The member has responded; no reviewer decision yet | Keep pending |
| Accepted after review | Reviewer records why the evidence resolves the issue | Use only the accepted value and record its provenance |
| Contested / source disputed | Member disputes the accuracy or linkage of the external record | Manual/source-owner correction route |
| Source unavailable | No lawful or technically reliable response | Do not treat missing data as zero or evidence of concealment |
| Stale record | Source record is older than the relevant assessment period | Request current evidence or assess as unresolved |
| Superseded | A correction/new declaration has replaced this version | Retain as historical record; never overwrite |

A single data source should only prove what it is designed to record. Conflicting sources need reconciliation, not automatic hierarchy.

---

## 4. Kenyan source verification matrix

The table describes potential corroboration roles. It does not confirm that an API, data-sharing agreement or SHA permission currently exists for any source. SHA Legal, the DPO, the relevant data controller and the system owner must confirm lawful basis, fields, technical access and operating procedures before integration.

| Source | What it may corroborate | What it cannot establish on its own | Proposed use |
|---|---|---|---|
| National Registration Bureau / identity service | Whether an identity number and core identity attributes correspond to a real registered person; where authorised, member identity linkage | Income, ownership, household support obligations or ability to pay | Identity match only; use an opaque internal person key after the match. Verify each adult/member through an approved method. |
| Civil registration / relevant family records | Particular registered births, deaths or legally recorded relationships, subject to availability and access | Actual co-residence, financial dependency or who shares household resources | Support household-member review; never assume household composition from a single relationship record. |
| KRA | Filed tax returns, declared taxable income, PIN/registration status or other specifically authorised tax facts | Complete informal-sector cash income; absence of a filing is not zero income | Corroborate tax-declared amounts for a matching period. Apply tax confidentiality and purpose limitations. |
| NTSA | Vehicle registration and recorded ownership/transfer information as at a source date | Current physical possession, vehicle condition, net earnings, commercial use, financing balance or household liquidity | Flag ownership/date mismatch; request sale, transfer, lease, joint ownership or use explanation. Do not convert ownership directly into income. |
| Business Registration Service | Registered legal entity, business name, directorship/ownership association where available | Whether an unregistered informal business exists, its turnover, profit or current activity | Corroborate the existence or formal link to a registered entity. Absence from BRS must not be treated as no livelihood. |
| Land Registry / authorised land information service | Registered title/ownership, parcel and registration events where accessible | Productive use, crop yield, current market value, rental receipts, beneficial ownership in every case, or ability to convert land to cash | Check declared ownership and recorded transactions. Treat the asset as context; require separate income evidence for rent/farming. |
| Social protection / beneficiary records | Recorded participation or eligibility in a named support programme | General income, fraud, or a complete measure of vulnerability | Use narrowly to corroborate a specific programme status where lawful; do not count assistance as earned income by default. |
| Bank / mobile-money provider records | Timestamped transaction events, account holder / merchant account links, reversals, settlement descriptions and balances, depending on source and access | Earned income without classification; all household financial activity if only one account is queried | Use member-provided statements in the prototype. Production access requires specific lawful authority, provider agreement, minimised fields and reconciliation rules. |
| Employer / payroll / pension source | Salary, pension or formal payment amounts over an identified period | Other household income or informal earnings | Corroborate the relevant formal-income line only. |
| County, cooperative, buyer or agricultural records | Sales to a named buyer, cooperative deliveries, subsidies or production-linked payments where records exist | All farm output, subsistence production, informal sales or net profit | Corroborate a specific transaction/season. Align harvest, payment and assessment periods. |
| Community field verification | Context on business activity, occupancy, seasonal work or record disputes, when properly documented | Conclusive proof of income or permission to disregard official evidence | Use as supplementary, reasoned evidence with conflict-of-interest and bias controls. |

**Important distinction:** an ID match answers "is this the correct person?"; NTSA answers a limited vehicle-registration question; a KRA filing answers what was filed; a bank/M-PESA credit answers that money entered an account. None automatically answers "what was the household's net earned income for this assessment period?"

---

## 5. Income-specific anti-gaming and reconciliation rules

### Small trade / retail / market business

Capture gross sales/receipts, the observation period, stock purchases, opening stock, closing stock and each other operating cost separately. Reconcile the accounting identity:

`Cost of goods sold = opening stock + stock purchases − closing stock`

`Net earned income = gross receipts − cost of goods sold − eligible operating costs`

Controls:
- Require a common, explicit observation window; do not compare a 3-month declaration to a 12-month record without normalising and explaining seasonality.
- Identify duplicate sales entries, cash withdrawals, internal transfers and merchant settlements.
- Request supplier receipts, stock books, sales books, till summaries or buyer/supplier confirmations where available.
- Flag mathematically impossible or internally inconsistent values for clarification. Do not assume that a missing receipt means an expense is fabricated.
- Do not adopt a single national expense percentage without evidence and policy approval.

### Mobile money and bank inflows

Do not equate total credits with revenue. Classify:
- earned sales / wages / rent;
- internal transfers between a person's own accounts;
- loans and overdraft disbursements;
- family remittances and gifts;
- chama / merry-go-round collections and payouts;
- reimbursements, refunds and reversed transactions;
- savings withdrawals and asset-sale proceeds;
- payments collected on behalf of another person or group.

Match sender/receiver pairs and reversal references where available. The classification must be evidenced or explained; unresolved items remain visible and are not silently treated as sales.

### Rental income

Confirm ownership share, tenancy period, rent actually received, vacancies, arrears, agent fees and eligible maintenance treatment under SHA policy. Title ownership does not prove rent was received. Jointly owned property does not automatically mean the entire rent belongs to one household.

### Vehicles

Check owner identity and ownership effective dates. Ask whether the vehicle was sold, transferred, financed, leased, jointly owned, non-operational, used privately or used for commercial activity. If commercial, collect actual revenue and operating costs rather than inferring a fixed income from vehicle ownership.

### Land and agriculture

Distinguish parcel ownership from actual productive activity. For farming, use seasonal production, household consumption, input costs, buyer/cooperative receipts and actual sale proceeds. Land acreage alone must not be converted to an assumed monthly income without a validated, policy-approved method.

### Chama, loans, remittances and fiduciary flows

Capture them separately. A group treasurer may receive large gross transfers that are not their personal income. Where possible, match deposits and payouts, retain a ledger reference and record the amount personally retained. Loan principal is not earned income; repayments and finance charges require separate policy treatment.

---

## 6. Discrepancy rules and anti-gaming controls

1. **Compare same person, same asset/account and same period.** A mismatch caused by stale data, wrong identity linkage or a time-window difference must be detected before a case is escalated.
2. **Use source-specific thresholds.** Do not hard-code a universal 10%, 20% or KSh threshold across income types. Establish tolerances using pilot data, source reliability, seasonality and the consequence of a false flag.
3. **Flag for explanation, not punishment.** A variance creates a question. It does not automatically increase a contribution, reduce eligibility, or label someone fraudulent.
4. **Keep an immutable declaration history.** A correction is a new version with a reason and evidence; the previous declaration and previous calculation remain retrievable.
5. **Re-open review when evidence changes.** Editing a submitted explanation clears the earlier reviewer decision and requires resubmission.
6. **Make source failure explicit.** Timeout, denied access, no hit, stale result and no data available are different outcomes. None means zero income.
7. **Prevent double counting.** Link transfers to their source/destination, identify reversals and mark pass-through/group money. Do not count the same sale in a cashbook, till statement and bank settlement three times.
8. **Control staff gaming.** Enforce role-based access, maker-checker separation, reason codes for adjustments, review of outlier rates by officer/office, and searchable audit events.
9. **Keep the calculation deterministic and reproducible.** Save the exact model version, parameters, evidence decisions, effective declaration version and input snapshot used for each result.
10. **Do not permit silent overwrites.** Neither a member nor an officer should edit a value that has already been used in a calculation without creating a new version and recording the recalculation.

---

## 7. Appeals and correction design

A correction or appeal should contain:
- assessment and statement reference;
- declaration version and digest;
- disputed field and the exact value displayed;
- proposed corrected value or request for source correction;
- reason category (wrong person, wrong period, stale ownership, duplicate transfer, loan/remittance/chama, incorrect expense, household relationship, other);
- member explanation and evidence reference;
- source record reference/date and the SHA field that used it;
- assigned reviewer, actions, findings, reason code and decision date;
- outcome: accepted, partially accepted, not accepted with reasons, more information, referred to source agency, or pending;
- corrected declaration version and recalculation result if accepted.

**Separation of duties:** the person who entered the original assessment should not be the sole decision-maker on a contested adjustment. High-impact changes should require a second authorised approval.

**Appeal protection:** a member should be able to dispute identity linkage or an incorrect government record without being presumed dishonest. Provide offline/assisted routes and accessible instructions for members who cannot obtain digital statements.

The prototype now links its local complaint record to the declaration version/fingerprint and verification statuses. A production implementation must persist the full evidence and decision record in a secure backend.

---

## 8. Proposed production architecture

```text
Member / assisted officer interface
            |
            v
Declaration service ---- Version store / original snapshot
            |
            v
Verification orchestration service
    |          |           |           |
    v          v           v           v
 Identity    KRA/BRS     NTSA/Land   Financial-data
 adapter     adapters    adapters    adapter
    |          |           |           |
    +----------- source result / provenance ----------+
                                                       |
                                                       v
                                        Matching + period alignment
                                                       |
                                                       v
                                        Discrepancy / case workflow
                                                       |
                         +-----------------------------+----------------+
                         |                                              |
                         v                                              v
                 Member response                              Officer review
                         |                                              |
                         +------------------+---------------------------+
                                            |
                                            v
                               Approved evidence decision
                                            |
                                            v
                                Calculation snapshot gate
                                            |
                                            v
                               Versioned assessment engine
                                            |
                                            v
                               Itemised statement + appeal
```

### Service boundaries

- **Declaration API:** validates data types and periods, versions submitted values, rejects direct overwrites.
- **Identity service:** accepts minimal matching identifiers, returns match outcome and opaque person key; does not expose unnecessary biographical data to the calculation engine.
- **Connector/adapters:** one connector per source with source-specific permissions, schemas, effective dates, retries and provenance.
- **Reconciliation engine:** compares like-for-like facts and emits explainable discrepancy records, not fraud verdicts.
- **Case workflow:** manages member response, document/evidence reference, reviewer assignment, service-level clock and decision.
- **Calculation gate:** accepts only the exact approved declaration version; requires policy-defined treatment of unresolved fields.
- **Assessment engine:** preserves the model version/parameter snapshot and produces a reproducible result.
- **Appeals service:** opens a new correction version and links it to the source claim, original statement and review event.
- **Audit/monitoring:** append-only protected event store, access logs and aggregate process metrics.

### Production security controls

- Server-side identity and authorisation; role-based and attribute-based access controls.
- Strong encryption in transit and at rest; key management separate from application code.
- Tokenise internal member references; avoid storing national ID or account numbers in ordinary application logs.
- Minimise attributes fetched and retain only what is needed for the approved purpose/retention schedule.
- Purpose-bound source credentials and service accounts; no direct browser-to-government-system calls.
- Maker-checker review for manual adjustments; monitor privileged access and unusual query volumes.
- Security testing, incident response, backup/restore tests, and vendor/source-agency access reviews.
- Data Protection Impact Assessment (DPIA) and documented data-sharing/processing agreements before new integrations.
- Production cryptographic signatures/digests and server-side append-only audit storage. A browser-side hash is insufficient.

---

## 9. Legal and governance checkpoints before production access

The Social Health Insurance (General) Regulations, 2024 place the 2.75% annual contribution and KSh 300 monthly minimum for households not deriving income from salaried employment in Regulation 17(1) and (2). Regulation 18 concerns households in need of financial assistance, while Regulation 21 governs means testing. Regulation 65 concerns use of relevant existing government databases and Regulation 68 sets out registered persons' personal-data rights. These provisions should be read together with the Constitution of Kenya and the Data Protection Act, 2019. Regulation 65 should not be treated as a blanket permission for unrestricted access to every agency database or every field.

Before a connector is approved, SHA should document:
1. the specific statutory function and lawful basis for the processing;
2. whether the data controller/processor roles are correctly assigned;
3. the necessity and proportionality of each requested data field;
4. the data-sharing agreement and permitted purpose with the source institution;
5. the member notice and any required authorisation/consent mechanism;
6. DPIA, security controls, retention and deletion schedule;
7. how a member can access, correct or contest the source data;
8. whether automated processing materially affects a person and what human review is required;
9. cross-border hosting, subprocessors and incident notification arrangements if relevant;
10. independent testing and approval before an operational rollout.

Consent should not be used as a shortcut to avoid determining the correct lawful basis. SHA Legal and the DPO must approve each source and processing purpose.

---

## 10. Delivery plan

### Stage A — Finish and test the prototype (current scope)

- Demonstrate version submission, simulated identity check, synthetic transaction and NTSA mismatch, member explanation, reviewer acceptance, audit history, and blocked calculation until the gate passes.
- Demonstrate editing the household/income form after submission; the fingerprint changes and the previous check becomes stale.
- Demonstrate that a profile-only estimate without source-level gross receipts cannot be compared to simulated transaction inflows; the member must add a ledger or explicitly declare zero.
- Demonstrate editing a previously submitted explanation; the previous reviewer decision is cleared.
- Verify a complaint links back to the declaration version and evidence status.
- Use only synthetic examples; do not enter actual member IDs, names, phone numbers, bank/M-PESA statements or SHA member records.

### Stage B — User-department workflow validation

With SHA user department, agree:
- what the "household" means for this assessment and how household members are linked;
- which declarations and supporting evidence are mandatory, optional or acceptable alternatives;
- which discrepancies are material and which should be informational only;
- what happens when an official source is stale, incorrect, unavailable or disputed;
- which fields can affect the contribution calculation and what policy authorises that treatment;
- reviewer roles, escalation, service standards and appeal separation;
- member notice wording and assisted/offline channels.

Output: approved process map, source-to-field matrix, reason-code catalogue, reviewer SOP and acceptance criteria.

### Stage C — Source feasibility and governance

For each candidate source, perform a legal/technical discovery with the data owner:
- confirm an accessible endpoint or approved batch process;
- confirm match keys, data dictionary, fields, effective dates and update frequency;
- confirm costs, uptime, response time, audit requirements and permitted re-use;
- complete DPIA and data-sharing terms;
- build one adapter only after approval.

Start with identity and one source with clear, limited evidentiary value. Do not start with unrestricted bank or mobile-money access.

### Stage D — Controlled pilot

Use approved, lawfully obtained and suitably protected records. Keep the existing assessment method as a comparison arm where SHA approves. Independently adjudicate a sample of mismatches to estimate false-positive and false-negative rates. Do not use synthetic data to make accuracy claims.

### Stage E — Evaluation and scale decision

Scale only after SHA can demonstrate:
- improved declaration accuracy against independently reviewed reference data;
- manageable false-positive and manual-review workload;
- no systematic disadvantage to cash-based, seasonal, rural, low-literacy or unregistered-business households;
- timely correction/appeal outcomes;
- compliant, secure and reliable data exchange;
- reproducible calculation and audit records.

---

## 11. Pilot acceptance measures

Track the following by county, rural/urban, income source type, gender of household head, disability/vulnerability group where lawfully and ethically appropriate, and assisted/digital channel:

- identity match success, duplicate/ambiguous identity rate and manual-resolution rate;
- percentage of declarations corroborated, partially corroborated, unresolved, stale or unavailable by source;
- discrepancy rate by field and source;
- percentage of discrepancies accepted as explained, corrected, upheld, or still unresolved;
- false-positive rate from independent case adjudication;
- confirmed under/over-declaration rate, defined only after a defensible independent reference standard exists;
- amount of declared income changed after reconciliation and reason category;
- time to first query, member response, reviewer decision and appeal closure;
- appeal rate, uphold/partial-uphold rate and correction rate;
- member comprehension, completion time and satisfaction;
- staff workload, cost per reconciled case and connector uptime;
- unequal flagging or adverse outcomes across subgroups.

Do not set target thresholds before a baseline is measured. Report error bars and sample sizes; do not claim the verification process improves model accuracy just because it increases declared income.

---

## 12. Questions requiring SHA user-department decisions

1. Who is the legally defined household for this assessment: declared co-residence, dependants, financial sharing, or another rule?
2. Which person(s) must have verified identity, and what is the approved relationship-linking method for dependants?
3. What is the approved reference period for each income type and how should seasonal activities be annualised?
4. Which cash-flow categories are excluded from earned income by rule, and how should mixed personal/business accounts be handled?
5. Which costs are allowable, what evidence is reasonable for informal workers, and who approves exceptions?
6. How should joint ownership, financed assets, non-operational vehicles, vacant rentals and land held for subsistence be represented?
7. Which exact fields may be requested from NRB, KRA, NTSA, BRS, Lands, social protection and financial providers, and under what authority?
8. Which unresolved discrepancies may proceed to a provisional assessment, and which must block calculation?
9. Who makes first-line review decisions, who hears appeals, and what service standard applies?
10. What is the approved source correction path when the government database itself is wrong?

---

## 13. Definition of done for this prototype feature

- A declaration cannot reach calculation until it has been submitted as a version.
- Any covered form edit changes its fingerprint; previous checks cannot be reused.
- The identity and household-linkage result is visibly labelled synthetic.
- Transaction inflows remain separate from earned income until classified.
- Every non-zero classification in the demo requires an evidence reference and a member explanation.
- An asset record mismatch requires an explanation/evidence reference and reviewer decision; it is not treated as income by itself.
- Editing a submitted explanation reopens review.
- "Request more information" leaves the calculation gate closed.
- An unresolved discrepancy does not cause an automatic premium increase or fraud label.
- The complaint record points to the declaration version/fingerprint and check statuses.
- The screen clearly says no external system is connected and local event history is not a production audit log.
- Original AGI v2.1 and the existing contribution calculation engines are unchanged.



---

## 14. Primary legal and governance references

Use the versions in force at the time SHA implements the workflow and have SHA Legal/DPO validate the precise application:

- [Social Health Insurance (General) Regulations, 2024 — Ministry of Health official copy](https://health.go.ke/sites/default/files/2024-11/Social%20Health%20Insurance%20%28General%29%20Regulations%2C%202024_0.pdf). Regulation 65 refers to the Authority using relevant existing government databases; Regulation 68 sets out registered persons' rights relating to personal data, including information and access/correction rights. These provisions should not be read as a blanket authorisation for every data field, purpose or agency interface.
- [Data Protection Act, 2019 — Kenya Law](https://kenyalaw.org/akn/ke/act/2019/24/). Sections 29 and 30 address information to data subjects and lawful processing; section 31 addresses DPIAs where processing is likely to create high risk; section 41 addresses data protection by design/default.
- [ODPC Guidance Note for the Public Sector (2025)](https://www.odpc.go.ke/wp-content/uploads/2025/11/ODPC-%E2%80%93-Guidance-Note-FOR-PUBLIC-SECTOR.pdf). Use this as current operational guidance for public-sector data sharing, defined purposes, safeguards, access controls and controller/processor responsibilities.
- [ODPC draft Public Sector Data Sharing Code](https://www.odpc.go.ke/wp-content/uploads/2024/12/24-06-2024-Guidance-Note-Data-Sharing-Code-Draft-8.pdf). This is a draft consultation document and should not be represented as binding law.

Do not represent the prototype's checkbox as legal consent to every data query. Section 30 of the Data Protection Act recognises different lawful bases; the controller must identify and document the basis that actually applies to each processing purpose.
