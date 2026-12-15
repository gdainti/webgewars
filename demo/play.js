// Training missions, played in the same WebAssembly build of the engine the demo player uses.
// The mission is started the way the game's frontend starts it (mission.js); from then on the engine
// takes the keyboard and the mouse itself, as in the desktop game.
import { missionSetup, gameSetup, THEMES, STYLES } from './mission.js';
import { TRAINING, CHALLENGES, SCENARIOS, CAMPAIGNS, campaignMissions, savedVars } from './missions.js';

// [group, [[title, script], …]]: the missions that come with the game and run here
const MISSIONS = [
  ['Training', TRAINING],
  ['Challenges', CHALLENGES],
  ['Scenarios', SCENARIOS],
];

const $ = (id) => document.getElementById(id);
const el = { menu: $('menu'), missions: $('missions'), stage: $('stage'), overlay: $('overlay'), hud: $('hud'), quit: $('quit') };
const packs = {};
let M = null, over = false, paused = false;

for (const [group, list] of MISSIONS) {
  const h = document.createElement('h3');
  h.textContent = group;
  el.missions.append(h);
  for (const [title, script] of list) {
    const b = document.createElement('button');
    b.textContent = title;
    // what the mission keeps (a high score) is kept under its script
    b.onclick = () => start(title, () => missionSetup(script), 'The mission is over.', 'm:' + script, { mission: script });
    el.missions.append(b);
  }
}

// ---- campaigns: the missions unlocked so far, from the progress the scripts save in this browser
for (const campaign of CAMPAIGNS) {
  const scope = 'c:' + campaign.id, list = campaignMissions(campaign);
  const h = document.createElement('h3');
  const done = list.filter((m) => m.won).length;
  h.textContent = `Campaign: ${campaign.title}` + (done ? ` — ${done} of ${campaign.missions.length} done` : '');
  el.missions.append(h);
  for (const m of list) {
    const b = document.createElement('button');
    b.textContent = (m.won ? '✓ ' : '') + m.title;
    b.onclick = () => start(m.title, () => missionSetup(m.script), 'The mission is over.', scope, { mission: m.script });
    el.missions.append(b);
  }
  if (list.length > 1 || done) {
    const reset = document.createElement('a');
    reset.href = '#'; reset.textContent = 'start this campaign over';
    reset.onclick = (e) => { e.preventDefault(); if (confirm(`Forget the progress in ${campaign.title}?`)) { savedVars(scope).clear(); location.reload(); } };
    el.missions.append(reset);
  }
}

// ---- single player: you (or several players at this keyboard) and bots
const remembered = (() => { try { return JSON.parse(localStorage.getItem('hw-game') || '{}'); } catch (e) { return {}; } })();
const field = { style: $('g-style'), theme: $('g-theme'), humans: $('g-humans'), bots: $('g-bots'), level: $('g-level'), hogs: $('g-hogs') };
field.style.innerHTML = STYLES.map(([script, name]) => `<option value="${script}">${name}</option>`).join('');
field.theme.innerHTML = '<option value="">Random</option>' + THEMES.map((t) => `<option>${t}</option>`).join('');
for (const [k, input] of Object.entries(field)) if (remembered[k] != null && [...input.options].some((o) => o.value === String(remembered[k]))) input.value = remembered[k];
function gameNote() {
  const teams = Number(field.humans.value) + Number(field.bots.value);
  $('g-note').textContent = teams < 2 ? 'A game needs at least two teams.' : teams > 8 ? 'At most eight teams.' : Number(field.humans.value) > 1 ? 'Players take turns at the same keyboard and mouse.' : '';
  $('g-start').disabled = teams < 2 || teams > 8;
}
for (const input of Object.values(field)) input.onchange = gameNote;
gameNote();
$('g-start').onclick = () => {
  const choice = Object.fromEntries(Object.entries(field).map(([k, input]) => [k, input.value]));
  try { localStorage.setItem('hw-game', JSON.stringify(choice)); } catch (e) { /* not remembered */ }
  const humans = Number(choice.humans), bots = Number(choice.bots);
  const teams = [...Array.from({ length: humans }, () => ({ kind: 'human' })), ...Array.from({ length: bots }, () => ({ kind: 'bot', level: Number(choice.level) }))];
  const theme = choice.theme || THEMES[Math.floor(Math.random() * THEMES.length)];
  const name = STYLES.find(([script]) => script === choice.style)[1];
  start(`${name} on ${theme}`, () => gameSetup({ theme, style: choice.style, teams, hogs: Number(choice.hogs) }), 'The game is over.', null, { style: choice.style, theme, humans, bots });
};

function overlay(text, { error = false, buttons = [] } = {}) {
  el.overlay.style.display = text ? 'flex' : 'none';
  el.overlay.classList.toggle('err', error);
  el.overlay.textContent = text || '';
  for (const [label, action] of buttons) {
    const b = document.createElement('button');
    b.textContent = label; b.onclick = action;
    el.overlay.append(b);
  }
}

