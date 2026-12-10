import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { GitBranch, LogIn, X } from 'lucide-react';
import {
  collectLayerBreaklines,
  detectDelaunayCandidateLayers,
  type BreaklineOptions,
} from '../cad/delaunay';
import type { Drawing } from '../cad/types';

interface BreaklinesModalProps {
  drawing: Drawing;
  user: User | null;
  onSignIn: () => Promise<void>;
  onGenerate: (
    options: BreaklineOptions,
    tinOptions: { outputLayer: string } | null,
    saveToCloud: boolean,
  ) => Promise<void>;
  onClose: () => void;
}

export const BreaklinesModal: React.FC<BreaklinesModalProps> = ({
  drawing,
  user,
  onSignIn,
  onGenerate,
  onClose,
}) => {
  const candidates = useMemo(() => detectDelaunayCandidateLayers(drawing), [drawing]);

  const defaultLayer = useMemo(() => {
    const withLines = candidates.filter((c) => c.breaklineCount > 0);
    const current = withLines.find((c) => c.layer === drawing.currentLayer);
    if (current) return current.layer;
    const tn = withLines.find((c) => c.layer === 'terrain naturel');
    if (tn) return tn.layer;
    const proj = withLines.find((c) => c.layer === 'projet');
    if (proj) return proj.layer;
    return withLines[0]?.layer ?? candidates[0]?.layer ?? drawing.currentLayer;
  }, [candidates, drawing.currentLayer]);

  const [sourceLayer, setSourceLayer] = useState<string>(defaultLayer);
  const [outputLayer, setOutputLayer] = useState<string>(`BL_${defaultLayer}`);
  const [outputEdited, setOutputEdited] = useState<boolean>(false);
  const [alsoBuildTin, setAlsoBuildTin] = useState<boolean>(true);
  const [tinOutputLayer, setTinOutputLayer] = useState<string>(`TIN_${defaultLayer}`);
  const [tinEdited, setTinEdited] = useState<boolean>(false);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [saveToCloud, setSaveToCloud] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!outputEdited) {
      setOutputLayer(`BL_${sourceLayer}`);
    }
    if (!tinEdited) {
      setTinOutputLayer(`TIN_${sourceLayer}`);
    }
  }, [sourceLayer, outputEdited, tinEdited]);

  const liveBreaklines = useMemo(
    () => collectLayerBreaklines(drawing, sourceLayer),
    [drawing, sourceLayer],
  );

  const lineCount = useMemo(
    () => liveBreaklines.breaklines.filter((b) => b.sourceType === 'line').length,
    [liveBreaklines.breaklines],
  );
  const polyCount = useMemo(
    () => liveBreaklines.breaklines.filter((b) => b.sourceType === 'lwpolyline').length,
    [liveBreaklines.breaklines],
  );
  const totalLength3d = useMemo(
    () => liveBreaklines.breaklines.reduce((acc, b) => acc + b.length3d, 0),
    [liveBreaklines.breaklines],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveBreaklines.breaklines.length === 0) {
      setErrorMsg(
        `No LINE or LWPOLYLINE entities were found on layer "${sourceLayer}" to create break lines.`,
      );
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      await onGenerate(
        {
          sourceLayer,
          outputLayer: outputLayer.trim() || `BL_${sourceLayer}`,
          replaceExisting,
        },
        alsoBuildTin
          ? { outputLayer: tinOutputLayer.trim() || `TIN_${sourceLayer}` }
          : null,
        saveToCloud && user !== null,
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create break lines.');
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
            <GitBranch className="w-4 h-4 text-[#f59e0b]" />
            <h2 className="font-semibold text-[13px] text-white">
              Modelisation — 3D Break Lines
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
            Extract 3D break lines from lines and polylines on a layer with XYZ points, constrain
            Delaunay surface edges along them, and save all break line definitions.
          </p>

          {candidates.length === 0 ? (
            <div className="p-2.5 rounded bg-[#2a1f24] border border-[#6b2d3b] text-[#fca5a5] text-[11px]">
              No layers with XYZ points were found. Record Z values first using{' '}
              <span className="font-mono">ASSIGNZ</span>.
            </div>
          ) : (
            <div className="bg-[#151a21] border border-[#28323f] rounded p-2 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6f8096]">
                Layers with XYZ Points &amp; Lines / Polylines
              </div>
              {candidates.map((c) => (
                <button
                  type="button"
                  key={c.layer}
                  onClick={() => setSourceLayer(c.layer)}
                  className={`w-full flex items-center justify-between text-[11px] font-mono px-1.5 py-1 rounded text-left transition-colors ${
                    sourceLayer === c.layer
                      ? 'bg-[#78350f]/45 text-white border border-[#f59e0b]/70'
                      : 'text-[#cbd5e1] hover:bg-[#1e2631] border border-transparent'
                  }`}
                >
                  <span className="truncate">{c.layer}</span>
                  <span className="shrink-0 ml-2 text-[10px]">
                    <span className="text-[#f59e0b]">{c.breaklineCount} lines</span>
                    <span className="text-[#6f8096]"> · </span>
                    <span className="text-[#38bdf8]">
                      Z {c.minZ.toFixed(2)}..{c.maxZ.toFixed(2)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#9fb0c3]">Source Layer (XYZ + Lines)</span>
              <select
                value={sourceLayer}
                onChange={(e) => setSourceLayer(e.target.value)}
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 text-[12px] text-white outline-none focus:border-[#f59e0b]"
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
              <span className="text-[11px] text-[#9fb0c3]">Break Lines Output Layer</span>
              <input
                type="text"
                value={outputLayer}
                onChange={(e) => {
                  setOutputEdited(true);
                  setOutputLayer(e.target.value);
                }}
                placeholder="BL_terrain naturel"
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 font-mono text-[12px] text-white outline-none focus:border-[#f59e0b]"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2 px-2.5 py-2 rounded bg-[#141920] border border-[#28323f] font-mono text-[11px]">
            <div>
              <div className="text-[10px] text-[#7d8fa4]">Break Lines</div>
              <div className="text-[#fbbf24] font-semibold">
                {liveBreaklines.breaklines.length} ({lineCount}L / {polyCount}PL)
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#7d8fa4]">3D Segments</div>
              <div className="text-[#cbd5e1] font-semibold">
                {liveBreaklines.segments.length}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#7d8fa4]">Total 3D Len</div>
              <div className="text-[#86efac] font-semibold">{totalLength3d.toFixed(2)}</div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={alsoBuildTin}
                onChange={(e) => setAlsoBuildTin(e.target.checked)}
              />
              <span>
                Also build constrained Delaunay 3D TIN model using these break lines
              </span>
            </label>

            {alsoBuildTin && (
              <label className="flex items-center justify-between gap-2 pl-5">
                <span className="text-[11px] text-[#9fb0c3]">TIN Mesh Output Layer</span>
                <input
                  type="text"
                  value={tinOutputLayer}
                  onChange={(e) => {
                    setTinEdited(true);
                    setTinOutputLayer(e.target.value);
                  }}
                  className="w-56 bg-[#141920] border border-[#334050] rounded px-2 py-1 font-mono text-[11px] text-white outline-none focus:border-[#14a3c7]"
                />
              </label>
            )}

            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
              />
              <span>Replace existing break lines on output layer</span>
            </label>

            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={saveToCloud}
                onChange={(e) => setSaveToCloud(e.target.checked)}
              />
              <span>
                Save break lines{alsoBuildTin ? ' and constrained triangles' : ''} to your account
              </span>
            </label>
          </div>

          {saveToCloud && !user && (
            <div className="p-2.5 rounded bg-[#151c24] border border-[#2a3b4d] flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#9fb0c3]">
                Sign in with Google to save the generated break lines to your account.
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
              disabled={busy || liveBreaklines.breaklines.length === 0}
              className="px-3.5 py-1.5 rounded bg-[#b45309] hover:bg-[#d97706] text-white font-medium text-[11px] disabled:opacity-40 flex items-center gap-1.5"
            >
              <GitBranch className="w-3.5 h-3.5" />
              {busy
                ? 'Creating & Saving…'
                : saveToCloud && user
                  ? 'Create & Save Break Lines'
                  : 'Create Break Lines'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
