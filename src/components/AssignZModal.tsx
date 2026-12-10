import React, { useMemo, useState } from 'react';
import { Check, Copy, Layers, List, X } from 'lucide-react';
import {
  detectZPointLayers,
  detectZTextLayers,
  formatZEntriesCsv,
  getLayerZTextEntries,
  suggestTargetLayerForZText,
  type AssignZOptions,
  type LayerZTextEntry,
} from '../cad/elevation';
import type { Drawing } from '../cad/types';

export type ZModalTab = 'assign' | 'inspect';

interface AssignZModalProps {
  drawing: Drawing;
  initialTab?: ZModalTab;
  defaultInspectLayer?: string;
  onApply: (options: AssignZOptions) => void;
  onLogZEntries?: (layerName: string, entries: LayerZTextEntry[]) => void;
  onClose: () => void;
}

export const AssignZModal: React.FC<AssignZModalProps> = ({
  drawing,
  initialTab = 'assign',
  defaultInspectLayer,
  onApply,
  onLogZEntries,
  onClose,
}) => {
  const zLayers = useMemo(() => detectZTextLayers(drawing), [drawing]);
  const zPointLayers = useMemo(() => detectZPointLayers(drawing), [drawing]);
  const pointCount = useMemo(
    () => drawing.entities.filter((e) => e.type === 'point').length,
    [drawing.entities],
  );

  const initialInspect = useMemo(() => {
    if (defaultInspectLayer && drawing.layers.some((l) => l.name === defaultInspectLayer)) {
      return defaultInspectLayer;
    }
    if (drawing.layers.some((l) => l.name === 'terrain naturel')) {
      return 'terrain naturel';
    }
    return zPointLayers[0]?.layer ?? zLayers[0]?.layer ?? drawing.currentLayer;
  }, [defaultInspectLayer, drawing.layers, drawing.currentLayer, zPointLayers, zLayers]);

  const initialSourceLayer = zLayers[0]?.layer ?? zPointLayers[0]?.layer ?? '*';
  const initialSuggestedTarget = useMemo(
    () => suggestTargetLayerForZText(drawing, initialSourceLayer) ?? '*',
    [drawing, initialSourceLayer],
  );

  const [activeTab, setActiveTab] = useState<ZModalTab>(initialTab);
  const [textLayer, setTextLayer] = useState<string>(initialSourceLayer);
  const [targetLayer, setTargetLayer] = useState<string>(initialSuggestedTarget);
  const [maxRadius, setMaxRadius] = useState<string>('3.0');
  const [includeVertices, setIncludeVertices] = useState<boolean>(true);
  const [onlyIfMissing, setOnlyIfMissing] = useState<boolean>(false);
  const [createUnmatched, setCreateUnmatched] = useState<boolean>(() => {
    if (initialSuggestedTarget === '*') return false;
    const srcCount = zLayers.find((z) => z.layer === initialSourceLayer)?.numericCount ?? 0;
    const tgtPts = drawing.entities.filter(
      (e) => e.type === 'point' && e.layer === initialSuggestedTarget,
    ).length;
    return srcCount > 0 && tgtPts < srcCount;
  });

  const handleSelectSourceLayer = (nextSource: string) => {
    setTextLayer(nextSource);
    const suggested = suggestTargetLayerForZText(drawing, nextSource);
    if (suggested) {
      setTargetLayer(suggested);
      const srcCount = zLayers.find((z) => z.layer === nextSource)?.numericCount ?? 0;
      const tgtPts = drawing.entities.filter(
        (e) => e.type === 'point' && e.layer === suggested,
      ).length;
      setCreateUnmatched(srcCount > 0 && tgtPts < srcCount);
    }
  };

  const [inspectLayer, setInspectLayer] = useState<string>(initialInspect);
  const [copied, setCopied] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inspectEntries = useMemo(
    () => getLayerZTextEntries(drawing, inspectLayer),
    [drawing, inspectLayer],
  );

  const inspectStats = useMemo(() => {
    if (inspectEntries.length === 0) return null;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const e of inspectEntries) {
      if (e.z < minZ) minZ = e.z;
      if (e.z > maxZ) maxZ = e.z;
    }
    return { minZ, maxZ };
  }, [inspectEntries]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = maxRadius.trim().replace(',', '.');
    const r = Number.parseFloat(normalized);
    if (!Number.isFinite(r) || r <= 0) {
      setErrorMsg('Max Match Distance must be a positive number (e.g. 2.5 or 3).');
      return;
    }
    setErrorMsg(null);
    onApply({
      textLayer,
      targetLayer,
      maxRadius: r,
      includeGeometryVertices: includeVertices,
      onlyIfMissing,
      createPointsFromUnmatchedTexts: createUnmatched,
    });
    onClose();
  };

  const handleCopyCsv = async () => {
    if (inspectEntries.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatZEntriesCsv(inspectEntries));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback if clipboard API is restricted
      if (onLogZEntries) onLogZEntries(inspectLayer, inspectEntries);
    }
  };

  const hasAnyZSource = zLayers.length > 0 || zPointLayers.length > 0;

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#1b222b] border border-[#354354] rounded-md shadow-2xl overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 bg-[#151a21] border-b border-[#2b3440] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#38bdf8]" />
            <h2 className="font-semibold text-[13px] text-white">Z Elevation Tools</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[#9fb0c3] hover:text-white hover:bg-[#28313e]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex bg-[#151a21] border-b border-[#2b3440] px-3 pt-1.5 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('assign')}
            className={`px-3 py-1.5 text-[11px] font-medium rounded-t border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'assign'
                ? 'border-[#14a3c7] text-white bg-[#1b222b]'
                : 'border-transparent text-[#8fa1b5] hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Record Z from Layer
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('inspect')}
            className={`px-3 py-1.5 text-[11px] font-medium rounded-t border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'inspect'
                ? 'border-[#14a3c7] text-white bg-[#1b222b]'
                : 'border-transparent text-[#8fa1b5] hover:text-white'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Get Z Text from Layer
          </button>
        </div>

        {activeTab === 'assign' ? (
          <form onSubmit={handleSubmit} className="p-4 space-y-3 text-[12px]">
            <p className="text-[11px] text-[#9fb0c3] leading-relaxed">
              Match points ({pointCount} in drawing) and geometry vertices to the nearest Z value
              from a numeric text layer (or a 3D point layer such as{' '}
              <span className="font-mono text-[#cbd5e1]">terrain naturel</span>).
            </p>

            {!hasAnyZSource ? (
              <div className="p-2.5 rounded bg-[#2a1f24] border border-[#6b2d3b] text-[#fca5a5] text-[11px]">
                No numeric Z text layers or 3D point layers were found in this drawing.
              </div>
            ) : (
              <div className="bg-[#151a21] border border-[#28323f] rounded p-2 space-y-1.5">
                {zLayers.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6f8096]">
                      Detected Z Text Layers
                    </div>
                    {zLayers.map((zl) => (
                      <button
                        type="button"
                        key={zl.layer}
                        onClick={() => handleSelectSourceLayer(zl.layer)}
                        className={`w-full flex items-center justify-between text-[11px] font-mono px-1.5 py-0.5 rounded text-left transition-colors ${
                          textLayer === zl.layer
                            ? 'bg-[#0e5a72]/40 text-white border border-[#14a3c7]/60'
                            : 'text-[#cbd5e1] hover:bg-[#1e2631] border border-transparent'
                        }`}
                      >
                        <span className="truncate">{zl.layer}</span>
                        <span className="text-[#38bdf8] shrink-0 ml-2">
                          {zl.numericCount} texts ({zl.minZ.toFixed(2)}..{zl.maxZ.toFixed(2)})
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {zPointLayers.length > 0 && (
                  <div className="space-y-1 pt-1 border-t border-[#242e3b]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6f8096]">
                      3D Point Layers with Z
                    </div>
                    {zPointLayers.map((pl) => (
                      <button
                        type="button"
                        key={pl.layer}
                        onClick={() => handleSelectSourceLayer(pl.layer)}
                        className={`w-full flex items-center justify-between text-[11px] font-mono px-1.5 py-0.5 rounded text-left transition-colors ${
                          textLayer === pl.layer
                            ? 'bg-[#0e5a72]/40 text-white border border-[#14a3c7]/60'
                            : 'text-[#cbd5e1] hover:bg-[#1e2631] border border-transparent'
                        }`}
                      >
                        <span className="truncate">{pl.layer}</span>
                        <span className="text-[#86efac] shrink-0 ml-2">
                          {pl.numericCount} pts ({pl.minZ.toFixed(2)}..{pl.maxZ.toFixed(2)})
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#9fb0c3]">Source Z Layer (Text or 3D Points)</span>
                <select
                  value={textLayer}
                  onChange={(e) => handleSelectSourceLayer(e.target.value)}
                  className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 text-[12px] text-white outline-none focus:border-[#14a3c7]"
                >
                  <option value="*">All numeric text layers</option>
                  {drawing.layers.map((l) => (
                    <option key={l.name} value={l.name}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#9fb0c3]">Target Points / Geometry Layer</span>
                <select
                  value={targetLayer}
                  onChange={(e) => setTargetLayer(e.target.value)}
                  className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 text-[12px] text-white outline-none focus:border-[#14a3c7]"
                >
                  <option value="*">All layers</option>
                  {drawing.layers.map((l) => (
                    <option key={l.name} value={l.name}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#9fb0c3]">Max Match Distance (drawing units)</span>
              <input
                type="text"
                inputMode="decimal"
                value={maxRadius}
                onChange={(e) => {
                  setMaxRadius(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="3.0"
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 font-mono text-[12px] text-white outline-none focus:border-[#14a3c7]"
              />
            </label>

            {errorMsg && (
              <div className="p-2 rounded bg-[#2a1f24] border border-[#6b2d3b] text-[#fca5a5] text-[11px]">
                {errorMsg}
              </div>
            )}

            <div className="space-y-1.5 pt-1">
              <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeVertices}
                  onChange={(e) => setIncludeVertices(e.target.checked)}
                />
                <span>Also record Z on nearby line / polyline / circle / arc vertices</span>
              </label>
              <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyIfMissing}
                  onChange={(e) => setOnlyIfMissing(e.target.checked)}
                />
                <span>Only fill missing Z values (keep existing non-zero Z)</span>
              </label>
              <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={createUnmatched}
                  onChange={(e) => setCreateUnmatched(e.target.checked)}
                />
                <span>
                  Create 3D XYZ Point entities on target layer for Z-text labels (snapped to
                  vertices &amp; edges)
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2b3440]">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded bg-[#232b36] hover:bg-[#2d3847] text-[#cbd5e1] text-[11px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!hasAnyZSource}
                className="px-3 py-1.5 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white font-medium text-[11px] disabled:opacity-40"
              >
                Record Z Values
              </button>
            </div>
          </form>
        ) : (
          <div className="p-4 space-y-3 text-[12px]">
            <div className="flex items-end justify-between gap-3">
              <label className="flex flex-col gap-1 flex-1">
                <span className="text-[11px] text-[#9fb0c3]">Layer to Read Z Text From</span>
                <select
                  value={inspectLayer}
                  onChange={(e) => setInspectLayer(e.target.value)}
                  className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 text-[12px] text-white outline-none focus:border-[#14a3c7]"
                >
                  <option value="*">All layers</option>
                  {drawing.layers.map((l) => (
                    <option key={l.name} value={l.name}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="text-right font-mono text-[11px] pb-1">
                <div className="text-white font-semibold">{inspectEntries.length} Z values</div>
                {inspectStats && (
                  <div className="text-[#38bdf8] text-[10px]">
                    {inspectStats.minZ.toFixed(2)} .. {inspectStats.maxZ.toFixed(2)}
                  </div>
                )}
              </div>
            </div>

            {inspectEntries.length === 0 ? (
              <div className="p-3 rounded bg-[#151a21] border border-[#28323f] text-[#8fa1b5] text-[11px]">
                No Z text or recorded 3D elevation values found on layer{' '}
                <span className="font-mono text-white">{inspectLayer}</span>.
              </div>
            ) : (
              <div className="border border-[#2b3440] rounded bg-[#12171e] overflow-hidden">
                <div className="grid grid-cols-[62px_1fr_1fr_76px_110px] gap-2 px-2.5 py-1.5 bg-[#171d26] border-b border-[#2b3440] text-[10px] font-semibold uppercase tracking-wider text-[#7e90a6]">
                  <span>Handle</span>
                  <span className="text-right">X</span>
                  <span className="text-right">Y</span>
                  <span className="text-right">Z Text</span>
                  <span className="text-right">Source</span>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-[#1e2631] font-mono text-[11px]">
                  {inspectEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="grid grid-cols-[62px_1fr_1fr_76px_110px] gap-2 px-2.5 py-1 hover:bg-[#1a222d] tabular-nums"
                    >
                      <span className="text-[#8fa1b5] truncate">#{entry.handle}</span>
                      <span className="text-right text-[#cbd5e1]">{entry.x.toFixed(3)}</span>
                      <span className="text-right text-[#cbd5e1]">{entry.y.toFixed(3)}</span>
                      <span className="text-right text-[#38bdf8] font-semibold">{entry.text}</span>
                      <span className="text-right text-[#86efac] truncate" title={entry.sourceLayer}>
                        {entry.sourceLayer}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2b3440]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={inspectEntries.length === 0}
                  onClick={() => void handleCopyCsv()}
                  className="px-2.5 py-1.5 rounded bg-[#232b36] hover:bg-[#2d3847] text-[#e2e8f0] text-[11px] flex items-center gap-1.5 disabled:opacity-40"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#86efac]" />
                      Copied CSV
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy CSV
                    </>
                  )}
                </button>
                {onLogZEntries && (
                  <button
                    type="button"
                    disabled={inspectEntries.length === 0}
                    onClick={() => {
                      onLogZEntries(inspectLayer, inspectEntries);
                      onClose();
                    }}
                    className="px-2.5 py-1.5 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white font-medium text-[11px] disabled:opacity-40"
                  >
                    Log to Command Line
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded bg-[#232b36] hover:bg-[#2d3847] text-[#cbd5e1] text-[11px]"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
