import { indexColor } from './color.ts';
import type { Drawing, Entity, Layer, PolylineEntity, Vec3 } from './types.ts';

export interface DelaunayPointInput {
  x: number;
  y: number;
  z: number;
  sourceHandle?: string;
}

export interface BreaklineFeature {
  index: number;
  handle: string;
  sourceHandle: string;
  sourceType: 'line' | 'lwpolyline';
  sourceLayer: string;
  closed: boolean;
  vertices: Vec3[];
  segmentCount: number;
  length2d: number;
  length3d: number;
  zMin: number;
  zMax: number;
}

export interface BreaklineSegment3D {
  a: Vec3;
  b: Vec3;
}

export interface DelaunayTriangle {
  index: number;
  handle: string;
  p1: Vec3;
  p2: Vec3;
  p3: Vec3;
  area2d: number;
  area3d: number;
  slopePercent: number;
  zMin: number;
  zMax: number;
  zAvg: number;
  maxEdgeLength: number;
}

export interface LayerZPointsSummary {
  layer: string;
  pointCount: number;
  vertexCount: number;
  breaklineCount: number;
  totalUniquePoints: number;
  minZ: number;
  maxZ: number;
}

export interface BreaklineOptions {
  sourceLayer: string;
  outputLayer?: string;
  replaceExisting?: boolean;
}

export interface BreaklineBuildResult {
  drawing: Drawing;
  sourceLayer: string;
  outputLayer: string;
  breaklines: BreaklineFeature[];
  totalSegments: number;
  totalLength2d: number;
  totalLength3d: number;
  minZ: number | null;
  maxZ: number | null;
}

export interface DelaunayOptions {
  sourceLayer: string;
  outputLayer?: string;
  includeGeometryVertices?: boolean;
  includeBreaklines?: boolean;
  breaklineOutputLayer?: string;
  maxEdgeLength?: number | null;
  replaceExisting?: boolean;
}

export interface DelaunayBuildResult {
  drawing: Drawing;
  sourceLayer: string;
  outputLayer: string;
  breaklineOutputLayer: string | null;
  inputPointCount: number;
  breaklines: BreaklineFeature[];
  constrainedEdgeCount: number;
  enforcedEdgeCount: number;
  triangles: DelaunayTriangle[];
  totalArea2d: number;
  totalArea3d: number;
  minZ: number | null;
  maxZ: number | null;
}

function dedupeXYPoints(raw: DelaunayPointInput[], eps = 1e-5): DelaunayPointInput[] {
  const unique: DelaunayPointInput[] = [];
  const epsSq = eps * eps;
  for (const pt of raw) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Number.isFinite(pt.z)) continue;
    let duplicate = false;
    for (let i = 0; i < unique.length; i++) {
      const dx = unique[i].x - pt.x;
      const dy = unique[i].y - pt.y;
      if (dx * dx + dy * dy <= epsSq) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) {
      unique.push(pt);
    }
  }
  return unique;
}

function nearestZFromPoints(x: number, y: number, refPoints: DelaunayPointInput[]): number {
  if (refPoints.length === 0) return 0;
  let bestDistSq = Infinity;
  let bestZ = 0;
  for (const p of refPoints) {
    const dx = p.x - x;
    const dy = p.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestZ = p.z;
    }
  }
  return bestZ;
}

/**
 * Collect X, Y, Z points with available Z values from a selected layer.
 */