let endText = 'The mission is over.';
// A game started here is told to the events chat as facts (which mission; or style, theme and
// players), from which the server writes the message. The owner's browser (the admin token in
// local storage, see player.js) tells nothing, as on the demo page.
function report(what) {
  try {
    const admin = (localStorage.getItem('admin') || '').trim();
    if (admin && admin !== 'true' && admin !== 'false') return;
    let visitor = localStorage.getItem('hw-visitor');
    if (!/^[0-9a-z]{6}$/.test(visitor || '')) { visitor = Math.random().toString(36).slice(2, 8).padEnd(6, '0'); localStorage.setItem('hw-visitor', visitor); }
    const body = JSON.stringify({ type: 'game', ...what, visitor });
    if (navigator.sendBeacon && navigator.sendBeacon('api/events', body)) return;
    fetch('api/events', { method: 'POST', body, keepalive: true }).catch(() => {});
  } catch (e) { /* no storage, no network: the game starts all the same */ }
}

async function start(title, setup, ended = 'The mission is over.', scope = null, what = null) {
  endText = ended;
  if (what) report(what);
  // values the scripts keep between games: a campaign's are shared by its missions (kind 0), a
  // mission's own are its high scores (kind 1)
  const vars = scope ? savedVars(scope) : null, own = scope && scope.startsWith('c:') ? savedVars('m:' + title) : vars;
  try {
    el.menu.style.display = 'none';
    for (const [name, label] of [['hwdata', 'Loading game data…'], ['hwsounds', 'Loading sounds…']]) {
      if (packs[name]) continue;
      overlay(label);
      packs[name] = await hwLoadData('demo/', name);
    }
    overlay('Starting ' + title + '…');
    // the engine draws at the size it starts with; the picture is stretched if the window changes later
    const W = Math.max(800, Math.round(innerWidth)), H = Math.max(480, Math.round(innerHeight));
    const canvas = document.createElement('canvas');
    canvas.id = 'canvas'; canvas.width = W; canvas.height = H; canvas.tabIndex = 0;
    el.stage.replaceChildren(canvas);
    el.stage.style.display = 'block';
    const log = [];
    const keep = (s) => { log.push(s); if (log.length > 300) log.splice(0, 150); };
    const engine = await createHWEngine({ canvas, locateFile: (p) => 'demo/engine/' + p, print: keep, printErr: keep,
      hwGetVar: (kind, name) => { const v = kind === 0 ? vars : own; return v ? v.get(name) : ''; },
      hwSetVar: (kind, name, value) => { const v = kind === 0 ? vars : own; if (v) v.set(name, value); } });
    for (const name of ['hwdata', 'hwsounds']) hwMountData(engine, packs[name].index, packs[name].blob);
    engine.FS.writeFile('/mission.hws', setup());
    engine.callMain(['/mission.hws', '--prefix', '/Data', '--user-prefix', '/user', '--nomusic',
      '--width', String(W), '--height', String(H)]);
    M = engine; over = false; M.log = log;
    overlay('');
    el.hud.style.display = 'flex';
    canvas.focus();
  } catch (e) {
    fail(e);
  }
}

function fail(e, log = []) {
  console.error(e);
  M = null;
  overlay('The engine stopped: ' + (e && e.message || e) + '\n' + log.slice(-6).join('\n'),
    { error: true, buttons: [['Back to the menu', () => location.reload()]] });
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(Math.round(now - last), 100);
  if (dt < 1) return;
  last = now;
  if (!M || over || paused) return;
  try {
    if (M._hwengine_HW_Frame(M._hwengine_HW_GameState() < HW_STATE.game ? 0 : dt)) {
      over = true;
      document.exitPointerLock?.();
      el.hud.style.display = 'none';
      overlay(endText, { buttons: [['Back to the menu  (Esc)', toMenu]] });
    }
  } catch (e) {
    fail(e, M.log);
  }
}
requestAnimationFrame(frame);

// a fresh page is the simplest way to drop an engine instance and everything it holds
const toMenu = () => location.reload();

// Esc: the game holds the mouse while it is played (the mouse moves the camera and the aim cursor),
// and the browser gives it back on Esc. That, or Esc with the mouse free, or the Menu button, stops
// the mission on a pause screen where the cursor is the normal one. Esc there goes on with the
// game; leaving it is a button to click.
let pausedAt = 0;
function pause() {
  if (!M || over || paused) return;
  paused = true; pausedAt = performance.now();
  document.exitPointerLock?.();
  overlay('Paused', { buttons: [['Continue  (Esc)', resume], ['Quit to the menu', toMenu]] });
}
function resume() {
  if (!paused) return;
  paused = false;
  overlay('');
  last = performance.now();
  const canvas = document.getElementById('canvas');
  canvas?.focus();
  try { canvas?.requestPointerLock?.()?.catch?.(() => {}); } catch (e) { /* the next click in the game asks again */ }
}
el.quit.onclick = pause;
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) pause(); });
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !M) return;
  if (over) return toMenu();
  // the Esc that gave the mouse back and paused the game may also arrive here: it is not a second one
  if (!paused) pause(); else if (performance.now() - pausedAt > 300) resume();
}, true);
addEventListener('blur', pause);

// for tests and the browser console
globalThis.webgewars = { get engine() { return M; }, get paused() { return paused; } };
