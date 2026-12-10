import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { z } from 'zod';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  deleteDrawingFromPostgres,
  listUserBreaklineSets,
  listUserDelaunayMeshes,
  listUserDrawings,
  loadBreaklinesFromPostgres,
  loadDelaunayTrianglesFromPostgres,
  loadDrawingFromPostgres,
  saveBreaklinesToPostgres,
  saveDelaunayTrianglesToPostgres,
  saveDrawingToPostgres,
} from './src/db/cadRepository.ts';
import type { Drawing } from './src/cad/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const colorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('byLayer') }),
  z.object({ kind: z.literal('index'), value: z.number().int().min(0).max(255) }),
  z.object({
    kind: z.literal('rgb'),
    r: z.number().int().min(0).max(255),
    g: z.number().int().min(0).max(255),
    b: z.number().int().min(0).max(255),
  }),
]);

const layerSchema = z.object({
  name: z.string().min(1).max(256),
  color: colorSchema,
  linetype: z.string().min(1).max(64),
  lineweight: z.number().finite(),
  on: z.boolean(),
  frozen: z.boolean(),
  locked: z.boolean(),
});

const dimStyleSchema = z.object({
  arrowSize: z.number().finite().positive(),
  textHeight: z.number().finite().positive(),
  decimals: z.number().int().min(0).max(8),
  textGap: z.number().finite(),
  extOffset: z.number().finite(),
  extExtend: z.number().finite(),
});

const saveDrawingPayloadSchema = z.object({
  drawingId: z.number().int().positive().optional(),
  drawing: z.object({
    name: z.string().trim().min(1).max(256),
    layers: z.array(layerSchema).min(1).max(2000),
    currentLayer: z.string().min(1).max(256),
    entities: z.array(z.record(z.string(), z.unknown())).max(50000),
    dimStyle: dimStyleSchema,
    ltscale: z.number().finite().positive(),
    units: z.enum(['imperial', 'metric']),
    nextHandle: z.number().int().nonnegative(),
    dirty: z.boolean().optional(),
  }),
});

const vec3Schema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});

const delaunayTriangleSchema = z.object({
  index: z.number().int().nonnegative(),
  handle: z.string().min(1).max(32),
  p1: vec3Schema,
  p2: vec3Schema,
  p3: vec3Schema,
  area2d: z.number().finite().nonnegative(),
  area3d: z.number().finite().nonnegative(),
  slopePercent: z.number().finite().nonnegative(),
  zMin: z.number().finite(),
  zMax: z.number().finite(),
  zAvg: z.number().finite(),
  maxEdgeLength: z.number().finite().nonnegative(),
});

const saveDelaunayPayloadSchema = z.object({
  drawingId: z.number().int().positive().nullable().optional(),
  drawingName: z.string().trim().min(1).max(256),
  sourceLayer: z.string().trim().min(1).max(256),
  outputLayer: z.string().trim().min(1).max(256),
  triangles: z.array(delaunayTriangleSchema).min(1).max(50000),
});

const breaklineFeatureSchema = z.object({
  index: z.number().int().nonnegative(),
  handle: z.string().min(1).max(32),
  sourceHandle: z.string().min(1).max(32),
  sourceType: z.enum(['line', 'lwpolyline']),
  sourceLayer: z.string().trim().min(1).max(256),
  closed: z.boolean(),
  vertices: z.array(vec3Schema).min(2).max(10000),
  segmentCount: z.number().int().positive(),
  length2d: z.number().finite().nonnegative(),
  length3d: z.number().finite().nonnegative(),
  zMin: z.number().finite(),
  zMax: z.number().finite(),
});

const saveBreaklinesPayloadSchema = z.object({
  drawingId: z.number().int().positive().nullable().optional(),
  drawingName: z.string().trim().min(1).max(256),
  sourceLayer: z.string().trim().min(1).max(256),
  outputLayer: z.string().trim().min(1).max(256),
  breaklines: z.array(breaklineFeatureSchema).min(1).max(20000),
});

