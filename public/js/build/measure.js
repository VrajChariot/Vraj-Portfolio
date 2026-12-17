// Reads the live page into the pieces the build animation reconstructs:
// section slabs, boxes (backgrounds and outlines), rules (single borders),
// strokes (SVG lines) and lines of text, all in document coordinates.

import { parseColor } from './color.js';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CANVAS', 'TEMPLATE', 'IFRAME', 'IMG', 'VIDEO']);
const SIDES = ['Top', 'Right', 'Bottom', 'Left'];
const SHAPES = 'path, line, polyline, polygon, circle, ellipse, rect';
const MIN_BOX = 2;
const MAX_STROKE_POINTS = 220;

const measureCtx = document.createElement('canvas').getContext('2d');
const letterSpacingSupported = 'letterSpacing' in measureCtx;

const fontOf = (cs) => `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
const spacingOf = (cs) => (cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing);

function metricsFor(font, spacing) {
  measureCtx.font = font;
  if (letterSpacingSupported) measureCtx.letterSpacing = spacing;
  const m = measureCtx.measureText('Hg');
  return { ascent: m.fontBoundingBoxAscent, descent: m.fontBoundingBoxDescent, measure: (text) => measureCtx.measureText(text).width };
}

const transformText = (text, cs) => {
  if (cs.textTransform === 'uppercase') return text.toUpperCase();
  if (cs.textTransform === 'lowercase') return text.toLowerCase();
  return text;
};

const snippet = (text) => (text.length > 38 ? `${text.slice(0, 37).trimEnd()}…` : text);

// App-level class names only: utility classes would drown the tag in noise.
const UTILITY = /^(font|text|bg|px|py|pt|pb|mt|mb|ml|mr|flex|grid|gap|w-|h-|max|min|items|justify|border|rounded|hidden|block|inline|sr-only|whitespace|col-|md:|lg:|sm:)/;

// The element's opening tag as written in the template, trimmed to what identifies it.
const markupOf = (el) => {
  const tag = el.tagName.toLowerCase();
  const id = el.id ? ` id="${el.id}"` : '';
  const classes = [...el.classList].filter((name) => !UTILITY.test(name)).slice(0, 2).join(' ');
  return `<${tag}${id}${classes ? ` class="${classes}"` : ''}>`;
};

const describe = (el) => {
  const tag = el.tagName.toLowerCase();
  if (el.id) return `${tag}#${el.id}`;
  const cls = [...el.classList].find((name) => !/^(font|text|bg|px|py|mt|mb|flex|grid|gap|w-|h-|max|min|items|justify|border|rounded)/.test(name));
  return cls ? `${tag}.${cls}` : tag;
};

