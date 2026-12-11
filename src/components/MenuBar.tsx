import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  FilePlus,
  FolderOpen,
  HelpCircle,
  LogIn,
  LogOut,
  Maximize2,
  Redo2,
  Save,
  Undo2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { CommandId } from '../cad/commands';

interface MenuBarProps {
  drawingName: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  darkCanvas: boolean;
  showLeftPanel: boolean;
  showRightPanel: boolean;
  onNewDrawing: () => void;
  onOpenSavedDrawings: () => void;
  onQuickSaveDrawing: () => void;
  onLoadSample: (sample: 'project' | 'bracket' | 'floor_plan') => void;
  onOpenDxf: () => void;
  onSaveDxf: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  onCommand: (id: CommandId) => void;
  onZoomExtents: () => void;
  onZoomFactor: (factor: number) => void;
  onToggleGrid: () => void;
  onToggleDarkCanvas: () => void;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  onShowHelp: () => void;
  user: User | null;
  savingCloud: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

type MenuKey = 'file' | 'edit' | 'view' | 'draw' | 'modify' | 'annotate' | 'help';

export const MenuBar: React.FC<MenuBarProps> = ({
  drawingName,
  dirty,
  canUndo,
  canRedo,
  darkCanvas,
  showLeftPanel,
  showRightPanel,
  onNewDrawing,
  onOpenSavedDrawings,
  onQuickSaveDrawing,
  onLoadSample,
  onOpenDxf,
  onSaveDxf,
  onExportSvg,
  onExportPng,
  onCommand,
  onZoomExtents,
  onZoomFactor,
  onToggleGrid,
  onToggleDarkCanvas,
  onToggleLeftPanel,
  onToggleRightPanel,
  onShowHelp,
  user,
  savingCloud,
  onSignIn,
  onSignOut,
}) => {
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const run = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  const menus: Array<{
    key: MenuKey;
    label: string;
    items: Array<
      | { divider: true }
      | { label: string; shortcut?: string; action: () => void; disabled?: boolean }
    >;
  }> = [
    {
      key: 'file',
      label: 'File',
      items: [
        { label: 'New Blank Drawing', shortcut: 'Ctrl+N', action: onNewDrawing },
        { label: 'Save Drawing', shortcut: 'Ctrl+S', action: onQuickSaveDrawing },
        { label: 'Saved Drawings…', action: onOpenSavedDrawings },
        { divider: true },
        { label: 'Open DXF…', shortcut: 'Ctrl+O', action: onOpenDxf },
        { label: 'Sample: Project Survey (data/project.dxf)', action: () => onLoadSample('project') },
        { label: 'Sample: Mounting Bracket', action: () => onLoadSample('bracket') },
        { label: 'Sample: Floor Plan', action: () => onLoadSample('floor_plan') },
        { divider: true },
        { label: 'Download as DXF…', action: onSaveDxf },
        { label: 'Export SVG…', action: onExportSvg },
        { label: 'Export PNG…', action: onExportPng },
      ],
    },
    {
      key: 'edit',
      label: 'Edit',
      items: [
        { label: 'Undo', shortcut: 'Ctrl+Z', action: () => onCommand('UNDO'), disabled: !canUndo },
        { label: 'Redo', shortcut: 'Ctrl+Y', action: () => onCommand('REDO'), disabled: !canRedo },
        { divider: true },
        { label: 'Select All', shortcut: 'Ctrl+A', action: () => onCommand('SELECTALL') },
        { label: 'Erase Selected', shortcut: 'Del', action: () => onCommand('ERASE') },
      ],
    },
    {
      key: 'view',
      label: 'View',
      items: [
        { label: 'Zoom Extents', shortcut: 'Z E', action: onZoomExtents },
        { label: 'Zoom Window', shortcut: 'Z W', action: () => onCommand('ZOOM') },
        { label: 'Zoom In', action: () => onZoomFactor(1.35) },
        { label: 'Zoom Out', action: () => onZoomFactor(1 / 1.35) },
        { label: 'Pan', shortcut: 'P', action: () => onCommand('PAN') },
        { divider: true },
        { label: 'Toggle Grid', shortcut: 'F7', action: onToggleGrid },
        {
          label: darkCanvas ? 'Switch to Paper (Light) Canvas' : 'Switch to Model (Dark) Canvas',
          action: onToggleDarkCanvas,
        },
        { divider: true },
        { label: `${showLeftPanel ? '✓ ' : ''}Tool Sets Panel`, action: onToggleLeftPanel },
        { label: `${showRightPanel ? '✓ ' : ''}Layers & Properties`, action: onToggleRightPanel },
      ],
    },
    {
      key: 'draw',
      label: 'Draw',
      items: [
        { label: 'Point (3D)', shortcut: 'PO', action: () => onCommand('POINT') },
        { label: 'Line', shortcut: 'L', action: () => onCommand('LINE') },
        { label: 'Polyline', shortcut: 'PL', action: () => onCommand('PLINE') },
        { label: 'Circle', shortcut: 'C', action: () => onCommand('CIRCLE') },
        { label: 'Arc (3-Point)', shortcut: 'A', action: () => onCommand('ARC') },
        { label: 'Rectangle', shortcut: 'REC', action: () => onCommand('RECTANG') },
        { label: 'Polygon', shortcut: 'POL', action: () => onCommand('POLYGON') },
        { label: 'Ellipse', shortcut: 'EL', action: () => onCommand('ELLIPSE') },
        { label: 'Hatch', shortcut: 'H', action: () => onCommand('HATCH') },
      ],
    },
    {
      key: 'modify',
      label: 'Modify',
      items: [
        { label: 'Move', shortcut: 'M', action: () => onCommand('MOVE') },
        { label: 'Copy', shortcut: 'CO', action: () => onCommand('COPY') },
        { label: 'Rotate', shortcut: 'RO', action: () => onCommand('ROTATE') },
        { label: 'Scale', shortcut: 'SC', action: () => onCommand('SCALE') },
        { label: 'Mirror', shortcut: 'MI', action: () => onCommand('MIRROR') },
        { label: 'Offset', shortcut: 'O', action: () => onCommand('OFFSET') },
        { label: 'Explode', shortcut: 'X', action: () => onCommand('EXPLODE') },
        { divider: true },
        { label: 'Erase', shortcut: 'E', action: () => onCommand('ERASE') },
      ],
    },
    {
      key: 'annotate',
      label: 'Annotate',
      items: [
        { label: 'Single-Line Text', shortcut: 'T', action: () => onCommand('TEXT') },
        { label: 'Linear Dimension', shortcut: 'DLI', action: () => onCommand('DIMLINEAR') },
        { label: 'Radius Dimension', shortcut: 'DRA', action: () => onCommand('DIMRADIUS') },
        { label: 'Diameter Dimension', shortcut: 'DDI', action: () => onCommand('DIMDIAMETER') },
        { divider: true },
        { label: 'Measure Distance', shortcut: 'DI', action: () => onCommand('DIST') },
        { label: 'Measure Area', shortcut: 'AA', action: () => onCommand('AREA') },
        { label: 'List Properties', shortcut: 'LI', action: () => onCommand('LIST') },
        { divider: true },
        { label: 'Record Z from Text Layer…', shortcut: 'ASSIGNZ', action: () => onCommand('ASSIGNZ') },
        { label: 'Get Z Text from Layer…', shortcut: 'GETZ', action: () => onCommand('GETZ') },
        { divider: true },
        { label: 'Modelisation: Delaunay Triangles…', shortcut: 'DELAUNAY', action: () => onCommand('DELAUNAY') },
        { label: 'Modelisation: Break Lines…', shortcut: 'BL', action: () => onCommand('BREAKLINES') },
        { label: 'Modelisation: Cut & Fill + Line 0…', shortcut: 'CF', action: () => onCommand('CUTFILL') },
      ],
    },
    {
      key: 'help',
      label: 'Help',
      items: [{ label: 'Commands & Shortcuts', shortcut: 'F1', action: onShowHelp }],
    },
  ];

  return (
    <header
      ref={barRef}
      className="h-9 bg-[#171c23] border-b border-[#2b3440] flex items-center justify-between px-2 shrink-0 z-30"
    >
      <div className="flex items-center gap-1">
        {/* CADCraft brand mark */}
        <div className="flex items-center gap-1.5 pr-2 mr-1 border-r border-[#2b3440]">
          <div className="w-5 h-5 rounded bg-[#0b6f88] flex items-center justify-center text-white font-bold text-[11px] tracking-tight">
            CC
          </div>
          <span className="font-semibold text-[#e2e8f0] tracking-tight text-[12px]">
            CADCraft
          </span>
        </div>

        {/* Dropdown menus */}
        <nav className="flex items-center gap-0.5">
          {menus.map((m) => (
            <div key={m.key} className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu(openMenu === m.key ? null : m.key)}
                onMouseEnter={() => {
                  if (openMenu) setOpenMenu(m.key);
                }}
                className={`px-2 py-1 rounded text-[12px] transition-colors ${
                  openMenu === m.key
                    ? 'bg-[#2a3442] text-white'
                    : 'text-[#c2ccd8] hover:bg-[#232b36] hover:text-white'
                }`}
              >
                {m.label}
              </button>

              {openMenu === m.key && (
                <div className="absolute left-0 top-full mt-0.5 min-w-[215px] bg-[#1e252f] border border-[#364252] rounded shadow-xl py-1 z-50">
                  {m.items.map((item, idx) =>
                    'divider' in item ? (
                      <div key={idx} className="my-1 border-t border-[#2e3846]" />
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        disabled={item.disabled}
                        onClick={() => run(item.action)}
                        className="w-full px-3 py-1.5 text-left text-[12px] flex items-center justify-between text-[#dbe3ec] hover:bg-[#14a3c7] hover:text-white disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        <span>{item.label}</span>
                        {item.shortcut && (
                          <span className="text-[10px] opacity-65 font-mono ml-4">
                            {item.shortcut}
                          </span>
                        )}
                      </button>
                    ),
                  )}
                </div>
              )}
            </div>
          ))}
        </nav>

        {/* Quick toolbar buttons */}
        <div className="hidden md:flex items-center gap-0.5 pl-2 ml-2 border-l border-[#2b3440]">
          <button
            type="button"
            title="New Blank Drawing"
            onClick={onNewDrawing}
            className="p-1.5 rounded text-[#a9b6c5] hover:text-white hover:bg-[#252e3a]"
          >
            <FilePlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Open DXF File"
            onClick={onOpenDxf}
            className="p-1.5 rounded text-[#a9b6c5] hover:text-white hover:bg-[#252e3a]"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Save as DXF"
            onClick={onSaveDxf}
            className="p-1.5 rounded text-[#a9b6c5] hover:text-white hover:bg-[#252e3a]"
          >
            <Save className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Export SVG"
            onClick={onExportSvg}
            className="p-1.5 rounded text-[#a9b6c5] hover:text-white hover:bg-[#252e3a]"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-[#2b3440] mx-1" />
          <button
            type="button"
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
            onClick={() => onCommand('UNDO')}
            className="p-1.5 rounded text-[#a9b6c5] hover:text-white hover:bg-[#252e3a] disabled:opacity-30"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Redo (Ctrl+Y)"
            disabled={!canRedo}
            onClick={() => onCommand('REDO')}
            className="p-1.5 rounded text-[#a9b6c5] hover:text-white hover:bg-[#252e3a] disabled:opacity-30"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-[#2b3440] mx-1" />
          <button
            type="button"
            title="Zoom Extents (Z E)"
            onClick={onZoomExtents}
            className="p-1.5 rounded text-[#a9b6c5] hover:text-white hover:bg-[#252e3a]"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Center / Right document indicator, save & account */}
      <div className="flex items-center gap-1.5">
        <div className="hidden sm:flex items-center bg-[#212830] border border-[#303a47] rounded px-2.5 py-0.5 text-[11px] text-[#e2e8f0]">
          <span className="font-mono">{drawingName}</span>
          {dirty && <span className="ml-1.5 text-[#38bdf8] font-bold">•</span>}
        </div>
        <button
          type="button"
          onClick={onQuickSaveDrawing}
          disabled={savingCloud}
          title="Save all layers, XYZ points & line types (Ctrl+S)"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0e5a72] hover:bg-[#14a3c7] text-white text-[11px] border border-[#14a3c7] disabled:opacity-50"
        >
          <Save className="w-3 h-3" />
          <span>{savingCloud ? 'Saving…' : 'Save'}</span>
        </button>
        <button
          type="button"
          onClick={onOpenSavedDrawings}
          className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#232b36] hover:bg-[#2d3847] text-[#cbd5e1] hover:text-white text-[11px] border border-[#313b49]"
        >
          <FolderOpen className="w-3 h-3" />
          <span>Saved</span>
        </button>
        <button
          type="button"
          onClick={() => onLoadSample('project')}
          className="hidden xl:inline-flex px-2 py-0.5 rounded bg-[#232b36] hover:bg-[#2d3847] text-[#a9b6c5] hover:text-white text-[11px] border border-[#313b49]"
        >
          Project DXF
        </button>
        {user ? (
          <button
            type="button"
            title={`Signed in as ${user.email ?? 'Google User'} — Click to sign out`}
            onClick={onSignOut}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1d242e] hover:bg-[#2a3342] text-[#9fb0c3] hover:text-white text-[11px] border border-[#2f3a48]"
          >
            <LogOut className="w-3 h-3" />
            <span className="hidden lg:inline max-w-[110px] truncate">
              {user.displayName || user.email?.split('@')[0] || 'Account'}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1d242e] hover:bg-[#2a3342] text-[#cbd5e1] hover:text-white text-[11px] border border-[#354354]"
          >
            <LogIn className="w-3 h-3" />
            <span>Sign in</span>
          </button>
        )}
        <button
          type="button"
          title="Commands & Shortcuts"
          onClick={onShowHelp}
          className="p-1.5 rounded text-[#a9b6c5] hover:text-white hover:bg-[#252e3a]"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
