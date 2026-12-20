import React from 'react';
import beretImg from '../assets/characters/beret.png';
import cheerleaderImg from '../assets/characters/cheerleader.png';
import chefImg from '../assets/characters/chef.png';
import type { FolioCharacterId } from '../data/characterCast';

const CHARACTER_IMAGES: Record<FolioCharacterId, { src: string; alt: string }> = {
  beret: { src: beretImg, alt: 'Folio Beret Guide' },
  chef: { src: chefImg, alt: 'Folio French Chef Guide' },
  cheerleader: { src: cheerleaderImg, alt: 'Folio Cheerleader Guide' },
};

/**
 * Exact character artwork rendered inside the Chrome-Dino mail-delivery loader SVG
 * (feet planted at y=126, centered around x=124).
 * Uses the `.bml-char-body` animation from BeretMailLoader for bouncy steps,
 * scooping lean, and joyful hop on delivery!
 */
export const LoaderCharacterSprite: React.FC<{ character: FolioCharacterId }> = ({
  character,
}) => {
  const { src } = CHARACTER_IMAGES[character];
  // Scale each character proportionally so their feet rest right on the y=126 horizon line
  const dims =
    character === 'chef'
      ? { x: 88, y: 38, width: 72, height: 88 }
      : character === 'cheerleader'
        ? { x: 82, y: 50, width: 84, height: 76 }
        : { x: 88, y: 48, width: 72, height: 78 };

  return (
    <g>
      <ellipse cx="124" cy="126.2" rx="18" ry="2.2" fill="var(--bml-ground)" opacity="0.22" />
      <g className="bml-char-body">
        <image
          href={src}
          x={dims.x}
          y={dims.y}
          width={dims.width}
          height={dims.height}
          preserveAspectRatio="xMidYMax meet"
        />
      </g>
    </g>
  );
};

/**
 * Exact character artwork standing freely on the screen during the interactive walkthrough
 * (below the talking bubble), with lively personality-matched animations.
 */
export const FloatingGuideCharacter: React.FC<{
  character: FolioCharacterId;
  mood: 'wave' | 'point' | 'celebrate';
  isWalking: boolean;
  facingLeft: boolean;
}> = ({ character, isWalking, facingLeft }) => {
  const { src, alt } = CHARACTER_IMAGES[character];

  const animClass = isWalking
    ? 'fgc-walk'
    : character === 'cheerleader'
      ? 'fgc-cheer'
      : character === 'chef'
        ? 'fgc-chef'
        : 'fgc-idle';

  const sizeStyle =
    character === 'chef'
      ? { width: 88, height: 110 }
      : character === 'cheerleader'
        ? { width: 108, height: 94 }
        : { width: 92, height: 100 };

  return (
    <div
      className="relative flex flex-col items-center justify-end pointer-events-none select-none"
      style={sizeStyle}
    >
      <style>{`
        .fgc-idle {
          transform-origin: 50% 95%;
          animation: fgc-float-gentle 2.5s ease-in-out infinite;
        }
        .fgc-chef {
          transform-origin: 50% 95%;
          animation: fgc-chef-sway 2.2s ease-in-out infinite;
        }
        .fgc-cheer {
          transform-origin: 50% 95%;
          animation: fgc-cheer-bounce 0.85s ease-in-out infinite;
        }
        .fgc-walk {
          transform-origin: 50% 95%;
          animation: fgc-walk-waddle 260ms ease-in-out infinite;
        }
        @keyframes fgc-float-gentle {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          50%      { transform: translateY(-4px) rotate(-1.5deg); }
        }
        @keyframes fgc-chef-sway {
          0%, 100% { transform: translateY(0px) rotate(-2deg); }
          50%      { transform: translateY(-3px) rotate(2.5deg); }
        }
        @keyframes fgc-cheer-bounce {
          0%, 100% { transform: translateY(0px) rotate(-3.5deg) scale(1); }
          50%      { transform: translateY(-7px) rotate(3.5deg) scale(1.03); }
        }
        @keyframes fgc-walk-waddle {
          0%, 100% { transform: translateY(0px) rotate(-5deg); }
          50%      { transform: translateY(-5px) rotate(5deg); }
        }
      `}</style>

      <div
        className="w-full h-full flex items-end justify-center"
        style={{
          transform: facingLeft ? 'scaleX(-1)' : 'scaleX(1)',
          transition: 'transform 240ms ease',
        }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className={`max-w-full max-h-full object-contain ${animClass}`}
          style={{ filter: 'drop-shadow(0 6px 10px rgba(4, 16, 104, 0.16))' }}
        />
      </div>

      {/* Subtle ground shadow */}
      <div
        aria-hidden="true"
        className="w-11 h-1.5 rounded-full -mt-1"
        style={{ background: 'rgba(4, 16, 104, 0.16)', filter: 'blur(1px)' }}
      />
    </div>
  );
};
