/**
 * Canonical statutory citations for the Social Health Insurance (General) Regulations, 2024
 * (Kenya Gazette Legal Notice No. 49 of 2024, published 8 March 2024).
 *
 * Single source of truth across engine modules, UI views, statements, and tests:
 * - Regulation 17:    Salaried household contributions (2.75% of gross salary, KSh 300/mo minimum)
 * - Regulation 18(1): Non-salaried household contribution rate (2.75% via means-testing instrument)
 * - Regulation 18(2): Non-salaried household statutory minimum contribution floor (KSh 300/month)
 * - Regulation 19:    Households in need of financial assistance (indigents)
 * - Regulation 21:    Means testing criteria and mechanisms
 */

export const STATUTORY_CITATIONS = Object.freeze({
  legalNotice: "Legal Notice No. 49 of 2024",
  regulationsTitle: "Social Health Insurance (General) Regulations, 2024",
  salaried: "Regulation 17",
  nonSalariedRate: "Regulation 18(1)",
  nonSalariedFloor: "Regulation 18(2)",
  nonSalariedContribution: "Regulation 18(1) & (2)",
  financialAssistance: "Regulation 19",
  meansTesting: "Regulation 21",
  meansTestingInstrument: "Regulation 21(6)",
  monthlyFloorKsh: 300,
  annualRatePct: "2.75%",
  annualRate: 0.0275,
  rateLabel: "Regulation 18(1) — 2.75% of household income as determined by the means testing instrument",
  floorLabel: "Regulation 18(2) — KSh 300 monthly minimum floor for non-salaried households",
  financialAssistanceLabel: "Regulation 19 — Financial assistance for households in need",
  meansTestingLabel: "Regulation 21 — Means testing criteria and mechanisms"
});
