import type {
  Entity,
  GripPoint,
  PolyVertex,
  SnapResult,
  Vec2,
  Viewport,
} from './types';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function worldToScreen(pt: Vec2, vp: Viewport, width: number, height: number): Vec2 {
  return {
    x: width * 0.5 + (pt.x - vp.centerX) * vp.scale,
    y: height * 0.5 - (pt.y - vp.centerY) * vp.scale,
  };
}

export function screenToWorld(pt: Vec2, vp: Viewport, width: number, height: number): Vec2 {
  return {
    x: vp.centerX + (pt.x - width * 0.5) / vp.scale,
    y: vp.centerY - (pt.y - height * 0.5) / vp.scale,
  };
}

/**
 * Convert two polyline vertices with a bulge value into an arc definition (CCW when bulge > 0).
 */
export function bulgeToArc(
  p1: Vec2,
  p2: Vec2,
  bulge: number,
): { center: Vec2; radius: number; startAngle: number; endAngle: number; ccw: boolean } | null {
  if (Math.abs(bulge) < 1e-9) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-12) return null;

  const theta = 4 * Math.atan(bulge);
  const sinHalf = Math.sin(theta / 2);
  if (Math.abs(sinHalf) < 1e-12) return null;

  const radius = Math.abs(chord / (2 * sinHalf));
  const sagittaDist = (chord / 2) * ((1 - bulge * bulge) / (2 * bulge));
  const mx = (p1.x + p2.x) * 0.5;
  const my = (p1.y + p2.y) * 0.5;
  // Unit normal to left of p1->p2
  const nx = -dy / chord;
  const ny = dx / chord;

  const center = {
    x: mx + nx * sagittaDist,
    y: my + ny * sagittaDist,
  };
  const startAngle = Math.atan2(p1.y - center.y, p1.x - center.x);
  const endAngle = Math.atan2(p2.y - center.y, p2.x - center.x);
  return { center, radius, startAngle, endAngle, ccw: bulge > 0 };
}

export function samplePolylinePoints(vertices: PolyVertex[], closed: boolean): Vec2[] {
  const pts: Vec2[] = [];
  const count = vertices.length;
  if (count === 0) return pts;
  const segCount = closed ? count : count - 1;

  for (let i = 0; i < segCount; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % count];
    if (i === 0) pts.push({ x: a.x, y: a.y });
    const bulge = a.bulge ?? 0;
    if (Math.abs(bulge) > 1e-6) {
      const arc = bulgeToArc(a, b, bulge);
      if (arc) {
        let sweep = arc.endAngle - arc.startAngle;
        if (arc.ccw) {
          while (sweep <= 0) sweep += Math.PI * 2;
        } else {
          while (sweep >= 0) sweep -= Math.PI * 2;
        }
        const steps = Math.max(8, Math.ceil(Math.abs(sweep) / (Math.PI / 18)));
        for (let s = 1; s <= steps; s++) {
          const ang = arc.startAngle + (sweep * s) / steps;
          pts.push({
            x: arc.center.x + Math.cos(ang) * arc.radius,
            y: arc.center.y + Math.sin(ang) * arc.radius,
          });
        }
        continue;
      }
    }
    pts.push({ x: b.x, y: b.y });
  }
  if (count === 1) pts.push({ x: vertices[0].x, y: vertices[0].y });
  return pts;
}