export function collectLayerXYZPoints(
  drawing: Drawing,
  layerName: string,
  includeGeometryVertices = false,
): { points: DelaunayPointInput[]; explicitPointCount: number; vertexPointCount: number } {
  const explicit: DelaunayPointInput[] = [];
  const vertices: DelaunayPointInput[] = [];

  for (const e of drawing.entities) {
    if (e.layer !== layerName) continue;

    if (e.type === 'point') {
      const hasZ =
        Math.abs(e.position.z) > 1e-9 ||
        e.zSourceLayer !== undefined ||
        e.zSourceText !== undefined;
      if (hasZ) {
        explicit.push({
          x: e.position.x,
          y: e.position.y,
          z: e.position.z,
          sourceHandle: e.handle,
        });
      }
    } else if (includeGeometryVertices) {
      if (e.type === 'line') {
        if (Math.abs(e.p1.z ?? 0) > 1e-9) {
          vertices.push({ x: e.p1.x, y: e.p1.y, z: e.p1.z ?? 0, sourceHandle: e.handle });
        }
        if (Math.abs(e.p2.z ?? 0) > 1e-9) {
          vertices.push({ x: e.p2.x, y: e.p2.y, z: e.p2.z ?? 0, sourceHandle: e.handle });
        }
      } else if (e.type === 'lwpolyline') {
        for (const v of e.vertices) {
          if (Math.abs(v.z ?? 0) > 1e-9) {
            vertices.push({ x: v.x, y: v.y, z: v.z ?? 0, sourceHandle: e.handle });
          }
        }
      } else if (e.type === 'arc') {
        const z = e.center.z ?? 0;
        if (Math.abs(z) > 1e-9) {
          vertices.push({
            x: e.center.x + Math.cos(e.startAngle) * e.radius,
            y: e.center.y + Math.sin(e.startAngle) * e.radius,
            z,
            sourceHandle: e.handle,
          });
          vertices.push({
            x: e.center.x + Math.cos(e.endAngle) * e.radius,
            y: e.center.y + Math.sin(e.endAngle) * e.radius,
            z,
            sourceHandle: e.handle,
          });
        }
      }
    }
  }

  const combined = includeGeometryVertices ? [...explicit, ...vertices] : explicit;
  const deduped = dedupeXYPoints(combined);

  return {
    points: deduped,
    explicitPointCount: dedupeXYPoints(explicit).length,
    vertexPointCount: dedupeXYPoints(vertices).length,
  };
}

/**
 * Extract 3D breaklines from all LINE and LWPOLYLINE entities on `layerName`.
 * Any vertex missing a Z value is assigned the Z of the nearest XYZ point on that layer.
 */
export function collectLayerBreaklines(
  drawing: Drawing,
  layerName: string,
): { breaklines: BreaklineFeature[]; segments: BreaklineSegment3D[] } {
  const { points: refPoints } = collectLayerXYZPoints(drawing, layerName, true);
  const breaklines: BreaklineFeature[] = [];
  const segments: BreaklineSegment3D[] = [];

  const resolveZ = (x: number, y: number, z?: number): number => {
    if (z !== undefined && Number.isFinite(z) && Math.abs(z) > 1e-9) return z;
    return nearestZFromPoints(x, y, refPoints);
  };

  let idx = 0;
  for (const e of drawing.entities) {
    if (e.layer !== layerName) continue;
    if (e.type !== 'line' && e.type !== 'lwpolyline') continue;

    let rawVerts: Vec3[] = [];
    let closed = false;

    if (e.type === 'line') {
      rawVerts = [
        { x: e.p1.x, y: e.p1.y, z: resolveZ(e.p1.x, e.p1.y, e.p1.z) },
        { x: e.p2.x, y: e.p2.y, z: resolveZ(e.p2.x, e.p2.y, e.p2.z) },
      ];
    } else {
      closed = Boolean(e.closed);
      rawVerts = e.vertices.map((v) => ({
        x: v.x,
        y: v.y,
        z: resolveZ(v.x, v.y, v.z),
      }));
    }

    // Remove consecutive duplicate XY vertices
    const verts: Vec3[] = [];
    for (const v of rawVerts) {
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) continue;
      const prev = verts[verts.length - 1];
      if (!prev || Math.hypot(prev.x - v.x, prev.y - v.y) > 1e-6) {
        verts.push(v);
      }
    }
    if (verts.length < 2) continue;

    let length2d = 0;
    let length3d = 0;
    let zMin = Infinity;
    let zMax = -Infinity;
    for (const v of verts) {
      if (v.z < zMin) zMin = v.z;
      if (v.z > zMax) zMax = v.z;
    }

    const segCount = closed && verts.length >= 3 ? verts.length : verts.length - 1;
    for (let s = 0; s < segCount; s++) {
      const a = verts[s];
      const b = verts[(s + 1) % verts.length];
      const d2 = Math.hypot(b.x - a.x, b.y - a.y);
      if (d2 <= 1e-6) continue;
      length2d += d2;
      length3d += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      segments.push({ a, b });
    }

    if (length2d <= 1e-6) continue;

    breaklines.push({
      index: idx++,
      handle: e.handle,
      sourceHandle: e.handle,
      sourceType: e.type,
      sourceLayer: layerName,
      closed,
      vertices: verts,
      segmentCount: segCount,
      length2d,
      length3d,
      zMin,
      zMax,
    });
  }

  return { breaklines, segments };
}

