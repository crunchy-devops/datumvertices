import { BY_LAYER, indexColor } from './color';
import type { Drawing, Entity, Layer, LinetypeName, PolyVertex, Vec2 } from './types';

function makeLayer(
  name: string,
  colorIndex: number,
  linetype: Exclude<LinetypeName, 'ByLayer'>,
  lineweight: number,
): Layer {
  return {
    name,
    color: indexColor(colorIndex),
    linetype,
    lineweight,
    on: true,
    frozen: false,
    locked: false,
  };
}

function rectVerts(a: Vec2, b: Vec2): PolyVertex[] {
  return [
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: b.y },
    { x: a.x, y: b.y },
  ];
}

function createBuilder(d: Drawing) {
  let seq = d.nextHandle;
  const next = () => {
    const h = seq.toString(16).toUpperCase();
    seq += 1;
    d.nextHandle = seq;
    return { id: `e_${h}`, handle: h };
  };
  const base = (layer: string) => ({
    ...next(),
    layer,
    color: BY_LAYER,
    linetype: 'ByLayer' as const,
    lineweight: -1,
  });

  return {
    line(layer: string, p1: Vec2, p2: Vec2) {
      d.entities.push({ ...base(layer), type: 'line', p1, p2 });
    },
    poly(layer: string, vertices: PolyVertex[], closed = true) {
      d.entities.push({ ...base(layer), type: 'lwpolyline', vertices, closed });
    },
    circle(layer: string, center: Vec2, radius: number) {
      d.entities.push({ ...base(layer), type: 'circle', center, radius });
    },
    arc(layer: string, center: Vec2, radius: number, startAngle: number, endAngle: number) {
      d.entities.push({ ...base(layer), type: 'arc', center, radius, startAngle, endAngle });
    },
    text(layer: string, insert: Vec2, height: number, value: string, rotation = 0) {
      d.entities.push({ ...base(layer), type: 'text', insert, height, value, rotation });
    },
    mtext(layer: string, insert: Vec2, height: number, width: number, contents: string) {
      d.entities.push({ ...base(layer), type: 'mtext', insert, height, width, contents, rotation: 0 });
    },
    hatch(layer: string, a: Vec2, b: Vec2, pattern: 'ANSI31' | 'ANSI37' | 'SOLID' = 'ANSI31') {
      d.entities.push({
        ...base(layer),
        type: 'hatch',
        pattern,
        vertices: rectVerts(a, b),
        scale: 1,
        angle: 0,
      });
    },
    dimLinear(layer: string, p1: Vec2, p2: Vec2, defpt: Vec2, rotation = 0, textOverride = '') {
      d.entities.push({
        ...base(layer),
        type: 'dimension',
        kind: 'linear',
        p1,
        p2,
        defpt,
        rotation,
        textOverride,
      });
    },
    dimDiameter(layer: string, p1: Vec2, p2: Vec2, defpt: Vec2, textOverride = '') {
      d.entities.push({
        ...base(layer),
        type: 'dimension',
        kind: 'diameter',
        p1,
        p2,
        defpt,
        rotation: 0,
        textOverride,
      });
    },
    dimRadius(layer: string, center: Vec2, rim: Vec2, textOverride = '') {
      d.entities.push({
        ...base(layer),
        type: 'dimension',
        kind: 'radius',
        p1: rim,
        p2: center,
        defpt: center,
        rotation: 0,
        textOverride,
      });
    },
  };
}

/**
 * Direct port of CADCraft's `sample::bracket()` mechanical part drawing:
 * Flanged mounting bracket in two views with dimensions, centre lines, hidden lines,
 * ANSI31 section hatch, notes, and title block.
 */
