import React from 'react';
import { X } from 'lucide-react';

interface CreditsModalProps {
  onClose: () => void;
}

export const CreditsModal: React.FC<CreditsModalProps> = ({ onClose }) => {
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#131C31] border border-[#2A3950] rounded-xl max-w-md w-full p-6 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-[#2A3950]">
          <h2 className="font-[Outfit] text-xl font-bold text-[#F1F5F9]">Credits</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Credits"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182235] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3 text-sm text-[#CBD5E1]">
          <div>
            <div className="font-[Outfit] font-bold text-base text-[#F1F5F9]">REPLAY HEIST</div>
            <div className="text-xs text-cyan-400">Your past selves are your crew.</div>
          </div>
          <p className="text-[#94A3B8]">
            Built with TypeScript, Vite, HTML5 Canvas 2D, a locked 60 Hz deterministic
            simulation engine, Web Audio procedural synthesis, and LocalStorage persistence.
          </p>
          <div className="pt-2 border-t border-[#2A3950] text-xs text-[#94A3B8] space-y-1">
            <div>100 Verified Campaign Levels across 10 Security Worlds</div>
            <div>Deterministic Input Recording &amp; Shareable Replay Codes</div>
            <div>Seeded Daily Vault Challenges</div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B1120] font-semibold text-sm cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