export function entityBounds(e: Entity): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  switch (e.type) {
    case 'point':
      include(e.position.x, e.position.y);
      break;
    case 'line':
      include(e.p1.x, e.p1.y);
      include(e.p2.x, e.p2.y);
      break;
    case 'lwpolyline':
      for (const p of samplePolylinePoints(e.vertices, e.closed)) {
        include(p.x, p.y);
      }
      break;
    case 'hatch':
      for (const p of samplePolylinePoints(e.vertices, true)) {
        include(p.x, p.y);
      }
      break;
    case 'circle':
      include(e.center.x - e.radius, e.center.y - e.radius);
      include(e.center.x + e.radius, e.center.y + e.radius);
      break;
    case 'arc': {
      let sweep = e.endAngle - e.startAngle;
      while (sweep <= 0) sweep += Math.PI * 2;
      const steps = 24;
      for (let i = 0; i <= steps; i++) {
        const a = e.startAngle + (sweep * i) / steps;
        include(e.center.x + Math.cos(a) * e.radius, e.center.y + Math.sin(a) * e.radius);
      }
      break;
    }
    case 'ellipse': {
      const r = Math.max(e.rx, e.ry);
      include(e.center.x - r, e.center.y - r);
      include(e.center.x + r, e.center.y + r);
      break;
    }
    case 'text': {
      const w = Math.max(e.height, e.value.length * e.height * 0.65);
      include(e.insert.x, e.insert.y);
      include(e.insert.x + w, e.insert.y + e.height);
      break;
    }
    case 'mtext': {
      const lines = e.contents.split(/\\P|\n/);
      const h = lines.length * e.height * 1.45;
      include(e.insert.x, e.insert.y - h);
      include(e.insert.x + Math.max(e.width, e.height * 4), e.insert.y);
      break;
    }
    case 'dimension':
      include(e.p1.x, e.p1.y);
      include(e.p2.x, e.p2.y);
      include(e.defpt.x, e.defpt.y);
      break;
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}

export function drawingBounds(entities: Entity[]): Bounds | null {
  if (entities.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const e of entities) {
    const b = entityBounds(e);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * Outlier-resistant bounds for Zoom Extents so 1-2 distant stray DXF entities
 * don't shrink the main site drawing to a tiny corner dot.
 */
export function robustDrawingBounds(entities: Entity[]): Bounds | null {
  const full = drawingBounds(entities);
  if (!full || entities.length < 12) return full;

  const xs: number[] = [];
  const ys: number[] = [];
  for (const e of entities) {
    const b = entityBounds(e);
    xs.push((b.minX + b.maxX) * 0.5);
    ys.push((b.minY + b.maxY) * 0.5);
  }
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);

  const q = (arr: number[], p: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * p)))];
  const xLo = q(xs, 0.04);
  const xHi = q(xs, 0.96);
  const yLo = q(ys, 0.04);
  const yHi = q(ys, 0.96);
  const coreSpan = Math.max(1e-3, Math.hypot(xHi - xLo, yHi - yLo));
  const fullSpan = Math.hypot(full.maxX - full.minX, full.maxY - full.minY);

  if (fullSpan <= coreSpan * 3.5) return full;

  const pad = coreSpan * 0.6;
  const inliers = entities.filter((e) => {
    const b = entityBounds(e);
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    return cx >= xLo - pad && cx <= xHi + pad && cy >= yLo - pad && cy <= yHi + pad;
  });
  return inliers.length > 0 ? drawingBounds(inliers) : full;
}

export function fitViewportToBounds(bounds: Bounds | null, width: number, height: number): Viewport {
  if (!bounds) {
    return { centerX: 5, centerY: 3.5, scale: 60 };
  }
  const bw = Math.max(0.01, bounds.maxX - bounds.minX);
  const bh = Math.max(0.01, bounds.maxY - bounds.minY);
  const pad = 0.86;
  const sx = (width * pad) / bw;
  const sy = (height * pad) / bh;
  const scale = Math.max(1e-4, Math.min(sx, sy));
  return {
    centerX: (bounds.minX + bounds.maxX) * 0.5,
    centerY: (bounds.minY + bounds.maxY) * 0.5,
    scale,
  };
}

export function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-12) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

