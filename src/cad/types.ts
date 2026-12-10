import type { CadColor } from './color';

export interface Vec2 {
  x: number;
  y: number;
  z?: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PolyVertex {
  x: number;
  y: number;
  z?: number;
  /** tan(includedAngle / 4); 0 or undefined = straight segment */
  bulge?: number;
}

export type LinetypeName = 'ByLayer' | 'Continuous' | 'CENTER' | 'HIDDEN' | 'DASHED' | 'DASHDOT';

export interface Layer {
  name: string;
  color: CadColor;
  linetype: Exclude<LinetypeName, 'ByLayer'>;
  /** Lineweight in 1/100 mm (e.g. 25 = 0.25mm) */
  lineweight: number;
  on: boolean;
  frozen: boolean;
  locked: boolean;
}

export interface EntityCommon {
  id: string;
  handle: string;
  layer: string;
  color: CadColor;
  linetype: LinetypeName;
  /** -1 = ByLayer, else 1/100 mm */
  lineweight: number;
}

export interface PointEntity extends EntityCommon {
  type: 'point';
  position: Vec3;
  markerSize?: number;
  /** Layer containing the numeric text from which Z was recorded */
  zSourceLayer?: string;
  /** Raw text string parsed for the recorded Z value */
  zSourceText?: string;
  /** 2D distance between point and matched Z text anchor */
  zSourceDistance?: number;
}

export interface LineEntity extends EntityCommon {
  type: 'line';
  p1: Vec2;
  p2: Vec2;
}

export interface PolylineEntity extends EntityCommon {
  type: 'lwpolyline';
  vertices: PolyVertex[];
  closed: boolean;
}

export interface CircleEntity extends EntityCommon {
  type: 'circle';
  center: Vec2;
  radius: number;
}

export interface ArcEntity extends EntityCommon {
  type: 'arc';
  center: Vec2;
  radius: number;
  /** radians */
  startAngle: number;
  /** radians */
  endAngle: number;
}

export interface EllipseEntity extends EntityCommon {
  type: 'ellipse';
  center: Vec2;
  rx: number;
  ry: number;
  /** radians */
  rotation: number;
}

export interface TextEntity extends EntityCommon {
  type: 'text';
  insert: Vec2;
  /** Optional DXF alignment point (group 11/21/31) */
  alignPt?: Vec2;
  height: number;
  value: string;
  rotation: number;
}

export interface MTextEntity extends EntityCommon {
  type: 'mtext';
  insert: Vec2;
  height: number;
  width: number;
  contents: string;
  rotation: number;
}

export type DimensionKind = 'linear' | 'aligned' | 'diameter' | 'radius';

export interface DimensionEntity extends EntityCommon {
  type: 'dimension';
  kind: DimensionKind;
  p1: Vec2;
  p2: Vec2;
  defpt: Vec2;
  /** radians for linear dimension (0 = horizontal, PI/2 = vertical) */
  rotation: number;
  textOverride: string;
}

export interface HatchEntity extends EntityCommon {
  type: 'hatch';
  pattern: 'ANSI31' | 'ANSI37' | 'SOLID';
  vertices: PolyVertex[];
  scale: number;
  angle: number;
}

export type Entity =
  | PointEntity
  | LineEntity
  | PolylineEntity
  | CircleEntity
  | ArcEntity
  | EllipseEntity
  | TextEntity
  | MTextEntity
  | DimensionEntity
  | HatchEntity;

export interface DimStyle {
  arrowSize: number;
  textHeight: number;
  decimals: number;
  textGap: number;
  extOffset: number;
  extExtend: number;
}

export interface Drawing {
  name: string;
  dirty: boolean;
  units: 'imperial' | 'metric';
  layers: Layer[];
  currentLayer: string;
  entities: Entity[];
  ltscale: number;
  dimStyle: DimStyle;
  nextHandle: number;
}

export interface Viewport {
  /** World coordinate at center of canvas */
  centerX: number;
  centerY: number;
  /** Pixels per world unit */
  scale: number;
}

export type SnapKind = 'endpoint' | 'midpoint' | 'center' | 'quadrant' | 'intersection' | 'node' | 'grid';

export interface SnapResult {
  point: Vec2;
  kind: SnapKind;
  label: string;
}

export interface DraftingSettings {
  grid: boolean;
  gridSpacing: number;
  snap: boolean;
  ortho: boolean;
  polar: boolean;
  polarAngle: number;
  osnap: boolean;
  osnapModes: {
    endpoint: boolean;
    midpoint: boolean;
    center: boolean;
    quadrant: boolean;
    intersection: boolean;
    node: boolean;
  };
  lineweightDisplay: boolean;
  darkCanvas: boolean;
  showSystemCursor: boolean;
  showPointZLabels: boolean;
}

export interface GripPoint {
  entityId: string;
  gripIndex: number;
  point: Vec2;
  kind: 'vertex' | 'center' | 'radius' | 'midpoint';
}

export interface LogEntry {
  id: number;
  text: string;
  tone: 'command' | 'info' | 'error' | 'prompt';
}
