import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  cancelActiveAI,
  getAIActivitySnapshot,
  subscribeAIActivity,
} from '../engine/aiClient';

const DEFAULT_AI_CATCHPHRASES: readonly string[] = [
  'Delivering the manuscript…',
  'Polishing up some things…',
  'Walking it over to the editor…',
  'Checking the margins…',
  'Sealing the editorial envelope…',
  'Reading between the lines…',
  'Tucking loose threads together…',
  'Double-checking every chapter…',
  'Sorting the story notes…',
  'Dusting off the footnotes…',
  'Making sure the plot holds water…',
  'Checking character continuity…',
];

function shufflePhrases(phrases: readonly string[]): string[] {
  const copy = [...phrases];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface BeretMailLoaderProps {
  /** Primary status message shown under the animation */
  label?: string;
  /** Optional secondary hint text */
  sublabel?: string;
  /** Cycle through varied literary catchphrases automatically */
  rotatePhrases?: boolean;
  /** Custom phrases to cycle through when rotatePhrases is true */
  phrases?: readonly string[];
  /** Optional width of the animation stage in pixels (default: 420) */
  width?: number;
  /** Render centered as a full-screen loading overlay */
  fullscreen?: boolean;
  /** Optional cancel callback shown as a subtle button below the status text */
  onCancel?: () => void;
  /** Additional classes for the outer wrapper */
  className?: string;
}

/**
 * Chrome-Dino-inspired side-scrolling loading animation featuring the
 * light-blue beret character picking up a letter and delivering it to a mailbox.
 *
 * Uses pure GPU-composited SVG + CSS @keyframes (transform & opacity only)
 * so it stays locked at 60fps+ on native Windows Electron even when the
 * JavaScript thread is busy parsing manuscripts or running analysis.
 */
export const BeretMailLoader: React.FC<BeretMailLoaderProps> = ({
  label = 'Delivering the manuscript…',
  sublabel,
  rotatePhrases = false,
  phrases = DEFAULT_AI_CATCHPHRASES,
  width = 420,
  fullscreen = false,
  onCancel,
  className = '',
}) => {
  const height = Math.round((width * 156) / 420);
  const [deck] = useState<string[]>(() => shufflePhrases(phrases));
  const [phraseIdx, setPhraseIdx] = useState(0);

  useEffect(() => {
    if (!rotatePhrases || deck.length <= 1) return;
    const interval = window.setInterval(() => {
      setPhraseIdx((prev) => (prev + 1) % deck.length);
    }, 3400);
    return () => window.clearInterval(interval);
  }, [rotatePhrases, deck.length]);

  const displayedLabel = rotatePhrases ? (deck[phraseIdx] ?? label) : label;

  return (
    <div
      role="status"
      aria-live="polite"
      className={[
        'flex flex-col items-center justify-center select-none',
        fullscreen
          ? 'fixed inset-0 z-[100] bg-[var(--bg-canvas,#FBF9F5)]/90 backdrop-blur-sm bml-overlay-in'
          : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <style>{`
        /* =====================================================================
           Beret Mail Loader — 5.6s seamless Chrome-Dino-style side-scroller
           Timeline (constant 10px/% ground speed, total scroll = 720px = 2x360):
             0%  -> 26% : Walk to letter (scroll -260px)
            26%  -> 38% : Pause — lean & pick up letter
            38%  -> 66% : Walk carrying letter to mailbox (scroll -280px)
            66%  -> 82% : Pause — drop letter in mailbox, flag flips up!
            82%  -> 100%: Walk onward as mailbox exits left (scroll -180px)
           ===================================================================== */

        .bml-root {
          --bml-dur: 5.6s;
          --bml-ground: var(--ink-muted, #8E877B);
          --bml-cloud: var(--border-strong, rgba(31, 28, 24, 0.14));
          --bml-mailbox-body: #34526B;
          --bml-mailbox-dark: #253D52;
          --bml-mailbox-post: #635D53;
          --bml-flag: #C45238;
          --bml-paper: #FFFDF8;
          --bml-paper-stroke: #041068;
          --bml-seal: #C45238;
        }

        .dark .bml-root {
          --bml-ground: var(--ink-muted, #706A5F);
          --bml-cloud: rgba(242, 236, 224, 0.14);
          --bml-mailbox-body: #5882A6;
          --bml-mailbox-dark: #3B5B77;
          --bml-mailbox-post: #8C8579;
          --bml-flag: #E06E53;
          --bml-paper: #F7F3EA;
          --bml-paper-stroke: #041068;
        }

        /* 1. Scrolling Chrome-Dino horizon track (360px repeating tile, -720px total) */
        .bml-ground-track {
          animation: bml-ground-scroll var(--bml-dur) linear infinite;
          will-change: transform;
        }
        @keyframes bml-ground-scroll {
          0%   { transform: translateX(0px); }
          26%  { transform: translateX(-260px); }
          38%  { transform: translateX(-260px); }
          66%  { transform: translateX(-540px); }
          82%  { transform: translateX(-540px); }
          100% { transform: translateX(-720px); }
        }

        /* 2. Slow parallax clouds in background */
        .bml-clouds {
          animation: bml-cloud-drift 16s linear infinite;
          will-change: transform;
        }
        @keyframes bml-cloud-drift {
          0%   { transform: translateX(0px); }
          100% { transform: translateX(-420px); }
        }

        /* 3. Character body bounce, pickup lean, and happy hop */
        .bml-char-body {
          transform-origin: 124px 118px;
          animation: bml-body-motion var(--bml-dur) ease-in-out infinite;
          will-change: transform;
        }
        @keyframes bml-body-motion {
          /* Walking to letter (steps every ~3.25%) */
          0%   { transform: translateY(0px) rotate(0deg); }
          3%   { transform: translateY(-3px) rotate(1.2deg); }
          6.5% { transform: translateY(0px) rotate(-0.8deg); }
          10%  { transform: translateY(-3px) rotate(1.2deg); }
          13%  { transform: translateY(0px) rotate(-0.8deg); }
          16.5%{ transform: translateY(-3px) rotate(1.2deg); }
          19.5%{ transform: translateY(0px) rotate(-0.8deg); }
          23%  { transform: translateY(-2.5px) rotate(1deg); }
          26%  { transform: translateY(0px) rotate(0deg); }

          /* Lean forward to scoop up letter */
          30%  { transform: translateY(4px) rotate(7deg); }
          33.5%{ transform: translateY(3px) rotate(6deg); }
          36.5%{ transform: translateY(-3.5px) rotate(-2deg); }
          38%  { transform: translateY(0px) rotate(0deg); }

          /* Trotting with letter to mailbox */
          41.5%{ transform: translateY(-3.2px) rotate(1.4deg); }
          45%  { transform: translateY(0px) rotate(-0.8deg); }
          48.5%{ transform: translateY(-3.2px) rotate(1.4deg); }
          52%  { transform: translateY(0px) rotate(-0.8deg); }
          55.5%{ transform: translateY(-3.2px) rotate(1.4deg); }
          59%  { transform: translateY(0px) rotate(-0.8deg); }
          62.5%{ transform: translateY(-2.8px) rotate(1.2deg); }
          66%  { transform: translateY(0px) rotate(0deg); }

          /* Delivering letter & joyful little hop */
          70%  { transform: translateY(1px) rotate(4deg); }
          74%  { transform: translateY(0px) rotate(2deg); }
          77.5%{ transform: translateY(-5.5px) rotate(-2deg); }
          80.5%{ transform: translateY(0px) rotate(0deg); }
          82%  { transform: translateY(0px) rotate(0deg); }

          /* Walking onward */
          85.5%{ transform: translateY(-3px) rotate(1.2deg); }
          89%  { transform: translateY(0px) rotate(-0.8deg); }
          92.5%{ transform: translateY(-3px) rotate(1.2deg); }
          96%  { transform: translateY(0px) rotate(-0.8deg); }
          98.5%{ transform: translateY(-2px) rotate(0.8deg); }
          100% { transform: translateY(0px) rotate(0deg); }
        }

        /* 4. Beret subtle secondary follow-through bob */
        .bml-beret {
          transform-origin: 108px 66px;
          animation: bml-beret-bob var(--bml-dur) ease-in-out infinite;
        }
        @keyframes bml-beret-bob {
          0%, 26%, 38%, 66%, 82%, 100% { transform: rotate(0deg); }
          30%  { transform: rotate(-4deg); }
          36.5%{ transform: rotate(3.5deg); }
          77.5%{ transform: rotate(-5deg); }
          80.5%{ transform: rotate(2deg); }
        }

        /* 5. Cute occasional eye blink */
        .bml-eyes {
          transform-origin: 127px 79px;
          animation: bml-blink var(--bml-dur) linear infinite;
        }
        @keyframes bml-blink {
          0%, 18%, 20%, 54%, 56%, 100% { transform: scaleY(1); }
          19%, 55% { transform: scaleY(0.12); }
        }

        /* 6. Chrome-Dino-style alternating legs (planted during pauses!) */
        .bml-leg-left {
          transform-origin: 117px 104px;
          animation: bml-leg-l var(--bml-dur) linear infinite;
        }
        .bml-leg-right {
          transform-origin: 134px 104px;
          animation: bml-leg-r var(--bml-dur) linear infinite;
        }
        @keyframes bml-leg-l {
          /* Walk 1: 0% -> 26% */
          0%   { transform: rotate(18deg) translateY(0px); }
          3.25%{ transform: rotate(-16deg) translateY(-3px); }
          6.5% { transform: rotate(18deg) translateY(0px); }
          9.75%{ transform: rotate(-16deg) translateY(-3px); }
          13%  { transform: rotate(18deg) translateY(0px); }
          16.25%{ transform: rotate(-16deg) translateY(-3px); }
          19.5%{ transform: rotate(18deg) translateY(0px); }
          22.75%{ transform: rotate(-14deg) translateY(-2.5px); }
          26%  { transform: rotate(0deg) translateY(0px); }
          /* Pause 1: 26% -> 38% */
          38%  { transform: rotate(0deg) translateY(0px); }
          /* Walk 2: 38% -> 66% */
          41.5%{ transform: rotate(-17deg) translateY(-3px); }
          45%  { transform: rotate(18deg) translateY(0px); }
          48.5%{ transform: rotate(-17deg) translateY(-3px); }
          52%  { transform: rotate(18deg) translateY(0px); }
          55.5%{ transform: rotate(-17deg) translateY(-3px); }
          59%  { transform: rotate(18deg) translateY(0px); }
          62.5%{ transform: rotate(-14deg) translateY(-2.5px); }
          66%  { transform: rotate(0deg) translateY(0px); }
          /* Pause 2: 66% -> 82% (with tiny hop at 77.5%) */
          75%  { transform: rotate(0deg) translateY(0px); }
          77.5%{ transform: rotate(10deg) translateY(-4px); }
          80.5%{ transform: rotate(0deg) translateY(0px); }
          82%  { transform: rotate(0deg) translateY(0px); }
          /* Walk 3: 82% -> 100% */
          85.5%{ transform: rotate(-16deg) translateY(-3px); }
          89%  { transform: rotate(18deg) translateY(0px); }
          92.5%{ transform: rotate(-16deg) translateY(-3px); }
          96%  { transform: rotate(18deg) translateY(0px); }
          98.5%{ transform: rotate(6deg) translateY(-1px); }
          100% { transform: rotate(18deg) translateY(0px); }
        }
        @keyframes bml-leg-r {
          /* Walk 1: opposite phase */
          0%   { transform: rotate(-16deg) translateY(-3px); }
          3.25%{ transform: rotate(18deg) translateY(0px); }
          6.5% { transform: rotate(-16deg) translateY(-3px); }
          9.75%{ transform: rotate(18deg) translateY(0px); }
          13%  { transform: rotate(-16deg) translateY(-3px); }
          16.25%{ transform: rotate(18deg) translateY(0px); }
          19.5%{ transform: rotate(-16deg) translateY(-3px); }
          22.75%{ transform: rotate(16deg) translateY(0px); }
          26%  { transform: rotate(0deg) translateY(0px); }
          /* Pause 1 */
          38%  { transform: rotate(0deg) translateY(0px); }
          /* Walk 2 */
          41.5%{ transform: rotate(18deg) translateY(0px); }
          45%  { transform: rotate(-17deg) translateY(-3px); }
          48.5%{ transform: rotate(18deg) translateY(0px); }
          52%  { transform: rotate(-17deg) translateY(-3px); }
          55.5%{ transform: rotate(18deg) translateY(0px); }
          59%  { transform: rotate(-17deg) translateY(-3px); }
          62.5%{ transform: rotate(16deg) translateY(0px); }
          66%  { transform: rotate(0deg) translateY(0px); }
          /* Pause 2 */
          75%  { transform: rotate(0deg) translateY(0px); }
          77.5%{ transform: rotate(-10deg) translateY(-4px); }
          80.5%{ transform: rotate(0deg) translateY(0px); }
          82%  { transform: rotate(0deg) translateY(0px); }
          /* Walk 3 */
          85.5%{ transform: rotate(18deg) translateY(0px); }
          89%  { transform: rotate(-16deg) translateY(-3px); }
          92.5%{ transform: rotate(18deg) translateY(0px); }
          96%  { transform: rotate(-16deg) translateY(-3px); }
          98.5%{ transform: rotate(-6deg) translateY(-1.5px); }
          100% { transform: rotate(-16deg) translateY(-3px); }
        }

        /* 7. Arms: right arm reaches down to pick up, holds letter, slides into mailbox */
        .bml-arm-right {
          transform-origin: 145px 81px;
          animation: bml-arm-r-anim var(--bml-dur) ease-in-out infinite;
        }
        @keyframes bml-arm-r-anim {
          0%, 24% { transform: rotate(0deg); }
          /* Reach down to scoop letter */
          30.5%   { transform: rotate(62deg); }
          33.5%   { transform: rotate(56deg); }
          /* Lift letter up into carry position */
          37.5%, 66% { transform: rotate(16deg); }
          /* Reach forward to slide letter into mailbox */
          72%     { transform: rotate(24deg) translateX(4px); }
          76%     { transform: rotate(-14deg); }
          /* Cheerful wave/rest */
          82%, 100% { transform: rotate(0deg); }
        }

        .bml-arm-left {
          transform-origin: 109px 84px;
          animation: bml-arm-l-anim var(--bml-dur) ease-in-out infinite;
        }
        @keyframes bml-arm-l-anim {
          0%, 26%, 38%, 66%, 82%, 100% { transform: rotate(0deg); }
          13%, 52%, 91% { transform: rotate(7deg); }
          30.5% { transform: rotate(-14deg); }
          77.5% { transform: rotate(16deg); }
        }

        /* 8. Letter lifecycle:
              0%->26%: rests on ground scrolling from x=422 to x=162
             26%->38%: scooped up from ground (162, 117) to carried hand (162, 79)
             38%->66%: carried smoothly with gentle walk bob
             66%->74%: slides forward into mailbox slot (193, 76) and vanishes inside
             74%->100%: hidden until next loop
        */
        .bml-letter {
          transform-origin: 0px 0px;
          animation: bml-letter-path var(--bml-dur) linear infinite;
          will-change: transform, opacity;
        }
        @keyframes bml-letter-path {
          0%     { transform: translate(422px, 116px) rotate(-4deg); opacity: 1; }
          26%    { transform: translate(162px, 116px) rotate(-4deg); opacity: 1; }
          31%    { transform: translate(162px, 116px) rotate(-4deg); opacity: 1; }
          33.5%  { transform: translate(163px, 108px) rotate(-10deg); opacity: 1; }
          37%    { transform: translate(162px, 77px)  rotate(-8deg); opacity: 1; }
          38%    { transform: translate(162px, 80px)  rotate(-6deg); opacity: 1; }

          /* Carried bob in sync with steps */
          41.5%  { transform: translate(162px, 77px)  rotate(-4deg); opacity: 1; }
          45%    { transform: translate(162px, 80px)  rotate(-7deg); opacity: 1; }
          48.5%  { transform: translate(162px, 77px)  rotate(-4deg); opacity: 1; }
          52%    { transform: translate(162px, 80px)  rotate(-7deg); opacity: 1; }
          55.5%  { transform: translate(162px, 77px)  rotate(-4deg); opacity: 1; }
          59%    { transform: translate(162px, 80px)  rotate(-7deg); opacity: 1; }
          62.5%  { transform: translate(162px, 77.5px) rotate(-5deg); opacity: 1; }
          66%    { transform: translate(162px, 80px)  rotate(-6deg); opacity: 1; }

          /* Slide into open mailbox */
          69.5%  { transform: translate(166px, 78px)  rotate(-2deg); opacity: 1; }
          73.5%  { transform: translate(190px, 77px)  rotate(0deg) scale(0.86); opacity: 1; }
          75.5%  { transform: translate(198px, 77px)  rotate(0deg) scale(0.65); opacity: 0; }
          99.9%  { transform: translate(198px, 77px)  rotate(0deg) scale(0.65); opacity: 0; }
          100%   { transform: translate(422px, 116px) rotate(-4deg); opacity: 0; }
        }

        /* 9. Mailbox scrolling in from off-screen right at 38%->66%, pausing 66%->82%, exiting left 82%->100% */
        .bml-mailbox {
          animation: bml-mailbox-move var(--bml-dur) linear infinite;
          will-change: transform, opacity;
        }
        @keyframes bml-mailbox-move {
          0%, 37.9% { transform: translateX(462px); opacity: 0; }
          38%       { transform: translateX(462px); opacity: 1; }
          66%       { transform: translateX(182px); opacity: 1; }
          82%       { transform: translateX(182px); opacity: 1; }
          100%      { transform: translateX(2px);   opacity: 1; }
        }

        /* 10. Mailbox door flap swings open to receive letter, then snaps shut */
        .bml-mailbox-door {
          transform-origin: 4px 86px;
          animation: bml-door-swing var(--bml-dur) ease-in-out infinite;
        }
        @keyframes bml-door-swing {
          0%, 66.5% { transform: rotate(0deg); }
          69.5%, 75.5% { transform: rotate(-92deg); }
          77.5%, 100%  { transform: rotate(0deg); }
        }

        /* 11. Mailbox red flag flips up proudly once letter is inside */
        .bml-mailbox-flag {
          transform-origin: 22px 76px;
          animation: bml-flag-pop var(--bml-dur) cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
        }
        @keyframes bml-flag-pop {
          0%, 75.5% { transform: rotate(90deg); }
          80%, 100% { transform: rotate(0deg); }
        }

        /* 12. Celebratory sparkles above mailbox when flag pops up */
        .bml-sparkles {
          transform-origin: 20px 58px;
          animation: bml-sparkle-pop var(--bml-dur) ease-out infinite;
        }
        @keyframes bml-sparkle-pop {
          0%, 76% { opacity: 0; transform: scale(0.4) translateY(4px); }
          78.5%   { opacity: 1; transform: scale(1.08) translateY(-2px); }
          83%     { opacity: 0; transform: scale(1.25) translateY(-7px); }
          100%    { opacity: 0; transform: scale(1.25) translateY(-7px); }
        }

        /* Smooth overlay & catchphrase fade-in */
        .bml-overlay-in {
          animation: bml-fade-in 200ms ease-out both;
        }
        .bml-phrase-fade {
          animation: bml-phrase-in 320ms ease-out both;
        }
        @keyframes bml-fade-in {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes bml-phrase-in {
          from { opacity: 0; transform: translateY(3px); }
          to   { opacity: 1; transform: translateY(0); }
        }

        /* Respect Windows "Show animations in Windows" accessibility setting */
        @media (prefers-reduced-motion: reduce) {
          .bml-ground-track,
          .bml-clouds,
          .bml-char-body,
          .bml-beret,
          .bml-eyes,
          .bml-leg-left,
          .bml-leg-right,
          .bml-arm-right,
          .bml-arm-left,
          .bml-letter,
          .bml-mailbox,
          .bml-mailbox-door,
          .bml-mailbox-flag,
          .bml-sparkles {
            animation-duration: 0.001ms !important;
            animation-iteration-count: 1 !important;
          }
        }
      `}</style>

      <svg
        className="bml-root overflow-visible"
        width={width}
        height={height}
        viewBox="0 0 420 156"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          {/* Soft horizontal edge fade so the Dino-style horizon blends cleanly into any canvas */}
          <linearGradient id="bml-edge-fade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="white" stopOpacity="0" />
            <stop offset="9%" stopColor="white" stopOpacity="1" />
            <stop offset="91%" stopColor="white" stopOpacity="1" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <mask id="bml-stage-mask">
            <rect x="0" y="0" width="420" height="156" fill="url(#bml-edge-fade)" />
          </mask>

          {/* Subtle crescent shadow clip matching original character shading */}
          <clipPath id="bml-body-clip">
            <path d="M123.5 60.5 C135.5 60.5 145.5 70.2 146 83.2 C146.5 96.5 137.5 104.2 124.2 104.2 C109.2 104.2 101.8 95.8 102.2 82.8 C102.6 71.5 111.5 60.5 123.5 60.5 Z" />
          </clipPath>
        </defs>

        <g mask="url(#bml-stage-mask)">
          {/* Minimal Chrome-Dino style drifting background clouds */}
          <g className="bml-clouds" stroke="var(--bml-cloud)" strokeWidth="1.5" strokeLinecap="round">
            {[0, 420].map((offset) => (
              <g key={offset} transform={`translate(${offset}, 0)`}>
                <path d="M58 34 h22 c3 0 5-2 5-4.5 c0-2.4-1.8-4.3-4.2-4.5 c-0.8-3.6-4-6.2-7.8-6.2 c-3.5 0-6.5 2.2-7.6 5.4 c-0.8-0.3-1.6-0.4-2.4-0.4 c-3.2 0-5.8 2.4-6 5.5 c-2.2 0.4-3.8 2.2-3.8 4.4 c0 0.1 0 0.2 0 0.3 h4.8 z" />
                <path d="M242 24 h18 c2.4 0 4.2-1.6 4.2-3.7 c0-2-1.5-3.6-3.5-3.7 c-0.7-2.9-3.3-5-6.4-5 c-2.9 0-5.4 1.8-6.2 4.4 c-2.5 0.2-4.5 2.1-4.7 4.5 c-1.8 0.3-3.1 1.7-3.1 3.5 h1.7 z" />
                <path d="M358 42 h16 c2.1 0 3.6-1.4 3.6-3.2 c0-1.7-1.3-3.1-3-3.2 c-0.6-2.5-2.8-4.3-5.4-4.3 c-2.5 0-4.6 1.5-5.3 3.8 c-2.1 0.1-3.8 1.8-4 3.8 c-1.5 0.3-2.6 1.5-2.6 3.1 h0.7 z" />
              </g>
            ))}
          </g>

          {/* Chrome-Dino horizon line + scrolling pebbles, dashes, and ground bumps */}
          <line
            x1="0"
            y1="126"
            x2="420"
            y2="126"
            stroke="var(--bml-ground)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />

          <g className="bml-ground-track" stroke="var(--bml-ground)" strokeLinecap="round" fill="none">
            {[0, 360, 720].map((tileX) => (
              <g key={tileX} transform={`translate(${tileX}, 0)`}>
                {/* Little Dino-style ground humps */}
                <path d="M44 126 Q50 121.5 56 126" strokeWidth="1.4" fill="var(--bg-canvas, #FBF9F5)" />
                <path d="M214 126 Q218 123 222 126" strokeWidth="1.4" fill="var(--bg-canvas, #FBF9F5)" />
                <path d="M312 126 Q319 121.5 326 126" strokeWidth="1.4" fill="var(--bg-canvas, #FBF9F5)" />

                {/* Scattered pebbles & dashes below horizon */}
                <line x1="18" y1="132" x2="26" y2="132" strokeWidth="1.3" />
                <circle cx="40" cy="136" r="1" fill="var(--bml-ground)" stroke="none" />
                <line x1="72" y1="133" x2="88" y2="133" strokeWidth="1.3" />
                <circle cx="104" cy="131" r="1" fill="var(--bml-ground)" stroke="none" />
                <line x1="126" y1="136" x2="136" y2="136" strokeWidth="1.2" />
                <circle cx="154" cy="132" r="1.1" fill="var(--bml-ground)" stroke="none" />
                <line x1="176" y1="134" x2="196" y2="134" strokeWidth="1.3" />
                <circle cx="212" cy="137" r="0.9" fill="var(--bml-ground)" stroke="none" />
                <line x1="238" y1="131.5" x2="248" y2="131.5" strokeWidth="1.3" />
                <circle cx="266" cy="135" r="1.1" fill="var(--bml-ground)" stroke="none" />
                <line x1="286" y1="133" x2="302" y2="133" strokeWidth="1.2" />
                <circle cx="336" cy="132" r="1" fill="var(--bml-ground)" stroke="none" />
                <line x1="346" y1="136" x2="354" y2="136" strokeWidth="1.2" />
              </g>
            ))}
          </g>

          {/* ===============================================================
              MAILBOX (scrolls in from right, opens, receives letter, flag pops)
              Local origin x=0 sits at mailbox front edge, ground at y=126
             =============================================================== */}
          <g className="bml-mailbox">
            {/* Wooden/slate post */}
            <rect x="14" y="88" width="5.5" height="38" rx="1.5" fill="var(--bml-mailbox-post)" />
            {/* Tiny ground shadow under post */}
            <ellipse cx="17" cy="126" rx="8" ry="1.6" fill="var(--bml-ground)" opacity="0.28" />

            {/* Mailbox arched body */}
            <path
              d="M4 88 V73 C4 66 9.5 61 16.5 61 H33 C37.5 61 41 64.5 41 69 V88 H4 Z"
              fill="var(--bml-mailbox-body)"
            />
            {/* Dark interior opening (visible when front door swings down) */}
            <path
              d="M4 88 V73 C4 67.8 7.5 64 11.5 64 C14.5 64 16 67 16 73 V88 H4 Z"
              fill="var(--bml-mailbox-dark)"
            />
            {/* Subtle highlight ridge along top */}
            <path
              d="M15 64 H32.5 C35 64 37.5 66 38 68.5"
              stroke="white"
              strokeOpacity="0.22"
              strokeWidth="1.4"
              strokeLinecap="round"
            />

            {/* Swinging front door flap */}
            <g className="bml-mailbox-door">
              <path
                d="M4 88 V73 C4 67.5 6.8 63.5 9.2 63.5 C10.4 63.5 11.2 65 11.2 68 V88 H4 Z"
                fill="var(--bml-mailbox-body)"
                stroke="var(--bml-mailbox-dark)"
                strokeWidth="1"
              />
              {/* Tiny door knob */}
              <circle cx="6.2" cy="74" r="1.2" fill="var(--bml-paper)" />
            </g>

            {/* Red mailbox flag */}
            <g className="bml-mailbox-flag">
              <line
                x1="22"
                y1="76"
                x2="22"
                y2="56"
                stroke="var(--bml-flag)"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path d="M22 55.5 H31 V61.5 H22 Z" fill="var(--bml-flag)" />
              <circle cx="22" cy="76" r="2" fill="var(--bml-mailbox-dark)" />
            </g>

            {/* Celebratory sparkle ticks when flag pops up */}
            <g className="bml-sparkles" stroke="var(--bml-flag)" strokeWidth="1.6" strokeLinecap="round">
              <line x1="20" y1="49" x2="20" y2="43" />
              <line x1="12" y1="53" x2="8" y2="49" />
              <line x1="29" y1="52" x2="34" y2="48" />
            </g>
          </g>

          {/* ===============================================================
              CHARACTER — Exact vector match to uploaded beret character
              Colors sampled directly from original image:
                Body: #BFF1FE  |  Body shadow: #B5ECFB
                Beret: #041068 |  Beret shadow: #000A54
                Eyes/Smile/Arms: #041068  |  Legs: #0A0D18
             =============================================================== */}
          <g>
            {/* Soft contact shadow on the horizon line */}
            <ellipse cx="125" cy="126.2" rx="18" ry="2.2" fill="var(--bml-ground)" opacity="0.22" />

            {/* Alternating legs (behind body bottom) */}
            <path
              className="bml-leg-left"
              d="M117.5 103.5 C118.2 111 117.2 118.5 114.6 125.2"
              stroke="#0A0D18"
              strokeWidth="1.35"
              strokeLinecap="round"
              fill="none"
            />
            <path
              className="bml-leg-right"
              d="M134.8 103.5 C136.6 110.5 137.8 118.2 138.8 125.2"
              stroke="#0A0D18"
              strokeWidth="1.35"
              strokeLinecap="round"
              fill="none"
            />

            {/* Main animated body + face + beret + arms */}
            <g className="bml-char-body">
              {/* Right arm (behind letter when carrying, sweeps to pick up & deliver) */}
              <path
                className="bml-arm-right"
                d="M145.6 81.2 C151.2 79.8 155.2 75.5 156.4 69.2"
                stroke="#041068"
                strokeWidth="1.3"
                strokeLinecap="round"
                fill="none"
              />

              {/* Light-blue blob body (#BFF1FE) */}
              <path
                d="M123.5 60.5 C135.5 60.5 145.5 70.2 146 83.2 C146.5 96.5 137.5 104.2 124.2 104.2 C109.2 104.2 101.8 95.8 102.2 82.8 C102.6 71.5 111.5 60.5 123.5 60.5 Z"
                fill="#BFF1FE"
              />

              {/* Subtle crescent inner shading along bottom-left (#B5ECFB) */}
              <g clipPath="url(#bml-body-clip)">
                <path
                  d="M101 76 C103.5 91.5 113.5 101.2 132 102.4 C139 102.8 144 101.5 147 99 L147 108 L99 108 Z"
                  fill="#B5ECFB"
                />
              </g>

              {/* Left arm (starts slightly inside left body contour, curving out & up) */}
              <path
                className="bml-arm-left"
                d="M109.8 84.4 C104.5 87.2 99.6 86.4 95.8 83.2"
                stroke="#041068"
                strokeWidth="1.3"
                strokeLinecap="round"
                fill="none"
              />

              {/* Eyes (exact tilt & spacing from original) */}
              <g className="bml-eyes">
                <ellipse
                  cx="120.2"
                  cy="79.5"
                  rx="1.25"
                  ry="1.75"
                  transform="rotate(-8 120.2 79.5)"
                  fill="#041068"
                />
                <ellipse
                  cx="134.5"
                  cy="77.2"
                  rx="1.25"
                  ry="1.75"
                  transform="rotate(-8 134.5 77.2)"
                  fill="#041068"
                />
              </g>

              {/* Tiny delicate curved smile */}
              <path
                d="M126.6 82.0 C127.8 82.5 129.0 81.8 129.4 80.7"
                stroke="#041068"
                strokeWidth="1.05"
                strokeLinecap="round"
                fill="none"
              />

              {/* Navy beret (#041068) with darker underside band (#000A54) & curved nub */}
              <g className="bml-beret">
                {/* Beret stem / nub */}
                <path
                  d="M105.8 61.8 C103.6 60.4 101.8 60.5 101.5 59.3 C101.3 58.3 102.9 57.6 104.5 58.8 C105.4 59.5 106.2 60.4 107.2 61.1 Z"
                  fill="#041068"
                />
                {/* Main beret cap */}
                <path
                  d="M102.2 75.5 C99.4 73.2 100.4 66.2 105.2 61.2 C110.2 56.0 118.2 53.8 121.0 56.2 C123.2 58.1 121.0 61.6 116.4 66.2 C111.5 71.1 105.4 77.8 102.2 75.5 Z"
                  fill="#041068"
                />
                {/* Underside shadow band (#000A54) */}
                <path
                  d="M101.4 74.6 C100.1 72.8 100.5 70.1 101.5 68.5 C103.5 71.8 108.5 70.5 113.6 66.2 C115.4 64.7 116.6 63.4 117.4 62.4 C113.5 67.6 106.6 76.2 102.4 75.6 C102.0 75.5 101.7 75.1 101.4 74.6 Z"
                  fill="#000A54"
                />
              </g>
            </g>
          </g>

          {/* ===============================================================
              THE LETTER (envelope with crisp V-fold & tiny wax seal)
             =============================================================== */}
          <g className="bml-letter">
            <rect
              x="-9.5"
              y="-6.5"
              width="19"
              height="13"
              rx="1.8"
              fill="var(--bml-paper)"
              stroke="var(--bml-paper-stroke)"
              strokeWidth="1.2"
            />
            <path
              d="M-9 -5.8 L0 1.2 L9 -5.8"
              stroke="var(--bml-paper-stroke)"
              strokeWidth="1.15"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <circle cx="0" cy="1.2" r="1.8" fill="var(--bml-seal)" />
          </g>
        </g>
      </svg>

      {displayedLabel && (
        <p
          key={displayedLabel}
          className="mt-3 text-base font-serif-book tracking-wide text-[var(--ink-primary,#1F1C18)] bml-phrase-fade"
        >
          {displayedLabel}
        </p>
      )}
      {sublabel && (
        <p className="mt-1 text-xs text-[var(--ink-muted,#938C80)]">
          {sublabel}
        </p>
      )}
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="mt-5 px-3 py-1 rounded-md border border-[var(--border-strong,rgba(31,28,24,0.16))] text-xs text-[var(--ink-secondary,#635D53)] hover:text-[var(--ink-primary,#1F1C18)] hover:bg-[var(--hover,rgba(31,28,24,0.045))] transition-colors cursor-pointer"
        >
          Cancel
        </button>
      )}
    </div>
  );
};

/**
 * Automatically overlays the entire app whenever any AI call in `aiClient` is active.
 */
export const GlobalAILoadingOverlay: React.FC = () => {
  const { activeCount, canCancel } = useSyncExternalStore(
    subscribeAIActivity,
    getAIActivitySnapshot,
    getAIActivitySnapshot
  );

  if (activeCount <= 0) return null;

  return (
    <BeretMailLoader
      fullscreen
      rotatePhrases
      width={440}
      onCancel={canCancel ? cancelActiveAI : undefined}
    />
  );
};

export default BeretMailLoader;
