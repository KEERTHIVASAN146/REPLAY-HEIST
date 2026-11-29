import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  Trophy,
} from 'lucide-react';
import { apiFetchLeaderboard, type LeaderboardResponse } from '../systems/CloudSyncSystem';
import type { LeaderboardEntry } from '../types/game';
import { OperativeAvatar } from './OperativeAvatar';

interface LeaderboardViewProps {
  currentPlayerId: string;
  onBack: () => void;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  currentPlayerId,
  onBack,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetchLeaderboard({
        search: activeSearch,
        page,
        pageSize,
        playerId: currentPlayerId,
      });
      setData(res);
    } catch {
      setError('Unable to reach leaderboard service. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [activeSearch, currentPlayerId, page]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setActiveSearch(searchInput.trim());
  };

  const entries = data?.entries || [];
  const totalPages = Math.max(1, Math.ceil((data?.totalTopPlayers || 0) / pageSize));
  const topThree: LeaderboardEntry[] =
    page === 1 && !activeSearch ? entries.slice(0, 3) : [];

  return (
    <div className="min-h-screen bg-[#0B1120] text-[#F1F5F9] p-6 md:p-10">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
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
                Global Leaderboard
              </h1>
              <p className="text-xs text-[#94A3B8]">
                TOP 100 PLAYERS · Ranked by Verified Score, S-Ranks, Completed Vaults & Speed
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
              {data ? `${data.totalRegisteredPlayers} Registered Operatives` : 'Syncing...'}
            </span>
            <button
              type="button"
              onClick={() => void loadLeaderboard()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-xs font-medium text-[#CBD5E1] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </header>

        {/* Search + Current Player Position */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 flex-1 max-w-md">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search operative username..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#131C31] border border-[#2A3950] focus:border-cyan-400 focus:outline-none text-sm text-[#F1F5F9] placeholder:text-[#64748B]"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-sm cursor-pointer"
            >
              Find
            </button>
            {activeSearch && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setActiveSearch('');
                  setPage(1);
                }}
                className="px-3 py-2 rounded-lg bg-[#182235] border border-[#2A3950] text-xs text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
              >
                Clear
              </button>
            )}
          </form>

          {data?.currentPlayerEntry && (
            <div className="bg-[#131C31] border border-cyan-500/40 rounded-lg px-4 py-2.5 flex items-center gap-4 text-xs font-mono tabular-nums">
              <span className="text-[#94A3B8]">Your Standing</span>
              <span className="text-cyan-300 font-bold">#{data.currentPlayerEntry.rank}</span>
              <span className="text-[#F1F5F9]">{data.currentPlayerEntry.username}</span>
              <span className="text-amber-300 font-bold">
                {data.currentPlayerEntry.totalScore.toLocaleString()} pts
              </span>
            </div>
          )}
        </div>

        {/* Top 3 Podium Cards */}
        {topThree.length > 0 && (
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {topThree.map((entry, idx) => {
              const borderStyle =
                idx === 0
                  ? 'border-amber-400/70 bg-[#172035]'
                  : idx === 1
                    ? 'border-cyan-400/60 bg-[#131C31]'
                    : 'border-emerald-400/50 bg-[#131C31]';
              const rankColor =
                idx === 0
                  ? 'text-amber-300'
                  : idx === 1
                    ? 'text-cyan-300'
                    : 'text-emerald-300';
              const isSelf = entry.playerId === currentPlayerId;

              return (
                <div
                  key={entry.playerId}
                  className={`rounded-xl border p-5 space-y-4 ${borderStyle}`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`font-[Outfit] text-lg font-extrabold ${rankColor}`}>
                      #{entry.rank} {idx === 0 ? '· Top Operative' : idx === 1 ? '· Runner-Up' : '· Third Place'}
                    </span>
                    <Trophy className={`w-5 h-5 ${rankColor}`} />
                  </div>

                  <div className="flex items-center gap-3.5">
                    <OperativeAvatar seed={entry.avatarSeed} size={46} />
                    <div className="min-w-0">
                      <div className="font-[Outfit] font-bold text-lg text-[#F1F5F9] truncate">
                        {entry.username} {isSelf ? '(You)' : ''}
                      </div>
                      <div className="text-xs font-mono text-cyan-400">{entry.playerRank}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#2A3950] text-xs font-mono tabular-nums">
                    <div>
                      <div className="text-[#64748B]">SCORE</div>
                      <div className="text-[#F1F5F9] font-bold">
                        {entry.totalScore.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#64748B]">VAULTS</div>
                      <div className="text-[#F1F5F9] font-bold">
                        {entry.completedLevelsCount}/100
                      </div>
                    </div>
                    <div>
                      <div className="text-[#64748B]">S-RANKS</div>
                      <div className="text-amber-300 font-bold">{entry.sRanksCount}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Standings Table */}
        <section className="bg-[#131C31] border border-[#2A3950] rounded-xl overflow-hidden">
          {error ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-red-300">{error}</p>
              <button
                type="button"
                onClick={() => void loadLeaderboard()}
                className="px-4 py-2 rounded-lg bg-cyan-500 text-[#0B1120] font-semibold text-xs cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : loading && entries.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#94A3B8] font-mono">
              Loading Global Standings...
            </div>
          ) : entries.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#94A3B8]">
              No matching operatives found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#2A3950] bg-[#0F172A] text-[11px] font-mono uppercase text-[#64748B]">
                    <th className="py-3 px-4">Rank</th>
                    <th className="py-3 px-4">Username</th>
                    <th className="py-3 px-4 text-right">Completed Levels</th>
                    <th className="py-3 px-4 text-right">S-Ranks</th>
                    <th className="py-3 px-4 text-right">Total Score</th>
                    <th className="py-3 px-4 text-right">Successful Heists</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B] text-sm">
                  {entries.map((row) => {
                    const isSelf = row.playerId === currentPlayerId;
                    return (
                      <tr
                        key={row.playerId}
                        className={
                          isSelf
                            ? 'bg-cyan-500/10 text-[#F1F5F9]'
                            : 'hover:bg-[#182235]/70 text-[#CBD5E1]'
                        }
                      >
                        <td className="py-3 px-4 font-mono tabular-nums font-bold">
                          <span
                            className={
                              row.rank === 1
                                ? 'text-amber-300'
                                : row.rank === 2
                                  ? 'text-cyan-300'
                                  : row.rank === 3
                                    ? 'text-emerald-300'
                                    : 'text-[#94A3B8]'
                            }
                          >
                            #{row.rank}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <OperativeAvatar seed={row.avatarSeed} size={32} />
                            <div>
                              <div className="font-semibold text-[#F1F5F9]">
                                {row.username}{' '}
                                {isSelf && (
                                  <span className="ml-1.5 text-[11px] font-mono text-cyan-400">
                                    (You)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-[#64748B]">
                                {row.playerRank}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {row.completedLevelsCount}/100
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-300">
                          {row.sRanksCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#F1F5F9]">
                          {row.totalScore.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-300">
                          {row.successfulHeists}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-[#2A3950] bg-[#0F172A] flex items-center justify-between text-xs font-mono tabular-nums text-[#94A3B8]">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#182235] border border-[#2A3950] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#182235] border border-[#2A3950] disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
