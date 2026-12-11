import React, { useState } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Crosshair,
  FlipHorizontal2,
  GitBranch,
  Grid,
  Hand,
  Hexagon,
  Info,
  Layers,
  Maximize,
  Minus,
  MousePointer2,
  Move,
  Orbit,
  Pentagon,
  RotateCw,
  Ruler,
  Scaling,
  Spline,
  Square,
  Trash2,
  Triangle,
  Type,
  UnfoldHorizontal,
  Ungroup,
} from 'lucide-react';
import type { CommandId } from '../cad/commands';

interface ToolSetsPanelProps {
  activeCommandId: CommandId | null;
  onSelectCommand: (id: CommandId | null) => void;
}

interface ToolItem {
  id: CommandId | null;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

const GROUPS: Array<{ title: string; tools: ToolItem[] }> = [
  {
    title: 'Draw',
    tools: [
      { id: null, label: 'Select', shortcut: 'Esc', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
      { id: 'POINT', label: 'Point', shortcut: 'PO', icon: <Crosshair className="w-3.5 h-3.5" /> },
      { id: 'LINE', label: 'Line', shortcut: 'L', icon: <Minus className="w-3.5 h-3.5 -rotate-45" /> },
      { id: 'PLINE', label: 'Polyline', shortcut: 'PL', icon: <Spline className="w-3.5 h-3.5" /> },
      { id: 'CIRCLE', label: 'Circle', shortcut: 'C', icon: <Circle className="w-3.5 h-3.5" /> },
      { id: 'ARC', label: 'Arc', shortcut: 'A', icon: <Orbit className="w-3.5 h-3.5" /> },
      { id: 'RECTANG', label: 'Rect', shortcut: 'REC', icon: <Square className="w-3.5 h-3.5" /> },
      { id: 'POLYGON', label: 'Polygon', shortcut: 'POL', icon: <Hexagon className="w-3.5 h-3.5" /> },
      { id: 'ELLIPSE', label: 'Ellipse', shortcut: 'EL', icon: <Pentagon className="w-3.5 h-3.5" /> },
      { id: 'HATCH', label: 'Hatch', shortcut: 'H', icon: <Grid className="w-3.5 h-3.5" /> },
    ],
  },
  {
    title: 'Modify',
    tools: [
      { id: 'MOVE', label: 'Move', shortcut: 'M', icon: <Move className="w-3.5 h-3.5" /> },
      { id: 'COPY', label: 'Copy', shortcut: 'CO', icon: <Copy className="w-3.5 h-3.5" /> },
      { id: 'ROTATE', label: 'Rotate', shortcut: 'RO', icon: <RotateCw className="w-3.5 h-3.5" /> },
      { id: 'SCALE', label: 'Scale', shortcut: 'SC', icon: <Scaling className="w-3.5 h-3.5" /> },
      { id: 'MIRROR', label: 'Mirror', shortcut: 'MI', icon: <FlipHorizontal2 className="w-3.5 h-3.5" /> },
      { id: 'OFFSET', label: 'Offset', shortcut: 'O', icon: <UnfoldHorizontal className="w-3.5 h-3.5" /> },
      { id: 'EXPLODE', label: 'Explode', shortcut: 'X', icon: <Ungroup className="w-3.5 h-3.5" /> },
      { id: 'ERASE', label: 'Erase', shortcut: 'E', icon: <Trash2 className="w-3.5 h-3.5" /> },
    ],
  },
  {
    title: 'Annotate',
    tools: [
      { id: 'TEXT', label: 'Text', shortcut: 'T', icon: <Type className="w-3.5 h-3.5" /> },
      { id: 'DIMLINEAR', label: 'Dim Lin', shortcut: 'DLI', icon: <Ruler className="w-3.5 h-3.5" /> },
      { id: 'DIMRADIUS', label: 'Dim Rad', shortcut: 'DRA', icon: <Ruler className="w-3.5 h-3.5 rotate-45" /> },
      { id: 'DIMDIAMETER', label: 'Dim Dia', shortcut: 'DDI', icon: <Circle className="w-3.5 h-3.5" /> },
    ],
  },
  {
    title: 'View & Inquiry',
    tools: [
      { id: 'PAN', label: 'Pan', shortcut: 'P', icon: <Hand className="w-3.5 h-3.5" /> },
      { id: 'ZOOM', label: 'Zoom', shortcut: 'Z', icon: <Maximize className="w-3.5 h-3.5" /> },
      { id: 'DIST', label: 'Dist', shortcut: 'DI', icon: <Ruler className="w-3.5 h-3.5" /> },
      { id: 'AREA', label: 'Area', shortcut: 'AA', icon: <Square className="w-3.5 h-3.5" /> },
      { id: 'LIST', label: 'List', shortcut: 'LI', icon: <Info className="w-3.5 h-3.5" /> },
      { id: 'ASSIGNZ', label: 'Z Text', shortcut: 'ASSIGNZ', icon: <Layers className="w-3.5 h-3.5" /> },
    ],
  },
  {
    title: 'Modelisation',
    tools: [
      { id: 'DELAUNAY', label: 'Delaunay', shortcut: 'DELAUNAY', icon: <Triangle className="w-3.5 h-3.5" /> },
      { id: 'BREAKLINES', label: 'Break Lines', shortcut: 'BL', icon: <GitBranch className="w-3.5 h-3.5" /> },
      { id: 'CUTFILL', label: 'Cut & Fill', shortcut: 'CF', icon: <ArrowUpDown className="w-3.5 h-3.5" /> },
    ],
  },
];

export const ToolSetsPanel: React.FC<ToolSetsPanelProps> = ({
  activeCommandId,
  onSelectCommand,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  return (
    <aside className="w-[144px] bg-[#1a2028] border-r border-[#2b3440] flex flex-col shrink-0 overflow-y-auto">
      <div className="px-2.5 py-1.5 border-b border-[#2b3440] text-[10px] font-semibold uppercase tracking-wider text-[#8c9aad]">
        Tool Sets
      </div>

      {GROUPS.map((group) => {
        const isCollapsed = !!collapsed[group.title];
        return (
          <div key={group.title} className="border-b border-[#262f3b]">
            <button
              type="button"
              onClick={() =>
                setCollapsed((prev) => ({ ...prev, [group.title]: !prev[group.title] }))
              }
              className="w-full px-2 py-1.5 flex items-center gap-1 text-[11px] font-medium text-[#b8c4d4] hover:bg-[#222a34]"
            >
              {isCollapsed ? (
                <ChevronRight className="w-3 h-3 text-[#7a899c]" />
              ) : (
                <ChevronDown className="w-3 h-3 text-[#7a899c]" />
              )}
              <span>{group.title}</span>
            </button>

            {!isCollapsed && (
              <div className="grid grid-cols-2 gap-1 px-1.5 pb-2">
                {group.tools.map((tool) => {
                  const isActive =
                    tool.id === null
                      ? activeCommandId === null
                      : activeCommandId === tool.id;
                  return (
                    <button
                      key={tool.label}
                      type="button"
                      title={`${tool.label} (${tool.shortcut})`}
                      onClick={() => onSelectCommand(tool.id)}
                      className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded border text-[10px] transition-colors ${
                        isActive
                          ? 'bg-[#0e5a72] border-[#14a3c7] text-white'
                          : 'bg-[#212832] border-transparent text-[#b8c4d4] hover:bg-[#28313e] hover:border-[#394657] hover:text-white'
                      }`}
                    >
                      {tool.icon}
                      <span className="truncate max-w-full leading-tight">{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </aside>
  );
};
