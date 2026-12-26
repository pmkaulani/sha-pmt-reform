/**
 * DeckControls.jsx
 * Top presenter utility bar and bottom PowerPoint/Keynote-style slide controls.
 * Rendered outside the 16:9 projected stage and hidden in @media print.
 */
import React from "react";
import { MAIN_SLIDES, APPENDIX_SLIDES } from "./presentation-slides.js";
import { getPresentationScenarioMeta } from "./scenario-ledgers.js";

export function DeckTopBar({
  activeScenario,
  activeChapter,
  scenarios,
  onSelectScenario,
  onSelectCustom,
  onExitToWorkspace,
  showOverview,
  onToggleOverview,
  showNotes,
  onToggleNotes,
  isFullscreen,
  onToggleFullscreen,
  overviewBtnRef,
  notesBtnRef,
  isMeetingMode = false
}) {
  return (
    <header className="v3-deck-topbar v3-no-print" aria-label="Presentation controls">
      <div className="v3-deck-top-left">
        <span className="v3-deck-mark" aria-hidden="true">SHA</span>
        <div className="v3-deck-brand-stack">
          <span className="v3-deck-brand-title">Household Contribution Research Prototype</span>
          <span className="v3-deck-synthetic-badge">
            Independent research · Not official SHA · Synthetic data
          </span>
        </div>
        {activeChapter && (
          <span className="v3-deck-chapter-chip">{activeChapter}</span>
        )}
      </div>

      <div className="v3-deck-top-right">
        <label className="v3-sr-only" htmlFor="v3-toolbar-scenario">
          Select demonstration scenario
        </label>
        <select
          id="v3-toolbar-scenario"
          className="v3-deck-select"
          aria-label="Select demonstration scenario"
          value={activeScenario}
          onChange={(e) => {
            const val = e.target.value;
            if (val === "Custom") {
              onSelectCustom?.();
            } else {
              onSelectScenario?.(val);
            }
          }}
        >
          <option value="Custom">Custom Household (Manual entry)</option>
          <optgroup label="Synthetic demonstration cases">
            {Object.keys(scenarios || {}).map((name) => {
              const meta = getPresentationScenarioMeta(name);
              return (
                <option key={name} value={name}>
                  {meta.displayLabel}
                </option>
              );
            })}
          </optgroup>
        </select>

        <button
          ref={overviewBtnRef}
          type="button"
          className={`v3-deck-tool-btn${showOverview ? " active" : ""}`}
          onClick={onToggleOverview}
          aria-expanded={showOverview}
          aria-label="Toggle slide overview"
          title="Slide overview (O)"
        >
          Slides
        </button>

        <button
          ref={notesBtnRef}
          type="button"
          className={`v3-deck-tool-btn${showNotes ? " active" : ""}`}
          onClick={onToggleNotes}
          aria-expanded={showNotes}
          aria-label="Toggle presenter notes"
          title="Presenter notes (N)"
        >
          Notes
        </button>

        <button
          type="button"
          className={`v3-deck-tool-btn${isFullscreen ? " active" : ""}`}
          onClick={onToggleFullscreen}
          aria-pressed={isFullscreen}
          aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
          title="Full screen (F)"
        >
          {isFullscreen ? "Exit full screen" : "Full screen"}
        </button>

        {!isMeetingMode && onExitToWorkspace && (
          <button
            type="button"
            className="v3-deck-exit-btn"
            onClick={onExitToWorkspace}
            aria-label="Exit presentation to Full Workspace"
            title="Switch to technical Full Workspace"
          >
            Full Workspace ↗
          </button>
        )}
      </div>
    </header>
  );
}

export default function DeckControls({
  activeSlideId,
  onNavigate,
  onPrev,
  onNext,
  onToggleOverview,
  hasResults
}) {
  const mainIndex = MAIN_SLIDES.findIndex((s) => s.id === activeSlideId);
  const isAppendix = mainIndex === -1;
  const activeSlide =
    MAIN_SLIDES[mainIndex] ||
    APPENDIX_SLIDES.find((s) => s.id === activeSlideId) ||
    MAIN_SLIDES[0];

  const totalMain = MAIN_SLIDES.length;
  const isFirstMain = mainIndex === 0;
  const isLastMain = mainIndex === totalMain - 1;
  const progressPct = isAppendix
    ? 100
    : totalMain > 1
      ? (mainIndex / (totalMain - 1)) * 100
      : 0;

  return (
    <footer className="v3-deck-controls v3-no-print" aria-label="Slide navigation">
      <div className="v3-deck-nav-group">
        <button
          type="button"
          className="v3-deck-nav-btn"
          onClick={onPrev}
          disabled={isFirstMain}
          aria-label="Previous slide"
          title="Previous slide (← or PageUp)"
        >
          ← Previous
        </button>

        <button
          type="button"
          className="v3-deck-counter-btn"
          onClick={onToggleOverview}
          aria-label={`Slide ${activeSlide.number}, ${activeSlide.title}. Open slide overview`}
          title="Click to open slide overview (O)"
        >
          <span className="v3-deck-counter-num">
            {isAppendix ? `${activeSlide.number} · Appendix` : `${activeSlide.number} / ${String(totalMain).padStart(2, "0")}`}
          </span>
          <span className="v3-deck-counter-title">{activeSlide.title}</span>
        </button>

        <button
          type="button"
          className="v3-deck-nav-btn primary"
          onClick={onNext}
          disabled={isLastMain || isAppendix}
          aria-label="Next slide"
          title="Next slide (→, Space, or PageDown)"
        >
          Next →
        </button>
      </div>

      <div className="v3-deck-progress-wrap" aria-hidden="true">
        <div className="v3-deck-progress-track">
          <div className="v3-deck-progress-bar" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      <div className="v3-deck-hints-group">
        <span className="v3-deck-hint" aria-hidden="true">
          ← → Navigate · Space Next · O Overview · N Notes · F Full screen
        </span>
        {activeSlideId !== "review" && activeSlideId !== "receipt" && (
          <button
            type="button"
            className="v3-deck-quick-btn"
            onClick={() => onNavigate(hasResults ? "receipt" : "review")}
          >
            {hasResults ? "Statement (12)" : "Review (09)"}
          </button>
        )}
      </div>
    </footer>
  );
}
