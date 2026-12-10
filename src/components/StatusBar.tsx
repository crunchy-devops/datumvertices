import React from 'react';
import type { DraftingSettings, Vec2 } from '../cad/types';

interface StatusBarProps {
  cursorWorld: Vec2 | null;
  entityCount: number;
  selectedCount: number;
  currentLayer: string;
  settings: DraftingSettings;
  onToggleSetting: (
    key:
      | 'grid'
      | 'snap'
      | 'ortho'
      | 'polar'
      | 'osnap'
      | 'lineweightDisplay'
      | 'darkCanvas'
      | 'showPointZLabels',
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
    key: 'grid' | 'snap' | 'ortho' | 'polar' | 'osnap' | 'lineweightDisplay' | 'showPointZLabels';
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
    {
      key: 'showPointZLabels',
      label: 'Z-LBL',
      title: 'Show Point Z Elevation Badges',
      active: settings.showPointZLabels,
    },
  ];

  const xStr = (cursorWorld?.x ?? 0).toFixed(3);
  const yStr = (cursorWorld?.y ?? 0).toFixed(3);
  const zVal = cursorWorld?.z ?? 0;
  const zStr = zVal.toFixed(3);
  const hasNonZeroZ = Math.abs(zVal) > 1e-6;

  return (
    <footer className="min-h-8 bg-[#141920] border-t border-[#2b3440] px-2.5 py-1 flex items-center justify-between gap-3 text-[11px] shrink-0 overflow-x-auto">
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <div
          className="flex items-center gap-2 font-mono tabular-nums whitespace-nowrap shrink-0 px-2 py-0.5 rounded bg-[#1a212b] border border-[#2a3441]"
          title={`World Coordinates: X=${xStr}, Y=${yStr}, Z=${zStr}`}
        >
          <span className="text-[#cbd5e1]">
            <span className="text-[#6d7e92] mr-0.5">X:</span>
            {xStr}
          </span>
          <span className="text-[#cbd5e1]">
            <span className="text-[#6d7e92] mr-0.5">Y:</span>
            {yStr}
          </span>
          <span className={hasNonZeroZ ? 'text-[#38bdf8] font-semibold' : 'text-[#cbd5e1]'}>
            <span className={hasNonZeroZ ? 'text-[#38bdf8]/80 mr-0.5' : 'text-[#6d7e92] mr-0.5'}>
              Z:
            </span>
            {zStr}
          </span>
        </div>
        <span className="px-1.5 py-0.5 rounded bg-[#222a35] text-[#9fb0c3] font-mono text-[10px] shrink-0">
          MODEL
        </span>
        <span className="hidden lg:inline text-[#7d8fa4] truncate max-w-[160px]">
          Layer: <span className="text-[#cbd5e1] font-medium">{currentLayer}</span>
        </span>
        <span className="hidden xl:inline text-[#7d8fa4] font-mono text-[10px] whitespace-nowrap">
          {entityCount} entities{selectedCount > 0 ? ` · ${selectedCount} selected` : ''}
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0">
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
