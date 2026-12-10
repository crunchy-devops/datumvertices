import type { User } from 'firebase/auth';
import type { Drawing } from '../cad/types';

export interface SavedDrawingItem {
  id: number;
  name: string;
  currentLayer: string;
  units: string;
  layerCount: number;
  pointCount: number;
  lineCount: number;
  entityCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaveDrawingResponse {
  drawing: SavedDrawingItem;
  layersSaved: number;
  pointsSaved: number;
  entitiesSaved: number;
}

async function authHeaders(user: User): Promise<Record<string, string>> {
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export async function listSavedDrawings(user: User): Promise<SavedDrawingItem[]> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/drawings', { headers });
  const data = (await res.json()) as { drawings?: SavedDrawingItem[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not load saved drawings.');
  }
  return data.drawings ?? [];
}

export async function saveDrawingToCloud(
  user: User,
  drawing: Drawing,
  drawingId?: number,
): Promise<SaveDrawingResponse> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/drawings', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...(drawingId !== undefined ? { drawingId } : {}),
      drawing,
    }),
  });
  const data = (await res.json()) as SaveDrawingResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not save drawing.');
  }
  return data;
}

export async function loadSavedDrawing(
  user: User,
  drawingId: number,
): Promise<{ id: number; drawing: Drawing }> {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/drawings/${drawingId}`, { headers });
  const data = (await res.json()) as { id?: number; drawing?: Drawing; error?: string };
  if (!res.ok || !data.drawing || typeof data.id !== 'number') {
    throw new Error(data.error || 'Could not open saved drawing.');
  }
  return { id: data.id, drawing: data.drawing };
}

export async function deleteSavedDrawing(user: User, drawingId: number): Promise<void> {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/drawings/${drawingId}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not delete drawing.');
  }
}

export interface SaveDelaunayResponse {
  savedCount: number;
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
  totalArea2d: number;
  totalArea3d: number;
  minZ: number | null;
  maxZ: number | null;
}

export interface SavedDelaunayMeshItem {
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
  triangleCount: number;
  totalArea2d: number;
  totalArea3d: number;
  minZ: number;
  maxZ: number;
  updatedAt: string;
}

export async function saveDelaunayToCloud(
  user: User,
  payload: {
    drawingId?: number | null;
    drawingName: string;
    sourceLayer: string;
    outputLayer: string;
    triangles: import('../cad/delaunay').DelaunayTriangle[];
  },
): Promise<SaveDelaunayResponse> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/delaunay', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as SaveDelaunayResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not save Delaunay triangles.');
  }
  return data;
}

export async function listSavedDelaunayMeshes(user: User): Promise<SavedDelaunayMeshItem[]> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/delaunay', { headers });
  const data = (await res.json()) as { meshes?: SavedDelaunayMeshItem[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not load saved Delaunay meshes.');
  }
  return data.meshes ?? [];
}

export interface SaveBreaklinesResponse {
  savedCount: number;
  totalSegments: number;
  totalLength2d: number;
  totalLength3d: number;
  minZ: number | null;
  maxZ: number | null;
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
}

export interface SavedBreaklineSetItem {
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
  breaklineCount: number;
  totalSegments: number;
  totalLength2d: number;
  totalLength3d: number;
  minZ: number;
  maxZ: number;
  updatedAt: string;
}

export async function saveBreaklinesToCloud(
  user: User,
  payload: {
    drawingId?: number | null;
    drawingName: string;
    sourceLayer: string;
    outputLayer: string;
    breaklines: import('../cad/delaunay').BreaklineFeature[];
  },
): Promise<SaveBreaklinesResponse> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/breaklines', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as SaveBreaklinesResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not save break lines.');
  }
  return data;
}

export async function listSavedBreaklines(user: User): Promise<SavedBreaklineSetItem[]> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/breaklines', { headers });
  const data = (await res.json()) as { breaklineSets?: SavedBreaklineSetItem[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not load saved break lines.');
  }
  return data.breaklineSets ?? [];
}
