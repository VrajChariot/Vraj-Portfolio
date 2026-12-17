// The roster, counters and live feed around the canvas.

const MAX_LOG_LINES = 14;
const MIN_LOG_GAP_MS = 85;

// The source files behind each section (see the README's structure): markup is
// written while Scaffold and Copy work, the stylesheet while the Style wipe runs.
const FILES = {
  footer: ['views/partials/footer.ejs', 'styles/components/footer.css'],
};
const filesFor = (id) => FILES[id] ?? [`views/sections/${id}.ejs`, `styles/sections/${id}.css`];

export function createHud(stage, sections) {
  const rows = [...stage.querySelectorAll('[data-swarm]')];
  const counts = rows.map((row) => row.querySelector('[data-count]'));
  const hubMarks = rows.map((row) => row.querySelector('[data-hub]'));
  const built = stage.querySelector('[data-stat="built"]');
  const checked = stage.querySelector('[data-stat="checked"]');
  const log = stage.querySelector('[data-build-log]');
  const roster = stage.querySelector('.build-roster');
  const feed = stage.querySelector('.build-feed');
  const progress = stage.querySelector('[data-build-progress]');
  const fileList = stage.querySelector('[data-build-files]');
  const fileRows = sections.flatMap((section) =>
    filesFor(section.id).map((name, kind) => {
      const row = document.createElement('li');
      const file = document.createElement('span');
      const state = document.createElement('span');
      file.textContent = name;
      row.append(file, state);
      row.hidden = true;
      fileList.append(row);
      return { row, state, section, kind, last: '' };
    }),
  );
  let lastLogAt = 0;

  const setText = (node, value) => {
    if (node && node.textContent !== value) node.textContent = value;
  };

  // Marker centres, where each swarm's agents leave from and return to.
  const hubs = () =>
    hubMarks.map((mark) => {
      const r = mark.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });

  // The screen area the page can occupy without sitting under the roster or feed.
  // Docked layouts keep the roster at the left edge (and the feed at the right
  // when there is room); small screens stack the roster along the bottom instead.
  const frame = (viewport) => {
    const rosterRect = roster.getBoundingClientRect();
    const feedRect = feed.getBoundingClientRect();
    if (rosterRect.width < viewport.w * 0.6) {
      const right = feedRect.width > 0 ? feedRect.left - 28 : viewport.w - rosterRect.left;
      return { left: rosterRect.right + 28, right, top: 0, bottom: viewport.h };
    }
    return { left: viewport.w * 0.04, right: viewport.w * 0.96, top: 56, bottom: rosterRect.top - 12 };
  };

  function update({ tally, counts: totals, ratio }) {
    tally.forEach((swarm, i) => setText(counts[i], String(swarm.total)));
    setText(built, String(totals.built));
    setText(checked, String(totals.checked));
    progress.style.setProperty('--build-progress', ratio.toFixed(3));
  }

  // Files appear as their stage begins and settle when it ends.
  function files(t) {
    for (const f of fileRows) {
      const { section } = f;
      const start = f.kind === 0 ? section.t0 : section.wipeStart;
      const end = f.kind === 0 ? section.wipeStart : section.wipeStart + section.wipeLength;
      const label = t < start ? '' : t < end ? (f.kind === 0 ? 'writing' : 'styling') : f.kind === 0 ? 'written' : 'styled';
      if (label === f.last) continue;
      f.last = label;
      f.row.hidden = !label;
      f.row.dataset.state = label;
      f.state.textContent = label;
    }
  }

  // One line per claimed job, thinned so the feed stays readable at speed.
  // Lines without a swarm (the planner's) are always shown.
  function push(agent, text, swarmId, now) {
    if (swarmId) {
      if (now - lastLogAt < MIN_LOG_GAP_MS) return;
      lastLogAt = now;
    }
    const line = document.createElement('li');
    const body = document.createElement('span');
    const who = document.createElement('b');
    who.textContent = agent;
    if (swarmId) line.dataset.swarm = swarmId;
    line.dataset.kind = text[0];
    body.append(who, text);
    line.append(body);
    log.append(line);
    while (log.children.length > MAX_LOG_LINES) log.firstElementChild.remove();
  }

  return { hubs, frame, update, files, push };
}
