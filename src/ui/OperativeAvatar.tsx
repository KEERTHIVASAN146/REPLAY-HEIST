import React from 'react';

interface OperativeAvatarProps {
  seed: string;
  size?: number;
  className?: string;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const PALETTES = [
  { primary: '#22D3EE', secondary: '#38BDF8', bg: '#0F1B33' },
  { primary: '#F59E0B', secondary: '#22D3EE', bg: '#181E2E' },
  { primary: '#34D399', secondary: '#38BDF8', bg: '#0E1F2A' },
  { primary: '#A78BFA', secondary: '#22D3EE', bg: '#161830' },
  { primary: '#FB923C', secondary: '#FACC15', bg: '#1D1829' },
];

export const OperativeAvatar: React.FC<OperativeAvatarProps> = ({
  seed,
  size = 40,
  className = '',
}) => {
  const hash = hashString(seed || 'REPLAY_HEIST');
  const palette = PALETTES[hash % PALETTES.length];

  // Generate symmetrical 5x5 tactical glyph
  const cells: { x: number; y: number; accent: boolean }[] = [];
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      const bitIndex = y * 3 + x;
      const active = ((hash >> bitIndex) & 1) === 1;
      if (active) {
        const isAccent = ((hash >> (bitIndex + 15)) & 1) === 1;
        cells.push({ x, y, accent: isAccent });
        if (x < 2) {
          cells.push({ x: 4 - x, y, accent: isAccent });
        }
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 rounded-lg border border-[#2A3950] ${className}`}
    >
      <rect x="0" y="0" width="36" height="36" rx="6" fill={palette.bg} />
      <rect x="2" y="2" width="32" height="32" rx="4" stroke={palette.primary} strokeOpacity="0.25" strokeWidth="1" />
      {cells.map((c, idx) => (
        <rect
          key={idx}
          x={6 + c.x * 5}
          y={6 + c.y * 5}
          width="4"
          height="4"
          rx="1"
          fill={c.accent ? palette.secondary : palette.primary}
          fillOpacity={c.accent ? 0.95 : 0.72}
        />
      ))}
    </svg>
  );
};
