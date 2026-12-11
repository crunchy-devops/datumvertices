import { BY_LAYER, indexColor } from './color.ts';
import type { Drawing, Entity, HatchEntity, Layer, PolylineEntity, Vec2, Vec3 } from './types.ts';

export interface TinLayerSummary {
  layer: string;
  triangleCount: number;
  minZ: number;
  maxZ: number;
}

export interface ZeroLineChain {
  index: number;
  handle: string;
  vertices: Vec3[];
  length2d: number;
  length3d: number;
  zMin: number;
  zMax: number;
  closed: boolean;
}

export interface CutFillOptions {
  /** Existing ground TIN layer (e.g. TIN_terrain naturel) */
  baseTinLayer: string;
  /** Proposed / project TIN layer (e.g. TIN_projet) */
  designTinLayer: string;
  /** Output layer for Line 0 (zero cut/fill contour) */
  zeroLineLayer?: string;
  /** Output layer for shaded Cut zones (Delta Z < 0) */
  cutZoneLayer?: string;
  /** Output layer for shaded Fill zones (Delta Z > 0) */
  fillZoneLayer?: string;
  /** Whether to draw shaded Cut & Fill zone hatches */
  drawZones?: boolean;
  /** Replace previous entities on the output layers */
  replaceExisting?: boolean;
}

export interface CutFillResult {
  drawing: Drawing;
  baseTinLayer: string;
  designTinLayer: string;
  zeroLineLayer: string;
  cutZoneLayer: string | null;
  fillZoneLayer: string | null;
  baseTriangleCount: number;
  designTriangleCount: number;
  overlapCellCount: number;
  /** Excavation volume where design < base (always >= 0) */
  cutVolume: number;
  /** Embankment volume where design > base (always >= 0) */
  fillVolume: number;
  /** Net balance = fillVolume - cutVolume (+ means net fill needed, - means net cut excess) */
  netVolume: number;
  cutArea2d: number;
  fillArea2d: number;
  zeroArea2d: number;
  overlapArea2d: number;
  maxCutDepth: number;
  maxFillHeight: number;
  avgCutDepth: number;
  avgFillHeight: number;
  zeroSegmentCount: number;
  zeroLines: ZeroLineChain[];
  totalZeroLineLength2d: number;
  totalZeroLineLength3d: number;
}

interface TinTrianglePlane {
  p1: Vec3;
  p2: Vec3;
  p3: Vec3;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Plane z(x, y) = p1.z + gx * (x - p1.x) + gy * (y - p1.y) */
  gx: number;
  gy: number;
}

interface PolyPointDiff {
  x: number;
  y: number;
  zBase: number;
  zDesign: number;
  diff: number; // zDesign - zBase (>0 fill, <0 cut)
}

interface ZeroSegment3D {
  a: Vec3;
  b: Vec3;
}

