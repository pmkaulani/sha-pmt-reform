/**
 * SlideOverview.jsx
 * On-demand modal slide sorter displaying all 12 Main Slides plus Appendices A1 and A2.
 * Supports Escape closing and returns focus via parent callback.
 */
import React, { useEffect, useRef } from "react";
import { MAIN_SLIDES, APPENDIX_SLIDES } from "./presentation-slides.js";

export default function SlideOverview({ activeSlideId, onSelect, onClose, hasResults }) {
  const panelRef = useRef(null);

  useEffect(() => {
    panelRef.current?.focus?.();
  }, []);

  const renderThumb = (slide) => {
    const isActive = slide.id === activeSlideId;
    const motif = slide.motif || "narrative";
    return (
      <button
        key={slide.id}
        type="button"
        className={`v3-overview-thumb${isActive ? " is-active" : ""}`}
        data-motif={motif}
        onClick={() => {
          onSelect(slide.id);
          onClose();
        }}
        aria-label={`Slide ${slide.number}: ${slide.title}${isActive ? " (current slide)" : ""}`}
        aria-current={isActive ? "true" : undefined}
      >
        <div className="v3-overview-card">
          <div className="v3-overview-card-top">
            <span className="v3-overview-num">{slide.number}</span>
            <span className="v3-overview-chapter">{slide.chapter || "Deck"}</span>
            {isActive && <span className="v3-overview-active-badge">Active</span>}
          </div>
          <div className={`v3-overview-mini v3-overview-mini--${motif}`} aria-hidden="true">
            <span className="v3-mini-bar v3-mini-bar--wide" />
            <span className="v3-mini-bar v3-mini-bar--short" />
            <span className="v3-mini-block" />
          </div>
          <div className="v3-overview-card-title">{slide.title}</div>
          <div className="v3-overview-card-sub">{slide.shortTitle}</div>
        </div>
      </button>
    );
  };

  return (
    <div
      className="v3-overview-backdrop v3-slide-overview v3-no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Slide overview sorter"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="v3-overview-panel" ref={panelRef} tabIndex={-1}>
        <div className="v3-overview-header">
          <div>
            <div className="v3-slide-eyebrow">Presentation deck index</div>
            <h2>12 Main Briefing Slides + 2 Appendices</h2>
          </div>
          <button
            type="button"
            className="v3-overview-close"
            onClick={onClose}
            aria-label="Close slide overview"
          >
            Close (Esc) ✕
          </button>
        </div>

        <div className="v3-overview-section-label">Main Presentation Sequence</div>
        <div className="v3-overview-grid">{MAIN_SLIDES.map(renderThumb)}</div>

        <div className="v3-overview-section-label" style={{ marginTop: 24 }}>
          Appendices (Technical Audit &amp; Citizen Review)
        </div>
        <div className="v3-overview-grid v3-overview-grid--appendix">
          {APPENDIX_SLIDES.map(renderThumb)}
        </div>

        <div className="v3-overview-footer">
          <span>
            Slides 10, 12, A1 and A2 unlock once you confirm the declaration on Slide 09.{" "}
            {hasResults ? "Calculation snapshot is currently ready." : "No calculation snapshot run yet."}
          </span>
        </div>
      </div>
    </div>
  );
}
