import React, { useState } from 'react';
import { ArrowRight, KeyRound, ShieldAlert, UserCheck } from 'lucide-react';
import { apiRestoreProfile, apiStartUsername } from '../systems/CloudSyncSystem';
import { validateUsername } from '../systems/ScoreAndRankSystem';
import type { LocalPlayerCredentials, PlayerProfileSummary } from '../types/game';

interface WelcomeScreenProps {
  onAuthenticated: (
    credentials: LocalPlayerCredentials,
    profile: PlayerProfileSummary,
    isNewProfile: boolean
  ) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'CREATE' | 'RECOVER'>('CREATE');
  const [username, setUsername] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [existingUsername, setExistingUsername] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const clientValidation = username.length > 0 ? validateUsername(username) : null;

  const handleStartHeist = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const check = validateUsername(username);
    if (!check.valid) {
      setError(check.error || 'Enter a valid username.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiStartUsername(check.username);
      if (res.status === 'CREATED') {
        onAuthenticated(res.credentials, res.profile, true);
        return;
      }
      if (res.status === 'EXISTS') {
        setExistingUsername(res.username);
        setMode('RECOVER');
        setError(res.message);
        return;
      }
      setError(res.error);
    } catch {
      setError('Unable to reach the server. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const targetName = (existingUsername || username).trim();
    if (targetName.length < 3) {
      setError('Enter the username for the profile you want to restore.');
      return;
    }
    if (recoveryKey.trim().length < 16) {
      setError('Enter a valid recovery credential.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRestoreProfile({
        username: targetName,
        recoveryToken: recoveryKey.trim(),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onAuthenticated(res.credentials, res.profile, false);
    } catch {
      setError('Unable to restore profile right now. Try again shortly.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-[#F1F5F9] flex flex-col justify-between p-6 md:p-10 relative overflow-hidden">
      {/* Blueprint grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #38BDF8 1px, transparent 1px), linear-gradient(to bottom, #38BDF8 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      <header className="relative z-10 max-w-5xl w-full mx-auto flex items-center justify-between pb-6 border-b border-[#2A3950]">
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
          <span className="font-[Outfit] text-xl font-bold tracking-tight">REPLAY HEIST</span>
        </div>
        <span className="text-xs font-mono text-[#64748B]">
          100-Level Tactical Time-Loop Campaign
        </span>
      </header>

      <main className="relative z-10 max-w-xl w-full mx-auto my-auto py-10">
        <div className="bg-[#131C31] border border-[#2A3950] rounded-xl p-7 sm:p-9 space-y-7 shadow-2xl">
          <div className="space-y-2.5">
            <div className="text-xs font-mono uppercase tracking-wider text-cyan-400">
              Operative Identity Briefing
            </div>
            <h1 className="font-[Outfit] text-3xl sm:text-4xl font-bold tracking-tight text-[#F1F5F9]">
              WELCOME TO REPLAY HEIST
            </h1>
            <p className="text-sm sm:text-base text-[#94A3B8]">
              Every run leaves a trace. Your legacy begins here.
            </p>
          </div>

          {mode === 'CREATE' ? (
            <form onSubmit={handleStartHeist} className="space-y-5">
              <div className="space-y-2">
                <label
                  htmlFor="operative-username"
                  className="block text-xs font-mono uppercase tracking-wider text-[#94A3B8]"
                >
                  Enter your username
                </label>
                <input
                  id="operative-username"
                  type="text"
                  autoFocus
                  autoComplete="off"
                  maxLength={16}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setError(null);
                  }}
                  placeholder="e.g. Ghost_07"
                  className="w-full px-4 py-3 rounded-lg bg-[#0B1120] border border-[#2A3950] focus:border-cyan-400 focus:outline-none font-mono text-base text-[#F1F5F9] placeholder:text-[#475569]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#64748B]">
                    3–16 chars · Letters, numbers, underscores · No spaces
                  </span>
                  {clientValidation && !clientValidation.valid && (
                    <span className="text-amber-400">{clientValidation.error}</span>
                  )}
                  {clientValidation && clientValidation.valid && (
                    <span className="text-emerald-400 inline-flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5" />
                      Valid callsign
                    </span>
                  )}
                </div>
              </div>

              {error && (
                <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/40 text-xs text-red-200 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2.5 py-3.5 px-6 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-[#0B1120] font-semibold text-base transition-colors cursor-pointer"
              >
                {submitting ? 'Initializing Profile...' : 'START HEIST'}
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="pt-3 border-t border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
                <span>No email or password required.</span>
                <button
                  type="button"
                  onClick={() => {
                    setExistingUsername(null);
                    setError(null);
                    setMode('RECOVER');
                  }}
                  className="text-cyan-400 hover:text-cyan-300 font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Restore existing profile
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRestore} className="space-y-5">
              <div className="p-3.5 rounded-lg bg-[#0B1120] border border-[#2A3950] text-xs text-[#CBD5E1] space-y-1">
                <div className="font-semibold text-cyan-300">
                  {existingUsername
                    ? `Profile "${existingUsername}" Already Exists`
                    : 'Cross-Device Profile Recovery'}
                </div>
                <p className="text-[#94A3B8]">
                  To protect player progress, enter the Recovery Key saved for this callsign, or
                  choose a new unique username.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="restore-username"
                    className="block text-xs font-mono uppercase tracking-wider text-[#94A3B8] mb-1.5"
                  >
                    Username
                  </label>
                  <input
                    id="restore-username"
                    type="text"
                    value={existingUsername ?? username}
                    onChange={(e) => {
                      setExistingUsername(null);
                      setUsername(e.target.value);
                      setError(null);
                    }}
                    placeholder="Existing callsign"
                    className="w-full px-4 py-2.5 rounded-lg bg-[#0B1120] border border-[#2A3950] focus:border-cyan-400 focus:outline-none font-mono text-sm text-[#F1F5F9]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="restore-key"
                    className="block text-xs font-mono uppercase tracking-wider text-[#94A3B8] mb-1.5"
                  >
                    Recovery Key
                  </label>
                  <input
                    id="restore-key"
                    type="password"
                    autoFocus
                    value={recoveryKey}
                    onChange={(e) => {
                      setRecoveryKey(e.target.value);
                      setError(null);
                    }}
                    placeholder="Paste your saved recovery credential"
                    className="w-full px-4 py-2.5 rounded-lg bg-[#0B1120] border border-[#2A3950] focus:border-cyan-400 focus:outline-none font-mono text-sm text-[#F1F5F9]"
                  />
                </div>
              </div>

              {error && (
                <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/40 text-xs text-red-200 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMode('CREATE');
                    setExistingUsername(null);
                    setRecoveryKey('');
                    setError(null);
                  }}
                  className="px-4 py-3 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-sm font-medium text-[#CBD5E1] cursor-pointer"
                >
                  Use Different Username
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 flex items-center justify-center gap-2 py-3 px-5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-[#0B1120] font-semibold text-sm cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {submitting ? 'Verifying...' : 'Restore & Continue'}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>

      <footer className="relative z-10 max-w-5xl w-full mx-auto pt-6 border-t border-[#1E293B] flex flex-wrap items-center justify-between gap-4 text-xs text-[#64748B]">
        <span>Deterministic 60 Hz Stealth Simulation · Cloud Sync & Global Leaderboard</span>
        <span>Guest Callsign + Cryptographic Recovery Key</span>
      </footer>
    </div>
  );
};
