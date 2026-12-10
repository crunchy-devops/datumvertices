import { BY_LAYER } from './color';
import type { Drawing, Entity, PointEntity, PolyVertex, Vec2 } from './types';

export interface ZTextSample {
  id: string;
  handle: string;
  layer: string;
  rawText: string;
  z: number;
  anchors: Vec2[];
}

export interface ZLayerSummary {
  layer: string;
  numericCount: number;
  totalTextCount: number;
  minZ: number;
  maxZ: number;
}

export interface AssignZOptions {
  /** Layer containing numeric Z text labels or 3D Z points (or '*' for all numeric text layers) */
  textLayer: string;
  /** Optional target layer filter ('*' = all layers) */
  targetLayer?: string;
  /** Maximum 2D XY distance between a point/vertex and a Z source anchor */
  maxRadius: number;
  /** Also write Z onto vertices of LINE / LWPOLYLINE / CIRCLE / ARC */
  includeGeometryVertices?: boolean;
  /** Also create PointEntity markers at Z-text anchors that have no nearby point */
  createPointsFromUnmatchedTexts?: boolean;
  /** Layer name for newly created points (defaults to targetLayer or textLayer) */
  createdPointLayer?: string;
  /** When true, keep existing non-zero Z values and only fill points/vertices where Z is 0 */
  onlyIfMissing?: boolean;
}

export interface AssignZResult {
  drawing: Drawing;
  pointsUpdated: number;
  verticesUpdated: number;
  pointsCreated: number;
  unmatchedPoints: number;
  matchedTexts: number;
  totalTexts: number;
  minZ: number | null;
  maxZ: number | null;
}

export interface LayerZTextEntry {
  id: string;
  handle: string;
  layer: string;
  kind: 'text' | 'point' | 'vertex';
  x: number;
  y: number;
  z: number;
  text: string;
  sourceLayer: string;
  distance?: number;
}

/**
 * Parse a numeric Z value from a CAD text string (supports optional +/- sign,
 * dot or comma decimals, and optional leading "Z=" or "Z:" prefix).
 */
export function parseZValue(raw: string): number | null {
  const cleaned = raw
    .replace(/\\P/g, ' ')
    .replace(/\{[^;]*;|\}/g, '')
    .trim()
    .replace(/^z\s*[:=]\s*/i, '')
    .replace(',', '.');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    return null;
  }
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Extract all numeric Z text entities from a drawing (optionally restricted to one layer).
 */
export function extractZTexts(drawing: Drawing, textLayer?: string): ZTextSample[] {
  const out: ZTextSample[] = [];
  for (const e of drawing.entities) {
    if (e.type !== 'text' && e.type !== 'mtext') continue;
    if (textLayer && textLayer !== '*' && e.layer !== textLayer) continue;
    const rawText = e.type === 'text' ? e.value : e.contents;
    const z = parseZValue(rawText);
    if (z === null) continue;
    const anchors: Vec2[] = [e.insert];
    if (e.type === 'text' && e.alignPt) {
      anchors.push(e.alignPt);
    }
    out.push({
      id: e.id,
      handle: e.handle,
      layer: e.layer,
      rawText: rawText.trim(),
      z,
      anchors,
    });
  }
  return out;
}

/**
 * Extract Z source samples from a layer: numeric TEXT/MTEXT entities first,
 * falling back to recorded 3D PointEntity elevations when a specific point layer
 * (such as "terrain naturel") has no direct TEXT entities of its own.
 */
export function extractZSources(drawing: Drawing, sourceLayer?: string): ZTextSample[] {
  const texts = extractZTexts(drawing, sourceLayer);
  if (texts.length > 0 || !sourceLayer || sourceLayer === '*') {
    return texts;
  }
  const pts: ZTextSample[] = [];
  for (const e of drawing.entities) {
    if (e.type !== 'point' || e.layer !== sourceLayer) continue;
    if (Math.abs(e.position.z) <= 1e-9 && !e.zSourceText) continue;
    pts.push({
      id: e.id,
      handle: e.handle,
      layer: e.zSourceLayer ?? e.layer,
      rawText: e.zSourceText ?? e.position.z.toFixed(2),
      z: e.position.z,
      anchors: [{ x: e.position.x, y: e.position.y }],
    });
  }
  return pts;
}