/**
 * Inspect all layers in the drawing and return those with available X, Y, Z points.
 */
export function detectDelaunayCandidateLayers(drawing: Drawing): LayerZPointsSummary[] {
  const summaries: LayerZPointsSummary[] = [];

  for (const layer of drawing.layers) {
    if (layer.name.startsWith('TIN_') || layer.name.startsWith('BL_')) continue;
    const { points, explicitPointCount, vertexPointCount } = collectLayerXYZPoints(
      drawing,
      layer.name,
      true,
    );
    if (points.length < 3) continue;

    const breaklineCount = drawing.entities.filter(
      (e) => e.layer === layer.name && (e.type === 'line' || e.type === 'lwpolyline'),
    ).length;

    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of points) {
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    summaries.push({
      layer: layer.name,
      pointCount: explicitPointCount,
      vertexCount: vertexPointCount,
      breaklineCount,
      totalUniquePoints: points.length,
      minZ,
      maxZ,
    });
  }

  return summaries.sort(
    (a, b) => b.pointCount - a.pointCount || b.totalUniquePoints - a.totalUniquePoints,
  );
}

/**
 * Extract LINE & LWPOLYLINE entities on `options.sourceLayer` and create 3D breakline
 * polylines on `outputLayer` (default: `BL_<sourceLayer>`).
 */
export function buildBreaklinesInDrawing(
  drawing: Drawing,
  options: BreaklineOptions,
): BreaklineBuildResult {
  const outputLayer = (options.outputLayer?.trim() || `BL_${options.sourceLayer}`).slice(0, 128);
  const { breaklines } = collectLayerBreaklines(drawing, options.sourceLayer);

  const hasOutputLayer = drawing.layers.some((l) => l.name === outputLayer);
  const nextLayers: Layer[] = hasOutputLayer
    ? drawing.layers.map((l) => (l.name === outputLayer ? { ...l, on: true, frozen: false } : l))
    : [
        ...drawing.layers,
        {
          name: outputLayer,
          color: indexColor(30),
          linetype: 'Continuous',
          lineweight: 35,
          on: true,
          frozen: false,
          locked: false,
        },
      ];

  const baseEntities: Entity[] = options.replaceExisting
    ? drawing.entities.filter((e) => e.layer !== outputLayer)
    : [...drawing.entities];

  let nextHandle = drawing.nextHandle;
  const createdBreaklines: BreaklineFeature[] = [];
  const newEntities: PolylineEntity[] = [];

  let totalSegments = 0;
  let totalLength2d = 0;
  let totalLength3d = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < breaklines.length; i++) {
    const bl = breaklines[i];
    const h = (nextHandle++).toString(16).toUpperCase();
    totalSegments += bl.segmentCount;
    totalLength2d += bl.length2d;
    totalLength3d += bl.length3d;
    if (bl.zMin < minZ) minZ = bl.zMin;
    if (bl.zMax > maxZ) maxZ = bl.zMax;

    createdBreaklines.push({
      ...bl,
      index: i,
      handle: h,
    });

    newEntities.push({
      id: `e_${h}_bl`,
      handle: h,
      layer: outputLayer,
      color: { kind: 'byLayer' },
      linetype: 'ByLayer',
      lineweight: -1,
      type: 'lwpolyline',
      vertices: bl.vertices.map((v) => ({ x: v.x, y: v.y, z: v.z })),
      closed: bl.closed,
    });
  }

  return {
    drawing: {
      ...drawing,
      layers: nextLayers,
      entities: [...baseEntities, ...newEntities],
      nextHandle,
      dirty: drawing.dirty || newEntities.length > 0,
    },
    sourceLayer: options.sourceLayer,
    outputLayer,
    breaklines: createdBreaklines,
    totalSegments,
    totalLength2d,
    totalLength3d,
    minZ: Number.isFinite(minZ) ? minZ : null,
    maxZ: Number.isFinite(maxZ) ? maxZ : null,
  };
}

interface InternalTri {
  a: number;
  b: number;
  c: number;
  cx: number;
  cy: number;
  r2: number;
}

