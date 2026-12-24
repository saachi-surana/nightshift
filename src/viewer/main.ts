import '@fontsource/alegreya-sans/latin-300.css';
import '@fontsource/alegreya-sans/latin-400.css';
import '@fontsource/alegreya-sans/latin-500.css';
import './style.css';
import { loadIndex, loadReplay } from './data.ts';
import type { NightIndex, ReplayInfo } from './format.ts';
import { type Frames, SceneView } from './scene.ts';
import { Timeline } from './timeline.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const num = (n: number): string => n.toLocaleString('en-US');
const TOUR_SECONDS = 90;
const TOUR_CLIPS = 36;
const TOUR_RATE = 1.5;
const LIMIT = { walk: 10, hunt: 20, hide: 20 } as const;

function story(r: ReplayInfo, race: boolean): string {
  const { distance, food, survival, caught, disqualified } = r.result;
  if (disqualified) return 'This trial was disqualified by the physics checks.';
  const flies = food === 1 ? '1 firefly' : `${food} fireflies`;
  if (r.stage === 'walk') return `Learning to walk. It travels ${distance.toFixed(1)} m in ${LIMIT.walk} seconds.`;
  if (r.stage === 'hunt') return `Learning to hunt. It catches ${flies} in ${LIMIT.hunt} seconds.`;
  const intro = race ? 'The predators evolve too.' : 'Learning to hide.';
  return caught
    ? `${intro} It eats ${flies} and is caught after ${survival.toFixed(1)} seconds.`
    : `${intro} It eats ${flies} and survives all ${LIMIT.hide} seconds.`;
}

