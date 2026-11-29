import React, { useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { apiRotateRecoveryKey } from '../systems/CloudSyncSystem';
import { computeAchievements, computePlayerRank } from '../systems/ScoreAndRankSystem';
import type { LocalPlayerCredentials, PlayerProfileSummary } from '../types/game';
import { OperativeAvatar } from './OperativeAvatar';

interface PlayerProfileViewProps {
  profile: PlayerProfileSummary;
  credentials: LocalPlayerCredentials;
  onCredentialsUpdated: (next: LocalPlayerCredentials) => void;
  onOpenLeaderboard: () => void;
  onSwitchProfile: () => void;
  onBack: () => void;
}

export const PlayerProfileView: React.FC<PlayerProfileViewProps> = ({
  profile,
  credentials,
  onCredentialsUpdated,
  onOpenLeaderboard,
  onSwitchProfile,
  onBack,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [confirmSwitch, setConfirmSwitch] = useState(false);

  const stats = profile.statistics;
  const completionPct = Math.round((stats.totalLevelsCompleted / 100) * 100);
  const rankInfo = computePlayerRank({
    completedLevelsCount: stats.totalLevelsCompleted,
    sRanksCount: stats.totalSRanks,
    totalScore: stats.totalScore,
  });

  const achievements = computeAchievements({
    completedLevelsCount: stats.totalLevelsCompleted,
    sRanksCount: stats.totalSRanks,
    totalNoFailClears: stats.totalNoFailClears,
    dailyChallengesCompleted: stats.dailyChallengesCompleted,
    totalGhostsUsed: stats.totalGhostsUsed,
    totalSuccessfulHeists: stats.totalSuccessfulHeists,
  });

  const handleCopyKey = async () => {
    try {
      await navigator.clipboard.writeText(credentials.recoveryToken);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleRotateKey = async () => {
    setRotating(true);
    try {
      const res = await apiRotateRecoveryKey(credentials);
      if (res.ok) {
        onCredentialsUpdated(res.credentials);
        setShowKey(true);
      }
    } finally {
      setRotating(false);
    }
  };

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
                Operative Dossier
              </h1>
              <p className="text-xs text-[#94A3B8]">
                Persistent Cloud Profile, Tactical Rank & Achievements
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-sm font-medium text-amber-300 cursor-pointer"
          >
            <Trophy className="w-4 h-4" />
            Global Leaderboard
          </button>
        </header>

        {/* Identity Hero Card */}
        <section className="bg-[#131C31] border border-[#2A3950] rounded-xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 flex items-center gap-5">
            <OperativeAvatar seed={profile.avatarSeed} size={72} />
            <div className="space-y-1.5 min-w-0">
              <div className="text-xs font-mono text-cyan-400">
                {rankInfo.rank}
              </div>
              <h2 className="font-[Outfit] text-2xl sm:text-3xl font-bold text-[#F1F5F9] truncate">
                {profile.username}
              </h2>
              <div className="text-xs text-[#94A3B8] font-mono tabular-nums flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  Current Sector: World {profile.currentWorld} · Level {profile.currentLevel}
                </span>
                <span>
                  Global Rank:{' '}
                  <strong className="text-amber-300">
                    {profile.leaderboardPosition ? `#${profile.leaderboardPosition}` : 'Unranked'}
                  </strong>{' '}
                  / {profile.totalPlayers}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#0B1120] border border-[#2A3950] rounded-lg p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#94A3B8]">Campaign Completion</span>
              <span className="font-mono tabular-nums font-bold text-cyan-300">
                {stats.totalLevelsCompleted}/100 ({completionPct}%)
              </span>
            </div>
            <div className="h-2 bg-[#182235] rounded-full overflow-hidden border border-[#2A3950]">
              <div
                className="h-full bg-cyan-400 transition-all"
                style={{ width: `${completionPct}%` }}
              />
            </div>
            <div className="text-[11px] text-[#64748B]">
              {rankInfo.nextRank
                ? `Next Rank (${rankInfo.nextRank}): ${rankInfo.requirementHint}`
                : rankInfo.requirementHint}
            </div>
          </div>
        </section>

        {/* Core Stats Grid */}
        <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
          {[
            { label: 'Total Score', value: stats.totalScore.toLocaleString(), accent: 'text-amber-300' },
            { label: 'S-Ranks', value: String(stats.totalSRanks), accent: 'text-amber-400' },
            { label: 'A / B Ranks', value: `${stats.totalARanks} / ${stats.totalBRanks}`, accent: 'text-cyan-300' },
            { label: 'Successful Heists', value: String(stats.totalSuccessfulHeists), accent: 'text-emerald-400' },
            { label: 'Heists Attempted', value: String(stats.totalHeistsAttempted), accent: 'text-[#F1F5F9]' },
            { label: 'Failed Runs', value: String(stats.totalFailedRuns), accent: 'text-red-300' },
            { label: 'Ghosts Deployed', value: String(stats.totalGhostsUsed), accent: 'text-sky-300' },
            {
              label: 'Best Level Time',
              value:
                stats.bestCompletionTimeTicks !== null
                  ? `${(stats.bestCompletionTimeTicks / 60).toFixed(2)}s`
                  : '—',
              accent: 'text-cyan-300',
            },
            { label: 'Clean Clears', value: String(stats.totalNoFailClears), accent: 'text-emerald-300' },
            { label: 'Daily Heists', value: String(stats.dailyChallengesCompleted), accent: 'text-amber-300' },
          ].map((item) => (
            <div
              key={item.label}
              className="bg-[#131C31] border border-[#2A3950] rounded-xl p-4 space-y-1"
            >
              <div className="text-[11px] font-mono uppercase text-[#64748B]">{item.label}</div>
              <div className={`font-mono text-xl font-bold tabular-nums ${item.accent}`}>
                {item.value}
              </div>
            </div>
          ))}
        </section>

        {/* Achievements & Recovery Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Achievements */}
          <section className="lg:col-span-7 bg-[#131C31] border border-[#2A3950] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-amber-400" />
                <h3 className="font-[Outfit] text-lg font-semibold">Tactical Achievements</h3>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
                {achievements.filter((a) => a.unlocked).length} / {achievements.length} Unlocked
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {achievements.map((ach) => (
                <div
                  key={ach.id}
                  className={`p-3.5 rounded-lg border ${
                    ach.unlocked
                      ? 'bg-[#182235] border-cyan-500/40'
                      : 'bg-[#0F172A]/70 border-[#1E293B] opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F1F5F9]">{ach.title}</span>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        ach.unlocked ? 'text-emerald-400 font-semibold' : 'text-[#64748B]'
                      }`}
                    >
                      {ach.unlocked ? 'CLEARED' : ach.progressText}
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1">{ach.description}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Cross-Device Recovery & Profile Session */}
          <section className="lg:col-span-5 bg-[#131C31] border border-[#2A3950] rounded-xl p-5 space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-cyan-400" />
                <h3 className="font-[Outfit] text-lg font-semibold">Cross-Device Recovery Key</h3>
              </div>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Your callsign is protected by a private recovery credential stored in this browser.
                Save this key to restore your progress on another browser or device.
              </p>

              <div className="bg-[#0B1120] border border-[#2A3950] rounded-lg p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B]">
                  <span>RECOVERY CREDENTIAL</span>
                  <span className="text-emerald-400 inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Protected
                  </span>
                </div>
                <div className="font-mono text-xs text-[#CBD5E1] break-all select-all">
                  {showKey
                    ? credentials.recoveryToken
                    : '••••••••••••••••••••••••••••••••••••••••••••'}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {showKey ? 'Hide' : 'Reveal'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyKey}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                  >
                    {copiedKey ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Key
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={handleRotateKey}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs font-medium text-amber-300 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                    Rotate Key
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-[#2A3950] flex items-center justify-between gap-3">
              <div className="text-xs text-[#64748B]">
                Member since {new Date(profile.createdAt).toLocaleDateString()}
              </div>

              {!confirmSwitch ? (
                <button
                  type="button"
                  onClick={() => setConfirmSwitch(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2A3950] hover:border-red-500/40 text-xs font-medium text-[#94A3B8] hover:text-red-300 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Switch Profile
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSwitchProfile}
                  className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white cursor-pointer"
                >
                  Confirm Sign Out
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