function makeCircumcircleTri(
  pts: Array<{ x: number; y: number }>,
  i1: number,
  i2: number,
  i3: number,
): InternalTri | null {
  const p1 = pts[i1];
  const p2 = pts[i2];
  const p3 = pts[i3];

  const ax = p1.x;
  const ay = p1.y;
  const bx = p2.x;
  const by = p2.y;
  const cx = p3.x;
  const cy = p3.y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-12) return null;

  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;

  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const dx = ax - ux;
  const dy = ay - uy;

  // Store vertices in CCW order
  if (d > 0) {
    return { a: i1, b: i2, c: i3, cx: ux, cy: uy, r2: dx * dx + dy * dy };
  }
  return { a: i1, b: i3, c: i2, cx: ux, cy: uy, r2: dx * dx + dy * dy };
}

function orient2d(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsProperlyIntersect(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): boolean {
  const o1 = orient2d(a, b, c);
  const o2 = orient2d(a, b, d);
  const o3 = orient2d(c, d, a);
  const o4 = orient2d(c, d, b);
  const eps = 1e-9;
  return (
    ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
  );
}

function pointStrictlyInsideTriangle(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
): boolean {
  const o1 = orient2d(a, b, p);
  const o2 = orient2d(b, c, p);
  const o3 = orient2d(c, a, p);
  return o1 > 1e-10 && o2 > 1e-10 && o3 > 1e-10;
}

/**
 * Triangulate a simple CCW polygon (vertex indices into `local`) using ear clipping,
 * then apply local Delaunay edge flips inside the polygon cavity.
 */
function triangulateCavity(
  local: Array<{ x: number; y: number }>,
  polygon: number[],
): Array<[number, number, number]> {
  if (polygon.length < 3) return [];
  if (polygon.length === 3) {
    const [a, b, c] = polygon;
    return orient2d(local[a], local[b], local[c]) > 0 ? [[a, b, c]] : [[a, c, b]];
  }

  // Ensure polygon is CCW
  let signedArea = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p1 = local[polygon[i]];
    const p2 = local[polygon[(i + 1) % polygon.length]];
    signedArea += p1.x * p2.y - p2.x * p1.y;
  }
  const ring = signedArea >= 0 ? [...polygon] : [...polygon].reverse();
  const tris: Array<[number, number, number]> = [];

  let guard = ring.length * ring.length + 10;
  while (ring.length > 3 && guard-- > 0) {
    let earFound = false;
    for (let i = 0; i < ring.length; i++) {
      const prev = ring[(i - 1 + ring.length) % ring.length];
      const curr = ring[i];
      const next = ring[(i + 1) % ring.length];
      if (orient2d(local[prev], local[curr], local[next]) <= 1e-10) continue;

      let containsOther = false;
      for (let j = 0; j < ring.length; j++) {
        const cand = ring[j];
        if (cand === prev || cand === curr || cand === next) continue;
        if (pointStrictlyInsideTriangle(local[cand], local[prev], local[curr], local[next])) {
          containsOther = true;
          break;
        }
      }
      if (containsOther) continue;

      tris.push([prev, curr, next]);
      ring.splice(i, 1);
      earFound = true;
      break;
    }
    if (!earFound) break;
  }

  if (ring.length === 3) {
    const [a, b, c] = ring;
    if (orient2d(local[a], local[b], local[c]) > 1e-10) {
      tris.push([a, b, c]);
    }
  }

  return tris;
}

function edgeKey(u: number, v: number): string {
  return u < v ? `${u}_${v}` : `${v}_${u}`;
}

function triHasEdge(t: [number, number, number], u: number, v: number): boolean {
  return (
    (t[0] === u && t[1] === v) ||
    (t[1] === u && t[0] === v) ||
    (t[1] === u && t[2] === v) ||
    (t[2] === u && t[1] === v) ||
    (t[2] === u && t[0] === v) ||
    (t[0] === u && t[2] === v)
  );
}

/**
 * Enforce constrained breakline edge `(u, v)` into an existing triangulation by removing
 * all triangles crossed by `(u, v)` and retriangulating the upper & lower cavity polygons.
 */