/**
 * Inspect all layers in a drawing and summarize which layers contain numeric Z text values.
 */
export function detectZTextLayers(drawing: Drawing): ZLayerSummary[] {
  const map = new Map<
    string,
    { numericCount: number; totalTextCount: number; minZ: number; maxZ: number }
  >();

  for (const e of drawing.entities) {
    if (e.type !== 'text' && e.type !== 'mtext') continue;
    const entry = map.get(e.layer) ?? {
      numericCount: 0,
      totalTextCount: 0,
      minZ: Infinity,
      maxZ: -Infinity,
    };
    entry.totalTextCount += 1;
    const z = parseZValue(e.type === 'text' ? e.value : e.contents);
    if (z !== null) {
      entry.numericCount += 1;
      if (z < entry.minZ) entry.minZ = z;
      if (z > entry.maxZ) entry.maxZ = z;
    }
    map.set(e.layer, entry);
  }

  return Array.from(map.entries())
    .filter(([, v]) => v.numericCount > 0)
    .map(([layer, v]) => ({
      layer,
      numericCount: v.numericCount,
      totalTextCount: v.totalTextCount,
      minZ: v.minZ,
      maxZ: v.maxZ,
    }))
    .sort((a, b) => b.numericCount - a.numericCount);
}

/**
 * Summarize layers containing PointEntity objects with recorded Z elevations.
 */
export function detectZPointLayers(drawing: Drawing): ZLayerSummary[] {
  const map = new Map<
    string,
    { numericCount: number; totalTextCount: number; minZ: number; maxZ: number }
  >();

  for (const e of drawing.entities) {
    if (e.type !== 'point') continue;
    const entry = map.get(e.layer) ?? {
      numericCount: 0,
      totalTextCount: 0,
      minZ: Infinity,
      maxZ: -Infinity,
    };
    entry.totalTextCount += 1;
    if (Math.abs(e.position.z) > 1e-9 || e.zSourceText !== undefined) {
      entry.numericCount += 1;
      if (e.position.z < entry.minZ) entry.minZ = e.position.z;
      if (e.position.z > entry.maxZ) entry.maxZ = e.position.z;
    }
    map.set(e.layer, entry);
  }

  return Array.from(map.entries())
    .filter(([, v]) => v.numericCount > 0)
    .map(([layer, v]) => ({
      layer,
      numericCount: v.numericCount,
      totalTextCount: v.totalTextCount,
      minZ: v.minZ,
      maxZ: v.maxZ,
    }))
    .sort((a, b) => b.numericCount - a.numericCount);
}

/**
 * Extract all Z text entries for a layer: numeric TEXT/MTEXT entities on that layer,
 * plus PointEntity objects with recorded Z / zSourceText on that layer.
 */