function orient2d(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function buildTrianglePlane(raw1: Vec3, raw2: Vec3, raw3: Vec3): TinTrianglePlane | null {
  let p1 = raw1;
  let p2 = raw2;
  let p3 = raw3;
  let area2 = orient2d(p1, p2, p3);
  if (Math.abs(area2) < 1e-10) return null;
  if (area2 < 0) {
    const tmp = p2;
    p2 = p3;
    p3 = tmp;
    area2 = -area2;
  }

  const dx2 = p2.x - p1.x;
  const dy2 = p2.y - p1.y;
  const dz2 = p2.z - p1.z;
  const dx3 = p3.x - p1.x;
  const dy3 = p3.y - p1.y;
  const dz3 = p3.z - p1.z;

  // Solve dx2 * gx + dy2 * gy = dz2 and dx3 * gx + dy3 * gy = dz3
  const det = dx2 * dy3 - dy2 * dx3;
  if (Math.abs(det) < 1e-12) return null;

  const gx = (dz2 * dy3 - dy2 * dz3) / det;
  const gy = (dx2 * dz3 - dz2 * dx3) / det;

  return {
    p1,
    p2,
    p3,
    minX: Math.min(p1.x, p2.x, p3.x),
    maxX: Math.max(p1.x, p2.x, p3.x),
    minY: Math.min(p1.y, p2.y, p3.y),
    maxY: Math.max(p1.y, p2.y, p3.y),
    gx,
    gy,
  };
}

function evalPlaneZ(tri: TinTrianglePlane, x: number, y: number): number {
  return tri.p1.z + tri.gx * (x - tri.p1.x) + tri.gy * (y - tri.p1.y);
}

/**
 * Extract 3D triangles (closed 3-vertex polylines) from a TIN layer.
 */
export function extractTinTrianglesFromLayer(
  drawing: Drawing,
  layerName: string,
): TinTrianglePlane[] {
  const out: TinTrianglePlane[] = [];
  for (const e of drawing.entities) {
    if (e.layer !== layerName || e.type !== 'lwpolyline') continue;
    if (!e.closed && e.vertices.length < 3) continue;
    let verts = e.vertices;
    if (
      verts.length === 4 &&
      Math.hypot(verts[0].x - verts[3].x, verts[0].y - verts[3].y) <= 1e-6
    ) {
      verts = verts.slice(0, 3);
    }
    if (verts.length !== 3) continue;

    const p1: Vec3 = { x: verts[0].x, y: verts[0].y, z: verts[0].z ?? 0 };
    const p2: Vec3 = { x: verts[1].x, y: verts[1].y, z: verts[1].z ?? 0 };
    const p3: Vec3 = { x: verts[2].x, y: verts[2].y, z: verts[2].z ?? 0 };
    const plane = buildTrianglePlane(p1, p2, p3);
    if (plane) out.push(plane);
  }
  return out;
}

/**
 * Detect all layers containing 3D TIN triangles (closed 3-vertex polylines).
 */
export function detectTinLayers(drawing: Drawing): TinLayerSummary[] {
  const map = new Map<string, { count: number; minZ: number; maxZ: number }>();

  for (const e of drawing.entities) {
    if (e.type !== 'lwpolyline') continue;
    let verts = e.vertices;
    if (
      verts.length === 4 &&
      Math.hypot(verts[0].x - verts[3].x, verts[0].y - verts[3].y) <= 1e-6
    ) {
      verts = verts.slice(0, 3);
    }
    if (verts.length !== 3 || !e.closed) continue;

    const z1 = verts[0].z ?? 0;
    const z2 = verts[1].z ?? 0;
    const z3 = verts[2].z ?? 0;
    const entry = map.get(e.layer) ?? { count: 0, minZ: Infinity, maxZ: -Infinity };
    entry.count += 1;
    entry.minZ = Math.min(entry.minZ, z1, z2, z3);
    entry.maxZ = Math.max(entry.maxZ, z1, z2, z3);
    map.set(e.layer, entry);
  }

  return Array.from(map.entries())
    .filter(([, v]) => v.count > 0)
    .map(([layer, v]) => ({
      layer,
      triangleCount: v.count,
      minZ: v.minZ,
      maxZ: v.maxZ,
    }))
    .sort((a, b) => b.triangleCount - a.triangleCount);
}

function dedupeRing2d(pts: Vec2[], eps = 1e-7): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > eps) {
      out.push(p);
    }
  }
  if (out.length >= 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= eps) {
    out.pop();
  }
  return out;
}

/**
 * Exact 2D Sutherland–Hodgman clipping of CCW convex polygon `subject` against CCW triangle `clipTri`.
 */
function clipPolygonByTriangle(subject: Vec2[], clipTri: TinTrianglePlane): Vec2[] {
  const ox = clipTri.p1.x;
  const oy = clipTri.p1.y;
  const clipEdges: Array<[Vec2, Vec2]> = [
    [
      { x: clipTri.p1.x - ox, y: clipTri.p1.y - oy },
      { x: clipTri.p2.x - ox, y: clipTri.p2.y - oy },
    ],
    [
      { x: clipTri.p2.x - ox, y: clipTri.p2.y - oy },
      { x: clipTri.p3.x - ox, y: clipTri.p3.y - oy },
    ],
    [
      { x: clipTri.p3.x - ox, y: clipTri.p3.y - oy },
      { x: clipTri.p1.x - ox, y: clipTri.p1.y - oy },
    ],
  ];

  let poly: Vec2[] = subject.map((p) => ({ x: p.x - ox, y: p.y - oy }));
  const eps = -1e-10;

  for (const [e1, e2] of clipEdges) {
    if (poly.length < 3) return [];
    const next: Vec2[] = [];
    const n = poly.length;

    for (let i = 0; i < n; i++) {
      const curr = poly[i];
      const prev = poly[(i + n - 1) % n];
      const currIn = orient2d(e1, e2, curr) >= eps;
      const prevIn = orient2d(e1, e2, prev) >= eps;

      if (currIn !== prevIn) {
        const s1 = orient2d(e1, e2, prev);
        const s2 = orient2d(e1, e2, curr);
        const denom = s1 - s2;
        if (Math.abs(denom) > 1e-14) {
          const t = Math.max(0, Math.min(1, s1 / denom));
          next.push({
            x: prev.x + t * (curr.x - prev.x),
            y: prev.y + t * (curr.y - prev.y),
          });
        }
      }
      if (currIn) {
        next.push(curr);
      }
    }
    poly = dedupeRing2d(next, 1e-7);
  }

  if (poly.length < 3) return [];
  return poly.map((p) => ({ x: p.x + ox, y: p.y + oy }));
}