function enforceConstraintEdge(
  local: Array<{ x: number; y: number }>,
  tris: Array<[number, number, number]>,
  u: number,
  v: number,
): { tris: Array<[number, number, number]>; enforced: boolean } {
  if (u === v) return { tris, enforced: true };
  if (tris.some((t) => triHasEdge(t, u, v))) {
    return { tris, enforced: true };
  }

  const pu = local[u];
  const pv = local[v];

  // Find all triangles that have an edge properly crossing (u, v)
  const intersectingIndices = new Set<number>();
  for (let i = 0; i < tris.length; i++) {
    const [a, b, c] = tris[i];
    const edges: Array<[number, number]> = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [e1, e2] of edges) {
      if (e1 === u || e1 === v || e2 === u || e2 === v) continue;
      if (segmentsProperlyIntersect(pu, pv, local[e1], local[e2])) {
        intersectingIndices.add(i);
        break;
      }
    }
  }

  if (intersectingIndices.size === 0) {
    return { tris, enforced: false };
  }

  // Collect directed boundary edges of the cavity (edges appearing once among intersecting triangles)
  const dirCount = new Map<string, { from: number; to: number; count: number }>();
  for (const idx of intersectingIndices) {
    const [a, b, c] = tris[idx];
    const edges: Array<[number, number]> = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [from, to] of edges) {
      const rev = `${to}_${from}`;
      const revEntry = dirCount.get(rev);
      if (revEntry && revEntry.count > 0) {
        revEntry.count -= 1;
      } else {
        const k = `${from}_${to}`;
        const cur = dirCount.get(k);
        if (cur) cur.count += 1;
        else dirCount.set(k, { from, to, count: 1 });
      }
    }
  }

  const nextMap = new Map<number, number>();
  for (const entry of dirCount.values()) {
    if (entry.count === 1) {
      nextMap.set(entry.from, entry.to);
    }
  }

  // Trace the closed CCW boundary loop of the cavity
  const boundary: number[] = [];
  let curr: number | undefined = u;
  const visited = new Set<number>();
  while (curr !== undefined && !visited.has(curr)) {
    visited.add(curr);
    boundary.push(curr);
    curr = nextMap.get(curr);
  }

  const uIdx = boundary.indexOf(u);
  const vIdx = boundary.indexOf(v);
  if (uIdx === -1 || vIdx === -1 || boundary.length < 4) {
    return { tris, enforced: false };
  }

  // Split cavity boundary along diagonal (u, v) into two simple polygons
  const poly1: number[] = [];
  for (let i = uIdx; ; i = (i + 1) % boundary.length) {
    poly1.push(boundary[i]);
    if (i === vIdx) break;
  }

  const poly2: number[] = [];
  for (let i = vIdx; ; i = (i + 1) % boundary.length) {
    poly2.push(boundary[i]);
    if (i === uIdx) break;
  }

  const newTris1 = triangulateCavity(local, poly1);
  const newTris2 = triangulateCavity(local, poly2);
  if (newTris1.length + newTris2.length === 0) {
    return { tris, enforced: false };
  }

  const remaining = tris.filter((_, idx) => !intersectingIndices.has(idx));
  const merged = [...remaining, ...newTris1, ...newTris2];
  return { tris: merged, enforced: merged.some((t) => triHasEdge(t, u, v)) };
}

/**
 * Split any breakline segments that cross each other at an interior XY intersection point
 * (interpolating Z along the breakline) so the constraint graph is planar before CDT.
 */
function splitCrossingBreaklines(segments: BreaklineSegment3D[]): BreaklineSegment3D[] {
  if (segments.length <= 1) return segments;
  const splits: Array<Array<{ t: number; pt: Vec3 }>> = segments.map(() => []);

  for (let i = 0; i < segments.length; i++) {
    const s1 = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const s2 = segments[j];
      if (!segmentsProperlyIntersect(s1.a, s1.b, s2.a, s2.b)) continue;

      const x1 = s1.a.x;
      const y1 = s1.a.y;
      const x2 = s1.b.x;
      const y2 = s1.b.y;
      const x3 = s2.a.x;
      const y3 = s2.a.y;
      const x4 = s2.b.x;
      const y4 = s2.b.y;

      const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
      if (Math.abs(denom) < 1e-12) continue;

      const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
      const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;

      if (t > 1e-5 && t < 1 - 1e-5 && u > 1e-5 && u < 1 - 1e-5) {
        const ix = x1 + t * (x2 - x1);
        const iy = y1 + t * (y2 - y1);
        const z1 = s1.a.z + t * (s1.b.z - s1.a.z);
        const z2 = s2.a.z + u * (s2.b.z - s2.a.z);
        const iz = (z1 + z2) * 0.5;
        const pt: Vec3 = { x: ix, y: iy, z: iz };
        splits[i].push({ t, pt });
        splits[j].push({ t: u, pt });
      }
    }
  }

  const out: BreaklineSegment3D[] = [];
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const cuts = splits[i].sort((a, b) => a.t - b.t);
    if (cuts.length === 0) {
      out.push(s);
      continue;
    }
    let prev = s.a;
    for (const c of cuts) {
      if (Math.hypot(c.pt.x - prev.x, c.pt.y - prev.y) > 1e-5) {
        out.push({ a: prev, b: c.pt });
        prev = c.pt;
      }
    }
    if (Math.hypot(s.b.x - prev.x, s.b.y - prev.y) > 1e-5) {
      out.push({ a: prev, b: s.b });
    }
  }

  return out;
}