export function getLayerZTextEntries(drawing: Drawing, layerName: string): LayerZTextEntry[] {
  const out: LayerZTextEntry[] = [];
  const allLayers = !layerName || layerName === '*';

  for (const e of drawing.entities) {
    if (!allLayers && e.layer !== layerName) continue;

    if (e.type === 'text' || e.type === 'mtext') {
      const rawText = e.type === 'text' ? e.value : e.contents;
      const z = parseZValue(rawText);
      if (z === null) continue;
      const anchor = e.type === 'text' && e.alignPt ? e.alignPt : e.insert;
      out.push({
        id: e.id,
        handle: e.handle,
        layer: e.layer,
        kind: 'text',
        x: anchor.x,
        y: anchor.y,
        z,
        text: rawText.trim(),
        sourceLayer: e.layer,
      });
    } else if (e.type === 'point') {
      if (Math.abs(e.position.z) <= 1e-9 && !e.zSourceText) continue;
      out.push({
        id: e.id,
        handle: e.handle,
        layer: e.layer,
        kind: 'point',
        x: e.position.x,
        y: e.position.y,
        z: e.position.z,
        text: e.zSourceText ?? e.position.z.toFixed(2),
        sourceLayer: e.zSourceLayer ?? e.layer,
        distance: e.zSourceDistance,
      });
    }
  }

  // Also include geometry vertices with non-zero Z that are not already represented by a PointEntity
  const coveredXY = out.map((item) => ({ x: item.x, y: item.y }));
  const isCovered = (x: number, y: number): boolean =>
    coveredXY.some((p) => Math.hypot(p.x - x, p.y - y) <= 0.05);

  for (const e of drawing.entities) {
    if (!allLayers && e.layer !== layerName) continue;
    if (e.type === 'line') {
      if (Math.abs(e.p1.z ?? 0) > 1e-9 && !isCovered(e.p1.x, e.p1.y)) {
        const z = e.p1.z ?? 0;
        coveredXY.push({ x: e.p1.x, y: e.p1.y });
        out.push({
          id: `${e.id}_p1`,
          handle: `${e.handle}.1`,
          layer: e.layer,
          kind: 'vertex',
          x: e.p1.x,
          y: e.p1.y,
          z,
          text: z.toFixed(2),
          sourceLayer: e.layer,
        });
      }
      if (Math.abs(e.p2.z ?? 0) > 1e-9 && !isCovered(e.p2.x, e.p2.y)) {
        const z = e.p2.z ?? 0;
        coveredXY.push({ x: e.p2.x, y: e.p2.y });
        out.push({
          id: `${e.id}_p2`,
          handle: `${e.handle}.2`,
          layer: e.layer,
          kind: 'vertex',
          x: e.p2.x,
          y: e.p2.y,
          z,
          text: z.toFixed(2),
          sourceLayer: e.layer,
        });
      }
    } else if (e.type === 'lwpolyline') {
      e.vertices.forEach((v, idx) => {
        if (Math.abs(v.z ?? 0) > 1e-9 && !isCovered(v.x, v.y)) {
          const z = v.z ?? 0;
          coveredXY.push({ x: v.x, y: v.y });
          out.push({
            id: `${e.id}_v${idx}`,
            handle: `${e.handle}.${idx + 1}`,
            layer: e.layer,
            kind: 'vertex',
            x: v.x,
            y: v.y,
            z,
            text: z.toFixed(2),
            sourceLayer: e.layer,
          });
        }
      });
    }
  }

  return out;
}

/**
 * Suggest the best matching geometry/point target layer for a Z-text source layer
 * (e.g. "z value projet" -> "projet", "z value TN" -> "terrain naturel").
 */
export function suggestTargetLayerForZText(drawing: Drawing, textLayer: string): string | null {
  if (!textLayer || textLayer === '*') return null;
  const lower = textLayer.toLowerCase().trim();
  const layerNames = drawing.layers.map((l) => l.name);

  if (lower.includes('projet')) {
    const match = layerNames.find((n) => n.toLowerCase() === 'projet');
    if (match) return match;
  }
  if (lower.includes('tn') || lower.includes('terrain')) {
    const match = layerNames.find((n) => n.toLowerCase() === 'terrain naturel');
    if (match) return match;
  }

  const stripped = lower
    .replace(/^z[\s_-]*(?:value|val|text|txt|elev)?[\s_-]*/i, '')
    .trim();
  if (stripped) {
    const exact = layerNames.find(
      (n) => n.toLowerCase() === stripped && n.toLowerCase() !== lower,
    );
    if (exact) return exact;
    const partial = layerNames.find(
      (n) =>
        n.toLowerCase() !== lower &&
        (n.toLowerCase().includes(stripped) || stripped.includes(n.toLowerCase())),
    );
    if (partial) return partial;
  }

  return null;
}

