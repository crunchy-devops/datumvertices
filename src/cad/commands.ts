import type { Vec2 } from './types';

export type CommandId =
  | 'POINT'
  | 'LINE'
  | 'PLINE'
  | 'CIRCLE'
  | 'ARC'
  | 'RECTANG'
  | 'POLYGON'
  | 'ELLIPSE'
  | 'TEXT'
  | 'HATCH'
  | 'DIMLINEAR'
  | 'DIMRADIUS'
  | 'DIMDIAMETER'
  | 'MOVE'
  | 'COPY'
  | 'ROTATE'
  | 'SCALE'
  | 'MIRROR'
  | 'OFFSET'
  | 'EXPLODE'
  | 'ERASE'
  | 'ZOOM'
  | 'PAN'
  | 'DIST'
  | 'AREA'
  | 'LIST'
  | 'ASSIGNZ'
  | 'GETZ'
  | 'DELAUNAY'
  | 'BREAKLINES'
  | 'CUTFILL'
  | 'UNDO'
  | 'REDO'
  | 'SELECTALL'
  | 'REGEN';

export interface CommandDef {
  id: CommandId;
  aliases: string[];
  label: string;
  category: 'draw' | 'modify' | 'annotate' | 'view' | 'inquiry';
  description: string;
}

export const COMMAND_CATALOG: CommandDef[] = [
  { id: 'POINT', aliases: ['PO'], label: 'Point', category: 'draw', description: 'Create a 3D point (X,Y,Z)' },
  { id: 'LINE', aliases: ['L'], label: 'Line', category: 'draw', description: 'Create straight line segments' },
  { id: 'PLINE', aliases: ['PL'], label: 'Polyline', category: 'draw', description: 'Create a 2D polyline' },
  { id: 'CIRCLE', aliases: ['C'], label: 'Circle', category: 'draw', description: 'Create a circle by center and radius/diameter' },
  { id: 'ARC', aliases: ['A'], label: 'Arc', category: 'draw', description: 'Create a 3-point circular arc' },
  { id: 'RECTANG', aliases: ['REC', 'RECT'], label: 'Rectangle', category: 'draw', description: 'Create a rectangular polyline' },
  { id: 'POLYGON', aliases: ['POL'], label: 'Polygon', category: 'draw', description: 'Create a regular polygon' },
  { id: 'ELLIPSE', aliases: ['EL'], label: 'Ellipse', category: 'draw', description: 'Create an ellipse by center and axes' },
  { id: 'HATCH', aliases: ['H', 'BH'], label: 'Hatch', category: 'draw', description: 'Create a hatched rectangular region' },
  { id: 'TEXT', aliases: ['T', 'DT', 'MT', 'MTEXT'], label: 'Text', category: 'annotate', description: 'Create single-line text annotation' },
  { id: 'DIMLINEAR', aliases: ['DLI', 'DIM'], label: 'Linear Dim', category: 'annotate', description: 'Create a horizontal or vertical dimension' },
  { id: 'DIMRADIUS', aliases: ['DRA'], label: 'Radius Dim', category: 'annotate', description: 'Create a radius dimension on a circle or arc' },
  { id: 'DIMDIAMETER', aliases: ['DDI'], label: 'Diameter Dim', category: 'annotate', description: 'Create a diameter dimension on a circle' },
  { id: 'MOVE', aliases: ['M'], label: 'Move', category: 'modify', description: 'Move selected objects by displacement' },
  { id: 'COPY', aliases: ['CO', 'CP'], label: 'Copy', category: 'modify', description: 'Copy selected objects' },
  { id: 'ROTATE', aliases: ['RO'], label: 'Rotate', category: 'modify', description: 'Rotate selected objects around a base point' },
  { id: 'SCALE', aliases: ['SC'], label: 'Scale', category: 'modify', description: 'Scale selected objects from a base point' },
  { id: 'MIRROR', aliases: ['MI'], label: 'Mirror', category: 'modify', description: 'Mirror selected objects across a line' },
  { id: 'OFFSET', aliases: ['O'], label: 'Offset', category: 'modify', description: 'Offset a line, circle, or polyline by distance' },
  { id: 'EXPLODE', aliases: ['X'], label: 'Explode', category: 'modify', description: 'Break polylines into individual line/arc segments' },
  { id: 'ERASE', aliases: ['E', 'DEL', 'DELETE'], label: 'Erase', category: 'modify', description: 'Erase selected objects' },
  { id: 'ZOOM', aliases: ['Z'], label: 'Zoom', category: 'view', description: 'Zoom viewport (Extents, In, Out, Window)' },
  { id: 'PAN', aliases: ['P'], label: 'Pan', category: 'view', description: 'Pan viewport by dragging' },
  { id: 'DIST', aliases: ['DI'], label: 'Distance', category: 'inquiry', description: 'Measure distance and angle between two points' },
  { id: 'AREA', aliases: ['AA'], label: 'Area', category: 'inquiry', description: 'Measure area of a polygon or selected closed shape' },
  { id: 'LIST', aliases: ['LI'], label: 'List', category: 'inquiry', description: 'List geometric properties of selected objects' },
  { id: 'ASSIGNZ', aliases: ['ZFROMTEXT', 'ELEVZ'], label: 'Z from Text', category: 'inquiry', description: 'Record Z elevations onto points from a text layer' },
  { id: 'GETZ', aliases: ['ZTEXT', 'LISTZ'], label: 'Get Z Text', category: 'inquiry', description: 'Inspect and export Z text values from a layer' },
  { id: 'DELAUNAY', aliases: ['TIN', 'MESH', 'TRIANGULATE'], label: 'Delaunay', category: 'draw', description: 'Create 3D Delaunay triangles from XYZ points on a layer' },
  { id: 'BREAKLINES', aliases: ['BL', 'BREAKLINE'], label: 'Break Lines', category: 'draw', description: 'Create 3D model break lines from lines and polylines on a layer' },
  { id: 'CUTFILL', aliases: ['CF', 'CUBATURE', 'DEBLAI', 'REMBLAI'], label: 'Cut & Fill', category: 'inquiry', description: 'Calculate Cut & Fill volumes and Line 0 between two 3D TIN layers' },
  { id: 'UNDO', aliases: ['U'], label: 'Undo', category: 'modify', description: 'Undo last operation' },
  { id: 'REDO', aliases: [], label: 'Redo', category: 'modify', description: 'Redo last undone operation' },
  { id: 'SELECTALL', aliases: ['AI_SELALL'], label: 'Select All', category: 'modify', description: 'Select all visible entities' },
  { id: 'REGEN', aliases: ['RE'], label: 'Regen', category: 'view', description: 'Regenerate display' },
];

