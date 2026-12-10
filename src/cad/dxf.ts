import { BY_LAYER, colorToAci, indexColor, resolveColorHex } from './color';
import { drawingBounds, samplePolylinePoints } from './geom';
import type { Drawing, Entity, Layer, LinetypeName, PolyVertex } from './types';

function pairLines(text: string): Array<{ code: number; value: string }> {
  const raw = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: Array<{ code: number; value: string }> = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const code = Number.parseInt(raw[i].trim(), 10);
    if (!Number.isNaN(code)) {
      pairs.push({ code, value: raw[i + 1].trim() });
    }
  }
  return pairs;
}

function normalizeLinetype(lt: string): Exclude<LinetypeName, 'ByLayer'> {
  const up = lt.toUpperCase();
  if (up.includes('CENTER')) return 'CENTER';
  if (up.includes('HIDDEN')) return 'HIDDEN';
  if (up.includes('DASHDOT')) return 'DASHDOT';
  if (up.includes('DASH')) return 'DASHED';
  return 'Continuous';
}

export function parseDxf(text: string, fileName: string): Drawing {
  const pairs = pairLines(text);
  const layers: Layer[] = [
    {
      name: '0',
      color: indexColor(7),
      linetype: 'Continuous',
      lineweight: 25,
      on: true,
      frozen: false,
      locked: false,
    },
  ];
  const layerMap = new Map<string, Layer>([['0', layers[0]]]);
  const entities: Entity[] = [];
  let nextHandle = 256;

  const ensureLayer = (name: string) => {
    const clean = name || '0';
    if (!layerMap.has(clean)) {
      const l: Layer = {
        name: clean,
        color: indexColor(7),
        linetype: 'Continuous',
        lineweight: 25,
        on: true,
        frozen: false,
        locked: false,
      };
      layers.push(l);
      layerMap.set(clean, l);
    }
    return clean;
  };

  let section = '';
  let i = 0;

  while (i < pairs.length) {
    const { code, value } = pairs[i];
    if (code === 0 && value === 'SECTION') {
      if (i + 1 < pairs.length && pairs[i + 1].code === 2) {
        section = pairs[i + 1].value.toUpperCase();
        i += 2;
        continue;
      }
    } else if (code === 0 && value === 'ENDSEC') {
      section = '';
      i += 1;
      continue;
    }

    if (section === 'TABLES' && code === 0 && value === 'LAYER') {
      i += 1;
      let name = '';
      let aci = 7;
      let lt: Exclude<LinetypeName, 'ByLayer'> = 'Continuous';
      let flags = 0;
      while (i < pairs.length && pairs[i].code !== 0) {
        const p = pairs[i];
        if (p.code === 2) name = p.value;
        if (p.code === 62) aci = Number.parseInt(p.value, 10) || 7;
        if (p.code === 6) lt = normalizeLinetype(p.value);
        if (p.code === 70) flags = Number.parseInt(p.value, 10) || 0;
        i += 1;
      }
      if (name) {
        const on = aci >= 0;
        const layer: Layer = {
          name,
          color: indexColor(Math.abs(aci) || 7),
          linetype: lt,
          lineweight: 25,
          on,
          frozen: (flags & 1) !== 0,
          locked: (flags & 4) !== 0,
        };
        if (layerMap.has(name)) {
          Object.assign(layerMap.get(name)!, layer);
        } else {
          layers.push(layer);
          layerMap.set(name, layer);
        }
      }
      continue;
    }

    if (section === 'ENTITIES' && code === 0) {
      const kind = value.toUpperCase();
      i += 1;
      const g: Array<{ code: number; value: string }> = [];
      while (i < pairs.length && pairs[i].code !== 0) {
        g.push(pairs[i]);
        i += 1;
      }

      const num = (c: number, fallback = 0) => {
        const found = g.find((p) => p.code === c);
        if (!found) return fallback;
        const v = Number.parseFloat(found.value);
        return Number.isFinite(v) ? v : fallback;
      };
      const str = (c: number, fallback = '') => g.find((p) => p.code === c)?.value ?? fallback;

      const handle = (nextHandle++).toString(16).toUpperCase();
      const layer = ensureLayer(str(8, '0'));
      const aciRaw = g.find((p) => p.code === 62);
      const color = aciRaw ? indexColor(Math.abs(Number.parseInt(aciRaw.value, 10) || 7)) : BY_LAYER;
      const ltRaw = str(6, '');
      const linetype: LinetypeName = ltRaw ? normalizeLinetype(ltRaw) : 'ByLayer';
      const common = { id: `e_${handle}`, handle, layer, color, linetype, lineweight: -1 };

      if (kind === 'POINT' || kind === 'TCPOINTENTITY') {
        entities.push({
          ...common,
          type: 'point',
          position: { x: num(10), y: num(20), z: num(30, 0) },
          markerSize: num(40, 0.25),
        });
      } else if (kind === 'LINE') {
        entities.push({
          ...common,
          type: 'line',
          p1: { x: num(10), y: num(20), z: num(30, 0) },
          p2: { x: num(11), y: num(21), z: num(31, 0) },
        });
      } else if (kind === 'CIRCLE') {
        entities.push({
          ...common,
          type: 'circle',
          center: { x: num(10), y: num(20), z: num(30, 0) },
          radius: Math.max(1e-4, num(40, 1)),
        });
      } else if (kind === 'ARC') {
        entities.push({
          ...common,
          type: 'arc',
          center: { x: num(10), y: num(20), z: num(30, 0) },
          radius: Math.max(1e-4, num(40, 1)),
          startAngle: (num(50) * Math.PI) / 180,
          endAngle: (num(51, 90) * Math.PI) / 180,
        });
      } else if (kind === 'LWPOLYLINE') {
        const elev = num(38, 0);
        const vertices: PolyVertex[] = [];
        let cur: PolyVertex | null = null;
        for (const p of g) {
          if (p.code === 10) {
            if (cur) vertices.push(cur);
            cur = { x: Number.parseFloat(p.value) || 0, y: 0, z: elev };
          } else if (p.code === 20 && cur) {
            cur.y = Number.parseFloat(p.value) || 0;
          } else if (p.code === 42 && cur) {
            cur.bulge = Number.parseFloat(p.value) || 0;
          }
        }
        if (cur) vertices.push(cur);
        const closed = (num(70) & 1) !== 0;
        if (vertices.length >= 2) {
          entities.push({ ...common, type: 'lwpolyline', vertices, closed });
        }
      } else if (kind === 'ELLIPSE') {
        const cx = num(10);
        const cy = num(20);
        const cz = num(30, 0);
        const mx = num(11, 1);
        const my = num(21, 0);
        const rx = Math.max(1e-4, Math.hypot(mx, my));
        const ratio = Math.max(0.01, num(40, 0.5));
        entities.push({
          ...common,
          type: 'ellipse',
          center: { x: cx, y: cy, z: cz },
          rx,
          ry: rx * ratio,
          rotation: Math.atan2(my, mx),
        });
      } else if (kind === 'TEXT') {
        const hasAlign = g.some((p) => p.code === 11) && g.some((p) => p.code === 21);
        entities.push({
          ...common,
          type: 'text',
          insert: { x: num(10), y: num(20), z: num(30, 0) },
          alignPt: hasAlign ? { x: num(11), y: num(21), z: num(31, 0) } : undefined,
          height: Math.max(0.05, num(40, 0.25)),
          value: str(1, ''),
          rotation: (num(50) * Math.PI) / 180,
        });
      } else if (kind === 'MTEXT') {
        const textParts = g.filter((p) => p.code === 3 || p.code === 1).map((p) => p.value);
        entities.push({
          ...common,
          type: 'mtext',
          insert: { x: num(10), y: num(20), z: num(30, 0) },
          height: Math.max(0.05, num(40, 0.25)),
          width: Math.max(1, num(41, 4)),
          contents: textParts.join(''),
          rotation: (num(50) * Math.PI) / 180,
        });
      }
      continue;
    }

    i += 1;
  }

  return {
    name: fileName.endsWith('.dxf') ? fileName : `${fileName}.dxf`,
    dirty: false,
    units: 'metric',
    layers,
    currentLayer: layers[0]?.name ?? '0',
    entities,
    ltscale: 1,
    dimStyle: {
      arrowSize: 0.2,
      textHeight: 0.22,
      decimals: 2,
      textGap: 0.08,
      extOffset: 0.08,
      extExtend: 0.12,
    },
    nextHandle,
  };
}