function pointInPolygon(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distanceToEntity(p: Vec2, e: Entity): number {
  switch (e.type) {
    case 'point':
      return dist(p, e.position);
    case 'line':
      return pointToSegmentDist(p, e.p1, e.p2);
    case 'lwpolyline': {
      const pts = samplePolylinePoints(e.vertices, e.closed);
      let best = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = pointToSegmentDist(p, pts[i], pts[i + 1]);
        if (d < best) best = d;
      }
      return best;
    }
    case 'hatch': {
      const pts = samplePolylinePoints(e.vertices, true);
      if (pointInPolygon(p, pts)) return 0;
      let best = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = pointToSegmentDist(p, pts[i], pts[i + 1]);
        if (d < best) best = d;
      }
      return best;
    }
    case 'circle':
      return Math.abs(dist(p, e.center) - e.radius);
    case 'arc': {
      const ang = Math.atan2(p.y - e.center.y, p.x - e.center.x);
      let sweep = e.endAngle - e.startAngle;
      while (sweep <= 0) sweep += Math.PI * 2;
      let rel = ang - e.startAngle;
      while (rel < 0) rel += Math.PI * 2;
      if (rel <= sweep) {
        return Math.abs(dist(p, e.center) - e.radius);
      }
      const p1 = { x: e.center.x + Math.cos(e.startAngle) * e.radius, y: e.center.y + Math.sin(e.startAngle) * e.radius };
      const p2 = { x: e.center.x + Math.cos(e.endAngle) * e.radius, y: e.center.y + Math.sin(e.endAngle) * e.radius };
      return Math.min(dist(p, p1), dist(p, p2));
    }
    case 'ellipse': {
      const cos = Math.cos(-e.rotation);
      const sin = Math.sin(-e.rotation);
      const dx = p.x - e.center.x;
      const dy = p.y - e.center.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const norm = Math.hypot(lx / Math.max(1e-6, e.rx), ly / Math.max(1e-6, e.ry));
      return Math.abs(norm - 1) * Math.min(e.rx, e.ry);
    }
    case 'text':
    case 'mtext': {
      const b = entityBounds(e);
      if (p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY) return 0;
      const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
      const cy = Math.max(b.minY, Math.min(p.y, b.maxY));
      return Math.hypot(p.x - cx, p.y - cy);
    }
    case 'dimension': {
      if (e.kind === 'linear' || e.kind === 'aligned') {
        const d1 = pointToSegmentDist(p, e.p1, e.defpt);
        const d2 = pointToSegmentDist(p, e.p2, e.defpt);
        return Math.min(d1, d2);
      }
      return pointToSegmentDist(p, e.defpt, e.p1);
    }
  }
}

export function boundsIntersects(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function boundsContains(outer: Bounds, inner: Bounds): boolean {
  return (
    inner.minX >= outer.minX &&
    inner.maxX <= outer.maxX &&
    inner.minY >= outer.minY &&
    inner.maxY <= outer.maxY
  );
}

function segmentIntersection(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): Vec2 | null {
  const d1x = a2.x - a1.x;
  const d1y = a2.y - a1.y;
  const d2x = b2.x - b1.x;
  const d2y = b2.y - b1.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-10) return null;
  const t = ((b1.x - a1.x) * d2y - (b1.y - a1.y) * d2x) / denom;
  const u = ((b1.x - a1.x) * d1y - (b1.y - a1.y) * d1x) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return { x: a1.x + t * d1x, y: a1.y + t * d1y };
  }
  return null;
}