function parseIdParam(raw: unknown): number | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Protected CAD drawings endpoints (PostgreSQL + PostGIS)
  app.get('/api/drawings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const drawings = await listUserDrawings(req.user!.uid);
      res.json({ drawings });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to list drawings';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/drawings/:id', requireAuth, async (req: AuthRequest, res) => {
    const drawingId = parseIdParam(req.params.id);
    if (!drawingId) {
      res.status(400).json({ error: 'Invalid drawing ID.' });
      return;
    }

    try {
      const result = await loadDrawingFromPostgres(req.user!.uid, drawingId);
      if (!result) {
        res.status(404).json({ error: 'Saved drawing not found.' });
        return;
      }
      res.json(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to load drawing';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/drawings', requireAuth, async (req: AuthRequest, res) => {
    const parsed = saveDrawingPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid drawing payload.' });
      return;
    }

    try {
      const saved = await saveDrawingToPostgres(
        req.user!.uid,
        parsed.data.drawing as unknown as Drawing,
        parsed.data.drawingId,
      );
      res.status(parsed.data.drawingId ? 200 : 201).json(saved);
    } catch (error) {
      if (error instanceof Error && error.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Drawing not found or access denied.' });
        return;
      }
      const msg = error instanceof Error ? error.message : 'Failed to save drawing';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/drawings/:id', requireAuth, async (req: AuthRequest, res) => {
    const drawingId = parseIdParam(req.params.id);
    if (!drawingId) {
      res.status(400).json({ error: 'Invalid drawing ID.' });
      return;
    }

    try {
      const deleted = await deleteDrawingFromPostgres(req.user!.uid, drawingId);
      if (!deleted) {
        res.status(404).json({ error: 'Saved drawing not found.' });
        return;
      }
      res.json({ deleted: true, id: drawingId });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to delete drawing';
      res.status(500).json({ error: msg });
    }
  });

  // Protected Delaunay 3D triangle mesh endpoints (PostgreSQL + PostGIS PolygonZ)
  app.get('/api/delaunay', requireAuth, async (req: AuthRequest, res) => {
    try {
      const meshes = await listUserDelaunayMeshes(req.user!.uid);
      res.json({ meshes });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to list Delaunay meshes';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/delaunay/triangles', requireAuth, async (req: AuthRequest, res) => {
    const drawingName = typeof req.query.drawingName === 'string' ? req.query.drawingName.trim() : '';
    const outputLayer = typeof req.query.outputLayer === 'string' ? req.query.outputLayer.trim() : '';
    if (!drawingName || !outputLayer) {
      res.status(400).json({ error: 'drawingName and outputLayer query parameters are required.' });
      return;
    }
    try {
      const triangles = await loadDelaunayTrianglesFromPostgres(
        req.user!.uid,
        drawingName,
        outputLayer,
      );
      res.json({ drawingName, outputLayer, triangles });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to load Delaunay triangles';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/delaunay', requireAuth, async (req: AuthRequest, res) => {
    const parsed = saveDelaunayPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Delaunay triangles payload.' });
      return;
    }

    try {
      const result = await saveDelaunayTrianglesToPostgres(req.user!.uid, parsed.data);
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Referenced drawing not found or access denied.' });
        return;
      }
      const msg = error instanceof Error ? error.message : 'Failed to save Delaunay triangles';
      res.status(500).json({ error: msg });
    }
  });

  // Protected 3D breaklines endpoints (PostgreSQL + PostGIS LineStringZ)
  app.get('/api/breaklines', requireAuth, async (req: AuthRequest, res) => {
    try {
      const breaklineSets = await listUserBreaklineSets(req.user!.uid);
      res.json({ breaklineSets });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to list break lines';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/breaklines/items', requireAuth, async (req: AuthRequest, res) => {
    const drawingName = typeof req.query.drawingName === 'string' ? req.query.drawingName.trim() : '';
    const outputLayer = typeof req.query.outputLayer === 'string' ? req.query.outputLayer.trim() : '';
    if (!drawingName || !outputLayer) {
      res.status(400).json({ error: 'drawingName and outputLayer query parameters are required.' });
      return;
    }
    try {
      const breaklines = await loadBreaklinesFromPostgres(
        req.user!.uid,
        drawingName,
        outputLayer,
      );
      res.json({ drawingName, outputLayer, breaklines });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to load break lines';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/breaklines', requireAuth, async (req: AuthRequest, res) => {
    const parsed = saveBreaklinesPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid break lines payload.' });
      return;
    }

    try {
      const result = await saveBreaklinesToPostgres(req.user!.uid, parsed.data);
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Referenced drawing not found or access denied.' });
        return;
      }
      const msg = error instanceof Error ? error.message : 'Failed to save break lines';
      res.status(500).json({ error: msg });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CADCraft server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
