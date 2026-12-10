import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  cadBreaklines,
  cadDelaunayTriangles,
  cadDrawings,
  cadEntities,
  cadLayers,
  cadPoints,
} from './schema.ts';
import type { CadColor } from '../cad/color.ts';
import type { BreaklineFeature, DelaunayTriangle } from '../cad/delaunay.ts';
import type {
  DimStyle,
  Drawing,
  Entity,
  Layer,
  LinetypeName,
  PointEntity,
  Vec2,
  Vec3,
} from '../cad/types.ts';

export interface SavedDrawingSummary {
  id: number;
  name: string;
  currentLayer: string;
  units: string;
  layerCount: number;
  pointCount: number;
  lineCount: number;
  entityCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface SaveDrawingResult {
  drawing: SavedDrawingSummary;
  layersSaved: number;
  pointsSaved: number;
  entitiesSaved: number;
}

function safeNum(n: unknown, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function fmtCoord(x: number, y: number, z = 0): string {
  return `${safeNum(x)} ${safeNum(y)} ${safeNum(z)}`;
}

function pointEwkt(x: number, y: number, z = 0): string {
  return `SRID=0;POINT Z (${fmtCoord(x, y, z)})`;
}

function sampleCircleCoords(
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rotation: number,
  startAngle: number,
  endAngle: number,
  closed: boolean,
  segments = 32,
): string[] {
  let sweep = endAngle - startAngle;
  if (closed) {
    sweep = Math.PI * 2;
  } else if (sweep <= 0) {
    sweep += Math.PI * 2;
  }
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  const coords: string[] = [];
  const steps = Math.max(8, segments);
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (sweep * i) / steps;
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    const wx = cx + lx * cosR - ly * sinR;
    const wy = cy + lx * sinR + ly * cosR;
    coords.push(fmtCoord(wx, wy, cz));
  }
  if (closed && coords.length > 0) {
    coords[coords.length - 1] = coords[0];
  }
  return coords;
}

function entityToEwkt(entity: Entity): string | null {
  switch (entity.type) {
    case 'point':
      return pointEwkt(entity.position.x, entity.position.y, entity.position.z);
    case 'line':
      return `SRID=0;LINESTRING Z (${fmtCoord(entity.p1.x, entity.p1.y, entity.p1.z ?? 0)}, ${fmtCoord(entity.p2.x, entity.p2.y, entity.p2.z ?? 0)})`;
    case 'lwpolyline': {
      if (entity.vertices.length === 0) return null;
      if (entity.vertices.length === 1) {
        const v = entity.vertices[0];
        return pointEwkt(v.x, v.y, v.z ?? 0);
      }
      const pts = entity.vertices.map((v) => fmtCoord(v.x, v.y, v.z ?? 0));
      if (entity.closed && pts.length >= 2) {
        pts.push(pts[0]);
      }
      return `SRID=0;LINESTRING Z (${pts.join(', ')})`;
    }
    case 'arc': {
      const coords = sampleCircleCoords(
        entity.center.x,
        entity.center.y,
        entity.center.z ?? 0,
        entity.radius,
        entity.radius,
        0,
        entity.startAngle,
        entity.endAngle,
        false,
        24,
      );
      return `SRID=0;LINESTRING Z (${coords.join(', ')})`;
    }
    case 'circle': {
      const coords = sampleCircleCoords(
        entity.center.x,
        entity.center.y,
        entity.center.z ?? 0,
        entity.radius,
        entity.radius,
        0,
        0,
        Math.PI * 2,
        true,
        36,
      );
      return `SRID=0;LINESTRING Z (${coords.join(', ')})`;
    }
    case 'ellipse': {
      const coords = sampleCircleCoords(
        entity.center.x,
        entity.center.y,
        entity.center.z ?? 0,
        entity.rx,
        entity.ry,
        entity.rotation,
        0,
        Math.PI * 2,
        true,
        36,
      );
      return `SRID=0;LINESTRING Z (${coords.join(', ')})`;
    }
    case 'hatch': {
      if (entity.vertices.length < 3) return null;
      const ring = entity.vertices.map((v: Vec2) => fmtCoord(v.x, v.y, v.z ?? 0));
      ring.push(ring[0]);
      return `SRID=0;POLYGON Z ((${ring.join(', ')}))`;
    }
    case 'text':
    case 'mtext':
      return pointEwkt(entity.insert.x, entity.insert.y, entity.insert.z ?? 0);
    case 'dimension':
      return `SRID=0;LINESTRING Z (${fmtCoord(entity.p1.x, entity.p1.y, entity.p1.z ?? 0)}, ${fmtCoord(entity.p2.x, entity.p2.y, entity.p2.z ?? 0)})`;
    default:
      return null;
  }
}

function isLineLikeEntity(e: Entity): boolean {
  return (
    e.type === 'line' ||
    e.type === 'lwpolyline' ||
    e.type === 'arc' ||
    e.type === 'circle' ||
    e.type === 'ellipse'
  );
}

export async function saveDrawingToPostgres(
  userUid: string,
  drawing: Drawing,
  existingDrawingId?: number,
): Promise<SaveDrawingResult> {
  try {
    return await db.transaction(async (tx) => {
      const pointEntities = drawing.entities.filter((e): e is PointEntity => e.type === 'point');
      const otherEntities = drawing.entities.filter((e) => e.type !== 'point');
      const lineCount = otherEntities.filter(isLineLikeEntity).length;
      const now = new Date();

      let drawingRow: SavedDrawingSummary;

      if (existingDrawingId !== undefined) {
        const existing = await tx
          .select()
          .from(cadDrawings)
          .where(and(eq(cadDrawings.id, existingDrawingId), eq(cadDrawings.userUid, userUid)));

        if (existing.length === 0) {
          throw new Error('NOT_FOUND');
        }

        const [updated] = await tx
          .update(cadDrawings)
          .set({
            name: drawing.name,
            currentLayer: drawing.currentLayer,
            units: drawing.units,
            ltscale: safeNum(drawing.ltscale, 1),
            dimStyleJson: drawing.dimStyle,
            layerCount: drawing.layers.length,
            pointCount: pointEntities.length,
            lineCount,
            entityCount: drawing.entities.length,
            updatedAt: now,
          })
          .where(and(eq(cadDrawings.id, existingDrawingId), eq(cadDrawings.userUid, userUid)))
          .returning();

        await tx.delete(cadPoints).where(eq(cadPoints.drawingId, existingDrawingId));
        await tx.delete(cadEntities).where(eq(cadEntities.drawingId, existingDrawingId));
        await tx.delete(cadLayers).where(eq(cadLayers.drawingId, existingDrawingId));

        drawingRow = updated;
      } else {
        const [inserted] = await tx
          .insert(cadDrawings)
          .values({
            userUid,
            name: drawing.name,
            currentLayer: drawing.currentLayer,
            units: drawing.units,
            ltscale: safeNum(drawing.ltscale, 1),
            dimStyleJson: drawing.dimStyle,
            layerCount: drawing.layers.length,
            pointCount: pointEntities.length,
            lineCount,
            entityCount: drawing.entities.length,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        drawingRow = inserted;
      }

      const layerStats = new Map<string, { pts: number; lines: number; total: number }>();
      for (const e of drawing.entities) {
        const st = layerStats.get(e.layer) ?? { pts: 0, lines: 0, total: 0 };
        st.total += 1;
        if (e.type === 'point') st.pts += 1;
        else if (isLineLikeEntity(e)) st.lines += 1;
        layerStats.set(e.layer, st);
      }

      const layerMap = new Map<string, { id: number; linetype: string }>();

      if (drawing.layers.length > 0) {
        const insertedLayers = await tx
          .insert(cadLayers)
          .values(
            drawing.layers.map((l) => {
              const st = layerStats.get(l.name) ?? { pts: 0, lines: 0, total: 0 };
              return {
                drawingId: drawingRow.id,
                name: l.name,
                colorJson: l.color,
                linetype: l.linetype,
                lineweight: safeNum(l.lineweight, 25),
                isOn: Boolean(l.on),
                frozen: Boolean(l.frozen),
                locked: Boolean(l.locked),
                pointCount: st.pts,
                lineCount: st.lines,
                entityCount: st.total,
              };
            }),
          )
          .returning();

        for (const row of insertedLayers) {
          layerMap.set(row.name, { id: row.id, linetype: row.linetype });
        }
      }

      // Insert 3D XYZ points in chunks to stay well under PostgreSQL parameter limits
      const CHUNK_SIZE = 200;
      for (let i = 0; i < pointEntities.length; i += CHUNK_SIZE) {
        const slice = pointEntities.slice(i, i + CHUNK_SIZE);
        await tx.insert(cadPoints).values(
          slice.map((pt) => {
            const layerInfo = layerMap.get(pt.layer);
            const effectiveLt =
              pt.linetype === 'ByLayer' ? (layerInfo?.linetype ?? 'Continuous') : pt.linetype;
            const x = safeNum(pt.position.x);
            const y = safeNum(pt.position.y);
            const z = safeNum(pt.position.z);
            return {
              drawingId: drawingRow.id,
              layerId: layerInfo?.id ?? null,
              layerName: pt.layer,
              entityId: pt.id,
              handle: pt.handle,
              linetype: pt.linetype,
              effectiveLinetype: effectiveLt,
              lineweight: safeNum(pt.lineweight, -1),
              colorJson: pt.color,
              x,
              y,
              z,
              geom: pointEwkt(x, y, z),
              markerSize: pt.markerSize !== undefined ? safeNum(pt.markerSize) : null,
              zSourceLayer: pt.zSourceLayer ?? null,
              zSourceText: pt.zSourceText ?? null,
              zSourceDistance:
                pt.zSourceDistance !== undefined ? safeNum(pt.zSourceDistance) : null,
            };
          }),
        );
      }

      // Insert lines, polylines, arcs, circles, hatches, texts, dimensions with PostGIS 3D geometry & linetype
      for (let i = 0; i < otherEntities.length; i += CHUNK_SIZE) {
        const slice = otherEntities.slice(i, i + CHUNK_SIZE);
        await tx.insert(cadEntities).values(
          slice.map((ent) => {
            const layerInfo = layerMap.get(ent.layer);
            const effectiveLt =
              ent.linetype === 'ByLayer' ? (layerInfo?.linetype ?? 'Continuous') : ent.linetype;
            return {
              drawingId: drawingRow.id,
              layerId: layerInfo?.id ?? null,
              layerName: ent.layer,
              entityId: ent.id,
              handle: ent.handle,
              entityType: ent.type,
              linetype: ent.linetype,
              effectiveLinetype: effectiveLt,
              lineweight: safeNum(ent.lineweight, -1),
              colorJson: ent.color,
              geom: entityToEwkt(ent),
              payloadJson: ent,
            };
          }),
        );
      }

      return {
        drawing: drawingRow,
        layersSaved: drawing.layers.length,
        pointsSaved: pointEntities.length,
        entitiesSaved: otherEntities.length,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      throw error;
    }
    console.error('Failed to save drawing to PostgreSQL/PostGIS:', error);
    throw new Error('Could not save drawing to database. Please try again.', { cause: error });
  }
}

export async function listUserDrawings(userUid: string): Promise<SavedDrawingSummary[]> {
  try {
    return await db
      .select({
        id: cadDrawings.id,
        name: cadDrawings.name,
        currentLayer: cadDrawings.currentLayer,
        units: cadDrawings.units,
        layerCount: cadDrawings.layerCount,
        pointCount: cadDrawings.pointCount,
        lineCount: cadDrawings.lineCount,
        entityCount: cadDrawings.entityCount,
        createdAt: cadDrawings.createdAt,
        updatedAt: cadDrawings.updatedAt,
      })
      .from(cadDrawings)
      .where(eq(cadDrawings.userUid, userUid))
      .orderBy(desc(cadDrawings.updatedAt));
  } catch (error) {
    console.error('Failed to list saved drawings:', error);
    throw new Error('Could not load saved drawings list.', { cause: error });
  }
}

export async function loadDrawingFromPostgres(
  userUid: string,
  drawingId: number,
): Promise<{ id: number; drawing: Drawing } | null> {
  try {
    const [head] = await db
      .select()
      .from(cadDrawings)
      .where(and(eq(cadDrawings.id, drawingId), eq(cadDrawings.userUid, userUid)));

    if (!head) return null;

    const [layerRows, pointRows, entityRows] = await Promise.all([
      db.select().from(cadLayers).where(eq(cadLayers.drawingId, drawingId)),
      db.select().from(cadPoints).where(eq(cadPoints.drawingId, drawingId)),
      db.select().from(cadEntities).where(eq(cadEntities.drawingId, drawingId)),
    ]);

    const validLayerLinetypes = new Set<Layer['linetype']>([
      'Continuous',
      'CENTER',
      'HIDDEN',
      'DASHED',
      'DASHDOT',
    ]);
    const layers: Layer[] = layerRows.map((l) => ({
      name: l.name,
      color: l.colorJson as CadColor,
      linetype: validLayerLinetypes.has(l.linetype as Layer['linetype'])
        ? (l.linetype as Layer['linetype'])
        : 'Continuous',
      lineweight: l.lineweight,
      on: l.isOn,
      frozen: l.frozen,
      locked: l.locked,
    }));

    const points: PointEntity[] = pointRows.map((p) => ({
      id: p.entityId,
      handle: p.handle,
      layer: p.layerName,
      color: p.colorJson as CadColor,
      linetype: p.linetype as LinetypeName,
      lineweight: p.lineweight,
      type: 'point',
      position: { x: p.x, y: p.y, z: p.z },
      ...(p.markerSize !== null ? { markerSize: p.markerSize } : {}),
      ...(p.zSourceLayer !== null ? { zSourceLayer: p.zSourceLayer } : {}),
      ...(p.zSourceText !== null ? { zSourceText: p.zSourceText } : {}),
      ...(p.zSourceDistance !== null ? { zSourceDistance: p.zSourceDistance } : {}),
    }));

    const others: Entity[] = entityRows.map((row) => row.payloadJson as Entity);
    const allEntities: Entity[] = [...points, ...others];

    let maxHandle = 0x100;
    for (const e of allEntities) {
      const parsed = Number.parseInt(e.handle, 16);
      if (Number.isFinite(parsed) && parsed >= maxHandle) {
        maxHandle = parsed + 1;
      }
    }

    return {
      id: head.id,
      drawing: {
        name: head.name,
        layers:
          layers.length > 0
            ? layers
            : [
                {
                  name: '0',
                  color: { kind: 'index', value: 7 },
                  linetype: 'Continuous',
                  lineweight: 25,
                  on: true,
                  frozen: false,
                  locked: false,
                },
              ],
        currentLayer: head.currentLayer,
        entities: allEntities,
        dimStyle: head.dimStyleJson as DimStyle,
        ltscale: head.ltscale,
        units: head.units === 'imperial' ? 'imperial' : 'metric',
        nextHandle: maxHandle,
        dirty: false,
      },
    };
  } catch (error) {
    console.error('Failed to load drawing from PostgreSQL/PostGIS:', error);
    throw new Error('Could not load saved drawing.', { cause: error });
  }
}

export async function deleteDrawingFromPostgres(
  userUid: string,
  drawingId: number,
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(cadDrawings)
      .where(and(eq(cadDrawings.id, drawingId), eq(cadDrawings.userUid, userUid)))
      .returning({ id: cadDrawings.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete drawing:', error);
    throw new Error('Could not delete saved drawing.', { cause: error });
  }
}

export interface SaveDelaunayInput {
  drawingId?: number | null;
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
  triangles: DelaunayTriangle[];
}

export interface SavedDelaunayMeshSummary {
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
  triangleCount: number;
  totalArea2d: number;
  totalArea3d: number;
  minZ: number;
  maxZ: number;
  updatedAt: Date;
}

export interface SaveDelaunayResult {
  savedCount: number;
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
  totalArea2d: number;
  totalArea3d: number;
  minZ: number | null;
  maxZ: number | null;
}

function trianglePolygonZEwkt(tri: DelaunayTriangle): string {
  const c1 = fmtCoord(tri.p1.x, tri.p1.y, tri.p1.z);
  const c2 = fmtCoord(tri.p2.x, tri.p2.y, tri.p2.z);
  const c3 = fmtCoord(tri.p3.x, tri.p3.y, tri.p3.z);
  return `SRID=0;POLYGON Z ((${c1}, ${c2}, ${c3}, ${c1}))`;
}

export async function saveDelaunayTrianglesToPostgres(
  userUid: string,
  input: SaveDelaunayInput,
): Promise<SaveDelaunayResult> {
  try {
    return await db.transaction(async (tx) => {
      let verifiedDrawingId: number | null = null;
      if (input.drawingId !== undefined && input.drawingId !== null) {
        const owned = await tx
          .select({ id: cadDrawings.id })
          .from(cadDrawings)
          .where(and(eq(cadDrawings.id, input.drawingId), eq(cadDrawings.userUid, userUid)));
        if (owned.length === 0) {
          throw new Error('NOT_FOUND');
        }
        verifiedDrawingId = owned[0].id;
      }

      // Replace previous triangles for this user + drawingName + outputLayer
      await tx
        .delete(cadDelaunayTriangles)
        .where(
          and(
            eq(cadDelaunayTriangles.userUid, userUid),
            eq(cadDelaunayTriangles.drawingName, input.drawingName),
            eq(cadDelaunayTriangles.outputLayer, input.outputLayer),
          ),
        );

      const now = new Date();
      let totalArea2d = 0;
      let totalArea3d = 0;
      let minZ = Infinity;
      let maxZ = -Infinity;

      const CHUNK_SIZE = 150;
      for (let i = 0; i < input.triangles.length; i += CHUNK_SIZE) {
        const slice = input.triangles.slice(i, i + CHUNK_SIZE);
        await tx.insert(cadDelaunayTriangles).values(
          slice.map((tri) => {
            const area2d = safeNum(tri.area2d);
            const area3d = safeNum(tri.area3d);
            const zMin = safeNum(tri.zMin);
            const zMax = safeNum(tri.zMax);
            totalArea2d += area2d;
            totalArea3d += area3d;
            if (zMin < minZ) minZ = zMin;
            if (zMax > maxZ) maxZ = zMax;

            return {
              userUid,
              drawingId: verifiedDrawingId,
              drawingName: input.drawingName,
              sourceLayer: input.sourceLayer,
              outputLayer: input.outputLayer,
              triangleIndex: tri.index,
              handle: tri.handle,
              p1x: safeNum(tri.p1.x),
              p1y: safeNum(tri.p1.y),
              p1z: safeNum(tri.p1.z),
              p2x: safeNum(tri.p2.x),
              p2y: safeNum(tri.p2.y),
              p2z: safeNum(tri.p2.z),
              p3x: safeNum(tri.p3.x),
              p3y: safeNum(tri.p3.y),
              p3z: safeNum(tri.p3.z),
              area2d,
              area3d,
              slopePercent: safeNum(tri.slopePercent),
              zMin,
              zMax,
              zAvg: safeNum(tri.zAvg),
              geom: trianglePolygonZEwkt(tri),
              createdAt: now,
            };
          }),
        );
      }

      return {
        savedCount: input.triangles.length,
        drawingName: input.drawingName,
        sourceLayer: input.sourceLayer,
        outputLayer: input.outputLayer,
        totalArea2d,
        totalArea3d,
        minZ: Number.isFinite(minZ) ? minZ : null,
        maxZ: Number.isFinite(maxZ) ? maxZ : null,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      throw error;
    }
    console.error('Failed to save Delaunay triangles to PostgreSQL/PostGIS:', error);
    throw new Error('Could not save Delaunay triangles to database. Please try again.', {
      cause: error,
    });
  }
}

export async function listUserDelaunayMeshes(userUid: string): Promise<SavedDelaunayMeshSummary[]> {
  try {
    const rows = await db
      .select({
        drawingName: cadDelaunayTriangles.drawingName,
        sourceLayer: cadDelaunayTriangles.sourceLayer,
        outputLayer: cadDelaunayTriangles.outputLayer,
        area2d: cadDelaunayTriangles.area2d,
        area3d: cadDelaunayTriangles.area3d,
        zMin: cadDelaunayTriangles.zMin,
        zMax: cadDelaunayTriangles.zMax,
        createdAt: cadDelaunayTriangles.createdAt,
      })
      .from(cadDelaunayTriangles)
      .where(eq(cadDelaunayTriangles.userUid, userUid))
      .orderBy(desc(cadDelaunayTriangles.createdAt));

    const map = new Map<string, SavedDelaunayMeshSummary>();
    for (const r of rows) {
      const key = `${r.drawingName}::${r.outputLayer}`;
      const cur = map.get(key);
      if (!cur) {
        map.set(key, {
          drawingName: r.drawingName,
          sourceLayer: r.sourceLayer,
          outputLayer: r.outputLayer,
          triangleCount: 1,
          totalArea2d: r.area2d,
          totalArea3d: r.area3d,
          minZ: r.zMin,
          maxZ: r.zMax,
          updatedAt: r.createdAt,
        });
      } else {
        cur.triangleCount += 1;
        cur.totalArea2d += r.area2d;
        cur.totalArea3d += r.area3d;
        if (r.zMin < cur.minZ) cur.minZ = r.zMin;
        if (r.zMax > cur.maxZ) cur.maxZ = r.zMax;
        if (r.createdAt > cur.updatedAt) cur.updatedAt = r.createdAt;
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
  } catch (error) {
    console.error('Failed to list Delaunay meshes:', error);
    throw new Error('Could not load saved Delaunay meshes.', { cause: error });
  }
}

export async function loadDelaunayTrianglesFromPostgres(
  userUid: string,
  drawingName: string,
  outputLayer: string,
): Promise<DelaunayTriangle[]> {
  try {
    const rows = await db
      .select()
      .from(cadDelaunayTriangles)
      .where(
        and(
          eq(cadDelaunayTriangles.userUid, userUid),
          eq(cadDelaunayTriangles.drawingName, drawingName),
          eq(cadDelaunayTriangles.outputLayer, outputLayer),
        ),
      )
      .orderBy(asc(cadDelaunayTriangles.triangleIndex));

    return rows.map((r) => {
      const e1 = Math.hypot(r.p2x - r.p1x, r.p2y - r.p1y);
      const e2 = Math.hypot(r.p3x - r.p2x, r.p3y - r.p2y);
      const e3 = Math.hypot(r.p1x - r.p3x, r.p1y - r.p3y);
      return {
        index: r.triangleIndex,
        handle: r.handle,
        p1: { x: r.p1x, y: r.p1y, z: r.p1z },
        p2: { x: r.p2x, y: r.p2y, z: r.p2z },
        p3: { x: r.p3x, y: r.p3y, z: r.p3z },
        area2d: r.area2d,
        area3d: r.area3d,
        slopePercent: r.slopePercent,
        zMin: r.zMin,
        zMax: r.zMax,
        zAvg: r.zAvg,
        maxEdgeLength: Math.max(e1, e2, e3),
      };
    });
  } catch (error) {
    console.error('Failed to load Delaunay triangles:', error);
    throw new Error('Could not load Delaunay triangles.', { cause: error });
  }
}

export interface SaveBreaklinesInput {
  drawingId?: number | null;
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
  breaklines: BreaklineFeature[];
}

export interface SavedBreaklineSetSummary {
  drawingName: string;
  sourceLayer: string;
  outputLayer: string;
  breaklineCount: number;
  totalSegments: number;
  totalLength2d: number;
  totalLength3d: number;
  minZ: number;
  maxZ: number;
  updatedAt: Date;
}

export interface SaveBreaklinesResult {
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

function breaklineLineStringZEwkt(bl: BreaklineFeature): string {
  const coords = bl.vertices.map((v) => fmtCoord(v.x, v.y, v.z));
  if (bl.closed && coords.length >= 2) {
    coords.push(coords[0]);
  }
  return `SRID=0;LINESTRING Z (${coords.join(', ')})`;
}

export async function saveBreaklinesToPostgres(
  userUid: string,
  input: SaveBreaklinesInput,
): Promise<SaveBreaklinesResult> {
  try {
    return await db.transaction(async (tx) => {
      let verifiedDrawingId: number | null = null;
      if (input.drawingId !== undefined && input.drawingId !== null) {
        const owned = await tx
          .select({ id: cadDrawings.id })
          .from(cadDrawings)
          .where(and(eq(cadDrawings.id, input.drawingId), eq(cadDrawings.userUid, userUid)));
        if (owned.length === 0) {
          throw new Error('NOT_FOUND');
        }
        verifiedDrawingId = owned[0].id;
      }

      // Replace previous breaklines for this user + drawingName + outputLayer
      await tx
        .delete(cadBreaklines)
        .where(
          and(
            eq(cadBreaklines.userUid, userUid),
            eq(cadBreaklines.drawingName, input.drawingName),
            eq(cadBreaklines.outputLayer, input.outputLayer),
          ),
        );

      const now = new Date();
      let totalSegments = 0;
      let totalLength2d = 0;
      let totalLength3d = 0;
      let minZ = Infinity;
      let maxZ = -Infinity;

      const CHUNK_SIZE = 150;
      for (let i = 0; i < input.breaklines.length; i += CHUNK_SIZE) {
        const slice = input.breaklines.slice(i, i + CHUNK_SIZE);
        await tx.insert(cadBreaklines).values(
          slice.map((bl) => {
            const length2d = safeNum(bl.length2d);
            const length3d = safeNum(bl.length3d);
            const zMin = safeNum(bl.zMin);
            const zMax = safeNum(bl.zMax);
            const segCount = Math.max(1, Math.trunc(safeNum(bl.segmentCount, 1)));
            totalSegments += segCount;
            totalLength2d += length2d;
            totalLength3d += length3d;
            if (zMin < minZ) minZ = zMin;
            if (zMax > maxZ) maxZ = zMax;

            const safeVertices: Vec3[] = bl.vertices.map((v) => ({
              x: safeNum(v.x),
              y: safeNum(v.y),
              z: safeNum(v.z),
            }));

            return {
              userUid,
              drawingId: verifiedDrawingId,
              drawingName: input.drawingName,
              sourceLayer: input.sourceLayer,
              outputLayer: input.outputLayer,
              breaklineIndex: bl.index,
              handle: bl.handle,
              sourceHandle: bl.sourceHandle,
              sourceType: bl.sourceType,
              closed: Boolean(bl.closed),
              vertexCount: safeVertices.length,
              segmentCount: segCount,
              length2d,
              length3d,
              zMin,
              zMax,
              verticesJson: safeVertices,
              geom: breaklineLineStringZEwkt({ ...bl, vertices: safeVertices }),
              createdAt: now,
            };
          }),
        );
      }

      return {
        savedCount: input.breaklines.length,
        totalSegments,
        totalLength2d,
        totalLength3d,
        minZ: Number.isFinite(minZ) ? minZ : null,
        maxZ: Number.isFinite(maxZ) ? maxZ : null,
        drawingName: input.drawingName,
        sourceLayer: input.sourceLayer,
        outputLayer: input.outputLayer,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      throw error;
    }
    console.error('Failed to save breaklines to PostgreSQL/PostGIS:', error);
    throw new Error('Could not save break lines to database. Please try again.', { cause: error });
  }
}

export async function listUserBreaklineSets(userUid: string): Promise<SavedBreaklineSetSummary[]> {
  try {
    const rows = await db
      .select({
        drawingName: cadBreaklines.drawingName,
        sourceLayer: cadBreaklines.sourceLayer,
        outputLayer: cadBreaklines.outputLayer,
        segmentCount: cadBreaklines.segmentCount,
        length2d: cadBreaklines.length2d,
        length3d: cadBreaklines.length3d,
        zMin: cadBreaklines.zMin,
        zMax: cadBreaklines.zMax,
        createdAt: cadBreaklines.createdAt,
      })
      .from(cadBreaklines)
      .where(eq(cadBreaklines.userUid, userUid))
      .orderBy(desc(cadBreaklines.createdAt));

    const map = new Map<string, SavedBreaklineSetSummary>();
    for (const r of rows) {
      const key = `${r.drawingName}::${r.outputLayer}`;
      const cur = map.get(key);
      if (!cur) {
        map.set(key, {
          drawingName: r.drawingName,
          sourceLayer: r.sourceLayer,
          outputLayer: r.outputLayer,
          breaklineCount: 1,
          totalSegments: r.segmentCount,
          totalLength2d: r.length2d,
          totalLength3d: r.length3d,
          minZ: r.zMin,
          maxZ: r.zMax,
          updatedAt: r.createdAt,
        });
      } else {
        cur.breaklineCount += 1;
        cur.totalSegments += r.segmentCount;
        cur.totalLength2d += r.length2d;
        cur.totalLength3d += r.length3d;
        if (r.zMin < cur.minZ) cur.minZ = r.zMin;
        if (r.zMax > cur.maxZ) cur.maxZ = r.zMax;
        if (r.createdAt > cur.updatedAt) cur.updatedAt = r.createdAt;
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
  } catch (error) {
    console.error('Failed to list breakline sets:', error);
    throw new Error('Could not load saved break lines.', { cause: error });
  }
}

export async function loadBreaklinesFromPostgres(
  userUid: string,
  drawingName: string,
  outputLayer: string,
): Promise<BreaklineFeature[]> {
  try {
    const rows = await db
      .select()
      .from(cadBreaklines)
      .where(
        and(
          eq(cadBreaklines.userUid, userUid),
          eq(cadBreaklines.drawingName, drawingName),
          eq(cadBreaklines.outputLayer, outputLayer),
        ),
      )
      .orderBy(asc(cadBreaklines.breaklineIndex));

    return rows.map((r) => ({
      index: r.breaklineIndex,
      handle: r.handle,
      sourceHandle: r.sourceHandle,
      sourceType: r.sourceType === 'lwpolyline' ? 'lwpolyline' : 'line',
      sourceLayer: r.sourceLayer,
      closed: r.closed,
      vertices: Array.isArray(r.verticesJson) ? (r.verticesJson as Vec3[]) : [],
      segmentCount: r.segmentCount,
      length2d: r.length2d,
      length3d: r.length3d,
      zMin: r.zMin,
      zMax: r.zMax,
    }));
  } catch (error) {
    console.error('Failed to load breaklines:', error);
    throw new Error('Could not load saved break lines.', { cause: error });
  }
}
