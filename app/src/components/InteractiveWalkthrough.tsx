import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FolioCharacterId } from '../data/characterCast';
import { FloatingGuideCharacter } from './FolioCharacters';

export type WalkthroughMood = 'wave' | 'point' | 'celebrate';
export type WalkthroughPlacement = 'auto' | 'bottom' | 'top' | 'right' | 'left' | 'bottom-right';

export interface WalkthroughStep {
  id: string;
  /** Which character guides this step ('beret' | 'chef' | 'cheerleader') */
  character?: FolioCharacterId;
  /** CSS selector for the clickable button/tab to spotlight first */
  selector: string;
  /** Optional fallback selector (e.g. New Book when Library has no books yet) */
  fallbackSelector?: string;
  /** Instruction shown before the user clicks the button */
  message: string;
  /**
   * Optional CSS selector for the actual feature (side panel, bar, or main view)
   * that opens when the button is clicked. When set, clicking the button does NOT
   * immediately jump to the next step—instead both the button AND this feature
   * light up so the user can freely explore it before clicking Next.
   */
  revealSelector?: string;
  /** Explanation shown in the character's speech bubble while the user explores the opened feature */
  exploreMessage?: string;
  mood?: WalkthroughMood;
  placement?: WalkthroughPlacement;
  explorePlacement?: WalkthroughPlacement;
  /**
   * When true, clicking the highlighted element executes its real action (e.g. opening
   * a native file picker) and waits for the app to advance the step once completed.
   */
  waitForExternalAdvance?: boolean;
  /**
   * When true, clicking the highlighted element advances the tour WITHOUT
   * firing the underlying button's action (used for live AI calls during tour).
   */
  interceptClick?: boolean;
  /** Called when entering this step so the right page/panel is visible */
  onEnter?: () => void;
  /** Called if the user clicks "Next" instead of clicking the spotlighted element */
  onManualNext?: () => void;
}

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface InteractiveWalkthroughProps {
  steps: WalkthroughStep[];
  isOpen: boolean;
  stepIndex: number;
  onStepIndexChange: (nextIndex: number) => void;
  onComplete: () => void;
  onDismiss: () => void;
}

const PAD = 6;
const FEATURE_PAD = 4;
const BUBBLE_WIDTH = 290;
const MASCOT_HEIGHT = 92;
const VIEWPORT_MARGIN = 18;

function resolveButtonElement(step: WalkthroughStep): Element | null {
  return (
    document.querySelector(step.selector) ??
    (step.fallbackSelector ? document.querySelector(step.fallbackSelector) : null)
  );
}

function resolveFeatureElement(step: WalkthroughStep): Element | null {
  if (!step.revealSelector) return null;
  return document.querySelector(step.revealSelector);
}

function measureRect(el: Element | null, pad: number): Rect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return {
    top: Math.max(0, r.top - pad),
    left: Math.max(0, r.left - pad),
    width: r.width + pad * 2,
    height: r.height + pad * 2,
  };
}