async function start(d: NightIndex): Promise<void> {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const view = new SceneView($<HTMLCanvasElement>('scene'));
  const list = d.replays.filter((r) => !r.tags.includes('ghost'));
  const ghosts = Object.fromEntries(d.stages.map(({ stage }) => [stage, d.replays.find((r) => r.gen === 0 && r.stage === stage && !r.tags.includes('featured'))]));
  const scrub = $<HTMLInputElement>('scrub'), needle = $('needle');
  const stars = (d.featured?.clips ?? []).map((c) => ({ ...c, at: list.findIndex((r) => r.file === c.file), label: `${c.kind} (${c.count} of ${c.trials})` }));
  const starOf = (file: string): (typeof stars)[number] | undefined => stars.find((c) => c.file === file);
  const home = stars[0]?.at ?? list.length - 1;
  let current = home, shown: Frames | null = null, ghost: Frames | null = null;
  let scene = d.scenes[list[home]!.stage];
  let frame = 0, playing = !calm.matches, hold = 0, request = 0;
  let tour: { clips: number[]; at: number; left: number } | null = null;

  $('stars').hidden = !stars.length;
  const starButtons = stars.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.label;
    b.addEventListener('click', () => showStar(c.at));
    $('stars').append(b);
    return b;
  });

  const timeline = new Timeline(d, (a, kin) => {
    endTour();
    if (stars.length && a.id === list[home]!.id) {
      showStar(home);
      return;
    }
    const at = nearest(a.gen), r = list[at]!;
    const who = kin === 'ancestor' ? `Ancestor ${num(a.id)}`
      : kin === 'relative' ? `Creature ${num(a.id)}, a later relative from the same family,` : `Creature ${num(a.id)}, from another family,`;
    $('ancestor').textContent = `${who} was born in generation ${num(a.gen)}. ` + (r.id === a.id
      ? `This recording shows that very creature, filmed in generation ${num(r.gen)}.`
      : `Now showing the nearest saved recording, the champion of generation ${num(r.gen)}.`);
    void show(at);
  });
  function showStar(at: number): void {
    endTour();
    $('ancestor').textContent = `This is the featured creature, number ${num(list[at]!.id)}, born in generation ${num(d.tree.line.at(-1)!.gen)}.`;
    void show(at);
  }

  const raceFrom = d.stages.find((s) => s.phase === 'race')?.from ?? Infinity;
  function nearest(gen: number): number {
    let best = 0;
    list.forEach((r, i) => { if (Math.abs(r.gen - gen) <= Math.abs(list[best]!.gen - gen)) best = i; });
    return best;
  }

  async function show(i: number): Promise<void> {
    const mine = ++request;
    current = i;
    const r = list[i]!;
    scrub.value = String(Math.round(timeline.axis.to(r.gen) * 1000));
    scrub.setAttribute('aria-valuetext', `Generation ${r.gen}, ${r.stage} stage`);
    timeline.needle(needle, r.gen);
    try {
      const own = starOf(r.file), g = own?.ghost ?? ghosts[r.stage]?.file;
      const [f, z] = await Promise.all([loadReplay(r.file), g ? loadReplay(g) : null]);
      if (mine !== request) return;
      shown = f;
      ghost = z;
      scene = own?.scene ?? d.scenes[r.stage];
      frame = 0;
      hold = 0;
      view.cut(f, 0);
      stars.forEach((c, k) => starButtons[k]!.setAttribute('aria-pressed', String(c === own)));
      $('title').textContent = `Generation ${num(r.gen)}`;
      const text = own ? `Featured creature: ${own.label}, ${r.result.caught ? `after ${r.result.survival.toFixed(1)} seconds` : `all ${LIMIT.hide} seconds`}, ${r.result.food} ${r.result.food === 1 ? 'firefly' : 'fireflies'} eaten.` : story(r, r.gen >= raceFrom);
      $('story').textContent = text;
      $('scene').setAttribute('aria-label', `Generation ${r.gen}. ${text}`);
      paint(0, 0);
    } catch {
      if (mine === request) $('story').textContent = 'This recording did not load. Reload the page to try again.';
    }
  }

  function setPlaying(on: boolean): void {
    playing = on;
    $('play').textContent = on ? 'Pause' : 'Play';
  }
  function endTour(): void {
    tour = null;
    $('tour').textContent = 'Play the whole night';
  }
  function startTour(): void {
    // evenly spaced along the timeline, plus the first recording of each stage, both clips of the featured creature and the final champion
    const picks = new Set<number>([0, ...stars.map((c) => c.at), list.length - 1]);
    for (const s of d.stages) picks.add(list.findIndex((r) => r.gen >= s.from));
    for (let k = 0; k < TOUR_CLIPS; k++) picks.add(nearest(timeline.axis.from(k / (TOUR_CLIPS - 1))));
    const clips = [...picks].sort((a, b) => a - b);
    tour = { clips, at: 0, left: TOUR_SECONDS / clips.length };
    $('tour').textContent = 'Stop the time-lapse';
    $('ancestor').textContent = '';
    setPlaying(true);
    void show(clips[0]!);
    void loadReplay(list[clips[1] ?? 0]!.file);
  }

  function paint(time: number, dt: number): void {
    if (!shown) return;
    const wantGhost = $<HTMLInputElement>('ghost').checked;
    view.showBrain = $<HTMLInputElement>('brain').checked;
    view.still = calm.matches;
    view.draw(shown, frame, scene, wantGhost ? ghost : null, time, dt);
    const i = Math.min(shown.r.frames - 1, Math.floor(frame)), { stage } = shown.r;
    const eaten = Math.max(0, shown.r.food.filter((x) => x[0] <= i).length - 1);
    const secs = `${(i / 30).toFixed(1)} s`;
    $('tally').textContent = stage === 'walk'
      ? `${(shown.cx[i]! - shown.cx[0]!).toFixed(1)} m, ${secs}`
      : `${eaten} eaten, ${secs}${stage === 'hide' ? (shown.r.hidden[i] === '1' ? ', out of sight' : ', in view') : ''}`;
  }

  let before = performance.now();
  function tick(now: number): void {
    const dt = Math.min(0.1, (now - before) / 1000);
    before = now;
    if (shown && playing) {
      const end = shown.r.frames - 1;
      frame = Math.min(end, frame + dt * 30 * (tour ? TOUR_RATE : 1));
      if (tour) {
        tour.left -= dt;
        if (tour.left <= 0) {
          tour.at++;
          if (tour.at >= tour.clips.length) endTour();
          else {
            tour.left += TOUR_SECONDS / tour.clips.length;
            void show(tour.clips[tour.at]!);
            const next = tour.clips[tour.at + 1];
            if (next !== undefined) void loadReplay(list[next]!.file);
          }
        }
      } else if (frame >= end && (hold += dt) > 1.2) {
        frame = 0;
        hold = 0;
        view.cut(shown, 0);
      }
      paint(now / 1000, dt);
    }
    requestAnimationFrame(tick);
  }

  const layoutAll = (): void => {
    view.resize();
    timeline.render($('chart'), $('tree'));
    timeline.needle(needle, list[current]!.gen);
    paint(0, 0);
  };
  layoutAll();
  new ResizeObserver(layoutAll).observe($('chart'));
  for (const id of ['ghost', 'brain']) $(id).addEventListener('change', () => paint(0, 0));
  $('play').addEventListener('click', () => setPlaying(!playing));
  $('tour').addEventListener('click', () => (tour ? endTour() : startTour()));
  scrub.addEventListener('input', () => {
    endTour();
    $('ancestor').textContent = '';
    void show(nearest(timeline.axis.from(Number(scrub.value) / 1000)));
  });
  scrub.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 10, PageDown: -10 }[e.key];
    if (!step) return;
    e.preventDefault();
    endTour();
    void show(Math.max(0, Math.min(list.length - 1, current + step)));
  });
  setPlaying(playing);
  results(d);
  family(d);
  $('rule').hidden = !stars.length;
  if (stars.length) $('rule').textContent = filmed(d);
  const asked = Number(new URLSearchParams(location.search).get('gen') ?? NaN);
  await show(Number.isFinite(asked) ? nearest(asked) : home);
  if (calm.matches && shown) {
    frame = Math.min((shown as Frames).r.frames - 1, 90);
    view.cut(shown, frame);
    paint(0, 0);
  }
  await document.fonts.ready;
  layoutAll();
  requestAnimationFrame(tick);
}

