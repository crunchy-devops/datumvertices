export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export type CadColor =
  | { kind: 'byLayer' }
  | { kind: 'byBlock' }
  | { kind: 'index'; value: number }
  | { kind: 'true'; value: Rgb };

export const BY_LAYER: CadColor = { kind: 'byLayer' };
export const BY_BLOCK: CadColor = { kind: 'byBlock' };

export function indexColor(value: number): CadColor {
  return { kind: 'index', value: Math.max(1, Math.min(255, Math.round(value))) };
}

export function trueColor(r: number, g: number, b: number): CadColor {
  return { kind: 'true', value: { r, g, b } };
}

function hueFractions(h: number): [number, number, number] {
  const seg = Math.floor(h / 4);
  const t = (h % 4) / 4.0;
  switch (seg) {
    case 0:
      return [1.0, t, 0.0];
    case 1:
      return [1.0 - t, 1.0, 0.0];
    case 2:
      return [0.0, 1.0, t];
    case 3:
      return [0.0, 1.0 - t, 1.0];
    case 4:
      return [t, 0.0, 1.0];
    default:
      return [1.0, 0.0, 1.0 - t];
  }
}

function buildPalette(): Rgb[] {
  const palette: Rgb[] = Array.from({ length: 256 }, () => ({ r: 0, g: 0, b: 0 }));
  const base: Rgb[] = [
    { r: 0, g: 0, b: 0 },
    { r: 255, g: 0, b: 0 },
    { r: 255, g: 255, b: 0 },
    { r: 0, g: 255, b: 0 },
    { r: 0, g: 255, b: 255 },
    { r: 0, g: 0, b: 255 },
    { r: 255, g: 0, b: 255 },
    { r: 255, g: 255, b: 255 },
    { r: 105, g: 112, b: 122 },
    { r: 148, g: 156, b: 168 },
  ];
  for (let i = 0; i < base.length; i++) {
    palette[i] = base[i];
  }
  const values = [255.0, 204.0, 153.0, 127.0, 76.0];
  for (let index = 10; index < 250; index++) {
    const hue = Math.floor((index - 10) / 10);
    const sub = index % 10;
    const value = values[Math.floor(sub / 2)] ?? 255.0;
    const half = sub % 2 === 1;
    const [red, green, blue] = hueFractions(hue);
    const ch = (f: number) => {
      const ff = half ? 0.5 + 0.5 * f : f;
      return Math.max(0, Math.min(255, Math.floor(value * ff)));
    };
    palette[index] = { r: ch(red), g: ch(green), b: ch(blue) };
  }
  const greys = [51, 80, 105, 130, 190, 255];
  for (let i = 0; i < greys.length; i++) {
    const g = greys[i];
    palette[250 + i] = { r: g, g, b: g };
  }
  return palette;
}

export const ACI_PALETTE: Rgb[] = buildPalette();

export function aciRgb(i: number): Rgb {
  return ACI_PALETTE[i] ?? { r: 255, g: 255, b: 255 };
}

export function rgbToHex(c: Rgb): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export function luma(c: Rgb): number {
  return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255.0;
}

export function resolveColorHex(
  entityColor: CadColor,
  layerColor: CadColor,
  darkBg: boolean,
): string {
  let effective = entityColor;
  if (effective.kind === 'byLayer' || effective.kind === 'byBlock') {
    effective = layerColor.kind === 'byLayer' || layerColor.kind === 'byBlock'
      ? indexColor(7)
      : layerColor;
  }
  if (effective.kind === 'index') {
    if (effective.value === 7) {
      return darkBg ? '#f1f5f9' : '#111827';
    }
    return rgbToHex(aciRgb(effective.value));
  }
  if (effective.kind === 'true') {
    return rgbToHex(effective.value);
  }
  return darkBg ? '#f1f5f9' : '#111827';
}

export function colorToAci(c: CadColor): number {
  switch (c.kind) {
    case 'byLayer':
      return 256;
    case 'byBlock':
      return 0;
    case 'index':
      return c.value;
    case 'true':
      return nearestAci(c.value);
  }
}

export function nearestAci(c: Rgb): number {
  let bestDist = Infinity;
  let best = 7;
  for (let i = 1; i <= 255; i++) {
    const p = aciRgb(i);
    const d = (p.r - c.r) ** 2 + (p.g - c.g) ** 2 + (p.b - c.b) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

export function colorName(c: CadColor): string {
  if (c.kind === 'byLayer') return 'ByLayer';
  if (c.kind === 'byBlock') return 'ByBlock';
  if (c.kind === 'true') return `${c.value.r},${c.value.g},${c.value.b}`;
  const names: Record<number, string> = {
    1: 'Red',
    2: 'Yellow',
    3: 'Green',
    4: 'Cyan',
    5: 'Blue',
    6: 'Magenta',
    7: 'White',
    8: 'Dark Gray',
    9: 'Light Gray',
  };
  return names[c.value] ?? `Color ${c.value}`;
}

export const QUICK_ACI_COLORS = [
  { index: 7, label: 'White (7)' },
  { index: 1, label: 'Red (1)' },
  { index: 2, label: 'Yellow (2)' },
  { index: 3, label: 'Green (3)' },
  { index: 4, label: 'Cyan (4)' },
  { index: 5, label: 'Blue (5)' },
  { index: 6, label: 'Magenta (6)' },
  { index: 8, label: 'Dark Gray (8)' },
  { index: 9, label: 'Light Gray (9)' },
  { index: 30, label: 'Orange (30)' },
];