function closestPointOnSegment(
  p: Vec2,
  a: Vec2,
  b: Vec2,
): { x: number; y: number; dist: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) {
    return { x: a.x, y: a.y, dist: Math.hypot(p.x - a.x, p.y - a.y) };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  const x = a.x + t * dx;
  const y = a.y + t * dy;
  return { x, y, dist: Math.hypot(p.x - x, p.y - y) };
}

function closestPointOnArc(
  p: Vec2,
  center: Vec2,
  radius: number,
  startAngle: number,
  endAngle: number,
): { x: number; y: number; dist: number } {
  let sweep = endAngle - startAngle;
  while (sweep < 0) sweep += Math.PI * 2;
  const ang = Math.atan2(p.y - center.y, p.x - center.x);
  let rel = ang - startAngle;
  while (rel < 0) rel += Math.PI * 2;
  if (rel <= sweep) {
    const x = center.x + Math.cos(ang) * radius;
    const y = center.y + Math.sin(ang) * radius;
    return { x, y, dist: Math.hypot(p.x - x, p.y - y) };
  }
  const p1 = { x: center.x + Math.cos(startAngle) * radius, y: center.y + Math.sin(startAngle) * radius };
  const p2 = { x: center.x + Math.cos(endAngle) * radius, y: center.y + Math.sin(endAngle) * radius };
  const d1 = Math.hypot(p.x - p1.x, p.y - p1.y);
  const d2 = Math.hypot(p.x - p2.x, p.y - p2.y);
  return d1 <= d2 ? { ...p1, dist: d1 } : { ...p2, dist: d2 };
}

function snapTextAnchorToLayerGeometry(
  entities: Entity[],
  targetLayer: string | null,
  anchor: Vec2,
  maxSnapDist = 0.65,
): { x: number; y: number; dist: number } {
  let bestVert: { x: number; y: number; dist: number } | null = null;
  let bestCurve: { x: number; y: number; dist: number } | null = null;

  for (const e of entities) {
    if (targetLayer && e.layer !== targetLayer) continue;
    if (e.type === 'line') {
      for (const v of [e.p1, e.p2]) {
        const d = Math.hypot(v.x - anchor.x, v.y - anchor.y);
        if (d <= maxSnapDist && (!bestVert || d < bestVert.dist)) {
          bestVert = { x: v.x, y: v.y, dist: d };
        }
      }
      const seg = closestPointOnSegment(anchor, e.p1, e.p2);
      if (seg.dist <= maxSnapDist && (!bestCurve || seg.dist < bestCurve.dist)) {
        bestCurve = seg;
      }
    } else if (e.type === 'lwpolyline') {
      for (const v of e.vertices) {
        const d = Math.hypot(v.x - anchor.x, v.y - anchor.y);
        if (d <= maxSnapDist && (!bestVert || d < bestVert.dist)) {
          bestVert = { x: v.x, y: v.y, dist: d };
        }
      }
      const n = e.vertices.length;
      const segCount = e.closed && n >= 3 ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const seg = closestPointOnSegment(anchor, e.vertices[i], e.vertices[(i + 1) % n]);
        if (seg.dist <= maxSnapDist && (!bestCurve || seg.dist < bestCurve.dist)) {
          bestCurve = seg;
        }
      }
    } else if (e.type === 'arc') {
      const p1 = {
        x: e.center.x + Math.cos(e.startAngle) * e.radius,
        y: e.center.y + Math.sin(e.startAngle) * e.radius,
      };
      const p2 = {
        x: e.center.x + Math.cos(e.endAngle) * e.radius,
        y: e.center.y + Math.sin(e.endAngle) * e.radius,
      };
      for (const v of [p1, p2]) {
        const d = Math.hypot(v.x - anchor.x, v.y - anchor.y);
        if (d <= maxSnapDist && (!bestVert || d < bestVert.dist)) {
          bestVert = { x: v.x, y: v.y, dist: d };
        }
      }
      const arcPt = closestPointOnArc(anchor, e.center, e.radius, e.startAngle, e.endAngle);
      if (arcPt.dist <= maxSnapDist && (!bestCurve || arcPt.dist < bestCurve.dist)) {
        bestCurve = arcPt;
      }
    }
  }

  if (bestVert) return bestVert;
  if (bestCurve) return bestCurve;
  return { x: anchor.x, y: anchor.y, dist: 0 };
}

