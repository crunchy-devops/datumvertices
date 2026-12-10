import React from 'react';
import { BY_LAYER, QUICK_ACI_COLORS, colorName, indexColor } from '../cad/color';
import { dist } from '../cad/geom';
import type { CadColor } from '../cad/color';
import type { Entity, Layer, LinetypeName } from '../cad/types';

interface PropertiesPanelProps {
  selectedEntities: Entity[];
  layers: Layer[];
  onPatchSelected: (patchFn: (e: Entity) => Entity) => void;
}

const LINETYPES: LinetypeName[] = [
  'ByLayer',
  'Continuous',
  'CENTER',
  'HIDDEN',
  'DASHED',
  'DASHDOT',
];

function NumInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-[11px]">
      <span className="text-[#8e9eb2]">{label}</span>
      <input
        type="number"
        step="any"
        value={Number(value.toFixed(4))}
        onChange={(e) => {
          const n = Number.parseFloat(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        className="w-24 bg-[#141920] border border-[#2f3a48] rounded px-1.5 py-0.5 text-right font-mono text-[#e2e8f0] outline-none focus:border-[#14a3c7]"
      />
    </label>
  );
}

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  selectedEntities,
  layers,
  onPatchSelected,
}) => {
  const single = selectedEntities.length === 1 ? selectedEntities[0] : null;

  const currentColorKey = (c: CadColor) => {
    if (c.kind === 'byLayer') return 'bylayer';
    if (c.kind === 'index') return `aci:${c.value}`;
    return 'custom';
  };

  return (
    <section className="flex flex-col min-h-0 flex-1">
      <div className="px-2.5 py-1.5 border-b border-[#2b3440] bg-[#181e26] flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8c9aad]">
          Properties
        </span>
        <span className="text-[10px] text-[#7a8b9e] font-mono">
          {selectedEntities.length === 0
            ? 'No selection'
            : single
              ? `${single.type.toUpperCase()} #${single.handle}`
              : `${selectedEntities.length} objects`}
        </span>
      </div>

      <div className="p-2.5 overflow-y-auto flex-1 space-y-2.5">
        {selectedEntities.length === 0 ? (
          <div className="text-[11px] text-[#7e8fa3] leading-relaxed">
            Click an object or drag a selection box on the canvas to inspect and edit its CAD properties.
          </div>
        ) : (
          <>
            {/* General Properties */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6f8096]">
                General
              </div>

              <label className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#8e9eb2]">Layer</span>
                <select
                  value={single ? single.layer : ''}
                  onChange={(e) => {
                    const layer = e.target.value;
                    if (layer) onPatchSelected((ent) => ({ ...ent, layer }));
                  }}
                  className="w-32 bg-[#141920] border border-[#2f3a48] rounded px-1.5 py-0.5 text-[#e2e8f0] outline-none"
                >
                  {!single && <option value="">*VARIES*</option>}
                  {layers.map((l) => (
                    <option key={l.name} value={l.name}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#8e9eb2]">Color</span>
                <select
                  value={single ? currentColorKey(single.color) : ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'bylayer') {
                      onPatchSelected((ent) => ({ ...ent, color: BY_LAYER }));
                    } else if (val.startsWith('aci:')) {
                      const idx = Number.parseInt(val.slice(4), 10);
                      onPatchSelected((ent) => ({ ...ent, color: indexColor(idx) }));
                    }
                  }}
                  className="w-32 bg-[#141920] border border-[#2f3a48] rounded px-1.5 py-0.5 text-[#e2e8f0] outline-none"
                >
                  {!single && <option value="">*VARIES*</option>}
                  <option value="bylayer">ByLayer</option>
                  {QUICK_ACI_COLORS.map((c) => (
                    <option key={c.index} value={`aci:${c.index}`}>
                      {c.label}
                    </option>
                  ))}
                  {single && currentColorKey(single.color) === 'custom' && (
                    <option value="custom">{colorName(single.color)}</option>
                  )}
                </select>
              </label>

              <label className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#8e9eb2]">Linetype</span>
                <select
                  value={single ? single.linetype : ''}
                  onChange={(e) => {
                    const lt = e.target.value as LinetypeName;
                    if (lt) onPatchSelected((ent) => ({ ...ent, linetype: lt }));
                  }}
                  className="w-32 bg-[#141920] border border-[#2f3a48] rounded px-1.5 py-0.5 text-[#e2e8f0] outline-none"
                >
                  {!single && <option value="">*VARIES*</option>}
                  {LINETYPES.map((lt) => (
                    <option key={lt} value={lt}>
                      {lt}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Geometry Properties (for single selection) */}
            {single && (
              <div className="space-y-1.5 pt-2 border-t border-[#262f3b]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6f8096]">
                  Geometry
                </div>

                {single.type === 'point' && (
                  <>
                    <NumInput
                      label="Position X"
                      value={single.position.x}
                      onChange={(x) =>
                        onPatchSelected((e) =>
                          e.type === 'point' ? { ...e, position: { ...e.position, x } } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Position Y"
                      value={single.position.y}
                      onChange={(y) =>
                        onPatchSelected((e) =>
                          e.type === 'point' ? { ...e, position: { ...e.position, y } } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Elevation Z"
                      value={single.position.z}
                      onChange={(z) =>
                        onPatchSelected((e) =>
                          e.type === 'point' ? { ...e, position: { ...e.position, z } } : e,
                        )
                      }
                    />
                    {single.zSourceLayer && (
                      <div className="mt-1.5 p-2 rounded bg-[#141c24] border border-[#244236] space-y-0.5 text-[10px]">
                        <div className="text-[#86efac] font-semibold">Z Recorded from Text Layer</div>
                        <div className="flex justify-between text-[#9fb0c3]">
                          <span>Source Layer</span>
                          <span className="font-mono text-white">{single.zSourceLayer}</span>
                        </div>
                        {single.zSourceText && (
                          <div className="flex justify-between text-[#9fb0c3]">
                            <span>Text Value</span>
                            <span className="font-mono text-[#7dd3fc]">{single.zSourceText}</span>
                          </div>
                        )}
                        {single.zSourceDistance !== undefined && (
                          <div className="flex justify-between text-[#9fb0c3]">
                            <span>Match Dist</span>
                            <span className="font-mono">{single.zSourceDistance.toFixed(3)}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                {single.type === 'line' && (
                  <>
                    <NumInput
                      label="Start X"
                      value={single.p1.x}
                      onChange={(x) =>
                        onPatchSelected((e) => (e.type === 'line' ? { ...e, p1: { ...e.p1, x } } : e))
                      }
                    />
                    <NumInput
                      label="Start Y"
                      value={single.p1.y}
                      onChange={(y) =>
                        onPatchSelected((e) => (e.type === 'line' ? { ...e, p1: { ...e.p1, y } } : e))
                      }
                    />
                    <NumInput
                      label="Start Z"
                      value={single.p1.z ?? 0}
                      onChange={(z) =>
                        onPatchSelected((e) => (e.type === 'line' ? { ...e, p1: { ...e.p1, z } } : e))
                      }
                    />
                    <NumInput
                      label="End X"
                      value={single.p2.x}
                      onChange={(x) =>
                        onPatchSelected((e) => (e.type === 'line' ? { ...e, p2: { ...e.p2, x } } : e))
                      }
                    />
                    <NumInput
                      label="End Y"
                      value={single.p2.y}
                      onChange={(y) =>
                        onPatchSelected((e) => (e.type === 'line' ? { ...e, p2: { ...e.p2, y } } : e))
                      }
                    />
                    <NumInput
                      label="End Z"
                      value={single.p2.z ?? 0}
                      onChange={(z) =>
                        onPatchSelected((e) => (e.type === 'line' ? { ...e, p2: { ...e.p2, z } } : e))
                      }
                    />
                    <div className="flex justify-between text-[11px] pt-1 text-[#93a4b8]">
                      <span>Length</span>
                      <span className="font-mono text-[#38bdf8]">
                        {dist(single.p1, single.p2).toFixed(4)}
                      </span>
                    </div>
                  </>
                )}

                {single.type === 'circle' && (
                  <>
                    <NumInput
                      label="Center X"
                      value={single.center.x}
                      onChange={(x) =>
                        onPatchSelected((e) =>
                          e.type === 'circle' ? { ...e, center: { ...e.center, x } } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Center Y"
                      value={single.center.y}
                      onChange={(y) =>
                        onPatchSelected((e) =>
                          e.type === 'circle' ? { ...e, center: { ...e.center, y } } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Center Z"
                      value={single.center.z ?? 0}
                      onChange={(z) =>
                        onPatchSelected((e) =>
                          e.type === 'circle' ? { ...e, center: { ...e.center, z } } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Radius"
                      value={single.radius}
                      onChange={(r) =>
                        onPatchSelected((e) =>
                          e.type === 'circle' ? { ...e, radius: Math.max(1e-4, r) } : e,
                        )
                      }
                    />
                    <div className="flex justify-between text-[11px] text-[#93a4b8]">
                      <span>Diameter</span>
                      <span className="font-mono">{(single.radius * 2).toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-[#93a4b8]">
                      <span>Area</span>
                      <span className="font-mono">
                        {(Math.PI * single.radius * single.radius).toFixed(4)}
                      </span>
                    </div>
                  </>
                )}

                {single.type === 'arc' && (
                  <>
                    <NumInput
                      label="Center X"
                      value={single.center.x}
                      onChange={(x) =>
                        onPatchSelected((e) =>
                          e.type === 'arc' ? { ...e, center: { ...e.center, x } } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Center Y"
                      value={single.center.y}
                      onChange={(y) =>
                        onPatchSelected((e) =>
                          e.type === 'arc' ? { ...e, center: { ...e.center, y } } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Center Z"
                      value={single.center.z ?? 0}
                      onChange={(z) =>
                        onPatchSelected((e) =>
                          e.type === 'arc' ? { ...e, center: { ...e.center, z } } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Radius"
                      value={single.radius}
                      onChange={(r) =>
                        onPatchSelected((e) =>
                          e.type === 'arc' ? { ...e, radius: Math.max(1e-4, r) } : e,
                        )
                      }
                    />
                  </>
                )}

                {single.type === 'lwpolyline' && (
                  <>
                    <div className="flex justify-between text-[11px] text-[#93a4b8]">
                      <span>Vertices</span>
                      <span className="font-mono">{single.vertices.length}</span>
                    </div>
                    <label className="flex items-center justify-between text-[11px]">
                      <span className="text-[#8e9eb2]">Closed</span>
                      <input
                        type="checkbox"
                        checked={single.closed}
                        onChange={(ev) =>
                          onPatchSelected((e) =>
                            e.type === 'lwpolyline' ? { ...e, closed: ev.target.checked } : e,
                          )
                        }
                      />
                    </label>
                    <div className="pt-1 space-y-1 max-h-44 overflow-y-auto pr-0.5">
                      <div className="text-[10px] text-[#6f8096] uppercase tracking-wider">
                        Vertex Coordinates (X, Y, Z)
                      </div>
                      {single.vertices.map((v, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-1 text-[10px] font-mono bg-[#141920] border border-[#26303d] rounded px-1.5 py-0.5"
                        >
                          <span className="text-[#7c8ea4] truncate">
                            #{idx + 1} {v.x.toFixed(2)},{v.y.toFixed(2)}
                          </span>
                          <label className="flex items-center gap-1 shrink-0">
                            <span className="text-[#38bdf8]">Z</span>
                            <input
                              type="number"
                              step="any"
                              value={Number((v.z ?? 0).toFixed(3))}
                              onChange={(ev) => {
                                const z = Number.parseFloat(ev.target.value);
                                if (!Number.isFinite(z)) return;
                                onPatchSelected((e) =>
                                  e.type === 'lwpolyline'
                                    ? {
                                        ...e,
                                        vertices: e.vertices.map((vert, vi) =>
                                          vi === idx ? { ...vert, z } : vert,
                                        ),
                                      }
                                    : e,
                                );
                              }}
                              className="w-16 bg-[#0e1217] border border-[#2f3a48] rounded px-1 py-0.5 text-right text-[#e2e8f0] outline-none focus:border-[#14a3c7]"
                            />
                          </label>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {single.type === 'ellipse' && (
                  <>
                    <NumInput
                      label="Major R"
                      value={single.rx}
                      onChange={(rx) =>
                        onPatchSelected((e) =>
                          e.type === 'ellipse' ? { ...e, rx: Math.max(1e-4, rx) } : e,
                        )
                      }
                    />
                    <NumInput
                      label="Minor R"
                      value={single.ry}
                      onChange={(ry) =>
                        onPatchSelected((e) =>
                          e.type === 'ellipse' ? { ...e, ry: Math.max(1e-4, ry) } : e,
                        )
                      }
                    />
                  </>
                )}

                {single.type === 'text' && (
                  <>
                    <label className="flex flex-col gap-1 text-[11px]">
                      <span className="text-[#8e9eb2]">Contents</span>
                      <input
                        type="text"
                        value={single.value}
                        onChange={(ev) =>
                          onPatchSelected((e) =>
                            e.type === 'text' ? { ...e, value: ev.target.value } : e,
                          )
                        }
                        className="bg-[#141920] border border-[#2f3a48] rounded px-1.5 py-1 text-[#e2e8f0] outline-none focus:border-[#14a3c7]"
                      />
                    </label>
                    <NumInput
                      label="Height"
                      value={single.height}
                      onChange={(h) =>
                        onPatchSelected((e) =>
                          e.type === 'text' ? { ...e, height: Math.max(0.02, h) } : e,
                        )
                      }
                    />
                  </>
                )}

                {single.type === 'mtext' && (
                  <>
                    <label className="flex flex-col gap-1 text-[11px]">
                      <span className="text-[#8e9eb2]">MText</span>
                      <textarea
                        rows={3}
                        value={single.contents}
                        onChange={(ev) =>
                          onPatchSelected((e) =>
                            e.type === 'mtext' ? { ...e, contents: ev.target.value } : e,
                          )
                        }
                        className="bg-[#141920] border border-[#2f3a48] rounded px-1.5 py-1 text-[11px] font-mono text-[#e2e8f0] outline-none focus:border-[#14a3c7]"
                      />
                    </label>
                    <NumInput
                      label="Height"
                      value={single.height}
                      onChange={(h) =>
                        onPatchSelected((e) =>
                          e.type === 'mtext' ? { ...e, height: Math.max(0.02, h) } : e,
                        )
                      }
                    />
                  </>
                )}

                {single.type === 'hatch' && (
                  <label className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#8e9eb2]">Pattern</span>
                    <select
                      value={single.pattern}
                      onChange={(ev) =>
                        onPatchSelected((e) =>
                          e.type === 'hatch'
                            ? {
                                ...e,
                                pattern: ev.target.value as 'ANSI31' | 'ANSI37' | 'SOLID',
                              }
                            : e,
                        )
                      }
                      className="w-32 bg-[#141920] border border-[#2f3a48] rounded px-1.5 py-0.5 text-[#e2e8f0] outline-none"
                    >
                      <option value="ANSI31">ANSI31</option>
                      <option value="ANSI37">ANSI37</option>
                      <option value="SOLID">SOLID</option>
                    </select>
                  </label>
                )}

                {single.type === 'dimension' && (
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="text-[#8e9eb2]">Text Override (&lt;&gt; = value)</span>
                    <input
                      type="text"
                      value={single.textOverride}
                      placeholder="Auto"
                      onChange={(ev) =>
                        onPatchSelected((e) =>
                          e.type === 'dimension'
                            ? { ...e, textOverride: ev.target.value }
                            : e,
                        )
                      }
                      className="bg-[#141920] border border-[#2f3a48] rounded px-1.5 py-1 text-[#e2e8f0] outline-none focus:border-[#14a3c7]"
                    />
                  </label>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