export function serializeDxf(drawing: Drawing): string {
  const out: string[] = [];
  const push = (code: number, value: string | number) => {
    out.push(String(code), String(value));
  };

  push(0, 'SECTION');
  push(2, 'HEADER');
  push(9, '$ACADVER');
  push(1, 'AC1015');
  push(9, '$LTSCALE');
  push(40, drawing.ltscale);
  push(0, 'ENDSEC');

  push(0, 'SECTION');
  push(2, 'TABLES');
  push(0, 'TABLE');
  push(2, 'LAYER');
  push(70, drawing.layers.length);
  for (const l of drawing.layers) {
    push(0, 'LAYER');
    push(2, l.name);
    push(70, (l.frozen ? 1 : 0) | (l.locked ? 4 : 0));
    const aci = Math.max(1, Math.min(255, colorToAci(l.color) === 256 ? 7 : colorToAci(l.color)));
    push(62, l.on ? aci : -aci);
    push(6, l.linetype);
  }
  push(0, 'ENDTAB');
  push(0, 'ENDSEC');

  push(0, 'SECTION');
  push(2, 'ENTITIES');
  for (const e of drawing.entities) {
    const writeCommon = () => {
      push(8, e.layer);
      const aci = colorToAci(e.color);
      if (aci > 0 && aci < 256) push(62, aci);
      if (e.linetype !== 'ByLayer') push(6, e.linetype);
    };

    switch (e.type) {
      case 'point':
        push(0, 'POINT');
        writeCommon();
        push(10, e.position.x);
        push(20, e.position.y);
        push(30, e.position.z);
        break;
      case 'line':
        push(0, 'LINE');
        writeCommon();
        push(10, e.p1.x);
        push(20, e.p1.y);
        push(30, e.p1.z ?? 0);
        push(11, e.p2.x);
        push(21, e.p2.y);
        push(31, e.p2.z ?? 0);
        break;
      case 'circle':
        push(0, 'CIRCLE');
        writeCommon();
        push(10, e.center.x);
        push(20, e.center.y);
        push(30, e.center.z ?? 0);
        push(40, e.radius);
        break;
      case 'arc':
        push(0, 'ARC');
        writeCommon();
        push(10, e.center.x);
        push(20, e.center.y);
        push(30, e.center.z ?? 0);
        push(40, e.radius);
        push(50, (e.startAngle * 180) / Math.PI);
        push(51, (e.endAngle * 180) / Math.PI);
        break;
      case 'lwpolyline':
        push(0, 'LWPOLYLINE');
        writeCommon();
        push(90, e.vertices.length);
        push(70, e.closed ? 1 : 0);
        if (e.vertices[0]?.z !== undefined && e.vertices[0].z !== 0) {
          push(38, e.vertices[0].z);
        }
        for (const v of e.vertices) {
          push(10, v.x);
          push(20, v.y);
          if (v.bulge && Math.abs(v.bulge) > 1e-9) push(42, v.bulge);
        }
        break;
      case 'ellipse':
        push(0, 'ELLIPSE');
        writeCommon();
        push(10, e.center.x);
        push(20, e.center.y);
        push(30, e.center.z ?? 0);
        push(11, Math.cos(e.rotation) * e.rx);
        push(21, Math.sin(e.rotation) * e.rx);
        push(40, e.ry / Math.max(1e-6, e.rx));
        push(41, 0);
        push(42, Math.PI * 2);
        break;
      case 'text':
        push(0, 'TEXT');
        writeCommon();
        push(10, e.insert.x);
        push(20, e.insert.y);
        push(30, e.insert.z ?? 0);
        push(40, e.height);
        push(50, (e.rotation * 180) / Math.PI);
        push(1, e.value);
        break;
      case 'mtext':
        push(0, 'MTEXT');
        writeCommon();
        push(10, e.insert.x);
        push(20, e.insert.y);
        push(30, e.insert.z ?? 0);
        push(40, e.height);
        push(41, e.width);
        push(1, e.contents);
        break;
      case 'hatch':
        push(0, 'LWPOLYLINE');
        writeCommon();
        push(90, e.vertices.length);
        push(70, 1);
        for (const v of e.vertices) {
          push(10, v.x);
          push(20, v.y);
        }
        break;
      case 'dimension':
        push(0, 'LINE');
        writeCommon();
        push(10, e.p1.x);
        push(20, e.p1.y);
        push(11, e.p2.x);
        push(21, e.p2.y);
        break;
    }
  }
  push(0, 'ENDSEC');
  push(0, 'EOF');

  return out.join('\n') + '\n';
}

