# REPLAY HEIST — Implementation Plan

REPLAY HEIST is a 100-level browser-based top-down stealth puzzle game where every run is recorded tick-by-tick and replayed as a functional ghost teammate. Players layer 2 to 4 past versions of themselves across 10 escalating security worlds to hold levers, weight pressure plates, evade patrols, steal the vault loot, and escape before the 60-second loop expires.

---

### User Review & Critical Decisions

> [!IMPORTANT]
> The choices below were confirmed during clarification and govern the gameplay feel, visual presentation, and campaign progression.

- **Confirmed Decision 1 (Movement Feel)**: Step-by-step tile movement with smooth visual interpolation, running on a locked 60 Hz deterministic simulation so every step and interaction aligns cleanly across ghost timelines.
- **Confirmed Decision 2 (Visual Direction)**: Tactical Blueprint Slate — crisp architectural vault floorplans on deep slate canvas (`#0F172A` / `#1E293B`), precision cyan blueprint highlights (`#22D3EE`), restrained amber interaction cues (`#F59E0B`), and clear crimson security cones (`#EF4444`).
- **Confirmed Decision 3 (Campaign Progression)**: Sequential unlocking from World 1 Level 1 through World 10 Level 100, paired with an optional **Sandbox Unlock All** toggle inside Settings for players who want immediate access to later worlds.

---

### 1. Overview & Core Concept

- **What It Does**: Delivers a complete, client-side 100-level time-loop stealth puzzle campaign in HTML5 Canvas 2D and TypeScript. Each attempt records movement and interaction inputs against a 60 Hz clock; rewinding resets the vault and spawns a translucent Ghost that executes the exact recorded sequence alongside the player's next attempt.
- **Target Audience**: Strategy, stealth, and puzzle enthusiasts who enjoy deterministic choreography (similar to *Monaco* or *Chronotron*-style time-loop planning) with zero installation, zero backend dependencies, and instant browser playability.
- **Key Value**: Past runs are active puzzle-solving partners rather than passive recordings—ghosts flip levers, hold pressure plates, draw guard/camera attention (derezzing if spotted), and coordinate in real time with the active thief.

---

### 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Main Menu**: Clean tactical briefing screen with the REPLAY HEIST emblem, primary **Play / Continue** action, **100-Level World Map**, **Daily Seeded Heist**, **Watch Replay Code**, **How to Play**, **Settings** (Audio + Sandbox Unlock), and **Credits**.
  2. **Campaign Map (10 Worlds × 10 Levels)**: Tabbed or stepped world switcher across all 10 themed security sectors showing unlocked/locked states, S/A/B rank badges, best times, and optimal ghost targets.
  3. **Active Heist Loop**:
     - Top tactical HUD displays World/Level name, 60.0s countdown timer, Run counter, Ghost slots (`Active / Max Cap`), Strike indicators (`3-Strike Reset` shield), current objective (`Collect Loot` → `Reach Exit`), and contextual interaction prompt.
     - Compact **Ghost Timeline Strip** beneath the header marks each active ghost's color-coded track, interaction timestamps, and derez events.
     - **Rewind Sequence (`R`)**: Triggers a crisp blueprint scan-sweep transition, commits the current run into the ghost roster, resets guards/doors/loot to tick `0`, and launches the next run seamlessly.
     - **Three-Strike Reset**: Failing 3 consecutive runs (guard/camera/laser detection or timeout without escaping) triggers a full sector reset—clearing ghosts, restoring initial guard states, and resetting strikes.
  4. **Victory, Failure & Replay Inspection**:
     - **Victory**: Displays Rank (`S`, `A`, or `B`), ghosts used vs. optimal target, completion time, total runs, a one-click **Copy Replay Code** button, **Watch Full Replay** mode, and **Next Level**.
     - **Failure**: Explains the exact cause (Guard Sighted, Camera Sweep, Laser Breach, Loop Timeout), shows remaining strikes, and offers instant Retry or Full Sector Reset.

- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Tactical Blueprint Slate — architectural drafting-table precision meets high-security vault schematics. Clean hairline grid rules, chamfered wall geometry, soft directional vision cones with hatched danger edges, and distinct translucent blueprint ghost silhouettes numbered `G1`–`G4`.
  - *Color Palette (60-30-10 Budget)*:
    - **60% Canvas & Backdrop**: Deep Blueprint Slate (`#0B1120`) and Structural Vault Floor (`#131C31`) with subtle 1px drafting grid lines (`#1E293B`).
    - **30% Architectural Surfaces & HUD**: Slate Panels (`#182235`), hairline borders (`#2A3950`), crisp off-white primary text (`#F1F5F9`), muted steel secondary text (`#94A3B8`).
    - **10% High-Intent Accents**: Electric Cyan (`#06B6D4` / `#22D3EE`) for player & blueprint cues, Ghost Indigo/Teal/Violet/Sky hues for Ghosts 1–4, Telemetry Amber (`#F59E0B`) for loot & switches, and Security Crimson (`#EF4444`) for guards, cameras, and active lasers.
  - *Typography & Hierarchy*: `Outfit` for bold geometric titles and level headers, `Plus Jakarta Sans` for crisp UI prose and briefings, and `JetBrains Mono` with `tabular-nums` for the 60s countdown clock, tick timelines, and replay codes.
  - *Interactive Feedback & Motion*: Smooth tile-to-tile cubic-out interpolation across a fixed step cadence, crisp key-press visual ripples on levers/plates, pulsing radar sweep arcs on cameras, and <=200ms compositor transitions on menus and modals.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Discrete Step-Grid Simulation with Input Buffering**
  - *Chosen Approach*: Characters occupy integer grid coordinates `(x, y)` and execute a discrete move every `10` simulation ticks (`6` tiles/sec at 60 Hz), with a deterministic 1-step input buffer and smooth Canvas visual interpolation between `prevPos` and `targetPos`.
  - *Why*: Eliminates sub-pixel floating-point drift, corner-snagging, and frame-rate desyncs. Holding or tapping `WASD`/`Arrows` feels responsive while guaranteeing 100% identical ghost coordinates across replays and shared replay codes.
  - *Alternatives Considered*: Free continuous velocity movement, which introduces floating-point rounding differences and makes precise pressure-plate / laser timing frustrating to replicate across runs.

