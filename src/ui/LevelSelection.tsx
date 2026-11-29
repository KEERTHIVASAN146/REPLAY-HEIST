import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Lock, Play } from 'lucide-react';
import { WORLDS } from '../data/worlds';
import { getLevelsForWorld } from '../systems/LevelLoader';
import { isLevelUnlocked } from '../systems/ProgressionSystem';
import type { ProgressionData } from '../types/game';

interface LevelSelectionProps {
  progression: ProgressionData;
  sandboxUnlockAll: boolean;
  onSelectLevel: (levelId: number) => void;
  onBack: () => void;
}

export const LevelSelection: React.FC<LevelSelectionProps> = ({
  progression,
  sandboxUnlockAll,
  onSelectLevel,
  onBack,
}) => {
  const defaultWorld = Math.min(
    10,
    Math.max(1, Math.ceil((progression.lastPlayedLevel || 1) / 10))
  );
  const [selectedWorld, setSelectedWorld] = useState<number>(defaultWorld);

  const worldInfo = WORLDS[selectedWorld - 1];
  const levels = getLevelsForWorld(selectedWorld);

  return (
    <div className="min-h-screen bg-[#0B1120] text-[#F1F5F9] p-6 md:p-10">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#2A3950]">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-sm font-medium text-[#F1F5F9] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Menu
            </button>
            <div>
              <h1 className="font-[Outfit] text-2xl font-bold tracking-tight">
                Campaign Sectors
              </h1>
              <p className="text-xs text-[#94A3B8]">
                10 Worlds · 100 Tactical Vaults
                {sandboxUnlockAll ? ' · Sandbox Unlock Active' : ''}
              </p>
            </div>
          </div>

          <div className="text-sm text-[#94A3B8] font-mono tabular-nums">
            Unlocked {sandboxUnlockAll ? '100' : progression.unlockedLevel} / 100
          </div>
        </header>

        {/* 10 World Selector Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
          {WORLDS.map((w) => {
            const active = w.id === selectedWorld;
            const worldLevels = getLevelsForWorld(w.id);
            const clearedInWorld = worldLevels.filter(
              (l) => Boolean(progression.completedLevels[l.id])
            ).length;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => setSelectedWorld(w.id)}
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#182235] border-cyan-400 text-[#F1F5F9]'
                    : 'bg-[#131C31] border-[#2A3950] text-[#94A3B8] hover:text-[#F1F5F9] hover:border-[#3B5278]'
                }`}
              >
                <div className="text-[11px] font-mono tabular-nums text-cyan-400">
                  W{String(w.id).padStart(2, '0')}
                </div>
                <div className="text-xs font-semibold truncate mt-0.5">{w.name}</div>
                <div className="text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
                  {clearedInWorld}/10
                </div>
              </button>
            );
          })}
        </div>

        {/* World Briefing Header */}
        <section className="bg-[#131C31] border border-[#2A3950] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono text-cyan-400">
              World {worldInfo.id} · {worldInfo.subtitle}
            </div>
            <h2 className="font-[Outfit] text-xl font-bold text-[#F1F5F9]">
              {worldInfo.name}
            </h2>
            <p className="text-sm text-[#94A3B8]">{worldInfo.description}</p>
          </div>
          <div className="text-xs text-[#94A3B8] md:text-right shrink-0">
            <div className="text-[#64748B]">Mechanics</div>
            <div className="text-[#F1F5F9] font-medium mt-0.5">
              {worldInfo.mechanicsIntroduced}
            </div>
          </div>
        </section>

        {/* 10 Levels Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {levels.map((lvl) => {
            const unlocked = isLevelUnlocked(lvl.id, progression, sandboxUnlockAll);
            const record = progression.completedLevels[lvl.id];
            const isCurrent = lvl.id === progression.unlockedLevel && !record;

            return (
              <button
                key={lvl.id}
                type="button"
                disabled={!unlocked}
                onClick={() => unlocked && onSelectLevel(lvl.id)}
                className={`group rounded-xl border p-4 text-left transition-colors flex flex-col justify-between min-h-[144px] ${
                  unlocked
                    ? isCurrent
                      ? 'bg-[#182235] border-cyan-400 hover:bg-[#1E2B42] cursor-pointer'
                      : 'bg-[#131C31] border-[#2A3950] hover:border-cyan-500/70 hover:bg-[#182235] cursor-pointer'
                    : 'bg-[#0F172A]/70 border-[#1E293B] text-[#475569] cursor-not-allowed'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-xs tabular-nums text-cyan-400">
                    #{String(lvl.id).padStart(3, '0')}
                  </span>

                  {!unlocked ? (
                    <Lock className="w-4 h-4 text-[#475569]" />
                  ) : record ? (
                    <span
                      className={`font-mono text-xs font-bold ${
                        record.bestRank === 'S'
                          ? 'text-amber-400'
                          : record.bestRank === 'A'
                            ? 'text-cyan-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      Rank {record.bestRank}
                    </span>
                  ) : isCurrent ? (
                    <span className="text-xs font-medium text-cyan-300">Next</span>
                  ) : (
                    <Play className="w-3.5 h-3.5 text-[#64748B] group-hover:text-cyan-400" />
                  )}
                </div>

                <div className="my-2">
                  <div
                    className={`font-semibold text-sm leading-snug ${
                      unlocked ? 'text-[#F1F5F9]' : 'text-[#475569]'
                    }`}
                  >
                    {lvl.name}
                  </div>
                  <div className="text-xs text-[#64748B] mt-1 font-mono tabular-nums">
                    Cap {lvl.maxGhosts} · Target {lvl.optimalGhosts}G
                  </div>
                </div>

                <div className="pt-2 border-t border-[#1E293B] flex items-center justify-between text-[11px] font-mono tabular-nums text-[#94A3B8]">
                  {record ? (
                    <>
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" />
                        {(record.bestTimeTicks / 60).toFixed(1)}s
                      </span>
                      <span>{record.bestGhostsUsed}G used</span>
                    </>
                  ) : unlocked ? (
                    <span>Diff {lvl.difficulty}/10</span>
                  ) : (
                    <span>Locked</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
