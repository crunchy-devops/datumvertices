import { indexColor, resolveColorHex } from './color';
import {
  bulgeToArc,
  dist,
  getEntityGrips,
  mirrorEntity,
  rotateEntity,
  scaleEntity,
  translateEntity,
  worldToScreen,
} from './geom';
import { arcFromThreePoints, type ActiveCommand } from './commands';
import type {
  DimensionEntity,
  DraftingSettings,
  Drawing,
  Entity,
  Layer,
  LinetypeName,
  SnapResult,
  Vec2,
  Viewport,
} from './types';

export interface RenderState {
  drawing: Drawing;
  viewport: Viewport;
  width: number;
  height: number;
  selectedIds: Set<string>;
  hoveredId: string | null;
  settings: DraftingSettings;
  cursorScreen: Vec2 | null;
  cursorWorld: Vec2 | null;
  snap: SnapResult | null;
  activeCommand: ActiveCommand | null;
  selectionBox: { start: Vec2; end: Vec2 } | null;
  hotGrip: { entityId: string; gripIndex: number } | null;
}

function getDashPattern(
  lt: Exclude<LinetypeName, 'ByLayer'>,
  scalePx: number,
  ltscale: number,
): number[] {
  const unit = Math.max(4, Math.min(24, scalePx * ltscale * 0.25));
  switch (lt) {
    case 'CENTER':
      return [unit * 2.2, unit * 0.6, unit * 0.5, unit * 0.6];
    case 'HIDDEN':
      return [unit * 0.9, unit * 0.55];
    case 'DASHED':
      return [unit * 1.4, unit * 0.8];
    case 'DASHDOT':
      return [unit * 1.6, unit * 0.6, unit * 0.25, unit * 0.6];
    default:
      return [];
  }
}

function niceGridStep(targetWorld: number): number {
  const exp = Math.floor(Math.log10(Math.max(1e-6, targetWorld)));
  const base = 10 ** exp;
  const f = targetWorld / base;
  if (f <= 1.5) return base;
  if (f <= 3.5) return 2 * base;
  if (f <= 7.5) return 5 * base;
  return 10 * base;
}

