import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { LogIn, Triangle, X } from 'lucide-react';
import {
  collectLayerXYZPoints,
  detectDelaunayCandidateLayers,
  type DelaunayOptions,
} from '../cad/delaunay';
import type { Drawing } from '../cad/types';

interface DelaunayModalProps {
  drawing: Drawing;
  user: User | null;
  onSignIn: () => Promise<void>;
  onGenerate: (options: DelaunayOptions, saveToCloud: boolean) => Promise<void>;
  onClose: () => void;
}

export const DelaunayModal: React.FC<DelaunayModalProps> = ({
  drawing,
  user,
  onSignIn,
  onGenerate,
  onClose,
}) => {
  const candidates = useMemo(() => detectDelaunayCandidateLayers(drawing), [drawing]);

  const defaultLayer = useMemo(() => {
    const tn = candidates.find((c) => c.layer === 'terrain naturel');
    if (tn) return tn.layer;
    const current = candidates.find((c) => c.layer === drawing.currentLayer);
    if (current) return current.layer;
    return candidates[0]?.layer ?? drawing.currentLayer;
  }, [candidates, drawing.currentLayer]);

  const [sourceLayer, setSourceLayer] = useState<string>(defaultLayer);
  const [outputLayer, setOutputLayer] = useState<string>(`TIN_${defaultLayer}`);
  const [outputEdited, setOutputEdited] = useState<boolean>(false);
  const [includeVertices, setIncludeVertices] = useState<boolean>(() => {
    const first = candidates.find((c) => c.layer === defaultLayer);
    return first ? first.pointCount < 3 : false;
  });
  const [includeBreaklines, setIncludeBreaklines] = useState<boolean>(() => {
    const first = candidates.find((c) => c.layer === defaultLayer);
    return first ? first.breaklineCount > 0 : false;
  });
  const [breaklineOutputLayer, setBreaklineOutputLayer] = useState<string>(`BL_${defaultLayer}`);
  const [breaklineEdited, setBreaklineEdited] = useState<boolean>(false);
  const [maxEdgeInput, setMaxEdgeInput] = useState<string>('');
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [saveToCloud, setSaveToCloud] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!outputEdited) {
      setOutputLayer(`TIN_${sourceLayer}`);
    }
    if (!breaklineEdited) {
      setBreaklineOutputLayer(`BL_${sourceLayer}`);
    }
  }, [sourceLayer, outputEdited, breaklineEdited]);

  const selectedSummary = useMemo(
    () => candidates.find((c) => c.layer === sourceLayer) ?? null,
    [candidates, sourceLayer],
  );

  const liveSelection = useMemo(
    () => collectLayerXYZPoints(drawing, sourceLayer, includeVertices || includeBreaklines),
    [drawing, sourceLayer, includeVertices, includeBreaklines],
  );

  const handleSelectSourceLayer = (nextLayer: string) => {
    setSourceLayer(nextLayer);
    const info = candidates.find((c) => c.layer === nextLayer);
    if (info && info.pointCount < 3) {
      setIncludeVertices(true);
    }
    if (info) {
      setIncludeBreaklines(info.breaklineCount > 0);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveSelection.points.length < 3) {
      setErrorMsg(
        'At least 3 unique X, Y, Z points with Z values are required to build Delaunay triangles.',
      );
      return;
    }

    const parsedEdge = maxEdgeInput.trim()
      ? Number.parseFloat(maxEdgeInput.trim().replace(',', '.'))
      : null;
    if (maxEdgeInput.trim() && (!Number.isFinite(parsedEdge) || (parsedEdge ?? 0) <= 0)) {
      setErrorMsg('Max edge length must be a positive number (or leave blank).');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      await onGenerate(
        {
          sourceLayer,
          outputLayer: outputLayer.trim() || `TIN_${sourceLayer}`,
          includeGeometryVertices: includeVertices,
          includeBreaklines,
          breaklineOutputLayer: breaklineOutputLayer.trim() || `BL_${sourceLayer}`,
          maxEdgeLength: parsedEdge,
          replaceExisting,
        },
        saveToCloud && user !== null,
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate Delaunay triangles.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#1b222b] border border-[#354354] rounded-md shadow-2xl overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 bg-[#151a21] border-b border-[#2b3440] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Triangle className="w-4 h-4 text-[#38bdf8]" />
            <h2 className="font-semibold text-[13px] text-white">
              Modelisation — Delaunay Triangulation (3D TIN)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[#9fb0c3] hover:text-white hover:bg-[#28313e]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-4 space-y-3 text-[12px]">
          <p className="text-[11px] text-[#9fb0c3] leading-relaxed">
            Generate 3D Delaunay triangles from X, Y, Z points on a layer with Z elevations
            available and save all triangle definitions (3D polygons, vertices, area, and slope).
          </p>

          {candidates.length === 0 ? (
            <div className="p-2.5 rounded bg-[#2a1f24] border border-[#6b2d3b] text-[#fca5a5] text-[11px]">
              No layers with at least 3 X, Y, Z points were found. Record Z values first using{' '}
              <span className="font-mono">ASSIGNZ</span>.
            </div>
          ) : (
            <div className="bg-[#151a21] border border-[#28323f] rounded p-2 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6f8096]">
                Layers with Z Values Available
              </div>
              {candidates.map((c) => (
                <button
                  type="button"
                  key={c.layer}
                  onClick={() => handleSelectSourceLayer(c.layer)}
                  className={`w-full flex items-center justify-between text-[11px] font-mono px-1.5 py-1 rounded text-left transition-colors ${
                    sourceLayer === c.layer
                      ? 'bg-[#0e5a72]/40 text-white border border-[#14a3c7]/60'
                      : 'text-[#cbd5e1] hover:bg-[#1e2631] border border-transparent'
                  }`}
                >
                  <span className="truncate">{c.layer}</span>
                  <span className="text-[#38bdf8] shrink-0 ml-2 text-[10px]">
                    {c.pointCount} pts{c.vertexCount > 0 ? ` + ${c.vertexCount}v` : ''}
                    {c.breaklineCount > 0 ? ` · ${c.breaklineCount} BL` : ''} (Z:{' '}
                    {c.minZ.toFixed(2)}..{c.maxZ.toFixed(2)})
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#9fb0c3]">Source Layer (XYZ Points)</span>
              <select
                value={sourceLayer}
                onChange={(e) => handleSelectSourceLayer(e.target.value)}
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 text-[12px] text-white outline-none focus:border-[#14a3c7]"
              >
                {candidates.length > 0
                  ? candidates.map((c) => (
                      <option key={c.layer} value={c.layer}>
                        {c.layer}
                      </option>
                    ))
                  : drawing.layers.map((l) => (
                      <option key={l.name} value={l.name}>
                        {l.name}
                      </option>
                    ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#9fb0c3]">Output Mesh Layer</span>
              <input
                type="text"
                value={outputLayer}
                onChange={(e) => {
                  setOutputEdited(true);
                  setOutputLayer(e.target.value);
                }}
                placeholder="TIN_terrain naturel"
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 font-mono text-[12px] text-white outline-none focus:border-[#14a3c7]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5 items-end">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#9fb0c3]">Max Edge Length (optional)</span>
              <input
                type="text"
                inputMode="decimal"
                value={maxEdgeInput}
                onChange={(e) => setMaxEdgeInput(e.target.value)}
                placeholder="No limit (full hull)"
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 font-mono text-[12px] text-white outline-none focus:border-[#14a3c7]"
              />
            </label>
            <div className="px-2.5 py-1.5 rounded bg-[#141920] border border-[#28323f] font-mono text-[11px] flex items-center justify-between">
              <span className="text-[#7d8fa4]">Input XYZ</span>
              <span className="text-[#86efac] font-semibold">
                {liveSelection.points.length} pts
              </span>
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={includeVertices}
                onChange={(e) => setIncludeVertices(e.target.checked)}
              />
              <span>
                Include 3D line / polyline vertices on this layer (
                {selectedSummary?.vertexCount ?? 0} available)
              </span>
            </label>

            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={includeBreaklines}
                onChange={(e) => setIncludeBreaklines(e.target.checked)}
              />
              <span>
                Enforce break lines from lines &amp; polylines on this layer (
                {selectedSummary?.breaklineCount ?? 0} available)
              </span>
            </label>

            {includeBreaklines && (
              <label className="flex items-center justify-between gap-2 pl-5">
                <span className="text-[11px] text-[#9fb0c3]">Break Lines Layer</span>
                <input
                  type="text"
                  value={breaklineOutputLayer}
                  onChange={(e) => {
                    setBreaklineEdited(true);
                    setBreaklineOutputLayer(e.target.value);
                  }}
                  className="w-56 bg-[#141920] border border-[#334050] rounded px-2 py-1 font-mono text-[11px] text-white outline-none focus:border-[#f59e0b]"
                />
              </label>
            )}

            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
              />
              <span>Replace existing triangles on output layer</span>
            </label>

            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={saveToCloud}
                onChange={(e) => setSaveToCloud(e.target.checked)}
              />
              <span>
                Save generated 3D triangles{includeBreaklines ? ' & break lines' : ''} to your
                account
              </span>
            </label>
          </div>

          {saveToCloud && !user && (
            <div className="p-2.5 rounded bg-[#151c24] border border-[#2a3b4d] flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#9fb0c3]">
                Sign in with Google to save the generated triangles to your account.
              </span>
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white font-medium shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign in
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded bg-[#2a1f24] border border-[#6b2d3b] text-[#fca5a5] text-[11px]">
              {errorMsg}
            </div>
          )}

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
              disabled={busy || liveSelection.points.length < 3}
              className="px-3.5 py-1.5 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white font-medium text-[11px] disabled:opacity-40 flex items-center gap-1.5"
            >
              <Triangle className="w-3.5 h-3.5" />
              {busy
                ? 'Building & Saving…'
                : saveToCloud && user
                  ? 'Create & Save Delaunay'
                  : 'Create Delaunay'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
