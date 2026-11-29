import React from 'react';
import {
  Calendar,
  ChevronRight,
  Code2,
  Grid3X3,
  HelpCircle,
  Info,
  Play,
  Settings,
} from 'lucide-react';
import type { ProgressionData } from '../types/game';
import { getUtcDateKey } from '../utils/random';

interface MainMenuProps {
  progression: ProgressionData;
  sandboxUnlockAll: boolean;
  onPlayContinue: () => void;
  onStartLevelOne: () => void;
  onOpenLevelSelect: () => void;
  onOpenDaily: () => void;
  onOpenReplayViewer: () => void;
  onOpenHowToPlay: () => void;
  onOpenSettings: () => void;
  onOpenCredits: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  progression,
  sandboxUnlockAll,
  onPlayContinue,
  onStartLevelOne,
  onOpenLevelSelect,
  onOpenDaily,
  onOpenReplayViewer,
  onOpenHowToPlay,
  onOpenSettings,
  onOpenCredits,
}) => {
  const completedCount = Object.keys(progression.completedLevels).length;
  const sRankCount = Object.values(progression.completedLevels).filter(
    (r) => r.bestRank === 'S'
  ).length;
  const todayKey = getUtcDateKey();
  const dailyDone = progression.dailyCompletions[todayKey];
  const continueLevel = Math.min(100, Math.max(1, progression.lastPlayedLevel || 1));

  return (
    <div className="min-h-screen bg-[#0B1120] text-[#F1F5F9] flex flex-col justify-between p-6 md:p-10 relative overflow-hidden">
      {/* Subtle architectural blueprint background grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #38BDF8 1px, transparent 1px), linear-gradient(to bottom, #38BDF8 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      {/* Header bar */}
      <header className="relative z-10 max-w-6xl w-full mx-auto flex items-center justify-between gap-8 pb-6 border-b border-[#2A3950]">
        <div className="flex items-center gap-3">
          <svg
            width="32"
            height="32"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect x="2" y="2" width="28" height="28" rx="4" stroke="#22D3EE" strokeWidth="1.75" />
            <circle cx="12" cy="16" r="4.5" stroke="#38BDF8" strokeWidth="1.5" strokeDasharray="2 2" />
            <circle cx="20" cy="16" r="4.5" fill="#22D3EE" fillOpacity="0.25" stroke="#22D3EE" strokeWidth="1.75" />
          </svg>
          <span className="font-[Outfit] text-xl font-bold tracking-tight whitespace-nowrap">
            REPLAY HEIST
          </span>
        </div>

        <nav className="flex items-center gap-6 text-sm text-[#94A3B8]">
          <button
            type="button"
            onClick={onOpenHowToPlay}
            className="hover:text-[#F1F5F9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            How to Play
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="hover:text-[#F1F5F9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Settings
          </button>
          <button
            type="button"
            onClick={onOpenCredits}
            className="hover:text-[#F1F5F9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Credits
          </button>
        </nav>
      </header>

      {/* Main Content Split */}
      <main className="relative z-10 max-w-6xl w-full mx-auto my-auto py-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left Hero */}
        <div className="lg:col-span-7 space-y-6">
          <div className="text-sm font-medium text-cyan-400 tracking-wide">
            Stealth Time-Loop Puzzle Campaign · 10 Worlds · 100 Levels
          </div>

          <h1
            className="font-[Outfit] text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-[#F1F5F9] leading-[1.08]"
            style={{ textWrap: 'balance' }}
          >
            Your past selves are your crew.
          </h1>

          <p className="text-base sm:text-lg text-[#94A3B8] max-w-xl leading-relaxed">
            Every run is recorded tick-by-tick at 60 Hz and replayed as a functional ghost
            teammate. Hold switches, outmaneuver patrolling guards and sweeping cameras,
            steal the vault core, and escape within 60 seconds.
          </p>

          {/* Primary CTAs */}
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={onPlayContinue}
              className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-base transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              {completedCount > 0 ? `Continue · Level ${continueLevel}` : 'Start Level 1'}
            </button>

            <button
              type="button"
              onClick={onOpenLevelSelect}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-[#F1F5F9] font-medium text-base transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Grid3X3 className="w-4 h-4 text-cyan-400" />
              Level Selection
            </button>

            {completedCount > 0 && (
              <button
                type="button"
                onClick={onStartLevelOne}
                className="inline-flex items-center gap-1.5 px-4 py-3.5 rounded-lg text-sm font-medium text-[#94A3B8] hover:text-[#F1F5F9] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Play Level 1
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Campaign Summary Line */}
          <div className="pt-4 border-t border-[#1E293B] flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#94A3B8] tabular-nums">
            <span>
              Cleared: <strong className="text-[#F1F5F9] font-mono">{completedCount}/100</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Unlocked:{' '}
              <strong className="text-[#F1F5F9] font-mono">
                {sandboxUnlockAll ? '100 (Sandbox)' : `${progression.unlockedLevel}/100`}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              S-Ranks: <strong className="text-amber-400 font-mono">{sRankCount}</strong>
            </span>
          </div>
        </div>

        {/* Right Utility Panel */}
        <div className="lg:col-span-5 bg-[#131C31] border border-[#2A3950] rounded-xl p-6 space-y-5">
          <div>
            <h2 className="font-[Outfit] text-lg font-semibold text-[#F1F5F9]">
              Operations & Modes
            </h2>
            <p className="text-sm text-[#94A3B8] mt-1">
              Seeded daily vaults, shareable replay codes, and tactical training.
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={onOpenDaily}
              className="w-full flex items-center justify-between gap-4 p-4 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#2A3950] text-left transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-3">
                <Calendar className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-[#F1F5F9]">Daily Seeded Heist</div>
                  <div className="text-xs text-[#94A3B8] mt-0.5 font-mono tabular-nums">
                    {todayKey} · {dailyDone ? `Cleared (Rank ${dailyDone.rank})` : 'Available today'}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#64748B] shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenReplayViewer}
              className="w-full flex items-center justify-between gap-4 p-4 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#2A3950] text-left transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-3">
                <Code2 className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-[#F1F5F9]">Replay Code Viewer</div>
                  <div className="text-xs text-[#94A3B8] mt-0.5">
                    Paste a shared RH1 code to inspect every ghost timeline
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#64748B] shrink-0" />
            </button>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenHowToPlay}
                className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#2A3950] text-sm font-medium text-[#F1F5F9] transition-colors cursor-pointer whitespace-nowrap"
              >
                <HelpCircle className="w-4 h-4 text-cyan-400" />
                How to Play
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#182235] hover:bg-[#1E2B42] border border-[#2A3950] text-sm font-medium text-[#F1F5F9] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Settings className="w-4 h-4 text-[#94A3B8]" />
                Settings
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 max-w-6xl w-full mx-auto pt-6 border-t border-[#1E293B] flex flex-wrap items-center justify-between gap-4 text-xs text-[#64748B]">
        <span>WASD / Arrows Move · E Interact · R Rewind · ESC Pause</span>
        <button
          type="button"
          onClick={onOpenCredits}
          className="inline-flex items-center gap-1.5 hover:text-[#94A3B8] transition-colors cursor-pointer"
        >
          <Info className="w-3.5 h-3.5" />
          About & Credits
        </button>
      </footer>
    </div>
  );
};
