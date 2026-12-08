import React from 'react';
import type { DraftingSettings, Vec2 } from '../cad/types';

interface StatusBarProps {
  cursorWorld: Vec2 | null;
  entityCount: number;
  selectedCount: number;
  currentLayer: string;
  settings: DraftingSettings;
  onToggleSetting: (
    key: 'grid' | 'snap' | 'ortho' | 'polar' | 'osnap' | 'lineweightDisplay' | 'darkCanvas',
  ) => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  cursorWorld,
  entityCount,
  selectedCount,
  currentLayer,
  settings,
  onToggleSetting,
}) => {
  const toggles: Array<{
    key: 'grid' | 'snap' | 'ortho' | 'polar' | 'osnap' | 'lineweightDisplay';
    label: string;
    title: string;
    active: boolean;
  }> = [
    { key: 'grid', label: 'GRID', title: 'Display Grid (F7)', active: settings.grid },
    { key: 'snap', label: 'SNAP', title: 'Grid Snap (F9)', active: settings.snap },
    { key: 'ortho', label: 'ORTHO', title: 'Ortho Mode (F8)', active: settings.ortho },
    { key: 'polar', label: 'POLAR', title: 'Polar Tracking 45° (F10)', active: settings.polar },
    { key: 'osnap', label: 'OSNAP', title: 'Object Snap (F3)', active: settings.osnap },
    {
      key: 'lineweightDisplay',
      label: 'LWT',
      title: 'Show Lineweights',
      active: settings.lineweightDisplay,
    },
  ];

  const coordText = cursorWorld
    ? `${cursorWorld.x.toFixed(4)}, ${cursorWorld.y.toFixed(4)}, 0.0000`
    : '0.0000, 0.0000, 0.0000';

  return (
    <footer className="h-7 bg-[#141920] border-t border-[#2b3440] px-2.5 flex items-center justify-between text-[11px] shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-mono text-[#cbd5e1] tabular-nums w-48 truncate" title="World Coordinates">
          {coordText}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-[#222a35] text-[#9fb0c3] font-mono text-[10px]">
          MODEL
        </span>
        <span className="hidden sm:inline text-[#7d8fa4] truncate">
          Layer: <span className="text-[#cbd5e1] font-medium">{currentLayer}</span>
        </span>
        <span className="hidden md:inline text-[#7d8fa4] font-mono text-[10px]">
          {entityCount} entities{selectedCount > 0 ? ` · ${selectedCount} selected` : ''}
        </span>
      </div>

      <div className="flex items-center gap-1">
        {toggles.map((t) => (
          <button
            key={t.key}
            type="button"
            title={t.title}
            onClick={() => onToggleSetting(t.key)}
            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold transition-colors ${
              t.active
                ? 'bg-[#0e5a72] text-[#e0f2fe] border border-[#14a3c7]'
                : 'bg-[#1d242e] text-[#6d7e92] border border-transparent hover:text-[#cbd5e1]'
            }`}
          >
            {t.label}
          </button>
        ))}

        <button
          type="button"
          title="Toggle Dark/Light Canvas Background"
          onClick={() => onToggleSetting('darkCanvas')}
          className="ml-1 px-1.5 py-0.5 rounded font-mono text-[10px] bg-[#1d242e] text-[#9fb0c3] hover:text-white border border-[#2d3745]"
        >
          {settings.darkCanvas ? 'DARK' : 'PAPER'}
        </button>
      </div>
    </footer>
  );
};
