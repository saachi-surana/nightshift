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
  const ghosts = Object.fromEntries(d.stages.map(({ stage }) => [stage, d.replays.find((r) => r.gen === 0 && r.stage === stage)]));
  const scrub = $<HTMLInputElement>('scrub'), needle = $('needle');
  let current = list.length - 1, shown: Frames | null = null, ghost: Frames | null = null;
  let frame = 0, playing = !calm.matches, hold = 0, request = 0;
  let tour: { clips: number[]; at: number; left: number } | null = null;

  const timeline = new Timeline(d, (a, lost) => {
    const who = lost ? `Creature ${num(a.id)}, from a family that later died out,` : `Ancestor ${num(a.id)}`;
    endTour();
    const at = nearest(a.gen);
    const r = list[at]!;
    $('ancestor').textContent = r.id === a.id
      ? `${who} was born in generation ${num(a.gen)}. This recording shows that very creature, filmed in generation ${num(r.gen)}.`
      : `${who} was born in generation ${num(a.gen)}. Now showing the nearest saved recording, the champion of generation ${num(r.gen)}.`;
    void show(at);
  });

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
      const g = ghosts[r.stage];
      const [f, z] = await Promise.all([loadReplay(r.file), g ? loadReplay(g.file) : null]);
      if (mine !== request) return;
      shown = f;
      ghost = z;
      frame = 0;
      hold = 0;
      view.cut(f, 0);
      $('title').textContent = `Generation ${num(r.gen)}`;
      $('story').textContent = story(r, r.gen >= raceFrom);
      $('scene').setAttribute('aria-label', `Generation ${r.gen}. ${story(r, r.gen >= raceFrom)}`);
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
    // evenly spaced along the timeline, plus the first recording of each stage and the final champion
    const picks = new Set<number>([0, list.length - 1]);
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
    view.draw(shown, frame, d.scenes[shown.r.stage], wantGhost ? ghost : null, time, dt);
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
  const asked = Number(new URLSearchParams(location.search).get('gen') ?? NaN);
  await show(Number.isFinite(asked) ? nearest(asked) : list.length - 1);
  if (calm.matches && shown) {
    frame = Math.min((shown as Frames).r.frames - 1, 90);
    view.cut(shown, frame);
    paint(0, 0);
  }
  await document.fonts.ready;
  layoutAll();
  requestAnimationFrame(tick);
}

/** Says plainly when the final champion does not descend from generation 0. */
function family(d: NightIndex): void {
  const from = d.tree.line[0]!.gen, before = d.tree.lost;
  $('family').textContent = from === 0
    ? 'The champion descends from generation 0. Select an ancestor to see it.'
    : `The champion's family, in yellow, began in generation ${num(from)} from a random newcomer. `
      + `${before.length === 1 ? 'The family' : `The ${before.length} families`} that led before it died out. Select a creature to see it.`;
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
  add('p', `${num(d.generations)} generations in ${(d.seconds / 3600).toFixed(1)} hours. Each champion was measured on 20 worlds kept out of evolution. No one wrote the movements or supplied examples.`);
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
  const race = d.evaluation.race;
  if (race) {
    const s = (n: string): string => `${race.rows[n]!.meanSurvival.toFixed(1)} s`;
    add('p', `The hiding champion met its goal mostly by outrunning the predator, so in the arms race predators were kept faster than their prey. Against those faster predators (${race.speed.toFixed(1)} m/s) the hunting champion lasts ${s('hunt')}, the hiding champion ${s('hide')} and the final champion ${s('final')}. With its sense of cover switched off, the final champion lasts ${s('final, cover sense off')}.`).style.marginTop = '1rem';
  }
}

loadIndex().then(start).catch((e: unknown) => {
  console.error(e);
  $('story').textContent = 'No recordings found. Run "npm run export" and reload this page.';
});
