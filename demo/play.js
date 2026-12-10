// Training missions, played in the same WebAssembly build of the engine the demo player uses.
// The mission is started the way the game's frontend starts it (mission.js); from then on the engine
// takes the keyboard and the mouse itself, as in the desktop game.
import { missionSetup } from './mission.js';

const MISSIONS = [
  ['Basic Movement Training', 'Missions/Training/Basic_Training_-_Movement.lua'],
  ['Basic Bazooka Training', 'Missions/Training/Basic_Training_-_Bazooka.lua'],
  ['Basic Grenade Training', 'Missions/Training/Basic_Training_-_Grenade.lua'],
  ['Basic Rope Training', 'Missions/Training/Basic_Training_-_Rope.lua'],
  ['Basic Flying Saucer Training', 'Missions/Training/Basic_Training_-_Flying_Saucer.lua'],
];

const $ = (id) => document.getElementById(id);
const el = { menu: $('menu'), missions: $('missions'), stage: $('stage'), overlay: $('overlay'), hud: $('hud'), quit: $('quit') };
const packs = {};
let M = null, over = false, paused = false;

for (const [title, script] of MISSIONS) {
  const b = document.createElement('button');
  b.textContent = title;
  b.style.display = 'block'; b.style.marginBottom = '10px';
  b.onclick = () => start(title, script);
  el.missions.append(b);
}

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

async function start(title, script) {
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
    const engine = await createHWEngine({ canvas, locateFile: (p) => 'demo/engine/' + p, print: keep, printErr: keep });
    for (const name of ['hwdata', 'hwsounds']) hwMountData(engine, packs[name].index, packs[name].blob);
    engine.FS.writeFile('/mission.hws', missionSetup(script));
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
      overlay('The mission is over.', { buttons: [['Back to the menu  (Esc)', toMenu]] });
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
// the mission on a pause screen where the cursor is the normal one. Esc there leaves the mission.
function pause() {
  if (!M || over || paused) return;
  paused = true;
  document.exitPointerLock?.();
  overlay('Paused', { buttons: [['Continue', resume], ['Quit to the menu  (Esc)', toMenu]] });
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
  if (over || paused) toMenu(); else pause();
}, true);
addEventListener('blur', pause);

// for tests and the browser console
globalThis.webgewars = { get engine() { return M; }, get paused() { return paused; } };