function polygonArea2d(pts: Array<{ x: number; y: number }>): number {
  if (pts.length < 3) return 0;
  const ox = pts[0].x;
  const oy = pts[0].y;
  let sum = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    sum +=
      (pts[i].x - ox) * (pts[i + 1].y - oy) -
      (pts[i].y - oy) * (pts[i + 1].x - ox);
  }
  return Math.abs(sum) * 0.5;
}

/**
 * Exact truncated prism volume and 2D area of a convex polygon with linear height `|diff|` at vertices.
 */
function convexPrismVolumeAndArea(pts: PolyPointDiff[]): { area2d: number; volume: number } {
  if (pts.length < 3) return { area2d: 0, volume: 0 };
  const p0 = pts[0];
  let totalArea = 0;
  let totalVol = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const triArea =
      Math.abs(
        (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x),
      ) * 0.5;
    if (triArea <= 1e-12) continue;
    const avgHeight = (Math.abs(p0.diff) + Math.abs(p1.diff) + Math.abs(p2.diff)) / 3;
    totalArea += triArea;
    totalVol += triArea * avgHeight;
  }
  return { area2d: totalArea, volume: totalVol };
}

function dedupeDiffRing(pts: PolyPointDiff[], eps = 1e-6): PolyPointDiff[] {
  const out: PolyPointDiff[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > eps) {
      out.push(p);
    }
  }
  if (
    out.length >= 2 &&
    Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= eps
  ) {
    out.pop();
  }
  return out;
}

/**
 * Split a convex overlap polygon with linear `diff = zDesign - zBase` along `diff = 0`
 * into its exact Fill sub-polygon (`diff >= 0`), Cut sub-polygon (`diff <= 0`), and
 * exact 3D Zero-Line segment (`diff = 0`).
 */
function splitPolygonAtZeroDiff(poly: PolyPointDiff[]): {
  fillPoly: PolyPointDiff[];
  cutPoly: PolyPointDiff[];
  zeroSegment: ZeroSegment3D | null;
} {
  const eps = 1e-6;
  const n = poly.length;

  let hasPos = false;
  let hasNeg = false;
  for (const p of poly) {
    if (p.diff > eps) hasPos = true;
    else if (p.diff < -eps) hasNeg = true;
  }

  if (hasPos && !hasNeg) {
    return { fillPoly: poly, cutPoly: [], zeroSegment: null };
  }
  if (hasNeg && !hasPos) {
    return { fillPoly: [], cutPoly: poly, zeroSegment: null };
  }
  if (!hasPos && !hasNeg) {
    // Coplanar zero-difference patch
    return { fillPoly: [], cutPoly: [], zeroSegment: null };
  }

  const fillRaw: PolyPointDiff[] = [];
  const cutRaw: PolyPointDiff[] = [];
  const zeroPts: Vec3[] = [];

  const pushZeroPt = (pt: Vec3) => {
    if (!zeroPts.some((z) => Math.hypot(z.x - pt.x, z.y - pt.y) <= 1e-5)) {
      zeroPts.push(pt);
    }
  };

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];

    if (a.diff >= -eps) fillRaw.push(a);
    if (a.diff <= eps) cutRaw.push(a);
    if (Math.abs(a.diff) <= eps) {
      pushZeroPt({ x: a.x, y: a.y, z: (a.zBase + a.zDesign) * 0.5 });
    }

    // Strict sign crossing along edge (a, b)
    if ((a.diff > eps && b.diff < -eps) || (a.diff < -eps && b.diff > eps)) {
      const t = a.diff / (a.diff - b.diff);
      const x = a.x + t * (b.x - a.x);
      const y = a.y + t * (b.y - a.y);
      const zBase = a.zBase + t * (b.zBase - a.zBase);
      const zDesign = a.zDesign + t * (b.zDesign - a.zDesign);
      const zMid = (zBase + zDesign) * 0.5;
      const root: PolyPointDiff = { x, y, zBase: zMid, zDesign: zMid, diff: 0 };
      fillRaw.push(root);
      cutRaw.push(root);
      pushZeroPt({ x, y, z: zMid });
    }
  }

  const fillPoly = dedupeDiffRing(fillRaw);
  const cutPoly = dedupeDiffRing(cutRaw);
  const zeroSegment =
    zeroPts.length >= 2 && Math.hypot(zeroPts[0].x - zeroPts[1].x, zeroPts[0].y - zeroPts[1].y) > 1e-5
      ? { a: zeroPts[0], b: zeroPts[1] }
      : null;

  return { fillPoly, cutPoly, zeroSegment };
}

