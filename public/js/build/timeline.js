// The build as a pure function of time. Every piece of the page gets a window
// for each job: Scaffold outlines it, Copy writes it, a Style wipe paints it,
// Verify checks it. Agents only act out this schedule, so the camera, the
// scene and the swarms always agree.

import { clamp, segment } from '../hero/signal.js';

// Progress between two absolute times (`segment` takes a start and a duration).
export const span = (t, start, end) => (end > start ? segment(t, start, end - start) : t >= end ? 1 : 0);

// Gaps between section start times, and the pause before the camera leaves.
const SECTION_GAP = 0.78;
const FINALE_HOLD = 0.25;

const mulberry32 = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function createTimeline(page) {
  const random = mulberry32(0x5eed);
  const { sections, units } = page;

  let clock = 0.15;
  sections.forEach((section) => {
    // Taller sections get a little longer; short ones never rush below 0.85.
    section.pace = clamp(section.height / 1300, 0.85, 1.35);
    section.t0 = clock;
    section.wipeStart = section.t0 + 1.35 * section.pace;
    section.wipeLength = 1.15 * section.pace;
    clock += SECTION_GAP * section.pace;
  });

  for (const unit of units) {
    const section = sections[unit.sec];
    const { pace } = section;
    unit.cy = unit.y + unit.h / 2;
    unit.r = clamp((unit.cy - section.top) / section.height, 0, 1);
    unit.passAt = section.wipeStart + section.wipeLength * unit.r;
    unit.copy = false;
    unit.section = section;
    // Verify checks the larger pieces; flashing every word would be noise.
    unit.checked = unit.kind === 'text' ? unit.w > 100 || unit.size > 24 : unit.kind !== 'rule';

    if (unit.kind === 'slab') {
      unit.s0 = section.t0;
      unit.s1 = section.t0 + 0.9 * pace;
      unit.c0 = unit.c1 = unit.s1;
      unit.v0 = section.wipeStart + section.wipeLength + 0.1;
    } else if (unit.kind === 'text') {
      unit.s0 = section.t0 + unit.r * 0.7 * pace + random() * 0.06;
      unit.s1 = unit.s0 + 0.3;
      unit.c0 = Math.max(section.t0 + (0.3 + 0.8 * unit.r) * pace + random() * 0.1, unit.s1 + 0.02);
      const big = unit.size > 100;
      unit.c1 = unit.c0 + clamp(0.2 + unit.text.length * 0.014, big ? 0.7 : 0.25, 0.8);
      unit.copy = true;
      unit.v0 = unit.passAt + 0.1 + random() * 0.25;
    } else if (unit.kind === 'stroke') {
      unit.s0 = unit.s1 = unit.c0 = section.t0 + (0.3 + 0.8 * unit.r) * pace + random() * 0.1;
      unit.c1 = unit.c0 + clamp(unit.total / 900, 0.5, 1.1);
      unit.copy = true;
      unit.v0 = unit.passAt + 0.1 + random() * 0.25;
    } else {
      unit.s0 = section.t0 + unit.r * 0.7 * pace + random() * 0.06;
      unit.s1 = unit.s0 + 0.45;
      unit.c0 = unit.c1 = unit.s1;
      unit.v0 = unit.passAt + 0.1 + random() * 0.25;
    }
    unit.v1 = unit.v0 + 0.4;
  }

  const buildEnd = Math.max(...units.map((unit) => unit.v1));
  return { buildEnd, finaleStart: buildEnd + FINALE_HOLD, finaleLength: 1.5 };
}

// Height of the Style wipe's leading edge in a section at time t.
export const wipeFront = (section, t) =>
  section.top + section.height * segment(t, section.wipeStart, section.wipeLength);

// How far the wipe has passed a unit: 0 before, 1 once it is fully painted.
export const painted = (section, unit, t) => clamp((wipeFront(section, t) - unit.cy) / 36 + 0.5, 0, 1);