/**
 * Split breakline segments whenever another vertex lies strictly on the segment interior (T-junction),
 * so that all collinear sub-edges are enforced cleanly in the Constrained Delaunay Triangulation.
 */
function splitSegmentsAtPoints(
  segments: BreaklineSegment3D[],
  allPts: DelaunayPointInput[],
  tol = 1e-3,
): BreaklineSegment3D[] {
  if (segments.length === 0 || allPts.length === 0) return segments;
  const out: BreaklineSegment3D[] = [];
  for (const s of segments) {
    const dx = s.b.x - s.a.x;
    const dy = s.b.y - s.a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-10) continue;
    const len = Math.sqrt(lenSq);

    const cuts: Array<{ t: number; pt: Vec3 }> = [];
    for (const p of allPts) {
      const px = p.x - s.a.x;
      const py = p.y - s.a.y;
      const t = (px * dx + py * dy) / lenSq;
      if (t <= 1e-4 || t >= 1 - 1e-4) continue;
      const crossDist = Math.abs(px * dy - py * dx) / len;
      if (crossDist <= tol) {
        cuts.push({ t, pt: { x: p.x, y: p.y, z: p.z } });
      }
    }

    if (cuts.length === 0) {
      out.push(s);
      continue;
    }

    cuts.sort((a, b) => a.t - b.t);
    let prev = s.a;
    for (const c of cuts) {
      if (Math.hypot(c.pt.x - prev.x, c.pt.y - prev.y) > 1e-5) {
        out.push({ a: prev, b: c.pt });
        prev = c.pt;
      }
    }
    if (Math.hypot(s.b.x - prev.x, s.b.y - prev.y) > 1e-5) {
      out.push({ a: prev, b: s.b });
    }
  }
  return out;
}

/**
 * Compute 2.5D/3D Constrained Delaunay Triangulation using Bowyer–Watson in centered
 * coordinates followed by breakline edge enforcement.
 */