const ALIAS_MAP = new Map<string, CommandId>();
for (const c of COMMAND_CATALOG) {
  ALIAS_MAP.set(c.id, c.id);
  for (const a of c.aliases) {
    ALIAS_MAP.set(a.toUpperCase(), c.id);
  }
}

export function resolveCommandName(raw: string): CommandId | null {
  const key = raw.trim().toUpperCase();
  return ALIAS_MAP.get(key) ?? null;
}

export function matchCommands(prefix: string): CommandDef[] {
  const q = prefix.trim().toUpperCase();
  if (!q) return [];
  return COMMAND_CATALOG.filter(
    (c) => c.id.startsWith(q) || c.aliases.some((a) => a.startsWith(q)),
  ).slice(0, 7);
}

/**
 * Parse CAD coordinate expressions:
 *  - `10,20` or `#10,20` (absolute)
 *  - `@5,0` (relative Cartesian)
 *  - `@10<45` (relative polar, degrees CCW)
 *  - `10<45` (absolute polar from origin)
 */
export function parseCoordinate(token: string, base: Vec2 | null): Vec2 | null {
  const t = token.trim();
  if (!t) return null;

  const isRel = t.startsWith('@');
  const clean = isRel || t.startsWith('#') ? t.slice(1) : t;
  const origin = isRel && base ? base : { x: 0, y: 0 };

  if (clean.includes('<')) {
    const parts = clean.split('<');
    if (parts.length === 2) {
      const r = Number.parseFloat(parts[0]);
      const deg = Number.parseFloat(parts[1]);
      if (Number.isFinite(r) && Number.isFinite(deg)) {
        const rad = (deg * Math.PI) / 180;
        return {
          x: origin.x + Math.cos(rad) * r,
          y: origin.y + Math.sin(rad) * r,
        };
      }
    }
    return null;
  }

  if (clean.includes(',')) {
    const parts = clean.split(',');
    if (parts.length >= 2) {
      const x = Number.parseFloat(parts[0]);
      const y = Number.parseFloat(parts[1]);
      const z = parts.length >= 3 ? Number.parseFloat(parts[2]) : undefined;
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const baseZ = isRel && base?.z !== undefined ? base.z : 0;
        return {
          x: origin.x + x,
          y: origin.y + y,
          z: z !== undefined && Number.isFinite(z) ? baseZ + z : undefined,
        };
      }
    }
    return null;
  }

  return null;
}