export function findSnap(
  worldPos: Vec2,
  entities: Entity[],
  visibleLayers: Set<string>,
  apertureWorld: number,
  modes: {
    endpoint: boolean;
    midpoint: boolean;
    center: boolean;
    quadrant: boolean;
    intersection: boolean;
    node?: boolean;
  },
  gridSnap: boolean,
  gridSpacing: number,
): SnapResult | null {
  let best: { result: SnapResult; dist: number; priority: number } | null = null;

  const consider = (point: Vec2, kind: SnapResult['kind'], label: string, priority: number) => {
    const d = dist(worldPos, point);
    if (d <= apertureWorld) {
      if (!best || d < best.dist - apertureWorld * 0.15 || (Math.abs(d - best.dist) <= apertureWorld * 0.15 && priority < best.priority)) {
        best = { result: { point, kind, label }, dist: d, priority };
      }
    }
  };

  const nearbySegments: Array<[Vec2, Vec2]> = [];

  for (const e of entities) {
    if (!visibleLayers.has(e.layer)) continue;
    const b = entityBounds(e);
    if (
      worldPos.x < b.minX - apertureWorld * 2 ||
      worldPos.x > b.maxX + apertureWorld * 2 ||
      worldPos.y < b.minY - apertureWorld * 2 ||
      worldPos.y > b.maxY + apertureWorld * 2
    ) {
      continue;
    }

    switch (e.type) {
      case 'point':
        if (modes.node !== false) {
          const zSuffix = e.position.z !== 0 ? ` (Z=${e.position.z.toFixed(2)})` : '';
          consider(e.position, 'node', `Node${zSuffix}`, 0);
        }
        break;
      case 'line':
        if (modes.endpoint) {
          const z1 = e.p1.z !== undefined && e.p1.z !== 0 ? ` (Z=${e.p1.z.toFixed(2)})` : '';
          const z2 = e.p2.z !== undefined && e.p2.z !== 0 ? ` (Z=${e.p2.z.toFixed(2)})` : '';
          consider(e.p1, 'endpoint', `Endpoint${z1}`, 1);
          consider(e.p2, 'endpoint', `Endpoint${z2}`, 1);
        }
        if (modes.midpoint) {
          const zm =
            e.p1.z !== undefined && e.p2.z !== undefined && (e.p1.z !== 0 || e.p2.z !== 0)
              ? (e.p1.z + e.p2.z) * 0.5
              : undefined;
          consider(
            { x: (e.p1.x + e.p2.x) * 0.5, y: (e.p1.y + e.p2.y) * 0.5, z: zm },
            'midpoint',
            zm !== undefined ? `Midpoint (Z=${zm.toFixed(2)})` : 'Midpoint',
            2,
          );
        }
        if (modes.intersection) {
          nearbySegments.push([e.p1, e.p2]);
        }
        break;
      case 'lwpolyline': {
        const n = e.vertices.length;
        const segs = e.closed ? n : n - 1;
        for (let i = 0; i < n; i++) {
          const v = e.vertices[i];
          if (modes.endpoint) {
            const zv = v.z !== undefined && v.z !== 0 ? ` (Z=${v.z.toFixed(2)})` : '';
            consider(v, 'endpoint', `Endpoint${zv}`, 1);
          }
        }
        for (let i = 0; i < segs; i++) {
          const a = e.vertices[i];
          const bPt = e.vertices[(i + 1) % n];
          if (Math.abs(a.bulge ?? 0) < 1e-6) {
            if (modes.midpoint) {
              consider({ x: (a.x + bPt.x) * 0.5, y: (a.y + bPt.y) * 0.5 }, 'midpoint', 'Midpoint', 2);
            }
            if (modes.intersection) {
              nearbySegments.push([a, bPt]);
            }
          } else if (modes.center) {
            const arc = bulgeToArc(a, bPt, a.bulge ?? 0);
            if (arc) consider(arc.center, 'center', 'Center', 3);
          }
        }
        break;
      }
      case 'circle':
        if (modes.center) consider(e.center, 'center', 'Center', 2);
        if (modes.quadrant) {
          consider({ x: e.center.x + e.radius, y: e.center.y }, 'quadrant', 'Quadrant', 3);
          consider({ x: e.center.x - e.radius, y: e.center.y }, 'quadrant', 'Quadrant', 3);
          consider({ x: e.center.x, y: e.center.y + e.radius }, 'quadrant', 'Quadrant', 3);
          consider({ x: e.center.x, y: e.center.y - e.radius }, 'quadrant', 'Quadrant', 3);
        }
        break;
      case 'arc': {
        const p1 = { x: e.center.x + Math.cos(e.startAngle) * e.radius, y: e.center.y + Math.sin(e.startAngle) * e.radius };
        const p2 = { x: e.center.x + Math.cos(e.endAngle) * e.radius, y: e.center.y + Math.sin(e.endAngle) * e.radius };
        if (modes.endpoint) {
          consider(p1, 'endpoint', 'Endpoint', 1);
          consider(p2, 'endpoint', 'Endpoint', 1);
        }
        if (modes.center) consider(e.center, 'center', 'Center', 2);
        break;
      }
      case 'ellipse':
        if (modes.center) consider(e.center, 'center', 'Center', 2);
        break;
      case 'text':
      case 'mtext':
        if (modes.endpoint) consider(e.insert, 'endpoint', 'Insertion', 2);
        break;
    }
  }

  if (modes.intersection && nearbySegments.length >= 2 && nearbySegments.length <= 40) {
    for (let i = 0; i < nearbySegments.length; i++) {
      for (let j = i + 1; j < nearbySegments.length; j++) {
        const ix = segmentIntersection(
          nearbySegments[i][0],
          nearbySegments[i][1],
          nearbySegments[j][0],
          nearbySegments[j][1],
        );
        if (ix) consider(ix, 'intersection', 'Intersection', 1);
      }
    }
  }

  if (best) return (best as { result: SnapResult }).result;

  if (gridSnap && gridSpacing > 0) {
    const gx = Math.round(worldPos.x / gridSpacing) * gridSpacing;
    const gy = Math.round(worldPos.y / gridSpacing) * gridSpacing;
    return { point: { x: gx, y: gy }, kind: 'grid', label: 'Grid' };
  }

  return null;
}