export function exportDrawingToSvg(drawing: Drawing, darkBg: boolean): string {
  const b = drawingBounds(drawing.entities) ?? { minX: 0, minY: 0, maxX: 20, maxY: 10 };
  const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.06 || 1;
  const minX = b.minX - pad;
  const minY = b.minY - pad;
  const w = Math.max(0.1, b.maxX - b.minX + pad * 2);
  const h = Math.max(0.1, b.maxY - b.minY + pad * 2);
  const sw = Math.max(w, h) * 0.0022;

  const layerMap = new Map(drawing.layers.map((l) => [l.name, l]));
  const bg = darkBg ? '#212830' : '#ffffff';
  const els: string[] = [];
  const fy = (y: number) => b.maxY + b.minY - y;

  for (const e of drawing.entities) {
    const layer = layerMap.get(e.layer);
    if (layer && (!layer.on || layer.frozen)) continue;
    const stroke = resolveColorHex(e.color, layer?.color ?? indexColor(7), darkBg);

    if (e.type === 'point') {
      const r = sw * 2.5;
      els.push(`<circle cx="${e.position.x}" cy="${fy(e.position.y)}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${sw}" />`);
    } else if (e.type === 'line') {
      els.push(`<line x1="${e.p1.x}" y1="${fy(e.p1.y)}" x2="${e.p2.x}" y2="${fy(e.p2.y)}" stroke="${stroke}" stroke-width="${sw}" />`);
    } else if (e.type === 'circle') {
      els.push(`<circle cx="${e.center.x}" cy="${fy(e.center.y)}" r="${e.radius}" fill="none" stroke="${stroke}" stroke-width="${sw}" />`);
    } else if (e.type === 'lwpolyline' || e.type === 'hatch') {
      const pts = samplePolylinePoints(e.vertices, e.type === 'hatch' ? true : e.closed);
      const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x},${fy(p.y)}`).join(' ');
      const fill = e.type === 'hatch' ? stroke : 'none';
      const op = e.type === 'hatch' ? '0.22' : '1';
      els.push(`<path d="${d}" fill="${fill}" fill-opacity="${op}" stroke="${stroke}" stroke-width="${sw}" />`);
    } else if (e.type === 'text') {
      const esc = e.value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      els.push(`<text x="${e.insert.x}" y="${fy(e.insert.y)}" fill="${stroke}" font-size="${e.height * 1.1}" font-family="monospace">${esc}</text>`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${fy(minY + h)} ${w} ${h}" style="background:${bg}">\n${els.join('\n')}\n</svg>\n`;
}
