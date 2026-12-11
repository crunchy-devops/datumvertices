import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Check, Copy, Sparkles, X } from 'lucide-react';
import { detectTinLayers, type CutFillOptions, type CutFillResult } from '../cad/cutfill';
import { detectDelaunayCandidateLayers } from '../cad/delaunay';
import type { Drawing } from '../cad/types';

interface CutFillModalProps {
  drawing: Drawing;
  onAutoBuildMissingTins: (sourceLayers: string[]) => void;
  onCalculate: (options: CutFillOptions) => CutFillResult;
  onClose: () => void;
}

function pickDefaultTin(layers: Array<{ layer: string }>, kind: 'base' | 'design'): string {
  if (kind === 'base') {
    const tn = layers.find((t) => {
      const n = t.layer.toLowerCase();
      return n.includes('terrain') || n.includes('tn');
    });
    if (tn) return tn.layer;
    return layers[0]?.layer ?? '';
  }
  const proj = layers.find((t) => t.layer.toLowerCase().includes('projet'));
  if (proj) return proj.layer;
  return layers[1]?.layer ?? layers[0]?.layer ?? '';
}

export const CutFillModal: React.FC<CutFillModalProps> = ({
  drawing,
  onAutoBuildMissingTins,
  onCalculate,
  onClose,
}) => {
  const tinLayers = useMemo(() => detectTinLayers(drawing), [drawing]);
  const xyzCandidates = useMemo(() => detectDelaunayCandidateLayers(drawing), [drawing]);

  const missingRecommendedSources = useMemo(() => {
    const missing: string[] = [];
    const hasTnTin = tinLayers.some((t) => {
      const n = t.layer.toLowerCase();
      return n.includes('terrain') || n.includes('tn');
    });
    const hasProjTin = tinLayers.some((t) => t.layer.toLowerCase().includes('projet'));

    if (!hasTnTin) {
      const tnSrc = xyzCandidates.find((c) => c.layer.toLowerCase().includes('terrain'));
      if (tnSrc) missing.push(tnSrc.layer);
    }
    if (!hasProjTin) {
      const projSrc = xyzCandidates.find((c) => c.layer.toLowerCase() === 'projet');
      if (projSrc) missing.push(projSrc.layer);
    }
    return missing;
  }, [tinLayers, xyzCandidates]);

  const [baseTinLayer, setBaseTinLayer] = useState<string>(() => pickDefaultTin(tinLayers, 'base'));
  const [designTinLayer, setDesignTinLayer] = useState<string>(() =>
    pickDefaultTin(tinLayers, 'design'),
  );
  const [zeroLineLayer, setZeroLineLayer] = useState<string>('LINE_0_CUT_FILL');
  const [drawZones, setDrawZones] = useState<boolean>(true);
  const [cutZoneLayer, setCutZoneLayer] = useState<string>('CUT_ZONE');
  const [fillZoneLayer, setFillZoneLayer] = useState<string>('FILL_ZONE');
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<CutFillResult | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  // Sync defaults when new TIN layers are auto-generated
  useEffect(() => {
    if (tinLayers.length === 0) return;
    if (!baseTinLayer || !tinLayers.some((t) => t.layer === baseTinLayer)) {
      setBaseTinLayer(pickDefaultTin(tinLayers, 'base'));
    }
    if (
      !designTinLayer ||
      !tinLayers.some((t) => t.layer === designTinLayer) ||
      designTinLayer === baseTinLayer
    ) {
      const preferred = pickDefaultTin(tinLayers, 'design');
      if (preferred && preferred !== baseTinLayer) {
        setDesignTinLayer(preferred);
      } else {
        const other = tinLayers.find((t) => t.layer !== baseTinLayer);
        if (other) setDesignTinLayer(other.layer);
      }
    }
  }, [tinLayers, baseTinLayer, designTinLayer]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!baseTinLayer || !designTinLayer) {
      setErrorMsg('Select both an Existing Ground TIN layer and a Project TIN layer.');
      return;
    }
    if (baseTinLayer === designTinLayer) {
      setErrorMsg('Please select two different TIN layers to compare.');
      return;
    }
    setErrorMsg(null);
    try {
      const res = onCalculate({
        baseTinLayer,
        designTinLayer,
        zeroLineLayer: zeroLineLayer.trim() || 'LINE_0_CUT_FILL',
        drawZones,
        cutZoneLayer: cutZoneLayer.trim() || 'CUT_ZONE',
        fillZoneLayer: fillZoneLayer.trim() || 'FILL_ZONE',
        replaceExisting,
      });
      if (res.overlapCellCount === 0) {
        setErrorMsg(
          `No XY overlap was found between "${baseTinLayer}" and "${designTinLayer}".`,
        );
        return;
      }
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to compute Cut & Fill.');
    }
  };

  const handleCopyReport = async () => {
    if (!result) return;
    const text = [
      `Cut & Fill Report — ${drawing.name}`,
      `Base TIN (Terrain Naturel): ${result.baseTinLayer} (${result.baseTriangleCount} triangles)`,
      `Design TIN (Projet): ${result.designTinLayer} (${result.designTriangleCount} triangles)`,
      `Overlap Area: ${result.overlapArea2d.toFixed(2)} m²`,
      `Fill (Remblai, Projet > TN): ${result.fillVolume.toFixed(3)} m³ (Area: ${result.fillArea2d.toFixed(2)} m², Avg: ${result.avgFillHeight.toFixed(3)} m, Max: ${result.maxFillHeight.toFixed(3)} m)`,
      `Cut (Déblai, Projet < TN): ${result.cutVolume.toFixed(3)} m³ (Area: ${result.cutArea2d.toFixed(2)} m², Avg: ${result.avgCutDepth.toFixed(3)} m, Max: ${result.maxCutDepth.toFixed(3)} m)`,
      `Net Balance (Fill - Cut): ${result.netVolume >= 0 ? '+' : ''}${result.netVolume.toFixed(3)} m³`,
      `Line 0 (${result.zeroLineLayer}): ${result.zeroLines.length} polyline(s), 2D length = ${result.totalZeroLineLength2d.toFixed(2)} m, 3D length = ${result.totalZeroLineLength3d.toFixed(2)} m`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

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
            <ArrowUpDown className="w-4 h-4 text-[#facc15]" />
            <h2 className="font-semibold text-[13px] text-white">
              Modelisation — Cut &amp; Fill (Déblai / Remblai) &amp; Line 0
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

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-[12px]">
          <p className="text-[11px] text-[#9fb0c3] leading-relaxed">
            Compute exact prism Cut (Déblai) and Fill (Remblai) volumes between two 3D TIN layers
            and trace the exact 3D <span className="font-mono text-[#facc15]">Line 0</span>{' '}
            contour where <span className="font-mono text-white">Z_projet = Z_terrain</span>.
          </p>

          {missingRecommendedSources.length > 0 && (
            <div className="p-2.5 rounded bg-[#14202b] border border-[#23526e] flex items-center justify-between gap-3 text-[11px]">
              <div className="text-[#bae6fd]">
                Missing TIN mesh for{' '}
                <span className="font-mono font-semibold">
                  {missingRecommendedSources.map((s) => `TIN_${s}`).join(' & ')}
                </span>
                . Build constrained Delaunay TINs now?
              </div>
              <button
                type="button"
                onClick={() => {
                  onAutoBuildMissingTins(missingRecommendedSources);
                  setErrorMsg(null);
                  setResult(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white font-medium shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Build TINs
              </button>
            </div>
          )}

          {tinLayers.length > 0 && (
            <div className="bg-[#151a21] border border-[#28323f] rounded p-2 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6f8096]">
                Available 3D TIN Layers
              </div>
              {tinLayers.map((t) => (
                <div
                  key={t.layer}
                  className="flex items-center justify-between text-[11px] font-mono px-1.5 py-0.5 text-[#cbd5e1]"
                >
                  <span className="truncate">{t.layer}</span>
                  <span className="text-[#38bdf8] shrink-0 ml-2 text-[10px]">
                    {t.triangleCount} triangles (Z: {t.minZ.toFixed(2)}..{t.maxZ.toFixed(2)})
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#9fb0c3]">Base TIN (Terrain Naturel)</span>
              <select
                value={baseTinLayer}
                onChange={(e) => {
                  setBaseTinLayer(e.target.value);
                  setResult(null);
                }}
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 text-[12px] text-white outline-none focus:border-[#14a3c7]"
              >
                {tinLayers.length === 0 ? (
                  <option value="">No TIN layers found</option>
                ) : (
                  tinLayers.map((t) => (
                    <option key={t.layer} value={t.layer}>
                      {t.layer}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#9fb0c3]">Design TIN (Projet)</span>
              <select
                value={designTinLayer}
                onChange={(e) => {
                  setDesignTinLayer(e.target.value);
                  setResult(null);
                }}
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1.5 text-[12px] text-white outline-none focus:border-[#14a3c7]"
              >
                {tinLayers.length === 0 ? (
                  <option value="">No TIN layers found</option>
                ) : (
                  tinLayers.map((t) => (
                    <option key={t.layer} value={t.layer}>
                      {t.layer}
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#facc15]">Line 0 Layer</span>
              <input
                type="text"
                value={zeroLineLayer}
                onChange={(e) => setZeroLineLayer(e.target.value)}
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1 font-mono text-[11px] text-white outline-none focus:border-[#facc15]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#f87171]">Cut Layer (Déblai)</span>
              <input
                type="text"
                value={cutZoneLayer}
                disabled={!drawZones}
                onChange={(e) => setCutZoneLayer(e.target.value)}
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1 font-mono text-[11px] text-white outline-none focus:border-[#f87171] disabled:opacity-40"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#4ade80]">Fill Layer (Remblai)</span>
              <input
                type="text"
                value={fillZoneLayer}
                disabled={!drawZones}
                onChange={(e) => setFillZoneLayer(e.target.value)}
                className="bg-[#141920] border border-[#334050] rounded px-2 py-1 font-mono text-[11px] text-white outline-none focus:border-[#4ade80] disabled:opacity-40"
              />
            </label>
          </div>

          <div className="space-y-1.5 pt-0.5">
            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={drawZones}
                onChange={(e) => setDrawZones(e.target.checked)}
              />
              <span>Draw shaded Cut (red) &amp; Fill (green) zones on the canvas</span>
            </label>
            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
              />
              <span>Replace previous Cut/Fill and Line 0 entities on output layers</span>
            </label>
          </div>

          {result && (
            <div className="bg-[#12171e] border border-[#2c3a4b] rounded p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                  Cut &amp; Fill Results (Exact 3D Prism Overlay)
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyReport()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1f2937] hover:bg-[#2d3847] text-[10px] text-[#cbd5e1]"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-[#4ade80]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy Report
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 font-mono">
                <div className="p-2 rounded bg-[#27181c] border border-[#7f1d1d]/60">
                  <div className="text-[10px] text-[#fca5a5]">CUT (Déblai)</div>
                  <div className="text-[14px] font-bold text-[#f87171]">
                    {result.cutVolume.toFixed(2)} m³
                  </div>
                  <div className="text-[10px] text-[#cbd5e1]/80 mt-0.5">
                    {result.cutArea2d.toFixed(1)} m² · max {result.maxCutDepth.toFixed(2)} m
                  </div>
                </div>

                <div className="p-2 rounded bg-[#13261d] border border-[#14532d]/70">
                  <div className="text-[10px] text-[#86efac]">FILL (Remblai)</div>
                  <div className="text-[14px] font-bold text-[#4ade80]">
                    {result.fillVolume.toFixed(2)} m³
                  </div>
                  <div className="text-[10px] text-[#cbd5e1]/80 mt-0.5">
                    {result.fillArea2d.toFixed(1)} m² · max {result.maxFillHeight.toFixed(2)} m
                  </div>
                </div>

                <div className="p-2 rounded bg-[#18212c] border border-[#334155]">
                  <div className="text-[10px] text-[#94a3b8]">NET (Fill − Cut)</div>
                  <div
                    className={`text-[14px] font-bold ${
                      result.netVolume >= 0 ? 'text-[#38bdf8]' : 'text-[#fb923c]'
                    }`}
                  >
                    {result.netVolume >= 0 ? '+' : ''}
                    {result.netVolume.toFixed(2)} m³
                  </div>
                  <div className="text-[10px] text-[#cbd5e1]/80 mt-0.5">
                    Overlap {result.overlapArea2d.toFixed(1)} m²
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#252214] border border-[#854d0e]/70 font-mono text-[11px]">
                <span className="text-[#fde047] font-semibold">
                  LINE 0 ({result.zeroLineLayer})
                </span>
                <span className="text-[#fef08a]">
                  {result.zeroLines.length} polyline(s) · 2D {result.totalZeroLineLength2d.toFixed(2)}{' '}
                  m · 3D {result.totalZeroLineLength3d.toFixed(2)} m
                </span>
              </div>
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
              {result ? 'Done' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={tinLayers.length < 2 || !baseTinLayer || !designTinLayer}
              className="px-3.5 py-1.5 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white font-medium text-[11px] disabled:opacity-40 flex items-center gap-1.5"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              {result ? 'Recalculate Cut & Fill' : 'Calculate Cut & Fill + Line 0'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
