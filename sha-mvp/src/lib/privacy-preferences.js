/**
 * Canonical prototype privacy preference & optional data-sharing state helpers.
 * Zero-dependency module shared safely across calculation, verification, and UI layers.
 *
 * IMPORTANT BOUNDARY:
 * No optional external data-sharing service is configured or connected in this prototype.
 * Selecting a preference here does NOT establish, withdraw, or enforce legally operative
 * consent or a Section 36 processing objection under Kenya's Data Protection Act, 2019.
 */

export const OPTIONAL_SHARING_SERVICE_CONFIGURED = false;

export const OPTIONAL_DATA_SHARING_SECTION_TITLE =
  "OPTIONAL DATA SHARING — PROTOTYPE STATUS";

export const OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE =
  "No optional external data-sharing service is currently connected. No information is transmitted to an external recipient through this prototype. The choices below are illustrative demonstration records and are not a formal consent request or submission to SHA.";

export const PROCESSING_OBJECTION_DEMO_NOTICE =
  "Demonstration record only — not submitted to SHA or the Office of the Data Protection Commissioner.";

export const OPTIONAL_DATA_SHARING_CHOICES = Object.freeze({
  NO_REQUEST_MADE: "NO_REQUEST_MADE",
  CONSENT_GRANTED: "CONSENT_GRANTED",
  CONSENT_DECLINED: "CONSENT_DECLINED",
  CONSENT_WITHDRAWN: "CONSENT_WITHDRAWN",
  PROCESSING_OBJECTION_RECORDED: "PROCESSING_OBJECTION_RECORDED"
});

export const DATA_PROTECTION_DECLARATION_NOTE =
  `${OPTIONAL_DATA_SHARING_PROTOTYPE_NOTICE} Choices record hypothetical scenario preferences only and never alter declared income, annualised income, AGI, contributions, CHP/review routing, or financial-assistance status. Future operational consent forms would require specifying the exact purpose, personal-data categories, intended recipient, responsible data controller, and withdrawal channel.`;

export function normalizeOptionalDataSharingChoice(d = {}) {
  const explicit = String(d?.optionalDataSharingChoice || "").trim();
  if (Object.values(OPTIONAL_DATA_SHARING_CHOICES).includes(explicit)) {
    return explicit;
  }
  if (d?.consentWithheld === true) {
    return OPTIONAL_DATA_SHARING_CHOICES.CONSENT_DECLINED;
  }
  return OPTIONAL_DATA_SHARING_CHOICES.NO_REQUEST_MADE;
}

/**
 * Derives the legacy `consentWithheld` boolean solely from canonical privacy state.
 * Never sets `consentWithheld = true` when PROCESSING_OBJECTION_RECORDED is selected,
 * and never treats a blocked withdrawal (without a prior preference record) as withheld consent.
 */
export function deriveLegacyConsentWithheld(choice, hasPriorConsentRecord = false) {
  if (choice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_DECLINED) {
    return true;
  }
  if (choice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN && hasPriorConsentRecord === true) {
    return true;
  }
  return false;
}

/**
 * Resolves the canonical demonstration privacy state from household inputs.
 */
export function resolvePrivacyPreferenceState(d = {}) {
  const choice = normalizeOptionalDataSharingChoice(d);
  const hasPriorConsentRecord = d?.hasPriorOptionalConsentRecord === true;
  const completedWithdrawalRecorded =
    choice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN && hasPriorConsentRecord;
  const withdrawalBlockedNoPriorConsent =
    choice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN && !hasPriorConsentRecord;
  const legacyConsentWithheld = deriveLegacyConsentWithheld(choice, hasPriorConsentRecord);

  let effectiveStatus = "NO_OPTIONAL_SHARING_REQUEST";
  let statusDescription = "No optional sharing request recorded.";

  if (choice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_GRANTED) {
    effectiveStatus = "DEMONSTRATION_PREFERENCE_GRANTED";
    statusDescription =
      "Demonstration preference granted for a hypothetical scenario only (not legally operative consent; no external sharing service connected).";
  } else if (choice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_DECLINED) {
    effectiveStatus = "DEMONSTRATION_PREFERENCE_DECLINED";
    statusDescription =
      "Demonstration preference declined for a hypothetical scenario only (no external sharing service connected).";
  } else if (completedWithdrawalRecorded) {
    effectiveStatus = "DEMONSTRATION_PREFERENCE_WITHDRAWN";
    statusDescription =
      "Demonstration preference withdrawn relative to the prior hypothetical session preference only (no legally operative withdrawal submitted to SHA).";
  } else if (withdrawalBlockedNoPriorConsent) {
    effectiveStatus = "WITHDRAWAL_NOT_AVAILABLE_NO_PRIOR_CONSENT";
    statusDescription =
      "Completed withdrawal cannot be recorded because no prior demonstration consent preference exists.";
  } else if (choice === OPTIONAL_DATA_SHARING_CHOICES.PROCESSING_OBJECTION_RECORDED) {
    effectiveStatus = "DRAFT_OBJECTION_NOTE_DEMO_ONLY";
    statusDescription = PROCESSING_OBJECTION_DEMO_NOTICE;
  }

  return {
    optionalSharingServiceConfigured: OPTIONAL_SHARING_SERVICE_CONFIGURED,
    choice,
    effectiveStatus,
    statusDescription,
    hasPriorConsentRecord,
    completedWithdrawalRecorded,
    withdrawalBlockedNoPriorConsent,
    legacyConsentWithheld,
    isIllustrativePreferenceOnly: true,
    legallyOperativeConsent: false
  };
}

/**
 * Shared UI state updater for both App.jsx and PresentationV3.jsx so all screens
 * maintain one identical canonical privacy state.
 */
export function buildUpdatedPrivacyPreferenceFields(currentInputs = {}, nextChoiceRaw) {
  const nextChoice = Object.values(OPTIONAL_DATA_SHARING_CHOICES).includes(nextChoiceRaw)
    ? nextChoiceRaw
    : OPTIONAL_DATA_SHARING_CHOICES.NO_REQUEST_MADE;

  const priorExists = currentInputs?.hasPriorOptionalConsentRecord === true;

  if (
    nextChoice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN &&
    !priorExists
  ) {
    const fallbackChoice = normalizeOptionalDataSharingChoice(currentInputs);
    return {
      optionalDataSharingChoice: fallbackChoice,
      hasPriorOptionalConsentRecord: false,
      consentWithheld: deriveLegacyConsentWithheld(fallbackChoice, false)
    };
  }

  const nextHasPrior =
    nextChoice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_GRANTED
      ? true
      : nextChoice === OPTIONAL_DATA_SHARING_CHOICES.CONSENT_WITHDRAWN
        ? true
        : priorExists;

  return {
    optionalDataSharingChoice: nextChoice,
    hasPriorOptionalConsentRecord: nextHasPrior,
    consentWithheld: deriveLegacyConsentWithheld(nextChoice, nextHasPrior)
  };
}
