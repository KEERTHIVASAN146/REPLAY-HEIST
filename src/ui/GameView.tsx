import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { FixedTimestepLoop } from '../engine/FixedTimestep';
import { InputManager } from '../engine/InputManager';
import { BlueprintRenderer } from '../engine/Renderer';
import { Simulation } from '../engine/Simulation';
import { AudioSystem } from '../systems/AudioSystem';
import { computeRank } from '../systems/RankingSystem';
import { generateReplayCode } from '../systems/ReplayCodeSystem';
import type {
  CloudSaveStatus,
  DominoEvent,
  FailureReason,
  GameSettings,
  LevelCompletionRecord,
  LevelData,
  ProgressionData,
  Rank,
  RecordedRun,
  ReplayPayload,
} from '../types/game';

const GHOST_BADGE_COLORS = [
  'text-sky-300 border-sky-400/50 bg-sky-500/10',
  'text-violet-300 border-violet-400/50 bg-violet-500/10',
  'text-emerald-300 border-emerald-400/50 bg-emerald-500/10',
  'text-orange-300 border-orange-400/50 bg-orange-500/10',
];

const FAILURE_MESSAGES: Record<FailureReason, { title: string; detail: string }> = {
  GUARD_DETECTED: {
    title: 'Detected by Patrol Guard',
    detail: 'A guard spotted you inside their vision cone.',
  },
  CAMERA_DETECTED: {
    title: 'Caught by Security Camera',
    detail: 'A surveillance sweep locked onto your position.',
  },
  LASER_BREACH: {
    title: 'Laser Barrier Triggered',
    detail: 'You crossed an active laser grid without disabling or waiting out the cycle.',
  },
  TIME_EXPIRED: {
    title: '60-Second Loop Expired',
    detail: 'The vault loop closed before you extracted the core and reached the exit.',
  },
};

interface GameViewProps {
  level: LevelData;
  isDaily?: boolean;
  dailyDateKey?: string;
  initialReplayPayload?: ReplayPayload | null;
  progression: ProgressionData;
  settings: GameSettings;
  saveStatus?: CloudSaveStatus;
  onUpdateSettings: (next: GameSettings) => void;
  onAttemptStart?: (levelId: number) => void;
  onRunFailed?: (ghostsActive: number) => void;
  onVictory: (
    level: LevelData,
    ghostsUsed: number,
    timeTicks: number,
    runsTaken: number,
    failedRunsInAttempt: number
  ) => Rank;
  onNextLevel: () => void;
  onBackToMenu: () => void;
  onOpenLevelSelect: () => void;
}

interface HudSnapshot {
  tick: number;
  timeLimitTicks: number;
  lootCollected: boolean;
  exitUnlocked: boolean;
  nearLever: boolean;
  nearLeverActive: boolean;
  nearLeverLocked: boolean;
  ghostAliveFlags: boolean[];
  ghostDerezTicks: (number | null)[];
  camerasActive: number;
  lasersActive: number;
  powerRoutes: {
    id: string;
    label: string;
    route: string;
    powered: boolean;
    overloaded: boolean;
  }[];
  recentDominoEvents: DominoEvent[];
}

