/**
 * PresenterNotes.jsx
 * Collapsible speaking notes drawer for the active slide.
 * Never rendered on the projected 16:9 stage and excluded from @media print.
 */
import React, { useEffect, useRef } from "react";
import { MAIN_SLIDES, APPENDIX_SLIDES } from "./presentation-slides.js";

const ALL = [...MAIN_SLIDES, ...APPENDIX_SLIDES];

export default function PresenterNotes({ activeSlideId, onClose, hasResults, scenarioDisplayLabel }) {
  const closeBtnRef = useRef(null);
  const slide = ALL.find((s) => s.id === activeSlideId) || MAIN_SLIDES[0];

  useEffect(() => {
    closeBtnRef.current?.focus?.();
  }, [activeSlideId]);

  return (
    <aside
      className="v3-presenter-notes v3-no-print"
      role="complementary"
      aria-label="Presenter speaking notes"
    >
      <div className="v3-notes-header">
        <div>
          <span className="v3-notes-eyebrow">
            Presenter notes · {slide.chapter ? `${slide.chapter} · ` : ""}Slide {slide.number}
          </span>
          <h3>{slide.title}</h3>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          className="v3-notes-close"
          onClick={onClose}
          aria-label="Close presenter notes"
        >
          ✕
        </button>
      </div>

      <div className="v3-notes-body">
        <p>{slide.note}</p>
        <div className="v3-notes-meta">
          <div>
            <span>Active scenario</span>
            <strong>{scenarioDisplayLabel || "Custom"}</strong>
          </div>
          <div>
            <span>Calculation snapshot</span>
            <strong>{hasResults ? "Confirmed & ready" : "Not calculated yet"}</strong>
          </div>
        </div>
      </div>
    </aside>
  );
}
