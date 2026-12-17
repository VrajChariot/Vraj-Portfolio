// Shared motion contract used by every section script.

const INTRO_EVENT = 'intro:done';
const BUILD_EVENT = 'build:done';
const INTRO_FALLBACK_MS = 3500;

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const hasFinePointer = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

// The load-time build animation (public/js/build) covers the page while it runs.
// `is-building` is set before first paint and cleared when the animation hands off.
const isBuilding = () => document.documentElement.classList.contains('is-building');

// Resolves when the build animation is over, immediately when none runs.
// The value is true when the animation handed off to the page, so the hero
// should not replay the text it already built.
export const whenBuilt = () =>
  new Promise((resolve) => {
    const root = document.documentElement;
    if (!isBuilding()) {
      resolve(root.classList.contains('is-built'));
      return;
    }
    window.addEventListener(BUILD_EVENT, () => resolve(root.classList.contains('is-built')), { once: true });
  });

// Called once by the hero when its load sequence has finished.
export function signalIntroDone() {
  const root = document.documentElement;
  if (root.classList.contains('is-ready')) return;
  root.classList.add('is-ready');
  window.dispatchEvent(new Event(INTRO_EVENT));
}

// Run `callback` once the intro is done. Falls back to a timeout so a failed
// hero script can never leave the rest of the page hidden. The timeout starts
// after the build animation, which delays the intro it waits for.
export function onIntroDone(callback) {
  if (document.documentElement.classList.contains('is-ready')) {
    callback();
    return;
  }
  window.addEventListener(INTRO_EVENT, callback, { once: true });
  const armFallback = () => setTimeout(signalIntroDone, INTRO_FALLBACK_MS);
  if (isBuilding()) window.addEventListener(BUILD_EVENT, armFallback, { once: true });
  else armFallback();
}