/** The rule that chose the two clips, and what happens in the world every other clip uses. */
function filmed(d: NightIndex): string {
  const { clips, usual: u } = d.featured!, median = d.pick!.medianCaught;
  const caught = clips.find((c) => c.kind === 'caught')!, survived = clips.find((c) => c.kind === 'survived')!;
  return `Both clips of the featured creature come from its ${caught.trials} scoring worlds and were chosen by rule. `
    + `Caught: the run whose survival is closest to the median of its ${caught.count} caught runs, ${median.toFixed(1)} seconds. `
    + `Survived: the first world, in seed order, where it lasts the full ${LIMIT.hide} seconds, world ${survived.world}. `
    + `In the world used for all other clips it ${u.caught ? `is caught after ${u.survival.toFixed(1)} seconds` : `survives all ${LIMIT.hide} seconds`}.`;
}

/** Says plainly where the family really began, which need not be generation 0. */
function family(d: NightIndex): void {
  const { founders } = d.tree, first = d.tree.line[0]!.gen, last = d.tree.line.at(-1)!.gen;
  $('family').textContent = `The yellow line is the featured creature's own ancestry, from generation ${num(first)} to ${num(last)}. `
    + (first === 0 ? 'It goes back to generation 0. '
      : `It began with one random newcomer in generation ${num(first)}, not with generation 0. ${founders.length === 1 ? "Every ancestor on both parents' sides leads back to that newcomer. " : ''}`)
    + 'Dim lines are other leading families and later relatives. Select a creature to see it.';
}

function results(d: NightIndex): void {
  const host = $('results');
  const add = (tag: string, text: string, parent: HTMLElement = host): HTMLElement => {
    const e = document.createElement(tag);
    e.textContent = text;
    parent.append(e);
    return e;
  };
  if (!d.evaluation) {
    add('p', `${num(d.generations)} generations recorded so far. Held-out results appear here when the run is evaluated.`);
    return;
  }
  add('h2', 'How they did on ground they had never seen');
  add('p', `${num(d.generations)} generations in ${(d.seconds / 3600).toFixed(1)} hours. No one wrote the movements or supplied examples.`);
  if (d.pick) {
    const p = d.pick, own = p.scores['winner']!, off = p.scores['winner, cover sense off']!, walk = p.scores['walk']!, hunt = p.scores['hunt']!;
    const ci = (x: { mean: number; low: number; high: number }): string => `${x.mean.toFixed(1)} s (95% interval ${x.low.toFixed(1)} to ${x.high.toFixed(1)})`;
    add('p', `The featured creature, champion of generation ${num(p.winner.gen)}, was the best of ${p.selection.length} saved champions on ${p.trials} worlds. On ${p.trials} other worlds, against predators at ${p.predatorSpeed.toFixed(1)} m/s, it survives ${ci(own)}. With its sense of cover switched off it survives ${ci(off)}. The walking champion survives ${ci(walk)} and the hunting champion ${ci(hunt)}. It is still caught in ${own.caught} of ${own.trials} worlds.`);
    add('h3', 'The champion of each stage');
  }
  const table = add('table', '');
  const head = add('tr', '', add('thead', '', table)), body = add('tbody', '', table);
  const cols = ['Stage', 'Champion', 'Compared with', 'Goal'];
  for (const c of cols) add('th', c, head).setAttribute('scope', 'col');
  const text = {
    walk: { name: 'Walk', goal: '5 times the distance', base: 'the best of generation 0' },
    hunt: { name: 'Hunt', goal: '3 times the food', base: 'the walking champion' },
    hide: { name: 'Hide', goal: 'survive twice as long', base: 'the hunting champion' },
  };
  for (const s of ['walk', 'hunt', 'hide'] as const) {
    const e = d.evaluation[s];
    if (!e) continue;
    const value = (n: string): string => {
      const r = e.reports[n]!;
      return s === 'walk' ? `${r.medianDistance.toFixed(1)} m` : s === 'hunt' ? `${r.meanFood.toFixed(1)} fireflies` : `${r.meanSurvival.toFixed(1)} s alive`;
    };
    const row = add('tr', '', body);
    add('th', text[s].name, row).setAttribute('scope', 'row');
    [value(e.champion), `${value(e.baseline)}, ${text[s].base}`, `${text[s].goal}: ${e.passed ? 'met' : 'not met'}`]
      .forEach((t, i) => add('td', t, row).setAttribute('data-label', cols[i + 1]!));
  }
  add('p', 'Each stage champion was measured on 20 worlds kept out of evolution.').style.marginTop = '1rem';
  const race = d.evaluation.race;
  if (race) {
    const s = (n: string): string => `${race.rows[n]!.meanSurvival.toFixed(1)} s`;
    add('p', `The hiding champion met its goal mostly by outrunning the predator, so in the arms race predators were kept faster than their prey. Against those faster predators (${race.speed.toFixed(1)} m/s) the hunting champion lasts ${s('hunt')}, the hiding champion ${s('hide')} and the final champion ${s('final')}. With its sense of cover switched off, the final champion lasts ${s('final, cover sense off')}.`);
  }
}

loadIndex().then(start).catch((e: unknown) => {
  console.error(e);
  $('story').textContent = 'No recordings found. Run "npm run export" and reload this page.';
});
