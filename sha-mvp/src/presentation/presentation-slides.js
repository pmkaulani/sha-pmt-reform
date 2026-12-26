/**
 * Presentation Deck Slide Metadata (12 Main Slides + Appendices A1 and A2)
 *
 * Module-level constants shared between PresentationV3, DeckShell,
 * SlideOverview, and PresenterNotes. Presenter speaking notes stay in
 * PresenterNotes only and are never rendered on the projected stage.
 */

export const MAIN_SLIDES = Object.freeze([
  {
    id: "intro",
    number: "01",
    shortTitle: "Opening",
    title: "Opening",
    chapter: "Context",
    motif: "cover",
    theme: "light",
    note: "State the prototype's research purpose cleanly: testing an explicit cash-flow and declared-income methodology for non-salaried households in Kenya. Emphasise upfront that all figures are synthetic and no SHA, KRA, NTSA, bank, or M-Pesa service is connected."
  },
  {
    id: "question",
    number: "02",
    shortTitle: "Assessment question",
    title: "The assessment question",
    chapter: "Context",
    motif: "narrative",
    theme: "light",
    note: "Do not introduce the contribution figures yet. Explain the presentation problem: a household should be able to see what information was recorded, how every item was treated, how the assessment was reached, and how errors can be reviewed or corrected. Emphasise that the proposed output is an itemised, understandable statement rather than an unexplained final figure."
  },
  {
    id: "scenario",
    number: "03",
    shortTitle: "Choose household",
    title: "Choose a household",
    chapter: "Household",
    motif: "cases",
    theme: "light",
    note: "Choose a synthetic household from the three grouped lists. Explain the difference between declared-earnings examples, reference cases and profile-only examples. Profile-only examples do not fabricate gross receipts or itemised costs. The selected profile can be inspected and edited before any calculation."
  },
  {
    id: "household",
    number: "04",
    shortTitle: "Household profile",
    title: "Household profile",
    chapter: "Household",
    motif: "form",
    theme: "light",
    note: "Confirm household head particulars, county, size, and recorded dependants. Point out that fields can be edited live before running the assessment, and any edit clears stale calculation results."
  },
  {
    id: "living",
    number: "05",
    shortTitle: "Living context",
    title: "Living circumstances",
    chapter: "Household",
    motif: "matrix",
    theme: "light",
    note: "Review housing tenure, construction, utilities, assets, and chronic-illness/disability indicators. Emphasise that these contextual variables are recorded transparently and not silently converted into income."
  },
  {
    id: "income",
    number: "06",
    shortTitle: "Income reporting",
    title: "Income reporting form",
    chapter: "Income",
    motif: "ledger",
    theme: "light",
    note: "Treat Slide 06 as an income reporting form followed by an automatically prepared income report. First enter the source name, income type, reporting start and end dates, gross receipts, inventory values where relevant, and each business expense. Then point to the report below: it shows cost of goods sold, other business costs, total costs, net earned income, and the monthly average. Explain that opening and closing stock are inventory balances at two dates, not monthly income figures. Do not use dash symbols as missing values; the form labels explain each field."
  },
  {
    id: "other",
    number: "07",
    shortTitle: "Other money",
    title: "Other money",
    chapter: "Income",
    motif: "flows",
    theme: "light",
    note: "Treat Slide 07 as a second declaration form. Enter monthly M-PESA activity, retained balances, remittances, debt and SACCO context, then add any separate loan, reimbursement or chama cash-flow records. Explain that these fields remain separate from earned income unless a clear statutory rule says otherwise."
  },
  {
    id: "verification",
    number: "08",
    shortTitle: "Verification",
    title: "Declaration verification",
    chapter: "Assessment",
    motif: "pipeline",
    theme: "light",
    note: "Pause on Slide 08 to inspect declaration integrity before formal review. Make clear that no live SHA, KRA, NTSA, bank, or M-Pesa API is connected. Demonstrate the local non-cryptographic SHA-256 change-detector fingerprint: confirming a snapshot records a client-side DEMO-<64-hex> fingerprint, and any subsequent edit to income, overlap, reimbursement, period, or household parameters invalidates that confirmation. State clearly that it is not a digital signature or a tamper-proof/server-authenticated audit record."
  },
  {
    id: "review",
    number: "09",
    shortTitle: "Review & confirm",
    title: "Review declaration",
    chapter: "Assessment",
    motif: "review",
    theme: "light",
    note: "Pause for room confirmation before computing. Point out the explicit edit shortcuts back to each input slide and verify that unapproved experimental household deductions are OFF for the baseline run."
  },
  {
    id: "logic",
    number: "10",
    shortTitle: "Calculation",
    title: "Calculation",
    chapter: "Assessment",
    motif: "calculation",
    theme: "light",
    note: "Trace the locked engine output line by line from annualised net earned income to Adjusted Gross Income, 2.75% under Regulation 18(1), and the KSh 300 floor test under Regulation 18(2). Note that paying the KSh 300 floor does not establish eligibility for financial assistance under Regulation 19."
  },
  {
    id: "methods",
    number: "11",
    shortTitle: "Method comparison",
    title: "Method comparison",
    chapter: "Statement",
    motif: "comparison",
    theme: "light",
    note: "Explain carefully why the current SHA Proxy Means Testing Instrument (Regulation 21) and this declared-income prototype answer different questions. Never claim the prototype's illustrative comparator is SHA's undisclosed production score."
  },
  {
    id: "receipt",
    number: "12",
    shortTitle: "Statement",
    title: "Itemised statement",
    chapter: "Statement",
    motif: "document",
    theme: "light",
    note: "Show the complete itemised household statement and its payment-status disclosure. Ask the room to imagine the citizen checking each line after receiving it. Point out the visible complaint action: the citizen can select the disputed item, enter what the statement shows, provide the correct information and explain the issue. The demonstration complaint form is Appendix A2; it creates a local sample record only and does not contact SHA. Appendix A1 remains the technical audit/correction demonstration."
  }
]);

