import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BY_LAYER, indexColor } from './cad/color';
import {
  arcFromThreePoints,
  parseCoordinate,
  resolveCommandName,
  type ActiveCommand,
  type CommandId,
} from './cad/commands';
import { exportDrawingToSvg, parseDxf, serializeDxf } from './cad/dxf';
import {
  buildCutFillInDrawing,
  type CutFillOptions,
  type CutFillResult,
} from './cad/cutfill';
import {
  buildBreaklinesInDrawing,
  buildDelaunayInDrawing,
  type BreaklineOptions,
  type DelaunayOptions,
} from './cad/delaunay';
import {
  assignZFromTextLayer,
  detectZTextLayers,
  getLayerZTextEntries,
  type AssignZOptions,
  type LayerZTextEntry,
} from './cad/elevation';
import {
  applyConstraints,
  boundsContains,
  boundsIntersects,
  bulgeToArc,
  dist,
  distanceToEntity,
  entityBounds,
  findSnap,
  fitViewportToBounds,
  getEntityGrips,
  mirrorEntity,
  moveEntityGrip,
  offsetEntity,
  polygonArea,
  robustDrawingBounds,
  rotateEntity,
  scaleEntity,
  screenToWorld,
  translateEntity,
  worldToScreen,
} from './cad/geom';
import { renderCadCanvas } from './cad/render';
import {
  cloneEntities,
  createBlankDrawing,
  createBracketSample,
  createFloorPlanSample,
} from './cad/samples';
import type {
  DraftingSettings,
  Drawing,
  Entity,
  Layer,
  LogEntry,
  PolyVertex,
  SnapResult,
  Vec2,
  Viewport,
} from './cad/types';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AssignZModal, type ZModalTab } from './components/AssignZModal';
import { BreaklinesModal } from './components/BreaklinesModal';
import { CommandLine } from './components/CommandLine';
import { CutFillModal } from './components/CutFillModal';
import { DelaunayModal } from './components/DelaunayModal';
import { HelpModal } from './components/HelpModal';
import { LayersPanel } from './components/LayersPanel';
import { MenuBar } from './components/MenuBar';
import { PropertiesPanel } from './components/PropertiesPanel';
import { SavedDrawingsModal } from './components/SavedDrawingsModal';
import { StatusBar } from './components/StatusBar';
import { ToolSetsPanel } from './components/ToolSetsPanel';
import { auth, googleAuthProvider } from './lib/firebase';
import {
  saveBreaklinesToCloud,
  saveDelaunayToCloud,
  saveDrawingToCloud,
} from './lib/drawingsApi';

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const DEFAULT_SETTINGS: DraftingSettings = {
  grid: true,
  gridSpacing: 0.5,
  snap: false,
  ortho: false,
  polar: true,
  polarAngle: 45,
  osnap: true,
  osnapModes: {
    endpoint: true,
    midpoint: true,
    center: true,
    quadrant: true,
    intersection: true,
    node: true,
  },
  lineweightDisplay: true,
  darkCanvas: true,
  showSystemCursor: false,
  showPointZLabels: true,
};