export function formatZEntriesCsv(entries: LayerZTextEntry[]): string {
  const header = 'handle,layer,kind,x,y,z,z_text,source_layer';
  const rows = entries.map(
    (e) =>
      `${e.handle},"${e.layer}",${e.kind},${e.x.toFixed(4)},${e.y.toFixed(4)},${e.z.toFixed(3)},"${e.text}","${e.sourceLayer}"`,
  );
  return [header, ...rows].join('\n');
}

function findNearestZText(
  pt: Vec2,
  texts: ZTextSample[],
  maxRadius: number,
): { sample: ZTextSample; dist: number } | null {
  let best: { sample: ZTextSample; dist: number } | null = null;
  for (const sample of texts) {
    for (const anchor of sample.anchors) {
      const d = Math.hypot(anchor.x - pt.x, anchor.y - pt.y);
      if (d <= maxRadius && (!best || d < best.dist)) {
        best = { sample, dist: d };
      }
    }
  }
  return best;
}

/**
 * Assign Z elevations to PointEntity objects (and optionally curve/line vertices)
 * from numeric TEXT/MTEXT entities (or 3D points) located on `options.textLayer`.
 */
export function assignZFromTextLayer(
  drawing: Drawing,
  options: AssignZOptions,
): AssignZResult {
  const texts = extractZSources(drawing, options.textLayer);
  const targetLayer = options.targetLayer && options.targetLayer !== '*' ? options.targetLayer : null;
  const maxRadius = Math.max(0.001, options.maxRadius);
  const onlyIfMissing = Boolean(options.onlyIfMissing);

  let pointsUpdated = 0;
  let verticesUpdated = 0;
  let unmatchedPoints = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const usedTextIds = new Set<string>();

  const recordZ = (z: number) => {
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };

  const nextEntities: Entity[] = drawing.entities.map((e) => {
    if (targetLayer && e.layer !== targetLayer) return e;

    if (e.type === 'point') {
      if (onlyIfMissing && Math.abs(e.position.z) > 1e-9) {
        return e;
      }
      const match = findNearestZText(e.position, texts, maxRadius);
      if (!match) {
        unmatchedPoints += 1;
        return e;
      }
      pointsUpdated += 1;
      usedTextIds.add(match.sample.id);
      recordZ(match.sample.z);
      return {
        ...e,
        position: { ...e.position, z: match.sample.z },
        zSourceLayer: match.sample.layer,
        zSourceText: match.sample.rawText,
        zSourceDistance: match.dist,
      };
    }

    if (!options.includeGeometryVertices) return e;

    const patchVec = (v: Vec2): Vec2 => {
      if (onlyIfMissing && Math.abs(v.z ?? 0) > 1e-9) return v;
      const match = findNearestZText(v, texts, maxRadius);
      if (!match) return v;
      verticesUpdated += 1;
      usedTextIds.add(match.sample.id);
      recordZ(match.sample.z);
      return { ...v, z: match.sample.z };
    };

    const patchVertex = (v: PolyVertex): PolyVertex => {
      if (onlyIfMissing && Math.abs(v.z ?? 0) > 1e-9) return v;
      const match = findNearestZText(v, texts, maxRadius);
      if (!match) return v;
      verticesUpdated += 1;
      usedTextIds.add(match.sample.id);
      recordZ(match.sample.z);
      return { ...v, z: match.sample.z };
    };

    switch (e.type) {
      case 'line':
        return { ...e, p1: patchVec(e.p1), p2: patchVec(e.p2) };
      case 'lwpolyline':
        return { ...e, vertices: e.vertices.map(patchVertex) };
      case 'arc': {
        if (onlyIfMissing && Math.abs(e.center.z ?? 0) > 1e-9) return e;
        const pStart = {
          x: e.center.x + Math.cos(e.startAngle) * e.radius,
          y: e.center.y + Math.sin(e.startAngle) * e.radius,
        };
        const pEnd = {
          x: e.center.x + Math.cos(e.endAngle) * e.radius,
          y: e.center.y + Math.sin(e.endAngle) * e.radius,
        };
        const mCenter = findNearestZText(e.center, texts, maxRadius);
        const mStart = findNearestZText(pStart, texts, maxRadius);
        const mEnd = findNearestZText(pEnd, texts, maxRadius);
        const best = [mCenter, mStart, mEnd]
          .filter((m): m is { sample: ZTextSample; dist: number } => m !== null)
          .sort((a, b) => a.dist - b.dist)[0];
        if (!best) return e;
        verticesUpdated += 1;
        usedTextIds.add(best.sample.id);
        recordZ(best.sample.z);
        return { ...e, center: { ...e.center, z: best.sample.z } };
      }
      case 'circle':
      case 'ellipse':
        return { ...e, center: patchVec(e.center) };
      default:
        return e;
    }
  });

  let nextHandle = drawing.nextHandle;
  let pointsCreated = 0;

  if (options.createPointsFromUnmatchedTexts) {
    const destLayer =
      options.createdPointLayer ||
      targetLayer ||
      (options.textLayer !== '*' ? options.textLayer : drawing.currentLayer);

    // Collect existing PointEntity positions on destLayer to avoid duplicate XYZ points
    const existingPoints: Vec2[] = [];
    for (const e of nextEntities) {
      if (e.type === 'point' && e.layer === destLayer) {
        existingPoints.push({ x: e.position.x, y: e.position.y });
      }
    }

    const snapLimit = Math.min(0.65, maxRadius);
    for (const sample of texts) {
      const anchor = sample.anchors[sample.anchors.length - 1] ?? sample.anchors[0];
      const snapped = snapTextAnchorToLayerGeometry(
        nextEntities,
        targetLayer,
        anchor,
        snapLimit,
      );

      // Skip if a PointEntity already exists at this snapped XYZ location (within 0.2 units)
      const alreadyHasPoint = existingPoints.some(
        (p) => Math.hypot(p.x - snapped.x, p.y - snapped.y) <= 0.2,
      );
      if (alreadyHasPoint) continue;

      const h = (nextHandle++).toString(16).toUpperCase();
      const pt: PointEntity = {
        id: `e_${h}_zpt`,
        handle: h,
        layer: destLayer,
        color: BY_LAYER,
        linetype: 'ByLayer',
        lineweight: -1,
        type: 'point',
        position: { x: snapped.x, y: snapped.y, z: sample.z },
        zSourceLayer: sample.layer,
        zSourceText: sample.rawText,
        zSourceDistance: snapped.dist,
      };
      nextEntities.push(pt);
      existingPoints.push({ x: snapped.x, y: snapped.y });
      usedTextIds.add(sample.id);
      pointsCreated += 1;
      recordZ(sample.z);
    }
  }

  return {
    drawing: {
      ...drawing,
      entities: nextEntities,
      nextHandle,
      dirty: drawing.dirty || pointsUpdated > 0 || verticesUpdated > 0 || pointsCreated > 0,
    },
    pointsUpdated,
    verticesUpdated,
    pointsCreated,
    unmatchedPoints,
    matchedTexts: usedTextIds.size,
    totalTexts: texts.length,
    minZ: Number.isFinite(minZ) ? minZ : null,
    maxZ: Number.isFinite(maxZ) ? maxZ : null,
  };
}
