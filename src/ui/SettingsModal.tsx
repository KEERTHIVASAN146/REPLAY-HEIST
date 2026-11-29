import React, { useState } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import type { GameSettings } from '../types/game';

interface SettingsModalProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onResetProgression: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onResetProgression,
  onClose,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#131C31] border border-[#2A3950] rounded-xl max-w-md w-full p-6 space-y-6">
        <div className="flex items-center justify-between pb-3 border-b border-[#2A3950]">
          <h2 className="font-[Outfit] text-xl font-bold text-[#F1F5F9]">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182235] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Audio Settings */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#F1F5F9]">Mute Audio</span>
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                settings.muted
                  ? 'bg-red-500/15 border-red-500/50 text-red-300'
                  : 'bg-[#182235] border-[#2A3950] text-cyan-300'
              }`}
            >
              {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              {settings.muted ? 'Muted' : 'Enabled'}
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-[#94A3B8]">
              <span>Master Volume</span>
              <span className="font-mono tabular-nums">
                {Math.round(settings.masterVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.masterVolume * 100)}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  masterVolume: Number(e.target.value) / 100,
                })
              }
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-[#94A3B8]">
              <span>Sound Effects Volume</span>
              <span className="font-mono tabular-nums">
                {Math.round(settings.sfxVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.sfxVolume * 100)}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  sfxVolume: Number(e.target.value) / 100,
                })
              }
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>
        </div>

        {/* Sandbox Progression Toggle */}
        <div className="pt-4 border-t border-[#2A3950] space-y-2">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-[#F1F5F9]">Sandbox Unlock All Levels</div>
              <div className="text-xs text-[#94A3B8]">
                Access all 100 vaults immediately without sequential clearing
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  sandboxUnlockAll: !settings.sandboxUnlockAll,
                })
              }
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer shrink-0 transition-colors ${
                settings.sandboxUnlockAll
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                  : 'bg-[#182235] border-[#2A3950] text-[#94A3B8]'
              }`}
            >
              {settings.sandboxUnlockAll ? 'Active' : 'Off'}
            </button>
          </div>
        </div>

        {/* Reset Campaign Data */}
        <div className="pt-4 border-t border-[#2A3950] flex items-center justify-between gap-3">
          <div className="text-xs text-[#94A3B8]">
            Clear saved ranks, times, and unlocked levels
          </div>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-3 py-1.5 rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/10 text-xs font-medium cursor-pointer shrink-0"
            >
              Reset Progress
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onResetProgression();
                setConfirmReset(false);
              }}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              Confirm Reset
            </button>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-sm cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
