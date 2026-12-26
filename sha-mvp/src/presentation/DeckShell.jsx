/**
 * DeckShell.jsx
 * Full-screen 16:9 editorial presentation shell.
 * Owns the single keyboard navigation listener, Fullscreen API sync,
 * modal/drawer focus return, and 16:9 stage framing.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  MAIN_SLIDES,
  APPENDIX_SLIDES,
  resolveDeckKeyAction
} from "./presentation-slides.js";
import DeckControls, { DeckTopBar } from "./DeckControls.jsx";

const DECK_CHAPTERS = Object.freeze([
  { id: "Context", label: "Context", firstSlideId: "intro", range: "01–02" },
  { id: "Household", label: "Household", firstSlideId: "scenario", range: "03–05" },
  { id: "Income", label: "Income", firstSlideId: "income", range: "06–07" },
  { id: "Assessment", label: "Assessment", firstSlideId: "verification", range: "08–10" },
  { id: "Statement", label: "Statement", firstSlideId: "methods", range: "11–12" }
]);

export default function DeckShell({
  activeSlideId,
  setActiveSlideId,
  children,
  results,
  activeScenario,
  scenarios,
  onSelectScenario,
  onSelectCustom,
  onExitToWorkspace,
  showNotes,
  setShowNotes,
  showOverview,
  setShowOverview,
  isMeetingMode = false
}) {
  const deckRef = useRef(null);
  const slideScrollRef = useRef(null);
  const overviewBtnRef = useRef(null);
  const notesBtnRef = useRef(null);
  const lastPanelRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const activeSlide =
    MAIN_SLIDES.find((s) => s.id === activeSlideId) ||
    APPENDIX_SLIDES.find((s) => s.id === activeSlideId) ||
    MAIN_SLIDES[0];
  const activeChapter = activeSlide.chapter || "Context";

  const toggleFullscreen = useCallback(async () => {
    try {
      if (typeof document === "undefined") return;
      if (!document.fullscreenElement) {
        await deckRef.current?.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Keep the deck completely functional even when Fullscreen is blocked.
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const syncFullscreen = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  // Scroll slide canvas back to top on slide transition
  useEffect(() => {
    slideScrollRef.current?.scrollTo?.({ top: 0, behavior: "auto" });
  }, [activeSlideId]);

  // Restore trigger focus when Overview or Notes closes
  const handleCloseOverview = useCallback(() => {
    setShowOverview(false);
    setTimeout(() => overviewBtnRef.current?.focus?.(), 0);
  }, [setShowOverview]);

  const handleCloseNotes = useCallback(() => {
    setShowNotes(false);
    setTimeout(() => notesBtnRef.current?.focus?.(), 0);
  }, [setShowNotes]);

  useEffect(() => {
    if (showOverview) lastPanelRef.current = "overview";
    else if (showNotes) lastPanelRef.current = "notes";
  }, [showOverview, showNotes]);

  // Single presentation keyboard controller
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onKeyDown = (event) => {
      const action = resolveDeckKeyAction({
        key: event.key,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        targetTagName: event.target?.tagName || "",
        isContentEditable: Boolean(event.target?.isContentEditable),
        isOverviewOpen: showOverview,
        areNotesOpen: showNotes,
        activeSlideId
      });

      if (!action) return;
      event.preventDefault();

      if (action.type === "CLOSE_PANELS") {
        const prev = lastPanelRef.current;
        setShowOverview(false);
        setShowNotes(false);
        setTimeout(() => {
          if (prev === "overview") overviewBtnRef.current?.focus?.();
          else if (prev === "notes") notesBtnRef.current?.focus?.();
        }, 0);
        return;
      }
      if (action.type === "TOGGLE_FULLSCREEN") {
        toggleFullscreen();
        return;
      }
      if (action.type === "TOGGLE_OVERVIEW") {
        setShowOverview((prev) => !prev);
        return;
      }
      if (action.type === "TOGGLE_NOTES") {
        setShowNotes((prev) => !prev);
        return;
      }
      if (action.type === "GO_MAIN") {
        setActiveSlideId(action.slideId);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeSlideId,
    setActiveSlideId,
    setShowNotes,
    setShowOverview,
    showNotes,
    showOverview,
    toggleFullscreen
  ]);

  const handlePrev = useCallback(() => {
    const r = resolveDeckKeyAction({ key: "ArrowLeft", activeSlideId });
    if (r?.type === "GO_MAIN") setActiveSlideId(r.slideId);
  }, [activeSlideId, setActiveSlideId]);

  const handleNext = useCallback(() => {
    const r = resolveDeckKeyAction({ key: "ArrowRight", activeSlideId });
    if (r?.type === "GO_MAIN") setActiveSlideId(r.slideId);
  }, [activeSlideId, setActiveSlideId]);

  return (
    <div className="v3-root">
      <div
        ref={deckRef}
        className={`v3-deck-shell v3-deck-shell--exhibit${isFullscreen ? " v3-deck-shell--fullscreen" : ""}`}
        aria-label="SHA Research Briefing Deck"
      >
        <DeckTopBar
          activeScenario={activeScenario}
          activeChapter={activeChapter}
          scenarios={scenarios}
          onSelectScenario={onSelectScenario}
          onSelectCustom={onSelectCustom}
          onExitToWorkspace={onExitToWorkspace}
          showOverview={showOverview}
          onToggleOverview={() => {
            if (showOverview) handleCloseOverview();
            else setShowOverview(true);
          }}
          showNotes={showNotes}
          onToggleNotes={() => {
            if (showNotes) handleCloseNotes();
            else setShowNotes(true);
          }}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          overviewBtnRef={overviewBtnRef}
          notesBtnRef={notesBtnRef}
          isMeetingMode={isMeetingMode}
        />

        <nav className="v3-chapter-rail v3-no-print" aria-label="Presentation chapters">
          <div className="v3-chapter-rail-inner">
            <div className="v3-chapter-pills">
              {DECK_CHAPTERS.map((chapter) => {
                const isActive = activeChapter === chapter.id;
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    className={`v3-chapter-pill${isActive ? " is-active" : ""}`}
                    onClick={() => setActiveSlideId(chapter.firstSlideId)}
                    aria-current={isActive ? "step" : undefined}
                  >
                    <span className="v3-chapter-range">{chapter.range}</span>
                    <span>{chapter.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="v3-chapter-status">
              {activeChapter === "Appendix"
                ? `Appendix ${activeSlide.number} · ${activeSlide.shortTitle}`
                : `${activeChapter} · Slide ${activeSlide.number} of 12`}
            </div>
          </div>
        </nav>

        <main className="v3-slide-stage">
          <div
            ref={slideScrollRef}
            key={activeSlideId}
            className="v3-slide"
            aria-label={`Slide ${activeSlide.number}: ${activeSlide.title}`}
            data-slide-id={activeSlideId}
          >
            {children}
          </div>
        </main>

        <DeckControls
          activeSlideId={activeSlideId}
          onNavigate={setActiveSlideId}
          onPrev={handlePrev}
          onNext={handleNext}
          onToggleOverview={() => {
            if (showOverview) handleCloseOverview();
            else setShowOverview(true);
          }}
          hasResults={Boolean(results?.next)}
        />
      </div>
    </div>
  );
}
