import React from 'react';
import { X } from 'lucide-react';
import { COMMAND_CATALOG } from '../cad/commands';

interface HelpModalProps {
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[82vh] bg-[#1b222b] border border-[#354354] rounded-md shadow-2xl flex flex-col overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 bg-[#151a21] border-b border-[#2b3440] flex items-center justify-between">
          <h2 className="font-semibold text-[13px] text-white">
            CADCraft Commands &amp; Drafting Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[#9fb0c3] hover:text-white hover:bg-[#28313e]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-[12px]">
          <div className="bg-[#151a21] border border-[#2b3440] rounded p-3 space-y-1.5">
            <div className="font-semibold text-[#38bdf8] text-[11px] uppercase tracking-wider">
              Coordinate Entry &amp; Navigation
            </div>
            <p className="text-[#c2ccd8]">
              Try typing full command scripts directly in the command line:
            </p>
            <div className="font-mono text-[11px] bg-[#101419] p-2 rounded text-[#7dd3fc] space-y-0.5">
              <div>line 0,0 @10,0 @0,5 c</div>
              <div>circle 5,2 1</div>
              <div>zoom e</div>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-[#9fb0c3] pt-1">
              <li><strong className="text-white">Wheel</strong>: Zoom at cursor</li>
              <li><strong className="text-white">Middle-drag / Alt-drag</strong>: Pan view</li>
              <li><strong className="text-white">Left-to-right drag</strong>: Window select (blue)</li>
              <li><strong className="text-white">Right-to-left drag</strong>: Crossing select (green)</li>
              <li><strong className="text-white">Right-click</strong>: Repeat last command / Finish</li>
              <li><strong className="text-white">F3 / F7 / F8 / F9 / F10</strong>: OSNAP / GRID / ORTHO / SNAP / POLAR</li>
              <li><strong className="text-white">Drag .dxf onto canvas</strong>: Open DXF drawing</li>
              <li><strong className="text-white">Blue Grips</strong>: Drag to stretch selected geometry</li>
            </ul>
          </div>

          <div>
            <div className="font-semibold text-[#38bdf8] text-[11px] uppercase tracking-wider mb-2">
              Available Commands
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {COMMAND_CATALOG.map((cmd) => (
                <div
                  key={cmd.id}
                  className="bg-[#151a21] border border-[#27313d] rounded px-2.5 py-1.5 flex items-baseline justify-between gap-2"
                >
                  <div>
                    <span className="font-mono font-semibold text-white">{cmd.id}</span>
                    {cmd.aliases.length > 0 && (
                      <span className="ml-1.5 font-mono text-[10px] text-[#38bdf8]">
                        ({cmd.aliases.join(', ')})
                      </span>
                    )}
                    <div className="text-[10px] text-[#8a9bb0]">{cmd.description}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