export const InteractiveWalkthrough: React.FC<InteractiveWalkthroughProps> = ({
  steps,
  isOpen,
  stepIndex,
  onStepIndexChange,
  onComplete,
  onDismiss,
}) => {
  const [buttonRect, setButtonRect] = useState<Rect | null>(null);
  const [featureRect, setFeatureRect] = useState<Rect | null>(null);
  const [exploredStepId, setExploredStepId] = useState<string | null>(null);
  const [bubbleHeight, setBubbleHeight] = useState(116);
  const [nudgeCount, setNudgeCount] = useState(0);
  const [isWalking, setIsWalking] = useState(false);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const advancingRef = useRef(false);

  const step = steps[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;
  const isExploring = Boolean(step && step.revealSelector && exploredStepId === step.id);

  // Run step onEnter hook & briefly animate walking legs when moving to a new stop
  useEffect(() => {
    if (!isOpen || !step) return;
    advancingRef.current = false;
    step.onEnter?.();

    const startWalk = window.requestAnimationFrame(() => setIsWalking(true));
    const stopWalk = window.setTimeout(() => setIsWalking(false), 500);
    return () => {
      window.cancelAnimationFrame(startWalk);
      window.clearTimeout(stopWalk);
    };
  }, [isOpen, stepIndex, step]);

  // Also animate a quick walk hop when transitioning from prompt -> explore
  useEffect(() => {
    if (!isOpen || !isExploring) return;
    const startWalk = window.requestAnimationFrame(() => setIsWalking(true));
    const stopWalk = window.setTimeout(() => setIsWalking(false), 450);
    return () => {
      window.cancelAnimationFrame(startWalk);
      window.clearTimeout(stopWalk);
    };
  }, [isOpen, isExploring]);

  // Measure speech bubble height for clean viewport clamping
  useLayoutEffect(() => {
    if (!isOpen || !bubbleRef.current) return;
    const h = bubbleRef.current.getBoundingClientRect().height;
    if (h > 0) setBubbleHeight(h);
  }, [isOpen, stepIndex, isExploring]);

  // Track BOTH buttonRect and featureRect + strictly block clicks outside allowed regions
  useEffect(() => {
    if (!isOpen || !step) return;

    let rafId = 0;
    let btnObserver: ResizeObserver | null = null;
    let featObserver: ResizeObserver | null = null;
    let boundBtn: Element | null = null;
    let boundFeat: Element | null = null;

    const triggerAdvance = () => {
      if (advancingRef.current) return;
      advancingRef.current = true;
      window.setTimeout(() => {
        if (stepIndex >= steps.length - 1) {
          onComplete();
        } else {
          onStepIndexChange(Math.min(stepIndex + 1, steps.length - 1));
        }
      }, 170);
    };

    const handleGlobalInteraction = (e: Event) => {
      const targetNode = e.target as Node | null;
      if (!targetNode) return;

      // Always allow interacting with the speech bubble (Back / Next / Close)
      if (bubbleRef.current && bubbleRef.current.contains(targetNode)) {
        return;
      }

      const currentBtnEl = resolveButtonElement(step);
      const currentFeatEl = isExploring ? resolveFeatureElement(step) : null;

      // While exploring, allow full native interaction inside the opened feature area!
      if (isExploring && currentFeatEl && currentFeatEl.contains(targetNode)) {
        return;
      }

      // Clicking the spotlighted button
      if (currentBtnEl && currentBtnEl.contains(targetNode)) {
        if (isExploring) {
          // Let them toggle or re-click the button freely while exploring
          return;
        }
        if (step.interceptClick) {
          e.preventDefault();
          e.stopPropagation();
          if (e.type === 'click') {
            triggerAdvance();
          }
          return;
        }
        if (e.type === 'click') {
          if (step.waitForExternalAdvance) {
            // Let the native action run (e.g. file picker); App advances once completed.
            return;
          }
          if (step.revealSelector) {
            // Let the real button click open the feature, then switch into explore mode!
            window.setTimeout(() => {
              setExploredStepId(step.id);
            }, 80);
          } else {
            triggerAdvance();
          }
        }
        return;
      }

      // Block everything outside the allowed region(s) and nudge the spotlight
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'pointerdown' || e.type === 'click') {
        setNudgeCount((c) => c + 1);
      }
    };

    window.addEventListener('pointerdown', handleGlobalInteraction, true);
    window.addEventListener('click', handleGlobalInteraction, true);

    const measure = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });

      const btnEl = resolveButtonElement(step);
      if (btnEl !== boundBtn) {
        btnObserver?.disconnect();
        boundBtn = btnEl;
        if (btnEl) {
          btnEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
          btnObserver = new ResizeObserver(measure);
          btnObserver.observe(btnEl);
        }
      }
      setButtonRect(measureRect(btnEl, PAD));

      const featEl = isExploring ? resolveFeatureElement(step) : null;
      if (featEl !== boundFeat) {
        featObserver?.disconnect();
        boundFeat = featEl;
        if (featEl) {
          featObserver = new ResizeObserver(measure);
          featObserver.observe(featEl);
        }
      }
      setFeatureRect(measureRect(featEl, FEATURE_PAD));
    };

    rafId = window.requestAnimationFrame(measure);
    const t1 = window.setTimeout(measure, 90);
    const t2 = window.setTimeout(measure, 260);
    const t3 = window.setTimeout(measure, 480);

    const onWinChange = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    window.addEventListener('resize', onWinChange);
    window.addEventListener('scroll', onWinChange, true);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onWinChange);
      window.removeEventListener('scroll', onWinChange, true);
      window.removeEventListener('pointerdown', handleGlobalInteraction, true);
      window.removeEventListener('click', handleGlobalInteraction, true);
      btnObserver?.disconnect();
      featObserver?.disconnect();
    };
  }, [isOpen, step, stepIndex, steps.length, isExploring, onComplete, onStepIndexChange]);

  // Escape to exit tour
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onDismiss]);

  if (!isOpen || !step) return null;

  const vw = viewport.w;
  const vh = viewport.h;
  const effectiveW = Math.min(BUBBLE_WIDTH, vw - VIEWPORT_MARGIN * 2);
  const totalCompanionH = bubbleHeight + 12 + MASCOT_HEIGHT;

  const activeFeatureRect = isExploring ? featureRect : null;

  // Position the floating beret character + speech bubble above him cleanly
  const computeCompanionPosition = (): {
    left: number;
    top: number;
    facingLeft: boolean;
  } => {
    const anchor = activeFeatureRect ?? buttonRect;
    const desiredPlacement = isExploring
      ? (step.explorePlacement ?? 'auto')
      : (step.placement ?? 'auto');

    if (!anchor) {
      return {
        left: Math.max(VIEWPORT_MARGIN, vw / 2 - effectiveW / 2),
        top: Math.max(VIEWPORT_MARGIN, vh / 2 - totalCompanionH / 2),
        facingLeft: false,
      };
    }

    // For full main views (Story Bible, Settings, Editorial Letter, Continuity, Grammar),
    // park cleanly in the bottom-right corner so the user can freely read and explore!
    const isLargeMainView = anchor.width > vw * 0.5 && anchor.height > vh * 0.45;
    if (desiredPlacement === 'bottom-right' || (isExploring && isLargeMainView && desiredPlacement === 'auto')) {
      return {
        left: Math.max(VIEWPORT_MARGIN, vw - effectiveW - 24),
        top: Math.max(VIEWPORT_MARGIN, vh - totalCompanionH - 20),
        facingLeft: true,
      };
    }

    const gap = 18;
    const anchorCenterX = anchor.left + anchor.width / 2;
    const anchorCenterY = anchor.top + anchor.height / 2;

    const spaceRight = vw - (anchor.left + anchor.width);
    const spaceLeft = anchor.left;
    const spaceBelow = vh - (anchor.top + anchor.height);
    const spaceAbove = anchor.top;

    let chosen: 'right' | 'left' | 'bottom' | 'top' = 'bottom';
    if (desiredPlacement !== 'auto') {
      chosen = desiredPlacement;
    } else if (anchor.width < 340 && anchor.left > vw * 0.5 && spaceLeft >= effectiveW + gap + VIEWPORT_MARGIN) {
      chosen = 'left';
    } else if (anchor.width < 280 && spaceRight >= effectiveW + gap + VIEWPORT_MARGIN) {
      chosen = 'right';
    } else if (spaceBelow >= totalCompanionH + gap + VIEWPORT_MARGIN) {
      chosen = 'bottom';
    } else if (spaceLeft >= effectiveW + gap + VIEWPORT_MARGIN) {
      chosen = 'left';
    } else if (spaceRight >= effectiveW + gap + VIEWPORT_MARGIN) {
      chosen = 'right';
    } else if (spaceAbove >= totalCompanionH + gap + VIEWPORT_MARGIN) {
      chosen = 'top';
    }

    let left = VIEWPORT_MARGIN;
    let top = VIEWPORT_MARGIN;

    if (chosen === 'right') {
      left = anchor.left + anchor.width + gap;
      top = anchorCenterY - totalCompanionH + MASCOT_HEIGHT * 0.65;
    } else if (chosen === 'left') {
      left = anchor.left - effectiveW - gap;
      top = anchorCenterY - totalCompanionH + MASCOT_HEIGHT * 0.65;
    } else if (chosen === 'top') {
      left = anchorCenterX - effectiveW / 2;
      top = anchor.top - totalCompanionH - gap;
    } else {
      left = anchorCenterX - effectiveW / 2;
      top = anchor.top + anchor.height + gap;
    }

    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - effectiveW - VIEWPORT_MARGIN));
    top = Math.max(VIEWPORT_MARGIN, Math.min(top, vh - totalCompanionH - VIEWPORT_MARGIN));

    const companionCenterX = left + effectiveW / 2;
    const facingLeft = anchorCenterX < companionCenterX - 24;

    return { left, top, facingLeft };
  };

  const pos = computeCompanionPosition();
  const displayedMessage =
    isExploring && step.exploreMessage ? step.exploreMessage : step.message;

  const handleNext = () => {
    // If on a reveal step and still in prompt phase, clicking Next opens the feature to explore first!
    if (step.revealSelector && !isExploring) {
      step.onManualNext?.();
      setExploredStepId(step.id);
      return;
    }
    if (isLast) {
      setExploredStepId(null);
      onComplete();
      return;
    }
    setExploredStepId(null);
    if (!step.revealSelector) {
      step.onManualNext?.();
    }
    onStepIndexChange(Math.min(stepIndex + 1, steps.length - 1));
  };

  const handleBack = () => {
    if (isExploring) {
      setExploredStepId(null);
      return;
    }
    if (isFirst) return;
    setExploredStepId(null);
    onStepIndexChange(Math.max(stepIndex - 1, 0));
  };

  return (
    <div
      className="fixed inset-0 z-[90] pointer-events-none"
      role="dialog"
      aria-modal="true"
      aria-label="Folio Guided Tour"
    >
      <style>{`
        @keyframes fbm-spotlight-pulse {
          0%, 100% { box-shadow: 0 0 0 2px #041068, 0 0 0 6px rgba(191, 241, 254, 0.6); }
          50%      { box-shadow: 0 0 0 2px #041068, 0 0 0 11px rgba(191, 241, 254, 0.22); }
        }
        .fbm-spotlight-ring {
          animation: fbm-spotlight-pulse 1.85s ease-in-out infinite;
        }
        .fbm-feature-ring {
          box-shadow: 0 0 0 2px #041068, 0 0 0 5px rgba(191, 241, 254, 0.45);
        }
        @keyframes fbm-spotlight-nudge {
          0%, 100% { transform: scale(1); }
          35%      { transform: scale(1.04); }
          70%      { transform: scale(0.985); }
        }
        .fbm-spotlight-nudge {
          animation: fbm-spotlight-nudge 280ms ease-out;
        }
      `}</style>

      {/* Full-screen SVG dimmed mask with dynamic cutouts for BOTH button AND opened feature */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-none"
        width={vw}
        height={vh}
        viewBox={`0 0 ${vw} ${vh}`}
        aria-hidden="true"
      >
        <defs>
          <mask id="fbm-dual-spotlight-mask">
            <rect x="0" y="0" width={vw} height={vh} fill="white" />
            {buttonRect ? (
              <rect
                x={buttonRect.left}
                y={buttonRect.top}
                width={buttonRect.width}
                height={buttonRect.height}
                rx="9"
                fill="black"
              />
            ) : null}
            {activeFeatureRect ? (
              <rect
                x={activeFeatureRect.left}
                y={activeFeatureRect.top}
                width={activeFeatureRect.width}
                height={activeFeatureRect.height}
                rx="10"
                fill="black"
              />
            ) : null}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={vw}
          height={vh}
          fill="rgba(12, 11, 9, 0.44)"
          mask="url(#fbm-dual-spotlight-mask)"
        />
      </svg>

      {/* Highlight ring on the button */}
      {buttonRect ? (
        <div
          key={`btn-${step.id}-${nudgeCount}`}
          className={`fixed rounded-lg pointer-events-none transition-all duration-200 ${
            isExploring ? 'fbm-feature-ring' : 'fbm-spotlight-ring'
          } ${!isExploring && nudgeCount > 0 ? 'fbm-spotlight-nudge' : ''}`}
          style={{
            top: buttonRect.top,
            left: buttonRect.left,
            width: buttonRect.width,
            height: buttonRect.height,
          }}
        />
      ) : null}

      {/* Dynamic highlight border around the actual opened feature (panel / bar / main view) */}
      {activeFeatureRect ? (
        <div
          key={`feat-${step.id}-${nudgeCount}`}
          className={`fixed rounded-xl pointer-events-none fbm-feature-ring transition-all duration-200 ${
            nudgeCount > 0 ? 'fbm-spotlight-nudge' : ''
          }`}
          style={{
            top: activeFeatureRect.top,
            left: activeFeatureRect.left,
            width: activeFeatureRect.width,
            height: activeFeatureRect.height,
          }}
        />
      ) : null}

      {/* Floating Beret Character + Speech Bubble Above Him */}
      <div
        className="fixed flex flex-col items-center pointer-events-none"
        style={{
          left: pos.left,
          top: pos.top,
          width: effectiveW,
          transition:
            'left 480ms cubic-bezier(0.22, 1, 0.36, 1), top 480ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <div
          ref={bubbleRef}
          className="relative w-full pointer-events-auto rounded-2xl bg-[var(--bg-card)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-xl px-4 py-3"
        >
          <button
            type="button"
            onClick={onDismiss}
            title="End tour (Esc)"
            className="absolute top-2 right-2 p-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>

          <p className="pr-5 text-[13px] leading-relaxed text-[var(--ink-primary)]">
            {displayedMessage}
          </p>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            {!isFirst || isExploring ? (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Back</span>
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              onClick={handleNext}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer ${
                isExploring
                  ? 'bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
              }`}
            >
              <span>{isLast && (!step.revealSelector || isExploring) ? 'Finish' : 'Next'}</span>
              {!(isLast && (!step.revealSelector || isExploring)) ? (
                <ArrowRight className="w-3 h-3" />
              ) : null}
            </button>
          </div>

          {/* Speech bubble tail pointing straight down to the character */}
          <div
            aria-hidden="true"
            className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-4 h-4 rotate-45 bg-[var(--bg-card)] border-r border-b border-[var(--border-strong)]"
          />
        </div>

        <div className="mt-2.5">
          <FloatingGuideCharacter
            character={step.character ?? 'beret'}
            mood={isExploring ? 'wave' : (step.mood ?? 'point')}
            isWalking={isWalking}
            facingLeft={pos.facingLeft}
          />
        </div>
      </div>
    </div>
  );
};

export default InteractiveWalkthrough;
