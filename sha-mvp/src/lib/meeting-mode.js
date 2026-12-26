/**
 * Meeting presentation mode helpers.
 *
 * When `?meeting` (or `?meeting=1` / `?meeting=true`) is present in the URL
 * query string, the prototype enters focused SHA stakeholder Meeting Mode:
 * - Launches directly in Guided Presentation mode.
 * - Hides the "Full Workspace" developer view switch.
 * - Keeps unapproved experimental policy deductions disabled (baseline only).
 * - Preserves statutory disclaimers, blocked-assessment safeguards, itemized
 *   statements, and correction / review workflows.
 */

export function isMeetingPresentationMode(
  search = typeof window !== "undefined" ? window.location.search : ""
) {
  if (!search || typeof search !== "string") return false;
  const query = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(query);
  if (!params.has("meeting")) return false;
  const raw = String(params.get("meeting") || "").trim().toLowerCase();
  return raw === "" || raw === "1" || raw === "true" || raw === "yes";
}

export function getEffectiveAdminParamsForMode(adminParams = {}, isMeetingMode = false) {
  if (!isMeetingMode) {
    return { ...adminParams };
  }
  return {
    ...adminParams,
    enableExperimentalPolicyAdjustments: false
  };
}
