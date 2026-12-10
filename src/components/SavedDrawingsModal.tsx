import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { FolderOpen, LogIn, Save, Trash2, X } from 'lucide-react';
import type { Drawing } from '../cad/types';
import {
  deleteSavedDrawing,
  listSavedDrawings,
  loadSavedDrawing,
  saveDrawingToCloud,
  type SavedDrawingItem,
} from '../lib/drawingsApi';

interface SavedDrawingsModalProps {
  user: User | null;
  drawing: Drawing;
  activeSavedId: number | null;
  onSignIn: () => Promise<void>;
  onSaved: (savedId: number, name: string, summary: string) => void;
  onLoaded: (savedId: number, drawing: Drawing) => void;
  onDeleted: (deletedId: number) => void;
  onClose: () => void;
}

export const SavedDrawingsModal: React.FC<SavedDrawingsModalProps> = ({
  user,
  drawing,
  activeSavedId,
  onSignIn,
  onSaved,
  onLoaded,
  onDeleted,
  onClose,
}) => {
  const [drawings, setDrawings] = useState<SavedDrawingItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveName, setSaveName] = useState(drawing.name);
  const [overwriteActive, setOverwriteActive] = useState<boolean>(activeSavedId !== null);

  const pointCount = drawing.entities.filter((e) => e.type === 'point').length;
  const lineLikeCount = drawing.entities.filter(
    (e) =>
      e.type === 'line' ||
      e.type === 'lwpolyline' ||
      e.type === 'arc' ||
      e.type === 'circle' ||
      e.type === 'ellipse',
  ).length;

  const refreshList = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    setErrorMsg(null);
    try {
      const items = await listSavedDrawings(user);
      setDrawings(items);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load saved drawings.');
    } finally {
      setLoadingList(false);
    }
  }, [user]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const trimmed = saveName.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a drawing name.');
      return;
    }
    setBusyAction('save');
    setErrorMsg(null);
    try {
      const payload: Drawing = { ...drawing, name: trimmed };
      const targetId = overwriteActive && activeSavedId !== null ? activeSavedId : undefined;
      const res = await saveDrawingToCloud(user, payload, targetId);
      onSaved(
        res.drawing.id,
        res.drawing.name,
        `Saved "${res.drawing.name}" (${res.layersSaved} layers, ${res.pointsSaved} 3D XYZ points, ${res.entitiesSaved} geometry entities with line types).`,
      );
      await refreshList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save drawing.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpen = async (id: number) => {
    if (!user) return;
    setBusyAction(`open:${id}`);
    setErrorMsg(null);
    try {
      const loaded = await loadSavedDrawing(user, id);
      onLoaded(loaded.id, loaded.drawing);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open drawing.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async (id: number) => {
    if (!user) return;
    setBusyAction(`del:${id}`);
    setErrorMsg(null);
    try {
      await deleteSavedDrawing(user, id);
      onDeleted(id);
      setDrawings((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete drawing.');
    } finally {
      setBusyAction(null);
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
            <Save className="w-4 h-4 text-[#38bdf8]" />
            <h2 className="font-semibold text-[13px] text-white">Saved Drawings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[#9fb0c3] hover:text-white hover:bg-[#28313e]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-[12px]">
          {!user ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-[#cbd5e1] text-[12px] max-w-md mx-auto leading-relaxed">
                Sign in with your Google account to save and reload all layers, 3D XYZ points, and
                line types across sessions.
              </p>
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white font-medium text-[12px]"
              >
                <LogIn className="w-4 h-4" />
                Sign in with Google
              </button>
            </div>
          ) : (
            <>
              <form
                onSubmit={handleSave}
                className="p-3 rounded bg-[#151a21] border border-[#28323f] space-y-2.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#8c9aad] font-semibold uppercase tracking-wider text-[10px]">
                    Save Current Drawing
                  </span>
                  <span className="font-mono text-[#7d8fa4] text-[10px]">
                    {drawing.layers.length} layers · {pointCount} XYZ pts · {lineLikeCount} lines/curves
                  </span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    placeholder="Drawing name"
                    className="flex-1 bg-[#141920] border border-[#334050] rounded px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-[#14a3c7]"
                  />
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="px-3.5 py-1.5 rounded bg-[#0e7490] hover:bg-[#14a3c7] text-white font-medium text-[11px] flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {busyAction === 'save' ? 'Saving…' : 'Save Layers & XYZ'}
                  </button>
                </div>

                {activeSavedId !== null && (
                  <label className="flex items-center gap-2 text-[11px] text-[#9fb0c3] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overwriteActive}
                      onChange={(e) => setOverwriteActive(e.target.checked)}
                    />
                    <span>Update currently opened saved drawing (uncheck to save as new copy)</span>
                  </label>
                )}
              </form>

              {errorMsg && (
                <div className="p-2.5 rounded bg-[#2a1f24] border border-[#6b2d3b] text-[#fca5a5] text-[11px]">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6f8096]">
                    Your Saved Drawings ({drawings.length})
                  </span>
                  <span className="text-[10px] text-[#7d8fa4] truncate max-w-[220px]">
                    {user.email}
                  </span>
                </div>

                {loadingList ? (
                  <div className="p-4 text-center text-[11px] text-[#7d8fa4] bg-[#141920] rounded border border-[#28323f]">
                    Loading saved drawings…
                  </div>
                ) : drawings.length === 0 ? (
                  <div className="p-4 text-center text-[11px] text-[#7d8fa4] bg-[#141920] rounded border border-[#28323f]">
                    No saved drawings yet. Click &ldquo;Save Layers &amp; XYZ&rdquo; above to store
                    your current drawing.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-[#222b36] rounded border border-[#2b3440] bg-[#141920]">
                    {drawings.map((item) => (
                      <div
                        key={item.id}
                        className={`px-3 py-2 flex items-center justify-between gap-2 ${
                          item.id === activeSavedId ? 'bg-[#172633]' : 'hover:bg-[#1a222d]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[12px] text-white font-medium truncate">
                            {item.name}
                          </div>
                          <div className="text-[10px] font-mono text-[#7d8fa4]">
                            {item.layerCount} layers · {item.pointCount} XYZ pts · {item.lineCount}{' '}
                            lines · {new Date(item.updatedAt).toLocaleString()}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleOpen(item.id)}
                            className="px-2.5 py-1 rounded bg-[#232b36] hover:bg-[#0e7490] text-[#e2e8f0] hover:text-white text-[11px] flex items-center gap-1 disabled:opacity-40"
                          >
                            <FolderOpen className="w-3 h-3" />
                            Open
                          </button>
                          <button
                            type="button"
                            title="Delete saved drawing"
                            disabled={busyAction !== null}
                            onClick={() => void handleDelete(item.id)}
                            className="p-1.5 rounded text-[#8fa1b5] hover:text-[#fca5a5] hover:bg-[#2a1f24] disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
