// Draws the page as the swarms build it. Pure with respect to time: given t and
// a camera pose it paints the stage, section slabs, boxes, rules, strokes and
// text in their current state, then the Style seam and Verify flashes on top.

import { clamp, easeOutExpo } from '../hero/signal.js';
import { mix, toCss, withAlpha } from './color.js';
import { painted, span, wipeFront } from './timeline.js';

const GRID = 40;
const SUPPORTS_SPACING = 'letterSpacing' in CanvasRenderingContext2D.prototype;

function gridPattern(ctx, color) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 64;
  const g = tile.getContext('2d');
  g.fillStyle = toCss(color);
  g.beginPath();
  g.arc(32, 32, 2.4, 0, Math.PI * 2);
  g.fill();
  const pattern = ctx.createPattern(tile, 'repeat');
  pattern.setTransform(new DOMMatrix().translate(-GRID / 2, -GRID / 2).scale(GRID / 64));
  return pattern;
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (r > 0.5 && ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

export function createScene({ ctx, page, theme }) {
  const { sections, units, docW } = page;
  const slabs = units.filter((unit) => unit.kind === 'slab');
  const layers = {
    box: units.filter((unit) => unit.kind === 'box'),
    rule: units.filter((unit) => unit.kind === 'rule'),
    stroke: units.filter((unit) => unit.kind === 'stroke'),
    text: units.filter((unit) => unit.kind === 'text'),
  };
  const dots = gridPattern(ctx, withAlpha(theme.grid, 0.35));
  const stageCss = toCss(theme.stage);
  const monoFont = (size) => `500 ${size}px ${theme.mono}`;

  const dashed = (unit, p) => {
    const perimeter = 2 * (unit.w + unit.h);
    ctx.setLineDash(p < 1 ? [perimeter * p, perimeter] : []);
  };

  function drawSlab(slab, t, hair, y0, y1) {
    const sec = slab.section;
    if (sec.bottom < y0 || sec.top > y1) return;
    const done = clamp(wipeFront(sec, t) - sec.top, 0, sec.height);
    const p = easeOutExpo(span(t, slab.s0, slab.s1));
    if (p > 0 && done < sec.height) {
      dashed(slab, p);
      ctx.strokeStyle = toCss(withAlpha(theme.draft, 0.55));
      ctx.lineWidth = hair;
      ctx.strokeRect(hair, sec.top + hair, docW - hair * 2, sec.height - hair * 2);
      ctx.setLineDash([]);
    }
    if (done > 0) {
      ctx.fillStyle = toCss(sec.bg);
      ctx.fillRect(0, sec.top, docW, Math.min(sec.height, done + hair));
      // A hairline edge keeps the paper legible against the stage.
      ctx.strokeStyle = toCss(withAlpha(theme.grid, 0.5));
      ctx.lineWidth = hair;
      ctx.strokeRect(hair / 2, sec.top, docW - hair, Math.min(sec.height, done));
    }
  }

  function drawBox(unit, t, hair) {
    const p = easeOutExpo(span(t, unit.s0, unit.s1));
    if (p <= 0) return;
    const st = painted(unit.section, unit, t);
    roundedRect(ctx, unit.x, unit.y, unit.w, unit.h, unit.radius);
    if (unit.fill && st > 0) {
      ctx.fillStyle = toCss(withAlpha(unit.fill, st));
      ctx.fill();
    }
    if (st < 1) {
      dashed(unit, p);
      ctx.strokeStyle = toCss(withAlpha(theme.draft, 0.55 * (1 - st)));
      ctx.lineWidth = hair;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (unit.stroke && st > 0) {
      ctx.strokeStyle = toCss(withAlpha(unit.stroke.col, st));
      ctx.lineWidth = unit.stroke.w;
      ctx.stroke();
    }
  }

  function drawRule(unit, t, hair) {
    const p = easeOutExpo(span(t, unit.s0, unit.s1));
    if (p <= 0) return;
    const st = painted(unit.section, unit, t);
    ctx.strokeStyle = toCss(mix(withAlpha(theme.draft, 0.6), unit.stroke.col, st));
    ctx.lineWidth = Math.max(unit.width, hair);
    ctx.beginPath();
    ctx.moveTo(unit.x, unit.y);
    ctx.lineTo(unit.x + unit.w * p, unit.y + unit.h * p);
    ctx.stroke();
  }

  function drawStroke(unit, t, hair) {
    const p = span(t, unit.c0, unit.c1);
    if (p <= 0) return;
    const st = painted(unit.section, unit, t);
    const limit = unit.total * p;
    const { points, lengths, count } = unit;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 1; i < count; i += 1) {
      if (lengths[i] >= limit) {
        const span = lengths[i] - lengths[i - 1] || 1;
        const f = (limit - lengths[i - 1]) / span;
        ctx.lineTo(points[i * 2 - 2] + (points[i * 2] - points[i * 2 - 2]) * f, points[i * 2 - 1] + (points[i * 2 + 1] - points[i * 2 - 1]) * f);
        break;
      }
      ctx.lineTo(points[i * 2], points[i * 2 + 1]);
    }
    ctx.strokeStyle = toCss(mix(withAlpha(theme.draft, 0.9), unit.stroke, st));
    ctx.lineWidth = Math.max(unit.width, hair);
    ctx.setLineDash(unit.dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawText(unit, t) {
    const sp = span(t, unit.s0, unit.s1);
    const cp = span(t, unit.c0, unit.c1);
    if (sp <= 0) return;
    if (cp < 1) {
      // A skeleton line holds the place until the words arrive.
      ctx.fillStyle = toCss(withAlpha(theme.draft, 0.1 * (1 - cp)));
      ctx.fillRect(unit.x, unit.base - unit.size * 0.62, unit.w * easeOutExpo(sp), unit.size * 0.62);
    }
    if (cp <= 0) return;
    const st = painted(unit.section, unit, t);
    ctx.font = unit.font;
    if (SUPPORTS_SPACING) ctx.letterSpacing = unit.ls;
    ctx.fillStyle = toCss(mix(theme.draft, unit.color, st));
    const shown = cp >= 1 ? unit.text : unit.text.slice(0, Math.ceil(unit.text.length * (1 - (1 - cp) ** 2)));
    ctx.fillText(shown, unit.x, unit.base);
    if (cp < 1) {
      // A caret rides the end of the line as it is typed.
      ctx.fillStyle = toCss(theme.draft);
      ctx.fillRect(unit.x + ctx.measureText(shown).width + unit.size * 0.04, unit.base - unit.ascent * 0.92, Math.min(Math.max(unit.size * 0.05, 1.2), 3.5), unit.ascent * 0.92 + unit.descent * 0.2);
    }
  }

  // A ring opens around a piece as Verify passes it, then a tick. Dark sections need the pale ink.
  function drawCheck(unit, t, hair) {
    const p = span(t, unit.v0, unit.v1);
    if (p <= 0 || t > unit.v1 + 0.6) return;
    const alpha = t > unit.v1 ? 1 - (t - unit.v1) / 0.6 : 1;
    const tone = unit.section.deep ? theme.checkOnDeep : theme.check;
    const ring = withAlpha(tone, (1 - p) * 0.9);
    ctx.strokeStyle = toCss(ring);
    ctx.lineWidth = (unit.kind === 'slab' ? 3 : 1.25) * hair;
    if (unit.kind === 'slab') {
      ctx.strokeRect(0, unit.section.top, docW, unit.section.height);
    } else {
      const grow = (1 + p * 6) * hair;
      ctx.strokeRect(unit.x - grow, unit.y - grow, unit.w + grow * 2, unit.h + grow * 2);
    }
    if (unit.kind === 'slab' || p < 0.4) return;
    const s = 5 * hair;
    const x = unit.x + unit.w + 6 * hair;
    const y = unit.y + Math.min(unit.h, 14 * hair) / 2;
    ctx.strokeStyle = toCss(withAlpha(tone, alpha));
    ctx.lineWidth = 1.5 * hair;
    ctx.beginPath();
    ctx.moveTo(x - s, y);
    ctx.lineTo(x - s * 0.35, y + s * 0.65);
    ctx.lineTo(x + s, y - s * 0.7);
    ctx.stroke();
  }

  function drawSeam(sec, t, hair) {
    const front = wipeFront(sec, t);
    if (front <= sec.top || front >= sec.bottom) return;
    const glow = ctx.createLinearGradient(0, front - 140, 0, front);
    glow.addColorStop(0, toCss(withAlpha(theme.seam, 0)));
    glow.addColorStop(1, toCss(withAlpha(theme.seam, 0.16)));
    ctx.fillStyle = glow;
    ctx.fillRect(0, front - 140, docW, 140);
    ctx.strokeStyle = toCss(theme.seam);
    ctx.lineWidth = 2 * hair;
    ctx.beginPath();
    ctx.moveTo(0, front);
    ctx.lineTo(docW, front);
    ctx.stroke();
  }

  // DevTools-style tag chip: names and sizes an element while Scaffold frames it.
  function drawChip(unit, t, hair, k) {
    if (unit.w * k < 150 && unit.kind !== 'slab') return;
    const appear = span(t, unit.s0, unit.s0 + 0.2);
    const fade = 1 - span(t, unit.s1 + 0.1, unit.s1 + 0.8);
    const alpha = appear * fade;
    if (alpha <= 0.02) return;
    const text = `${unit.label}  ${Math.round(unit.w)}×${Math.round(unit.h)}`;
    const size = 11 * hair;
    ctx.font = monoFont(size);
    if (SUPPORTS_SPACING) ctx.letterSpacing = '0px';
    const padX = 6 * hair;
    const chipH = 17 * hair;
    const chipW = ctx.measureText(text).width + padX * 2;
    const y = unit.kind === 'slab' ? unit.section.top + 8 * hair : unit.y - chipH - 3 * hair;
    const x = unit.kind === 'slab' ? 8 * hair : unit.x;
    ctx.fillStyle = toCss(withAlpha(theme.seam, alpha));
    ctx.fillRect(x, y, chipW, chipH);
    ctx.fillStyle = toCss(withAlpha(theme.paper, alpha));
    ctx.fillText(text, x + padX, y + chipH * 0.7);
  }

  function draw(t, pose, view) {
    const { w, h, dpr } = view;
    const k = pose.k;
    const ox = pose.fx - pose.cx * k;
    const oy = pose.fy - pose.cy * k;
    const hair = 1 / k;
    const x0 = -ox / k;
    const y0 = -oy / k;
    const y1 = y0 + h / k;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = stageCss;
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = dots;
    ctx.fillRect(x0, y0, w / k, h / k);

    slabs.forEach((slab) => drawSlab(slab, t, hair, y0, y1));
    const visible = (unit) => unit.y + unit.h >= y0 - 4 && unit.y <= y1 + 4;
    layers.box.forEach((unit) => visible(unit) && drawBox(unit, t, hair));
    layers.rule.forEach((unit) => visible(unit) && drawRule(unit, t, hair));
    layers.stroke.forEach((unit) => visible(unit) && drawStroke(unit, t, hair));
    layers.text.forEach((unit) => visible(unit) && drawText(unit, t));
    sections.forEach((sec) => drawSeam(sec, t, hair));
    units.forEach((unit) => unit.checked && (unit.kind === 'slab' || visible(unit)) && drawCheck(unit, t, hair));
    units.forEach((unit) => (unit.kind === 'box' || unit.kind === 'slab') && (unit.kind === 'slab' || visible(unit)) && drawChip(unit, t, hair, k));
  }

  // Counters for the roster: how much is painted and how much has passed Verify.
  function counts(t) {
    let built = 0;
    let checked = 0;
    for (const unit of units) {
      if (unit.kind === 'slab') continue;
      if (t >= unit.passAt) built += 1;
      if (t >= unit.v1) checked += 1;
    }
    return { built, checked, total: units.length - slabs.length };
  }

  return { draw, counts };
}