export function applyConstraints(
  raw: Vec2,
  base: Vec2 | null,
  ortho: boolean,
  polar: boolean,
  polarAngleDeg: number,
): Vec2 {
  if (!base) return raw;
  const dx = raw.x - base.x;
  const dy = raw.y - base.y;
  const r = Math.hypot(dx, dy);
  if (r < 1e-9) return raw;

  if (ortho) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      return { x: raw.x, y: base.y };
    }
    return { x: base.x, y: raw.y };
  }

  if (polar && polarAngleDeg > 0) {
    const step = (polarAngleDeg * Math.PI) / 180;
    const ang = Math.atan2(dy, dx);
    const snapped = Math.round(ang / step) * step;
    if (Math.abs(ang - snapped) < (4 * Math.PI) / 180) {
      return {
        x: base.x + Math.cos(snapped) * r,
        y: base.y + Math.sin(snapped) * r,
      };
    }
  }

  return raw;
}

export function getEntityGrips(e: Entity): GripPoint[] {
  switch (e.type) {
    case 'point':
      return [{ entityId: e.id, gripIndex: 0, point: e.position, kind: 'vertex' }];
    case 'line':
      return [
        { entityId: e.id, gripIndex: 0, point: e.p1, kind: 'vertex' },
        {
          entityId: e.id,
          gripIndex: 1,
          point: { x: (e.p1.x + e.p2.x) * 0.5, y: (e.p1.y + e.p2.y) * 0.5 },
          kind: 'midpoint',
        },
        { entityId: e.id, gripIndex: 2, point: e.p2, kind: 'vertex' },
      ];
    case 'lwpolyline':
      return e.vertices.map((v, idx) => ({
        entityId: e.id,
        gripIndex: idx,
        point: { x: v.x, y: v.y },
        kind: 'vertex' as const,
      }));
    case 'circle':
      return [
        { entityId: e.id, gripIndex: 0, point: e.center, kind: 'center' },
        { entityId: e.id, gripIndex: 1, point: { x: e.center.x + e.radius, y: e.center.y }, kind: 'radius' },
        { entityId: e.id, gripIndex: 2, point: { x: e.center.x - e.radius, y: e.center.y }, kind: 'radius' },
        { entityId: e.id, gripIndex: 3, point: { x: e.center.x, y: e.center.y + e.radius }, kind: 'radius' },
        { entityId: e.id, gripIndex: 4, point: { x: e.center.x, y: e.center.y - e.radius }, kind: 'radius' },
      ];
    case 'arc': {
      const p1 = { x: e.center.x + Math.cos(e.startAngle) * e.radius, y: e.center.y + Math.sin(e.startAngle) * e.radius };
      const p2 = { x: e.center.x + Math.cos(e.endAngle) * e.radius, y: e.center.y + Math.sin(e.endAngle) * e.radius };
      return [
        { entityId: e.id, gripIndex: 0, point: e.center, kind: 'center' },
        { entityId: e.id, gripIndex: 1, point: p1, kind: 'vertex' },
        { entityId: e.id, gripIndex: 2, point: p2, kind: 'vertex' },
      ];
    }
    case 'ellipse':
      return [
        { entityId: e.id, gripIndex: 0, point: e.center, kind: 'center' },
        {
          entityId: e.id,
          gripIndex: 1,
          point: {
            x: e.center.x + Math.cos(e.rotation) * e.rx,
            y: e.center.y + Math.sin(e.rotation) * e.rx,
          },
          kind: 'radius',
        },
        {
          entityId: e.id,
          gripIndex: 2,
          point: {
            x: e.center.x - Math.sin(e.rotation) * e.ry,
            y: e.center.y + Math.cos(e.rotation) * e.ry,
          },
          kind: 'radius',
        },
      ];
    case 'text':
    case 'mtext':
      return [{ entityId: e.id, gripIndex: 0, point: e.insert, kind: 'vertex' }];
    case 'dimension':
      return [
        { entityId: e.id, gripIndex: 0, point: e.p1, kind: 'vertex' },
        { entityId: e.id, gripIndex: 1, point: e.p2, kind: 'vertex' },
        { entityId: e.id, gripIndex: 2, point: e.defpt, kind: 'vertex' },
      ];
    case 'hatch':
      return e.vertices.map((v, idx) => ({
        entityId: e.id,
        gripIndex: idx,
        point: { x: v.x, y: v.y },
        kind: 'vertex' as const,
      }));
  }
}