function drawGridAndAxes(
  ctx: CanvasRenderingContext2D,
  vp: Viewport,
  width: number,
  height: number,
  settings: DraftingSettings,
) {
  const dark = settings.darkCanvas;
  ctx.fillStyle = dark ? '#212830' : '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  if (settings.grid) {
    const minorStep = niceGridStep(28 / vp.scale);
    const majorStep = minorStep * 5;

    const minX = vp.centerX - width / (2 * vp.scale);
    const maxX = vp.centerX + width / (2 * vp.scale);
    const minY = vp.centerY - height / (2 * vp.scale);
    const maxY = vp.centerY + height / (2 * vp.scale);

    const startX = Math.floor(minX / minorStep) * minorStep;
    const startY = Math.floor(minY / minorStep) * minorStep;

    ctx.lineWidth = 1;
    ctx.setLineDash([]);

    // Minor grid
    ctx.beginPath();
    ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.06)';
    for (let x = startX; x <= maxX; x += minorStep) {
      const sx = Math.round(worldToScreen({ x, y: 0 }, vp, width, height).x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let y = startY; y <= maxY; y += minorStep) {
      const sy = Math.round(worldToScreen({ x: 0, y }, vp, width, height).y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();

    // Major grid
    const startMX = Math.floor(minX / majorStep) * majorStep;
    const startMY = Math.floor(minY / majorStep) * majorStep;
    ctx.beginPath();
    ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.085)' : 'rgba(15, 23, 42, 0.12)';
    for (let x = startMX; x <= maxX; x += majorStep) {
      const sx = Math.round(worldToScreen({ x, y: 0 }, vp, width, height).x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let y = startMY; y <= maxY; y += majorStep) {
      const sy = Math.round(worldToScreen({ x: 0, y }, vp, width, height).y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();
  }

  // World Origin X (red) and Y (green) axes
  const origin = worldToScreen({ x: 0, y: 0 }, vp, width, height);
  ctx.lineWidth = 1;
  ctx.setLineDash([]);

  if (origin.y >= -2 && origin.y <= height + 2) {
    ctx.beginPath();
    ctx.strokeStyle = dark ? 'rgba(239, 68, 68, 0.38)' : 'rgba(220, 38, 38, 0.35)';
    ctx.moveTo(0, Math.round(origin.y) + 0.5);
    ctx.lineTo(width, Math.round(origin.y) + 0.5);
    ctx.stroke();
  }
  if (origin.x >= -2 && origin.x <= width + 2) {
    ctx.beginPath();
    ctx.strokeStyle = dark ? 'rgba(34, 197, 94, 0.38)' : 'rgba(22, 163, 74, 0.35)';
    ctx.moveTo(Math.round(origin.x) + 0.5, 0);
    ctx.lineTo(Math.round(origin.x) + 0.5, height);
    ctx.stroke();
  }
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  tip: Vec2,
  dir: Vec2,
  sizePx: number,
  color: string,
) {
  const len = Math.hypot(dir.x, dir.y);
  if (len < 1e-6) return;
  const ux = dir.x / len;
  const uy = dir.y / len;
  const px = -uy;
  const py = ux;
  const halfW = sizePx * 0.24;

  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x + ux * sizePx + px * halfW, tip.y + uy * sizePx + py * halfW);
  ctx.lineTo(tip.x + ux * sizePx - px * halfW, tip.y + uy * sizePx - py * halfW);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function formatCadText(raw: string): string {
  return raw.replace(/%%c/gi, 'Ø').replace(/%%d/gi, '°').replace(/%%p/gi, '±');
}

function drawDimension(
  ctx: CanvasRenderingContext2D,
  e: DimensionEntity,
  drawing: Drawing,
  vp: Viewport,
  width: number,
  height: number,
  color: string,
) {
  const ds = drawing.dimStyle;
  const arrowPx = Math.max(5, Math.min(14, ds.arrowSize * vp.scale));
  const textPx = Math.max(9, Math.min(26, ds.textHeight * vp.scale));
  const fmt = (val: number, prefix = '') => {
    const base = `${prefix}${val.toFixed(ds.decimals)}`;
    if (!e.textOverride) return base;
    return formatCadText(e.textOverride.replace('<>', base));
  };

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.setLineDash([]);

  if (e.kind === 'linear' || e.kind === 'aligned') {
    const isVert = Math.abs(Math.sin(e.rotation)) > 0.7;
    let d1: Vec2;
    let d2: Vec2;
    let measure: number;

    if (e.kind === 'linear') {
      if (isVert) {
        d1 = { x: e.defpt.x, y: e.p1.y };
        d2 = { x: e.defpt.x, y: e.p2.y };
        measure = Math.abs(e.p2.y - e.p1.y);
      } else {
        d1 = { x: e.p1.x, y: e.defpt.y };
        d2 = { x: e.p2.x, y: e.defpt.y };
        measure = Math.abs(e.p2.x - e.p1.x);
      }
    } else {
      d1 = e.p1;
      d2 = e.p2;
      measure = dist(e.p1, e.p2);
    }

    const sp1 = worldToScreen(e.p1, vp, width, height);
    const sp2 = worldToScreen(e.p2, vp, width, height);
    const sd1 = worldToScreen(d1, vp, width, height);
    const sd2 = worldToScreen(d2, vp, width, height);

    // Extension lines
    ctx.beginPath();
    ctx.moveTo(sp1.x, sp1.y);
    ctx.lineTo(sd1.x, sd1.y);
    ctx.moveTo(sp2.x, sp2.y);
    ctx.lineTo(sd2.x, sd2.y);
    // Dimension line
    ctx.moveTo(sd1.x, sd1.y);
    ctx.lineTo(sd2.x, sd2.y);
    ctx.stroke();

    drawArrowhead(ctx, sd1, { x: sd2.x - sd1.x, y: sd2.y - sd1.y }, arrowPx, color);
    drawArrowhead(ctx, sd2, { x: sd1.x - sd2.x, y: sd1.y - sd2.y }, arrowPx, color);

    const mid = { x: (sd1.x + sd2.x) * 0.5, y: (sd1.y + sd2.y) * 0.5 };
    const label = fmt(measure);
    ctx.save();
    ctx.translate(mid.x, mid.y);
    if (isVert) ctx.rotate(-Math.PI / 2);
    ctx.font = `500 ${textPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(label, 0, -4);
    ctx.restore();
    return;
  }

  if (e.kind === 'diameter') {
    const sp1 = worldToScreen(e.p1, vp, width, height);
    const sp2 = worldToScreen(e.p2, vp, width, height);
    const diameter = dist(e.p1, e.p2);
    ctx.beginPath();
    ctx.moveTo(sp1.x, sp1.y);
    ctx.lineTo(sp2.x, sp2.y);
    ctx.stroke();
    drawArrowhead(ctx, sp1, { x: sp2.x - sp1.x, y: sp2.y - sp1.y }, arrowPx, color);
    drawArrowhead(ctx, sp2, { x: sp1.x - sp2.x, y: sp1.y - sp2.y }, arrowPx, color);

    const mid = { x: (sp1.x + sp2.x) * 0.5, y: (sp1.y + sp2.y) * 0.5 };
    ctx.font = `500 ${textPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(fmt(diameter, 'Ø'), mid.x, mid.y - 5);
    return;
  }

  if (e.kind === 'radius') {
    const sc = worldToScreen(e.defpt, vp, width, height);
    const sr = worldToScreen(e.p1, vp, width, height);
    const r = dist(e.defpt, e.p1);
    const dx = sr.x - sc.x;
    const dy = sr.y - sc.y;
    const len = Math.hypot(dx, dy) || 1;
    const ext = { x: sr.x + (dx / len) * 26, y: sr.y + (dy / len) * 26 };

    ctx.beginPath();
    ctx.moveTo(sc.x, sc.y);
    ctx.lineTo(ext.x, ext.y);
    ctx.stroke();
    drawArrowhead(ctx, sr, { x: sc.x - sr.x, y: sc.y - sr.y }, arrowPx, color);

    ctx.font = `500 ${textPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = dx >= 0 ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(fmt(r, 'R'), ext.x + (dx >= 0 ? 4 : -4), ext.y);
  }
}

function tracePolylinePath(
  ctx: CanvasRenderingContext2D,
  vertices: Array<{ x: number; y: number; bulge?: number }>,
  closed: boolean,
  vp: Viewport,
  width: number,
  height: number,
) {
  if (vertices.length === 0) return;
  const first = worldToScreen(vertices[0], vp, width, height);
  ctx.moveTo(first.x, first.y);
  const segCount = closed ? vertices.length : vertices.length - 1;

  for (let i = 0; i < segCount; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const bulge = a.bulge ?? 0;
    if (Math.abs(bulge) > 1e-6) {
      const arc = bulgeToArc(a, b, bulge);
      if (arc) {
        const sc = worldToScreen(arc.center, vp, width, height);
        const rPx = arc.radius * vp.scale;
        // Canvas Y is flipped, so world CCW corresponds to canvas anticlockwise = true
        ctx.arc(sc.x, sc.y, rPx, -arc.startAngle, -arc.endAngle, arc.ccw);
        continue;
      }
    }
    const sb = worldToScreen(b, vp, width, height);
    ctx.lineTo(sb.x, sb.y);
  }
  if (closed) ctx.closePath();
}

export function drawEntity(
  ctx: CanvasRenderingContext2D,
  e: Entity,
  layer: Layer | undefined,
  drawing: Drawing,
  vp: Viewport,
  width: number,
  height: number,
  settings: DraftingSettings,
  overrideStyle?: { color?: string; dashed?: boolean; alpha?: number },
) {
  const strokeColor =
    overrideStyle?.color ??
    resolveColorHex(e.color, layer?.color ?? indexColor(7), settings.darkCanvas);
  const effectiveLt: Exclude<LinetypeName, 'ByLayer'> =
    e.linetype === 'ByLayer' ? layer?.linetype ?? 'Continuous' : e.linetype;
  const effectiveLw = e.lineweight >= 0 ? e.lineweight : layer?.lineweight ?? 25;

  ctx.save();
  if (overrideStyle?.alpha !== undefined) ctx.globalAlpha = overrideStyle.alpha;
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = settings.lineweightDisplay
    ? Math.max(1, Math.min(4.5, effectiveLw / 18))
    : 1.35;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (overrideStyle?.dashed) {
    ctx.setLineDash([6, 4]);
  } else {
    ctx.setLineDash(getDashPattern(effectiveLt, vp.scale, drawing.ltscale));
  }

  switch (e.type) {
    case 'point': {
      const sp = worldToScreen(e.position, vp, width, height);
      const r = 4;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(sp.x - r - 1.5, sp.y);
      ctx.lineTo(sp.x + r + 1.5, sp.y);
      ctx.moveTo(sp.x, sp.y - r - 1.5);
      ctx.lineTo(sp.x, sp.y + r + 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      if (
        !overrideStyle &&
        settings.showPointZLabels &&
        (e.position.z !== 0 || e.zSourceLayer !== undefined)
      ) {
        const zText = `Z:${e.position.z.toFixed(2)}`;
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(zText).width;
        const bx = sp.x + 7;
        const by = sp.y - 13;
        ctx.fillStyle = settings.darkCanvas
          ? 'rgba(14, 24, 34, 0.86)'
          : 'rgba(241, 245, 249, 0.92)';
        ctx.fillRect(bx, by, tw + 6, 13);
        ctx.strokeStyle = e.zSourceLayer ? '#22c55e' : '#38bdf8';
        ctx.lineWidth = 0.9;
        ctx.strokeRect(bx, by, tw + 6, 13);
        ctx.fillStyle = e.zSourceLayer
          ? settings.darkCanvas
            ? '#86efac'
            : '#15803d'
          : settings.darkCanvas
            ? '#7dd3fc'
            : '#0369a1';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(zText, bx + 3, by + 6.5);
      }
      break;
    }
    case 'line': {
      const s1 = worldToScreen(e.p1, vp, width, height);
      const s2 = worldToScreen(e.p2, vp, width, height);
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();
      break;
    }
    case 'lwpolyline': {
      ctx.beginPath();
      tracePolylinePath(ctx, e.vertices, e.closed, vp, width, height);
      ctx.stroke();
      break;
    }
    case 'circle': {
      const sc = worldToScreen(e.center, vp, width, height);
      const r = e.radius * vp.scale;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, Math.max(0.5, r), 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'arc': {
      const sc = worldToScreen(e.center, vp, width, height);
      const r = e.radius * vp.scale;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, Math.max(0.5, r), -e.startAngle, -e.endAngle, true);
      ctx.stroke();
      break;
    }
    case 'ellipse': {
      const sc = worldToScreen(e.center, vp, width, height);
      ctx.beginPath();
      ctx.ellipse(
        sc.x,
        sc.y,
        Math.max(0.5, e.rx * vp.scale),
        Math.max(0.5, e.ry * vp.scale),
        -e.rotation,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      break;
    }
    case 'text': {
      const sp = worldToScreen(e.insert, vp, width, height);
      const px = Math.max(6, e.height * vp.scale * 1.15);
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(-e.rotation);
      ctx.font = `500 ${px}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(formatCadText(e.value), 0, 0);
      ctx.restore();
      break;
    }
    case 'mtext': {
      const sp = worldToScreen(e.insert, vp, width, height);
      const px = Math.max(6, e.height * vp.scale * 1.15);
      const lines = formatCadText(e.contents).split(/\\P|\n/);
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(-e.rotation);
      ctx.font = `500 ${px}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      lines.forEach((line, idx) => {
        ctx.fillText(line, 0, idx * px * 1.45);
      });
      ctx.restore();
      break;
    }
    case 'dimension':
      drawDimension(ctx, e, drawing, vp, width, height, strokeColor);
      break;
    case 'hatch': {
      ctx.save();
      ctx.beginPath();
      tracePolylinePath(ctx, e.vertices, true, vp, width, height);
      ctx.clip();

      if (e.pattern === 'SOLID') {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = strokeColor;
        ctx.fill();
      } else {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const v of e.vertices) {
          const sv = worldToScreen(v, vp, width, height);
          minX = Math.min(minX, sv.x);
          minY = Math.min(minY, sv.y);
          maxX = Math.max(maxX, sv.x);
          maxY = Math.max(maxY, sv.y);
        }
        const spacing = Math.max(5, Math.min(20, 0.16 * e.scale * vp.scale));
        const span = Math.hypot(maxX - minX, maxY - minY);
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;

        const drawLines = (deg: number) => {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate((-deg * Math.PI) / 180);
          ctx.beginPath();
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          for (let y = -span; y <= span; y += spacing) {
            ctx.moveTo(-span, y);
            ctx.lineTo(span, y);
          }
          ctx.stroke();
          ctx.restore();
        };

        drawLines(45 + e.angle);
        if (e.pattern === 'ANSI37') {
          drawLines(-45 + e.angle);
        }
      }
      ctx.restore();
      break;
    }
  }

  ctx.restore();
}

function drawPreview(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  layerMap: Map<string, Layer>,
) {
  const { activeCommand, cursorWorld, viewport, width, height, drawing, selectedIds, settings } = state;
  if (!activeCommand || !cursorWorld) return;

  const previewColor = '#38bdf8';
  ctx.save();
  ctx.strokeStyle = previewColor;
  ctx.fillStyle = previewColor;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([5, 4]);

  const pts = activeCommand.points;
  const scCur = worldToScreen(cursorWorld, viewport, width, height);

  if (activeCommand.id === 'LINE' || activeCommand.id === 'PLINE' || activeCommand.id === 'AREA') {
    if (pts.length > 0) {
      ctx.beginPath();
      const first = worldToScreen(pts[0], viewport, width, height);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < pts.length; i++) {
        const s = worldToScreen(pts[i], viewport, width, height);
        ctx.lineTo(s.x, s.y);
      }
      ctx.lineTo(scCur.x, scCur.y);
      ctx.stroke();
    }
  } else if (activeCommand.id === 'CIRCLE' && pts.length === 1) {
    const sc = worldToScreen(pts[0], viewport, width, height);
    const r = dist(pts[0], cursorWorld) * viewport.scale * (activeCommand.diameterMode ? 0.5 : 1);
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, Math.max(1, r), 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sc.x, sc.y);
    ctx.lineTo(scCur.x, scCur.y);
    ctx.stroke();
  } else if (activeCommand.id === 'ARC') {
    if (pts.length === 1) {
      const s1 = worldToScreen(pts[0], viewport, width, height);
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(scCur.x, scCur.y);
      ctx.stroke();
    } else if (pts.length === 2) {
      const arc = arcFromThreePoints(pts[0], pts[1], cursorWorld);
      if (arc) {
        const sc = worldToScreen(arc.center, viewport, width, height);
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, arc.radius * viewport.scale, -arc.startAngle, -arc.endAngle, true);
        ctx.stroke();
      }
    }
  } else if ((activeCommand.id === 'RECTANG' || activeCommand.id === 'HATCH' || (activeCommand.id === 'ZOOM' && activeCommand.step === 1)) && pts.length === 1) {
    const s1 = worldToScreen(pts[0], viewport, width, height);
    ctx.strokeRect(
      Math.min(s1.x, scCur.x),
      Math.min(s1.y, scCur.y),
      Math.abs(scCur.x - s1.x),
      Math.abs(scCur.y - s1.y),
    );
  } else if (activeCommand.id === 'POLYGON' && pts.length === 1) {
    const sides = Math.max(3, Math.round(activeCommand.numberParam ?? 6));
    const r = dist(pts[0], cursorWorld);
    const a0 = Math.atan2(cursorWorld.y - pts[0].y, cursorWorld.x - pts[0].x);
    ctx.beginPath();
    for (let i = 0; i <= sides; i++) {
      const a = a0 + (i * Math.PI * 2) / sides;
      const sp = worldToScreen(
        { x: pts[0].x + Math.cos(a) * r, y: pts[0].y + Math.sin(a) * r },
        viewport,
        width,
        height,
      );
      if (i === 0) ctx.moveTo(sp.x, sp.y);
      else ctx.lineTo(sp.x, sp.y);
    }
    ctx.stroke();
  } else if (activeCommand.id === 'ELLIPSE' && pts.length >= 1) {
    const sc = worldToScreen(pts[0], viewport, width, height);
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.moveTo(sc.x, sc.y);
      ctx.lineTo(scCur.x, scCur.y);
      ctx.stroke();
    } else {
      const rx = dist(pts[0], pts[1]);
      const ry = Math.max(1e-4, dist(pts[0], cursorWorld));
      const rot = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      ctx.beginPath();
      ctx.ellipse(sc.x, sc.y, rx * viewport.scale, ry * viewport.scale, -rot, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (activeCommand.id === 'DIMLINEAR') {
    if (pts.length === 1) {
      const s1 = worldToScreen(pts[0], viewport, width, height);
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(scCur.x, scCur.y);
      ctx.stroke();
    } else if (pts.length === 2) {
      const dx = Math.abs(pts[1].x - pts[0].x);
      const dy = Math.abs(pts[1].y - pts[0].y);
      const vertical =
        dy > 1e-4 &&
        (Math.abs(cursorWorld.x - (pts[0].x + pts[1].x) * 0.5) >
          Math.abs(cursorWorld.y - (pts[0].y + pts[1].y) * 0.5) ||
          dx < 1e-4);
      const fakeDim: DimensionEntity = {
        id: 'preview',
        handle: '0',
        layer: drawing.currentLayer,
        color: indexColor(4),
        linetype: 'Continuous',
        lineweight: -1,
        type: 'dimension',
        kind: 'linear',
        p1: pts[0],
        p2: pts[1],
        defpt: cursorWorld,
        rotation: vertical ? Math.PI / 2 : 0,
        textOverride: '',
      };
      drawDimension(ctx, fakeDim, drawing, viewport, width, height, previewColor);
    }
  } else if (activeCommand.id === 'DIST' && pts.length === 1) {
    const s1 = worldToScreen(pts[0], viewport, width, height);
    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(scCur.x, scCur.y);
    ctx.stroke();
  } else if (
    (activeCommand.id === 'MOVE' ||
      activeCommand.id === 'COPY' ||
      activeCommand.id === 'ROTATE' ||
      activeCommand.id === 'SCALE' ||
      activeCommand.id === 'MIRROR') &&
    pts.length === 1
  ) {
    const base = pts[0];
    const sb = worldToScreen(base, viewport, width, height);
    ctx.beginPath();
    ctx.moveTo(sb.x, sb.y);
    ctx.lineTo(scCur.x, scCur.y);
    ctx.stroke();

    const dx = cursorWorld.x - base.x;
    const dy = cursorWorld.y - base.y;
    const ang = Math.atan2(dy, dx);
    const factor = Math.max(0.05, Math.hypot(dx, dy));

    for (const e of drawing.entities) {
      if (!selectedIds.has(e.id)) continue;
      let ghost = e;
      if (activeCommand.id === 'MOVE' || activeCommand.id === 'COPY') {
        ghost = translateEntity(e, dx, dy);
      } else if (activeCommand.id === 'ROTATE') {
        ghost = rotateEntity(e, base, ang);
      } else if (activeCommand.id === 'SCALE') {
        ghost = scaleEntity(e, base, factor);
      } else if (activeCommand.id === 'MIRROR') {
        ghost = mirrorEntity(e, base, cursorWorld);
      }
      drawEntity(ctx, ghost, layerMap.get(e.layer), drawing, viewport, width, height, settings, {
        color: '#38bdf8',
        dashed: true,
        alpha: 0.75,
      });
    }
  }

  ctx.restore();
}

function drawSnapMarker(
  ctx: CanvasRenderingContext2D,
  snap: SnapResult,
  vp: Viewport,
  width: number,
  height: number,
) {
  const s = worldToScreen(snap.point, vp, width, height);
  const r = 5.5;
  ctx.save();
  ctx.strokeStyle = snap.kind === 'grid' ? '#94a3b8' : '#22c55e';
  ctx.lineWidth = 1.75;
  ctx.setLineDash([]);

  ctx.beginPath();
  if (snap.kind === 'endpoint') {
    ctx.strokeRect(s.x - r, s.y - r, r * 2, r * 2);
  } else if (snap.kind === 'midpoint') {
    ctx.moveTo(s.x, s.y - r - 1);
    ctx.lineTo(s.x + r + 1, s.y + r);
    ctx.lineTo(s.x - r - 1, s.y + r);
    ctx.closePath();
    ctx.stroke();
  } else if (snap.kind === 'center') {
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (snap.kind === 'quadrant') {
    ctx.moveTo(s.x, s.y - r - 1);
    ctx.lineTo(s.x + r + 1, s.y);
    ctx.lineTo(s.x, s.y + r + 1);
    ctx.lineTo(s.x - r - 1, s.y);
    ctx.closePath();
    ctx.stroke();
  } else if (snap.kind === 'intersection') {
    ctx.moveTo(s.x - r, s.y - r);
    ctx.lineTo(s.x + r, s.y + r);
    ctx.moveTo(s.x + r, s.y - r);
    ctx.lineTo(s.x - r, s.y + r);
    ctx.stroke();
  } else if (snap.kind === 'node') {
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.moveTo(s.x - r, s.y - r);
    ctx.lineTo(s.x + r, s.y + r);
    ctx.moveTo(s.x + r, s.y - r);
    ctx.lineTo(s.x - r, s.y + r);
    ctx.stroke();
  } else {
    ctx.arc(s.x, s.y, 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (snap.kind !== 'grid') {
    ctx.font = '600 10px system-ui, sans-serif';
    const tw = ctx.measureText(snap.label).width;
    ctx.fillStyle = 'rgba(20, 26, 33, 0.88)';
    ctx.fillRect(s.x + 10, s.y - 20, tw + 8, 16);
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(s.x + 10, s.y - 20, tw + 8, 16);
    ctx.fillStyle = '#86efac';
    ctx.textBaseline = 'middle';
    ctx.fillText(snap.label, s.x + 14, s.y - 12);
  }
  ctx.restore();
}

function drawUcsIcon(ctx: CanvasRenderingContext2D, height: number, dark: boolean) {
  const ox = 36;
  const oy = height - 36;
  const len = 34;

  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.setLineDash([]);

  // X axis (red)
  ctx.strokeStyle = '#ef4444';
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.lineTo(ox + len, oy);
  ctx.stroke();
  ctx.font = '700 10px ui-monospace, monospace';
  ctx.fillText('X', ox + len + 4, oy + 3);

  // Y axis (green)
  ctx.strokeStyle = '#22c55e';
  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.lineTo(ox, oy - len);
  ctx.stroke();
  ctx.fillText('Y', ox - 3, oy - len - 5);

  // Origin square
  ctx.strokeStyle = dark ? '#cbd5e1' : '#334155';
  ctx.strokeRect(ox - 3.5, oy - 3.5, 7, 7);
  ctx.restore();
}

export function renderCadCanvas(ctx: CanvasRenderingContext2D, state: RenderState) {
  const { drawing, viewport, width, height, selectedIds, hoveredId, settings } = state;
  const layerMap = new Map(drawing.layers.map((l) => [l.name, l]));

  drawGridAndAxes(ctx, viewport, width, height, settings);

  // Draw hatches first, then geometry, then dimensions/text
  const order: Record<Entity['type'], number> = {
    hatch: 0,
    line: 1,
    lwpolyline: 1,
    circle: 1,
    arc: 1,
    ellipse: 1,
    point: 2,
    dimension: 3,
    text: 4,
    mtext: 4,
  };
  const sorted = [...drawing.entities].sort((a, b) => order[a.type] - order[b.type]);

  for (const e of sorted) {
    const layer = layerMap.get(e.layer);
    if (layer && (!layer.on || layer.frozen)) continue;
    drawEntity(ctx, e, layer, drawing, viewport, width, height, settings);

    if (selectedIds.has(e.id)) {
      drawEntity(ctx, e, layer, drawing, viewport, width, height, settings, {
        color: '#38bdf8',
        dashed: true,
        alpha: 0.95,
      });

      if (settings.showPointZLabels && (e.type === 'line' || e.type === 'lwpolyline')) {
        const verts: Vec2[] = e.type === 'line' ? [e.p1, e.p2] : e.vertices;
        ctx.save();
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        for (const v of verts) {
          if (v.z === undefined || v.z === 0) continue;
          const sp = worldToScreen(v, viewport, width, height);
          const zText = `Z:${v.z.toFixed(2)}`;
          const tw = ctx.measureText(zText).width;
          const bx = sp.x + 7;
          const by = sp.y - 13;
          ctx.fillStyle = 'rgba(14, 24, 34, 0.9)';
          ctx.fillRect(bx, by, tw + 6, 13);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 0.9;
          ctx.strokeRect(bx, by, tw + 6, 13);
          ctx.fillStyle = '#7dd3fc';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillText(zText, bx + 3, by + 6.5);
        }
        ctx.restore();
      }
    } else if (hoveredId === e.id && !state.activeCommand) {
      drawEntity(ctx, e, layer, drawing, viewport, width, height, settings, {
        color: settings.darkCanvas ? '#ffffff' : '#0284c7',
        alpha: 0.55,
      });
    }
  }

  // Draw grips for selected entities (when no command active)
  if (!state.activeCommand && selectedIds.size > 0 && selectedIds.size <= 25) {
    ctx.save();
    for (const e of drawing.entities) {
      if (!selectedIds.has(e.id)) continue;
      const grips = getEntityGrips(e);
      for (const g of grips) {
        const sp = worldToScreen(g.point, viewport, width, height);
        const isHot =
          state.hotGrip?.entityId === g.entityId && state.hotGrip?.gripIndex === g.gripIndex;
        ctx.fillStyle = isHot ? '#ef4444' : '#3b82f6';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.fillRect(sp.x - 4, sp.y - 4, 8, 8);
        ctx.strokeRect(sp.x - 4, sp.y - 4, 8, 8);
      }
    }
    ctx.restore();
  }

  // Command preview
  drawPreview(ctx, state, layerMap);

  // Selection box (Window = blue left-to-right, Crossing = green right-to-left)
  if (state.selectionBox) {
    const { start, end } = state.selectionBox;
    const isCrossing = end.x < start.x;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    ctx.save();
    ctx.fillStyle = isCrossing ? 'rgba(34, 197, 94, 0.14)' : 'rgba(59, 130, 246, 0.15)';
    ctx.strokeStyle = isCrossing ? '#22c55e' : '#3b82f6';
    ctx.lineWidth = 1;
    ctx.setLineDash(isCrossing ? [5, 4] : []);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  // Snap marker
  if (state.snap) {
    drawSnapMarker(ctx, state.snap, viewport, width, height);
  }

  // Crosshair cursor
  if (state.cursorScreen) {
    const cx = Math.round(state.cursorScreen.x) + 0.5;
    const cy = Math.round(state.cursorScreen.y) + 0.5;
    ctx.save();
    ctx.strokeStyle = settings.darkCanvas ? 'rgba(226, 232, 240, 0.65)' : 'rgba(15, 23, 42, 0.65)';
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(width, cy);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, height);
    ctx.stroke();

    // Pickbox when idle or selecting
    if (!state.activeCommand || state.activeCommand.id === 'OFFSET' || state.activeCommand.id === 'DIMRADIUS' || state.activeCommand.id === 'DIMDIAMETER') {
      ctx.strokeRect(cx - 5, cy - 5, 10, 10);
    }

    // Dynamic distance / angle readout during active draw/modify
    if (state.activeCommand && state.activeCommand.points.length > 0 && state.cursorWorld) {
      const last = state.activeCommand.points[state.activeCommand.points.length - 1];
      const d = dist(last, state.cursorWorld);
      let deg = (Math.atan2(state.cursorWorld.y - last.y, state.cursorWorld.x - last.x) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const hud = `${d.toFixed(3)}  ∠${deg.toFixed(1)}°`;
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(hud).width;
      const bx = Math.min(width - tw - 16, state.cursorScreen.x + 14);
      const by = Math.max(10, state.cursorScreen.y + 14);
      ctx.fillStyle = 'rgba(15, 23, 32, 0.9)';
      ctx.fillRect(bx, by, tw + 10, 18);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      ctx.strokeRect(bx, by, tw + 10, 18);
      ctx.fillStyle = '#e0f2fe';
      ctx.textBaseline = 'middle';
      ctx.fillText(hud, bx + 5, by + 9);
    }
    ctx.restore();
  }

  // UCS icon
  drawUcsIcon(ctx, height, settings.darkCanvas);
}
