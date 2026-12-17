// Colour parsing and mixing for the build canvas. Computed styles arrive as
// rgb(), rgba() or color(srgb …); colours are [r, g, b, a] with r, g, b in 0-255.

const probe = document.createElement('canvas').getContext('2d');

const channel = (token) => (token.endsWith('%') ? parseFloat(token) / 100 : parseFloat(token));
const tokens = (list) => list.trim().split(/[\s,/]+/).filter(Boolean);

export function parseColor(value) {
  if (!value || value === 'none' || value === 'transparent') return null;

  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    const digits = hex[1].length <= 4 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    const byte = (i) => parseInt(digits.slice(i, i + 2), 16);
    return [byte(0), byte(2), byte(4), digits.length === 8 ? byte(6) / 255 : 1];
  }

  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
    const [r, g, b, a] = tokens(rgb[1]);
    return [parseFloat(r), parseFloat(g), parseFloat(b), a === undefined ? 1 : channel(a)];
  }

  const srgb = /^color\(srgb\s+([^)]+)\)$/.exec(value);
  if (srgb) {
    const [r, g, b, a] = tokens(srgb[1]);
    return [channel(r) * 255, channel(g) * 255, channel(b) * 255, a === undefined ? 1 : channel(a)];
  }

  // Anything else (named colours, lab(), oklch()): let the canvas normalise it.
  probe.fillStyle = '#000';
  probe.fillStyle = value;
  const normalised = probe.fillStyle;
  return normalised === value || !/^(#|rgba?\()/.test(normalised) ? null : parseColor(normalised);
}

export const toCss = ([r, g, b, a]) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a.toFixed(3)})`;

export const toHex = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export const withAlpha = (color, alpha) => [color[0], color[1], color[2], color[3] * alpha];

export const mix = (from, to, t) => [
  from[0] + (to[0] - from[0]) * t,
  from[1] + (to[1] - from[1]) * t,
  from[2] + (to[2] - from[2]) * t,
  from[3] + (to[3] - from[3]) * t,
];

const luminance = ([r, g, b]) => {
  const lin = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

// WCAG contrast ratio of two opaque colours.
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