export const APPENDIX_SLIDES = Object.freeze([
  {
    id: "correction",
    number: "A1",
    shortTitle: "Correction audit",
    title: "Correction history",
    chapter: "Appendix",
    motif: "timeline",
    theme: "light",
    note: "Demonstrate how a contested declaration creates a revised calculation snapshot on an independent deep clone while preserving the original declaration and audit history intact. This is the technical reviewer workflow, separate from the citizen complaint form."
  },
  {
    id: "complaint",
    number: "A2",
    shortTitle: "Citizen complaint",
    title: "Complaint / correction request",
    chapter: "Appendix",
    motif: "complaint",
    theme: "light",
    note: "Start from Slide 12's citizen complaint button. Show how a member selects the type of problem, identifies the statement line, records the value printed, supplies the correct information, explains the issue, and provides an optional evidence reference. Submit to create a demonstration-only complaint record. Be explicit that the form is not connected to SHA, does not transmit the complaint and does not alter the calculation."
  }
]);

export const ALL_DECK_SLIDES = Object.freeze([...MAIN_SLIDES, ...APPENDIX_SLIDES]);

/**
 * Keyboard navigation guard and transition target resolver (pure helper for testability).
 */
export function resolveDeckKeyAction({
  key,
  altKey = false,
  ctrlKey = false,
  metaKey = false,
  targetTagName = "",
  isContentEditable = false,
  isOverviewOpen = false,
  areNotesOpen = false,
  activeSlideId = "intro"
}) {
  if (altKey || ctrlKey || metaKey) return null;

  if (isOverviewOpen || areNotesOpen) {
    if (key === "Escape") return { type: "CLOSE_PANELS" };
    return null;
  }

  const tag = String(targetTagName || "").toLowerCase();
  if (isContentEditable || ["input", "textarea", "select", "button"].includes(tag)) {
    return null;
  }

  if (key === "n" || key === "N") {
    return { type: "TOGGLE_NOTES" };
  }
  if (key === "o" || key === "O") {
    return { type: "TOGGLE_OVERVIEW" };
  }
  if (key === "f" || key === "F") {
    return { type: "TOGGLE_FULLSCREEN" };
  }

  const currentIdx = MAIN_SLIDES.findIndex((s) => s.id === activeSlideId);
  if (currentIdx === -1) {
    // On appendix screens, keep slide-show navigation from accidentally changing a citizen's form; explicit in-page buttons control return to the statement.
    if (key === "Home") return { type: "GO_MAIN", index: 0, slideId: MAIN_SLIDES[0].id };
    if (key === "End" || key === "ArrowLeft" || key === "PageUp") {
      const lastIdx = MAIN_SLIDES.length - 1;
      return { type: "GO_MAIN", index: lastIdx, slideId: MAIN_SLIDES[lastIdx].id };
    }
    return null;
  }

  if (["ArrowRight", "PageDown", " "].includes(key)) {
    const nextIdx = Math.min(currentIdx + 1, MAIN_SLIDES.length - 1);
    return { type: "GO_MAIN", index: nextIdx, slideId: MAIN_SLIDES[nextIdx].id };
  }
  if (["ArrowLeft", "PageUp"].includes(key)) {
    const prevIdx = Math.max(currentIdx - 1, 0);
    return { type: "GO_MAIN", index: prevIdx, slideId: MAIN_SLIDES[prevIdx].id };
  }
  if (key === "Home") {
    return { type: "GO_MAIN", index: 0, slideId: MAIN_SLIDES[0].id };
  }
  if (key === "End") {
    const lastIdx = MAIN_SLIDES.length - 1;
    return { type: "GO_MAIN", index: lastIdx, slideId: MAIN_SLIDES[lastIdx].id };
  }

  return null;
}