export function App() {
  const [drawing, setDrawing] = useState<Drawing>(() => createBracketSample());
  const [viewport, setViewport] = useState<Viewport>({ centerX: 8.75, centerY: 3.5, scale: 48 });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [settings, setSettings] = useState<DraftingSettings>(DEFAULT_SETTINGS);
  const [activeCommand, setActiveCommand] = useState<ActiveCommand | null>(null);
  const [lastCommandId, setLastCommandId] = useState<CommandId | null>('LINE');
  const [undoStack, setUndoStack] = useState<Entity[][]>([]);
  const [redoStack, setRedoStack] = useState<Entity[][]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 1,
      text: 'CADCraft v0.21 — Loaded sample drawing: Mounting Bracket.dxf (8 layers).',
      tone: 'info',
    },
    {
      id: 2,
      text: 'Tip: Pick a tool, or type a command (e.g. L, C, REC, line 0,0 @10,0 @0,5 c, zoom e). Drop any .dxf file to open.',
      tone: 'info',
    },
  ]);

  const [cursorScreen, setCursorScreen] = useState<Vec2 | null>(null);
  const [cursorWorld, setCursorWorld] = useState<Vec2 | null>(null);
  const [snap, setSnap] = useState<SnapResult | null>(null);
  const [selectionBox, setSelectionBox] = useState<{ start: Vec2; end: Vec2 } | null>(null);
  const [hotGrip, setHotGrip] = useState<{ entityId: string; gripIndex: number } | null>(null);

  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [showAssignZ, setShowAssignZ] = useState(false);
  const [assignZTab, setAssignZTab] = useState<ZModalTab>('assign');
  const [assignZInspectLayer, setAssignZInspectLayer] = useState<string | undefined>(undefined);
  const [showDelaunay, setShowDelaunay] = useState(false);
  const [showBreaklines, setShowBreaklines] = useState(false);
  const [showCutFill, setShowCutFill] = useState(false);
  const [showSavedDrawings, setShowSavedDrawings] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [activeSavedId, setActiveSavedId] = useState<number | null>(null);
  const [savingCloud, setSavingCloud] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 960, height: 600 });

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cmdInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const logIdRef = useRef(3);
  const panDragRef = useRef<{ startScreen: Vec2; startCenter: Vec2 } | null>(null);
  const gripDragRef = useRef<{ entityId: string; gripIndex: number } | null>(null);
  const didInitialFitRef = useRef(false);

  // Refs that mirror live state so multi-token command scripts execute synchronously without stale closures
  const drawingRef = useRef(drawing);
  drawingRef.current = drawing;
  const activeCmdRef = useRef(activeCommand);
  activeCmdRef.current = activeCommand;
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const cursorWorldRef = useRef(cursorWorld);
  cursorWorldRef.current = cursorWorld;
  const canvasSizeRef = useRef(canvasSize);
  canvasSizeRef.current = canvasSize;

  const appendLog = useCallback((text: string, tone: LogEntry['tone'] = 'info') => {
    const id = logIdRef.current++;
    setLogs((prev) => [...prev.slice(-120), { id, text, tone }]);
  }, []);

  // Observe Firebase authentication state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setAuthUser(u);
    });
    return () => unsub();
  }, []);

  // Keep browser tab title synced like cadcraft-web
  useEffect(() => {
    document.title = `${drawing.name}${drawing.dirty ? ' •' : ''} — CADCraft`;
  }, [drawing.name, drawing.dirty]);

  // Observe canvas container size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(100, Math.floor(entry.contentRect.width));
        const h = Math.max(100, Math.floor(entry.contentRect.height));
        setCanvasSize({ width: w, height: h });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const zoomToDrawing = useCallback((targetDrawing: Drawing, w?: number, h?: number) => {
    const width = w ?? canvasSizeRef.current.width;
    const height = h ?? canvasSizeRef.current.height;
    const vis = new Set(targetDrawing.layers.filter((l) => l.on && !l.frozen).map((l) => l.name));
    const visibleEntities = targetDrawing.entities.filter((e) => vis.has(e.layer));
    const bounds = robustDrawingBounds(
      visibleEntities.length > 0 ? visibleEntities : targetDrawing.entities,
    );
    const vp = fitViewportToBounds(bounds, width, height);
    viewportRef.current = vp;
    setViewport(vp);
  }, []);

  // Auto-fit once container size is known
  useEffect(() => {
    if (!didInitialFitRef.current && canvasSize.width > 120 && canvasSize.height > 120) {
      didInitialFitRef.current = true;
      zoomToDrawing(drawingRef.current, canvasSize.width, canvasSize.height);
    }
  }, [canvasSize, zoomToDrawing]);

  // Render canvas whenever visual state changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = canvasSize;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    renderCadCanvas(ctx, {
      drawing,
      viewport,
      width,
      height,
      selectedIds,
      hoveredId,
      settings,
      cursorScreen,
      cursorWorld,
      snap,
      activeCommand,
      selectionBox,
      hotGrip,
    });
    ctx.restore();
  }, [
    drawing,
    viewport,
    canvasSize,
    selectedIds,
    hoveredId,
    settings,
    cursorScreen,
    cursorWorld,
    snap,
    activeCommand,
    selectionBox,
    hotGrip,
  ]);

  const visibleLayerSet = useMemo(
    () => new Set(drawing.layers.filter((l) => l.on && !l.frozen).map((l) => l.name)),
    [drawing.layers],
  );
  const lockedLayerSet = useMemo(
    () => new Set(drawing.layers.filter((l) => l.locked).map((l) => l.name)),
    [drawing.layers],
  );

  const pushUndoSnapshot = useCallback((entitiesSnapshot: Entity[]) => {
    setUndoStack((prev) => [...prev.slice(-49), cloneEntities(entitiesSnapshot)]);
    setRedoStack([]);
  }, []);

  const commitEntities = useCallback(
    (updater: (prev: Drawing) => { entities: Entity[]; nextHandle?: number }) => {
      const cur = drawingRef.current;
      pushUndoSnapshot(cur.entities);
      const res = updater(cur);
      const next: Drawing = {
        ...cur,
        entities: res.entities,
        nextHandle: res.nextHandle ?? cur.nextHandle,
        dirty: true,
      };
      drawingRef.current = next;
      setDrawing(next);
    },
    [pushUndoSnapshot],
  );

  const allocateCommon = useCallback((d: Drawing, layerOverride?: string) => {
    const h = d.nextHandle.toString(16).toUpperCase();
    return {
      common: {
        id: `e_${h}_${Math.random().toString(36).slice(2, 6)}`,
        handle: h,
        layer: layerOverride ?? d.currentLayer,
        color: BY_LAYER,
        linetype: 'ByLayer' as const,
        lineweight: -1,
      },
      nextHandle: d.nextHandle + 1,
    };
  }, []);

  const setActiveCmd = useCallback((cmd: ActiveCommand | null) => {
    activeCmdRef.current = cmd;
    setActiveCommand(cmd);
  }, []);

  const setSelection = useCallback((next: Set<string>) => {
    selectedIdsRef.current = next;
    setSelectedIds(next);
  }, []);

  const cancelCommand = useCallback(() => {
    if (activeCmdRef.current) {
      appendLog('*Cancel*', 'info');
      setActiveCmd(null);
    } else if (selectedIdsRef.current.size > 0) {
      setSelection(new Set());
    }
    setSelectionBox(null);
    setHotGrip(null);
  }, [appendLog, setActiveCmd, setSelection]);

  const doUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) {
        appendLog('Nothing to undo.', 'info');
        return prev;
      }
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, cloneEntities(drawingRef.current.entities)]);
      const next: Drawing = { ...drawingRef.current, entities: last, dirty: true };
      drawingRef.current = next;
      setDrawing(next);
      setSelection(new Set());
      appendLog('UNDO', 'command');
      return prev.slice(0, -1);
    });
  }, [appendLog, setSelection]);

  const doRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) {
        appendLog('Nothing to redo.', 'info');
        return prev;
      }
      const last = prev[prev.length - 1];
      setUndoStack((u) => [...u, cloneEntities(drawingRef.current.entities)]);
      const next: Drawing = { ...drawingRef.current, entities: last, dirty: true };
      drawingRef.current = next;
      setDrawing(next);
      setSelection(new Set());
      appendLog('REDO', 'command');
      return prev.slice(0, -1);
    });
  }, [appendLog, setSelection]);

  const findEntityAtPoint = useCallback(
    (worldPt: Vec2): Entity | null => {
      const tol = 9 / viewportRef.current.scale;
      let best: { entity: Entity; dist: number } | null = null;
      const vis = new Set(
        drawingRef.current.layers.filter((l) => l.on && !l.frozen).map((l) => l.name),
      );
      for (const e of drawingRef.current.entities) {
        if (!vis.has(e.layer)) continue;
        const d = distanceToEntity(worldPt, e);
        if (d <= tol && (!best || d < best.dist)) {
          best = { entity: e, dist: d };
        }
      }
      return best?.entity ?? null;
    },
    [],
  );

  const startCommand = useCallback(
    (id: CommandId | null) => {
      if (id === null) {
        setActiveCmd(null);
        return;
      }
      if (id === 'UNDO') {
        doUndo();
        return;
      }
      if (id === 'REDO') {
        doRedo();
        return;
      }
      if (id === 'REGEN') {
        appendLog('Regenerating model.', 'info');
        return;
      }
      if (id === 'SELECTALL') {
        const vis = new Set(
          drawingRef.current.layers.filter((l) => l.on && !l.frozen).map((l) => l.name),
        );
        const ids = new Set(
          drawingRef.current.entities.filter((e) => vis.has(e.layer)).map((e) => e.id),
        );
        setSelection(ids);
        appendLog(`Selected ${ids.size} objects.`, 'info');
        return;
      }
      if (id === 'ERASE') {
        const sel = selectedIdsRef.current;
        if (sel.size === 0) {
          appendLog('ERASE: Select objects first, then press Delete or run ERASE.', 'error');
          return;
        }
        const locked = new Set(drawingRef.current.layers.filter((l) => l.locked).map((l) => l.name));
        let removed = 0;
        commitEntities((d) => {
          const kept = d.entities.filter((e) => {
            if (sel.has(e.id) && !locked.has(e.layer)) {
              removed += 1;
              return false;
            }
            return true;
          });
          return { entities: kept };
        });
        setSelection(new Set());
        appendLog(`ERASE: ${removed} object(s) erased.`, 'command');
        return;
      }
      if (id === 'EXPLODE') {
        const sel = selectedIdsRef.current;
        if (sel.size === 0) {
          appendLog('EXPLODE: Select one or more polylines first.', 'error');
          return;
        }
        let explodedCount = 0;
        commitEntities((d) => {
          let nextHandle = d.nextHandle;
          const out: Entity[] = [];
          for (const e of d.entities) {
            if (sel.has(e.id) && e.type === 'lwpolyline' && e.vertices.length >= 2) {
              explodedCount += 1;
              const n = e.vertices.length;
              const segs = e.closed ? n : n - 1;
              for (let i = 0; i < segs; i++) {
                const a = e.vertices[i];
                const b = e.vertices[(i + 1) % n];
                const h = (nextHandle++).toString(16).toUpperCase();
                const common = {
                  id: `e_${h}_${i}`,
                  handle: h,
                  layer: e.layer,
                  color: e.color,
                  linetype: e.linetype,
                  lineweight: e.lineweight,
                };
                if (a.bulge && Math.abs(a.bulge) > 1e-6) {
                  const arc = bulgeToArc(a, b, a.bulge);
                  if (arc) {
                    out.push({
                      ...common,
                      type: 'arc',
                      center: arc.center,
                      radius: arc.radius,
                      startAngle: arc.ccw ? arc.startAngle : arc.endAngle,
                      endAngle: arc.ccw ? arc.endAngle : arc.startAngle,
                    });
                    continue;
                  }
                }
                out.push({ ...common, type: 'line', p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } });
              }
            } else {
              out.push(e);
            }
          }
          return { entities: out, nextHandle };
        });
        setSelection(new Set());
        appendLog(`EXPLODE: Exploded ${explodedCount} polyline(s).`, 'command');
        return;
      }
      if (id === 'ASSIGNZ') {
        setAssignZTab('assign');
        setShowAssignZ(true);
        return;
      }
      if (id === 'GETZ') {
        setAssignZTab('inspect');
        setAssignZInspectLayer(
          drawingRef.current.layers.some((l) => l.name === 'terrain naturel')
            ? 'terrain naturel'
            : drawingRef.current.currentLayer,
        );
        setShowAssignZ(true);
        return;
      }
      if (id === 'DELAUNAY') {
        setShowDelaunay(true);
        return;
      }
      if (id === 'BREAKLINES') {
        setShowBreaklines(true);
        return;
      }
      if (id === 'CUTFILL') {
        setShowCutFill(true);
        return;
      }
      if (id === 'LIST') {
        const sel = drawingRef.current.entities.filter((e) => selectedIdsRef.current.has(e.id));
        if (sel.length === 0) {
          appendLog('LIST: No objects selected.', 'info');
          return;
        }
        for (const e of sel.slice(0, 8)) {
          if (e.type === 'point') {
            const src = e.zSourceLayer ? ` [Z from "${e.zSourceLayer}"]` : '';
            appendLog(
              `POINT #${e.handle} Layer=${e.layer} X=${e.position.x.toFixed(3)} Y=${e.position.y.toFixed(3)} Z=${e.position.z.toFixed(3)}${src}`,
              'info',
            );
          } else if (e.type === 'line') {
            appendLog(
              `LINE #${e.handle} Layer=${e.layer} From (${e.p1.x.toFixed(3)},${e.p1.y.toFixed(3)},${(e.p1.z ?? 0).toFixed(2)}) To (${e.p2.x.toFixed(3)},${e.p2.y.toFixed(3)},${(e.p2.z ?? 0).toFixed(2)}) Len=${dist(e.p1, e.p2).toFixed(4)}`,
              'info',
            );
          } else if (e.type === 'circle') {
            appendLog(
              `CIRCLE #${e.handle} Layer=${e.layer} Center=(${e.center.x.toFixed(3)},${e.center.y.toFixed(3)}) R=${e.radius.toFixed(4)} Area=${(Math.PI * e.radius * e.radius).toFixed(4)}`,
              'info',
            );
          } else {
            appendLog(`${e.type.toUpperCase()} #${e.handle} Layer=${e.layer}`, 'info');
          }
        }
        return;
      }

      if (
        (id === 'MOVE' || id === 'COPY' || id === 'ROTATE' || id === 'SCALE' || id === 'MIRROR') &&
        selectedIdsRef.current.size === 0
      ) {
        appendLog(`${id}: Select one or more objects first, then start ${id}.`, 'error');
        return;
      }

      setLastCommandId(id);
      const initial: ActiveCommand = {
        id,
        step: 0,
        points: [],
        numberParam: id === 'POLYGON' ? 6 : id === 'TEXT' ? 0.25 : id === 'OFFSET' ? 0.5 : undefined,
        hatchPattern: id === 'HATCH' ? 'ANSI31' : undefined,
      };
      setActiveCmd(initial);
      appendLog(`Command: ${id}`, 'command');
    },
    [appendLog, commitEntities, doRedo, doUndo, setActiveCmd, setSelection],
  );

  const finishPolylineIfOpen = useCallback(
    (close: boolean) => {
      const cmd = activeCmdRef.current;
      if (!cmd || cmd.id !== 'PLINE') return;
      if (cmd.points.length >= 2) {
        commitEntities((d) => {
          const { common, nextHandle } = allocateCommon(d);
          const verts: PolyVertex[] = cmd.points.map((p) => ({ x: p.x, y: p.y }));
          return {
            entities: [...d.entities, { ...common, type: 'lwpolyline', vertices: verts, closed: close }],
            nextHandle,
          };
        });
        appendLog(`PLINE: Created ${close ? 'closed ' : ''}polyline (${cmd.points.length} vertices).`, 'info');
      }
      setActiveCmd(null);
    },
    [allocateCommon, appendLog, commitEntities, setActiveCmd],
  );

  /**
   * Supply a world point to the currently active command.
   */
  const feedPointToCommand = useCallback(
    (pt: Vec2) => {
      const cmd = activeCmdRef.current;
      if (!cmd) return;

      switch (cmd.id) {
        case 'POINT': {
          const z = pt.z ?? 0;
          commitEntities((d) => {
            const { common, nextHandle } = allocateCommon(d);
            return {
              entities: [
                ...d.entities,
                {
                  ...common,
                  type: 'point',
                  position: { x: pt.x, y: pt.y, z },
                  markerSize: 0.25,
                },
              ],
              nextHandle,
            };
          });
          appendLog(
            `POINT: (${pt.x.toFixed(3)}, ${pt.y.toFixed(3)}, ${z.toFixed(3)})`,
            'info',
          );
          return;
        }

        case 'LINE': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const prev = cmd.points[cmd.points.length - 1];
            commitEntities((d) => {
              const { common, nextHandle } = allocateCommon(d);
              return {
                entities: [...d.entities, { ...common, type: 'line', p1: prev, p2: pt }],
                nextHandle,
              };
            });
            setActiveCmd({ ...cmd, points: [...cmd.points, pt] });
          }
          return;
        }

        case 'PLINE': {
          setActiveCmd({ ...cmd, points: [...cmd.points, pt] });
          return;
        }

        case 'CIRCLE': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const center = cmd.points[0];
            const rawR = dist(center, pt);
            const radius = Math.max(1e-4, cmd.diameterMode ? rawR * 0.5 : rawR);
            commitEntities((d) => {
              const { common, nextHandle } = allocateCommon(d);
              return {
                entities: [...d.entities, { ...common, type: 'circle', center, radius }],
                nextHandle,
              };
            });
            appendLog(`CIRCLE: Center (${center.x.toFixed(3)}, ${center.y.toFixed(3)}), R=${radius.toFixed(4)}`, 'info');
            setActiveCmd(null);
          }
          return;
        }

        case 'ARC': {
          if (cmd.points.length < 2) {
            setActiveCmd({ ...cmd, points: [...cmd.points, pt] });
          } else {
            const arc = arcFromThreePoints(cmd.points[0], cmd.points[1], pt);
            if (!arc) {
              appendLog('ARC: Points are collinear.', 'error');
            } else {
              commitEntities((d) => {
                const { common, nextHandle } = allocateCommon(d);
                return {
                  entities: [
                    ...d.entities,
                    {
                      ...common,
                      type: 'arc',
                      center: arc.center,
                      radius: arc.radius,
                      startAngle: arc.startAngle,
                      endAngle: arc.endAngle,
                    },
                  ],
                  nextHandle,
                };
              });
              appendLog(`ARC: R=${arc.radius.toFixed(4)}`, 'info');
            }
            setActiveCmd(null);
          }
          return;
        }

        case 'RECTANG': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const a = cmd.points[0];
            const verts: PolyVertex[] = [
              { x: a.x, y: a.y },
              { x: pt.x, y: a.y },
              { x: pt.x, y: pt.y },
              { x: a.x, y: pt.y },
            ];
            commitEntities((d) => {
              const { common, nextHandle } = allocateCommon(d);
              return {
                entities: [...d.entities, { ...common, type: 'lwpolyline', vertices: verts, closed: true }],
                nextHandle,
              };
            });
            appendLog(
              `RECTANG: ${Math.abs(pt.x - a.x).toFixed(3)} × ${Math.abs(pt.y - a.y).toFixed(3)}`,
              'info',
            );
            setActiveCmd(null);
          }
          return;
        }

        case 'POLYGON': {
          if (cmd.step === 0) {
            setActiveCmd({ ...cmd, step: 1, points: [pt] });
          } else if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const sides = Math.max(3, Math.round(cmd.numberParam ?? 6));
            const center = cmd.points[0];
            const r = Math.max(1e-4, dist(center, pt));
            const a0 = Math.atan2(pt.y - center.y, pt.x - center.x);
            const verts: PolyVertex[] = Array.from({ length: sides }, (_, i) => {
              const a = a0 + (i * Math.PI * 2) / sides;
              return { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r };
            });
            commitEntities((d) => {
              const { common, nextHandle } = allocateCommon(d);
              return {
                entities: [...d.entities, { ...common, type: 'lwpolyline', vertices: verts, closed: true }],
                nextHandle,
              };
            });
            appendLog(`POLYGON: ${sides} sides, R=${r.toFixed(4)}`, 'info');
            setActiveCmd(null);
          }
          return;
        }

        case 'ELLIPSE': {
          if (cmd.points.length < 2) {
            setActiveCmd({ ...cmd, points: [...cmd.points, pt] });
          } else {
            const [c, pMaj] = cmd.points;
            const rx = Math.max(1e-4, dist(c, pMaj));
            const ry = Math.max(1e-4, dist(c, pt));
            const rotation = Math.atan2(pMaj.y - c.y, pMaj.x - c.x);
            commitEntities((d) => {
              const { common, nextHandle } = allocateCommon(d);
              return {
                entities: [...d.entities, { ...common, type: 'ellipse', center: c, rx, ry, rotation }],
                nextHandle,
              };
            });
            appendLog(`ELLIPSE: Rx=${rx.toFixed(3)}, Ry=${ry.toFixed(3)}`, 'info');
            setActiveCmd(null);
          }
          return;
        }

        case 'HATCH': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const a = cmd.points[0];
            const verts: PolyVertex[] = [
              { x: a.x, y: a.y },
              { x: pt.x, y: a.y },
              { x: pt.x, y: pt.y },
              { x: a.x, y: pt.y },
            ];
            commitEntities((d) => {
              const { common, nextHandle } = allocateCommon(d);
              return {
                entities: [
                  ...d.entities,
                  {
                    ...common,
                    type: 'hatch',
                    pattern: cmd.hatchPattern ?? 'ANSI31',
                    vertices: verts,
                    scale: 1,
                    angle: 0,
                  },
                ],
                nextHandle,
              };
            });
            appendLog(`HATCH: Created ${cmd.hatchPattern ?? 'ANSI31'} region.`, 'info');
            setActiveCmd(null);
          }
          return;
        }

        case 'TEXT': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, step: 1, points: [pt] });
            cmdInputRef.current?.focus();
          }
          return;
        }

        case 'DIMLINEAR': {
          if (cmd.points.length < 2) {
            setActiveCmd({ ...cmd, points: [...cmd.points, pt] });
          } else {
            const [p1, p2] = cmd.points;
            const dx = Math.abs(p2.x - p1.x);
            const dy = Math.abs(p2.y - p1.y);
            const vertical =
              dy > 1e-4 &&
              (Math.abs(pt.x - (p1.x + p2.x) * 0.5) > Math.abs(pt.y - (p1.y + p2.y) * 0.5) ||
                dx < 1e-4);
            commitEntities((d) => {
              const { common, nextHandle } = allocateCommon(
                d,
                d.layers.some((l) => l.name === 'Dimensions') ? 'Dimensions' : d.currentLayer,
              );
              return {
                entities: [
                  ...d.entities,
                  {
                    ...common,
                    type: 'dimension',
                    kind: 'linear',
                    p1,
                    p2,
                    defpt: pt,
                    rotation: vertical ? Math.PI / 2 : 0,
                    textOverride: '',
                  },
                ],
                nextHandle,
              };
            });
            appendLog(
              `DIMLINEAR: ${(vertical ? dy : dx).toFixed(drawingRef.current.dimStyle.decimals)}`,
              'info',
            );
            setActiveCmd(null);
          }
          return;
        }

        case 'DIMRADIUS':
        case 'DIMDIAMETER': {
          const hit = findEntityAtPoint(pt);
          if (!hit || (hit.type !== 'circle' && hit.type !== 'arc')) {
            appendLog(`${cmd.id}: Click directly on a circle or arc.`, 'error');
            return;
          }
          const ang = Math.atan2(pt.y - hit.center.y, pt.x - hit.center.x);
          const rim = {
            x: hit.center.x + Math.cos(ang) * hit.radius,
            y: hit.center.y + Math.sin(ang) * hit.radius,
          };
          const opp = {
            x: hit.center.x - Math.cos(ang) * hit.radius,
            y: hit.center.y - Math.sin(ang) * hit.radius,
          };
          commitEntities((d) => {
            const { common, nextHandle } = allocateCommon(
              d,
              d.layers.some((l) => l.name === 'Dimensions') ? 'Dimensions' : d.currentLayer,
            );
            return {
              entities: [
                ...d.entities,
                {
                  ...common,
                  type: 'dimension',
                  kind: cmd.id === 'DIMDIAMETER' ? 'diameter' : 'radius',
                  p1: rim,
                  p2: cmd.id === 'DIMDIAMETER' ? opp : hit.center,
                  defpt: cmd.id === 'DIMDIAMETER' ? rim : hit.center,
                  rotation: 0,
                  textOverride: '',
                },
              ],
              nextHandle,
            };
          });
          appendLog(
            `${cmd.id}: ${cmd.id === 'DIMDIAMETER' ? `Ø${(hit.radius * 2).toFixed(3)}` : `R${hit.radius.toFixed(3)}`}`,
            'info',
          );
          setActiveCmd(null);
          return;
        }

        case 'MOVE': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const dx = pt.x - cmd.points[0].x;
            const dy = pt.y - cmd.points[0].y;
            const sel = selectedIdsRef.current;
            commitEntities((d) => ({
              entities: d.entities.map((e) => (sel.has(e.id) ? translateEntity(e, dx, dy) : e)),
            }));
            appendLog(`MOVE: Moved ${sel.size} object(s) by (${dx.toFixed(3)}, ${dy.toFixed(3)}).`, 'info');
            setActiveCmd(null);
          }
          return;
        }

        case 'COPY': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const dx = pt.x - cmd.points[0].x;
            const dy = pt.y - cmd.points[0].y;
            const sel = selectedIdsRef.current;
            commitEntities((d) => {
              let nextHandle = d.nextHandle;
              const copies: Entity[] = [];
              for (const e of d.entities) {
                if (!sel.has(e.id)) continue;
                const h = (nextHandle++).toString(16).toUpperCase();
                copies.push({
                  ...translateEntity(e, dx, dy),
                  id: `e_${h}_${Math.random().toString(36).slice(2, 5)}`,
                  handle: h,
                });
              }
              return { entities: [...d.entities, ...copies], nextHandle };
            });
            appendLog(`COPY: Copied ${sel.size} object(s). Pick another destination or Esc.`, 'info');
          }
          return;
        }

        case 'ROTATE': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const base = cmd.points[0];
            const rad = Math.atan2(pt.y - base.y, pt.x - base.x);
            const sel = selectedIdsRef.current;
            commitEntities((d) => ({
              entities: d.entities.map((e) => (sel.has(e.id) ? rotateEntity(e, base, rad) : e)),
            }));
            appendLog(`ROTATE: Rotated ${sel.size} object(s) by ${((rad * 180) / Math.PI).toFixed(2)}°.`, 'info');
            setActiveCmd(null);
          }
          return;
        }

        case 'SCALE': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const base = cmd.points[0];
            const factor = Math.max(0.01, dist(base, pt));
            const sel = selectedIdsRef.current;
            commitEntities((d) => ({
              entities: d.entities.map((e) => (sel.has(e.id) ? scaleEntity(e, base, factor) : e)),
            }));
            appendLog(`SCALE: Scaled ${sel.size} object(s) by ${factor.toFixed(4)}x.`, 'info');
            setActiveCmd(null);
          }
          return;
        }

        case 'MIRROR': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const a = cmd.points[0];
            const sel = selectedIdsRef.current;
            commitEntities((d) => {
              let nextHandle = d.nextHandle;
              const mirrored: Entity[] = [];
              for (const e of d.entities) {
                if (!sel.has(e.id)) continue;
                const h = (nextHandle++).toString(16).toUpperCase();
                mirrored.push({
                  ...mirrorEntity(e, a, pt),
                  id: `e_${h}_${Math.random().toString(36).slice(2, 5)}`,
                  handle: h,
                });
              }
              return { entities: [...d.entities, ...mirrored], nextHandle };
            });
            appendLog(`MIRROR: Mirrored ${sel.size} object(s).`, 'info');
            setActiveCmd(null);
          }
          return;
        }

        case 'OFFSET': {
          if (cmd.step === 0) {
            // Treat click as accepting default distance and picking entity
            const hit = findEntityAtPoint(pt);
            if (hit) {
              setActiveCmd({ ...cmd, step: 1, entityId: hit.id });
            } else {
              setActiveCmd({ ...cmd, step: 1 });
            }
            return;
          }
          if (!cmd.entityId) {
            const hit = findEntityAtPoint(pt);
            if (!hit) {
              appendLog('OFFSET: No entity found at pick point.', 'error');
              return;
            }
            setActiveCmd({ ...cmd, entityId: hit.id });
            return;
          }
          const src = drawingRef.current.entities.find((e) => e.id === cmd.entityId);
          if (src) {
            const off = offsetEntity(src, cmd.numberParam ?? 0.5, pt);
            if (off) {
              commitEntities((d) => {
                const { common, nextHandle } = allocateCommon(d, src.layer);
                return {
                  entities: [...d.entities, { ...off, id: common.id, handle: common.handle }],
                  nextHandle,
                };
              });
              appendLog(`OFFSET: Created offset at distance ${(cmd.numberParam ?? 0.5).toFixed(4)}.`, 'info');
            } else {
              appendLog('OFFSET: Unable to offset this object with the given distance.', 'error');
            }
          }
          setActiveCmd({ ...cmd, entityId: undefined });
          return;
        }

        case 'ZOOM': {
          if (cmd.step === 1) {
            if (cmd.points.length === 0) {
              setActiveCmd({ ...cmd, points: [pt] });
            } else {
              const a = cmd.points[0];
              const vp = fitViewportToBounds(
                {
                  minX: Math.min(a.x, pt.x),
                  minY: Math.min(a.y, pt.y),
                  maxX: Math.max(a.x, pt.x),
                  maxY: Math.max(a.y, pt.y),
                },
                canvasSizeRef.current.width,
                canvasSizeRef.current.height,
              );
              viewportRef.current = vp;
              setViewport(vp);
              appendLog('ZOOM: Window fitted.', 'info');
              setActiveCmd(null);
            }
          }
          return;
        }

        case 'DIST': {
          if (cmd.points.length === 0) {
            setActiveCmd({ ...cmd, points: [pt] });
          } else {
            const a = cmd.points[0];
            const d = dist(a, pt);
            const dx = pt.x - a.x;
            const dy = pt.y - a.y;
            let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
            if (deg < 0) deg += 360;
            appendLog(
              `DIST = ${d.toFixed(4)}, Angle = ${deg.toFixed(2)}°, ΔX = ${dx.toFixed(4)}, ΔY = ${dy.toFixed(4)}`,
              'command',
            );
            setActiveCmd(null);
          }
          return;
        }

        case 'AREA': {
          setActiveCmd({ ...cmd, points: [...cmd.points, pt] });
          return;
        }
      }
    },
    [allocateCommon, appendLog, commitEntities, findEntityAtPoint, setActiveCmd],
  );

  /**
   * Process a single token (keyword, number, coordinate, or command name).
   */
  const processToken = useCallback(
    (token: string) => {
      const trimmed = token.trim();
      const cmd = activeCmdRef.current;

      // Empty Enter
      if (!trimmed) {
        if (!cmd) {
          if (lastCommandId) startCommand(lastCommandId);
          return;
        }
        if (cmd.id === 'LINE') {
          setActiveCmd(null);
          return;
        }
        if (cmd.id === 'PLINE') {
          finishPolylineIfOpen(false);
          return;
        }
        if (cmd.id === 'POLYGON' && cmd.step === 0) {
          setActiveCmd({ ...cmd, step: 1 });
          return;
        }
        if (cmd.id === 'OFFSET' && cmd.step === 0) {
          setActiveCmd({ ...cmd, step: 1 });
          return;
        }
        if (cmd.id === 'TEXT' && cmd.step === 1) {
          setActiveCmd({ ...cmd, step: 2 });
          return;
        }
        if (cmd.id === 'AREA' && cmd.points.length >= 3) {
          const area = polygonArea(cmd.points);
          appendLog(`AREA = ${area.toFixed(4)} sq units (${cmd.points.length} vertices)`, 'command');
          setActiveCmd(null);
          return;
        }
        setActiveCmd(null);
        return;
      }

      // No active command: look up command name
      if (!cmd) {
        const resolved = resolveCommandName(trimmed);
        if (resolved) {
          startCommand(resolved);
        } else {
          appendLog(`Unknown command "${trimmed}". Press F1 or Help for command list.`, 'error');
        }
        return;
      }

      const upper = trimmed.toUpperCase();

      // Special string step for TEXT
      if (cmd.id === 'TEXT' && cmd.step === 2) {
        const insert = cmd.points[0];
        const height = cmd.numberParam ?? 0.25;
        commitEntities((d) => {
          const { common, nextHandle } = allocateCommon(d);
          return {
            entities: [
              ...d.entities,
              { ...common, type: 'text', insert, height, value: trimmed, rotation: 0 },
            ],
            nextHandle,
          };
        });
        appendLog(`TEXT: "${trimmed}"`, 'info');
        setActiveCmd(null);
        return;
      }

      // Keywords
      if (cmd.id === 'LINE') {
        if ((upper === 'C' || upper === 'CLOSE') && cmd.points.length >= 3) {
          const first = cmd.points[0];
          const last = cmd.points[cmd.points.length - 1];
          commitEntities((d) => {
            const { common, nextHandle } = allocateCommon(d);
            return {
              entities: [...d.entities, { ...common, type: 'line', p1: last, p2: first }],
              nextHandle,
            };
          });
          setActiveCmd(null);
          return;
        }
        if ((upper === 'U' || upper === 'UNDO') && cmd.points.length >= 2) {
          doUndo();
          setActiveCmd({ ...cmd, points: cmd.points.slice(0, -1) });
          return;
        }
      }

      if (cmd.id === 'PLINE') {
        if (upper === 'C' || upper === 'CLOSE') {
          finishPolylineIfOpen(true);
          return;
        }
        if ((upper === 'U' || upper === 'UNDO') && cmd.points.length > 0) {
          setActiveCmd({ ...cmd, points: cmd.points.slice(0, -1) });
          return;
        }
      }

      if (cmd.id === 'CIRCLE' && (upper === 'D' || upper === 'DIAMETER')) {
        setActiveCmd({ ...cmd, diameterMode: true });
        return;
      }

      if (cmd.id === 'HATCH' && (upper === 'ANSI31' || upper === 'ANSI37' || upper === 'SOLID')) {
        setActiveCmd({ ...cmd, hatchPattern: upper });
        return;
      }

      if (cmd.id === 'ZOOM' && cmd.step === 0) {
        if (upper === 'E' || upper === 'EXTENTS' || upper === 'A' || upper === 'ALL') {
          zoomToDrawing(drawingRef.current);
          appendLog('ZOOM: Extents.', 'info');
          setActiveCmd(null);
          return;
        }
        if (upper === 'W' || upper === 'WINDOW') {
          setActiveCmd({ ...cmd, step: 1, points: [] });
          return;
        }
        if (upper === 'I' || upper === 'IN') {
          setViewport((v) => ({ ...v, scale: v.scale * 1.4 }));
          setActiveCmd(null);
          return;
        }
        if (upper === 'O' || upper === 'OUT') {
          setViewport((v) => ({ ...v, scale: v.scale / 1.4 }));
          setActiveCmd(null);
          return;
        }
      }

      if (cmd.id === 'AREA' && (upper === 'C' || upper === 'COMPUTE')) {
        if (cmd.points.length >= 3) {
          const area = polygonArea(cmd.points);
          appendLog(`AREA = ${area.toFixed(4)} sq units`, 'command');
          setActiveCmd(null);
        } else {
          appendLog('AREA: Pick at least 3 points.', 'error');
        }
        return;
      }

      // Numeric parameters
      const numVal = Number.parseFloat(trimmed);
      if (Number.isFinite(numVal) && !trimmed.includes(',') && !trimmed.includes('<')) {
        if (cmd.id === 'CIRCLE' && cmd.points.length === 1) {
          const center = cmd.points[0];
          const radius = Math.max(1e-4, cmd.diameterMode ? numVal * 0.5 : numVal);
          commitEntities((d) => {
            const { common, nextHandle } = allocateCommon(d);
            return {
              entities: [...d.entities, { ...common, type: 'circle', center, radius }],
              nextHandle,
            };
          });
          appendLog(`CIRCLE: R=${radius.toFixed(4)}`, 'info');
          setActiveCmd(null);
          return;
        }
        if (cmd.id === 'POLYGON' && cmd.step === 0) {
          const sides = Math.max(3, Math.min(64, Math.round(numVal)));
          setActiveCmd({ ...cmd, step: 1, numberParam: sides });
          return;
        }
        if (cmd.id === 'POLYGON' && cmd.step === 1 && cmd.points.length === 1) {
          const c = cmd.points[0];
          feedPointToCommand({ x: c.x + Math.max(1e-4, numVal), y: c.y });
          return;
        }
        if (cmd.id === 'OFFSET' && cmd.step === 0) {
          setActiveCmd({ ...cmd, step: 1, numberParam: Math.max(1e-4, numVal) });
          return;
        }
        if (cmd.id === 'TEXT' && cmd.step === 1) {
          setActiveCmd({ ...cmd, step: 2, numberParam: Math.max(0.02, numVal) });
          return;
        }
        if (cmd.id === 'ROTATE' && cmd.points.length === 1) {
          const base = cmd.points[0];
          const rad = (numVal * Math.PI) / 180;
          const sel = selectedIdsRef.current;
          commitEntities((d) => ({
            entities: d.entities.map((e) => (sel.has(e.id) ? rotateEntity(e, base, rad) : e)),
          }));
          appendLog(`ROTATE: ${numVal}°`, 'info');
          setActiveCmd(null);
          return;
        }
        if (cmd.id === 'SCALE' && cmd.points.length === 1) {
          const base = cmd.points[0];
          const factor = Math.max(1e-4, Math.abs(numVal));
          const sel = selectedIdsRef.current;
          commitEntities((d) => ({
            entities: d.entities.map((e) => (sel.has(e.id) ? scaleEntity(e, base, factor) : e)),
          }));
          appendLog(`SCALE: ${factor}x`, 'info');
          setActiveCmd(null);
          return;
        }
        // Direct distance entry along current cursor direction
        if (cmd.points.length > 0 && cursorWorldRef.current) {
          const last = cmd.points[cmd.points.length - 1];
          const ang = Math.atan2(cursorWorldRef.current.y - last.y, cursorWorldRef.current.x - last.x);
          feedPointToCommand({
            x: last.x + Math.cos(ang) * numVal,
            y: last.y + Math.sin(ang) * numVal,
          });
          return;
        }
      }

      // Coordinate parsing (x,y | @dx,dy | @d<a)
      const basePt = cmd.points.length > 0 ? cmd.points[cmd.points.length - 1] : null;
      const parsed = parseCoordinate(trimmed, basePt);
      if (parsed) {
        feedPointToCommand(parsed);
        return;
      }

      appendLog(`Invalid input "${trimmed}" for ${cmd.id}.`, 'error');
    },
    [
      allocateCommon,
      appendLog,
      commitEntities,
      doUndo,
      feedPointToCommand,
      finishPolylineIfOpen,
      lastCommandId,
      setActiveCmd,
      startCommand,
      zoomToDrawing,
    ],
  );

  const handleSubmitCommandLine = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        processToken('');
        return;
      }
      // If active TEXT step 2, pass whole string intact
      if (activeCmdRef.current?.id === 'TEXT' && activeCmdRef.current.step === 2) {
        processToken(trimmed);
        return;
      }
      // Support `GETZ <layer name with spaces>` directly in the command line
      const getZMatch = trimmed.match(/^(?:GETZ|ZTEXT|LISTZ)(?:\s+(.+))?$/i);
      if (!activeCmdRef.current && getZMatch) {
        const requestedLayer = getZMatch[1]?.trim();
        const target =
          requestedLayer ||
          (drawingRef.current.layers.some((l) => l.name === 'terrain naturel')
            ? 'terrain naturel'
            : drawingRef.current.currentLayer);
        const entries = getLayerZTextEntries(drawingRef.current, target);
        appendLog(
          `GETZ "${target}": ${entries.length} Z value(s) found.`,
          entries.length > 0 ? 'command' : 'error',
        );
        for (const e of entries.slice(0, 12)) {
          appendLog(
            `  #${e.handle} (${e.x.toFixed(3)}, ${e.y.toFixed(3)}) Z=${e.text} [${e.sourceLayer}]`,
            'info',
          );
        }
        if (entries.length > 12) {
          appendLog(`  … and ${entries.length - 12} more (opened Z Elevation inspector).`, 'info');
        }
        setAssignZInspectLayer(target);
        setAssignZTab('inspect');
        setShowAssignZ(true);
        return;
      }
      // Multi-token script support (e.g., `line 0,0 @10,0 @0,5 c` or `circle 5,2 1` or `zoom e`)
      const tokens = trimmed.split(/\s+/);
      for (const tok of tokens) {
        processToken(tok);
      }
    },
    [appendLog, processToken],
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (e.key === 'F1') {
        e.preventDefault();
        setShowHelp((v) => !v);
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        setSettings((s) => ({ ...s, osnap: !s.osnap }));
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        setSettings((s) => ({ ...s, grid: !s.grid }));
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        setSettings((s) => ({ ...s, ortho: !s.ortho }));
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        setSettings((s) => ({ ...s, snap: !s.snap }));
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        setSettings((s) => ({ ...s, polar: !s.polar }));
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        doRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !inInput) {
        e.preventDefault();
        startCommand('SELECTALL');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setShowSavedDrawings(true);
        return;
      }

      if (inInput) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        cancelCommand();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIdsRef.current.size > 0 && !activeCmdRef.current) {
          e.preventDefault();
          startCommand('ERASE');
        }
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        processToken('');
        return;
      }
      // Typing any printable character focuses the command line directly (classic AutoCAD/CADCraft UX)
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        cmdInputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelCommand, doRedo, doUndo, processToken, startCommand]);

  // Compute snapped + constrained world point from screen pointer
  const resolvePointerWorld = useCallback(
    (screenPt: Vec2): { world: Vec2; snapResult: SnapResult | null } => {
      const rawWorld = screenToWorld(
        screenPt,
        viewportRef.current,
        canvasSizeRef.current.width,
        canvasSizeRef.current.height,
      );
      const apertureWorld = 12 / viewportRef.current.scale;

      let snapResult: SnapResult | null = null;
      if (settings.osnap || settings.snap) {
        snapResult = findSnap(
          rawWorld,
          drawingRef.current.entities,
          visibleLayerSet,
          apertureWorld,
          settings.osnap
            ? settings.osnapModes
            : {
                endpoint: false,
                midpoint: false,
                center: false,
                quadrant: false,
                intersection: false,
                node: false,
              },
          settings.snap,
          settings.gridSpacing,
        );
      }

      let finalPt = snapResult ? snapResult.point : rawWorld;
      const cmd = activeCmdRef.current;
      if (cmd && cmd.points.length > 0 && !snapResult) {
        const base = cmd.points[cmd.points.length - 1];
        finalPt = applyConstraints(
          finalPt,
          base,
          settings.ortho,
          settings.polar,
          settings.polarAngle,
        );
      }
      return { world: finalPt, snapResult };
    },
    [settings, visibleLayerSet],
  );

  // Canvas pointer handlers
  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sPt = { x: e.clientX - rect.left, y: e.clientY - rect.top };

    // Middle click, Alt+Left click, or PAN tool -> pan
    if (e.button === 1 || (e.button === 0 && (e.altKey || activeCommand?.id === 'PAN'))) {
      e.preventDefault();
      panDragRef.current = {
        startScreen: sPt,
        startCenter: { x: viewport.centerX, y: viewport.centerY },
      };
      return;
    }

    // Right click: finish active multi-point command or repeat last command
    if (e.button === 2) {
      e.preventDefault();
      if (activeCommand) {
        if (activeCommand.id === 'PLINE') finishPolylineIfOpen(false);
        else if (activeCommand.id === 'AREA' && activeCommand.points.length >= 3) {
          processToken('C');
        } else {
          setActiveCmd(null);
        }
      } else if (lastCommandId) {
        startCommand(lastCommandId);
      }
      return;
    }

    if (e.button !== 0) return;

    const { world } = resolvePointerWorld(sPt);

    // Active command click
    if (activeCommand) {
      feedPointToCommand(world);
      return;
    }

    // Idle mode: check if clicking on a grip of a selected entity
    if (selectedIds.size > 0 && selectedIds.size <= 25) {
      for (const ent of drawing.entities) {
        if (!selectedIds.has(ent.id) || lockedLayerSet.has(ent.layer)) continue;
        for (const g of getEntityGrips(ent)) {
          const gs = worldToScreen(g.point, viewport, canvasSize.width, canvasSize.height);
          if (Math.hypot(gs.x - sPt.x, gs.y - sPt.y) <= 7) {
            pushUndoSnapshot(drawing.entities);
            gripDragRef.current = { entityId: g.entityId, gripIndex: g.gripIndex };
            setHotGrip({ entityId: g.entityId, gripIndex: g.gripIndex });
            return;
          }
        }
      }
    }

    // Check direct hit on entity
    const hit = findEntityAtPoint(world);
    if (hit) {
      const next = new Set(e.shiftKey ? selectedIds : []);
      if (e.shiftKey && next.has(hit.id)) next.delete(hit.id);
      else next.add(hit.id);
      setSelection(next);
      return;
    }

    // Otherwise start Window / Crossing selection box
    setSelectionBox({ start: sPt, end: sPt });
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sPt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    setCursorScreen(sPt);

    if (panDragRef.current) {
      const dx = sPt.x - panDragRef.current.startScreen.x;
      const dy = sPt.y - panDragRef.current.startScreen.y;
      setViewport((v) => ({
        ...v,
        centerX: panDragRef.current!.startCenter.x - dx / v.scale,
        centerY: panDragRef.current!.startCenter.y + dy / v.scale,
      }));
      return;
    }

    const { world, snapResult } = resolvePointerWorld(sPt);
    setCursorWorld(world);
    setSnap(snapResult);

    if (gripDragRef.current) {
      const { entityId, gripIndex } = gripDragRef.current;
      setDrawing((prev) => ({
        ...prev,
        dirty: true,
        entities: prev.entities.map((ent) =>
          ent.id === entityId ? moveEntityGrip(ent, gripIndex, world) : ent,
        ),
      }));
      return;
    }

    if (selectionBox) {
      setSelectionBox((prev) => (prev ? { ...prev, end: sPt } : null));
      return;
    }

    if (!activeCommand) {
      const hit = findEntityAtPoint(world);
      setHoveredId(hit?.id ?? null);
    } else {
      setHoveredId(null);
    }
  };

  const handleCanvasMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (panDragRef.current) {
      panDragRef.current = null;
      return;
    }
    if (gripDragRef.current) {
      gripDragRef.current = null;
      setHotGrip(null);
      return;
    }
    if (selectionBox) {
      const { start, end } = selectionBox;
      const dragDist = Math.hypot(end.x - start.x, end.y - start.y);
      if (dragDist > 4) {
        const w1 = screenToWorld(start, viewport, canvasSize.width, canvasSize.height);
        const w2 = screenToWorld(end, viewport, canvasSize.width, canvasSize.height);
        const box = {
          minX: Math.min(w1.x, w2.x),
          minY: Math.min(w1.y, w2.y),
          maxX: Math.max(w1.x, w2.x),
          maxY: Math.max(w1.y, w2.y),
        };
        const isCrossing = end.x < start.x;
        const next = new Set(e.shiftKey ? selectedIds : []);
        for (const ent of drawing.entities) {
          if (!visibleLayerSet.has(ent.layer)) continue;
          const eb = entityBounds(ent);
          const match = isCrossing ? boundsIntersects(box, eb) : boundsContains(box, eb);
          if (match) next.add(ent.id);
        }
        setSelection(next);
      } else if (!e.shiftKey) {
        setSelection(new Set());
      }
      setSelectionBox(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sPt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;

    setViewport((v) => {
      const before = screenToWorld(sPt, v, canvasSize.width, canvasSize.height);
      const nextScale = Math.max(0.05, Math.min(50000, v.scale * factor));
      const nextCenterX = before.x - (sPt.x - canvasSize.width * 0.5) / nextScale;
      const nextCenterY = before.y + (sPt.y - canvasSize.height * 0.5) / nextScale;
      return { centerX: nextCenterX, centerY: nextCenterY, scale: nextScale };
    });
  };

  // File operations
  const loadDrawing = useCallback(
    (next: Drawing, note: string, savedId: number | null = null) => {
      drawingRef.current = next;
      setDrawing(next);
      setActiveSavedId(savedId);
      setUndoStack([]);
      setRedoStack([]);
      setSelection(new Set());
      setActiveCmd(null);
      zoomToDrawing(next);
      appendLog(note, 'info');
    },
    [appendLog, setActiveCmd, setSelection, zoomToDrawing],
  );

  const handleSignIn = useCallback(async () => {
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      appendLog(`Signed in as ${cred.user.email ?? 'Google User'}.`, 'command');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled.';
      appendLog(`Sign-in error: ${msg}`, 'error');
    }
  }, [appendLog]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      setActiveSavedId(null);
      appendLog('Signed out.', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not sign out.';
      appendLog(`Sign-out error: ${msg}`, 'error');
    }
  }, [appendLog]);

  const handleQuickSaveDrawing = useCallback(async () => {
    if (!authUser) {
      setShowSavedDrawings(true);
      return;
    }
    setSavingCloud(true);
    try {
      const res = await saveDrawingToCloud(authUser, drawingRef.current, activeSavedId ?? undefined);
      setActiveSavedId(res.drawing.id);
      const next: Drawing = { ...drawingRef.current, name: res.drawing.name, dirty: false };
      drawingRef.current = next;
      setDrawing(next);
      appendLog(
        `Saved "${res.drawing.name}" (${res.layersSaved} layers, ${res.pointsSaved} 3D XYZ points, ${res.entitiesSaved} entities with line types).`,
        'command',
      );
    } catch (err) {
      appendLog(err instanceof Error ? err.message : 'Could not save drawing.', 'error');
      setShowSavedDrawings(true);
    } finally {
      setSavingCloud(false);
    }
  }, [activeSavedId, appendLog, authUser]);

  const openDxfFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = parseDxf(text, file.name);
        // If almost all layers are saved OFF in the DXF, turn them on so the drawing is visible
        const onCount = parsed.layers.filter((l) => l.on).length;
        if (parsed.layers.length > 1 && onCount <= 1) {
          parsed.layers = parsed.layers.map((l) => ({ ...l, on: true }));
        }
        const zLayers = detectZTextLayers(parsed);
        const zHint =
          zLayers.length > 0
            ? ` Detected Z text layers: ${zLayers.map((z) => `"${z.layer}" (${z.numericCount})`).join(', ')} — run ASSIGNZ to record Z values.`
            : '';
        loadDrawing(
          parsed,
          `Opened "${parsed.name}" (${parsed.entities.length} entities, ${parsed.layers.length} layers).${zHint}`,
        );
      } catch (err) {
        appendLog(`Failed to open "${file.name}": ${String(err)}`, 'error');
      }
    },
    [appendLog, loadDrawing],
  );

  const loadProjectSample = useCallback(async () => {
    try {
      const resp = await fetch('/data/project.dxf');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      let parsed = parseDxf(text, 'project.dxf');
      // Make survey layers visible for interactive inspection
      parsed.layers = parsed.layers.map((l) => ({ ...l, on: true }));
      if (parsed.layers.some((l) => l.name === 'terrain naturel')) {
        parsed.currentLayer = 'terrain naturel';
      }

      // Record Z values onto points & vertices from numeric Z text layers (`z value TN` and `z value projet`)
      const tnRes = assignZFromTextLayer(parsed, {
        textLayer: 'z value TN',
        targetLayer: 'terrain naturel',
        maxRadius: 3.0,
        includeGeometryVertices: true,
      });
      parsed = tnRes.drawing;

      const projRes = assignZFromTextLayer(parsed, {
        textLayer: 'z value projet',
        targetLayer: 'projet',
        maxRadius: 2.5,
        includeGeometryVertices: true,
        createPointsFromUnmatchedTexts: true,
        createdPointLayer: 'projet',
      });
      parsed = projRes.drawing;

      // Backfill any projet tie-in vertices that meet natural terrain (Z = 0) from `z value TN`
      const projTnRes = assignZFromTextLayer(parsed, {
        textLayer: 'z value TN',
        targetLayer: 'projet',
        maxRadius: 2.5,
        includeGeometryVertices: true,
        onlyIfMissing: true,
      });
      parsed = projTnRes.drawing;

      // Also record Z for any points on layer 0 located inside the projet zone
      const layer0Res = assignZFromTextLayer(parsed, {
        textLayer: 'z value projet',
        targetLayer: '0',
        maxRadius: 2.5,
        includeGeometryVertices: false,
        onlyIfMissing: true,
      });
      parsed = { ...layer0Res.drawing, dirty: false };

      const totalPts =
        tnRes.pointsUpdated +
        projRes.pointsUpdated +
        projRes.pointsCreated +
        projTnRes.pointsUpdated +
        layer0Res.pointsUpdated;
      const totalVerts = tnRes.verticesUpdated + projRes.verticesUpdated + projTnRes.verticesUpdated;
      loadDrawing(
        parsed,
        `Loaded sample data/project.dxf (${parsed.entities.length} entities, ${parsed.layers.length} layers). Recorded Z from "z value TN" & "z value projet" onto ${totalPts} XYZ points (${projRes.pointsCreated} created on "projet") and ${totalVerts} vertices.`,
      );
    } catch (err) {
      appendLog(`Could not load data/project.dxf: ${String(err)}`, 'error');
    }
  }, [appendLog, loadDrawing]);

  // Load data/project.dxf as the initial sample once mounted
  useEffect(() => {
    void loadProjectSample();
  }, [loadProjectSample]);

  const handleGenerateDelaunay = useCallback(
    async (options: DelaunayOptions, saveToCloud: boolean) => {
      const current = drawingRef.current;
      const res = buildDelaunayInDrawing(current, options);
      if (res.triangles.length === 0) {
        throw new Error(
          `No Delaunay triangles could be formed from layer "${options.sourceLayer}" (${res.inputPointCount} points).`,
        );
      }

      pushUndoSnapshot(current.entities);
      drawingRef.current = res.drawing;
      setDrawing(res.drawing);
      setSelection(new Set());

      const zRange =
        res.minZ !== null && res.maxZ !== null
          ? `, Z=${res.minZ.toFixed(2)}..${res.maxZ.toFixed(2)}`
          : '';
      const blSummary =
        res.breaklines.length > 0
          ? `, ${res.breaklines.length} break lines (${res.enforcedEdgeCount}/${res.constrainedEdgeCount} constrained edges)`
          : '';
      appendLog(
        `DELAUNAY ("${res.sourceLayer}" → "${res.outputLayer}"): created ${res.triangles.length} 3D triangles from ${res.inputPointCount} XYZ points${blSummary} (2D area=${res.totalArea2d.toFixed(2)}, 3D area=${res.totalArea3d.toFixed(2)}${zRange}).`,
        'command',
      );

      if (saveToCloud && authUser) {
        const saved = await saveDelaunayToCloud(authUser, {
          drawingId: activeSavedId,
          drawingName: res.drawing.name,
          sourceLayer: res.sourceLayer,
          outputLayer: res.outputLayer,
          triangles: res.triangles,
        });
        appendLog(
          `Saved ${saved.savedCount} Delaunay triangles ("${saved.outputLayer}") to your account.`,
          'command',
        );

        if (res.breaklines.length > 0 && res.breaklineOutputLayer) {
          const savedBl = await saveBreaklinesToCloud(authUser, {
            drawingId: activeSavedId,
            drawingName: res.drawing.name,
            sourceLayer: res.sourceLayer,
            outputLayer: res.breaklineOutputLayer,
            breaklines: res.breaklines,
          });
          appendLog(
            `Saved ${savedBl.savedCount} 3D break lines (${savedBl.totalSegments} segments, "${savedBl.outputLayer}") to your account.`,
            'command',
          );
        }
      }
    },
    [activeSavedId, appendLog, authUser, pushUndoSnapshot, setSelection],
  );

  const handleGenerateBreaklines = useCallback(
    async (
      options: BreaklineOptions,
      tinOptions: { outputLayer: string } | null,
      saveToCloud: boolean,
    ) => {
      const current = drawingRef.current;

      if (tinOptions) {
        const res = buildDelaunayInDrawing(current, {
          sourceLayer: options.sourceLayer,
          outputLayer: tinOptions.outputLayer,
          includeGeometryVertices: true,
          includeBreaklines: true,
          breaklineOutputLayer: options.outputLayer,
          replaceExisting: options.replaceExisting,
        });
        if (res.breaklines.length === 0) {
          throw new Error(
            `No LINE or LWPOLYLINE break lines were found on layer "${options.sourceLayer}".`,
          );
        }

        pushUndoSnapshot(current.entities);
        drawingRef.current = res.drawing;
        setDrawing(res.drawing);
        setSelection(new Set());

        const blOutLayer = res.breaklineOutputLayer ?? options.outputLayer ?? `BL_${res.sourceLayer}`;
        appendLog(
          `BREAKLINES + DELAUNAY ("${res.sourceLayer}" → "${blOutLayer}", "${res.outputLayer}"): created ${res.breaklines.length} 3D break lines (${res.enforcedEdgeCount}/${res.constrainedEdgeCount} edges constrained) and ${res.triangles.length} 3D triangles.`,
          'command',
        );

        if (saveToCloud && authUser) {
          const savedBl = await saveBreaklinesToCloud(authUser, {
            drawingId: activeSavedId,
            drawingName: res.drawing.name,
            sourceLayer: res.sourceLayer,
            outputLayer: blOutLayer,
            breaklines: res.breaklines,
          });
          appendLog(
            `Saved ${savedBl.savedCount} 3D break lines (${savedBl.totalSegments} segments, "${savedBl.outputLayer}") to your account.`,
            'command',
          );

          if (res.triangles.length > 0) {
            const savedTin = await saveDelaunayToCloud(authUser, {
              drawingId: activeSavedId,
              drawingName: res.drawing.name,
              sourceLayer: res.sourceLayer,
              outputLayer: res.outputLayer,
              triangles: res.triangles,
            });
            appendLog(
              `Saved ${savedTin.savedCount} constrained Delaunay triangles ("${savedTin.outputLayer}") to your account.`,
              'command',
            );
          }
        }
        return;
      }

      const res = buildBreaklinesInDrawing(current, options);
      if (res.breaklines.length === 0) {
        throw new Error(
          `No LINE or LWPOLYLINE break lines were found on layer "${options.sourceLayer}".`,
        );
      }

      pushUndoSnapshot(current.entities);
      drawingRef.current = res.drawing;
      setDrawing(res.drawing);
      setSelection(new Set());

      const zRange =
        res.minZ !== null && res.maxZ !== null
          ? `, Z=${res.minZ.toFixed(2)}..${res.maxZ.toFixed(2)}`
          : '';
      appendLog(
        `BREAKLINES ("${res.sourceLayer}" → "${res.outputLayer}"): created ${res.breaklines.length} 3D break lines (${res.totalSegments} segments, 3D len=${res.totalLength3d.toFixed(2)}${zRange}).`,
        'command',
      );

      if (saveToCloud && authUser) {
        const savedBl = await saveBreaklinesToCloud(authUser, {
          drawingId: activeSavedId,
          drawingName: res.drawing.name,
          sourceLayer: res.sourceLayer,
          outputLayer: res.outputLayer,
          breaklines: res.breaklines,
        });
        appendLog(
          `Saved ${savedBl.savedCount} 3D break lines (${savedBl.totalSegments} segments, "${savedBl.outputLayer}") to your account.`,
          'command',
        );
      }
    },
    [activeSavedId, appendLog, authUser, pushUndoSnapshot, setSelection],
  );

  const handleAutoBuildMissingTins = useCallback(
    (sourceLayers: string[]) => {
      if (sourceLayers.length === 0) return;
      const initial = drawingRef.current;
      let next = initial;
      const summaries: string[] = [];

      for (const src of sourceLayers) {
        const res = buildDelaunayInDrawing(next, {
          sourceLayer: src,
          outputLayer: `TIN_${src}`,
          includeGeometryVertices: true,
          includeBreaklines: true,
          breaklineOutputLayer: `BL_${src}`,
          replaceExisting: true,
        });
        if (res.triangles.length > 0) {
          next = res.drawing;
          summaries.push(`"${res.outputLayer}" (${res.triangles.length} tris)`);
        }
      }

      if (summaries.length > 0) {
        pushUndoSnapshot(initial.entities);
        drawingRef.current = next;
        setDrawing(next);
        setSelection(new Set());
        appendLog(`DELAUNAY: Auto-built ${summaries.join(' & ')}.`, 'command');
      }
    },
    [appendLog, pushUndoSnapshot, setSelection],
  );

  const handleCalculateCutFill = useCallback(
    (options: CutFillOptions): CutFillResult => {
      const current = drawingRef.current;
      const res = buildCutFillInDrawing(current, options);
      if (res.overlapCellCount > 0) {
        pushUndoSnapshot(current.entities);
        drawingRef.current = res.drawing;
        setDrawing(res.drawing);
        setSelection(new Set());

        const netSign = res.netVolume >= 0 ? '+' : '';
        appendLog(
          `CUTFILL ("${res.baseTinLayer}" vs "${res.designTinLayer}"): Cut (Déblai)=${res.cutVolume.toFixed(2)} m³ (${res.cutArea2d.toFixed(1)} m²), Fill (Remblai)=${res.fillVolume.toFixed(2)} m³ (${res.fillArea2d.toFixed(1)} m²), Net=${netSign}${res.netVolume.toFixed(2)} m³.`,
          'command',
        );
        appendLog(
          `LINE 0 ("${res.zeroLineLayer}"): ${res.zeroLines.length} 3D polyline(s), 2D len=${res.totalZeroLineLength2d.toFixed(2)} m, 3D len=${res.totalZeroLineLength3d.toFixed(2)} m.`,
          'info',
        );
      }
      return res;
    },
    [appendLog, pushUndoSnapshot, setSelection],
  );

  const handleApplyAssignZ = useCallback(
    (options: AssignZOptions) => {
      pushUndoSnapshot(drawingRef.current.entities);
      const res = assignZFromTextLayer(drawingRef.current, options);
      drawingRef.current = res.drawing;
      setDrawing(res.drawing);
      setSettings((s) => ({ ...s, showPointZLabels: true }));
      const range =
        res.minZ !== null && res.maxZ !== null
          ? ` [Z: ${res.minZ.toFixed(2)}..${res.maxZ.toFixed(2)}]`
          : '';
      appendLog(
        `ASSIGNZ ("${options.textLayer}" → "${options.targetLayer ?? '*'}"): updated ${res.pointsUpdated} points, ${res.verticesUpdated} vertices${res.pointsCreated > 0 ? `, created ${res.pointsCreated} points` : ''}${range}.`,
        'command',
      );
    },
    [appendLog, pushUndoSnapshot],
  );

  const handleSaveDxf = () => {
    const content = serializeDxf(drawing);
    downloadText(drawing.name, content, 'application/dxf');
    setDrawing((d) => ({ ...d, dirty: false }));
    appendLog(`Saved "${drawing.name}" (ASCII DXF).`, 'command');
  };

  const handleExportSvg = () => {
    const svg = exportDrawingToSvg(drawing, settings.darkCanvas);
    const outName = drawing.name.replace(/\.dxf$/i, '') + '.svg';
    downloadText(outName, svg, 'image/svg+xml');
    appendLog(`Exported "${outName}".`, 'command');
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = drawing.name.replace(/\.dxf$/i, '') + '.png';
    a.click();
    appendLog(`Exported PNG snapshot.`, 'command');
  };

  // Layer & Property updates
  const handleUpdateLayer = (name: string, patch: Partial<Layer>) => {
    setDrawing((prev) => ({
      ...prev,
      dirty: true,
      layers: prev.layers.map((l) => (l.name === name ? { ...l, ...patch } : l)),
    }));
  };

  const handleAddLayer = (name: string) => {
    if (drawing.layers.some((l) => l.name.toLowerCase() === name.toLowerCase())) {
      appendLog(`Layer "${name}" already exists.`, 'error');
      return;
    }
    const newLayer: Layer = {
      name,
      color: indexColor(7),
      linetype: 'Continuous',
      lineweight: 25,
      on: true,
      frozen: false,
      locked: false,
    };
    setDrawing((prev) => ({
      ...prev,
      dirty: true,
      currentLayer: name,
      layers: [...prev.layers, newLayer],
    }));
    appendLog(`Created layer "${name}" and set current.`, 'info');
  };

  const handlePatchSelected = (patchFn: (e: Entity) => Entity) => {
    const sel = selectedIdsRef.current;
    commitEntities((d) => ({
      entities: d.entities.map((e) => (sel.has(e.id) ? patchFn(e) : e)),
    }));
  };

  const selectedEntities = useMemo(
    () => drawing.entities.filter((e) => selectedIds.has(e.id)),
    [drawing.entities, selectedIds],
  );

  return (
    <div
      className="w-screen h-screen flex flex-col bg-[#1b2028] text-[#dbe3ec] overflow-hidden"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) void openDxfFile(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".dxf,.DXF"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void openDxfFile(file);
          e.target.value = '';
        }}
      />

      <MenuBar
        drawingName={drawing.name}
        dirty={drawing.dirty}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        darkCanvas={settings.darkCanvas}
        showLeftPanel={showLeftPanel}
        showRightPanel={showRightPanel}
        onNewDrawing={() => loadDrawing(createBlankDrawing(), 'Created new blank drawing.')}
        onOpenSavedDrawings={() => setShowSavedDrawings(true)}
        onQuickSaveDrawing={() => void handleQuickSaveDrawing()}
        onLoadSample={(sample) => {
          if (sample === 'project') {
            void loadProjectSample();
          } else if (sample === 'bracket') {
            loadDrawing(createBracketSample(), 'Loaded sample: Mounting Bracket.dxf');
          } else {
            loadDrawing(createFloorPlanSample(), 'Loaded sample: Floor Plan.dxf');
          }
        }}
        onOpenDxf={() => fileInputRef.current?.click()}
        onSaveDxf={handleSaveDxf}
        onExportSvg={handleExportSvg}
        onExportPng={handleExportPng}
        onCommand={(id) => startCommand(id)}
        onZoomExtents={() => zoomToDrawing(drawing)}
        onZoomFactor={(f) => setViewport((v) => ({ ...v, scale: v.scale * f }))}
        onToggleGrid={() => setSettings((s) => ({ ...s, grid: !s.grid }))}
        onToggleDarkCanvas={() => setSettings((s) => ({ ...s, darkCanvas: !s.darkCanvas }))}
        onToggleLeftPanel={() => setShowLeftPanel((v) => !v)}
        onToggleRightPanel={() => setShowRightPanel((v) => !v)}
        onShowHelp={() => setShowHelp(true)}
        user={authUser}
        savingCloud={savingCloud}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {showLeftPanel && (
          <ToolSetsPanel
            activeCommandId={activeCommand?.id ?? null}
            onSelectCommand={(id) => startCommand(id)}
          />
        )}

        {/* Center drafting viewport */}
        <main
          ref={containerRef}
          className="flex-1 relative min-w-0 min-h-0 overflow-hidden bg-[#212830]"
        >
          <canvas
            ref={canvasRef}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={() => {
              setCursorScreen(null);
              setSnap(null);
            }}
            onWheel={handleWheel}
            onContextMenu={(e) => e.preventDefault()}
            className={`w-full h-full block ${
              activeCommand?.id === 'PAN'
                ? 'cursor-grab'
                : settings.showSystemCursor
                  ? 'cursor-crosshair'
                  : 'cursor-none'
            }`}
          />

          {/* Top-left viewport label matching CADCraft */}
          <div className="absolute top-2 left-3 pointer-events-none font-mono text-[10px] text-[#94a3b8]/80 select-none">
            [Top][2D Wireframe]
          </div>
        </main>

        {showRightPanel && (
          <aside className="w-[258px] bg-[#1a2028] border-l border-[#2b3440] flex flex-col shrink-0 min-h-0">
            <LayersPanel
              layers={drawing.layers}
              currentLayer={drawing.currentLayer}
              darkCanvas={settings.darkCanvas}
              onSetCurrentLayer={(name) =>
                setDrawing((d) => ({ ...d, currentLayer: name }))
              }
              onUpdateLayer={handleUpdateLayer}
              onAddLayer={handleAddLayer}
            />
            <PropertiesPanel
              selectedEntities={selectedEntities}
              layers={drawing.layers}
              onPatchSelected={handlePatchSelected}
            />
          </aside>
        )}
      </div>

      <CommandLine
        logs={logs}
        activeCommand={activeCommand}
        inputRef={cmdInputRef}
        onSubmitLine={handleSubmitCommandLine}
        onKeywordClick={(key) => processToken(key)}
        onCancel={cancelCommand}
      />

      <StatusBar
        cursorWorld={cursorWorld}
        entityCount={drawing.entities.length}
        selectedCount={selectedIds.size}
        currentLayer={drawing.currentLayer}
        settings={settings}
        onToggleSetting={(key) => setSettings((s) => ({ ...s, [key]: !s[key] }))}
      />

      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
      {showAssignZ && (
        <AssignZModal
          drawing={drawing}
          initialTab={assignZTab}
          defaultInspectLayer={assignZInspectLayer}
          onApply={handleApplyAssignZ}
          onLogZEntries={(layerName: string, entries: LayerZTextEntry[]) => {
            appendLog(`GETZ "${layerName}": ${entries.length} Z value(s).`, 'command');
            for (const entry of entries.slice(0, 20)) {
              appendLog(
                `  #${entry.handle} (${entry.x.toFixed(3)}, ${entry.y.toFixed(3)}) Z=${entry.text} [${entry.sourceLayer}]`,
                'info',
              );
            }
            if (entries.length > 20) {
              appendLog(`  … ${entries.length - 20} additional rows omitted from log (use Copy CSV).`, 'info');
            }
          }}
          onClose={() => setShowAssignZ(false)}
        />
      )}
      {showSavedDrawings && (
        <SavedDrawingsModal
          user={authUser}
          drawing={drawing}
          activeSavedId={activeSavedId}
          onSignIn={handleSignIn}
          onSaved={(savedId, name, summary) => {
            setActiveSavedId(savedId);
            const next: Drawing = { ...drawingRef.current, name, dirty: false };
            drawingRef.current = next;
            setDrawing(next);
            appendLog(summary, 'command');
          }}
          onLoaded={(savedId, loadedDrawing) => {
            loadDrawing(
              loadedDrawing,
              `Opened saved drawing "${loadedDrawing.name}" (${loadedDrawing.layers.length} layers, ${loadedDrawing.entities.length} entities).`,
              savedId,
            );
          }}
          onDeleted={(deletedId) => {
            if (activeSavedId === deletedId) setActiveSavedId(null);
            appendLog(`Deleted saved drawing #${deletedId}.`, 'info');
          }}
          onClose={() => setShowSavedDrawings(false)}
        />
      )}
      {showDelaunay && (
        <DelaunayModal
          drawing={drawing}
          user={authUser}
          onSignIn={handleSignIn}
          onGenerate={handleGenerateDelaunay}
          onClose={() => setShowDelaunay(false)}
        />
      )}
      {showBreaklines && (
        <BreaklinesModal
          drawing={drawing}
          user={authUser}
          onSignIn={handleSignIn}
          onGenerate={handleGenerateBreaklines}
          onClose={() => setShowBreaklines(false)}
        />
      )}
      {showCutFill && (
        <CutFillModal
          drawing={drawing}
          onAutoBuildMissingTins={handleAutoBuildMissingTins}
          onCalculate={handleCalculateCutFill}
          onClose={() => setShowCutFill(false)}
        />
      )}
    </div>
  );
}

export default App;