export function createBracketSample(): Drawing {
  const d: Drawing = {
    name: 'Mounting Bracket.dxf',
    dirty: false,
    units: 'imperial',
    layers: [
      makeLayer('0', 7, 'Continuous', 25),
      makeLayer('Outline', 7, 'Continuous', 50),
      makeLayer('Center', 1, 'CENTER', 18),
      makeLayer('Hidden', 2, 'HIDDEN', 25),
      makeLayer('Dimensions', 4, 'Continuous', 18),
      makeLayer('Hatch', 8, 'Continuous', 13),
      makeLayer('Notes', 3, 'Continuous', 18),
      makeLayer('Title', 7, 'Continuous', 35),
    ],
    currentLayer: 'Outline',
    entities: [],
    ltscale: 0.5,
    dimStyle: {
      arrowSize: 0.14,
      textHeight: 0.16,
      decimals: 2,
      textGap: 0.06,
      extOffset: 0.06,
      extExtend: 0.1,
    },
    nextHandle: 256,
  };

  const add = createBuilder(d);

  // Front view: plate 8 x 5 with filleted corners, origin (1, 1)
  const x0 = 1.0;
  const y0 = 1.0;
  const w = 8.0;
  const h = 5.0;
  const r = 0.5;
  const b = Math.tan(Math.PI / 8); // 90 deg CCW fillet bulge

  add.poly(
    'Outline',
    [
      { x: x0 + r, y: y0 },
      { x: x0 + w - r, y: y0, bulge: b },
      { x: x0 + w, y: y0 + r },
      { x: x0 + w, y: y0 + h - r, bulge: b },
      { x: x0 + w - r, y: y0 + h },
      { x: x0 + r, y: y0 + h, bulge: b },
      { x: x0, y: y0 + h - r },
      { x: x0, y: y0 + r, bulge: b },
    ],
    true,
  );

  // Bolt holes
  const holes: Vec2[] = [
    { x: 2.0, y: 2.0 },
    { x: 8.0, y: 2.0 },
    { x: 2.0, y: 5.0 },
    { x: 8.0, y: 5.0 },
  ];
  for (const hc of holes) {
    add.circle('Outline', hc, 0.3125);
    add.line('Center', { x: hc.x - 0.55, y: hc.y }, { x: hc.x + 0.55, y: hc.y });
    add.line('Center', { x: hc.x, y: hc.y - 0.55 }, { x: hc.x, y: hc.y + 0.55 });
  }

  // Central boss with bore
  const c: Vec2 = { x: 5.0, y: 3.5 };
  add.circle('Outline', c, 1.5);
  add.circle('Outline', c, 0.875);
  add.circle('Hidden', c, 1.125);
  add.line('Center', { x: c.x - 1.9, y: c.y }, { x: c.x + 1.9, y: c.y });
  add.line('Center', { x: c.x, y: c.y - 1.9 }, { x: c.x, y: c.y + 1.9 });

  // Stadium slot
  add.poly(
    'Outline',
    [
      { x: 4.0, y: 1.5 },
      { x: 6.0, y: 1.5, bulge: 1.0 },
      { x: 6.0, y: 1.9 },
      { x: 4.0, y: 1.9, bulge: 1.0 },
    ],
    true,
  );

  // Side view (Section A-A)
  const sx = 11.0;
  add.poly('Outline', rectVerts({ x: sx, y: y0 }, { x: sx + 0.5, y: y0 + h }), true);
  add.poly('Outline', rectVerts({ x: sx + 0.5, y: c.y - 1.5 }, { x: sx + 2.0, y: c.y + 1.5 }), true);
  add.line('Outline', { x: sx, y: c.y - 0.875 }, { x: sx + 2.0, y: c.y - 0.875 });
  add.line('Outline', { x: sx, y: c.y + 0.875 }, { x: sx + 2.0, y: c.y + 0.875 });
  add.line('Center', { x: sx - 0.4, y: c.y }, { x: sx + 2.4, y: c.y });

  // Section hatches
  add.hatch('Hatch', { x: sx, y: c.y + 0.875 }, { x: sx + 0.5, y: y0 + h }, 'ANSI31');
  add.hatch('Hatch', { x: sx, y: y0 }, { x: sx + 0.5, y: c.y - 0.875 }, 'ANSI31');
  add.hatch('Hatch', { x: sx + 0.5, y: c.y + 0.875 }, { x: sx + 2.0, y: c.y + 1.5 }, 'ANSI31');
  add.hatch('Hatch', { x: sx + 0.5, y: c.y - 1.5 }, { x: sx + 2.0, y: c.y - 0.875 }, 'ANSI31');

  // Dimensions
  add.dimLinear('Dimensions', { x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: 5.0, y: 0.35 }, 0);
  add.dimLinear('Dimensions', { x: x0, y: y0 }, { x: x0, y: y0 + h }, { x: 0.3, y: 3.5 }, Math.PI / 2);
  add.dimLinear('Dimensions', { x: 2.0, y: 5.0 }, { x: 8.0, y: 5.0 }, { x: 5.0, y: 6.6 }, 0);
  add.dimLinear('Dimensions', { x: sx, y: y0 + h }, { x: sx + 2.0, y: c.y + 1.5 }, { x: sx + 1.0, y: 6.6 }, 0);

  const ang = 0.8;
  add.dimDiameter(
    'Dimensions',
    { x: c.x - Math.cos(ang) * 1.5, y: c.y - Math.sin(ang) * 1.5 },
    { x: c.x + Math.cos(ang) * 1.5, y: c.y + Math.sin(ang) * 1.5 },
    { x: c.x + Math.cos(ang) * 1.5, y: c.y + Math.sin(ang) * 1.5 },
  );
  add.dimRadius(
    'Dimensions',
    { x: 8.0, y: 2.0 },
    { x: 8.0 + Math.cos(-0.7) * 0.3125, y: 2.0 + Math.sin(-0.7) * 0.3125 },
    '4X <>',
  );

  // Notes and Title Block
  add.text('Notes', { x: sx - 0.2, y: -0.25 }, 0.18, 'SECTION A-A');
  add.text('Notes', { x: 4.1, y: -0.25 }, 0.18, 'FRONT VIEW');
  add.mtext(
    'Notes',
    { x: 14.15, y: 6.2 },
    0.14,
    3.6,
    'NOTES:\\P1. MATERIAL: 6061-T6 ALUMINUM.\\P2. BREAK ALL SHARP EDGES 0.02 MAX.\\P3. BORE %%c1.750 THRU, H7.\\P4. FINISH: CLEAR ANODIZE.',
  );

  const tb0: Vec2 = { x: 14.0, y: -0.5 };
  add.poly('Title', rectVerts(tb0, { x: tb0.x + 4.0, y: tb0.y + 2.0 }), true);
  add.line('Title', { x: tb0.x, y: tb0.y + 1.2 }, { x: tb0.x + 4.0, y: tb0.y + 1.2 });
  add.line('Title', { x: tb0.x, y: tb0.y + 0.6 }, { x: tb0.x + 4.0, y: tb0.y + 0.6 });
  add.line('Title', { x: tb0.x + 2.0, y: tb0.y }, { x: tb0.x + 2.0, y: tb0.y + 0.6 });
  add.text('Title', { x: tb0.x + 0.15, y: tb0.y + 1.48 }, 0.22, 'MOUNTING BRACKET');
  add.text('Title', { x: tb0.x + 0.15, y: tb0.y + 0.82 }, 0.12, 'CADCRAFT SAMPLE  DWG NO. CC-0001');
  add.text('Title', { x: tb0.x + 0.15, y: tb0.y + 0.22 }, 0.12, 'SCALE 1:1');
  add.text('Title', { x: tb0.x + 2.15, y: tb0.y + 0.22 }, 0.12, 'SHEET 1 OF 1');

  // Drawing border
  add.poly('Title', rectVerts({ x: -0.5, y: -0.5 }, { x: 18.0, y: 7.5 }), true);

  return d;
}