export function moveEntityGrip(e: Entity, gripIndex: number, target: Vec2): Entity {
  switch (e.type) {
    case 'point':
      return {
        ...e,
        position: { x: target.x, y: target.y, z: target.z ?? e.position.z },
      };
    case 'line':
      if (gripIndex === 0) return { ...e, p1: { ...target, z: target.z ?? e.p1.z } };
      if (gripIndex === 2) return { ...e, p2: { ...target, z: target.z ?? e.p2.z } };
      if (gripIndex === 1) {
        const mid = { x: (e.p1.x + e.p2.x) * 0.5, y: (e.p1.y + e.p2.y) * 0.5 };
        const dx = target.x - mid.x;
        const dy = target.y - mid.y;
        return {
          ...e,
          p1: { x: e.p1.x + dx, y: e.p1.y + dy },
          p2: { x: e.p2.x + dx, y: e.p2.y + dy },
        };
      }
      return e;
    case 'lwpolyline':
      return {
        ...e,
        vertices: e.vertices.map((v, idx) =>
          idx === gripIndex ? { ...v, x: target.x, y: target.y } : v,
        ),
      };
    case 'hatch':
      return {
        ...e,
        vertices: e.vertices.map((v, idx) =>
          idx === gripIndex ? { ...v, x: target.x, y: target.y } : v,
        ),
      };
    case 'circle':
      if (gripIndex === 0) return { ...e, center: target };
      return { ...e, radius: Math.max(1e-4, dist(e.center, target)) };
    case 'arc':
      if (gripIndex === 0) return { ...e, center: target };
      if (gripIndex === 1) {
        return {
          ...e,
          radius: Math.max(1e-4, dist(e.center, target)),
          startAngle: Math.atan2(target.y - e.center.y, target.x - e.center.x),
        };
      }
      return {
        ...e,
        radius: Math.max(1e-4, dist(e.center, target)),
        endAngle: Math.atan2(target.y - e.center.y, target.x - e.center.x),
      };
    case 'ellipse':
      if (gripIndex === 0) return { ...e, center: target };
      if (gripIndex === 1) {
        return {
          ...e,
          rx: Math.max(1e-4, dist(e.center, target)),
          rotation: Math.atan2(target.y - e.center.y, target.x - e.center.x),
        };
      }
      return { ...e, ry: Math.max(1e-4, dist(e.center, target)) };
    case 'text':
    case 'mtext':
      return { ...e, insert: target };
    case 'dimension':
      if (gripIndex === 0) return { ...e, p1: target };
      if (gripIndex === 1) return { ...e, p2: target };
      return { ...e, defpt: target };
  }
}

