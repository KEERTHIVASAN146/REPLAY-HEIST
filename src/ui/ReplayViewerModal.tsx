import React, { useState } from 'react';
import { Play, X } from 'lucide-react';
import { generateDailyChallenge } from '../systems/DailyChallengeSystem';
import { getLevelById } from '../systems/LevelLoader';
import { parseReplayCode } from '../systems/ReplayCodeSystem';
import type { LevelData, ReplayPayload } from '../types/game';

interface ReplayViewerModalProps {
  onLaunchReplay: (level: LevelData, payload: ReplayPayload) => void;
  onClose: () => void;
}

export const ReplayViewerModal: React.FC<ReplayViewerModalProps> = ({
  onLaunchReplay,
  onClose,
}) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleLoad = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseReplayCode(code);
    if (!parsed.valid) {
      setError(parsed.error);
      return;
    }

    const payload = parsed.payload;
    let level: LevelData | null = null;
    if (payload.isDaily && payload.dailyDateKey) {
      level = generateDailyChallenge(payload.dailyDateKey);
    } else {
      level = getLevelById(payload.levelId);
    }

    if (!level) {
      setError(`Level #${payload.levelId} was not found.`);
      return;
    }

    setError(null);
    onLaunchReplay(level, payload);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleLoad}
        className="bg-[#131C31] border border-[#2A3950] rounded-xl max-w-lg w-full p-6 space-y-5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#2A3950]">
          <h2 className="font-[Outfit] text-xl font-bold text-[#F1F5F9]">
            Replay Code Viewer
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Replay Viewer"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182235] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2">
          <label htmlFor="replay-code-input" className="block text-sm text-[#CBD5E1]">
            Paste a shareable <span className="font-mono text-cyan-400">RH1.</span> replay code
          </label>
          <textarea
            id="replay-code-input"
            rows={4}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              if (error) setError(null);
            }}
            placeholder="RH1.eyJ2IjoxLCJsIjoxLCJyIjpbLi4uXX0=..."
            className="w-full rounded-lg bg-[#0B1120] border border-[#2A3950] focus:border-cyan-400 focus:outline-none p-3 font-mono text-xs text-[#F1F5F9] placeholder:text-[#475569]"
          />
          {error && <p className="text-xs text-red-400">{error}</p>}
        </div>

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#182235] hover:bg-[#1F2C44] border border-[#2A3950] text-sm text-[#CBD5E1] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!code.trim()}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-[#0B1120] font-semibold text-sm cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            Watch Replay
          </button>
        </div>
      </form>
    </div>
  );
};