/**
 * Stitch individual 3D zero-line segments into continuous 3D polylines.
 */
function stitchZeroLineSegments(segments: ZeroSegment3D[]): Array<{ vertices: Vec3[]; closed: boolean }> {
  if (segments.length === 0) return [];

  // Deduplicate identical undirected segments
  const ptKey = (p: Vec3) => `${Math.round(p.x * 1e4)}_${Math.round(p.y * 1e4)}`;
  const uniqueSegs: ZeroSegment3D[] = [];
  const seenSeg = new Set<string>();

  for (const s of segments) {
    if (Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) <= 1e-5) continue;
    const ka = ptKey(s.a);
    const kb = ptKey(s.b);
    if (ka === kb) continue;
    const ek = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    if (seenSeg.has(ek)) continue;
    seenSeg.add(ek);
    uniqueSegs.push(s);
  }

  // Build adjacency map from quantized XY endpoint to segment indices
  const adj = new Map<string, number[]>();
  const addAdj = (k: string, idx: number) => {
    const list = adj.get(k);
    if (list) list.push(idx);
    else adj.set(k, [idx]);
  };
  uniqueSegs.forEach((s, idx) => {
    addAdj(ptKey(s.a), idx);
    addAdj(ptKey(s.b), idx);
  });

  const used = new Array<boolean>(uniqueSegs.length).fill(false);
  const chains: Array<{ vertices: Vec3[]; closed: boolean }> = [];

  const extendFromEnd = (chain: Vec3[], atStart: boolean) => {
    while (true) {
      const tip = atStart ? chain[0] : chain[chain.length - 1];
      const tipKey = ptKey(tip);
      const candidates = adj.get(tipKey) ?? [];
      let nextIdx = -1;
      for (const idx of candidates) {
        if (!used[idx]) {
          nextIdx = idx;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = true;
      const seg = uniqueSegs[nextIdx];
      const other = ptKey(seg.a) === tipKey ? seg.b : seg.a;
      if (atStart) chain.unshift(other);
      else chain.push(other);
    }
  };

  for (let i = 0; i < uniqueSegs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const chain: Vec3[] = [uniqueSegs[i].a, uniqueSegs[i].b];
    extendFromEnd(chain, false);
    extendFromEnd(chain, true);

    let closed = false;
    if (
      chain.length >= 4 &&
      Math.hypot(
        chain[0].x - chain[chain.length - 1].x,
        chain[0].y - chain[chain.length - 1].y,
      ) <= 1e-3
    ) {
      chain.pop();
      closed = true;
    }

    chains.push({ vertices: chain, closed });
  }

  return chains;
}

function ensureLayer(
  layers: Layer[],
  name: string,
  colorIndex: number,
  lineweight: number,
): Layer[] {
  if (layers.some((l) => l.name === name)) {
    return layers.map((l) => (l.name === name ? { ...l, on: true, frozen: false } : l));
  }
  return [
    ...layers,
    {
      name,
      color: indexColor(colorIndex),
      linetype: 'Continuous',
      lineweight,
      on: true,
      frozen: false,
      locked: false,
    },
  ];
}

/**
 * Compute exact Cut (Déblai) & Fill (Remblai) volumes and Line 0 (zero-difference contour)
 * between two 3D TIN layers, and add Line 0 + optional Cut/Fill zone layers to the drawing.
 */
export function buildCutFillInDrawing(
  drawing: Drawing,
  options: CutFillOptions,
): CutFillResult {
  const baseTris = extractTinTrianglesFromLayer(drawing, options.baseTinLayer);
  const designTris = extractTinTrianglesFromLayer(drawing, options.designTinLayer);

  const zeroLineLayer = (options.zeroLineLayer ?? 'LINE_0_CUT_FILL').trim() || 'LINE_0_CUT_FILL';
  const drawZones = options.drawZones !== false;
  const cutZoneLayer = drawZones
    ? (options.cutZoneLayer ?? 'CUT_ZONE').trim() || 'CUT_ZONE'
    : null;
  const fillZoneLayer = drawZones
    ? (options.fillZoneLayer ?? 'FILL_ZONE').trim() || 'FILL_ZONE'
    : null;
  const replaceExisting = options.replaceExisting !== false;

  let cutVolume = 0;
  let fillVolume = 0;
  let cutArea2d = 0;
  let fillArea2d = 0;
  let zeroArea2d = 0;
  let overlapArea2d = 0;
  let maxCutDepth = 0;
  let maxFillHeight = 0;
  let overlapCellCount = 0;

  const zeroSegments: ZeroSegment3D[] = [];
  const cutPolygons: PolyPointDiff[][] = [];
  const fillPolygons: PolyPointDiff[][] = [];

  for (const tBase of baseTris) {
    for (const tDesign of designTris) {
      // Fast 2D AABB reject
      if (
        tBase.maxX < tDesign.minX - 1e-7 ||
        tBase.minX > tDesign.maxX + 1e-7 ||
        tBase.maxY < tDesign.minY - 1e-7 ||
        tBase.minY > tDesign.maxY + 1e-7
      ) {
        continue;
      }

      const clipped = clipPolygonByTriangle(
        [
          { x: tDesign.p1.x, y: tDesign.p1.y },
          { x: tDesign.p2.x, y: tDesign.p2.y },
          { x: tDesign.p3.x, y: tDesign.p3.y },
        ],
        tBase,
      );
      if (clipped.length < 3) continue;

      const cellArea = polygonArea2d(clipped);
      if (cellArea <= 1e-9) continue;

      overlapCellCount += 1;
      overlapArea2d += cellArea;

      const diffPoly: PolyPointDiff[] = clipped.map((pt) => {
        const zBase = evalPlaneZ(tBase, pt.x, pt.y);
        const zDesign = evalPlaneZ(tDesign, pt.x, pt.y);
        const diff = zDesign - zBase;
        if (diff > maxFillHeight) maxFillHeight = diff;
        if (-diff > maxCutDepth) maxCutDepth = -diff;
        return { x: pt.x, y: pt.y, zBase, zDesign, diff };
      });

      const { fillPoly, cutPoly, zeroSegment } = splitPolygonAtZeroDiff(diffPoly);

      if (fillPoly.length >= 3) {
        const stats = convexPrismVolumeAndArea(fillPoly);
        fillArea2d += stats.area2d;
        fillVolume += stats.volume;
        if (drawZones && stats.area2d > 1e-6) {
          fillPolygons.push(fillPoly);
        }
      }
      if (cutPoly.length >= 3) {
        const stats = convexPrismVolumeAndArea(cutPoly);
        cutArea2d += stats.area2d;
        cutVolume += stats.volume;
        if (drawZones && stats.area2d > 1e-6) {
          cutPolygons.push(cutPoly);
        }
      }
      if (fillPoly.length < 3 && cutPoly.length < 3) {
        zeroArea2d += cellArea;
      }
      if (zeroSegment) {
        zeroSegments.push(zeroSegment);
      }
    }
  }

  const stitched = stitchZeroLineSegments(zeroSegments);

  let nextLayers = drawing.layers;
  if (cutZoneLayer) {
    nextLayers = ensureLayer(nextLayers, cutZoneLayer, 1, 18); // Red = Cut (Déblai)
  }
  if (fillZoneLayer) {
    nextLayers = ensureLayer(nextLayers, fillZoneLayer, 3, 18); // Green = Fill (Remblai)
  }
  nextLayers = ensureLayer(nextLayers, zeroLineLayer, 2, 50); // Yellow bold = Line 0

  const layersToReplace = new Set<string>([zeroLineLayer]);
  if (cutZoneLayer) layersToReplace.add(cutZoneLayer);
  if (fillZoneLayer) layersToReplace.add(fillZoneLayer);

  const keptEntities: Entity[] = replaceExisting
    ? drawing.entities.filter((e) => !layersToReplace.has(e.layer))
    : [...drawing.entities];

  let nextHandle = drawing.nextHandle;
  const newEntities: Entity[] = [];

  // 1. Add translucent Cut & Fill zone hatches first so Line 0 renders cleanly on top
  if (cutZoneLayer) {
    for (let i = 0; i < cutPolygons.length; i++) {
      const poly = cutPolygons[i];
      const h = (nextHandle++).toString(16).toUpperCase();
      const hatch: HatchEntity = {
        id: `e_${h}_cut_${i}`,
        handle: h,
        layer: cutZoneLayer,
        color: BY_LAYER,
        linetype: 'ByLayer',
        lineweight: -1,
        type: 'hatch',
        pattern: 'SOLID',
        vertices: poly.map((p) => ({ x: p.x, y: p.y, z: p.zDesign })),
        scale: 1,
        angle: 0,
      };
      newEntities.push(hatch);
    }
  }

  if (fillZoneLayer) {
    for (let i = 0; i < fillPolygons.length; i++) {
      const poly = fillPolygons[i];
      const h = (nextHandle++).toString(16).toUpperCase();
      const hatch: HatchEntity = {
        id: `e_${h}_fill_${i}`,
        handle: h,
        layer: fillZoneLayer,
        color: BY_LAYER,
        linetype: 'ByLayer',
        lineweight: -1,
        type: 'hatch',
        pattern: 'SOLID',
        vertices: poly.map((p) => ({ x: p.x, y: p.y, z: p.zDesign })),
        scale: 1,
        angle: 0,
      };
      newEntities.push(hatch);
    }
  }

  // 2. Add Line 0 3D polylines on top
  const zeroLines: ZeroLineChain[] = [];
  let totalZeroLineLength2d = 0;
  let totalZeroLineLength3d = 0;

  for (let i = 0; i < stitched.length; i++) {
    const chain = stitched[i];
    if (chain.vertices.length < 2) continue;

    let len2d = 0;
    let len3d = 0;
    let zMin = Infinity;
    let zMax = -Infinity;
    for (const v of chain.vertices) {
      if (v.z < zMin) zMin = v.z;
      if (v.z > zMax) zMax = v.z;
    }

    const segCount = chain.closed ? chain.vertices.length : chain.vertices.length - 1;
    for (let s = 0; s < segCount; s++) {
      const a = chain.vertices[s];
      const b = chain.vertices[(s + 1) % chain.vertices.length];
      len2d += Math.hypot(b.x - a.x, b.y - a.y);
      len3d += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }

    totalZeroLineLength2d += len2d;
    totalZeroLineLength3d += len3d;

    const h = (nextHandle++).toString(16).toUpperCase();
    const pline: PolylineEntity = {
      id: `e_${h}_z0_${i}`,
      handle: h,
      layer: zeroLineLayer,
      color: BY_LAYER,
      linetype: 'ByLayer',
      lineweight: 50,
      type: 'lwpolyline',
      vertices: chain.vertices.map((v) => ({ x: v.x, y: v.y, z: v.z })),
      closed: chain.closed,
    };
    newEntities.push(pline);

    zeroLines.push({
      index: i,
      handle: h,
      vertices: chain.vertices,
      length2d: len2d,
      length3d: len3d,
      zMin,
      zMax,
      closed: chain.closed,
    });
  }

  return {
    drawing: {
      ...drawing,
      layers: nextLayers,
      entities: [...keptEntities, ...newEntities],
      nextHandle,
      dirty: true,
    },
    baseTinLayer: options.baseTinLayer,
    designTinLayer: options.designTinLayer,
    zeroLineLayer,
    cutZoneLayer,
    fillZoneLayer,
    baseTriangleCount: baseTris.length,
    designTriangleCount: designTris.length,
    overlapCellCount,
    cutVolume,
    fillVolume,
    netVolume: fillVolume - cutVolume,
    cutArea2d,
    fillArea2d,
    zeroArea2d,
    overlapArea2d,
    maxCutDepth,
    maxFillHeight,
    avgCutDepth: cutArea2d > 1e-9 ? cutVolume / cutArea2d : 0,
    avgFillHeight: fillArea2d > 1e-9 ? fillVolume / fillArea2d : 0,
    zeroSegmentCount: zeroSegments.length,
    zeroLines,
    totalZeroLineLength2d,
    totalZeroLineLength3d,
  };
}