export function translateEntity(e: Entity, dx: number, dy: number): Entity {
  const mv = (p: Vec2): Vec2 => ({ ...p, x: p.x + dx, y: p.y + dy });
  switch (e.type) {
    case 'point':
      return { ...e, position: { ...e.position, x: e.position.x + dx, y: e.position.y + dy } };
    case 'line':
      return { ...e, p1: mv(e.p1), p2: mv(e.p2) };
    case 'lwpolyline':
      return { ...e, vertices: e.vertices.map((v) => ({ ...v, x: v.x + dx, y: v.y + dy })) };
    case 'hatch':
      return { ...e, vertices: e.vertices.map((v) => ({ ...v, x: v.x + dx, y: v.y + dy })) };
    case 'circle':
      return { ...e, center: mv(e.center) };
    case 'arc':
      return { ...e, center: mv(e.center) };
    case 'ellipse':
      return { ...e, center: mv(e.center) };
    case 'text':
      return {
        ...e,
        insert: mv(e.insert),
        alignPt: e.alignPt ? mv(e.alignPt) : undefined,
      };
    case 'mtext':
      return { ...e, insert: mv(e.insert) };
    case 'dimension':
      return { ...e, p1: mv(e.p1), p2: mv(e.p2), defpt: mv(e.defpt) };
  }
}

export function rotatePoint(p: Vec2, base: Vec2, rad: number): Vec2 {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - base.x;
  const dy = p.y - base.y;
  return {
    ...p,
    x: base.x + dx * cos - dy * sin,
    y: base.y + dx * sin + dy * cos,
  };
}

export function rotateEntity(e: Entity, base: Vec2, rad: number): Entity {
  const rot = (p: Vec2) => rotatePoint(p, base, rad);
  switch (e.type) {
    case 'point': {
      const rp = rot(e.position);
      return { ...e, position: { x: rp.x, y: rp.y, z: e.position.z } };
    }
    case 'line':
      return { ...e, p1: rot(e.p1), p2: rot(e.p2) };
    case 'lwpolyline':
      return {
        ...e,
        vertices: e.vertices.map((v) => {
          const p = rot(v);
          return { ...v, x: p.x, y: p.y };
        }),
      };
    case 'hatch':
      return {
        ...e,
        angle: e.angle + (rad * 180) / Math.PI,
        vertices: e.vertices.map((v) => {
          const p = rot(v);
          return { ...v, x: p.x, y: p.y };
        }),
      };
    case 'circle':
      return { ...e, center: rot(e.center) };
    case 'arc':
      return { ...e, center: rot(e.center), startAngle: e.startAngle + rad, endAngle: e.endAngle + rad };
    case 'ellipse':
      return { ...e, center: rot(e.center), rotation: e.rotation + rad };
    case 'text':
      return { ...e, insert: rot(e.insert), rotation: e.rotation + rad };
    case 'mtext':
      return { ...e, insert: rot(e.insert), rotation: e.rotation + rad };
    case 'dimension':
      return {
        ...e,
        p1: rot(e.p1),
        p2: rot(e.p2),
        defpt: rot(e.defpt),
        rotation: e.rotation + rad,
      };
  }
}

export function scaleEntity(e: Entity, base: Vec2, factor: number): Entity {
  const f = Math.max(1e-5, Math.abs(factor));
  const sc = (p: Vec2): Vec2 => ({
    ...p,
    x: base.x + (p.x - base.x) * f,
    y: base.y + (p.y - base.y) * f,
  });
  switch (e.type) {
    case 'point': {
      const sp = sc(e.position);
      return { ...e, position: { x: sp.x, y: sp.y, z: e.position.z } };
    }
    case 'line':
      return { ...e, p1: sc(e.p1), p2: sc(e.p2) };
    case 'lwpolyline':
      return {
        ...e,
        vertices: e.vertices.map((v) => {
          const p = sc(v);
          return { ...v, x: p.x, y: p.y };
        }),
      };
    case 'hatch':
      return {
        ...e,
        scale: e.scale * f,
        vertices: e.vertices.map((v) => {
          const p = sc(v);
          return { ...v, x: p.x, y: p.y };
        }),
      };
    case 'circle':
      return { ...e, center: sc(e.center), radius: e.radius * f };
    case 'arc':
      return { ...e, center: sc(e.center), radius: e.radius * f };
    case 'ellipse':
      return { ...e, center: sc(e.center), rx: e.rx * f, ry: e.ry * f };
    case 'text':
      return { ...e, insert: sc(e.insert), height: e.height * f };
    case 'mtext':
      return { ...e, insert: sc(e.insert), height: e.height * f, width: e.width * f };
    case 'dimension':
      return { ...e, p1: sc(e.p1), p2: sc(e.p2), defpt: sc(e.defpt) };
  }
}

