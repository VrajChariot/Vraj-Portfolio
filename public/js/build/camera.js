// Camera for the build: follows the sections being built, then swoops back to
// the top of the page and settles at 1:1, where the canvas matches the real hero.

import { clamp, easeInOutQuart, segment } from '../hero/signal.js';

const smooth = (x) => x * x * (3 - 2 * x);
const lerp = (a, b, t) => a + (b - a) * t;

// `frame` is the screen rectangle left free by the roster and feed; the page
// is fitted to it while building and fills the whole viewport at the end.
export function createCamera({ page, timeline, viewport, frame }) {
  const { docW, docH, sections } = page;
  const frameW = frame.right - frame.left;
  const frameH = frame.bottom - frame.top;
  const k0 = Math.min(1, (frameW / docW) * 0.98);
  const visible = (frameH * 0.8) / k0;
  const cyMin = (frameH / 2) / k0 - (0.1 * frameH) / k0;
  const cyMax = docH - frameH / (2 * k0) + (0.04 * frameH) / k0;
  const frameCenter = { x: (frame.left + frame.right) / 2, y: (frame.top + frame.bottom) / 2 };

  // Where the camera looks while sections are being built: a blend of the
  // sections that are active, each tracked top to bottom if it is taller than the view.
  function focus(t) {
    let weight = 0;
    let total = 0;
    sections.forEach((section, index) => {
      const last = index === sections.length - 1;
      const rise = smooth(segment(t, section.t0 - 0.25, 0.7));
      const fall = last ? 0 : smooth(segment(t, section.wipeStart + section.wipeLength * 0.5, 0.9));
      const active = rise * (1 - fall);
      if (!active) return;
      const sweep = smooth(segment(t, section.t0, section.wipeStart + section.wipeLength - section.t0));
      const centre = section.height <= visible
        ? (section.top + section.bottom) / 2
        : lerp(section.top + visible / 2, section.bottom - visible / 2, sweep);
      weight += active;
      total += active * centre;
    });
    return clamp(weight ? total / weight : sections[0].top + visible / 2, cyMin, Math.max(cyMin, cyMax));
  }

  // Doc point -> screen, for the pose at time t.
  function pose(t) {
    const e = easeInOutQuart(segment(t, timeline.finaleStart, timeline.finaleLength));
    const cy0 = focus(Math.min(t, timeline.finaleStart));
    return {
      e,
      k: k0 * (1 / k0) ** e,
      cx: docW / 2,
      cy: lerp(cy0, viewport.h / 2, e),
      fx: lerp(frameCenter.x, viewport.w / 2, e),
      fy: lerp(frameCenter.y, viewport.h / 2, e),
    };
  }

  return { pose };
}

export const project = (pose, x, y) => ({
  x: pose.fx + (x - pose.cx) * pose.k,
  y: pose.fy + (y - pose.cy) * pose.k,
});