export function measurePage() {
  const root = document.documentElement;
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  const docW = root.clientWidth;
  const docH = Math.max(root.scrollHeight, document.body.scrollHeight);
  const rootStyle = getComputedStyle(root);
  const paper = parseColor(rootStyle.getPropertyValue('--color-paper').trim()) ?? [230, 232, 227, 1];

  const rectOf = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  };

  const roots = [...document.querySelectorAll('main > section, body > footer')];
  const sections = roots.map((el, index) => {
    const r = rectOf(el);
    const bg = parseColor(getComputedStyle(el).backgroundColor);
    return {
      el,
      id: el.id || 'footer',
      top: index === 0 ? 0 : r.y,
      bottom: index === roots.length - 1 ? docH : r.y + r.h,
      deep: el.dataset.theme === 'deep',
      bg: bg && bg[3] > 0.5 ? bg : paper,
    };
  });
  sections.forEach((section, index) => {
    if (index > 0) section.top = sections[index - 1].bottom;
    section.height = Math.max(1, section.bottom - section.top);
  });

  const units = [];
  const styles = new Map();
  const styleOf = (el) => {
    let cs = styles.get(el);
    if (!cs) {
      cs = getComputedStyle(el);
      styles.set(el, cs);
    }
    return cs;
  };

  // True when an ancestor's overflow clips the rect away entirely (closed accordions and the like).
  const isClipped = (el, rect, stop) => {
    for (let a = el; a; a = a.parentElement) {
      const cs = styleOf(a);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const r = a.getBoundingClientRect();
        if (rect.bottom <= r.top + 0.5 || rect.top >= r.bottom - 0.5 || rect.right <= r.left + 0.5 || rect.left >= r.right - 0.5) return true;
      }
      if (a === stop) break;
    }
    return false;
  };

  const inDocument = (x, y, w, h) => w > 0 && h > 0 && y + h > 0 && y < docH && x + w > 0 && x < docW;

  function addSlab(section) {
    units.push({ kind: 'slab', sec: section.index, x: 0, y: section.top, w: docW, h: section.height, label: `#${section.id}`, markup: markupOf(section.el) });
  }

  function addBox(el, cs, sec) {
    const r = rectOf(el);
    if (r.w < MIN_BOX || r.h < MIN_BOX || !inDocument(r.x, r.y, r.w, r.h)) return;
    const bg = parseColor(cs.backgroundColor);
    const fill = bg && bg[3] > 0.03 && !(r.w >= docW * 0.97 && r.h > window.innerHeight * 0.5) ? bg : null;
    const borders = SIDES.map((side) => {
      const w = parseFloat(cs[`border${side}Width`]);
      const col = parseColor(cs[`border${side}Color`]);
      return w > 0 && cs[`border${side}Style`] !== 'none' && col && col[3] > 0.05 ? { w, col } : null;
    });
    const radiusText = cs.borderTopLeftRadius;
    const radius = Math.min(
      radiusText.endsWith('%') ? (parseFloat(radiusText) / 100) * Math.min(r.w, r.h) : parseFloat(radiusText) || 0,
      Math.min(r.w, r.h) / 2,
    );
    const label = describe(el);
    const markup = markupOf(el);

    if (borders.every(Boolean)) {
      units.push({ kind: 'box', sec, ...r, radius, fill, stroke: borders[0], label, markup });
      return;
    }
    if (fill) units.push({ kind: 'box', sec, ...r, radius, fill, stroke: null, label, markup });
    borders.forEach((border, index) => {
      if (!border) return;
      const horizontal = index % 2 === 0;
      const x = index === 1 ? r.x + r.w - border.w / 2 : index === 3 ? r.x + border.w / 2 : r.x;
      const y = index === 2 ? r.y + r.h - border.w / 2 : index === 0 ? r.y + border.w / 2 : r.y;
      units.push({
        kind: 'rule', sec, label, markup,
        x, y, w: horizontal ? r.w : 0, h: horizontal ? 0 : r.h,
        width: border.w, stroke: border,
      });
    });
  }

  function addText(node, el, cs, sec, stop) {
    const raw = node.nodeValue;
    if (!/\S/.test(raw)) return;
    const range = document.createRange();
    const words = [];
    for (const match of raw.matchAll(/\S+/g)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const r = range.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) words.push({ text: match[0], left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
    if (!words.length) return;

    const color = parseColor(cs.color) ?? [0, 0, 0, 1];
    const font = fontOf(cs);
    const ls = spacingOf(cs);
    const { ascent, descent } = metricsFor(font, ls);

    const lines = [];
    for (const word of words) {
      const line = lines[lines.length - 1];
      if (line && Math.abs(word.top - line.top) < (word.bottom - word.top) * 0.5) {
        line.words.push(word.text);
        line.right = word.right;
      } else {
        lines.push({ words: [word.text], left: word.left, right: word.right, top: word.top, bottom: word.bottom });
      }
    }
    for (const line of lines) {
      const rect = { left: line.left, right: line.right, top: line.top, bottom: line.bottom };
      if (isClipped(el, rect, stop)) continue;
      const x = line.left + scrollX;
      const y = line.top + scrollY;
      const w = line.right - line.left;
      const h = line.bottom - line.top;
      if (!inDocument(x, y, w, h)) continue;
      const text = transformText(line.words.join(' '), cs);
      units.push({ kind: 'text', sec, x, y, w, h, base: y + ascent, ascent, descent, text, font, ls, size: parseFloat(cs.fontSize), color, label: snippet(text), markup: markupOf(el) });
    }
  }

  // The name is built from inline-block letters that the intro translates, so
  // the word's own box is the stable measurement.
  function addHeroWord(el, cs, sec) {
    const r = rectOf(el);
    const text = el.textContent.trim();
    if (!text) return;
    const font = fontOf(cs);
    const ls = spacingOf(cs);
    const { ascent, descent, measure } = metricsFor(font, ls);
    const lineHeight = parseFloat(cs.lineHeight) || (ascent + descent);
    const top = r.y + parseFloat(cs.paddingTop);
    const base = top + (lineHeight - (ascent + descent)) / 2 + ascent;
    units.push({
      kind: 'text', sec, x: r.x + parseFloat(cs.paddingLeft), y: base - ascent, w: measure(text), h: ascent + descent,
      base, ascent, descent, text, font, ls, size: parseFloat(cs.fontSize), color: parseColor(cs.color) ?? [0, 0, 0, 1], label: text, markup: markupOf(el),
    });
  }

  function addStrokes(svg, sec) {
    svg.querySelectorAll(SHAPES).forEach((shape) => {
      const cs = styleOf(shape);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const opacity = parseFloat(cs.opacity) || 0;
      const stroke = parseColor(cs.stroke);
      if (!stroke || typeof shape.getTotalLength !== 'function' || !opacity) return;
      const ctm = shape.getScreenCTM();
      const length = shape.getTotalLength();
      if (!ctm || !(length > 0)) return;
      const count = Math.min(MAX_STROKE_POINTS, Math.max(2, Math.ceil(length / 4)));
      const points = new Float32Array(count * 2 + 2);
      for (let i = 0; i <= count; i += 1) {
        const p = shape.getPointAtLength((length * i) / count);
        points[i * 2] = ctm.a * p.x + ctm.c * p.y + ctm.e + scrollX;
        points[i * 2 + 1] = ctm.b * p.x + ctm.d * p.y + ctm.f + scrollY;
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let path = 0;
      const lengths = new Float32Array(count + 1);
      for (let i = 0; i <= count; i += 1) {
        const x = points[i * 2];
        const y = points[i * 2 + 1];
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        if (i) path += Math.hypot(x - points[i * 2 - 2], y - points[i * 2 - 1]);
        lengths[i] = path;
      }
      if (!inDocument(minX, minY, maxX - minX, maxY - minY) || path < 2) return;
      const scale = Math.hypot(ctm.a, ctm.b);
      // Paths with a `pathLength` use dasharray only for the scroll-driven draw-on effect; draw them solid.
      const dash = shape.hasAttribute('pathLength') || cs.strokeDasharray === 'none'
        ? []
        : cs.strokeDasharray.split(/[\s,]+/).map((v) => parseFloat(v) * scale).filter((v) => v > 0);
      units.push({
        kind: 'stroke', sec, x: minX, y: minY, w: maxX - minX, h: maxY - minY,
        points, lengths, count: count + 1, total: path, dash,
        width: (parseFloat(cs.strokeWidth) || 1) * scale, stroke: [stroke[0], stroke[1], stroke[2], stroke[3] * opacity],
        label: describe(svg), markup: markupOf(svg),
      });
    });
  }

  function walk(el, sec, sectionEl) {
    if (SKIP_TAGS.has(el.tagName) || el.hidden || el.classList.contains('sr-only')) return;
    const isSvg = el.tagName.toLowerCase() === 'svg';
    // Decoration is part of the design, so aria-hidden does not exclude it. The
    // readout is left for the hero to bring in, and closed accordions hold nothing visible.
    if (el.matches('.cursor, .hero-band, .work-row:not(.is-open) .work-panel')) return;
    const cs = styleOf(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return;
    // Not yet revealed (the hero's own reveals and the nav arrive on the intro, so they count).
    if (cs.opacity === '0' && !el.closest('.hero, [data-nav]')) return;
    if (isSvg) {
      addStrokes(el, sec);
      return;
    }
    if (el.classList.contains('hero-word')) {
      addHeroWord(el, cs, sec);
      return;
    }
    if (el !== sectionEl) addBox(el, cs, sec);
    for (const child of el.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) walk(child, sec, sectionEl);
      else if (child.nodeType === Node.TEXT_NODE) addText(child, el, cs, sec, sectionEl);
    }
  }

  sections.forEach((section, index) => {
    section.index = index;
    addSlab(section);
    // The fixed header belongs to the hero's slab.
    if (index === 0) walk(document.querySelector('[data-nav]'), 0, null);
    walk(section.el, index, section.el);
  });

  const band = document.querySelector('[data-hero-band]');
  const bandRect = band ? rectOf(band) : null;

  return {
    docW,
    docH,
    paper,
    sections,
    units,
    // Where the hero's waveform runs; the swarms line up on it when they hand off.
    signalY: bandRect ? bandRect.y + bandRect.h / 2 : window.innerHeight * 0.5,
  };
}
