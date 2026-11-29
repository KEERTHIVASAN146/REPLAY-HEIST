import React from 'react';
import { X } from 'lucide-react';

interface HowToPlayModalProps {
  onClose: () => void;
}

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ onClose }) => {
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#131C31] border border-[#2A3950] rounded-xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-[#2A3950]">
          <h2 className="font-[Outfit] text-xl font-bold text-[#F1F5F9]">How to Play</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close How to Play"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182235] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4 text-sm text-[#CBD5E1] leading-relaxed">
          <div>
            <h3 className="font-semibold text-[#F1F5F9] mb-1">1. Record &amp; Rewind</h3>
            <p>
              Every move and interaction is recorded tick-by-tick on a 60 Hz timeline. Press{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-[#182235] border border-[#2A3950] font-mono text-xs text-cyan-300">
                R
              </kbd>{' '}
              at any time to rewind the vault to tick 0. Your previous run spawns as an active{' '}
              <strong className="text-cyan-300">Ghost</strong> teammate that repeats your exact
              actions while you execute the next run.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[#F1F5F9] mb-1">2. Coordinate Mechanisms</h3>
            <p>
              <strong>Pressure Plates</strong> stay active only while you or a living Ghost stands
              on them. <strong>Levers</strong> (press{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-[#182235] border border-[#2A3950] font-mono text-xs text-cyan-300">
                E
              </kbd>{' '}
              nearby) toggle doors or laser overrides. Dashed blueprint lines connect each switch
              to its controlled target.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[#F1F5F9] mb-1">3. Security &amp; Three-Strike Reset</h3>
            <p>
              Guards patrol fixed routes and Cameras sweep corridors. If a Guard or Camera spots a{' '}
              <strong>Ghost</strong>, that Ghost derezzes and vanishes. If a Guard, Camera, or
              active Laser detects <strong>you</strong> (or the 60s timer runs out), that run ends
              with a Strike. Three consecutive failed runs trigger a full sector reset.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[#F1F5F9] mb-1">4. The Domino Protocol</h3>
            <p>
              Levers and plates also feed the centralized{' '}
              <strong className="text-cyan-300">Vault Power Network</strong>. A single switch can
              trigger a chain reaction across power circuits, doors, lasers, cameras, and guard
              investigations—and the outcome depends on which plates or circuits your ghosts hold
              active at the moment you trigger it.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[#F1F5F9] mb-1">5. Steal Loot, Escape &amp; Rank</h3>
            <p>
              Collect the amber Vault Core to unlock the green Exit pad. Completing the heist with
              the optimal target number of ghosts earns an{' '}
              <strong className="text-amber-400">S Rank</strong>.
            </p>
          </div>

          <div className="pt-2 border-t border-[#2A3950] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="bg-[#182235] p-2.5 rounded-lg border border-[#2A3950]">
              <div className="text-cyan-400">WASD / Arrows</div>
              <div className="text-[#94A3B8] mt-0.5">Step Grid</div>
            </div>
            <div className="bg-[#182235] p-2.5 rounded-lg border border-[#2A3950]">
              <div className="text-cyan-400">E</div>
              <div className="text-[#94A3B8] mt-0.5">Flip Lever</div>
            </div>
            <div className="bg-[#182235] p-2.5 rounded-lg border border-[#2A3950]">
              <div className="text-cyan-400">R</div>
              <div className="text-[#94A3B8] mt-0.5">Rewind Run</div>
            </div>
            <div className="bg-[#182235] p-2.5 rounded-lg border border-[#2A3950]">
              <div className="text-cyan-400">ESC</div>
              <div className="text-[#94A3B8] mt-0.5">Pause Menu</div>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-sm cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
