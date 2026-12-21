import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import beretBodyImg from '../assets/characters/beret_body.png';
import cheerleaderBodyImg from '../assets/characters/cheerleader_body.png';
import chefBodyImg from '../assets/characters/chef_body.png';
import chefCheeseImg from '../assets/characters/chef_cheese.png';
import pomLeftImg from '../assets/characters/pom_left.png';
import pomRightImg from '../assets/characters/pom_right.png';
import { CHARACTER_CATCHPHRASES } from '../data/characterCast';
import {
  cancelActiveAI,
  getAIActivitySnapshot,
  subscribeAIActivity,
} from '../engine/aiClient';

export interface BeretMailLoaderProps {
  /** Primary status message shown under the animation */
  label?: string;
  /** Optional secondary hint text */
  sublabel?: string;
  /** Cycle through varied cast catchphrases automatically */
  rotatePhrases?: boolean;
  /** Custom phrases to cycle through when rotatePhrases is true */
  phrases?: readonly string[];
  /** Width of the animation stage in pixels (default: 680) */
  width?: number;
  /** Render centered as a full-screen loading overlay */
  fullscreen?: boolean;
  /** Optional cancel callback shown as a subtle button below the status text */
  onCancel?: () => void;
  /** Additional classes for the outer wrapper */
  className?: string;
}

const ALL_PARADE_PHRASES: readonly string[] = [
  ...CHARACTER_CATCHPHRASES.beret.slice(0, 4),
  ...CHARACTER_CATCHPHRASES.chef.slice(0, 4),
  ...CHARACTER_CATCHPHRASES.cheerleader.slice(0, 4),
];

