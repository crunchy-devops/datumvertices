import React, { useState } from 'react';
import { Check, Eye, EyeOff, Lock, Plus, Unlock } from 'lucide-react';
import { QUICK_ACI_COLORS, indexColor, resolveColorHex } from '../cad/color';
import type { Layer, LinetypeName } from '../cad/types';

interface LayersPanelProps {
  layers: Layer[];
  currentLayer: string;
  darkCanvas: boolean;
  onSetCurrentLayer: (name: string) => void;
  onUpdateLayer: (name: string, patch: Partial<Layer>) => void;
  onAddLayer: (name: string) => void;
}

const LINETYPES: Array<Exclude<LinetypeName, 'ByLayer'>> = [
  'Continuous',
  'CENTER',
  'HIDDEN',
  'DASHED',
  'DASHDOT',
];

export const LayersPanel: React.FC<LayersPanelProps> = ({
  layers,
  currentLayer,
  darkCanvas,
  onSetCurrentLayer,
  onUpdateLayer,
  onAddLayer,
}) => {
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [colorPickerLayer, setColorPickerLayer] = useState<string | null>(null);

  const submitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    onAddLayer(clean);
    setNewName('');
    setAdding(false);
  };

  return (
    <section className="flex flex-col border-b border-[#2b3440] min-h-0 flex-1">
      <div className="px-2.5 py-1.5 border-b border-[#2b3440] flex items-center justify-between bg-[#181e26]">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8c9aad]">
          Layers ({layers.length})
        </span>
        <button
          type="button"
          title="Add Layer"
          onClick={() => setAdding((v) => !v)}
          className="p-0.5 rounded text-[#9fb0c3] hover:text-white hover:bg-[#28313e]"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {adding && (
        <form
          onSubmit={submitNew}
          className="px-2 py-1.5 bg-[#1d242e] border-b border-[#2b3440] flex gap-1"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Layer name…"
            autoFocus
            className="flex-1 min-w-0 bg-[#141920] border border-[#334050] rounded px-1.5 py-0.5 text-[11px] text-white outline-none focus:border-[#14a3c7]"
          />
          <button
            type="submit"
            className="px-2 py-0.5 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white text-[11px]"
          >
            Add
          </button>
        </form>
      )}

      <div className="overflow-y-auto flex-1 divide-y divide-[#222a34]">
        {layers.map((layer) => {
          const isCurrent = layer.name === currentLayer;
          const swatch = resolveColorHex(layer.color, layer.color, darkCanvas);
          return (
            <div key={layer.name} className="relative">
              <div
                className={`px-2 py-1 flex items-center gap-1.5 text-[11px] transition-colors ${
                  isCurrent ? 'bg-[#1f3240] text-white' : 'text-[#c2ccd8] hover:bg-[#222a34]'
                }`}
              >
                <button
                  type="button"
                  title="Set as Current Layer"
                  onClick={() => onSetCurrentLayer(layer.name)}
                  className="w-4 h-4 flex items-center justify-center shrink-0"
                >
                  {isCurrent ? (
                    <Check className="w-3.5 h-3.5 text-[#38bdf8]" />
                  ) : (
                    <span className="w-2 h-2 rounded-full border border-[#4a5768]" />
                  )}
                </button>

                <button
                  type="button"
                  title={layer.on ? 'Turn Layer Off' : 'Turn Layer On'}
                  onClick={() => onUpdateLayer(layer.name, { on: !layer.on })}
                  className={`p-0.5 rounded shrink-0 ${
                    layer.on ? 'text-[#cbd5e1] hover:text-white' : 'text-[#526072]'
                  }`}
                >
                  {layer.on ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>

                <button
                  type="button"
                  title={layer.locked ? 'Unlock Layer' : 'Lock Layer'}
                  onClick={() => onUpdateLayer(layer.name, { locked: !layer.locked })}
                  className={`p-0.5 rounded shrink-0 ${
                    layer.locked ? 'text-[#f59e0b]' : 'text-[#5a687a] hover:text-[#cbd5e1]'
                  }`}
                >
                  {layer.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>

                <button
                  type="button"
                  title="Change Layer Color"
                  onClick={() =>
                    setColorPickerLayer(colorPickerLayer === layer.name ? null : layer.name)
                  }
                  className="w-3.5 h-3.5 rounded-sm border border-[#4b596b] shrink-0"
                  style={{ backgroundColor: swatch }}
                />

                <button
                  type="button"
                  onClick={() => onSetCurrentLayer(layer.name)}
                  className="flex-1 text-left truncate font-medium"
                >
                  {layer.name}
                </button>

                <select
                  value={layer.linetype}
                  aria-label={`Linetype for ${layer.name}`}
                  onChange={(e) =>
                    onUpdateLayer(layer.name, {
                      linetype: e.target.value as Exclude<LinetypeName, 'ByLayer'>,
                    })
                  }
                  className="bg-[#161b22] border border-[#2d3745] rounded px-1 py-0.5 text-[10px] text-[#9fb0c3] outline-none"
                >
                  {LINETYPES.map((lt) => (
                    <option key={lt} value={lt}>
                      {lt}
                    </option>
                  ))}
                </select>
              </div>

              {colorPickerLayer === layer.name && (
                <div className="px-2 py-1.5 bg-[#151a21] border-t border-[#2b3440] flex flex-wrap gap-1">
                  {QUICK_ACI_COLORS.map((c) => (
                    <button
                      key={c.index}
                      type="button"
                      title={c.label}
                      onClick={() => {
                        onUpdateLayer(layer.name, { color: indexColor(c.index) });
                        setColorPickerLayer(null);
                      }}
                      className="w-4 h-4 rounded-sm border border-[#4b596b] hover:scale-110 transition-transform"
                      style={{
                        backgroundColor: resolveColorHex(
                          indexColor(c.index),
                          indexColor(c.index),
                          darkCanvas,
                        ),
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