export function mirrorPoint(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return p;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return { ...p, x: 2 * projX - p.x, y: 2 * projY - p.y };
}

export function mirrorEntity(e: Entity, a: Vec2, b: Vec2): Entity {
  const mp = (p: Vec2) => mirrorPoint(p, a, b);
  const axisAngle = Math.atan2(b.y - a.y, b.x - a.x);
  switch (e.type) {
    case 'point': {
      const p = mp(e.position);
      return { ...e, position: { x: p.x, y: p.y, z: e.position.z } };
    }
    case 'line':
      return { ...e, p1: mp(e.p1), p2: mp(e.p2) };
    case 'lwpolyline':
      return {
        ...e,
        vertices: e.vertices.map((v) => {
          const p = mp(v);
          return { ...v, x: p.x, y: p.y, bulge: v.bulge ? -v.bulge : v.bulge };
        }),
      };
    case 'hatch':
      return {
        ...e,
        vertices: e.vertices.map((v) => {
          const p = mp(v);
          return { ...v, x: p.x, y: p.y, bulge: v.bulge ? -v.bulge : v.bulge };
        }),
      };
    case 'circle':
      return { ...e, center: mp(e.center) };
    case 'arc': {
      const s = 2 * axisAngle - e.endAngle;
      const en = 2 * axisAngle - e.startAngle;
      return { ...e, center: mp(e.center), startAngle: s, endAngle: en };
    }
    case 'ellipse':
      return { ...e, center: mp(e.center), rotation: 2 * axisAngle - e.rotation };
    case 'text':
      return { ...e, insert: mp(e.insert) };
    case 'mtext':
      return { ...e, insert: mp(e.insert) };
    case 'dimension':
      return { ...e, p1: mp(e.p1), p2: mp(e.p2), defpt: mp(e.defpt) };
  }
}

export function offsetEntity(e: Entity, distance: number, sidePoint: Vec2): Entity | null {
  if (distance <= 0) return null;
  if (e.type === 'circle') {
    const d = dist(sidePoint, e.center);
    const newR = d >= e.radius ? e.radius + distance : e.radius - distance;
    if (newR <= 1e-4) return null;
    return { ...e, radius: newR };
  }
  if (e.type === 'line') {
    const dx = e.p2.x - e.p1.x;
    const dy = e.p2.y - e.p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return null;
    const nx = -dy / len;
    const ny = dx / len;
    const side = (sidePoint.x - e.p1.x) * nx + (sidePoint.y - e.p1.y) * ny >= 0 ? 1 : -1;
    return {
      ...e,
      p1: { x: e.p1.x + nx * distance * side, y: e.p1.y + ny * distance * side },
      p2: { x: e.p2.x + nx * distance * side, y: e.p2.y + ny * distance * side },
    };
  }
  if (e.type === 'lwpolyline' && e.vertices.length >= 2) {
    // Simple radial offset from polygon centroid for closed shapes
    let cx = 0;
    let cy = 0;
    for (const v of e.vertices) {
      cx += v.x;
      cy += v.y;
    }
    cx /= e.vertices.length;
    cy /= e.vertices.length;
    const centroid = { x: cx, y: cy };
    const avgR =
      e.vertices.reduce((acc, v) => acc + dist(v, centroid), 0) / e.vertices.length;
    if (avgR < 1e-6) return null;
    const outward = dist(sidePoint, centroid) >= avgR ? 1 : -1;
    const factor = (avgR + distance * outward) / avgR;
    if (factor <= 0.05) return null;
    return scaleEntity(e, centroid, factor);
  }
  return null;
}

export function polygonArea(points: Vec2[]): number {
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    area += points[j].x * points[i].y - points[i].x * points[j].y;
  }
  return Math.abs(area) * 0.5;
}
