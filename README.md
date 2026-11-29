# REPLAY HEIST

**Your past selves are your crew.**

REPLAY HEIST is a 100-level deterministic top-down stealth puzzle game built with TypeScript, Vite, HTML5 Canvas 2D, Web Audio synthesis, and LocalStorage persistence. Every run is recorded tick-by-tick on a locked 60 Hz simulation timeline and replayed as a functional Ghost teammate.

## Controls

- `W` / `A` / `S` / `D` or `Arrow Keys`: Step-based grid movement
- `E`: Interact with levers
- `R`: End current run and rewind (adds current run as a Ghost)
- `ESC`: Pause menu

## Core Mechanics

- **Ghost Layering**: Coordinate 2 to 4 past selves simultaneously to hold pressure plates, flip levers, and unlock multi-stage vault doors.
- **60-Second Loop**: Each run has a 60-second timer (`3600` ticks at 60 Hz).
- **Security Systems**: Patrolling guards with vision cones, sweeping security cameras, and cycling/switchable laser barriers. Guards and cameras derez ghosts on sight; detecting the active player ends the run with a Strike.
- **Three-Strike Reset**: Three consecutive failed runs trigger a full sector reset.
- **S/A/B Ranking**: Earn `S` Rank by clearing a vault using the optimal target number of ghosts.
- **Replay Codes & Daily Heist**: Generate compact `RH1.` replay codes on victory to share or watch back, and play a deterministic UTC-date-seeded Daily Vault every day.

## Installation & Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in Chrome, Edge, or Firefox.

## Testing & Verification

Verify TypeScript compilation and run the deterministic 60 Hz 100-level validator & solver:

```bash
npm run lint
npx tsx scripts/buildAndVerifyLevels.ts
```

## Production Build & Static Deployment

```bash
npm run build
```

Deploy the generated `dist/` directory to any static host (Vercel, Netlify, Cloudflare Pages, GitHub Pages, or Nginx).