function shufflePhrases(phrases: readonly string[]): string[] {
  const copy = [...phrases];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// =============================================================================
// World Geometry & Physics Constants (viewBox: 640 x 244, ground horizon: y=194)
// Extra vertical headroom so the taller French Chef clears rocks comfortably.
// =============================================================================
const STAGE_W = 640;
const STAGE_H = 244;
const GROUND_Y = 194;
const LOOP_LEN = 1800; // 5 x 360px ground tiles -> 100% seamless wrap
const WALK_SPEED = 165; // px/sec

// Character horizontal formation (Beret leads in front, Cheerleader second, tall Chef third)
const CHAR_X = {
  beret: 282,
  cheerleader: 192,
  chef: 102,
} as const;

// World object X positions (screenX = wrapScreenX(objX, worldX))
const ROCK1_X = 470;
const LETTER_X = 804; // arrives at x=324 (right in front of Beret at 282) when worldX=480
const PICKUP_WORLD_X = 480;
const PICKUP_DURATION = 1.2;

const BRIDGE_START_X = 970;
const BRIDGE_WIDTH = 190; // spans 970..1160
const BRIDGE_ARCH_H = 18;

const ROCK2_X = 1380;

const MAILBOX_X = 1726; // arrives at x=326 (right in front of Beret at 282) when worldX=1400
const DELIVERY_WORLD_X = 1400;
const DELIVERY_DURATION = 1.48;

const ROCK_JUMP_HALF_W = 48;
const ROCK_JUMP_H = 40;

function wrapScreenX(worldObjX: number, worldX: number): number {
  let dx = (worldObjX - worldX) % LOOP_LEN;
  if (dx < -320) dx += LOOP_LEN;
  if (dx > LOOP_LEN - 320) dx -= LOOP_LEN;
  return dx;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

interface CharacterKinematics {
  y: number;
  surfaceY: number;
  rot: number;
  shadowScale: number;
  inAir: boolean;
  jumpProgress: number; // 0 on ground, 0..1 peak in air
  legLeftRot: number;
  legRightRot: number;
  legLeftLift: number;
  legRightLift: number;
}

function computeCharacterKinematics(
  charX: number,
  worldX: number,
  walkPhase: number,
  walkBlend: number,
  phaseOffset: number,
  bounceScale: number,
  celebrateJump: number,
  jumpStrideDeg = 26
): CharacterKinematics {
  // 1. Parabolic jump over Rock 1 or Rock 2
  let jumpY = 0;
  let jumpRot = 0;
  let inAir = false;
  let jumpProgress = 0;

  for (const rockWorldX of [ROCK1_X, ROCK2_X]) {
    const rockScreenX = wrapScreenX(rockWorldX, worldX);
    const dx = rockScreenX - charX;
    if (Math.abs(dx) < ROCK_JUMP_HALF_W) {
      const u = dx / ROCK_JUMP_HALF_W; // +1 takeoff -> 0 apex -> -1 landing
      jumpProgress = 1 - u * u;
      jumpY = -ROCK_JUMP_H * jumpProgress;
      jumpRot = -u * 7.5;
      inAir = true;
      break;
    }
  }

  // 2. Smooth arch elevation over the wooden bridge
  let bridgeY = 0;
  let bridgeSlopeRot = 0;
  const bridgeScreenStart = wrapScreenX(BRIDGE_START_X, worldX);
  const bx = charX - bridgeScreenStart;
  if (bx >= 0 && bx <= BRIDGE_WIDTH) {
    const u = bx / BRIDGE_WIDTH;
    bridgeY = -BRIDGE_ARCH_H * Math.sin(Math.PI * u);
    bridgeSlopeRot = -Math.cos(Math.PI * u) * 5.2;
  }

  // 3. Stride bob (smoothly fades out when paused or mid-jump)
  const p = walkPhase + phaseOffset;
  const airDamp = inAir ? 0 : 1;
  const strideBob = -Math.abs(Math.sin(p)) * (4.6 * bounceScale) * walkBlend * airDamp;
  const strideTilt = Math.sin(p) * (2.6 * bounceScale) * walkBlend * airDamp;

  // 4. Articulated legs (alternating walk swing on ground, expressive tuck/kick in air!)
  let legLeftRot = Math.sin(p) * 24 * walkBlend;
  let legRightRot = -Math.sin(p) * 24 * walkBlend;
  let legLeftLift = -Math.max(0, -Math.sin(p)) * 3.5 * walkBlend;
  let legRightLift = -Math.max(0, Math.sin(p)) * 3.5 * walkBlend;

  if (inAir) {
    const j = Math.min(1, jumpProgress * 1.45);
    legLeftRot = jumpStrideDeg * j;
    legRightRot = -jumpStrideDeg * j;
    legLeftLift = -4 * j;
    legRightLift = -5 * j;
  } else if (celebrateJump < -1.5) {
    const cj = Math.min(1, -celebrateJump / 11);
    legLeftRot = 16 * cj;
    legRightRot = -16 * cj;
    legLeftLift = -2.5 * cj;
    legRightLift = -2.5 * cj;
  }

  const totalY = bridgeY + jumpY + strideBob + celebrateJump;
  const totalRot = bridgeSlopeRot + jumpRot + strideTilt;

  const heightAboveSurface = Math.max(0, -(jumpY + strideBob + celebrateJump));
  const shadowScale = Math.max(0.45, 1 - heightAboveSurface / 76);

  return {
    y: totalY,
    surfaceY: bridgeY,
    rot: totalRot,
    shadowScale,
    inAir,
    jumpProgress,
    legLeftRot,
    legRightRot,
    legLeftLift,
    legRightLift,
  };
}

/**
 * Larger Chrome-Dino-inspired loading animation featuring all three Folio
 * characters with articulated legs & arms:
 *  - Beret leads in front, reaching down to pick up the letter & deliver it
 *  - Cheerleader bounces behind, shaking her pastel-blue pom-poms
 *  - Taller French Chef strides at the back, periodically raising his Swiss cheese to smell it
 */
export const BeretMailLoader: React.FC<BeretMailLoaderProps> = ({
  label = 'Delivering the manuscript…',
  sublabel,
  rotatePhrases = false,
  phrases,
  width = 680,
  fullscreen = false,
  onCancel,
  className = '',
}) => {
  const height = Math.round((width * STAGE_H) / STAGE_W);
  const [deck] = useState<string[]>(() =>
    shufflePhrases(phrases ?? ALL_PARADE_PHRASES)
  );
  const [phraseIdx, setPhraseIdx] = useState(0);

  // Direct SVG refs updated at 60/120fps via requestAnimationFrame (zero React re-renders!)
  const cloudsRef = useRef<SVGGElement | null>(null);
  const groundRef = useRef<SVGGElement | null>(null);
  const bridgeGroupRef = useRef<SVGGElement | null>(null);
  const waterWave1Ref = useRef<SVGPathElement | null>(null);
  const waterWave2Ref = useRef<SVGPathElement | null>(null);
  const rock1Ref = useRef<SVGGElement | null>(null);
  const rock2Ref = useRef<SVGGElement | null>(null);
  const mailboxGroupRef = useRef<SVGGElement | null>(null);
  const mailboxDoorRef = useRef<SVGGElement | null>(null);
  const mailboxFlagRef = useRef<SVGGElement | null>(null);
  const sparklesRef = useRef<SVGGElement | null>(null);
  const letterRef = useRef<SVGGElement | null>(null);

  // Beret articulated rig refs
  const beretGroupRef = useRef<SVGGElement | null>(null);
  const beretBodyRef = useRef<SVGGElement | null>(null);
  const beretLegLRef = useRef<SVGPathElement | null>(null);
  const beretLegRRef = useRef<SVGPathElement | null>(null);
  const beretArmLRef = useRef<SVGGElement | null>(null);
  const beretArmRRef = useRef<SVGGElement | null>(null);
  const beretShadowRef = useRef<SVGEllipseElement | null>(null);

  // Cheerleader articulated rig refs
  const cheerGroupRef = useRef<SVGGElement | null>(null);
  const cheerBodyRef = useRef<SVGGElement | null>(null);
  const cheerLegLRef = useRef<SVGPathElement | null>(null);
  const cheerLegRRef = useRef<SVGPathElement | null>(null);
  const cheerArmLRef = useRef<SVGGElement | null>(null);
  const cheerArmRRef = useRef<SVGGElement | null>(null);
  const cheerShadowRef = useRef<SVGEllipseElement | null>(null);

  // French Chef articulated rig refs (taller + periodic cheese sniff!)
  const chefGroupRef = useRef<SVGGElement | null>(null);
  const chefBodyRef = useRef<SVGGElement | null>(null);
  const chefLegLRef = useRef<SVGPathElement | null>(null);
  const chefLegRRef = useRef<SVGPathElement | null>(null);
  const chefArmLRef = useRef<SVGGElement | null>(null);
  const chefArmRRef = useRef<SVGGElement | null>(null);
  const chefAromaRef = useRef<SVGGElement | null>(null);
  const chefShadowRef = useRef<SVGEllipseElement | null>(null);

  useEffect(() => {
    if (!rotatePhrases || deck.length <= 1) return;
    const interval = window.setInterval(() => {
      setPhraseIdx((prev) => (prev + 1) % deck.length);
    }, 3400);
    return () => window.clearInterval(interval);
  }, [rotatePhrases, deck.length]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    let worldX = 0;
    let cloudX = 0;
    let walkPhase = 0;
    let walkBlend = 1;
    let elapsedTotal = 0;

    type LoopPhase = 'walkToLetter' | 'pickup' | 'walkToMailbox' | 'deliver' | 'walkOut';
    let phase: LoopPhase = 'walkToLetter';
    let phaseTimer = 0;

    const applyFrame = (dt: number) => {
      elapsedTotal += dt;
      let isMoving = false;

      if (phase === 'walkToLetter') {
        isMoving = true;
        worldX += WALK_SPEED * dt;
        if (worldX >= PICKUP_WORLD_X) {
          worldX = PICKUP_WORLD_X;
          phase = 'pickup';
          phaseTimer = 0;
        }
      } else if (phase === 'pickup') {
        phaseTimer += dt;
        if (phaseTimer >= PICKUP_DURATION) {
          phase = 'walkToMailbox';
          phaseTimer = 0;
        }
      } else if (phase === 'walkToMailbox') {
        isMoving = true;
        worldX += WALK_SPEED * dt;
        if (worldX >= DELIVERY_WORLD_X) {
          worldX = DELIVERY_WORLD_X;
          phase = 'deliver';
          phaseTimer = 0;
        }
      } else if (phase === 'deliver') {
        phaseTimer += dt;
        if (phaseTimer >= DELIVERY_DURATION) {
          phase = 'walkOut';
          phaseTimer = 0;
        }
      } else if (phase === 'walkOut') {
        isMoving = true;
        worldX += WALK_SPEED * dt;
        if (worldX >= LOOP_LEN) {
          worldX -= LOOP_LEN;
          phase = 'walkToLetter';
          phaseTimer = 0;
        }
      }

      const targetBlend = isMoving ? 1 : 0;
      walkBlend += (targetBlend - walkBlend) * Math.min(1, dt * 14);
      if (isMoving) {
        walkPhase += dt * 10.2;
        cloudX = (cloudX + dt * 16) % STAGE_W;
      } else {
        cloudX = (cloudX + dt * 4) % STAGE_W;
      }

      // 1. Clouds & ground horizon pebbles
      cloudsRef.current?.setAttribute('transform', `translate(${(-cloudX).toFixed(2)}, 0)`);
      const groundTileX = -(worldX % 360);
      groundRef.current?.setAttribute('transform', `translate(${groundTileX.toFixed(2)}, 0)`);

      // 2. Wooden arch bridge & shimmering water ripples
      const bridgeScreenX = wrapScreenX(BRIDGE_START_X, worldX);
      bridgeGroupRef.current?.setAttribute('transform', `translate(${bridgeScreenX.toFixed(2)}, 0)`);
      waterWave1Ref.current?.setAttribute(
        'transform',
        `translate(${(Math.sin(elapsedTotal * 3.2) * 5).toFixed(2)}, 0)`
      );
      waterWave2Ref.current?.setAttribute(
        'transform',
        `translate(${(Math.cos(elapsedTotal * 2.6) * 6).toFixed(2)}, 0)`
      );

      // 3. Rocks
      rock1Ref.current?.setAttribute('transform', `translate(${wrapScreenX(ROCK1_X, worldX).toFixed(2)}, 0)`);
      rock2Ref.current?.setAttribute('transform', `translate(${wrapScreenX(ROCK2_X, worldX).toFixed(2)}, 0)`);

      // 4. Mailbox, door flap, red flag, sparkles
      const mailboxX = wrapScreenX(MAILBOX_X, worldX);
      mailboxGroupRef.current?.setAttribute('transform', `translate(${mailboxX.toFixed(2)}, 0)`);

      let doorAngle = 0;
      let flagAngle = 90;
      let sparkleOpacity = 0;
      let sparkleScale = 0.5;
      let sparkleY = 4;

      if (phase === 'deliver') {
        const t = phaseTimer / DELIVERY_DURATION;
        if (t < 0.22) {
          doorAngle = -92 * easeInOutQuad(t / 0.22);
        } else if (t < 0.62) {
          doorAngle = -92;
        } else if (t < 0.78) {
          doorAngle = -92 * (1 - easeInOutQuad((t - 0.62) / 0.16));
        }

        if (t >= 0.64) {
          const ft = Math.min(1, (t - 0.64) / 0.22);
          flagAngle = 90 * (1 - easeOutBack(ft));
        }
        if (t >= 0.68 && t <= 0.98) {
          const st = (t - 0.68) / 0.3;
          sparkleOpacity = Math.sin(Math.PI * st);
          sparkleScale = 0.6 + st * 0.65;
          sparkleY = 4 - st * 10;
        }
      } else if (phase === 'walkOut') {
        flagAngle = 0;
      }

      mailboxDoorRef.current?.setAttribute('transform', `rotate(${doorAngle.toFixed(2)} 6 148)`);
      mailboxFlagRef.current?.setAttribute('transform', `rotate(${flagAngle.toFixed(2)} 28 136)`);
      if (sparklesRef.current) {
        sparklesRef.current.setAttribute(
          'transform',
          `translate(26, ${(100 + sparkleY).toFixed(2)}) scale(${sparkleScale.toFixed(2)})`
        );
        sparklesRef.current.setAttribute('opacity', sparkleOpacity.toFixed(2));
      }

      // 5. Pickup lean, arm reach, and celebratory hops
      let beretExtraY = 0;
      let beretExtraRot = 0;
      let beretArmRRot = Math.sin(walkPhase) * 14 * walkBlend;
      let cheerExtraY = 0;
      let cheerExcitement = 1;
      let chefExtraY = 0;

      if (phase === 'pickup') {
        const t = phaseTimer / PICKUP_DURATION;
        if (t < 0.44) {
          // Lean forward & sweep right arm down to grab the envelope off the ground!
          const p = easeInOutQuad(t / 0.44);
          beretExtraY = 5 * p;
          beretExtraRot = 10 * p;
          beretArmRRot = 88 * p;
        } else if (t < 0.82) {
          // Lift the letter cleanly up into carrying position!
          const p = easeInOutQuad((t - 0.44) / 0.38);
          beretExtraY = 5 * (1 - p) - 4 * Math.sin(Math.PI * p);
          beretExtraRot = 10 * (1 - p) - 2 * Math.sin(Math.PI * p);
          beretArmRRot = 88 * (1 - p) + 18 * p;
        } else {
          beretArmRRot = 18;
        }
        if (t > 0.35 && t < 0.85) {
          cheerExtraY = -10 * Math.sin(Math.PI * ((t - 0.35) / 0.5));
          cheerExcitement = 1.8;
        }
      } else if (phase === 'walkToMailbox') {
        // Carry letter proudly out in front with a subtle walk bob
        beretArmRRot = 18 + Math.sin(walkPhase) * 5 * walkBlend;
      } else if (phase === 'deliver') {
        const t = phaseTimer / DELIVERY_DURATION;
        if (t < 0.22) {
          beretArmRRot = 18;
        } else if (t < 0.56) {
          const p = easeInOutQuad((t - 0.22) / 0.34);
          beretExtraRot = 6 * Math.sin(Math.PI * p);
          beretArmRRot = 18 + 18 * p; // reach right into the open mailbox!
        } else if (t < 0.78) {
          const p = easeInOutQuad((t - 0.56) / 0.22);
          beretArmRRot = 36 * (1 - p) - 18 * p; // happy little wave after drop-off
        } else {
          beretArmRRot = -18 * (1 - (t - 0.78) / 0.22);
        }

        if (t > 0.64) cheerExcitement = 2.0;
        if (t > 0.66 && t < 0.96) {
          beretExtraY = -11 * Math.sin(Math.PI * ((t - 0.66) / 0.3));
        }
        if (t > 0.70 && t < 1.0) {
          cheerExtraY = -14 * Math.sin(Math.PI * ((t - 0.70) / 0.3));
        }
        if (t > 0.74 && t < 1.0) {
          chefExtraY = -9 * Math.sin(Math.PI * ((t - 0.74) / 0.26));
        }
      }

      // 6. Compute kinematics for all 3 characters
      const beretK = computeCharacterKinematics(
        CHAR_X.beret,
        worldX,
        walkPhase,
        walkBlend,
        0,
        1.0,
        beretExtraY,
        24
      );
      const cheerK = computeCharacterKinematics(
        CHAR_X.cheerleader,
        worldX,
        walkPhase,
        walkBlend,
        1.25,
        1.25,
        cheerExtraY,
        32
      );
      const chefK = computeCharacterKinematics(
        CHAR_X.chef,
        worldX,
        walkPhase,
        walkBlend,
        2.4,
        0.9,
        chefExtraY,
        22
      );

      // --- BERET (Leader) ---
      beretGroupRef.current?.setAttribute(
        'transform',
        `translate(${CHAR_X.beret}, ${(GROUND_Y + beretK.y).toFixed(2)})`
      );
      beretBodyRef.current?.setAttribute(
        'transform',
        `rotate(${(beretK.rot + beretExtraRot).toFixed(2)} 0 -36)`
      );
      beretLegLRef.current?.setAttribute(
        'transform',
        `translate(0, ${beretK.legLeftLift.toFixed(2)}) rotate(${beretK.legLeftRot.toFixed(2)} -9 -22)`
      );
      beretLegRRef.current?.setAttribute(
        'transform',
        `translate(0, ${beretK.legRightLift.toFixed(2)}) rotate(${beretK.legRightRot.toFixed(2)} 10 -22)`
      );
      beretArmLRef.current?.setAttribute(
        'transform',
        `rotate(${(-Math.sin(walkPhase) * 16 * walkBlend - (beretK.inAir ? 18 : 0)).toFixed(2)} -24 -44)`
      );
      beretArmRRef.current?.setAttribute(
        'transform',
        `rotate(${beretArmRRot.toFixed(2)} 24 -48)`
      );
      beretShadowRef.current?.setAttribute(
        'transform',
        `translate(${CHAR_X.beret}, ${(GROUND_Y + beretK.surfaceY).toFixed(2)}) scale(${beretK.shadowScale.toFixed(2)}, 1)`
      );

      // --- CHEERLEADER (Second — shaking her pom-poms!) ---
      const pomShake = Math.sin(elapsedTotal * 12.5) * 16 * cheerExcitement;
      const pomJumpBoost = cheerK.inAir ? -22 : 0;
      cheerGroupRef.current?.setAttribute(
        'transform',
        `translate(${CHAR_X.cheerleader}, ${(GROUND_Y + cheerK.y).toFixed(2)})`
      );
      cheerBodyRef.current?.setAttribute(
        'transform',
        `rotate(${cheerK.rot.toFixed(2)} 0 -34)`
      );
      cheerLegLRef.current?.setAttribute(
        'transform',
        `translate(0, ${cheerK.legLeftLift.toFixed(2)}) rotate(${cheerK.legLeftRot.toFixed(2)} -8 -22)`
      );
      cheerLegRRef.current?.setAttribute(
        'transform',
        `translate(0, ${cheerK.legRightLift.toFixed(2)}) rotate(${cheerK.legRightRot.toFixed(2)} 9 -22)`
      );
      cheerArmLRef.current?.setAttribute(
        'transform',
        `rotate(${(pomShake - pomJumpBoost).toFixed(2)} -23 -44)`
      );
      cheerArmRRef.current?.setAttribute(
        'transform',
        `rotate(${(-pomShake + pomJumpBoost).toFixed(2)} 23 -44)`
      );
      cheerShadowRef.current?.setAttribute(
        'transform',
        `translate(${CHAR_X.cheerleader}, ${(GROUND_Y + cheerK.surfaceY).toFixed(2)}) scale(${cheerK.shadowScale.toFixed(2)}, 1)`
      );

      // --- FRENCH CHEF (Third — taller + periodic cheese sniff!) ---
      // Every 3.4s, when grounded, Chef lifts his Swiss cheese up to his mustache for a blissful sniff!
      const sniffCycle = elapsedTotal % 3.4;
      let sniffAmt = 0;
      if (!chefK.inAir && sniffCycle > 1.7 && sniffCycle < 2.95) {
        const st = (sniffCycle - 1.7) / 1.25;
        if (st < 0.28) {
          sniffAmt = easeInOutQuad(st / 0.28);
        } else if (st < 0.72) {
          sniffAmt = 1;
        } else {
          sniffAmt = 1 - easeInOutQuad((st - 0.72) / 0.28);
        }
      }
      const chefSniffTilt = sniffAmt * 5.5;
      const chefCheeseArmRot =
        Math.sin(walkPhase + 2.4) * 10 * walkBlend * (1 - sniffAmt) - sniffAmt * 54;

      chefGroupRef.current?.setAttribute(
        'transform',
        `translate(${CHAR_X.chef}, ${(GROUND_Y + chefK.y).toFixed(2)})`
      );
      chefBodyRef.current?.setAttribute(
        'transform',
        `rotate(${(chefK.rot + chefSniffTilt).toFixed(2)} 0 -54)`
      );
      chefLegLRef.current?.setAttribute(
        'transform',
        `translate(0, ${chefK.legLeftLift.toFixed(2)}) rotate(${chefK.legLeftRot.toFixed(2)} -9 -26)`
      );
      chefLegRRef.current?.setAttribute(
        'transform',
        `translate(0, ${chefK.legRightLift.toFixed(2)}) rotate(${chefK.legRightRot.toFixed(2)} 9 -26)`
      );
      chefArmLRef.current?.setAttribute(
        'transform',
        `rotate(${(-Math.sin(walkPhase + 2.4) * 15 * walkBlend - (chefK.inAir ? 16 : 0)).toFixed(2)} -24 -60)`
      );
      chefArmRRef.current?.setAttribute(
        'transform',
        `rotate(${chefCheeseArmRot.toFixed(2)} 24 -60)`
      );
      if (chefAromaRef.current) {
        const aromaFloat = Math.sin(elapsedTotal * 7) * 2;
        chefAromaRef.current.setAttribute('opacity', (sniffAmt * 0.9).toFixed(2));
        chefAromaRef.current.setAttribute(
          'transform',
          `translate(10, ${(-72 + aromaFloat).toFixed(2)})`
        );
      }
      chefShadowRef.current?.setAttribute(
        'transform',
        `translate(${CHAR_X.chef}, ${(GROUND_Y + chefK.surfaceY).toFixed(2)}) scale(${chefK.shadowScale.toFixed(2)}, 1)`
      );

      // 7. Letter position synced directly to Beret's right hand!
      // Compute Beret's right hand tip in world SVG space:
      // Arm pivot is (24, -48) inside Beret, hand tip is (+15, -17) rotated by beretArmRRot
      const armRad = ((beretArmRRot + beretK.rot + beretExtraRot) * Math.PI) / 180;
      const handOffsetX = 24 + 15 * Math.cos(armRad) - -17 * Math.sin(armRad);
      const handOffsetY = -48 + 15 * Math.sin(armRad) + -17 * Math.cos(armRad);
      const handWorldX = CHAR_X.beret + handOffsetX;
      const handWorldY = GROUND_Y + beretK.y + handOffsetY;

      let letterX = wrapScreenX(LETTER_X, worldX);
      let letterY = GROUND_Y - 9;
      let letterRot = -5;
      let letterScale = 1;
      let letterOpacity = 1;

      if (phase === 'pickup') {
        const t = phaseTimer / PICKUP_DURATION;
        if (t < 0.44) {
          letterX = CHAR_X.beret + 42;
          letterY = GROUND_Y - 9;
          letterRot = -5;
        } else {
          // Attached right to Beret's hand as he lifts it up!
          const attach = easeInOutQuad(Math.min(1, (t - 0.44) / 0.16));
          letterX = (CHAR_X.beret + 42) * (1 - attach) + handWorldX * attach;
          letterY = (GROUND_Y - 9) * (1 - attach) + handWorldY * attach;
          letterRot = -5 * (1 - attach) + (-12 + beretArmRRot * 0.35) * attach;
        }
      } else if (phase === 'walkToMailbox') {
        letterX = handWorldX;
        letterY = handWorldY;
        letterRot = -10 + beretK.rot * 0.5;
      } else if (phase === 'deliver') {
        const t = phaseTimer / DELIVERY_DURATION;
        const slotX = mailboxX + 18;
        const slotY = 140;
        if (t < 0.22) {
          letterX = handWorldX;
          letterY = handWorldY;
          letterRot = -8;
        } else if (t < 0.58) {
          const p = easeInOutQuad((t - 0.22) / 0.36);
          letterX = handWorldX + (slotX - handWorldX) * p;
          letterY = handWorldY + (slotY - handWorldY) * p;
          letterRot = -8 * (1 - p);
          letterScale = 1 - 0.32 * p;
          letterOpacity = p > 0.78 ? Math.max(0, 1 - (p - 0.78) / 0.22) : 1;
        } else {
          letterOpacity = 0;
        }
      } else if (phase === 'walkOut') {
        letterOpacity = 0;
      }

      if (letterRef.current) {
        letterRef.current.setAttribute(
          'transform',
          `translate(${letterX.toFixed(2)}, ${letterY.toFixed(2)}) rotate(${letterRot.toFixed(2)}) scale(${letterScale.toFixed(2)})`
        );
        letterRef.current.setAttribute('opacity', letterOpacity.toFixed(2));
      }
    };

    // Paint initial frame immediately so nothing flashes at (0, 0) on mount
    applyFrame(0);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      applyFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const displayedLabel = rotatePhrases ? (deck[phraseIdx] ?? label) : label;

  return (
    <div
      role="status"
      aria-live="polite"
      className={[
        'flex flex-col items-center justify-center select-none px-4',
        fullscreen
          ? 'fixed inset-0 z-[100] bg-[var(--bg-canvas,#FBF9F5)]/92 backdrop-blur-sm bml-overlay-in'
          : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <style>{`
        .bml-stage {
          --bml-ground: var(--ink-muted, #8E877B);
          --bml-cloud: var(--border-strong, rgba(31, 28, 24, 0.14));
          --bml-rock: #A6A095;
          --bml-rock-dark: #868075;
          --bml-grass: #6D9773;
          --bml-wood: #A87A54;
          --bml-wood-dark: #7B5536;
          --bml-water: #9AD3EC;
          --bml-water-deep: #6EB4D6;
          --bml-water-foam: #EAF7FD;
          --bml-mailbox-body: #34526B;
          --bml-mailbox-dark: #253D52;
          --bml-mailbox-post: #635D53;
          --bml-flag: #C45238;
          --bml-paper: #FFFDF8;
          --bml-paper-stroke: #041068;
          --bml-seal: #C45238;
          --bml-aroma: #D69E2E;
        }
        .dark .bml-stage {
          --bml-ground: var(--ink-muted, #706A5F);
          --bml-cloud: rgba(242, 236, 224, 0.13);
          --bml-rock: #6F6A60;
          --bml-rock-dark: #545048;
          --bml-grass: #5A8565;
          --bml-wood: #986C49;
          --bml-wood-dark: #6D4B30;
          --bml-water: #3B6C86;
          --bml-water-deep: #284C61;
          --bml-water-foam: #8DC5E0;
          --bml-mailbox-body: #5882A6;
          --bml-mailbox-dark: #3B5B77;
          --bml-mailbox-post: #8C8579;
          --bml-flag: #E06E53;
          --bml-paper: #F7F3EA;
          --bml-paper-stroke: #041068;
          --bml-seal: #E06E53;
          --bml-aroma: #F6C94C;
        }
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
      `}</style>

      <svg
        className="bml-stage w-full max-w-[94vw] h-auto overflow-visible"
        style={{ maxWidth: width }}
        width={width}
        height={height}
        viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="bml-edge-fade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="white" stopOpacity="0" />
            <stop offset="7%" stopColor="white" stopOpacity="1" />
            <stop offset="93%" stopColor="white" stopOpacity="1" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <mask id="bml-stage-mask">
            <rect x="0" y="0" width={STAGE_W} height={STAGE_H} fill="url(#bml-edge-fade)" />
          </mask>
          <clipPath id="bml-water-clip">
            <path d="M12 194 Q46 230 95 230 Q144 230 178 194 Z" />
          </clipPath>
        </defs>

        <g mask="url(#bml-stage-mask)">
          {/* 1. Drifting minimalist clouds */}
          <g ref={cloudsRef} stroke="var(--bml-cloud)" strokeWidth="1.6" strokeLinecap="round">
            {[0, STAGE_W].map((offset) => (
              <g key={offset} transform={`translate(${offset}, 0)`}>
                <path d="M74 44 h26 c3.5 0 6-2.4 6-5.2 c0-2.8-2.2-5-5-5.2 c-1-4.2-4.6-7.2-9-7.2 c-4 0-7.6 2.6-8.8 6.2 c-1-0.3-1.8-0.5-2.8-0.5 c-3.8 0-6.8 2.8-7 6.4 c-2.5 0.5-4.4 2.5-4.4 5.1 c0 0.2 0 0.3 0 0.4 h5 z" />
                <path d="M294 30 h22 c2.8 0 5-2 5-4.4 c0-2.4-1.8-4.2-4.2-4.4 c-0.8-3.4-3.8-6-7.6-6 c-3.4 0-6.4 2.2-7.4 5.2 c-3 0.2-5.4 2.5-5.6 5.4 c-2.1 0.4-3.6 2-3.6 4.2 h1.4 z" />
                <path d="M510 50 h20 c2.5 0 4.4-1.7 4.4-3.8 c0-2-1.6-3.7-3.6-3.8 c-0.7-3-3.4-5.2-6.6-5.2 c-3 0-5.6 1.8-6.4 4.5 c-2.5 0.2-4.6 2.2-4.8 4.6 c-1.8 0.3-3.2 1.8-3.2 3.7 h0.2 z" />
              </g>
            ))}
          </g>

          {/* 2. Continuous Chrome-Dino horizon line + scrolling ground texture */}
          <line
            x1="0"
            y1={GROUND_Y}
            x2={STAGE_W}
            y2={GROUND_Y}
            stroke="var(--bml-ground)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />

          <g ref={groundRef} stroke="var(--bml-ground)" strokeLinecap="round" fill="none">
            {[0, 360, 720].map((tileX) => (
              <g key={tileX} transform={`translate(${tileX}, 0)`}>
                <path d="M46 194 Q53 189 60 194" strokeWidth="1.4" fill="var(--bg-canvas, #FBF9F5)" />
                <path d="M214 194 Q219 190.5 224 194" strokeWidth="1.4" fill="var(--bg-canvas, #FBF9F5)" />
                <path d="M312 194 Q320 189 328 194" strokeWidth="1.4" fill="var(--bg-canvas, #FBF9F5)" />

                <line x1="18" y1="202" x2="28" y2="202" strokeWidth="1.3" />
                <circle cx="42" cy="207" r="1.1" fill="var(--bml-ground)" stroke="none" />
                <line x1="76" y1="204" x2="96" y2="204" strokeWidth="1.3" />
                <circle cx="114" cy="201" r="1.1" fill="var(--bml-ground)" stroke="none" />
                <line x1="138" y1="208" x2="150" y2="208" strokeWidth="1.2" />
                <circle cx="172" cy="202" r="1.2" fill="var(--bml-ground)" stroke="none" />
                <line x1="196" y1="205" x2="218" y2="205" strokeWidth="1.3" />
                <circle cx="236" cy="209" r="1" fill="var(--bml-ground)" stroke="none" />
                <line x1="258" y1="201.5" x2="270" y2="201.5" strokeWidth="1.3" />
                <circle cx="292" cy="206" r="1.2" fill="var(--bml-ground)" stroke="none" />
                <line x1="316" y1="203" x2="334" y2="203" strokeWidth="1.2" />
              </g>
            ))}
          </g>

          {/* 3. Wooden Arch Bridge over shimmering blue water */}
          <g ref={bridgeGroupRef}>
            <rect x="10" y="190" width="170" height="46" fill="var(--bg-canvas, #FBF9F5)" />

            <path d="M12 194 Q46 230 95 230 Q144 230 178 194 Z" fill="var(--bml-water)" />
            <path
              d="M22 202 Q56 230 95 230 Q134 230 168 202 Q130 212 95 212 Q60 212 22 202 Z"
              fill="var(--bml-water-deep)"
              opacity="0.35"
            />

            <g clipPath="url(#bml-water-clip)">
              <path
                ref={waterWave1Ref}
                d="M18 204 Q34 200 50 204 T82 204 T114 204 T146 204 T178 204"
                stroke="var(--bml-water-foam)"
                strokeWidth="2"
                strokeLinecap="round"
                fill="none"
                opacity="0.85"
              />
              <path
                ref={waterWave2Ref}
                d="M28 215 Q46 211 64 215 T100 215 T136 215 T172 215"
                stroke="var(--bml-water-foam)"
                strokeWidth="1.6"
                strokeLinecap="round"
                fill="none"
                opacity="0.6"
              />
            </g>

            <path d="M8 194 Q14 202 22 210" stroke="var(--bml-ground)" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M182 194 Q176 202 168 210" stroke="var(--bml-ground)" strokeWidth="1.6" strokeLinecap="round" />

            <rect x="44" y="182" width="5" height="36" rx="1.5" fill="var(--bml-wood-dark)" />
            <rect x="141" y="182" width="5" height="36" rx="1.5" fill="var(--bml-wood-dark)" />

            <path
              d="M6 182 Q95 156 184 182"
              stroke="var(--bml-wood-dark)"
              strokeWidth="2.4"
              strokeLinecap="round"
              fill="none"
            />
            {[16, 46, 76, 114, 144, 174].map((px) => {
              const u = px / BRIDGE_WIDTH;
              const deckY = GROUND_Y - BRIDGE_ARCH_H * Math.sin(Math.PI * u);
              return (
                <line
                  key={px}
                  x1={px}
                  y1={deckY - 12}
                  x2={px}
                  y2={deckY + 2}
                  stroke="var(--bml-wood-dark)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              );
            })}

            <path
              d="M0 194 Q95 169 190 194 L190 201 Q95 176 0 201 Z"
              fill="var(--bml-wood)"
              stroke="var(--bml-wood-dark)"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          </g>

          {/* 4. Rock #1 — Rounded mossy boulder */}
          <g ref={rock1Ref}>
            <ellipse cx="0" cy="194.5" rx="22" ry="2.6" fill="var(--bml-ground)" opacity="0.24" />
            <path
              d="M-20 194 C-21 181 -12 169 -1 169 C11 169 20 180 20 194 Z"
              fill="var(--bml-rock)"
              stroke="var(--bml-rock-dark)"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path
              d="M-19 193 C-15 188 -6 187 4 189 C11 190 16 191 19 193 Z"
              fill="var(--bml-rock-dark)"
              opacity="0.45"
            />
            <path
              d="M-22 194 L-25 187 M-19 194 L-20 188"
              stroke="var(--bml-grass)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>

          {/* 5. Rock #2 — Twin stepping boulders */}
          <g ref={rock2Ref}>
            <ellipse cx="0" cy="194.5" rx="24" ry="2.6" fill="var(--bml-ground)" opacity="0.24" />
            <path
              d="M-22 194 C-22 184 -15 176 -6 176 C2 176 7 184 7 194 Z"
              fill="var(--bml-rock)"
              stroke="var(--bml-rock-dark)"
              strokeWidth="1.3"
            />
            <path
              d="M-2 194 C-2 180 6 171 14 172 C21 173 24 183 23 194 Z"
              fill="var(--bml-rock)"
              stroke="var(--bml-rock-dark)"
              strokeWidth="1.3"
            />
            <path
              d="M23 194 L27 187 M21 194 L23 188"
              stroke="var(--bml-grass)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>

          {/* 6. Classic Mailbox */}
          <g ref={mailboxGroupRef}>
            <rect x="18" y="150" width="6.5" height="44" rx="1.8" fill="var(--bml-mailbox-post)" />
            <ellipse cx="21" cy="194.2" rx="10" ry="2" fill="var(--bml-ground)" opacity="0.28" />

            <path
              d="M6 150 V132 C6 123.5 12.5 117.5 21 117.5 H41 C46.5 117.5 51 122 51 127.5 V150 H6 Z"
              fill="var(--bml-mailbox-body)"
            />
            <path
              d="M6 150 V132 C6 126 10.2 121.5 15 121.5 C18.8 121.5 20.5 125.2 20.5 132 V150 H6 Z"
              fill="var(--bml-mailbox-dark)"
            />
            <path
              d="M19 121 H40.5 C43.5 121 46.5 123.5 47.2 126.5"
              stroke="white"
              strokeOpacity="0.24"
              strokeWidth="1.6"
              strokeLinecap="round"
            />

            <g ref={mailboxDoorRef}>
              <path
                d="M6 150 V132 C6 125.2 9.4 120.5 12.2 120.5 C13.8 120.5 14.8 122.5 14.8 126 V150 H6 Z"
                fill="var(--bml-mailbox-body)"
                stroke="var(--bml-mailbox-dark)"
                strokeWidth="1.1"
              />
              <circle cx="8.6" cy="133" r="1.4" fill="var(--bml-paper)" />
            </g>

            <g ref={mailboxFlagRef}>
              <line
                x1="28"
                y1="136"
                x2="28"
                y2="112"
                stroke="var(--bml-flag)"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path d="M28 111.5 H39 V119 H28 Z" fill="var(--bml-flag)" />
              <circle cx="28" cy="136" r="2.4" fill="var(--bml-mailbox-dark)" />
            </g>

            <g ref={sparklesRef} opacity="0" stroke="var(--bml-flag)" strokeWidth="2" strokeLinecap="round">
              <line x1="0" y1="0" x2="0" y2="-8" />
              <line x1="-10" y1="4" x2="-15" y2="-1" />
              <line x1="10" y1="4" x2="15" y2="-1" />
            </g>
          </g>

          {/* 7. Ground / Bridge contact shadows */}
          <ellipse ref={chefShadowRef} cx="0" cy="0.5" rx="18" ry="2.6" fill="var(--bml-ground)" opacity="0.22" />
          <ellipse ref={cheerShadowRef} cx="0" cy="0.5" rx="19" ry="2.6" fill="var(--bml-ground)" opacity="0.22" />
          <ellipse ref={beretShadowRef} cx="0" cy="0.5" rx="19" ry="2.6" fill="var(--bml-ground)" opacity="0.22" />

          {/* =================================================================
              8. ARTICULATED 3-CHARACTER PARADE (Exact cutout artwork + rigged limbs!)
             ================================================================= */}

          {/* THIRD IN LINE: TALL FRENCH CHEF (height ~122px, periodically smells his cheese!) */}
          <g ref={chefGroupRef}>
            {/* Articulated legs */}
            <path
              ref={chefLegLRef}
              d="M-9 -26 C-11 -18 -13 -9 -13.5 0"
              stroke="#0A0D18"
              strokeWidth="1.5"
              strokeLinecap="round"
              fill="none"
            />
            <path
              ref={chefLegRRef}
              d="M9 -26 C11.5 -18 13.5 -9 14.5 0"
              stroke="#0A0D18"
              strokeWidth="1.5"
              strokeLinecap="round"
              fill="none"
            />
            <g ref={chefBodyRef}>
              {/* Left arm */}
              <g ref={chefArmLRef}>
                <path
                  d="M-24 -60 C-31 -56 -37 -58 -42 -63"
                  stroke="#041068"
                  strokeWidth="1.45"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
              {/* Exact tall Chef body + pleated hat + mustache */}
              <image
                href={chefBodyImg}
                xlinkHref={chefBodyImg}
                x="-28"
                y="-124"
                width="56"
                height="98"
                preserveAspectRatio="xMidYMax meet"
              />
              {/* Right arm holding exact golden Swiss cheese wedge (lifts to smell!) */}
              <g ref={chefArmRRef}>
                <path
                  d="M24 -60 C32 -62 37 -68 39 -76"
                  stroke="#041068"
                  strokeWidth="1.45"
                  strokeLinecap="round"
                  fill="none"
                />
                <image
                  href={chefCheeseImg}
                  xlinkHref={chefCheeseImg}
                  x="29"
                  y="-92"
                  width="21"
                  height="19"
                  preserveAspectRatio="xMidYMid meet"
                />
              </g>
              {/* Subtle aromatic cheese scent curls when sniffing */}
              <g ref={chefAromaRef} opacity="0" stroke="var(--bml-aroma)" strokeWidth="1.3" strokeLinecap="round" fill="none">
                <path d="M0 0 Q-3 -4 0 -8" />
                <path d="M6 2 Q9 -2 6 -6" />
              </g>
            </g>
          </g>

          {/* SECOND IN LINE: CHEERLEADER (shaking her exact pastel-blue pom-poms!) */}
          <g ref={cheerGroupRef}>
            <path
              ref={cheerLegLRef}
              d="M-8 -22 C-9 -14 -9.5 -7 -8.5 0"
              stroke="#0A0D18"
              strokeWidth="1.45"
              strokeLinecap="round"
              fill="none"
            />
            <path
              ref={cheerLegRRef}
              d="M9 -22 C13 -16 17 -8 20 -1"
              stroke="#0A0D18"
              strokeWidth="1.45"
              strokeLinecap="round"
              fill="none"
            />
            <g ref={cheerBodyRef}>
              {/* Left arm + exact left pom-pom */}
              <g ref={cheerArmLRef}>
                <path
                  d="M-23 -44 C-31 -46 -35 -52 -36 -60"
                  stroke="#041068"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  fill="none"
                />
                <image
                  href={pomLeftImg}
                  xlinkHref={pomLeftImg}
                  x="-50"
                  y="-74"
                  width="26"
                  height="26"
                  preserveAspectRatio="xMidYMid meet"
                />
              </g>
              {/* Right arm + exact right pom-pom */}
              <g ref={cheerArmRRef}>
                <path
                  d="M23 -44 C31 -46 35 -52 36 -60"
                  stroke="#041068"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  fill="none"
                />
                <image
                  href={pomRightImg}
                  xlinkHref={pomRightImg}
                  x="24"
                  y="-75"
                  width="26"
                  height="26"
                  preserveAspectRatio="xMidYMid meet"
                />
              </g>
              {/* Exact pastel-pink Cheerleader body + face */}
              <image
                href={cheerleaderBodyImg}
                xlinkHref={cheerleaderBodyImg}
                x="-26"
                y="-76"
                width="52"
                height="55"
                preserveAspectRatio="xMidYMax meet"
              />
            </g>
          </g>

          {/* LEADER IN FRONT: LIGHT-BLUE BERET GUY (reaches down to grab & deliver letter!) */}
          <g ref={beretGroupRef}>
            <path
              ref={beretLegLRef}
              d="M-9 -22 C-8.5 -14 -9.5 -7 -12 0"
              stroke="#0A0D18"
              strokeWidth="1.45"
              strokeLinecap="round"
              fill="none"
            />
            <path
              ref={beretLegRRef}
              d="M10 -22 C12 -14 13.5 -7 14.5 0"
              stroke="#0A0D18"
              strokeWidth="1.45"
              strokeLinecap="round"
              fill="none"
            />
            <g ref={beretBodyRef}>
              {/* Right arm (behind letter when carrying, reaches down to pick it up!) */}
              <g ref={beretArmRRef}>
                <path
                  d="M24 -48 C32 -50 37 -56 39 -65"
                  stroke="#041068"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
              {/* Exact light-blue Beret body + navy beret + face */}
              <image
                href={beretBodyImg}
                xlinkHref={beretBodyImg}
                x="-29"
                y="-77"
                width="58"
                height="56"
                preserveAspectRatio="xMidYMax meet"
              />
              {/* Left arm */}
              <g ref={beretArmLRef}>
                <path
                  d="M-21 -44 C-28 -40 -34 -42 -39 -47"
                  stroke="#041068"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            </g>
          </g>

          {/* 9. Sealed Manuscript Envelope */}
          <g ref={letterRef}>
            <rect
              x="-11.5"
              y="-8"
              width="23"
              height="16"
              rx="2.2"
              fill="var(--bml-paper)"
              stroke="var(--bml-paper-stroke)"
              strokeWidth="1.4"
            />
            <path
              d="M-11 -7 L0 1.5 L11 -7"
              stroke="var(--bml-paper-stroke)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <circle cx="0" cy="1.6" r="2.2" fill="var(--bml-seal)" />
          </g>
        </g>
      </svg>

      {displayedLabel && (
        <p
          key={displayedLabel}
          className="mt-3 text-base font-serif-book tracking-wide text-[var(--ink-primary,#1F1C18)] text-center bml-phrase-fade"
        >
          {displayedLabel}
        </p>
      )}
      {sublabel && (
        <p className="mt-1 text-xs text-[var(--ink-muted,#938C80)] text-center">
          {sublabel}
        </p>
      )}
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="mt-5 px-3.5 py-1.5 rounded-md border border-[var(--border-strong,rgba(31,28,24,0.16))] text-xs text-[var(--ink-secondary,#635D53)] hover:text-[var(--ink-primary,#1F1C18)] hover:bg-[var(--hover,rgba(31,28,24,0.045))] transition-colors cursor-pointer"
        >
          Cancel
        </button>
      )}
    </div>
  );
};

/**
 * Automatically overlays the entire app whenever any AI call in `aiClient` is active,
 * featuring all three characters walking together on their letter-delivery adventure!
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
      width={720}
      onCancel={canCancel ? cancelActiveAI : undefined}
    />
  );
};

export default BeretMailLoader;