/**
 * Direct port of CADCraft's `sample::floor_plan()` architectural floor plan.
 */
export function createFloorPlanSample(): Drawing {
  const d: Drawing = {
    name: 'Floor Plan.dxf',
    dirty: false,
    units: 'imperial',
    layers: [
      makeLayer('0', 7, 'Continuous', 25),
      makeLayer('A-WALL', 7, 'Continuous', 50),
      makeLayer('A-DOOR', 3, 'Continuous', 25),
      makeLayer('A-GLAZ', 4, 'Continuous', 18),
      makeLayer('A-ANNO', 2, 'Continuous', 18),
      makeLayer('A-FURN', 8, 'Continuous', 13),
    ],
    currentLayer: 'A-WALL',
    entities: [],
    ltscale: 4,
    dimStyle: {
      arrowSize: 6,
      textHeight: 8,
      decimals: 1,
      textGap: 4,
      extOffset: 4,
      extExtend: 6,
    },
    nextHandle: 256,
  };

  const add = createBuilder(d);
  const ft = 12.0;
  const t = 6.0;

  // Outer walls 30' x 20'
  add.poly('A-WALL', rectVerts({ x: 0, y: 0 }, { x: 30 * ft, y: 20 * ft }), true);
  add.poly('A-WALL', rectVerts({ x: t, y: t }, { x: 30 * ft - t, y: 20 * ft - t }), true);
  // Interior wall
  add.poly('A-WALL', rectVerts({ x: 14 * ft, y: t }, { x: 14 * ft + 4, y: 20 * ft - t }), true);

  // Door swing
  const hinge = { x: 14 * ft + 4, y: 6 * ft };
  add.line('A-DOOR', hinge, { x: hinge.x + 36, y: hinge.y });
  add.arc('A-DOOR', hinge, 36, 0, Math.PI / 2);

  // Windows
  for (const x of [5.0, 20.0]) {
    add.line('A-GLAZ', { x: x * ft, y: 0 }, { x: x * ft + 48, y: 0 });
    add.line('A-GLAZ', { x: x * ft, y: t }, { x: x * ft + 48, y: t });
    add.line('A-GLAZ', { x: x * ft, y: t / 2 }, { x: x * ft + 48, y: t / 2 });
  }

  add.text('A-ANNO', { x: 4.5 * ft, y: 10 * ft }, 10, 'LIVING ROOM');
  add.text('A-ANNO', { x: 19 * ft, y: 10 * ft }, 10, 'BEDROOM');
  add.dimLinear('A-ANNO', { x: 0, y: 0 }, { x: 30 * ft, y: 0 }, { x: 15 * ft, y: -3 * ft }, 0);

  // Furniture
  add.poly('A-FURN', rectVerts({ x: 20 * ft, y: 14 * ft }, { x: 25 * ft, y: 19 * ft }), true);
  add.circle('A-FURN', { x: 7 * ft, y: 14 * ft }, 24);

  return d;
}

export function createBlankDrawing(name = 'Drawing1.dxf'): Drawing {
  return {
    name,
    dirty: false,
    units: 'metric',
    layers: [
      makeLayer('0', 7, 'Continuous', 25),
      makeLayer('Outline', 7, 'Continuous', 35),
      makeLayer('Center', 1, 'CENTER', 18),
      makeLayer('Dimensions', 4, 'Continuous', 18),
      makeLayer('Notes', 3, 'Continuous', 18),
    ],
    currentLayer: '0',
    entities: [],
    ltscale: 1,
    dimStyle: {
      arrowSize: 0.25,
      textHeight: 0.3,
      decimals: 2,
      textGap: 0.1,
      extOffset: 0.1,
      extExtend: 0.15,
    },
    nextHandle: 256,
  };
}

export function cloneEntities(entities: Entity[]): Entity[] {
  return structuredClone(entities);
}
