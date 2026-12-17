// Load-time build animation. Four agent swarms construct the real page, as
// measured from the DOM, on a blueprint stage; the camera then swoops back to
// the hero and hands off to the page itself. Plays once per browser session
// (see the head script); Skip or Esc jumps to the hand-off.

import { createCamera } from './camera.js';
import { parseColor } from './color.js';
import { createHud } from './hud.js';
import { measurePage } from './measure.js';
import { createScene } from './scene.js';
import { createSwarms } from './swarm.js';
import { createTimeline } from './timeline.js';

const root = document.documentElement;
const stage = document.querySelector('[data-build]');
const FONT_WAIT_MS = 2500;
const FADE_MS = 550;
const SKIP_FINALE_SECONDS = 0.9;
// Controls and the resize watcher; detached on hand-off or abort.
const listeners = new AbortController();

const frames = (count) =>
  new Promise((resolve) => {
    const tick = () => (count-- > 0 ? requestAnimationFrame(tick) : resolve());
    tick();
  });

// Fonts decide every line break, so measure only once they have loaded.
async function settleLayout() {
  document.body.getBoundingClientRect();
  await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS))]);
  window.scrollTo(0, 0);
  await frames(2);
}

function readTheme(element) {
  const style = getComputedStyle(element);
  const read = (name) => parseColor(style.getPropertyValue(name).trim());
  return {
    stage: read('--build-stage'),
    grid: read('--build-grid'),
    paper: read('--color-paper'),
    draft: read('--build-draft'),
    seam: read('--build-seam'),
    scaffold: read('--build-scaffold'),
    copy: read('--build-copy'),
    style: read('--build-style'),
    verify: read('--build-verify'),
    check: read('--build-check'),
    checkOnDeep: read('--build-check-deep'),
    mono: style.getPropertyValue('--font-mono').trim() || 'ui-monospace, monospace',
  };
}

// The page behind the stage stays out of reach of keyboards and screen readers while it builds.
function holdPage(held) {
  [...document.body.children].forEach((child) => {
    if (child !== stage) child.inert = held;
  });
}

async function run() {
  root.setAttribute('data-build-live', '');
  try {
    sessionStorage.setItem('portfolio:built', '1');
  } catch {
    // Storage blocked: the animation simply plays again next time.
  }
  holdPage(true);

  // Controls work from the first frame: a skip pressed while the page is still
  // being measured is applied as soon as the timeline exists.
  const { signal } = listeners;
  let skipRequested = false;
  let skip = () => {
    skipRequested = true;
  };
  const skipButton = stage.querySelector('[data-build-skip]');
  skipButton.focus({ preventScroll: true });
  skipButton.addEventListener('click', () => skip(), { signal });
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') skip();
    },
    { signal },
  );

  await settleLayout();
  const canvas = stage.querySelector('[data-build-canvas]');
  const ctx = canvas.getContext('2d');
  const theme = readTheme(stage);
  const page = measurePage();
  const timeline = createTimeline(page);
  const hud = createHud(stage, page.sections);
  const scene = createScene({ ctx, page, theme });
  const swarms = createSwarms({ page, timeline, theme });
  hud.push('planner', `measured ${page.sections.length} sections, ${page.units.length - page.sections.length} elements`);

  const view = { w: 0, h: 0, dpr: Math.min(window.devicePixelRatio || 1, 2) };
  let camera;
  let hubs;
  const layout = () => {
    view.w = stage.clientWidth;
    view.h = stage.clientHeight;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    camera = createCamera({ page, timeline, viewport: view, frame: hud.frame(view) });
    hubs = hud.hubs();
  };
  layout();

  let t = 0;
  let last = performance.now();
  let leavingAt = 0;
  let tick = 0;

  function finish(handoff) {
    if (leavingAt) return;
    leavingAt = performance.now();
    listeners.abort();
    if (handoff) root.classList.add('is-built');
    root.classList.remove('is-building');
    stage.classList.add('is-leaving');
    holdPage(false);
    window.scrollTo(0, 0);
    if ('scrollRestoration' in history) history.scrollRestoration = 'auto';
    window.dispatchEvent(new Event('build:done'));
  }

  // Jump to the hand-off: everything counts as built, and the camera swoop is shortened.
  skip = () => {
    if (leavingAt) return;
    if (t < timeline.finaleStart) {
      t = timeline.finaleStart;
      timeline.finaleLength = SKIP_FINALE_SECONDS;
    } else {
      t = timeline.finaleStart + timeline.finaleLength;
    }
  };
  if (skipRequested) skip();

  window.addEventListener(
    'resize',
    () => {
      // A different width reflows the page, so the measurements no longer describe it.
      if (stage.clientWidth !== view.w) finish(false);
      else layout();
    },
    { signal },
  );

  function step(now) {
    try {
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      if (!leavingAt) t += dt;
      const pose = camera.pose(t);

      const claimed = swarms.update(t, dt, pose, hubs);
      scene.draw(t, pose, view);
      swarms.draw(ctx, view);

      if (!leavingAt) {
        claimed.forEach(({ agent, text }) => hud.push(agent.id, text, agent.id.split('-')[0], now));
        if (tick++ % 6 === 0) {
          hud.update({ tally: swarms.tally(), counts: scene.counts(t), ratio: Math.min(1, t / timeline.finaleStart) });
          hud.files(t);
        }
        if (t >= timeline.finaleStart) stage.classList.add('is-finale');
        if (t >= timeline.finaleStart + timeline.finaleLength) finish(true);
      }

      if (leavingAt && now - leavingAt > FADE_MS + 100) {
        stage.remove();
        return;
      }
      requestAnimationFrame(step);
    } catch (error) {
      abort(error);
    }
  }
  requestAnimationFrame(step);
}

// Never trap a visitor behind a broken animation: release the page and let the hero play normally.
function abort(error) {
  console.error('Build animation failed:', error);
  listeners.abort();
  root.classList.remove('is-building');
  holdPage(false);
  stage.remove();
  window.dispatchEvent(new Event('build:done'));
}

if (stage && root.classList.contains('is-building')) run().catch(abort);