- **Decision 2: Hand-Architected Mechanics + Verified 100-Level JSON Suite**
  - *Chosen Approach*: Store all 100 levels as validated JSON definitions across 10 worlds, pairing handcrafted world-intro/boss stages with structured puzzle archetypes and running an automated headless 60 Hz simulation solver check during build/verification so every single level from 1 to 100 is proven solvable within its ghost cap and 60s timer.
  - *Why*: Guarantees zero impossible levels, consistent progressive difficulty across all 10 worlds, and immediate validation via `LevelValidator`.
  - *Alternatives Considered*: Unverified procedural level generation at runtime, which risks impossible guard overlaps or broken puzzle dependencies.

- **Decision 3: Procedural Web Audio Synthesizer & Client-Only Persistence**
  - *Chosen Approach*: Synthesize all 12+ sound cues directly via Web Audio API oscillators and filtered noise buffers, and persist progression, best ranks, settings, and daily heist status in versioned `localStorage` with safe fallback parsing.
  - *Why*: Zero external asset failures, instant load times, offline-capable static deployment, and clean volume/mute control.

---

### 4. Technical Architecture & Data Strategy

- **Architecture & Component Diagram**:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          React UI & Menu Shell                          │
│  MainMenu · World/LevelSelect (100) · DailyHeist · ReplayCode · HUD     │
│  VictoryModal · FailureModal · PauseMenu · Settings (Audio + Sandbox)   │
└───────────────────────────────┬────────────────────────┬────────────────┘
                                │ state snapshots        │ commands / keys
                                ▼                        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     Fixed 60 Hz Deterministic Engine                    │
│  FixedTimestep Loop (1/60s accumulator) ──► InputRecorder (tick map)    │
│                                                                         │
│  Simulation World State (Tick 0 .. 3600):                               │
│  ┌──────────────┐   ┌───────────────────┐   ┌────────────────────────┐  │
│  │ ActivePlayer │   │ GhostManager (1-4)│   │ Security & Mechanisms  │  │
│  │ Step-Grid    │   │ Tick Replay +     │   │ Guards (Patrol FSM)    │  │
│  │ Interaction  │   │ Derez on Detect   │   │ Cameras (Sweep Angles) │  │
│  └──────┬───────┘   └─────────┬─────────┘   │ Lasers (Cycle/Switch)  │  │
│         │                     │             │ Levers · Plates · Doors│  │
│         └──────────┬──────────┴─────────────┴───────────┬────────────┘  │
│                    ▼                                    ▼               │
│          Blueprint Canvas 2D Renderer          Web Audio Synthesizer    │
└───────────────────────────────────────┬─────────────────────────────────┘
                                        │
        ┌───────────────────────────────┼───────────────────────────────┐
        ▼                               ▼                               ▼
┌───────────────┐             ┌──────────────────┐            ┌──────────────────┐
│ Level Loader  │             │ ReplayCodeSystem │            │ LocalStorage     │
│ & Validator   │             │ Encode / Decode  │            │ Progression,     │
│ (100 JSONs +  │             │ Share & Playback │            │ Ranks & Settings │
│  Daily Seed)  │             └──────────────────┘            └──────────────────┘
└───────────────┘
```

- **Data Model & State**:
  - **Level Definition (JSON)**: `id` (1–100), `world` (1–10), `name`, `difficulty`, `width`, `height`, `grid` (walls/floors), `spawn`, `loot`, `exit`, `guards` (waypoints + vision range + speed), `cameras` (position + base angle + sweep arc + period), `levers` (position + linked target IDs + mode), `pressurePlates` (position + linked target IDs), `doors` (position + required switch IDs + logic `AND`/`OR`), `lasers` (cells + cycle on/off ticks + optional disable switch IDs), `maxGhosts` (2–4), `optimalGhosts` (S-rank target), `timeLimitTicks` (3600).
  - **Recording Stream**: Compact array of `(tick, actionCode)` tuples per run (Move N/S/E/W, Interact, Rewind) paired with `levelId` and engine version hash for deterministic replay codes.
  - **Player Progression (`localStorage`)**: `unlockedLevel`, `completedLevels` map (`bestRank`, `bestTimeTicks`, `bestGhostsUsed`), `dailyCompletions` map by `YYYY-MM-DD`, and `settings` (`masterVolume`, `sfxVolume`, `muted`, `sandboxUnlockAll`).

- **Interactive Component & State Mapping**:
  - **Simulation Controls**: Keyboard listener feeds buffered directional/interact/rewind/pause commands into the 60 Hz step loop; `ESC` pauses both simulation and Web Audio cleanly, and browser `visibilitychange` auto-pauses when tab-hidden.
  - **Replay & Daily Flows**: `ReplayCodeSystem` serializes `(version, levelId, ghostRuns[])` into compact URL-safe Base64 with checksum validation, allowing immediate loading into a dedicated **Replay Playback View** with speed/pause controls. `DailyChallengeSystem` hashes the current UTC date string via a seeded PRNG to select and configure a deterministic daily vault challenge with a shared leaderboard-free personal completion badge.