export function computeDelaunayTriangulation(
  inputPoints: DelaunayPointInput[],
  maxEdgeLength?: number | null,
  breaklineSegments?: BreaklineSegment3D[],
): {
  triangles: Array<[Vec3, Vec3, Vec3]>;
  constrainedEdgeCount: number;
  enforcedEdgeCount: number;
} {
  const crossedFree =
    breaklineSegments && breaklineSegments.length > 0
      ? splitCrossingBreaklines(breaklineSegments)
      : [];

  // Merge input points with all breakline endpoints so every breakline vertex is in the TIN
  const mergedRaw: DelaunayPointInput[] = [...inputPoints];
  for (const seg of crossedFree) {
    mergedRaw.push({ x: seg.a.x, y: seg.a.y, z: seg.a.z });
    mergedRaw.push({ x: seg.b.x, y: seg.b.y, z: seg.b.z });
  }

  const pts = dedupeXYPoints(mergedRaw);
  const planarSegments = splitSegmentsAtPoints(crossedFree, pts);
  if (pts.length < 3) {
    return { triangles: [], constrainedEdgeCount: 0, enforcedEdgeCount: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;
  const span = Math.max(maxX - minX, maxY - minY, 1);

  const local: Array<{ x: number; y: number }> = pts.map((p) => ({
    x: p.x - midX,
    y: p.y - midY,
  }));

  const n = local.length;
  const superR = span * 20;
  local.push(
    { x: -superR, y: -superR },
    { x: superR * 2, y: -superR },
    { x: 0, y: superR * 2 },
  );

  const superTri = makeCircumcircleTri(local, n, n + 1, n + 2);
  if (!superTri) {
    return { triangles: [], constrainedEdgeCount: 0, enforcedEdgeCount: 0 };
  }

  let internalTris: InternalTri[] = [superTri];

  for (let i = 0; i < n; i++) {
    const p = local[i];
    const bad: InternalTri[] = [];
    const good: InternalTri[] = [];

    for (const tri of internalTris) {
      const dx = p.x - tri.cx;
      const dy = p.y - tri.cy;
      if (dx * dx + dy * dy <= tri.r2 * (1 + 1e-10)) {
        bad.push(tri);
      } else {
        good.push(tri);
      }
    }

    const edgeCount = new Map<string, { u: number; v: number; count: number }>();
    const addEdge = (u: number, v: number) => {
      const key = edgeKey(u, v);
      const existing = edgeCount.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        edgeCount.set(key, { u, v, count: 1 });
      }
    };

    for (const tri of bad) {
      addEdge(tri.a, tri.b);
      addEdge(tri.b, tri.c);
      addEdge(tri.c, tri.a);
    }

    for (const edge of edgeCount.values()) {
      if (edge.count === 1) {
        const nextTri = makeCircumcircleTri(local, edge.u, edge.v, i);
        if (nextTri) good.push(nextTri);
      }
    }

    internalTris = good;
  }

  // Strip super-triangle references into indexed CCW triangle list
  let indexedTris: Array<[number, number, number]> = [];
  for (const tri of internalTris) {
    if (tri.a >= n || tri.b >= n || tri.c >= n) continue;
    indexedTris.push([tri.a, tri.b, tri.c]);
  }

  // Resolve breakline endpoints to vertex indices and enforce each constrained edge
  const findVertexIndex = (v: Vec3): number => {
    let bestIdx = -1;
    let bestD2 = 1e-6;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i].x - v.x;
      const dy = pts[i].y - v.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const constrainedPairs = new Map<string, [number, number]>();
  for (const seg of planarSegments) {
    const u = findVertexIndex(seg.a);
    const v = findVertexIndex(seg.b);
    if (u >= 0 && v >= 0 && u !== v) {
      constrainedPairs.set(edgeKey(u, v), [u, v]);
    }
  }

  let enforcedEdgeCount = 0;
  for (const [u, v] of constrainedPairs.values()) {
    const res = enforceConstraintEdge(local, indexedTris, u, v);
    indexedTris = res.tris;
    if (res.enforced) enforcedEdgeCount += 1;
  }

  const result: Array<[Vec3, Vec3, Vec3]> = [];
  const edgeLimit =
    maxEdgeLength !== undefined && maxEdgeLength !== null && maxEdgeLength > 0
      ? maxEdgeLength
      : null;

  for (const [a, b, c] of indexedTris) {
    const p1: Vec3 = { x: pts[a].x, y: pts[a].y, z: pts[a].z };
    const p2: Vec3 = { x: pts[b].x, y: pts[b].y, z: pts[b].z };
    const p3: Vec3 = { x: pts[c].x, y: pts[c].y, z: pts[c].z };

    if (edgeLimit !== null) {
      const e1 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const e2 = Math.hypot(p3.x - p2.x, p3.y - p2.y);
      const e3 = Math.hypot(p1.x - p3.x, p1.y - p3.y);
      if (Math.max(e1, e2, e3) > edgeLimit) continue;
    }

    const area2 = Math.abs((p2.x - p1.x) * (p3.y - p1.y) - (p3.x - p1.x) * (p2.y - p1.y)) * 0.5;
    if (area2 < 1e-8) continue;

    result.push([p1, p2, p3]);
  }

  return {
    triangles: result,
    constrainedEdgeCount: constrainedPairs.size,
    enforcedEdgeCount,
  };
}

function triangleMetrics(p1: Vec3, p2: Vec3, p3: Vec3) {
  const ux = p2.x - p1.x;
  const uy = p2.y - p1.y;
  const uz = p2.z - p1.z;
  const vx = p3.x - p1.x;
  const vy = p3.y - p1.y;
  const vz = p3.z - p1.z;

  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;

  const area2d = Math.abs(nz) * 0.5;
  const area3d = Math.hypot(nx, ny, nz) * 0.5;
  const slopePercent = Math.abs(nz) > 1e-9 ? (Math.hypot(nx, ny) / Math.abs(nz)) * 100 : 0;

  const e1 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const e2 = Math.hypot(p3.x - p2.x, p3.y - p2.y);
  const e3 = Math.hypot(p1.x - p3.x, p1.y - p3.y);

  const zMin = Math.min(p1.z, p2.z, p3.z);
  const zMax = Math.max(p1.z, p2.z, p3.z);
  const zAvg = (p1.z + p2.z + p3.z) / 3;

  return {
    area2d,
    area3d,
    slopePercent,
    zMin,
    zMax,
    zAvg,
    maxEdgeLength: Math.max(e1, e2, e3),
  };
}

/**
 * Build a 3D Delaunay TIN mesh (optionally constrained by 3D breaklines extracted from
 * LINE & LWPOLYLINE entities on `options.sourceLayer`) and add the triangles (and breaklines)
 * to the drawing.
 */
export function buildDelaunayInDrawing(
  drawing: Drawing,
  options: DelaunayOptions,
): DelaunayBuildResult {
  const outputLayer = (options.outputLayer?.trim() || `TIN_${options.sourceLayer}`).slice(0, 128);
  let workingDrawing = drawing;
  let breaklines: BreaklineFeature[] = [];
  let breaklineSegments: BreaklineSegment3D[] = [];
  let breaklineOutputLayer: string | null = null;

  if (options.includeBreaklines) {
    const collected = collectLayerBreaklines(drawing, options.sourceLayer);
    breaklineSegments = collected.segments;
    if (collected.breaklines.length > 0) {
      const blRes = buildBreaklinesInDrawing(drawing, {
        sourceLayer: options.sourceLayer,
        outputLayer: options.breaklineOutputLayer || `BL_${options.sourceLayer}`,
        replaceExisting: options.replaceExisting,
      });
      workingDrawing = blRes.drawing;
      breaklines = blRes.breaklines;
      breaklineOutputLayer = blRes.outputLayer;
    }
  }

  const { points } = collectLayerXYZPoints(
    drawing,
    options.sourceLayer,
    Boolean(options.includeGeometryVertices) || Boolean(options.includeBreaklines),
  );

  const {
    triangles: rawTriangles,
    constrainedEdgeCount,
    enforcedEdgeCount,
  } = computeDelaunayTriangulation(points, options.maxEdgeLength, breaklineSegments);

  const hasOutputLayer = workingDrawing.layers.some((l) => l.name === outputLayer);
  const nextLayers: Layer[] = hasOutputLayer
    ? workingDrawing.layers.map((l) =>
        l.name === outputLayer ? { ...l, on: true, frozen: false } : l,
      )
    : [
        ...workingDrawing.layers,
        {
          name: outputLayer,
          color: indexColor(4),
          linetype: 'Continuous',
          lineweight: 18,
          on: true,
          frozen: false,
          locked: false,
        },
      ];

  const baseEntities: Entity[] = options.replaceExisting
    ? workingDrawing.entities.filter((e) => e.layer !== outputLayer)
    : [...workingDrawing.entities];

  let nextHandle = workingDrawing.nextHandle;
  const triangles: DelaunayTriangle[] = [];
  const newEntities: PolylineEntity[] = [];

  let totalArea2d = 0;
  let totalArea3d = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < rawTriangles.length; i++) {
    const [p1, p2, p3] = rawTriangles[i];
    const h = (nextHandle++).toString(16).toUpperCase();
    const metrics = triangleMetrics(p1, p2, p3);
    totalArea2d += metrics.area2d;
    totalArea3d += metrics.area3d;
    if (metrics.zMin < minZ) minZ = metrics.zMin;
    if (metrics.zMax > maxZ) maxZ = metrics.zMax;

    triangles.push({
      index: i,
      handle: h,
      p1,
      p2,
      p3,
      ...metrics,
    });

    newEntities.push({
      id: `e_${h}_tin`,
      handle: h,
      layer: outputLayer,
      color: { kind: 'byLayer' },
      linetype: 'ByLayer',
      lineweight: -1,
      type: 'lwpolyline',
      vertices: [
        { x: p1.x, y: p1.y, z: p1.z },
        { x: p2.x, y: p2.y, z: p2.z },
        { x: p3.x, y: p3.y, z: p3.z },
      ],
      closed: true,
    });
  }

  return {
    drawing: {
      ...workingDrawing,
      layers: nextLayers,
      entities: [...baseEntities, ...newEntities],
      nextHandle,
      dirty: workingDrawing.dirty || newEntities.length > 0,
    },
    sourceLayer: options.sourceLayer,
    outputLayer,
    breaklineOutputLayer,
    inputPointCount: points.length,
    breaklines,
    constrainedEdgeCount,
    enforcedEdgeCount,
    triangles,
    totalArea2d,
    totalArea3d,
    minZ: Number.isFinite(minZ) ? minZ : null,
    maxZ: Number.isFinite(maxZ) ? maxZ : null,
  };
}