export const GameView: React.FC<GameViewProps> = ({
  level,
  isDaily = false,
  dailyDateKey,
  initialReplayPayload = null,
  progression,
  settings,
  saveStatus = 'SAVED',
  onUpdateSettings,
  onAttemptStart,
  onRunFailed,
  onVictory,
  onNextLevel,
  onBackToMenu,
  onOpenLevelSelect,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<BlueprintRenderer>(new BlueprintRenderer());
  const inputRef = useRef<InputManager>(new InputManager());
  const simRef = useRef<Simulation | null>(null);
  const loopRef = useRef<FixedTimestepLoop | null>(null);

  const [ghostRuns, setGhostRuns] = useState<RecordedRun[]>(() =>
    initialReplayPayload ? initialReplayPayload.runs.slice(0, -1) : []
  );
  const [replayMode, setReplayMode] = useState<boolean>(Boolean(initialReplayPayload));
  const [replayPrimaryRun, setReplayPrimaryRun] = useState<RecordedRun | null>(() =>
    initialReplayPayload ? initialReplayPayload.runs[initialReplayPayload.runs.length - 1] : null
  );
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);

  const [runNumber, setRunNumber] = useState(1);
  const [strikes, setStrikes] = useState(0);
  const [paused, setPaused] = useState(false);
  const [rewindBanner, setRewindBanner] = useState<string | null>(null);
  const rewindAnimRef = useRef<number>(0);
  const failedRunsInAttemptRef = useRef<number>(0);

  const [victoryInfo, setVictoryInfo] = useState<{
    rank: Rank;
    ghostsUsed: number;
    timeTicks: number;
    runsTaken: number;
    replayCode: string;
    allRuns: RecordedRun[];
  } | null>(null);

  const [failureInfo, setFailureInfo] = useState<{
    reason: FailureReason;
    strikesAfter: number;
    threeStrikeReset: boolean;
    preservedAsGhost: boolean;
  } | null>(null);

  const [copiedCode, setCopiedCode] = useState(false);

  const [hud, setHud] = useState<HudSnapshot>({
    tick: 0,
    timeLimitTicks: level.timeLimitTicks,
    lootCollected: false,
    exitUnlocked: false,
    nearLever: false,
    nearLeverActive: false,
    nearLeverLocked: false,
    ghostAliveFlags: [],
    ghostDerezTicks: [],
    camerasActive: level.cameras.length,
    lasersActive: 0,
    powerRoutes: [],
    recentDominoEvents: [],
  });

  // Track latest state in refs for FixedTimestep callbacks
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const replayModeRef = useRef(replayMode);
  replayModeRef.current = replayMode;
  const replaySpeedRef = useRef(replaySpeed);
  replaySpeedRef.current = replaySpeed;
  const ghostRunsRef = useRef(ghostRuns);
  ghostRunsRef.current = ghostRuns;
  const runNumberRef = useRef(runNumber);
  runNumberRef.current = runNumber;
  const strikesRef = useRef(strikes);
  strikesRef.current = strikes;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = Boolean(victoryInfo || failureInfo);

  const previousBest: LevelCompletionRecord | undefined = useMemo(() => {
    if (isDaily) return undefined;
    return progression.completedLevels[level.id];
  }, [isDaily, level.id, progression.completedLevels]);

  const syncHudFromSim = useCallback((sim: Simulation) => {
    const s = sim.state;
    const px = s.player.x;
    const py = s.player.y;
    let nearLever = false;
    let nearLeverActive = false;
    let nearLeverLocked = false;
    for (let i = 0; i < s.levers.length; i++) {
      const l = s.levers[i];
      if (Math.abs(l.x - px) + Math.abs(l.y - py) <= 1) {
        nearLever = true;
        nearLeverActive = l.active;
        nearLeverLocked = l.locked;
        break;
      }
    }
    const recentDominoEvents = s.dominoHistory
      .filter((ev) => s.tick - ev.tick <= 210)
      .slice(-5);

    setHud({
      tick: s.tick,
      timeLimitTicks: s.timeLimitTicks,
      lootCollected: s.lootCollected,
      exitUnlocked: s.exitUnlocked,
      nearLever,
      nearLeverActive,
      nearLeverLocked,
      ghostAliveFlags: s.ghosts.map((g) => g.alive),
      ghostDerezTicks: s.ghosts.map((g) => g.derezzedAtTick),
      camerasActive: s.cameras.filter((c) => !c.disabled).length,
      lasersActive: s.lasers.filter((l) => l.isActive && !l.disabled).length,
      powerRoutes: s.powerCircuits.map((c) => ({
        id: c.id,
        label: c.label,
        route: c.route,
        powered: c.powered,
        overloaded: c.overloaded,
      })),
      recentDominoEvents,
    });
  }, []);

  const initSimulation = useCallback(
    (runs: RecordedRun[], isReplay: boolean, primaryRun: RecordedRun | null) => {
      rendererRef.current.resetEffects();
      inputRef.current.clear();
      const sim = new Simulation(level, runs, {
        replayPlaybackMode: isReplay,
        primaryPlaybackRun: primaryRun,
      });
      simRef.current = sim;
      syncHudFromSim(sim);
    },
    [level, syncHudFromSim]
  );

  // Full reset when level changes
  useEffect(() => {
    const startRuns = initialReplayPayload
      ? initialReplayPayload.runs.slice(0, -1)
      : [];
    const startPrimary = initialReplayPayload
      ? initialReplayPayload.runs[initialReplayPayload.runs.length - 1]
      : null;
    const startReplayMode = Boolean(initialReplayPayload);

    setGhostRuns(startRuns);
    setReplayMode(startReplayMode);
    setReplayPrimaryRun(startPrimary);
    setRunNumber(1);
    setStrikes(0);
    failedRunsInAttemptRef.current = 0;
    setPaused(false);
    setVictoryInfo(null);
    setFailureInfo(null);
    setRewindBanner(null);
    setCopiedCode(false);
    initSimulation(startRuns, startReplayMode, startPrimary);
    if (!startReplayMode && onAttemptStart) {
      onAttemptStart(level.id);
    }
  }, [level.id, initialReplayPayload, initSimulation, onAttemptStart]);

  // Trigger manual rewind (R)
  const triggerManualRewind = useCallback(() => {
    const sim = simRef.current;
    if (!sim || replayModeRef.current || modalOpenRef.current || pausedRef.current) {
      return;
    }

    const newRun: RecordedRun = {
      actions: [...sim.currentRecording],
      endTick: sim.state.tick,
      outcome: 'REWIND',
    };

    const existing = ghostRunsRef.current;
    let nextGhosts: RecordedRun[];
    if (existing.length < level.maxGhosts) {
      nextGhosts = [...existing, newRun];
    } else {
      // Respect ghost cap strictly: replace oldest ghost slot
      nextGhosts = [...existing.slice(1), newRun];
    }

    AudioSystem.playRewind();
    setTimeout(() => AudioSystem.playGhostSpawn(), 140);

    rewindAnimRef.current = 1;
    const nextRunNum = runNumberRef.current + 1;
    setGhostRuns(nextGhosts);
    setRunNumber(nextRunNum);
    setStrikes(0); // Intentional tactical rewind clears consecutive failure streak
    setRewindBanner(`Rewind Complete · Run #${nextRunNum} · ${nextGhosts.length} Ghost${nextGhosts.length === 1 ? '' : 's'} Active`);
    setTimeout(() => setRewindBanner(null), 1800);

    initSimulation(nextGhosts, false, null);
  }, [initSimulation, level.maxGhosts]);

  const handleFullSectorReset = useCallback(() => {
    setGhostRuns([]);
    setReplayMode(false);
    setReplayPrimaryRun(null);
    setRunNumber(1);
    setStrikes(0);
    failedRunsInAttemptRef.current = 0;
    setPaused(false);
    setVictoryInfo(null);
    setFailureInfo(null);
    setRewindBanner(null);
    initSimulation([], false, null);
    if (onAttemptStart) {
      onAttemptStart(level.id);
    }
  }, [initSimulation, level.id, onAttemptStart]);

  const handleRetryAfterFailure = useCallback(() => {
    if (!failureInfo) return;
    if (failureInfo.threeStrikeReset) {
      handleFullSectorReset();
      return;
    }
    setFailureInfo(null);
    setRunNumber((r) => r + 1);
    initSimulation(ghostRunsRef.current, false, null);
  }, [failureInfo, handleFullSectorReset, initSimulation]);

  const handleWatchReplay = useCallback(() => {
    if (!victoryInfo) return;
    const runs = victoryInfo.allRuns;
    const ghosts = runs.slice(0, -1);
    const primary = runs[runs.length - 1];
    setVictoryInfo(null);
    setGhostRuns(ghosts);
    setReplayPrimaryRun(primary);
    setReplayMode(true);
    setPaused(false);
    initSimulation(ghosts, true, primary);
  }, [victoryInfo, initSimulation]);

  const handleReplayCodeRestart = useCallback(() => {
    setPaused(false);
    setVictoryInfo(null);
    setFailureInfo(null);
    initSimulation(ghostRunsRef.current, true, replayPrimaryRun);
  }, [initSimulation, replayPrimaryRun]);

  // Attach keyboard + fixed 60 Hz simulation + canvas renderer
  useEffect(() => {
    const input = inputRef.current;
    input.attach();

    const handleVisibility = () => {
      if (document.hidden && !modalOpenRef.current) {
        setPaused(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let hudTickCounter = 0;

    const loop = new FixedTimestepLoop(
      () => {
        // Decay rewind visual sweep smoothly
        if (rewindAnimRef.current > 0) {
          rewindAnimRef.current = Math.max(0, rewindAnimRef.current - 0.045);
        }

        const events = input.consumeForTick();
        if (events.pausePressed && !modalOpenRef.current) {
          setPaused((prev) => !prev);
          return;
        }
        if (events.rewindPressed && !replayModeRef.current && !modalOpenRef.current && !pausedRef.current) {
          triggerManualRewind();
          return;
        }

        if (pausedRef.current || modalOpenRef.current) {
          return;
        }

        const sim = simRef.current;
        if (!sim || sim.state.phase !== 'RUNNING') {
          return;
        }

        const stepsToRun = replayModeRef.current ? replaySpeedRef.current : 1;
        for (let s = 0; s < stepsToRun; s++) {
          if (sim.state.phase !== 'RUNNING') break;
          const nextState = sim.step(
            replayModeRef.current
              ? undefined
              : {
                  moveDir: events.moveDir,
                  interactPressed: events.interactPressed,
                }
          );
          AudioSystem.processEvents(nextState.events, nextState.dominoEvents);

          if (nextState.phase === 'WON') {
            syncHudFromSim(sim);
            if (replayModeRef.current) {
              setRewindBanner('Replay Playback Complete');
              setPaused(true);
            } else {
              const finalRun: RecordedRun = {
                actions: [...sim.currentRecording],
                endTick: nextState.tick,
                outcome: 'COMPLETED',
              };
              const allRuns = [...ghostRunsRef.current, finalRun];
              const ghostsUsed = ghostRunsRef.current.length;
              const timeTicks = nextState.tick;
              const runsTaken = runNumberRef.current;
              const rank = onVictory(
                level,
                ghostsUsed,
                timeTicks,
                runsTaken,
                failedRunsInAttemptRef.current
              );
              const replayCode = generateReplayCode({
                v: 1,
                levelId: level.id,
                runs: allRuns,
                isDaily,
                dailyDateKey,
              });
              setStrikes(0);
              setVictoryInfo({
                rank,
                ghostsUsed,
                timeTicks,
                runsTaken,
                replayCode,
                allRuns,
              });
            }
            break;
          }

          if (nextState.phase === 'FAILED') {
            syncHudFromSim(sim);
            if (replayModeRef.current) {
              setPaused(true);
              break;
            }
            failedRunsInAttemptRef.current += 1;
            if (onRunFailed) {
              onRunFailed(ghostRunsRef.current.length);
            }
            const reason = nextState.failureReason ?? 'TIME_EXPIRED';
            const nextStrikes = strikesRef.current + 1;
            const threeStrikeReset = nextStrikes >= 3;

            let preservedAsGhost = false;
            if (!threeStrikeReset) {
              const failedRun: RecordedRun = {
                actions: [...sim.currentRecording],
                endTick: nextState.tick,
                outcome: 'FAILED',
              };
              if (ghostRunsRef.current.length < level.maxGhosts) {
                setGhostRuns([...ghostRunsRef.current, failedRun]);
                preservedAsGhost = true;
              }
            } else {
              setGhostRuns([]);
            }

            setStrikes(nextStrikes);
            setFailureInfo({
              reason,
              strikesAfter: nextStrikes,
              threeStrikeReset,
              preservedAsGhost,
            });
            break;
          }
        }

        hudTickCounter++;
        if (
          hudTickCounter % 3 === 0 ||
          sim.state.events.length > 0 ||
          sim.state.dominoEvents.length > 0
        ) {
          syncHudFromSim(sim);
        }
      },
      (alpha) => {
        const canvas = canvasRef.current;
        const container = containerRef.current;
        const sim = simRef.current;
        if (!canvas || !container || !sim) return;

        const rect = container.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.max(320, Math.floor(rect.width));
        const targetH = Math.max(240, Math.floor(rect.height));

        if (canvas.width !== Math.floor(targetW * dpr) || canvas.height !== Math.floor(targetH * dpr)) {
          canvas.width = Math.floor(targetW * dpr);
          canvas.height = Math.floor(targetH * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.save();
        ctx.scale(dpr, dpr);
        rendererRef.current.render(ctx, targetW, targetH, level, sim.state, alpha, {
          rewindProgress: rewindAnimRef.current,
          showWiring: true,
        });
        ctx.restore();
      }
    );

    loopRef.current = loop;
    loop.start();

    return () => {
      loop.stop();
      input.detach();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [
    dailyDateKey,
    isDaily,
    level,
    onRunFailed,
    onVictory,
    syncHudFromSim,
    triggerManualRewind,
  ]);

  const remainingSec = Math.max(0, (hud.timeLimitTicks - hud.tick) / 60);
  const timerColor =
    remainingSec <= 5
      ? 'text-red-400'
      : remainingSec <= 15
        ? 'text-amber-400'
        : 'text-cyan-300';

  const objectiveText = hud.lootCollected
    ? 'Reach the unlocked Exit pad'
    : 'Collect the amber Vault Core';

  const handleCopyReplayCode = async () => {
    if (!victoryInfo) return;
    try {
      await navigator.clipboard.writeText(victoryInfo.replayCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Fallback ignored if clipboard permission blocked
    }
  };

  return (
    <div className="h-screen bg-[#0B1120] text-[#F1F5F9] flex flex-col overflow-hidden select-none">
      {/* Top Tactical HUD */}
      <header className="shrink-0 bg-[#131C31] border-b border-[#2A3950] px-4 py-2.5 flex flex-wrap items-center justify-between gap-4">
        {/* Left: Back + Sector Identity */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToMenu}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs font-medium text-[#CBD5E1] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Menu
          </button>

          <div className="min-w-0">
            <div className="text-[11px] font-mono text-cyan-400 truncate">
              {isDaily ? 'Daily Seeded Heist' : `World ${level.world} · Level ${level.id}/100`}
            </div>
            <div className="font-[Outfit] font-bold text-sm sm:text-base text-[#F1F5F9] truncate">
              {level.name}
            </div>
          </div>
        </div>

        {/* Center: Timer, Run, Ghosts, Strikes */}
        <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs font-mono tabular-nums">
          <div>
            <div className="text-[10px] text-[#64748B]">TIMER</div>
            <div className={`text-base sm:text-lg font-bold ${timerColor}`}>
              {remainingSec.toFixed(1)}s
            </div>
          </div>

          {!replayMode ? (
            <>
              <div>
                <div className="text-[10px] text-[#64748B]">RUN</div>
                <div className="text-sm font-semibold text-[#F1F5F9]">#{runNumber}</div>
              </div>

              <div>
                <div className="text-[10px] text-[#64748B]">GHOSTS</div>
                <div className="text-sm font-semibold text-[#F1F5F9]">
                  {ghostRuns.length} / {level.maxGhosts}{' '}
                  <span className="text-[11px] text-[#64748B]">(S≤{level.optimalGhosts})</span>
                </div>
              </div>

              <div>
                <div className="text-[10px] text-[#64748B]">STRIKES</div>
                <div
                  className={`text-sm font-semibold ${
                    strikes >= 2 ? 'text-red-400' : 'text-[#F1F5F9]'
                  }`}
                >
                  {strikes} / 3
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-cyan-400" />
              <span className="text-cyan-300 font-semibold">Replay Playback</span>
              <div className="flex items-center gap-1 ml-2">
                {([1, 2, 4] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setReplaySpeed(spd)}
                    className={`px-2 py-1 rounded text-xs cursor-pointer ${
                      replaySpeed === spd
                        ? 'bg-cyan-500 text-[#0B1120] font-bold'
                        : 'bg-[#182235] text-[#94A3B8]'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {!replayMode ? (
            <>
              <button
                type="button"
                onClick={triggerManualRewind}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/50 text-cyan-300 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Rewind (R)
              </button>
              <button
                type="button"
                onClick={handleFullSectorReset}
                title="Reset sector and clear all ghosts"
                className="px-2.5 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer whitespace-nowrap"
              >
                Reset
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleReplayCodeRestart}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs text-[#F1F5F9] cursor-pointer"
            >
              <FastForward className="w-3.5 h-3.5 text-cyan-400" />
              Restart Replay
            </button>
          )}

          <span
            className={`hidden md:inline text-[10px] font-mono px-2 py-1 rounded border border-[#2A3950] bg-[#0B1120] ${
              saveStatus === 'SAVING'
                ? 'text-cyan-300'
                : saveStatus === 'ERROR_RETRYING' || saveStatus === 'OFFLINE_QUEUED'
                  ? 'text-amber-300'
                  : 'text-emerald-400'
            }`}
          >
            {saveStatus === 'SAVING'
              ? 'SAVING...'
              : saveStatus === 'ERROR_RETRYING'
                ? 'SAVE FAILED — RETRYING'
                : saveStatus === 'OFFLINE_QUEUED'
                  ? 'OFFLINE'
                  : 'SAVED'}
          </span>

          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
            aria-label={settings.muted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
          >
            {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label="Pause Game"
            className="p-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Secondary Objective & Ghost Timeline Strip */}
      <div className="shrink-0 bg-[#0F172A] border-b border-[#1E293B] px-4 py-1.5 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`font-medium ${
              hud.lootCollected ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            Objective: {objectiveText}
          </span>
          {hud.nearLever && (
            <span className={`font-mono ${hud.nearLeverLocked ? 'text-red-400' : 'text-cyan-300'}`}>
              {hud.nearLeverLocked
                ? '· Mechanism Locked by Power Network'
                : `· Press [E] to ${hud.nearLeverActive ? 'Deactivate' : 'Activate'} Lever`}
            </span>
          )}
          {!hud.nearLever && level.hint && (
            <span className="hidden lg:inline text-[#64748B] truncate max-w-md">
              · {level.hint}
            </span>
          )}
        </div>

        {/* Active Ghost Slots, Power Bus & Security Readout */}
        <div className="flex items-center gap-3 flex-wrap">
          {ghostRuns.map((run, idx) => {
            const alive = hud.ghostAliveFlags[idx] ?? true;
            const derezTick = hud.ghostDerezTicks[idx];
            return (
              <div
                key={idx}
                className={`px-2 py-0.5 rounded border text-[11px] font-mono tabular-nums ${
                  alive
                    ? GHOST_BADGE_COLORS[idx % GHOST_BADGE_COLORS.length]
                    : 'text-[#64748B] border-[#334155] bg-[#131C31] line-through'
                }`}
              >
                G{idx + 1} · {(run.endTick / 60).toFixed(1)}s
                {!alive && derezTick !== null ? ' (Derezzed)' : ''}
              </div>
            );
          })}
          {hud.powerRoutes.length > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
              {hud.powerRoutes
                .map((p) =>
                  p.overloaded
                    ? `${p.id}: OVERLOAD`
                    : `${p.id}: ${p.powered ? p.route : 'OFF'}`
                )
                .join(' · ')}
            </span>
          )}
          <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
            Cam {hud.camerasActive} · Lasers {hud.lasersActive}
          </span>
        </div>
      </div>

      {/* Main Blueprint Canvas Viewport */}
      <main ref={containerRef} className="relative flex-1 min-h-0 w-full bg-[#0B1120]">
        <canvas ref={canvasRef} className="block w-full h-full" />

        {/* Rewind Notification Banner */}
        {rewindBanner && (
          <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg bg-[#131C31]/95 border border-cyan-400/60 text-xs font-mono text-cyan-300 shadow-lg">
            {rewindBanner}
          </div>
        )}

        {/* Domino Chain-Reaction Event Feed */}
        {hud.recentDominoEvents.length > 0 && (
          <div className="pointer-events-none absolute top-3 right-3 max-w-xs w-full bg-[#0F172A]/90 border border-[#2A3950] rounded-lg px-3 py-2 space-y-1 shadow-lg">
            <div className="text-[10px] font-mono tracking-wider uppercase text-[#64748B]">
              Domino Protocol Cascade
            </div>
            {hud.recentDominoEvents.map((ev) => (
              <div
                key={ev.id}
                className={`text-[11px] font-mono truncate ${
                  ev.newState === 'OVERLOADED' || ev.newState === 'LOCKED'
                    ? 'text-red-300'
                    : ev.affectedSystem === 'GUARD'
                      ? 'text-amber-300'
                      : 'text-cyan-300'
                } ${ev.parentEventId ? 'pl-2.5 text-[#CBD5E1]' : 'font-semibold'}`}
              >
                {ev.parentEventId ? `↳ ${ev.label}` : ev.label}
              </div>
            ))}
          </div>
        )}

        {/* Compact Progress Timeline Bar at Bottom of Viewport */}
        <div className="pointer-events-none absolute bottom-3 left-4 right-4 max-w-xl mx-auto">
          <div className="h-1.5 bg-[#182235] rounded-full overflow-hidden border border-[#2A3950]">
            <div
              className="h-full bg-cyan-400 transition-none"
              style={{
                width: `${Math.min(100, (hud.tick / Math.max(1, hud.timeLimitTicks)) * 100)}%`,
              }}
            />
          </div>
        </div>
      </main>

      {/* Pause Modal */}
      {paused && !victoryInfo && !failureInfo && (
        <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131C31] border border-[#2A3950] rounded-xl max-w-sm w-full p-6 space-y-5">
            <div>
              <div className="text-xs font-mono text-cyan-400">
                {isDaily ? 'Daily Heist' : `World ${level.world} · Level ${level.id}`}
              </div>
              <h2 className="font-[Outfit] text-2xl font-bold text-[#F1F5F9] mt-0.5">
                Paused
              </h2>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setPaused(false)}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-sm cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Resume
              </button>
              <button
                type="button"
                onClick={handleFullSectorReset}
                className="w-full py-2.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-sm font-medium text-[#F1F5F9] cursor-pointer"
              >
                Restart Sector (Clear Ghosts)
              </button>
              {!isDaily && (
                <button
                  type="button"
                  onClick={onOpenLevelSelect}
                  className="w-full py-2.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-sm font-medium text-[#CBD5E1] cursor-pointer"
                >
                  Level Selection
                </button>
              )}
              <button
                type="button"
                onClick={onBackToMenu}
                className="w-full py-2.5 rounded-lg bg-transparent hover:bg-[#182235] text-sm text-[#94A3B8] cursor-pointer"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Failure Modal */}
      {failureInfo && (
        <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131C31] border border-red-500/40 rounded-xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-[Outfit] text-xl font-bold text-[#F1F5F9]">
                  {FAILURE_MESSAGES[failureInfo.reason].title}
                </h2>
                <p className="text-sm text-[#94A3B8] mt-1">
                  {FAILURE_MESSAGES[failureInfo.reason].detail}
                </p>
              </div>
            </div>

            <div className="bg-[#0B1120] border border-[#2A3950] rounded-lg p-4 space-y-2 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Consecutive Strikes</span>
                <span
                  className={
                    failureInfo.threeStrikeReset ? 'text-red-400 font-bold' : 'text-amber-300'
                  }
                >
                  {failureInfo.strikesAfter} / 3
                </span>
              </div>
              {failureInfo.threeStrikeReset ? (
                <p className="text-red-300 font-sans pt-1">
                  Three consecutive failed runs reached. Sector reset: all ghosts and guard
                  positions will restore to initial state.
                </p>
              ) : failureInfo.preservedAsGhost ? (
                <p className="text-cyan-300 font-sans pt-1">
                  Your recorded actions from this run were saved as Ghost #{ghostRuns.length}.
                </p>
              ) : (
                <p className="text-[#94A3B8] font-sans pt-1">
                  Ghost cap ({level.maxGhosts}) active. Your existing ghosts remain deployed.
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-3 justify-end">
              {!failureInfo.threeStrikeReset && (
                <button
                  type="button"
                  onClick={handleFullSectorReset}
                  className="px-4 py-2 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-sm text-[#CBD5E1] cursor-pointer"
                >
                  Full Reset
                </button>
              )}
              <button
                type="button"
                onClick={handleRetryAfterFailure}
                className="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-sm cursor-pointer"
              >
                {failureInfo.threeStrikeReset ? 'Restart Level' : 'Retry Run'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory Modal */}
      {victoryInfo && (
        <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131C31] border border-cyan-500/40 rounded-xl max-w-lg w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-emerald-400">
                  {isDaily
                    ? `Daily Heist Complete · ${dailyDateKey}`
                    : `World ${level.world} · Level ${level.id} Cleared`}
                </div>
                <h2 className="font-[Outfit] text-2xl font-bold text-[#F1F5F9] mt-0.5">
                  Heist Completed
                </h2>
              </div>
              <div
                className={`px-3.5 py-2 rounded-lg border font-[Outfit] text-2xl font-extrabold ${
                  victoryInfo.rank === 'S'
                    ? 'bg-amber-500/15 border-amber-400 text-amber-300'
                    : victoryInfo.rank === 'A'
                      ? 'bg-cyan-500/15 border-cyan-400 text-cyan-300'
                      : 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                }`}
              >
                {victoryInfo.rank}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center bg-[#0B1120] border border-[#2A3950] rounded-lg p-3.5 font-mono tabular-nums">
              <div>
                <div className="text-[11px] text-[#64748B]">GHOSTS</div>
                <div className="text-base font-bold text-[#F1F5F9]">
                  {victoryInfo.ghostsUsed}
                  <span className="text-xs text-[#64748B]"> / {level.optimalGhosts} opt</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#64748B]">TIME</div>
                <div className="text-base font-bold text-cyan-300">
                  {(victoryInfo.timeTicks / 60).toFixed(2)}s
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#64748B]">RUNS</div>
                <div className="text-base font-bold text-[#F1F5F9]">{victoryInfo.runsTaken}</div>
              </div>
            </div>

            {previousBest && (
              <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                Previous Best: Rank {previousBest.bestRank} ·{' '}
                {(previousBest.bestTimeTicks / 60).toFixed(2)}s · {previousBest.bestGhostsUsed}G
              </div>
            )}

            {/* Replay Code */}
            <div className="space-y-1.5">
              <div className="text-xs text-[#94A3B8]">Shareable Replay Code</div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={victoryInfo.replayCode}
                  className="flex-1 bg-[#0B1120] border border-[#2A3950] rounded-lg px-3 py-2 font-mono text-xs text-[#CBD5E1] truncate"
                />
                <button
                  type="button"
                  onClick={handleCopyReplayCode}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs font-medium text-[#F1F5F9] cursor-pointer shrink-0"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Footer CTAs */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#2A3950]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleWatchReplay}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-cyan-400" />
                  Watch Replay
                </button>
                <button
                  type="button"
                  onClick={handleFullSectorReset}
                  className="px-3.5 py-2 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                >
                  Replay Level
                </button>
              </div>

              {!isDaily && level.id < 100 ? (
                <button
                  type="button"
                  onClick={onNextLevel}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-sm cursor-pointer"
                >
                  Next Level
                  <SkipForward className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onBackToMenu}
                  className="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-sm cursor-pointer"
                >
                  Back to Menu
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
