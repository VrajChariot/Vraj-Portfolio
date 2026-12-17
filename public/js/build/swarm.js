// The four swarms. The timeline says what is being worked on and when; agents
// claim those jobs, fly to them on springs, and hover over the work with a
// beam to the pen. When a swarm runs out of idle agents it spawns more from its
// roster marker; idle agents orbit that marker. In the finale every agent
// flies to the hero's waveform and lines up on it.

import { clamp } from '../hero/signal.js';
import { contrast, toHex } from './color.js';
import { project } from './camera.js';
import { span, wipeFront } from './timeline.js';

const TRAIL = 8;
// Beams only show once an agent is this close (px) to the work it is doing.
const BEAM_REACH = 70;
const DAMPING = 0.82;
// Jobs are handed out this long before they start so agents arrive in time.
const LEAD = 0.5;
const LINGER = 0.15;

const DEFINITIONS = [
  { id: 'scaffold', cap: 36, size: 3.6 },
  { id: 'copy', cap: 46, size: 3 },
  { id: 'style', cap: 30, size: 3.6 },
  { id: 'verify', cap: 28, size: 3.6 },
];
const SCAFFOLD = 0;
const COPY = 1;
const STYLE = 2;
const VERIFY = 3;

const pad = (n) => String(n).padStart(2, '0');

// Point `p` (0..1) of the way round a unit's outline.
function perimeterPoint(unit, p) {
  let d = 2 * (unit.w + unit.h) * p;
  if (d <= unit.w) return [unit.x + d, unit.y];
  d -= unit.w;
  if (d <= unit.h) return [unit.x + unit.w, unit.y + d];
  d -= unit.h;
  if (d <= unit.w) return [unit.x + unit.w - d, unit.y + unit.h];
  d -= unit.w;
  return [unit.x, unit.y + unit.h - d];
}

function strokePoint(unit, p) {
  const target = unit.total * p;
  const { lengths, points, count } = unit;
  let i = 1;
  while (i < count - 1 && lengths[i] < target) i += 1;
  const span = lengths[i] - lengths[i - 1] || 1;
  const f = clamp((target - lengths[i - 1]) / span, 0, 1);
  return [points[i * 2 - 2] + (points[i * 2] - points[i * 2 - 2]) * f, points[i * 2 - 1] + (points[i * 2 + 1] - points[i * 2 - 1]) * f];
}