export interface ActiveCommand {
  id: CommandId;
  step: number;
  points: Vec2[];
  numberParam?: number;
  stringParam?: string;
  diameterMode?: boolean;
  entityId?: string;
  hatchPattern?: 'ANSI31' | 'ANSI37' | 'SOLID';
}

export interface CommandPromptInfo {
  text: string;
  keywords: Array<{ key: string; label: string }>;
}

export function getCommandPrompt(cmd: ActiveCommand | null): CommandPromptInfo {
  if (!cmd) {
    return { text: 'Type a command', keywords: [] };
  }

  switch (cmd.id) {
    case 'POINT':
      return { text: 'POINT Specify point (X,Y or X,Y,Z):', keywords: [] };
    case 'LINE':
      if (cmd.points.length === 0) {
        return { text: 'LINE Specify first point:', keywords: [] };
      }
      if (cmd.points.length >= 3) {
        return {
          text: 'LINE Specify next point or',
          keywords: [
            { key: 'C', label: 'Close' },
            { key: 'U', label: 'Undo' },
          ],
        };
      }
      return {
        text: 'LINE Specify next point or',
        keywords: [{ key: 'U', label: 'Undo' }],
      };

    case 'PLINE':
      if (cmd.points.length === 0) {
        return { text: 'PLINE Specify start point:', keywords: [] };
      }
      return {
        text: 'PLINE Specify next point or',
        keywords: [
          { key: 'C', label: 'Close' },
          { key: 'U', label: 'Undo' },
        ],
      };

    case 'CIRCLE':
      if (cmd.points.length === 0) {
        return { text: 'CIRCLE Specify center point:', keywords: [] };
      }
      if (cmd.diameterMode) {
        return { text: 'CIRCLE Specify diameter of circle:', keywords: [] };
      }
      return {
        text: 'CIRCLE Specify radius of circle or',
        keywords: [{ key: 'D', label: 'Diameter' }],
      };

    case 'ARC':
      if (cmd.points.length === 0) return { text: 'ARC Specify start point of arc:', keywords: [] };
      if (cmd.points.length === 1) return { text: 'ARC Specify second point of arc:', keywords: [] };
      return { text: 'ARC Specify end point of arc:', keywords: [] };

    case 'RECTANG':
      if (cmd.points.length === 0) return { text: 'RECTANG Specify first corner point:', keywords: [] };
      return { text: 'RECTANG Specify other corner point:', keywords: [] };

    case 'POLYGON':
      if (cmd.step === 0) return { text: `POLYGON Enter number of sides <${cmd.numberParam ?? 6}>:`, keywords: [] };
      if (cmd.points.length === 0) return { text: 'POLYGON Specify center of polygon:', keywords: [] };
      return { text: 'POLYGON Specify radius of circle:', keywords: [] };

    case 'ELLIPSE':
      if (cmd.points.length === 0) return { text: 'ELLIPSE Specify center of ellipse:', keywords: [] };
      if (cmd.points.length === 1) return { text: 'ELLIPSE Specify endpoint of major axis:', keywords: [] };
      return { text: 'ELLIPSE Specify distance to other axis:', keywords: [] };

    case 'HATCH':
      if (cmd.points.length === 0) {
        return {
          text: `HATCH (${cmd.hatchPattern ?? 'ANSI31'}) Specify first corner or`,
          keywords: [
            { key: 'ANSI31', label: 'ANSI31' },
            { key: 'ANSI37', label: 'ANSI37' },
            { key: 'SOLID', label: 'Solid' },
          ],
        };
      }
      return { text: 'HATCH Specify opposite corner of hatch region:', keywords: [] };

    case 'TEXT':
      if (cmd.points.length === 0) return { text: 'TEXT Specify start point of text:', keywords: [] };
      if (cmd.step === 1) return { text: `TEXT Specify height <${cmd.numberParam ?? 0.25}>:`, keywords: [] };
      return { text: 'TEXT Enter text string:', keywords: [] };

    case 'DIMLINEAR':
      if (cmd.points.length === 0) return { text: 'DIMLINEAR Specify first extension line origin:', keywords: [] };
      if (cmd.points.length === 1) return { text: 'DIMLINEAR Specify second extension line origin:', keywords: [] };
      return { text: 'DIMLINEAR Specify dimension line location:', keywords: [] };

    case 'DIMRADIUS':
      return { text: 'DIMRADIUS Select circle or arc:', keywords: [] };

    case 'DIMDIAMETER':
      return { text: 'DIMDIAMETER Select circle:', keywords: [] };

    case 'MOVE':
      if (cmd.points.length === 0) return { text: 'MOVE Specify base point:', keywords: [] };
      return { text: 'MOVE Specify second point:', keywords: [] };

    case 'COPY':
      if (cmd.points.length === 0) return { text: 'COPY Specify base point:', keywords: [] };
      return { text: 'COPY Specify second point (Enter/Esc to finish):', keywords: [] };

    case 'ROTATE':
      if (cmd.points.length === 0) return { text: 'ROTATE Specify base point:', keywords: [] };
      return { text: 'ROTATE Specify rotation angle (degrees) or pick point:', keywords: [] };

    case 'SCALE':
      if (cmd.points.length === 0) return { text: 'SCALE Specify base point:', keywords: [] };
      return { text: 'SCALE Specify scale factor or pick point:', keywords: [] };

    case 'MIRROR':
      if (cmd.points.length === 0) return { text: 'MIRROR Specify first point of mirror line:', keywords: [] };
      return { text: 'MIRROR Specify second point of mirror line:', keywords: [] };

    case 'OFFSET':
      if (cmd.step === 0) return { text: `OFFSET Specify offset distance <${cmd.numberParam ?? 0.5}>:`, keywords: [] };
      if (!cmd.entityId) return { text: 'OFFSET Select object to offset:', keywords: [] };
      return { text: 'OFFSET Specify point on side to offset:', keywords: [] };

    case 'ZOOM':
      if (cmd.step === 1) {
        if (cmd.points.length === 0) return { text: 'ZOOM Specify first corner of window:', keywords: [] };
        return { text: 'ZOOM Specify opposite corner of window:', keywords: [] };
      }
      return {
        text: 'ZOOM Specify option:',
        keywords: [
          { key: 'E', label: 'Extents' },
          { key: 'W', label: 'Window' },
          { key: 'I', label: 'In' },
          { key: 'O', label: 'Out' },
        ],
      };

    case 'PAN':
      return { text: 'PAN Drag canvas to pan (Esc to exit)', keywords: [] };

    case 'DIST':
      if (cmd.points.length === 0) return { text: 'DIST Specify first point:', keywords: [] };
      return { text: 'DIST Specify second point:', keywords: [] };

    case 'AREA':
      return {
        text: `AREA Specify point (${cmd.points.length} picked) or`,
        keywords: [{ key: 'C', label: 'Compute' }],
      };

    default:
      return { text: `${cmd.id}`, keywords: [] };
  }
}

/**
 * Compute circle through 3 non-collinear points for the 3-point ARC command.
 */
export function arcFromThreePoints(
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
): { center: Vec2; radius: number; startAngle: number; endAngle: number } | null {
  const ax = p1.x;
  const ay = p1.y;
  const bx = p2.x;
  const by = p2.y;
  const cx = p3.x;
  const cy = p3.y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;

  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;

  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;

  const center = { x: ux, y: uy };
  const radius = Math.hypot(ax - ux, ay - uy);
  const a1 = Math.atan2(ay - uy, ax - ux);
  const am = Math.atan2(by - uy, bx - ux);
  const a3 = Math.atan2(cy - uy, cx - ux);

  const norm = (ang: number) => ((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const span13 = norm(a3 - a1);
  const span1m = norm(am - a1);

  if (span1m <= span13) {
    return { center, radius, startAngle: a1, endAngle: a3 };
  }
  return { center, radius, startAngle: a3, endAngle: a1 };
}