export function createSwarms({ page, timeline, theme, random = Math.random }) {
  const { units, sections, docW } = page;
  const colors = [theme.scaffold, theme.copy, theme.style, theme.verify];
  const swarms = DEFINITIONS.map((definition, index) => ({ ...definition, index, agents: [], color: colors[index] }));
  const paperRgb = theme.paper.slice(0, 3).map(Math.round).join(',');

  // Which jobs each swarm serves; tiny fragments are left to appear on their own.
  const serves = (unit, swarm) => {
    if (swarm === SCAFFOLD) return unit.kind !== 'text' || unit.w > 160 || unit.size > 30;
    if (swarm === COPY) return unit.copy;
    return unit.kind === 'slab' || unit.kind === 'box' || unit.kind === 'stroke' || (unit.kind === 'text' && unit.w > 120);
  };

  const slabOf = sections.map((section, index) => units.find((unit) => unit.kind === 'slab' && unit.sec === index));
  const tagOf = (markup) => /^<([\w-]+)/.exec(markup)?.[1] ?? 'div';
  const selectorOf = (markup) => {
    const id = /id="([^"]+)"/.exec(markup);
    const cls = /class="([^"\s]+)/.exec(markup);
    return id ? `#${id[1]}` : cls ? `.${cls[1]}` : tagOf(markup);
  };
  const fontOf = (font) => {
    const m = /(\d{3})\s+([\d.]+)px\s+("[^"]+"|[^,]+)/.exec(font);
    return m ? `${m[1]} ${Math.round(m[2])}px ${m[3]}` : font;
  };
  const grade = (ratio, size) => (ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 && size >= 24 ? 'AA large' : null);

  // What each agent reports when it claims a job: the markup, CSS or check it is
  // responsible for, taken from the page being built. Lines start with the diff
  // mark (+) for work and a tick for a passed check.
  const describe = (swarm, job, t) => {
    const { unit, section } = job;
    if (swarm === STYLE) {
      const front = wipeFront(section, t);
      const near = units.filter((u) => u.sec === section.index && (u.kind === 'text' || u.kind === 'box') && Math.abs(u.cy - front) < 90);
      const pick = near.length ? near[job.key % near.length] : null;
      if (!pick) return `+ ${selectorOf(slabOf[section.index].markup)} { background: ${toHex(section.bg)}; }`;
      if (pick.kind === 'text') return `+ ${selectorOf(pick.markup)} { color: ${toHex(pick.color)}; font: ${fontOf(pick.font)}; }`;
      return `+ ${selectorOf(pick.markup)} { background: ${toHex(pick.fill ?? section.bg)}; border-radius: ${Math.round(pick.radius)}px; }`;
    }
    if (swarm === SCAFFOLD) return `+ ${unit.markup}`;
    if (swarm === COPY) {
      return unit.kind === 'text' ? `+ ${unit.markup}${unit.label}</${tagOf(unit.markup)}>` : `+ ${unit.markup} <path d="…"/>`;
    }
    if (unit.kind === 'text') {
      const ratio = contrast(unit.color, unit.section.bg);
      const level = grade(ratio, unit.size);
      return `${level ? '✓' : '!'} ${ratio.toFixed(1)}:1 ${level ?? 'low'}  ${selectorOf(unit.markup)}`;
    }
    if (unit.kind === 'slab') return `✓ ${unit.label} renders at ${Math.round(unit.w)}×${Math.round(unit.h)}`;
    return `✓ ${Math.round(unit.w)}×${Math.round(unit.h)} ${selectorOf(unit.markup)}`;
  };

  // Doc-space point where an agent should be working for this job at time t.
  const penFor = (swarm, unit, t) => {
    if (swarm === SCAFFOLD) {
      const p = span(t, unit.s0, unit.s1);
      if (unit.kind === 'text') return [unit.x + unit.w * p, unit.base - unit.size * 0.3];
      if (unit.kind === 'rule') return [unit.x + unit.w * p, unit.y + unit.h * p];
      return perimeterPoint(unit, p);
    }
    if (swarm === COPY) {
      const p = span(t, unit.c0, unit.c1);
      if (unit.kind === 'stroke') return strokePoint(unit, p);
      return [unit.x + unit.w * (1 - (1 - p) ** 2), unit.base - unit.size * 0.3];
    }
    return [unit.x + unit.w / 2, unit.cy];
  };

  const hover = [
    () => [0, 0],
    () => [-5, -15],
    (agent, t) => [Math.sin(t * 2 + agent.n) * 6, 12 + Math.cos(t * 3 + agent.n * 2) * 4],
    (agent, t, unit, k) => {
      const r = clamp(Math.max(unit.w, unit.h) * k * 0.3, 10, 26);
      const angle = t * 5 + agent.n;
      return [Math.cos(angle) * r, Math.sin(angle) * r * 0.7];
    },
  ];

  const jobs = swarms.map(() => []);

  function collect(t) {
    jobs.forEach((list) => {
      list.length = 0;
    });
    units.forEach((unit, index) => {
      const section = unit.section;
      if (unit.s1 > unit.s0 && t > unit.s0 - LEAD && t < unit.s1 + LINGER && serves(unit, SCAFFOLD)) {
        jobs[SCAFFOLD].push({ key: index, unit, section });
      }
      if (unit.copy && t > unit.c0 - LEAD && t < unit.c1 + LINGER && serves(unit, COPY)) {
        jobs[COPY].push({ key: index, unit, section });
      }
      if (unit.kind !== 'rule' && t > unit.v0 - LEAD * 0.7 && t < unit.v1 + LINGER && serves(unit, VERIFY) && unit.checked) {
        jobs[VERIFY].push({ key: index, unit, section });
      }
    });
    sections.forEach((section, index) => {
      if (t < section.wipeStart - LEAD || t > section.wipeStart + section.wipeLength + 0.25) return;
      const count = clamp(Math.round(docW / 130), 5, 14);
      for (let j = 0; j < count; j += 1) {
        jobs[STYLE].push({ key: 1000 + index * 40 + j, unit: null, section, column: (j + 0.5) / count });
      }
    });
  }

  const jobPoint = (swarm, job, t) => {
    if (swarm === STYLE) {
      const wobble = Math.sin(t * 3 + job.key) * 14;
      return [job.column * docW + wobble, wipeFront(job.section, t)];
    }
    return penFor(swarm, job.unit, t);
  };

  function spawn(swarm, hub) {
    const n = swarm.agents.length + 1;
    const angle = random() * Math.PI * 2;
    const agent = {
      swarm: swarm.index,
      n,
      id: `${swarm.id}-${pad(n)}`,
      x: hub.x,
      y: hub.y,
      vx: Math.cos(angle) * 140,
      vy: Math.sin(angle) * 140,
      omega: 9 + random() * 7,
      key: -1,
      job: null,
      slot: random(),
      trail: new Float32Array(TRAIL * 2),
      head: 0,
      pen: null,
      alpha: 0,
      idle: 0,
    };
    for (let i = 0; i < TRAIL; i += 1) {
      agent.trail[i * 2] = hub.x;
      agent.trail[i * 2 + 1] = hub.y;
    }
    swarm.agents.push(agent);
    return agent;
  }

  // Reassigns agents to the jobs that are live now. Returns jobs that were just claimed.
  function assign(swarm, hub, pose, t, claimedNow) {
    const live = jobs[swarm.index];
    const liveKeys = new Set(live.map((job) => job.key));
    for (const agent of swarm.agents) {
      if (agent.job && !liveKeys.has(agent.key)) {
        agent.job = null;
        agent.key = -1;
      }
    }
    const held = new Set(swarm.agents.filter((agent) => agent.job).map((agent) => agent.key));
    for (const job of live) {
      if (held.has(job.key)) continue;
      const [jx, jy] = jobPoint(swarm.index, job, t);
      const at = project(pose, jx, jy);
      let best = null;
      let bestDistance = Infinity;
      for (const agent of swarm.agents) {
        if (agent.job) continue;
        const d = (agent.x - at.x) ** 2 + (agent.y - at.y) ** 2;
        if (d < bestDistance) {
          best = agent;
          bestDistance = d;
        }
      }
      if (!best && swarm.agents.length < swarm.cap) best = spawn(swarm, hub);
      if (!best) continue;
      best.job = job;
      best.key = job.key;
      held.add(job.key);
      claimedNow.push({ agent: best, text: describe(swarm.index, job, t) });
    }
  }

  function step(agent, swarm, hub, pose, t, dt, finale) {
    let tx;
    let ty;
    agent.pen = null;
    if (finale) {
      const at = project(pose, finale.x(agent), finale.y);
      tx = at.x;
      ty = at.y;
    } else if (agent.job) {
      const [jx, jy] = jobPoint(swarm.index, agent.job, t);
      const at = project(pose, jx, jy);
      const [hx, hy] = hover[swarm.index](agent, t, agent.job.unit, pose.k);
      agent.pen = at;
      tx = at.x + hx;
      ty = at.y + hy;
    } else {
      const angle = t * 2 + agent.n * 1.7;
      tx = hub.x + Math.cos(angle) * 4;
      ty = hub.y + Math.sin(angle) * 4;
    }

    // Agents with nothing to do fold back into their roster marker and fade;
    // they re-emerge from it when a job needs them.
    agent.idle = agent.job || finale ? 0 : agent.idle + dt;
    const wanted = agent.idle > 0.3 ? 0 : 1;
    agent.alpha += (wanted - agent.alpha) * Math.min(1, dt * (wanted ? 10 : 6));

    const w = finale ? Math.max(agent.omega, 13) : agent.job ? agent.omega : 8;
    const dx = tx - agent.x;
    const dy = ty - agent.y;
    const distance = Math.hypot(dx, dy);
    let ax = w * w * dx - 2 * DAMPING * w * agent.vx;
    let ay = w * w * dy - 2 * DAMPING * w * agent.vy;
    if (distance > 24) {
      // Lateral push proportional to distance bends the flight into an arc.
      const bend = w * w * 0.13 * Math.sin(t * 2.3 + agent.n * 1.9);
      ax += (-dy) * bend;
      ay += dx * bend;
    }
    agent.vx += ax * dt;
    agent.vy += ay * dt;
    agent.x += agent.vx * dt;
    agent.y += agent.vy * dt;
    agent.head = (agent.head + 1) % TRAIL;
    agent.trail[agent.head * 2] = agent.x;
    agent.trail[agent.head * 2 + 1] = agent.y;
  }

  // Positions along the waveform: a fixed shuffled order so lines never cross.
  const finale = {
    y: page.signalY,
    order: new Map(),
    x(agent) {
      return ((this.order.get(agent) + 0.5) / this.order.size) * docW;
    },
  };

  function update(t, dt, pose, hubs) {
    const claimedNow = [];
    const inFinale = t >= timeline.finaleStart;
    if (!inFinale) collect(t);
    if (inFinale && !finale.order.size) {
      const everyone = swarms.flatMap((swarm) => swarm.agents).sort(() => random() - 0.5);
      everyone.forEach((agent, i) => {
        agent.job = null;
        agent.key = -1;
        finale.order.set(agent, i);
      });
    }
    for (const swarm of swarms) {
      const hub = hubs[swarm.index];
      if (!inFinale) assign(swarm, hub, pose, t, claimedNow);
      for (const agent of swarm.agents) step(agent, swarm, hub, pose, t, dt, inFinale ? finale : null);
    }
    return claimedNow;
  }

  function draw(ctx, view) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const swarm of swarms) {
      const awake = swarm.agents.filter((agent) => agent.alpha > 0.05);
      if (!awake.length) continue;
      const color = swarm.color;
      const rgb = `${Math.round(color[0])},${Math.round(color[1])},${Math.round(color[2])}`;

      // Trails: a long faint pass and a short bright one.
      ctx.lineWidth = 1.1;
      [[TRAIL - 1, 0.08], [3, 0.22]].forEach(([length, alpha]) => {
        ctx.beginPath();
        for (const agent of awake) {
          ctx.moveTo(agent.x, agent.y);
          for (let i = 1; i <= length; i += 1) {
            const at = ((agent.head - i + TRAIL * 2) % TRAIL) * 2;
            ctx.lineTo(agent.trail[at], agent.trail[at + 1]);
          }
        }
        ctx.strokeStyle = `rgba(${rgb},${alpha})`;
        ctx.stroke();
      });

      // Beams from an agent to the pen it is working, once it is close enough to be at work.
      ctx.beginPath();
      for (const agent of awake) {
        if (!agent.pen || swarm.index === STYLE) continue;
        if (Math.hypot(agent.pen.x - agent.x, agent.pen.y - agent.y) > BEAM_REACH) continue;
        ctx.moveTo(agent.x, agent.y);
        ctx.lineTo(agent.pen.x, agent.pen.y);
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${rgb},0.55)`;
      ctx.stroke();

      // A paper badge keeps heads legible on both light and deep sections, then the head.
      // Shape says which swarm: diamond, dot, triangle, ring.
      ctx.beginPath();
      for (const agent of awake) {
        const r = swarm.size * 2.1 * agent.alpha;
        ctx.moveTo(agent.x + r, agent.y);
        ctx.arc(agent.x, agent.y, r, 0, Math.PI * 2);
      }
      ctx.fillStyle = `rgba(${paperRgb},0.9)`;
      ctx.fill();

      ctx.beginPath();
      for (const agent of awake) {
        const { x, y } = agent;
        const s = swarm.size * agent.alpha;
        if (swarm.index === SCAFFOLD) {
          ctx.moveTo(x, y - s * 1.4);
          ctx.lineTo(x + s * 1.4, y);
          ctx.lineTo(x, y + s * 1.4);
          ctx.lineTo(x - s * 1.4, y);
          ctx.closePath();
        } else if (swarm.index === STYLE) {
          ctx.moveTo(x, y - s * 1.4);
          ctx.lineTo(x + s * 1.3, y + s);
          ctx.lineTo(x - s * 1.3, y + s);
          ctx.closePath();
        } else {
          ctx.moveTo(x + s, y);
          ctx.arc(x, y, s, 0, Math.PI * 2);
        }
      }
      if (swarm.index === VERIFY) {
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = `rgb(${rgb})`;
        ctx.stroke();
      } else {
        ctx.fillStyle = `rgb(${rgb})`;
        ctx.fill();
      }
    }
  }

  const tally = () =>
    swarms.map((swarm) => ({
      id: swarm.id,
      total: swarm.agents.length,
      working: swarm.agents.reduce((n, agent) => n + (agent.job ? 1 : 0), 0),
    }));

  return { update, draw, tally };
}
