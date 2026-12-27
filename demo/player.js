// Demo player page: runs the original Hedgewars engine (WebAssembly build, see wasm/) on an uploaded demo.
//
// Playback is driven from here, one engine call per browser frame:
//   HW_Frame(ms)    advance the game by ms and draw
//   HW_Advance(ms)  advance without drawing (used for seeking)
// The engine cannot run backwards. Seeking back starts a fresh engine instance and fast-forwards it.
import { parseDemo, hogById, playerLabels } from './hwd.js';
import { buildTurns, computeStats, gameFacts, healthStory, dropRefused, ANALYSIS_VERSION } from './analysis.js';
import { ammoName, AMMO } from './ammo.js';
import { createKeyframes } from './keyframes.js';
import { themeLabel } from './themes.js';
import { renderStats as renderStatsPage, renderPlayer, renderSeasonRecap, renderRivalry } from './seasons.js';
import { listGames, deleteGame, dateFromName } from './store.js';
import { weaponTo100, ENGINES, DEFAULT_PROTOCOL, protocolFromName, isSupported, releaseName } from './versions.js';

// The size of the engine's picture: 1280x720, or smaller in low quality (see `quality` below).
let W = 1280, H = 720;
const $ = (id) => document.getElementById(id);
const el = {
  file: $('file'), stage: $('stage'), drop: $('drop'), overlay: $('overlay'), status: $('status'),
  play: $('play'), restart: $('restart'), back: $('back'), fwd: $('fwd'), prev: $('prevturn'), next: $('nextturn'),
  speed: $('speed'), volume: $('volume'), music: $('music'), teamtags: $('teamtags'), camera: $('camera'), shot: $('shot'), rec: $('rec'), recturn: $('recturn'), seek: $('seek'), marks: $('marks'), time: $('time'),
  turns: $('turns'), turncount: $('turncount'), stats: $('stats'), gameinfo: $('gameinfo'),
  games: $('games'), gamecount: $('gamecount'), tabGames: $('tab-games'), tabTurns: $('tab-turns'),
  gamefilter: $('gamefilter'), fOrder: $('f-order'), fScript: $('f-script'), fTheme: $('f-theme'), fWinner: $('f-winner'), fSeason: $('f-season'),
  shots: $('shots'), shotcount: $('shotcount'), tabShots: $('tab-shots'), lightbox: $('lightbox'),
};

const S = {
  packs: {},           // loaded data packs by name: { index, blob }
  protocol: DEFAULT_PROTOCOL, // the release of the open game, which picks the engine (versions.js)
  volume: +(localStorage.getItem('hw-volume') ?? 60),
  music: localStorage.getItem('hw-music') !== '0',
  teamTags: localStorage.getItem('hw-teamtags') === '1',   // off unless switched on
  follow: true,        // camera mode: the engine follows the action, or the camera stays where the viewer put it
  games: [],           // library records: the server's facts, plus bytes and analysis once loaded
  game: null,          // the open library record
  recJob: null,        // a recording of chosen stretches in progress: { segments: [{ start, end }], i, label, seconds }
  wantShot: false,     // a screenshot was asked for: taken after the next drawn frame
  showPlacement: false, // the hog-placing turns are folded into one line unless opened
  kf: null,            // keyframes of the running engine instance (keyframes.js)
  opening: null, reported: new Set(),
  lastDraw: 0,
  demo: null,          // Uint8Array of the demo file
  info: null,          // parsed demo header
  M: null,             // engine instance
  canvas: null,
  gen: 0,              // bumped whenever the engine instance is replaced
  booting: false,
  paused: false,
  speed: 1,
  over: false,         // demo reached its end
  seekTarget: null,    // tick the engine is fast-forwarding to
  total: 0,            // demo length in ticks (known after analysis)
  turns: [],
  stats: null,
  currentTurn: -1,
  dragging: false,
  acc: 0,
};

// ---------------------------------------------------------------- helpers

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmt(ticks) {
  const s = Math.max(0, Math.floor(ticks / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
}
const dot = (color) => `<span class="dot" style="background:${esc(color)}"></span>`;
function hogLabel(id, withTeam = false) {
  const h = hogById(S.info, id);
  if (!h) return '<span class="dim">nobody</span>';
  return `<span class="tname"${h.hog.realName ? ` title="${esc(h.hog.realName)}"` : ''}>${dot(h.team.color)}<span>${esc(h.hog.name)}${withTeam ? ` <span class="dim">(${esc(h.team.label)})</span>` : ''}</span></span>`;
}
// players are shown by their own name; the team's name is the smaller part
const teamLabel = (t) => `<span class="tname">${dot(t.color)}<span>${esc(t.label)}${t.label !== t.name ? ` <span class="dim">· ${esc(t.name)}</span>` : ''}</span></span>`;
function setStatus(msg, isError = false) { el.status.textContent = msg || ''; el.status.classList.toggle('err', !!isError); }
// a game's own address: its page previews in chats and goes on to the game here; it is what goes
// into the games table's "demo" column (server: gamePage)
const gameLink = (game) => new URL('g-' + game.id.slice(0, 16), location.href).href;
const copyLinkButton = (game) => `<button class="copylink" data-copy="${esc(gameLink(game))}" title="Copy the game's link, to share it or to put it into the games table">🔗 copy link</button>`;
async function copyLink(b) {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Link copied ✓'; }
  catch (e) { prompt('The link to this game:', b.dataset.copy); }   // no clipboard here (an address that is not https)
}
document.addEventListener('click', (e) => { const b = e.target.closest('button[data-copy]'); if (b) copyLink(b); });
function overlay(msg) { el.overlay.hidden = !msg; el.overlay.textContent = msg || ''; }
const ticksNow = () => (S.M ? S.M._hwengine_HW_GameTicks() : 0);

// ---------------------------------------------------------------- engine lifecycle

function teardown() {
  stopRecording();   // the recording is of this engine's canvas
  const M = S.M;
  S.M = null; S.kf = null;
  if (M) {
    try { M.JSEvents.removeAllEventListeners(); } catch (e) { /* not fatal */ }
    try { M.SDL2?.audioContext?.close(); } catch (e) { /* not fatal */ }
  }
  if (S.canvas) {
    // free the old instance's textures right away instead of waiting for garbage collection
    try { const gl = S.canvas.getContext('webgl'); gl && gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch (e) { /* ignore */ }
    S.canvas.remove();
    S.canvas = null;
  }
}

const engineLog = [];
// play and pause drawn, not as characters: fonts put ⏸ and ▶ at different heights
const PLAY_ICON = '<svg class="icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7.5-4.5z" fill="currentColor"/></svg>';
const PAUSE_ICON = '<svg class="icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" fill="currentColor"/></svg>';
function logLine(s) { engineLog.push(s); if (engineLog.length > 300) engineLog.splice(0, 150); }

// The release a game was recorded with: what the server knows, else the file name; null while the
// server is still finding out (the name does not say).
const protocolOf = (g) => (g.protocol !== undefined ? g.protocol : protocolFromName(g.name) ?? DEFAULT_PROTOCOL);

// Each release's engine is a script that defines the global createHWEngine. The 1.0.0 one comes
// with the page; an older one is loaded when a game needs it, one script at a time, and its
// function kept here, with the page's global put back.
const engineFactories = { [DEFAULT_PROTOCOL]: Promise.resolve(self.createHWEngine) };
let engineScripts = Promise.resolve();
function loadEngine(protocol) {
  engineFactories[protocol] ??= engineScripts = engineScripts.then(() => new Promise((resolve, reject) => {
    const own = self.createHWEngine;
    const tag = document.createElement('script');
    tag.src = 'demo/' + ENGINES[protocol].engine + 'hwengine.js';
    tag.onload = () => { const f = self.createHWEngine; self.createHWEngine = own; tag.remove(); resolve(f); };
    tag.onerror = () => { delete engineFactories[protocol]; reject(new Error(`could not load the ${releaseName(protocol)} engine`)); };
    document.head.append(tag);
  }));
  return engineFactories[protocol];
}
const overlayPack = (protocol) => (ENGINES[protocol]?.overlay ? ENGINES[protocol].overlay + '/hwdata' : null);

async function boot(target = 0) {
  const gen = ++S.gen;
  S.booting = true; S.over = false; S.seekTarget = null; S.acc = 0;
  teardown();
  try {
    // a click on a turn or the timeline can arrive while the game data is still being downloaded:
    // the engine must not start without it
    await ensurePacks();
    if (gen !== S.gen) return;
    overlay(target > 0 ? `Rewinding to ${fmt(target)}…` : 'Starting engine…');
    const low = lowQuality();
    S.lowNow = low;
    // Left alone, the engine draws at the size the canvas is shown at: a small piece of the map with
    // everything huge on a phone, and several times the pixels of 1280x720 on a large monitor, which
    // a modest graphics card does not keep up with. So the picture has a size of its own: 1280 wide
    // (960 in low quality) in the shape of the place it is shown in, and the page scales it to fit.
    // Only "high" draws every pixel of a place wider than that.
    const shownW = el.stage.clientWidth || 1280, shownH = el.stage.clientHeight || 720;
    W = low ? LOW_WIDTH : quality.chosen === 'high' ? Math.max(1280, shownW) : 1280;
    H = Math.max(360, Math.min(W, 2 * Math.round(W * shownH / shownW / 2)));
    const canvas = document.createElement('canvas');
    canvas.id = 'canvas'; canvas.width = W; canvas.height = H;
    // given its own size while the engine starts, the engine keeps to it
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    // the engine would grab the mouse (pointer lock) to move its camera; the camera follows the action on its own
    canvas.requestPointerLock = () => Promise.resolve();
    el.stage.prepend(canvas);
    S.canvas = canvas;
    const version = ENGINES[S.protocol];
    const createEngine = await loadEngine(S.protocol);
    if (gen !== S.gen) return;
    const M = await createEngine({
      canvas,
      locateFile: (p) => 'demo/' + version.engine + p,
      print: logLine, printErr: logLine,
      onHWEvent: (kind, a) => {
        if (kind === 1 || kind === 9) S.hogNow = a;   // the hog whose turn it is (9: switched to)
        if (kind === 9 && S.try && !S.try.over) tryWho();
        if (kind !== 1) return;
        S.turnStarted = true;   // a turn starts: see keyframe()
        if (S.try && !S.try.over) { S.try.over = true; S.paused = true; tryEnded(); }   // the tried turn is over
      },
      // keep the engine's own key bindings (pause, quit…) out of the page: the player has its own controls
      preRun: [(m) => { if (m.ENV) m.ENV.SDL_EMSCRIPTEN_KEYBOARD_ELEMENT = '#hw-no-keyboard'; }],
    });
    if (gen !== S.gen) return;
    const args = ['/demo.hwd', '--prefix', '/Data', '--user-prefix', '/user', '--width', String(W), '--height', String(H)];
    // an older release's own files go over the 1.0.0 data
    for (const name of ['hwdata', overlayPack(S.protocol), 'hwsounds', 'hwmusic']) if (name && S.packs[name]) hwMountData(M, S.packs[name].index, S.packs[name].blob);
    if (!S.packs.hwsounds) args.push('--nosound');
    if (!S.packs.hwmusic || !S.music) args.push('--nomusic');
    if (low) args.push('--raw-quality', String(LOW_QUALITY));
    M.FS.writeFile('/demo.hwd', S.demo);
    M.callMain(args);
    canvas.style.width = canvas.style.height = '';
    M._hwengine_HW_SetVolume(S.volume);
    applyView(M);
    // keyframes belong to this engine instance: a jump restores one instead of replaying from the start
    S.kf = createKeyframes(M, { interval: KEYFRAME_TICKS, gl: canvas.getContext('webgl') });
    S.M = M;
    PERF.frames.length = 0; PERF.slowSince = 0;
    S.seekTarget = target > 0 ? target : null;
    if (!S.seekTarget) overlay('');
  } catch (e) {
    if (gen === S.gen) fail(e);
  } finally {
    if (gen === S.gen) S.booting = false;
  }
}

// ---------------------------------------------------------------- picture quality and frame rate

// What the engine leaves out in low quality: the background, rope and water drawn simply, explosion
// effects, weather flakes, splash droplets. (Not the half-size land: the Freezer's ice depends on it,
// and a game would go another way than it was played.)
const LOW_QUALITY = 0x004 | 0x008 | 0x010 | 0x020 | 0x040 | 0x100;
const LOW_WIDTH = 960;
// what draws the picture: a graphics card, or the processor when the browser has none to use
const gpu = (() => {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const name = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || (gl && gl.getParameter(gl.RENDERER)) || 'none');
    gl && gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { name, software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) };
  } catch (e) { return { name: 'unknown', software: false }; }
})();
const quality = { chosen: localStorage.getItem('hw-quality') || 'auto', slow: false };
if (!['auto', 'high', 'low'].includes(quality.chosen)) quality.chosen = 'auto';
// auto: low where the processor has to draw, or once this computer was seen not to keep up
const lowQuality = () => quality.chosen === 'low' || (quality.chosen === 'auto' && (gpu.software || quality.slow));
$('quality').value = quality.chosen;
$('quality').onchange = (e) => {
  quality.chosen = e.target.value; localStorage.setItem('hw-quality', quality.chosen);
  e.target.blur();
  // the engine takes its quality at the start: start it again at this moment
  if (S.demo && S.M && !S.booting) boot(ticksNow());
};

// Frames drawn in the last seconds, while the game plays at a speed where every frame is drawn.
const PERF = { frames: [], fps: 0, slowSince: 0, shown: false, told: false, reported: false };
function measure(now) {
  const f = PERF.frames;
  if (S.paused || S.over || document.hidden) { f.length = 0; PERF.slowSince = 0; return; }
  f.push(now);
  while (f.length && now - f[0] > 2000) f.shift();
  if (f.length < 2 || now - f[0] < 1500) return;
  PERF.fps = (f.length - 1) * 1000 / (now - f[0]);
  if (PERF.shown) $('perf').textContent = `${PERF.fps.toFixed(0)} fps · ${S.canvas ? S.canvas.width : W}×${S.canvas ? S.canvas.height : H}${S.lowNow ? ' · low quality' : ''}\n${gpu.name.slice(0, 70)}`;
  // under 28 frames a second for five seconds in a row is not keeping up
  if (PERF.fps >= 28) { PERF.slowSince = 0; return; }
  PERF.slowSince ||= now;
  if (now - PERF.slowSince < 5000) return;
  PERF.slowSince = 0;
  if (!PERF.reported) { PERF.reported = true; report({ type: 'slow', fps: Math.round(PERF.fps), low: !!S.lowNow, size: `${W}x${H}`, ...machine(), ...(S.game ? { demo: S.game.id } : {}) }); }
  if (S.lowNow || quality.chosen !== 'auto') {
    if (!PERF.told && !S.lowNow) { PERF.told = true; setStatus('The game is not running smoothly on this computer: “quality: low” may help.'); }
    return;
  }
  quality.slow = true;
  // starting again means replaying up to this moment: done by itself only early in a game
  if (ticksNow() < 4 * 60000) { setStatus('The game was not running smoothly: switched to low quality.'); boot(ticksNow()); }
  else if (!PERF.told) { PERF.told = true; setStatus('The game is not running smoothly on this computer: “quality: low” may help (the next game starts in it).'); }
}
const machine = () => ({ gpu: gpu.name.slice(0, 80), cores: navigator.hardwareConcurrency || 0, screen: `${screen.width}x${screen.height}@${Math.round((devicePixelRatio || 1) * 100) / 100}` });
function togglePerf() {
  PERF.shown = !PERF.shown;
  $('perf').hidden = !PERF.shown;
  $('perf').textContent = `… fps · ${W}×${H}\n${gpu.name.slice(0, 70)}`;
}

function fail(e) {
  console.error(e);
  S.M = null; S.over = true;
  overlay('The engine stopped.');
  setStatus('Engine error: ' + (e && e.message || e) + '\n' + engineLog.slice(-8).join('\n'), true);
}

// ---------------------------------------------------------------- main loop

let lastFrame = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(now - lastFrame, 100);
  lastFrame = now;
  const M = S.M;
  if (!M || S.over) return;
  try {
    const st = M._hwengine_HW_GameState();
    if (st < HW_STATE.game) {            // generating the map / loading
      M._hwengine_HW_Frame(0);
    } else if (S.seekTarget != null) {   // fast-forward without drawing, in slices so the page stays responsive
      const t0 = performance.now();
      let done = false;
      while (performance.now() - t0 < 30) {
        const rem = S.seekTarget - M._hwengine_HW_GameTicks();
        if (rem <= 0 || M._hwengine_HW_GameState() !== HW_STATE.game) { done = true; break; }
        const left = M._hwengine_HW_Advance(Math.min(rem, 2000));
        if (left > 0) { done = true; break; }
        keyframe(M);
      }
      // drawing is the expensive part: while seeking only refresh the picture a few times a second
      if (done || now - S.lastDraw > 250) { S.lastDraw = now; if (M._hwengine_HW_Frame(0)) S.over = true; }
      if (done) { S.seekTarget = null; overlay(''); } else overlay(`Seeking… ${fmt(M._hwengine_HW_GameTicks())} / ${fmt(S.seekTarget)}`);
    } else {
      measure(now);
      if (S.try && S.try.over) S.paused = true;   // after a try nothing plays on until it is put back
      S.acc += S.paused ? 0 : dt * S.speed;
      let n = Math.floor(S.acc);
      S.acc -= n;
      let over = 0;
      if (n === 0) over = M._hwengine_HW_Frame(0);
      while (n > 0 && !over) { const step = Math.min(n, 100); over = M._hwengine_HW_Frame(step); n -= step; }
      if (over) S.over = true; else keyframe(M);
    }
    if (S.over) { overlay(''); setStatus('End of demo.'); }
    else if (S.wantShot && S.seekTarget == null && st >= HW_STATE.game) saveScreenshot(M);
    turnRecording(M);
    syncAudio();
  } catch (e) {
    fail(e);
  }
  updateUI();
}
requestAnimationFrame(frame);

// The engine's mixer keeps running on its own clock, so hold it whenever the game is not playing at a
// speed where sound makes sense.
function syncAudio() {
  const ctx = S.M && S.M.SDL2 && S.M.SDL2.audioContext;
  if (!ctx) return;
  const want = !S.paused && !S.over && S.seekTarget == null && S.speed <= 2 && S.volume > 0;
  if (ctx.state === 'running' && !want) ctx.suspend();
  else if (ctx.state === 'suspended' && want && navigator.userActivation?.hasBeenActive !== false) ctx.resume().catch(() => {});
}

function seek(t) {
  if (!S.demo || S.booting) return;
  if (S.try) endTry(false);   // a jump leaves the try: the game goes on from where it was taken over
  t = Math.max(0, Math.round(t));
  if (S.total) t = Math.min(t, S.total);
  const cur = ticksNow();
  const M = S.M, from = M && S.kf && S.kf.best(t);
  // asked for while the game data is still coming down: the game starts there once it has arrived
  if (!M && !S.packs.hwdata) { S.wanted = t; return; }
  if (!M || !from) return boot(t);
  if (t === cur && !S.over) return;
  // going back, or far enough ahead that a stored keyframe is closer than where the game is now
  if (S.over || t < cur || from.tick > cur) {
    try {
      S.kf.restore(from);
      M._hwengine_HW_Restored();
      applyView(M);   // the keyframe carries the display settings of the moment it was taken
    } catch (e) { console.error(e); return boot(t); }
    if (S.over) setStatus('');
    S.over = false; S.acc = 0;
  }
  S.seekTarget = t;
}

// One keyframe per KEYFRAME_TICKS of game time: after a restore at most that much is replayed.
const KEYFRAME_TICKS = 90000;
// Taking one copies the engine's memory, which holds the picture still for a moment (some 0.2 s).
// While the game is being watched that is put off to the start of the next turn, where nothing
// moves yet; a turn that goes on and on does not put it off for ever.
function keyframe(M) {
  if (S.try) return;   // what happens in a try is not the game
  const atTurn = S.turnStarted;
  S.turnStarted = false;
  if (!S.kf || M._hwengine_HW_GameState() !== HW_STATE.game) return;
  const tick = M._hwengine_HW_GameTicks();
  if (!S.kf.due(tick)) return;
  if (S.seekTarget == null && !S.paused && !atTurn) {
    const last = S.kf.ticks().at(-1) ?? 0;
    if (tick - last < KEYFRAME_TICKS * 2) return;
  }
  S.kf.capture(tick);
}

// ---------------------------------------------------------------- UI state

function updateUI() {
  const cur = ticksNow();
  if (el.takeover) {
    el.takeover.hidden = S.protocol !== 59;
    el.takeover.disabled = !S.try && !canTry();
    el.takeover.classList.toggle('on', !!S.try);
    el.takeover.textContent = S.try ? '■ stop playing' : '🎮 play turn';
  }
  el.time.textContent = `${fmt(cur)} / ${S.total ? fmt(S.total) : '–:––'}`;
  if (!S.dragging && S.total) el.seek.value = cur;
  if (S.total) $('thead').style.left = `${Math.min(100, +el.seek.value / S.total * 100).toFixed(3)}%`;
  $('t-end').textContent = S.total ? fmt(S.total) : '–:––';
  // a jump in progress: a marker where it is heading
  const target = $('ttarget'), going = S.seekTarget != null && S.total > 0 && !S.over;
  target.hidden = !going;
  if (going) {
    const at = Math.min(1, S.seekTarget / S.total);
    target.style.left = `${(at * 100).toFixed(3)}%`;
    target.classList.toggle('flip', at > 0.85);
    target.firstChild.textContent = fmt(S.seekTarget);
  }
  const playing = !(S.paused || S.over);
  if (el.play.dataset.icon !== String(playing)) { el.play.innerHTML = playing ? PAUSE_ICON : PLAY_ICON; el.play.dataset.icon = String(playing); }
  // current turn
  let idx = -1;
  const T = S.turns;
  if (T.length) {
    let lo = 0, hi = T.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (T[mid].tick <= cur) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
  }
  if (idx !== S.currentTurn) {
    el.turns.querySelector('.turn.current')?.classList.remove('current');
    S.currentTurn = idx;
    const row = idx >= 0 && el.turns.querySelector(`.turn[data-i="${idx}"]`);
    if (row) { row.classList.add('current'); if (row.offsetParent) row.scrollIntoView({ block: 'nearest' }); }
    // while the placing is folded away, its one line stands for the turn being shown
    el.turns.querySelector('.placing-toggle')?.classList.toggle('current', idx >= 0 && !!T[idx].placement);
  }
}

function setControls(enabled) {
  for (const b of [el.play, el.restart, el.back, el.fwd, el.prev, el.next, el.camera, el.shot, el.rec, el.recturn, $('recreel'), $('share')]) b.disabled = !enabled;
}
setControls(false);

el.play.onclick = () => { if (S.over) { S.paused = false; seek(0); } else S.paused = !S.paused; if (!S.paused && S.M) saidPlaying(S.game); };
el.restart.onclick = () => seek(0);
el.back.onclick = () => seek(ticksNow() - 10000);
el.fwd.onclick = () => seek((S.seekTarget ?? ticksNow()) + 10000);
el.prev.onclick = () => stepTurn(-1);
el.next.onclick = () => stepTurn(1);
el.speed.onchange = () => { S.speed = +el.speed.value; };
// display settings that live in the engine's memory: set again after a start and after a keyframe restore
function applyView(M) {
  // …and its volume: without this a jump back played at the volume of that earlier moment
  try { M._hwengine_HW_TeamTags(S.teamTags ? 1 : 0); M._hwengine_HW_Camera(S.follow ? 1 : 0, 0); M._hwengine_HW_SetVolume(S.volume); M._hwengine_HW_ChatHistory?.(S.chatAll ? 1 : 0); } catch (e) { /* engine gone */ }
}
// C, as in the game: save the picture. A WebGL canvas can only be read right after it was drawn, so
// the request is picked up by frame() once the engine has drawn the next frame.
function requestScreenshot() {
  if (!S.M || S.booting) return;
  if (S.over) return setStatus('The demo has ended: go back to a moment of the game to take a screenshot.', true);
  S.wantShot = true;
}
function saveScreenshot(M) {
  S.wantShot = false;
  const tick = M._hwengine_HW_GameTicks();
  const base = (S.game ? S.game.name : 'demo').replace(/\.hwd$/i, '').replace(/[^\w.-]+/g, '_');
  const name = `${base}_${fmt(tick).replace(/:/g, '-')}.png`;
  const game = S.game;
  S.canvas.toBlob(async (blob) => {
    if (!blob || !game) return setStatus('Could not make the screenshot.', true);
    try {
      // kept on the server with the game, so everybody who opens the game sees it under Screens
      const shot = await api(`demos/${game.id}/shots?tick=${tick}${S.try ? '&try=1' : ''}`, { method: 'POST', body: blob });
      (game.shots ??= []).push(shot);
      game.shots.sort((a, b) => a.tick - b.tick || a.addedAt - b.addedAt);
      renderShots();
      setStatus(`Screenshot of ${fmt(tick)} saved. See the Media tab.`);
    } catch (e) { setStatus(`Could not save the screenshot: ${e.message}`, true); }
  }, 'image/png');
}
el.shot.onclick = requestScreenshot;

// ---------------------------------------------------------------- video: R starts, R again stops and saves

// What is recorded is what is shown and heard: the canvas as the browser presents it and the engine's
// sound, in real time. Pausing, seeking and speed changes end up in the video as they happen.
const REC = { recorder: null, chunks: [], startedAt: 0, startTick: 0, audio: null, timer: 0, name: '' };

function toggleRecording() { S.recJob = null; if (REC.recorder) stopRecording(); else startRecording(); }

// A recording job: stretches of the game recorded one after another into a single video. The
// recorder is paused while the player jumps from the end of one stretch to the start of the next.
function startJob(segments, label) {
  if (REC.recorder || S.recJob) { S.recJob = null; return stopRecording(); }
  if (!S.M || S.booting) return;
  if (!segments.length) return setStatus('Nothing to record.', true);
  S.recJob = { segments, i: 0, label, seconds: Math.round(segments.reduce((a, x) => a + x.end - x.start, 0) / 1000) };
  S.speed = 1; el.speed.value = '1';
  S.paused = false;
  seek(segments[0].start);
  setStatus(`Going to the start of ${label} to record it…`);
}
// Record the whole current turn: go to its start, play at normal speed, record until the next turn begins.
function recordTurn() {
  if (REC.recorder || S.recJob) return startJob([], '');
  const turn = S.turns[Math.max(0, S.currentTurn)];
  if (!turn) return setStatus('The turns of this game are not known yet: wait for the analysis to finish.', true);
  startJob([{ start: turn.tick, end: turn.endTick ?? S.total }], turn.placement ? 'the placing turn' : `turn #${turn.n}`);
}

// The moments worth a reel: the turns that hurt the most (damage to enemies, a kill counts extra)
// and the one that ended the game, each from a little before its first hit to a little after its last.
function highlightSegments(limit = 7) {
  const events = S.game && S.game.analysis ? S.game.analysis.events : [];
  const hits = events.filter((e) => e[1] === 3 && (e[4] > 0 || e[5]));
  const scored = [];
  for (const turn of S.turns) {
    if (turn.placement) continue;
    const end = turn.endTick ?? S.total, team = turn.hog >> 4;
    let damage = 0, kills = 0;
    for (const v of turn.victims.values()) { if ((v.hog >> 4) === team) continue; damage += v.damage; if (v.killed) kills++; }
    const mine = hits.filter((e) => e[0] >= turn.tick && e[0] < end);
    if (!mine.length || damage + kills === 0) continue;
    scored.push({ score: damage + 60 * kills, kills, start: Math.max(turn.tick, mine[0][0] - 10000), end: Math.min(end, mine[mine.length - 1][0] + 4000) });
  }
  const lastKill = [...scored].reverse().find((x) => x.kills);
  const picked = new Set([...scored].sort((a, b) => b.score - a.score).slice(0, limit));
  if (lastKill) picked.add(lastKill);
  return [...picked].sort((a, b) => a.start - b.start).map(({ start, end }) => ({ start, end })).filter((x) => x.end > x.start);
}
function recordHighlights() {
  if (REC.recorder || S.recJob) return startJob([], '');
  if (!S.turns.length) return setStatus('The turns of this game are not known yet: wait for the analysis to finish.', true);
  const segments = highlightSegments();
  if (!segments.length) return setStatus('This game has no turn that hurt anyone: nothing for a highlights reel.', true);
  startJob(segments, `the highlights (${segments.length} moments, about ${fmt(segments.reduce((a, x) => a + x.end - x.start, 0))})`);
}

// called every frame: starts the recorder at the first stretch, pauses it between stretches, stops it after the last
function turnRecording(M) {
  const job = S.recJob;
  if (!job) return;
  const tick = M._hwengine_HW_GameTicks(), seg = job.segments[job.i];
  const arrived = S.seekTarget == null && !S.booting;
  if (!REC.recorder) {
    if (!arrived) return;
    if (S.over) { S.recJob = null; return; }
    startRecording();
    if (!REC.recorder) { S.recJob = null; return; }
    REC.seconds = job.seconds;
    setStatus(`Recording ${job.label}. It stops by itself; R stops it now.`);
  } else if (REC.recorder.state === 'paused') {
    if (arrived) { try { REC.recorder.resume(); } catch (e) { console.error(e); } }
  } else if (tick >= seg.end || S.over) {
    if (job.i + 1 >= job.segments.length || S.over) {
      S.recJob = null;
      S.paused = true;
      stopRecording();
    } else {
      try { REC.recorder.pause(); } catch (e) { console.error(e); }
      job.i++;
      seek(job.segments[job.i].start);
    }
  }
}

function startRecording() {
  if (!S.M || S.booting || !S.canvas) return;
  if (!window.MediaRecorder || !S.canvas.captureStream) return setStatus('This browser cannot record video.', true);
  if (S.over) return setStatus('The demo has ended: go back to a moment of the game to record.', true);
  try {
    const stream = S.canvas.captureStream(60);
    // the engine's mixer output, taken beside the speakers
    const sdl = S.M.SDL2;
    if (sdl && sdl.audioContext && sdl.audio && sdl.audio.scriptProcessorNode) {
      REC.audio = { node: sdl.audio.scriptProcessorNode, dest: sdl.audioContext.createMediaStreamDestination() };
      REC.audio.node.connect(REC.audio.dest);
      for (const t of REC.audio.dest.stream.getAudioTracks()) stream.addTrack(t);
    }
    const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
    REC.chunks = []; REC.startedAt = Date.now(); REC.startTick = ticksNow(); REC.game = S.game; REC.seconds = null; REC.isTry = !!S.try;
    REC.name = (S.game ? S.game.name : 'demo').replace(/\.hwd$/i, '').replace(/[^\w.-]+/g, '_');
    rec.ondataavailable = (e) => { if (e.data && e.data.size) REC.chunks.push(e.data); };
    rec.onstop = () => saveRecording(type || 'video/webm');
    rec.onerror = (e) => { setStatus(`Recording failed: ${e.error?.message || 'unknown error'}`, true); stopRecording(); };
    rec.start(1000);
    REC.recorder = rec;
    el.rec.classList.add('on');
    const tickLabel = () => { el.rec.textContent = `■ ${fmt(Date.now() - REC.startedAt)}`; };
    tickLabel(); REC.timer = setInterval(tickLabel, 500);
    setStatus('Recording. Press R again to stop and save the video.');
  } catch (e) {
    console.error(e);
    stopRecording();
    setStatus(`Could not start recording: ${e.message || e}`, true);
  }
}

function stopRecording() {
  const rec = REC.recorder;
  clearInterval(REC.timer);
  el.rec.classList.remove('on'); el.rec.innerHTML = '<i class="recdot"></i>';
  if (REC.audio) { try { REC.audio.node.disconnect(REC.audio.dest); } catch (e) { /* already gone */ } REC.audio = null; }
  REC.recorder = null;
  if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch (e) { console.error(e); } }
}

function saveRecording(type) {
  const blob = new Blob(REC.chunks, { type });
  REC.chunks = [];
  if (!blob.size) return setStatus('Nothing was recorded.', true);
  const game = REC.game, tick = REC.startTick, seconds = REC.seconds ?? Math.round((Date.now() - REC.startedAt) / 1000);
  const mb = (blob.size / 1048576).toFixed(1);
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${REC.name}_${fmt(tick).replace(/:/g, '-')}.webm`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return a.download;
  };
  if (!game) return setStatus(`Video saved to your downloads: ${download()} (${mb} MB)`);
  // kept on the server with the game, like the screenshots; if that fails the file is not lost
  setStatus(`Saving the video (${mb} MB)…`);
  api(`demos/${game.id}/videos?tick=${tick}&seconds=${seconds}${REC.isTry ? '&try=1' : ''}`, { method: 'POST', body: blob }).then((video) => {
    (game.videos ??= []).push(video);
    game.videos.sort((a, b) => a.tick - b.tick || a.addedAt - b.addedAt);
    renderShots();
    setStatus(`Video of ${fmt(tick)} saved (${mb} MB). See the Media tab.`);
  }, (e) => setStatus(`Could not store the video (${e.message}); it went to your downloads instead: ${download()}`, true));
}
el.rec.onclick = toggleRecording;
el.recturn.onclick = recordTurn;
$('recreel').onclick = recordHighlights;
// a recording still running when the page goes away would be lost without a word
addEventListener('beforeunload', (e) => { if (REC.recorder) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- screenshots of the open game

const shotUrl = (game, shot) => `api/demos/${game.id}/shots/${shot.file}`;
const shotName = (game, shot) => `${game.name.replace(/\.hwd$/i, '').replace(/[^\w.-]+/g, '_')}_${fmt(shot.tick).replace(/:/g, '-')}.png`;

const videoUrl = (game, v) => `api/demos/${game.id}/videos/${v.file}`;

async function loadShots(game) {
  try { [game.shots, game.videos] = await Promise.all([api(`demos/${game.id}/shots`), api(`demos/${game.id}/videos`)]); }
  catch (e) { console.error(e); game.shots ??= []; game.videos ??= []; }
  renderShots();
}
// the media of every game, for the Media tab
async function loadAllMedia() {
  try {
    for (const m of await api('media')) { const g = S.games.find((x) => x.id === m.demo); if (g) { g.shots = m.shots; g.videos = m.videos; } }
  } catch (e) { console.error(e); }
  renderShots();
}

// The Media tab: screenshots and videos grouped by game, the open game first, then newest games first.
const mediaOpen = new Set(), mediaClosed = new Set();   // games whose media was unfolded, and the open game when folded
function renderShots() {
  const count = (g) => (g.shots ? g.shots.length : 0) + (g.videos ? g.videos.length : 0);
  const groups = S.games.filter((g) => count(g) > 0 && g !== S.game).sort((a, b) => b.date - a.date);
  if (S.game) groups.unshift(S.game);
  const total = groups.reduce((a, g) => a + count(g), 0);
  el.shotcount.textContent = total ? `(${total})` : '';
  let html = '';
  for (const game of groups) {
    const shots = game.shots || [], videos = game.videos || [], current = game === S.game;
    // a game's media is folded away until its heading is clicked; the open game's is shown
    const open = mediaOpen.has(game.id) || (current && !mediaClosed.has(game.id));
    html += `<section class="mediagame${current ? ' current' : ''}${open ? ' open' : ''}"><button class="mediagamehead" data-game="${esc(game.id)}" aria-expanded="${open}" title="Show or hide the screenshots and videos of this game">`
      + `<b>${esc(dateFmt.format(new Date(game.date)))}</b> ${mapChips(game)}${game.table && game.table.season ? `<span class="dim">Season ${game.table.season} · game ${game.table.numberInSeason}</span>` : ''}`
      + `<span class="dim n">${current ? 'open · ' : ''}${count(game)}</span></button>`;
    if (!open) { html += '</section>'; continue; }
    if (!count(game)) html += '<p class="dim pad">No screenshots or videos of this game yet. While watching, press C (or 📷) for a screenshot and R (or ⏺) to record a video.</p>';
    const tiles = videos.map((v, i) =>
      `<button class="shot video" data-g="${esc(game.id)}" data-v="${i}" title="Play"><video preload="metadata" muted src="${esc(videoUrl(game, v))}#t=0.5"></video><i>▶</i>${v.try ? '<b class="trytag" title="A turn played by a viewer, not as in the game">🎮 try</b>' : ''}<span>${fmt(v.tick)} · ${fmt(v.seconds * 1000)} long</span></button>`)
      .concat(shots.map((s, i) =>
        `<button class="shot" data-g="${esc(game.id)}" data-i="${i}" title="Open"><img loading="lazy" src="${esc(shotUrl(game, s))}" alt="Screenshot at ${fmt(s.tick)}">${s.try ? '<b class="trytag" title="A turn played by a viewer, not as in the game">🎮 try</b>' : ''}<span>${fmt(s.tick)}</span></button>`));
    if (tiles.length) html += `<div class="shotgrid">${tiles.join('')}</div>`;
    if (!current) html += `<p class="pad"><button data-open="${esc(game.id)}">Open this game</button></p>`;
    html += '</section>';
  }
  el.shots.innerHTML = html || '<p class="dim pad">No screenshots or videos yet. Open a game and press C (or 📷) for a screenshot, R (or ⏺) to record a video.</p>';
}

let shown = null;   // what is open in the lightbox: { game, item }
let shownFrom = null;   // the address before it was opened, put back when it closes
function openShot(game, i, isVideo = false) {
  const item = game && (isVideo ? game.videos : game.shots)?.[i];
  if (!item) return;
  shown = { game, item };
  const img = $('lightbox-img'), video = $('lightbox-video');
  const url = isVideo ? videoUrl(game, item) : shotUrl(game, item);
  img.hidden = isVideo; video.hidden = !isVideo;
  if (isVideo) { S.paused = true; video.src = url; video.play().catch(() => {}); } else img.src = url;
  $('lightbox-info').textContent = `${item.try ? '🎮 A try: the turn played by a viewer, not as in the game · ' : ''}${game !== S.game ? dateFmt.format(new Date(game.date)) + ' · ' : ''}${fmt(item.tick)}${isVideo ? ` · ${fmt(item.seconds * 1000)} long` : ''}${item.addedAt ? ' · taken ' + dateFmt.format(new Date(item.addedAt)) : ''}`;
  // its own page: a link to paste into a chat, which previews it (server: sharePage). The address
  // bar shows it while it is open, so it can be copied from there too; closing puts the game's back.
  // (next to demo.html: the page's relative addresses stay as they are)
  const share = new URL(`${isVideo ? 'v' : 'p'}-${game.id.slice(0, 16)}-${(isVideo ? /^\d{10}-\d{5}-([0-9a-z]+)/ : /^\d{10}-([0-9a-z]+)/).exec(item.file)[1]}`, location.href).href;
  $('lightbox-share').hidden = false; $('lightbox-share').dataset.url = share;
  $('lightbox-share').textContent = 'Copy link';
  if (!shownFrom) shownFrom = location.pathname + location.search + location.hash;
  try { history.replaceState(null, '', share); } catch (e) { /* not allowed here */ }
  const dl = $('lightbox-dl'); dl.href = url; dl.download = isVideo ? shotName(game, item).replace(/\.png$/, '.webm') : shotName(game, item);
  $('lightbox-go').textContent = game === S.game ? 'Go to this moment' : 'Open the game at this moment';
  $('lightbox-del').hidden = !(item.mine || isAdmin());
  el.lightbox.hidden = false;
}
function closeShot() {
  el.lightbox.hidden = true; shown = null;
  if (shownFrom) { try { history.replaceState(null, '', shownFrom); } catch (e) { /* not allowed here */ } shownFrom = null; }
  $('lightbox-img').removeAttribute('src');
  const video = $('lightbox-video'); video.pause(); video.removeAttribute('src'); video.load();
}
el.shots.addEventListener('click', (e) => {
  const b = e.target.closest('.shot');
  if (b) return openShot(S.games.find((g) => g.id === b.dataset.g), +(b.dataset.v ?? b.dataset.i), b.dataset.v != null);
  const opener = e.target.closest('[data-open]');
  const other = opener && S.games.find((g) => g.id === opener.dataset.open);
  if (other) return openGame(other).then(() => showTab('shots'));
  const head = e.target.closest('[data-game]');
  if (!head) return;
  const id = head.dataset.game, open = head.getAttribute('aria-expanded') === 'true';
  if (open) { mediaOpen.delete(id); mediaClosed.add(id); } else { mediaOpen.add(id); mediaClosed.delete(id); }
  renderShots();
});
$('lightbox-close').onclick = closeShot;
$('lightbox-share').onclick = async (e) => {
  const b = e.currentTarget, link = b.dataset.url;
  try { await navigator.clipboard.writeText(link); b.textContent = 'Link copied ✓'; }
  catch { prompt('The link to this recording:', link); }   // no clipboard here (an address that is not https)
};
// delete what is open: one's own screenshot or video, or any for the owner
$('lightbox-del').onclick = async () => {
  if (!shown) return;
  const { game, item } = shown, isVideo = item.seconds != null;
  if (!confirm(`Delete this ${isVideo ? 'video' : 'screenshot'} for everyone?`)) return;
  const headers = isAdmin() ? { 'X-Admin-Token': adminToken() } : {};
  try {
    await api(`demos/${game.id}/${isVideo ? 'videos' : 'shots'}/${item.file}`, { method: 'DELETE', headers });
    if (isVideo) game.videos = game.videos.filter((x) => x !== item); else game.shots = game.shots.filter((x) => x !== item);
    closeShot(); renderShots();
    setStatus(`${isVideo ? 'Video' : 'Screenshot'} deleted.`);
  } catch (e) { setStatus(`Could not delete it: ${e.message}`, true); }
};
$('lightbox-go').onclick = () => {
  if (!shown) return;
  const { game, item } = shown;
  closeShot();
  if (game === S.game) { S.paused = true; seek(item.tick); }
  else openGame(game).then(() => { if (S.game === game && S.M) { S.paused = true; seek(item.tick); } });
};
el.lightbox.addEventListener('click', (e) => { if (e.target === el.lightbox) closeShot(); });

// H, as in the game: the engine's automatic camera on or off
// T, as in the game: all the chat lines of the game so far, or only the recent ones
function toggleChat() {
  S.chatAll = !S.chatAll;
  try { S.M?._hwengine_HW_ChatHistory?.(S.chatAll ? 1 : 0); } catch (e) { /* engine gone */ }
}
function toggleCamera() {
  S.follow = !S.follow;
  try { if (S.M) S.follow = !!S.M._hwengine_HW_Camera(S.follow ? 1 : 0, 1); } catch (e) { /* engine gone */ }
  el.camera.textContent = S.follow ? 'cam: follow' : 'cam: free';
  el.camera.classList.toggle('on', !S.follow);
}
el.camera.onclick = toggleCamera;
el.teamtags.checked = S.teamTags;
el.teamtags.onchange = () => {
  S.teamTags = el.teamtags.checked; localStorage.setItem('hw-teamtags', S.teamTags ? '1' : '0');
  if (S.M) applyView(S.M);
};
el.volume.value = S.volume; el.music.checked = S.music;
el.volume.oninput = () => {
  S.volume = +el.volume.value; localStorage.setItem('hw-volume', S.volume);
  try { S.M?._hwengine_HW_SetVolume(S.volume); } catch (e) { /* engine gone */ }
};
el.music.onchange = async () => {
  S.music = el.music.checked; localStorage.setItem('hw-music', S.music ? '1' : '0');
  if (!S.demo) return;
  // music is chosen when the engine starts: restart it at the current position
  const at = S.seekTarget ?? ticksNow();
  try { await ensurePacks(); boot(at); } catch (e) { setStatus(String(e.message || e), true); }
};

const loadingPack = {};
async function ensurePacks() {
  const extra = overlayPack(S.protocol);
  const need = ['hwdata', ...(extra ? [extra] : []), 'hwsounds'].concat(S.music ? ['hwmusic'] : []);
  for (const name of need) {
    if (S.packs[name]) continue;
    overlay(name === 'hwdata' ? 'Loading game data…' : name === extra ? `Loading the ${releaseName(S.protocol)} game data…` : name === 'hwsounds' ? 'Loading sounds…' : 'Loading music…');
    // one download however many callers wait for it
    loadingPack[name] ??= hwLoadData('demo/', name).finally(() => { delete loadingPack[name]; });
    S.packs[name] = await loadingPack[name];
  }
}

// ---------------------------------------------------------------- camera: drag to pan, wheel to zoom

{
  let drag = null, fx = 0, fy = 0;
  // two fingers on the picture zoom it: each time they come a step closer or further apart
  const fingers = new Map();
  let pinch = 0;
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const live = () => S.M && !S.booting && S.M._hwengine_HW_GameState() >= HW_STATE.game;
  // while a turn is tried the mouse is the game's, as in the game: it moves the cursor, the right
  // button opens the weapon menu, a click (not a drag) picks from it or sets the weapon's target
  let press = null;
  const tryMouse = (e) => {
    if (!S.try || S.try.over || !S.canvas) return;
    const r = S.canvas.getBoundingClientRect(), cw = S.canvas.width, ch = S.canvas.height;
    if (!r.width || !r.height || !cw || !ch) return;
    // the picture keeps its shape inside the element, with bars at the sides or above and below
    const k = Math.min(r.width / cw, r.height / ch), pw = cw * k, ph = ch * k;
    const left = r.left + (r.width - pw) / 2, top = r.top + (r.height - ph) / 2;
    const x = Math.round((e.clientX - left) / pw * 10000), y = Math.round((e.clientY - top) / ph * 10000);
    try { S.M._hwengine_HW_Mouse(Math.max(0, Math.min(10000, x)), Math.max(0, Math.min(10000, y))); } catch (err) { /* engine gone */ }
  };
  el.stage.addEventListener('contextmenu', (e) => { if (S.try) e.preventDefault(); });
  el.stage.addEventListener('pointerdown', (e) => {
    if (S.try && !S.try.over && e.pointerType === 'mouse') {
      tryMouse(e);
      if (e.button === 2) { e.preventDefault(); tryCommand('ammomenu'); return; }
      if (e.button === 0) press = { x: e.clientX, y: e.clientY };
    }
    if (e.button !== 0 || !S.M) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { pinch = spread(); try { el.stage.setPointerCapture(e.pointerId); } catch (err) { /* pointer gone */ } return; }
    if (fingers.size > 2) return;
    drag = { x: e.clientX, y: e.clientY }; fx = fy = 0;
    try { el.stage.setPointerCapture(e.pointerId); } catch (err) { /* pointer gone */ }
    el.stage.classList.add('dragging');
  });
  el.stage.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') tryMouse(e);
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size >= 2) {
      if (fingers.size > 2 || !live() || !pinch) return;
      const d = spread();
      if (d > pinch * 1.12 || d < pinch / 1.12) {
        try { S.M._hwengine_HW_Zoom(d > pinch ? 1 : -1); } catch (err) { /* engine gone */ }
        pinch = d;
      }
      drag = null;   // the finger that stays down does not jump the camera
      return;
    }
    if (!drag || !live()) return;
    const k = W / (S.canvas ? S.canvas.clientWidth : W);
    fx += (e.clientX - drag.x) * k; fy += (e.clientY - drag.y) * k;
    drag = { x: e.clientX, y: e.clientY };
    const dx = Math.trunc(fx), dy = Math.trunc(fy);
    fx -= dx; fy -= dy;
    if (dx || dy) try { S.M._hwengine_HW_Pan(dx, dy); } catch (err) { /* engine gone */ }
  });
  const end = () => { drag = null; el.stage.classList.remove('dragging'); };
  el.stage.addEventListener('pointerup', (e) => {
    fingers.delete(e.pointerId); end();
    if (press && S.try && !S.try.over && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6) { tryMouse(e); tryCommand('put'); }
    press = null;
  });
  el.stage.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); end(); });
  el.stage.addEventListener('wheel', (e) => {
    if (!live()) return;
    // the game partly scrolled out of view: the wheel scrolls the page, back to it or on to the
    // statistics below; a pinch (which comes as a wheel with Ctrl) zooms all the same
    const r = el.stage.getBoundingClientRect(), box = $('left').getBoundingClientRect();
    if (!e.ctrlKey && (r.top < box.top - 1 || r.bottom > box.bottom + 1)) return;
    e.preventDefault();
    try { S.M._hwengine_HW_Zoom(e.deltaY > 0 ? -1 : 1); } catch (err) { /* engine gone */ }
  }, { passive: false });
  el.stage.addEventListener('dblclick', () => { if (live()) try { S.M._hwengine_HW_Zoom(0); } catch (err) { /* engine gone */ } });
}
// The game picture as large as fits with its timeline and buttons under it in the window, so those
// are always in view and the page needs no scrolling to play (the statistics below still scroll).
function fitStage() {
  const left = $('left'), tl = $('timeline'), tr = $('transport');
  const pad = parseFloat(getComputedStyle(left).paddingTop) || 0;
  const under = tl.offsetHeight + tr.offsetHeight + (tr.getBoundingClientRect().top - tl.getBoundingClientRect().bottom) + (tl.getBoundingClientRect().top - el.stage.getBoundingClientRect().bottom);
  const room = left.clientHeight - 2 * pad - under - 4;
  el.stage.style.maxHeight = Math.max(220, Math.floor(room)) + 'px';
}
new ResizeObserver(fitStage).observe($('left'));
new ResizeObserver(fitStage).observe($('transport'));
new ResizeObserver(fitStage).observe($('timeline'));   // the health graph comes in once the game is worked out
new ResizeObserver(fitStage).observe($('trybar'));     // the bar of a turn being tried
new ResizeObserver(fitStage).observe($('tryend'));     // and the one when it is over
addEventListener('resize', fitStage);
el.seek.addEventListener('input', () => { S.dragging = true; el.time.textContent = `${fmt(+el.seek.value)} / ${fmt(S.total)}`; });
el.seek.addEventListener('change', () => { S.dragging = false; seek(+el.seek.value); });

function stepTurn(dir) {
  if (!S.turns.length) return;
  const cur = ticksNow();
  let i = S.currentTurn;
  if (dir < 0) { if (i >= 0 && cur - S.turns[i].tick < 3000) i--; }   // like a music player: first press restarts the turn
  else i++;
  i = Math.max(0, Math.min(S.turns.length - 1, i));
  seek(S.turns[i].tick);
}

document.addEventListener('keydown', (e) => {
  if (!el.lightbox.hidden) { if (e.key === 'Escape') closeShot(); return; }
  if (S.try && tryKey(e, true)) return;
  if (!$('seasons').hidden) { if (e.key === 'Escape') showSeasons(false); return; }
  if (!S.demo || e.target.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
  // a slider or checkbox that was just used keeps the focus: give the keys back to the player
  if (e.target.tagName === 'INPUT') { if (e.target.type !== 'range' && e.target.type !== 'checkbox') return; e.target.blur(); }
  switch (e.key) {
    case 'h': case 'H': toggleCamera(); break;
    case 't': case 'T': toggleChat(); break;
    case 'c': case 'C': requestScreenshot(); break;
    case 'f': case 'F': togglePerf(); break;
    case 'r': case 'R': toggleRecording(); break;
    case 'p': case 'P': takeOver(); break;
    case ' ': el.play.click(); break;
    case 'ArrowLeft': el.back.click(); break;
    case 'ArrowRight': el.fwd.click(); break;
    case '[': el.prev.click(); break;
    case ']': el.next.click(); break;
    default: return;
  }
  e.preventDefault();
});

// ---------------------------------------------------------------- trying a turn oneself
// The viewer takes over the current turn and plays the rest of it (1.0.0 games only). The game is
// saved first (a keyframe), the engine makes the turn's team local (HW_TakeOver) and runs on the
// commands the keys give (HW_Command). When the turn ends the game stops; the saved copy is put back,
// to try again or to watch the turn as it was played. Nothing of the try is left in the game.
const TRY_KEYS = {
  ArrowLeft: ['+left', '-left'], ArrowRight: ['+right', '-right'], ArrowUp: ['+up', '-up'], ArrowDown: ['+down', '-down'],
  ' ': ['+attack', '-attack'], Shift: ['+precise', '-precise'],
  Enter: ['ljump'], Backspace: ['hjump'], Tab: ['switch'],
  1: ['timer 1'], 2: ['timer 2'], 3: ['timer 3'], 4: ['timer 4'], 5: ['timer 5'],
};
for (let i = 1; i <= 10; i++) TRY_KEYS['F' + i] = ['slot ' + String.fromCharCode(48 + i)];   // F1–F10: the weapon slots, as in the game ('1' is the first)
function canTry() {
  return S.M && S.protocol === 59 && !S.try && !S.over && S.seekTarget == null && !S.booting
    && S.M._hwengine_HW_GameState() === HW_STATE.game;
}
function takeOver() {
  if (!canTry()) {
    if (S.M && !S.try) setStatus(S.protocol !== 59 ? 'Playing a turn yourself works in Hedgewars 1.0.0 games only.'
      : S.over ? 'The game is over: there is no turn to play.' : 'Not now: wait until the game is playing (not seeking or starting).');
    return false;
  }
  const M = S.M, tick = M._hwengine_HW_GameTicks();
  const frame = S.kf.capture(tick);
  if (!M._hwengine_HW_TakeOver()) { setStatus('There is no hog to play just now (between turns): try again in a moment.'); return false; }
  S.try = { frame, tick, over: false, held: new Set(), weapons: '', hog: S.hogNow };
  S.paused = false;
  if (REC.recorder) REC.isTry = true;   // a recording that shows a try is marked as one
  tryWho();
  $('tryend').hidden = true; $('trybar').hidden = false;
  tryWeapons();
  setStatus('');
  return true;
}
// whose hog is played, from the engine's own word (it changes with Tab, and in the placing of hogs)
function tryWho() {
  let id = S.hogNow;
  if (id == null || id < 0) { const turn = [...S.turns].reverse().find((t) => !t.placement && t.tick <= S.try.tick); id = turn ? turn.hog : -1; }
  const who = S.info && hogById(S.info, id);
  $('trywho').innerHTML = `🎮 <b>You play ${who ? `${esc(who.team.owner || who.team.name)}'s ${esc(who.hog.name)}` : 'this turn'}</b> <span class="dim">— until the turn ends; then it goes back to ${fmt(S.try.tick)}</span>`;
}
// the weapons the hog has, as buttons; the one in hand marked
function tryWeapons() {
  if (!S.try || !S.M) return;
  const list = [];
  for (let a = 1; a < AMMO.length; a++) {
    let n; try { n = S.M._hwengine_HW_AmmoCount(a); } catch (e) { return; }
    if (n === 0 || n === -1) continue;
    const on = n >= 1000, count = on ? n - 1000 : n;
    list.push(`<button data-ammo="${a}" class="${on ? 'on' : ''}"${count === -2 ? ' disabled title="Not usable yet in this game"' : ''}>${esc(AMMO[a])}${count > 1 && count < 100 ? ` ×${count}` : ''}</button>`);
  }
  const html = list.join('') || '<span class="dim">No weapons</span>';
  if (html !== S.try.weapons) { $('tryweapons').innerHTML = html; S.try.weapons = html; }
}
setInterval(() => { if (S.try && !S.try.over) tryWeapons(); }, 300);
$('tryweapons').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ammo]');
  if (!b || !S.try) return;
  tryCommand('setweap ' + String.fromCharCode(+b.dataset.ammo));
  b.blur(); tryWeapons();
});
function tryCommand(cmd) {
  try { return S.M.ccall('hwengine_HW_Command', 'number', ['string'], [cmd]); } catch (e) { console.error(e); return 0; }
}
// a key while trying: true when it was the try's
function tryKey(e, down) {
  if (e.key === 'Escape') { if (down) endTry(false); e.preventDefault(); return true; }
  if (S.try.over) {   // the end panel: Enter tries again; nothing else plays on
    if (down && e.key === 'Enter') endTry(true);
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === '[' || e.key === ']') { e.preventDefault(); return true; }
    return false;
  }
  const k = TRY_KEYS[e.key];
  if (!k) return false;
  e.preventDefault();
  if (!k[1]) { if (down && !e.repeat) tryCommand(k[0]); return true; }   // one command a press: Tab, jumps, timer, slots
  // held keys: one command when it goes down, its end when it comes up
  if (down) { if (e.repeat || S.try.held.has(e.key)) return true; S.try.held.add(e.key); tryCommand(k[0]); }
  else if (S.try.held.delete(e.key)) tryCommand(k[1]);
  return true;
}
document.addEventListener('keyup', (e) => { if (S.try) tryKey(e, false); });
function tryEnded() {
  $('trybar').hidden = true; $('tryend').hidden = false;
  // a recording of the try ends with it
  if (REC.recorder && REC.isTry) stopRecording();
}
$('tryagain').onclick = () => endTry(true);
$('tryreturn').onclick = () => endTry(false);
// back to the moment the turn was taken over; again: take it over once more
function endTry(again) {
  const t = S.try;
  if (!t) return;
  S.try = null;
  S.hogNow = t.hog;   // the engine's memory goes back, and with it whose turn it is
  $('trybar').hidden = true; $('tryend').hidden = true;
  if (REC.recorder && REC.isTry && !again) stopRecording();
  try {
    S.kf.restore(t.frame);
    S.M._hwengine_HW_Restored();
    applyView(S.M);
  } catch (e) { console.error(e); return boot(t.tick); }
  S.acc = 0; S.over = false;
  if (again) takeOver(); else { S.paused = true; setStatus(''); }
}
el.takeover = $('takeover');
el.takeover.onclick = () => { if (S.try) endTry(false); else takeOver(); el.takeover.blur(); };
self.__try = { takeOver, endTry, tryCommand, canTry, state: () => S.try && { tick: S.try.tick, over: S.try.over },   // for testing
  ticks: () => S.M._hwengine_HW_GameTicks(), seek: (t) => seek(t), seeking: () => S.seekTarget != null, pause: () => { S.paused = true; },
  health: () => { const out = []; for (let id = 0; id < 128; id++) { const h = S.M._hwengine_HW_HogHealth(id); if (h >= 0) out.push(id + ':' + h); } return out.join(' '); } };

// ---------------------------------------------------------------- library of stored games

function showTab(name) {
  for (const [key, tab, panel] of [['games', el.tabGames, el.games], ['turns', el.tabTurns, el.turns], ['shots', el.tabShots, el.shots]]) {
    tab.classList.toggle('active', key === name);
    panel.hidden = key !== name;
  }
  el.gamefilter.hidden = name !== 'games';
}
// The panel of games, turns and media closes down to its tabs, leaving the room to the game (on a
// phone it is under the game, on a wide screen at its right). A tab opens it again.
function setPanel(open) {
  document.querySelector('main').classList.toggle('panel-closed', !open);
  try { localStorage.setItem('hw-panel', open ? 'open' : 'closed'); } catch (e) { /* no storage */ }
}
const panelOpen = () => !document.querySelector('main').classList.contains('panel-closed');
if (localStorage.getItem('hw-panel') === 'closed') setPanel(false);
$('panel-toggle').onclick = () => setPanel(!panelOpen());
el.tabGames.onclick = () => { showTab('games'); setPanel(true); };
el.tabTurns.onclick = () => { showTab('turns'); setPanel(true); };
el.tabShots.onclick = () => { showTab('shots'); setPanel(true); };
// the filters of the list of games are folded away until asked for
$('filter-toggle').onclick = (e) => { e.currentTarget.setAttribute('aria-expanded', String(el.gamefilter.classList.toggle('open'))); };

el.file.addEventListener('change', () => { addFiles([...el.file.files]); el.file.value = ''; });
document.addEventListener('dragover', (e) => { e.preventDefault(); el.stage.classList.add('dragover'); });
document.addEventListener('dragleave', () => el.stage.classList.remove('dragover'));
document.addEventListener('drop', (e) => {
  e.preventDefault(); el.stage.classList.remove('dragover');
  addFiles([...e.dataTransfer.files]);
});

// The library lives on the server (server/index.mjs). A demo's id is the sha256 of its file, so a
// demo somebody already added is neither stored nor analyzed again.
const visitor = (() => {
  let v = localStorage.getItem('hw-visitor');
  if (!/^[0-9a-z]{6}$/.test(v || '')) { v = Math.random().toString(36).slice(2, 8).padEnd(6, '0'); localStorage.setItem('hw-visitor', v); }
  return v;
})();

// This browser's own secret: sent with media it makes and asks about, so the server can tell which
// screenshots and videos are its own (and lets it delete those). Never shown to anyone else.
const mediaKey = (() => {
  let k = localStorage.getItem('hw-media-key');
  if (!/^[0-9a-z]{16,64}$/.test(k || '')) {
    k = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => (b % 36).toString(36)).join('');
    localStorage.setItem('hw-media-key', k);
  }
  return k;
})();

async function api(path, options) {
  if (/(^media$|\/shots|\/videos)/.test(path)) options = { ...options, headers: { ...(options && options.headers), 'X-Media-Key': mediaKey } };
  const res = await fetch('api/' + path, options);
  let body = null;
  try { body = await res.json(); } catch (e) { /* no body */ }
  if (!res.ok && res.status !== 409) throw new Error((body && body.error) || `server answered ${res.status}`);
  return body;
}

function mergeGame(meta) {
  const game = S.games.find((g) => g.id === meta.id);
  if (game) return Object.assign(game, meta);
  const fresh = { ...meta, bytes: null, analysis: null };
  S.games.push(fresh);
  return fresh;
}

async function uploadDemo(bytes, name, date) {
  const q = new URLSearchParams({ name, date: String(date), visitor });
  if (isAdmin()) q.set('quiet', '1');
  const r = await api('demos?' + q, { method: 'POST', body: bytes });
  if (r.rejected) return { game: null, created: false, rejected: true };   // dropped before as too short
  const game = mergeGame(r.demo);
  game.bytes ??= bytes;
  return { game, created: r.created, duplicate: !!r.duplicate };
}

async function loadBytes(game) {
  if (!game.bytes) {
    const res = await fetch(`api/demos/${game.id}/file`);
    if (!res.ok) throw new Error('could not load the demo file');
    game.bytes = new Uint8Array(await res.arrayBuffer());
  }
  return game.bytes;
}

async function addFiles(files) {
  let first = null, bad = 0, known = 0, same = 0, failed = '', short = 0, added = 0;
  for (const file of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let info = null;
      try { info = parseDemo(bytes); } catch (e) { /* not a demo */ }
      if (!info || !info.teams.length) { bad++; continue; }
      const { game, created, rejected, duplicate } = await uploadDemo(bytes, file.name, dateFromName(file.name, file.lastModified));
      if (rejected) { short++; continue; }
      if (duplicate) same++;
      else if (!created) known++;
      else added++;
      first ??= game;
      renderGames();
    } catch (e) { console.error(e); failed = String(e.message || e); break; }
  }
  renderGames();
  pump();
  const notes = [];
  if (short) notes.push(`${short} demo${short > 1 ? 's are' : ' is'} not kept: under 5 minutes with no winner.`);
  if (known) notes.push(`${known} demo${known > 1 ? 's were' : ' was'} already in the library.`);
  if (same) notes.push(`${same} demo${same > 1 ? 's were' : ' was'} another player's recording of a game already in the library, and ${same > 1 ? 'were' : 'was'} not added again.`);
  if (bad) notes.push(`${bad} file${bad > 1 ? 's were' : ' was'} not a Hedgewars demo and ${bad > 1 ? 'were' : 'was'} skipped.`);
  if (failed) notes.push(`Upload stopped: ${failed}`);
  if (first && (files.length === 1 || !S.game)) await openGame(first);
  if (notes.length) setStatus(notes.join(' '), !!(bad || failed));
  // one game uploaded: its link, ready for the chat or the games table
  if (first && files.length === 1 && !bad && !failed) {
    el.status.classList.remove('err');
    el.status.innerHTML = `${esc(added ? 'Uploaded.' : notes.join(' '))} ${copyLinkButton(first)} <span class="dim small">${esc(gameLink(first))}</span>`;
  }
}

// No game is open any more (the open one was deleted): the player empties and the list of games
// is shown again, as when the page is opened.
function closeGame() {
  S.opening = null;
  teardown();
  S.game = null; S.demo = null; S.info = null;
  S.turns = []; S.stats = null; S.total = 0; S.currentTurn = -1; S.paused = false;
  el.seek.disabled = true; el.marks.innerHTML = ''; $('tgraph').hidden = true;
  el.turncount.textContent = ''; el.stats.innerHTML = ''; el.gameinfo.innerHTML = '';
  el.turns.innerHTML = '<p class="dim pad">Pick a game to see its turns.</p>';
  el.drop.style.display = '';
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* not allowed here */ }
  showTab('games');
}

// "Demo playing" is said when somebody starts a game themselves: by picking it, or by pressing play.
// A game the page opens on its own (the link in the address, so every reload too) says nothing.
function saidPlaying(game) {
  if (!game || S.reported.has(game.id)) return;
  S.reported.add(game.id);
  report({ type: 'playing', demo: game.id, ...machine() });
}

// older releases record no owner for the recording player's own teams: the server fills it in from
// other games of that player (server/index.mjs fillOwners)
function withOwners(info, game) {
  info.teams.forEach((t, i) => { const o = game.teams && game.teams[i] && game.teams[i].owner; if (!t.owner && o) t.owner = o; });
  return info;
}

async function openGame(game, { byPage = false } = {}) {
  try {
    S.opening = game;
    const bytes = await loadBytes(game);
    if (S.opening !== game) return;
    const info = withOwners(parseDemo(bytes), game);
    el.drop.style.display = 'none';
    setStatus('');
    S.game = game; S.demo = bytes; S.info = info;
    noteGameInAddress(game);
    S.turns = []; S.stats = null; S.total = 0; S.currentTurn = -1; S.paused = false;
    el.seek.disabled = true; el.marks.innerHTML = ''; $('tgraph').hidden = true;
    el.turncount.textContent = ''; el.stats.innerHTML = '';
    renderGameInfo(game.name);
    renderShots(); loadShots(game);
    renderGames();
    showTab('turns');
    if (game.analysis) applyAnalysis(game);
    else if (game.analyzed) {
      el.turns.innerHTML = '<p class="dim pad">Loading the analysis…</p>';
      api(`demos/${game.id}/analysis?v=${game.analysisVersion || 1}`).then((a) => { game.analysis = a; if (S.game === game) applyAnalysis(game); })
        .catch((e) => { if (S.game === game) el.turns.innerHTML = `<p class="pad">${esc(e.message)}</p>`; });
    } else {
      el.turns.innerHTML = game.error && !game.pending ? analysisError(game) : `<p class="dim pad">${game.pending ? 'The server is working this game out: its turns and statistics appear here in a moment.' : 'Analyzing the game…'}</p>`;
      pump();
    }
    S.wanted = 0;
    await startGame(game, byPage);
  } catch (e) {
    overlay('');
    setStatus(String(e && e.message || e), true);
  }
}

// The engine starts once it is known which release recorded the game; a release this player has no
// engine for is said instead.
async function startGame(game, byPage) {
  S.waitingVersion = null;
  const protocol = protocolOf(game);
  if (protocol == null || !isSupported(protocol)) {
    ++S.gen; teardown(); setControls(false);
    if (protocol != null) overlay(`This game was recorded with ${releaseName(protocol)}. The player cannot play that version yet.`);
    else if (game.pending) { S.waitingVersion = game; overlay('Finding out which Hedgewars version recorded this game…'); watchServer(); }
    else overlay('None of the Hedgewars versions this player has plays this game: it was most likely recorded with an older one.');
    return;
  }
  S.protocol = protocol;
  await ensurePacks();
  if (S.game !== game) return;
  setControls(true);
  await boot(S.wanted || 0);
  if (S.game === game && !byPage) saidPlaying(game);
}

// the theme with its emoji, and the map's name when the game was played on a named map
const mapChips = (g) => (g.theme ? `<span class="chip">${esc(themeLabel(g.theme))}</span>` : '')
  + (g.map ? `<span class="chip">${esc(g.map)}</span>` : '') || '<span class="chip">random map</span>';

function renderGameInfo(fileName) {
  const i = S.info;
  const parts = [`<span>${esc(fileName)}</span>`];
  parts.push(`<span class="chip">${esc(i.script || 'Normal game')}</span>`);
  // the release that recorded the game is the one whose engine plays it
  const p = S.game ? protocolOf(S.game) : DEFAULT_PROTOCOL;
  parts.push(`<span class="chip version${p != null && !isSupported(p) ? ' unsupported' : ''}" title="The engine of the Hedgewars release that recorded this game plays it">${p == null ? 'Hedgewars version: finding out…' : esc(releaseName(p))}</span>`);
  parts.push(mapChips(i));
  for (const t of i.teams) parts.push(`<span class="chip" title="${esc(t.name)}">${dot(t.color)}${esc(t.label)}${t.label !== t.name ? ` <span class="dim">· ${esc(t.name)}</span>` : ''}</span>`);
  if (S.game) parts.push(copyLinkButton(S.game));
  el.gameinfo.innerHTML = parts.join('');
}

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// The list of games: ordered by the date of the game (newest or oldest first), and narrowed by game
// type, map theme and winner. The choices offered are the ones that occur in the library.
// Defaults: newest first, The Specialists only, short games hidden.
const DEFAULT_SCRIPT = 'The Specialists';
const F = { order: 'desc', script: DEFAULT_SCRIPT, theme: '', winner: '', season: '', hideShort: localStorage.getItem('hw-short') !== 'show' };
// the filters are kept in this browser, so a reload shows the list as it was left
const SAVED_FILTERS = ['order', 'script', 'scriptChosen', 'theme', 'winner', 'season'];
try { const saved = JSON.parse(localStorage.getItem('hw-filters') || '{}'); for (const k of SAVED_FILTERS) if (k in saved) F[k] = saved[k]; F.restored = true; } catch { /* none kept */ }
const saveFilters = () => { try { localStorage.setItem('hw-filters', JSON.stringify(Object.fromEntries(SAVED_FILTERS.map((k) => [k, F[k]])))); } catch { /* storage off */ } };
// A short game: under 5 minutes of play — a false start, or a game that was started again. Before
// a game is analyzed its length is not known; a file this small cannot hold more than a few turns.
const SHORT_TICKS = 5 * 60_000, SHORT_BYTES = 10_000;
const isShort = (g) => (g.summary ? g.summary.duration < SHORT_TICKS : !g.error && g.size < SHORT_BYTES);
const seasonOf = (g) => (g.table && g.table.season) || 0;
const scriptOf = (g) => g.script || 'Normal game';
// one person's nicks as one name (demo/players.js): the filter finds all of that person's wins
const winnersOf = (g) => (g.summary ? g.summary.winners.map((i) => playerLabels(g.teams, true)[i]).filter(Boolean) : []);

function fillSelect(select, all, values, current) {
  const options = [['', all], ...[...new Set(values)].filter(Boolean).sort((a, b) => a.localeCompare(b)).map((v) => [v, v])];
  if (current && !options.some(([v]) => v === current)) options.push([current, current]);
  const html = options.map(([v, label]) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(label)}</option>`).join('');
  if (select.dataset.html !== html) { select.innerHTML = html; select.dataset.html = html; }
}
function renderFilters() {

  fillSelect(el.fScript, 'Any game type', S.games.map(scriptOf), F.script);
  fillSelect(el.fTheme, 'Any theme', S.games.map((g) => g.theme), F.theme);
  fillSelect(el.fWinner, 'Any winner', S.games.flatMap(winnersOf), F.winner);
  for (const o of el.fTheme.options) if (o.value) o.textContent = themeLabel(o.value);
  // seasons come from the games table; without it there is nothing to choose
  const seasons = [...new Set(S.games.map(seasonOf).filter(Boolean))].sort((a, b) => a - b);
  el.fSeason.hidden = !seasons.length && !F.season;
  // ordering by season makes sense only when games are matched to the table
  for (const o of el.fOrder.options) if (o.value.startsWith('season')) o.hidden = !seasons.length;
  if (!seasons.length && F.order.startsWith('season')) F.order = 'desc';
  el.fOrder.value = F.order;
  const html = '<option value="">Any season</option>' + seasons.map((n) => `<option value="${n}"${String(n) === F.season ? ' selected' : ''}>Season ${n}</option>`).join('');
  if (el.fSeason.dataset.html !== html) { el.fSeason.innerHTML = html; el.fSeason.dataset.html = html; }
}
// ---- seasons view: the games table as a whole, over the player
const seasonsEl = $('seasons'), seasonsBody = $('seasons-body'), seasonsBtn = $('seasons-btn');
// what the overlay shows: everything, one player's page, or one season's recap
let seasonsShown = { kind: 'all', id: null };
function paintSeasons() {
  const v = S.seasons, k = seasonsShown;
  const none = '<p class="dim pad">There is no games table to show.</p>';
  seasonsBody.innerHTML = k.kind === 'all' ? renderStatsPage(STATS.data && { ...STATS.data, filter: STATS.filter })
    : !v ? none : k.kind === 'player' ? renderPlayer(v, k.id) : k.kind === 'season' ? renderSeasonRecap(v, k.id) : k.kind === 'rivalry' ? renderRivalry(v, k.id) : none;
  $('seasons-title').textContent = k.kind === 'player' ? 'Player' : k.kind === 'season' ? 'Season recap' : k.kind === 'rivalry' ? 'Rivalry' : 'Stats';
}
async function loadSeasons() {
  try { S.seasons = await api('seasons'); } catch (e) { console.error(e); S.seasons = null; }
  seasonsBtn.hidden = false;   // the by-mode half works without the table
  if (!seasonsEl.hidden) paintSeasons();
  renderGames();   // the season headings of the list use the scores
}
// The stats page's filter (server/stats.mjs): a mode ('' for all of them), and any seasons, years and
// maps. It is in the address (#stats&mode=…&seasons=10,11&years=…&maps=…) and kept for the next visit.
const STATS = { filter: null, data: null, key: null, asked: null };
function readStatsFilter(h) {
  const list = (k) => (h.get(k) || '').split(',').filter(Boolean);
  return { mode: h.has('mode') ? h.get('mode') : 'The Specialists', seasons: list('seasons').map(Number).filter(Number.isInteger), years: list('years'), maps: list('maps') };
}
STATS.filter = (() => { try { return readStatsFilter(new URLSearchParams(localStorage.getItem('hw-stats') || '')); } catch (e) { return readStatsFilter(new URLSearchParams()); } })();
function statsQuery(f = STATS.filter) {
  const q = new URLSearchParams({ mode: f.mode });
  for (const k of ['seasons', 'years', 'maps']) if (f[k].length) q.set(k, f[k].join(','));
  return q.toString();
}
async function loadStats() {
  const key = statsQuery();
  STATS.asked = key;
  try {
    const data = await api('stats?' + key);
    if (STATS.asked !== key) return;   // the filter changed meanwhile
    STATS.data = data; STATS.key = key;
  } catch (e) { console.error(e); }
  if (!seasonsEl.hidden && seasonsShown.kind === 'all') paintSeasons();
}
function setStatsFilter(f) {
  STATS.filter = f;
  try { localStorage.setItem('hw-stats', statsQuery()); } catch (e) { /* private mode */ }
  try { history.replaceState(null, '', statsAddress()); } catch (e) { /* ignore */ }
  paintSeasons();
  loadStats();
}
// where the stats were scrolled to when a game was opened from them, by address: Back goes there again
const statsScroll = new Map();
const statsAddress = () => (seasonsShown.kind === 'all' ? '#stats&' + statsQuery() : `#${seasonsShown.kind}=${encodeURIComponent(seasonsShown.id)}`);
// push: a step of its own in the browser's history, so Back returns to where the viewer was
function showSeasons(show, what, { keepAddress = false, push = false, saved = false } = {}) {
  if (show && push && !saved) {
    if (!seasonsEl.hidden) statsScroll.set(statsAddress(), seasonsEl.scrollTop);   // Back comes back to here, as it was
    else if (S.game) noteGameInAddress(S.game);   // the game under the stats keeps its own entry
  }
  const from = location.hash;
  seasonsEl.hidden = !show;
  if (!show) {
    if (keepAddress) return;
    if (S.game) noteGameInAddress(S.game); else try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    return;
  }
  if (what) seasonsShown = what;
  if (S.M && !S.paused) { S.paused = true; }
  try {
    if (push && statsAddress() !== from) history.pushState(null, '', statsAddress());
    else history.replaceState(null, '', statsAddress());
  } catch (e) { /* ignore */ }
  paintSeasons();
  seasonsEl.scrollTop = statsScroll.get(statsAddress()) || 0;
  statsScroll.delete(statsAddress());
  loadSeasons();   // the table may have changed since the page was opened
  if (seasonsShown.kind === 'all') loadStats();
}
seasonsBtn.onclick = () => showSeasons(seasonsEl.hidden, { kind: 'all', id: null }, { push: true });
$('seasons-close').onclick = () => showSeasons(false);
seasonsBody.addEventListener('click', (e) => {
  const say = e.target.closest('[data-comment]');
  if (say) { const row = say.closest('tr').nextElementSibling; row.hidden = !row.hidden; return; }
  // the stats filter: a mode is one choice; seasons, years and maps are any number of them
  const fb = e.target.closest('[data-f]');
  if (fb) {
    e.preventDefault();
    const k = fb.dataset.f, v = fb.dataset.v, f = { ...STATS.filter };
    if (k === 'clear') { f.seasons = []; f.years = []; f.maps = []; }
    else if (k === 'mode') { f.mode = v; if (v !== 'The Specialists') f.seasons = []; }   // seasons are the table's, of The Specialists
    else {
      const val = k === 'seasons' && v !== '' ? Number(v) : v;
      f[k] = v === '' ? [] : f[k].includes(val) ? f[k].filter((x) => x !== val) : [...f[k], val];
    }
    return setStatsFilter(f);
  }
  const nav = e.target.closest('[data-player], [data-season], [data-rivalry], [data-all], [data-mode]');
  if (nav) {
    e.preventDefault();
    if (nav.dataset.mode != null) {
      statsScroll.set(statsAddress(), seasonsEl.scrollTop);
      STATS.filter = { ...STATS.filter, mode: nav.dataset.mode };
      return showSeasons(true, { kind: 'all', id: null }, { push: true, saved: true });
    }
    return showSeasons(true, nav.dataset.player ? { kind: 'player', id: nav.dataset.player } : nav.dataset.rivalry ? { kind: 'rivalry', id: nav.dataset.rivalry } : nav.dataset.season ? { kind: 'season', id: nav.dataset.season } : { kind: 'all', id: null }, { push: true });
  }
  const link = e.target.closest('[data-demo]');
  if (!link) return;
  e.preventDefault();
  const game = S.games.find((g) => g.id === link.dataset.demo);
  if (!game) return;
  // the game gets an entry of its own in the history, so Back returns to these stats where they were
  statsScroll.set(statsAddress(), seasonsEl.scrollTop);
  try { history.pushState(null, '', '#g=' + game.id.slice(0, 16)); } catch (e) { /* not allowed here */ }
  showSeasons(false, null, { keepAddress: true });
  const tick = link.dataset.tick != null ? Number(link.dataset.tick) : null;
  // a record points at a moment: go there once the game is up
  openGame(game).then(() => { if (tick != null && S.game === game && S.M) seek(tick); });
});

el.fOrder.onchange = () => { F.order = el.fOrder.value; saveFilters(); renderGames(); };
$('f-short').checked = F.hideShort;
$('f-short').onchange = (e) => { F.hideShort = e.target.checked; localStorage.setItem('hw-short', F.hideShort ? 'hide' : 'show'); renderGames(); };
el.fScript.onchange = () => { F.script = el.fScript.value; F.scriptChosen = true; saveFilters(); renderGames(); };
el.fTheme.onchange = () => { F.theme = el.fTheme.value; saveFilters(); renderGames(); };
el.fWinner.onchange = () => { F.winner = el.fWinner.value; saveFilters(); renderGames(); };
el.fSeason.onchange = () => { F.season = el.fSeason.value; saveFilters(); renderGames(); };

// The search box: the games that have what was typed as it stands ("season 12", "O O O O O"), and
// when none has, those that have each of its words somewhere ("elder snow"). Looked for in what a
// game's row says (the date as shown and as in the file name, game type, theme, map, release, season) or in
// its players' names, as shown, merged, and their team names.
F.text = '';
const searchText = (g) => [
  dateFmt.format(new Date(g.date)), new Date(g.date).toISOString().slice(0, 10), g.name, g.script || 'Normal game',
  g.theme, g.theme && themeLabel(g.theme), g.map || 'random map', releaseName(protocolOf(g) ?? DEFAULT_PROTOCOL),
  g.table && g.table.season ? `season ${g.table.season}` : '',
  ...playerLabels(g.teams), ...playerLabels(g.teams, true), ...g.teams.map((t) => t.name),
].filter(Boolean).join(' \n ').toLowerCase();
const searchWords = () => F.text.toLowerCase().split(/\s+/).filter(Boolean);
// what was typed, as a whole, ending where a word ends: "season 1" is not season 12
const searchPhrase = () => {
  const p = F.text.toLowerCase().trim().replace(/\s+/g, ' ');
  return p && new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'u');
};
$('f-text').addEventListener('input', (e) => { F.text = e.target.value; renderGames(); });
$('f-text').addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.value) { e.target.value = ''; F.text = ''; renderGames(); } e.stopPropagation(); });

function renderGames() {
  const words = searchWords(), phrase = searchPhrase();
  const whole = words.length > 1 && S.games.some((g) => phrase.test(searchText(g).replace(/\s+/g, ' ')));
  // the default game type applies only while the library has such games
  if (F.script === DEFAULT_SCRIPT && !F.scriptChosen && S.games.length && !S.games.some((g) => scriptOf(g) === DEFAULT_SCRIPT)) F.script = '';
  // a kept filter that no game in the library fits any more (a winner now counted under another name, say) is let go
  if (F.restored && S.games.length) {
    F.restored = false;
    if (F.script && !S.games.some((g) => scriptOf(g) === F.script)) F.script = '';
    if (F.theme && !S.games.some((g) => g.theme === F.theme)) F.theme = '';
    if (F.winner && !S.games.some((g) => winnersOf(g).includes(F.winner))) F.winner = '';
  }
  renderFilters();
  const short = S.games.filter(isShort).length;
  $('f-short-count').textContent = short ? `(${short})` : '';
  // folded away, the filters still say what they are set to
  const chosen = [el.fOrder, el.fScript, el.fTheme, el.fWinner, el.fSeason].filter((x) => !x.hidden && x.value && x.selectedOptions[0]).map((x) => x.selectedOptions[0].textContent.trim());
  if (F.hideShort && short) chosen.push('short games hidden');
  $('filter-toggle').textContent = `Filters${chosen.length ? ': ' + chosen.join(' · ') : ''}`;
  // by season: seasons in order, the games of each in the order they were played; games outside the table come last
  const bySeason = F.order.startsWith('season');
  const dir = F.order === 'desc' || F.order === 'season' ? -1 : 1;
  const seasonKey = (g) => seasonOf(g) || (dir < 0 ? -Infinity : Infinity);
  const games = S.games
    .filter((g) => !(F.hideShort && isShort(g) && g !== S.game))
    .filter((g) => !words.length || (whole ? phrase.test(searchText(g).replace(/\s+/g, ' ')) : words.every((w) => searchText(g).includes(w))))
    .filter((g) => (!F.script || scriptOf(g) === F.script) && (!F.theme || g.theme === F.theme) && (!F.winner || winnersOf(g).includes(F.winner)) && (!F.season || String(seasonOf(g)) === F.season))
    .sort((a, b) => (bySeason ? dir * (seasonKey(a) - seasonKey(b)) || dir * (((a.table && a.table.numberInSeason) || 0) - ((b.table && b.table.numberInSeason) || 0)) : 0)
      || dir * (a.date - b.date) || a.name.localeCompare(b.name));
  el.gamecount.textContent = !S.games.length ? '' : games.length === S.games.length ? `(${games.length})` : `(${games.length}/${S.games.length})`;
  if (S.games.length && !games.length) {
    el.games.innerHTML = `<p class="dim pad">No game matches ${words.length ? 'this search' + (F.script || F.theme || F.winner || F.season || F.hideShort ? ' with these filters' : '') : 'these filters'}.</p>`;
    return;
  }
  if (!games.length) {
    el.games.innerHTML = '<p class="dim pad">No games yet. Use “Add demos…” or drop demo files anywhere on the page — they are stored on the server and listed here for everyone.</p>';
    return;
  }
  // a heading before the first game of each season, with the season's score from the games table
  let headed = null;
  const heading = (g) => {
    if (!bySeason || seasonOf(g) === headed) return '';
    headed = seasonOf(g);
    if (!headed) return '<div class="seasonhead"><b>Not in the games table</b></div>';
    const s = S.seasons && S.seasons.seasons.find((x) => x.number === headed);
    const here = games.filter((x) => seasonOf(x) === headed).length;
    return `<div class="seasonhead"><b>Season ${headed}</b><span class="dim">${here}${s ? ` of ${s.games.length}` : ''} games here${s && !s.over && s.left ? ` · ${s.left} still to play` : ''}</span>`
      + (s ? `<span class="dim score">${s.standings.map((x) => `${esc(x.player)} ${x.wins}`).join(' · ')}</span>` : '') + '</div>';
  };
  el.games.innerHTML = games.map((g) => {
    const sm = g.summary;
    const p = protocolOf(g);
    const state = p != null && !isSupported(p) ? `<span class="bad">${esc(releaseName(p))}: not playable yet</span>`
      : p == null && g.error && g.error.tried ? '<span class="bad">unknown Hedgewars version: not playable yet</span>'
      : g.error ? '<span class="bad">analysis failed</span>'
      : sm ? `${fmt(sm.duration)} · ${sm.turns} turns${sm.finished === false ? ' · not finished' : ''}`
      : g.id === Q.current ? `analyzing… ${Q.progress ? fmt(Q.progress) : ''}` : g.pending ? 'being analysed on the server…' : 'waiting for analysis';
    const labels = playerLabels(g.teams);
    const teams = g.teams.map((t, i) => {
      const won = sm && sm.winners.includes(i);
      return `<span class="gteam${won ? ' won' : ''}" title="${esc(t.name)}">${dot(t.color)}${esc(labels[i])}${won ? ' ★' : ''}</span>`;
    }).join('');
    return heading(g) + `<div class="game${S.game === g ? ' current' : ''}" data-id="${esc(g.id)}">`
      + (g.thumb ? `<img class="thumb" src="${esc(g.thumb)}" alt="Map shape">` : '<div class="thumb"></div>')
      + `<div class="meta"><div class="date">${esc(dateFmt.format(new Date(g.date)))}</div>`
      + `<div class="tags"><span class="chip">${esc(g.script || 'Normal game')}</span>${mapChips(g)}${p !== DEFAULT_PROTOCOL ? `<span class="chip version" title="Recorded with this Hedgewars release">${p == null ? 'version?' : esc(releaseName(p).replace('Hedgewars ', 'HW '))}</span>` : ''}${g.table && g.table.season ? `<span class="chip season" title="From the games table">Season ${g.table.season} · game ${g.table.numberInSeason}</span>` : ''}</div>`
      + `<div class="gteams">${teams}</div><div class="dim small" data-state>${state}</div></div>`
      + (isAdmin() ? '<button class="del" title="Delete this game for everyone">✕</button>' : '')
      + `</div>`;
  }).join('');
}

// ---- links: #g=<game id, 12+ hex digits>&t=<seconds> opens a game at a moment; #seasons opens the seasons view
function linkTo(game, tick) {
  const u = new URL(location.href);
  u.hash = `g=${game.id.slice(0, 16)}${tick > 0 ? `&t=${Math.floor(tick / 1000)}` : ''}`;
  return u.href;
}
$('share').onclick = async () => {
  if (!S.game) return;
  const link = linkTo(S.game, ticksNow());
  try { await navigator.clipboard.writeText(link); setStatus(`Link to ${fmt(ticksNow())} of this game copied.`); }
  catch (e) { prompt('Copy this link:', link); }
};
// the address follows the open game, so the address bar can be copied as well
function noteGameInAddress(game) { try { history.replaceState(null, '', '#g=' + game.id.slice(0, 16)); } catch (e) { /* not allowed here */ } }
async function followLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (location.hash === '#seasons') { showSeasons(true, { kind: 'all', id: null }); return true; }
  // the filtered stats; #mode=<name>, the old by-mode address, is that mode with no other filter
  if (h.has('stats') || h.has('mode')) { STATS.filter = readStatsFilter(h); showSeasons(true, { kind: 'all', id: null }); return true; }
  if (h.get('player')) { showSeasons(true, { kind: 'player', id: h.get('player') }); return true; }
  if (h.get('season')) { showSeasons(true, { kind: 'season', id: h.get('season') }); return true; }
  if (h.get('rivalry')) { showSeasons(true, { kind: 'rivalry', id: h.get('rivalry') }); return true; }
  const id = h.get('g');
  if (!id || !/^[0-9a-f]{12,64}$/.test(id)) return false;
  const game = S.games.find((g) => g.id.startsWith(id));
  if (!game) { setStatus('The game this link points to is not in the library (any more).', true); return false; }
  const t = Number(h.get('t'));
  await openGame(game, { byPage: true });
  if (S.game === game && S.M && Number.isFinite(t) && t > 0) { S.paused = true; seek(t * 1000); }
  return true;
}
addEventListener('hashchange', () => {
  // Forward again to the game that is still open under the stats: just put the stats away
  if (S.game && location.hash.includes(S.game.id.slice(0, 16))) { if (!seasonsEl.hidden) showSeasons(false, null, { keepAddress: true }); return; }
  // Back out of the stats to where they were opened from
  const h = new URLSearchParams(location.hash.slice(1));
  const toStats = location.hash === '#seasons' || ['stats', 'mode', 'player', 'season', 'rivalry'].some((k) => h.has(k));
  if (!toStats && !seasonsEl.hidden) showSeasons(false, null, { keepAddress: true });
  followLink();
});

// The owner's browser (localStorage admin = the server's ADMIN_TOKEN) can delete a game: asked to
// confirm each time, never for the token. The server checks the token; a wrong one deletes nothing.
async function deleteFromLibrary(game) {
  if (!isAdmin()) return;
  if (!confirm(`Delete the game of ${dateFmt.format(new Date(game.date))} for everyone?\nIts screenshots and videos go too, and the file will not be accepted again.`)) return;
  try {
    await api(`demos/${game.id}`, { method: 'DELETE', headers: { 'X-Admin-Token': adminToken() } });
    S.games = S.games.filter((g) => g !== game);
    if (S.game === game || S.opening === game) closeGame();
    setStatus('Game deleted.');
    renderGames(); renderShots(); loadSeasons();
  } catch (e) {
    setStatus(/token/.test(e.message) ? 'Could not delete the game: the token in this browser\'s local storage (admin) is not the server\'s ADMIN_TOKEN.' : `Could not delete the game: ${e.message}`, true);
  }
}

el.games.addEventListener('click', async (e) => {
  const row = e.target.closest('.game');
  if (!row) return;
  const game = S.games.find((g) => g.id === row.dataset.id);
  if (!game) return;
  if (e.target.closest('.del')) return deleteFromLibrary(game);
  openGame(game);
});

// map shape thumbnail from the engine's 256x128 land coverage map
function makeThumb(preview) {
  // crop to the rows that contain land, so the shape fills the thumbnail
  let top = 0, bottom = 127;
  const rowHas = (y) => { for (let x = 0; x < 256; x++) if (preview[y * 256 + x] > 24) return true; return false; };
  while (top < 127 && !rowHas(top)) top++;
  while (bottom > top && !rowHas(bottom)) bottom--;
  top = Math.max(0, top - 4);
  const h = Math.max(32, bottom - top + 1);
  const c = document.createElement('canvas');
  c.width = 256; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(256, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < 256; x++) {
    const a = (preview[(top + y) * 256 + x] || 0) / 255, i = (y * 256 + x) * 4;
    img.data[i] = 28 + a * 200; img.data[i + 1] = 30 + a * 175; img.data[i + 2] = 90 + a * 40; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------- analysis (headless pass in a worker)

// One game at a time; the open game jumps the queue. The worker is replaced now and then to release memory.
const Q = { worker: null, jobs: 0, current: null, progress: 0, watchdog: 0 };

// A demo the engine cannot handle may hang it instead of failing. If the worker stays silent for
// too long the job is given up as failed, so the games behind it in the queue are not held up.
const SILENCE_MS = { start: 180_000, running: 60_000 };   // the start includes fetching the game data
function watch(ms) {
  clearTimeout(Q.watchdog);
  const id = Q.current;
  Q.watchdog = setTimeout(() => { if (Q.current === id && id) finishJob({ error: 'the engine stopped responding' }); }, ms);
}

function pump() {
  if (Q.current) return;
  // a game an older engine build could not replay is tried again with a newer one
  // (a game the server says it will work out itself, `pending`, is left to it: see watchServer)
  // (a game of a release with no engine here, or of one not known yet, is left alone)
  const playable = (g) => isSupported(protocolOf(g));
  const pending = (g) => playable(g) && !g.pending && !g.analyzed && (!g.error || ((g.error.version || 1) < ANALYSIS_VERSION && !g.redoFailed));
  // an analysis made by an older engine build is made again, in the background, and replaced
  const outdated = (g) => playable(g) && !g.pending && g.analyzed && (g.analysisVersion || 1) < ANALYSIS_VERSION && !g.redoFailed;
  watchServer();
  const byDate = [...S.games].sort((a, b) => b.date - a.date);
  const game = (S.game && pending(S.game)) ? S.game : byDate.find(pending) || ((S.game && outdated(S.game)) ? S.game : byDate.find(outdated));
  if (!game) return;
  if (!Q.worker || Q.jobs >= 6) {
    Q.worker?.terminate();
    Q.worker = new Worker('demo/analyze-worker.js');
    Q.jobs = 0;
    Q.worker.onmessage = onWorkerMessage;
    Q.worker.onerror = (e) => finishJob({ error: e.message || 'worker failed' });
  }
  Q.current = game.id; Q.progress = 0; Q.jobs++;
  watch(SILENCE_MS.start);
  const worker = Q.worker;
  renderGames();
  loadBytes(game).then((bytes) => {
    const copy = bytes.slice().buffer;
    const v = ENGINES[protocolOf(game)];
    const toOurs = weaponTo100(protocolOf(game));
    worker.postMessage({ id: game.id, demo: copy, engine: v.engine, overlay: v.overlay && v.overlay + '/hwdata', weapons: Array.from({ length: 80 }, (_, n) => toOurs(n)) }, [copy]);
  }, (e) => finishJob({ error: String(e.message || e) }));
}

function onWorkerMessage(e) {
  const m = e.data;
  if (m.id !== Q.current) return;
  if (m.progress != null) {
    watch(SILENCE_MS.running);
    Q.progress = m.progress;
    const label = `analyzing… ${fmt(m.progress)}`;
    const row = [...el.games.querySelectorAll('.game')].find((r) => r.dataset.id === m.id);
    if (row) row.querySelector('[data-state]').textContent = label;
    if (S.game && S.game.id === m.id && !S.turns.length) el.turns.innerHTML = `<p class="dim pad">Analyzing the game… ${fmt(m.progress)}</p>`;
    return;
  }
  finishJob(m);
}

// The server works games out itself (the ones it lists as `pending`). While it has some to do, the
// list is asked for again now and then, and what it finished shows up: in the list, and in the open game.
let watching = 0;
function watchServer() {
  if (watching || !S.games.some((g) => g.pending)) return;
  watching = setTimeout(async () => {
    watching = 0;
    try {
      const open = S.game, had = open && open.analysisVersion, was = open && open.analyzed;
      const metas = await api('demos');
      const ids = new Set(metas.map((m) => m.id));
      for (const meta of metas) mergeGame(meta);
      // the open game waited for the server to find out its release
      const waiting = S.waitingVersion;
      if (waiting && S.game === waiting && protocolOf(waiting) != null) { renderGameInfo(waiting.name); startGame(waiting, true); }
      // a game the server dropped once it knew it (under 5 minutes, nobody won)
      S.games = S.games.filter((g) => ids.has(g.id) || g === S.game || !g.pending);
      for (const g of S.games) if (!ids.has(g.id)) g.pending = false;
      if (open && S.game === open && open.analyzed && (!was || open.analysisVersion !== had)) {
        const a = await api(`demos/${open.id}/analysis?v=${open.analysisVersion || 1}`);
        open.analysis = a;
        if (S.game === open) applyAnalysis(open);
      } else if (open && S.game === open && !open.analyzed && open.error && !S.turns.length) el.turns.innerHTML = analysisError(open);
      renderGames();
    } catch (e) { console.error(e); }
    pump();   // also goes on watching while something is pending
  }, 8000);
}

async function finishJob(m) {
  const game = S.games.find((g) => g.id === Q.current);
  Q.current = null;
  clearTimeout(Q.watchdog);
  if (game) {
    let payload;
    if (m.error && game.analyzed) {
      // making an older analysis again failed: the older one stays
      game.redoFailed = true;
      Q.worker?.terminate(); Q.worker = null;
      renderGames(); pump();
      return;
    } else if (m.error) {
      game.error = { message: m.error, log: m.log || [], version: ANALYSIS_VERSION };
      game.redoFailed = true;
      payload = { error: m.error, version: ANALYSIS_VERSION };
      Q.worker?.terminate(); Q.worker = null;   // the engine instance is in an unknown state
    } else {
      const { health, totalTicks } = m.analysis, events = dropRefused(m.analysis.events);
      game.analysis = { events, health, totalTicks };
      const info = withOwners(parseDemo(game.bytes), game);
      const turns = buildTurns(events, info);
      const st = computeStats(events, turns, info, new Map(health), totalTicks);
      // a demo that stops with several teams standing (players left, recording cut) has no winner
      game.summary = { winners: st.winners.length === 1 ? [st.winners[0].index] : [], finished: st.winners.length <= 1,
        turns: st.turns, duration: totalTicks };
      game.thumb = makeThumb(m.analysis.preview);
      game.analyzed = true; game.analysisVersion = ANALYSIS_VERSION;
      payload = { analysis: game.analysis, summary: game.summary, thumb: game.thumb, version: ANALYSIS_VERSION };
    }
    // share the result, so nobody else's browser has to work this demo out again
    try {
      const r = await api(`demos/${game.id}/analysis`, { method: 'PUT', body: JSON.stringify(payload) });
      if (r && r.removed) {
        // under 5 minutes and nobody won: the server does not keep such a game
        S.games = S.games.filter((g) => g !== game);
        if (S.game === game) setStatus('This game is not kept: under 5 minutes with no winner.');
      }
      if (r && r.demo && r.demo.analyzed && !m.error) Object.assign(game, { summary: r.demo.summary, thumb: r.demo.thumb });
    } catch (e) { console.error(e); }
    if (S.game === game) { if (game.analysis) applyAnalysis(game); else el.turns.innerHTML = analysisError(game); }
  }
  renderGames();
  pump();
}

const analysisError = (game) => `<p class="pad">Analysis failed: ${esc(game.error.message)}</p><pre class="pad dim small">${esc((game.error.log || []).join('\n'))}</pre>`;

function applyAnalysis(game) {
  const a = game.analysis;
  S.total = a.totalTicks;
  S.turns = buildTurns(a.events, S.info);
  S.stats = computeStats(a.events, S.turns, S.info, new Map(a.health), a.totalTicks);
  el.seek.max = S.total; el.seek.disabled = false;
  S.currentTurn = -1;
  renderTurns(); renderMarks(); renderStats();
}

async function loadLibrary() {
  try {
    for (const meta of await api('demos')) mergeGame(meta);
    loadSeasons();
    loadAllMedia();
  } catch (e) { console.error(e); setStatus(`Could not load the list of games: ${e.message}`, true); }
  renderGames();
  followLink();
  // games an earlier version of this page kept in the browser move to the server once
  try {
    for (const old of await listGames()) {
      if (old.bytes) await uploadDemo(old.bytes, old.name, old.date);
      await deleteGame(old.id);
    }
  } catch (e) { console.error(e); }
  renderGames();
  pump();
}
loadLibrary();

// ---------------------------------------------------------------- events chat (server/events.mjs)

// The site's owner puts the server's ADMIN_TOKEN in their own browser's local storage as `admin`:
// that browser can delete games and media, and what is done there is not reported to the events
// chat. The older mark, admin = true, is no token and counts for nothing.
// Read each time, so setting it works without a reload.
const adminToken = () => { try { const t = (localStorage.getItem('admin') || '').trim(); return t && t !== 'true' && t !== 'false' ? t : ''; } catch (e) { return ''; } };
const isAdmin = () => adminToken() !== '';
// a browser set up the earlier way (admin = true, the token kept apart) is moved over once
try {
  const old = (localStorage.getItem('admin-token') || '').trim();
  if (old && localStorage.getItem('admin') === 'true') localStorage.setItem('admin', old);
  localStorage.removeItem('admin-token');
} catch (e) { /* no storage */ }
const openedAt = Date.now();
function report(event) {
  if (isAdmin()) return;
  const body = JSON.stringify({ ...event, visitor });
  try { if (navigator.sendBeacon('api/events', body)) return; } catch (e) { /* fall through */ }
  fetch('api/events', { method: 'POST', body, keepalive: true }).catch(() => {});
}
// pagehide fires once when the tab closes or navigates away (also on mobile, where unload does not)
addEventListener('pagehide', (e) => {
  if (e.persisted) return;
  report({ type: 'closed', seconds: Math.round((Date.now() - openedAt) / 1000), ...(S.game ? { demo: S.game.id } : {}) });
});

// ---------------------------------------------------------------- turn list

function windText(w) {
  if (w == null) return '';
  const pct = Math.round(Math.abs(w) * 100);
  if (pct === 0) return '<span title="Wind">· 0%</span>';
  return `<span title="Wind">${w < 0 ? '←' : ''} ${pct}% ${w > 0 ? '→' : ''}</span>`;
}

function renderTurns() {
  const out = [];
  // the placing of the hogs is one line unless opened: the game starts after it
  const placing = S.turns.filter((t) => t.placement);
  if (placing.length) {
    const end = S.turns.find((t) => !t.placement);
    out.push(`<div class="placing-toggle" role="button" tabindex="0" title="Show or hide the turns in which the hedgehogs were placed">`
      + `<span class="arrow"></span>Placing hedgehogs <span class="dim">· ${placing.length} turns · ${fmt(placing[0].tick)}–${fmt(end ? end.tick : S.total)}</span></div>`);
  }
  el.turns.classList.toggle('placing-open', S.showPlacement);
  S.turns.forEach((t, i) => {
    const h = hogById(S.info, t.hog);
    const color = h ? h.team.color : '#888';
    const who = h ? `<b>${esc(h.hog.name)}</b> <span class="dim" title="${esc(h.team.name)}">${esc(h.team.label)}</span>` : 'unknown';
    let html = `<div class="turn${t.placement ? ' placement' : ''}" data-i="${i}" data-tick="${t.tick}"><div class="top">`
      + (t.placement ? '<span class="n" title="Placing hedgehogs: the game has not started yet">place</span>' : `<span class="n">#${t.n}</span>`) + dot(color)
      + `<span class="who">${who}</span><span class="wind">${windText(t.wind)}</span><span class="at">${fmt(t.tick)}</span></div>`;
    const extra = t.hogs.slice(1).map((id) => hogById(S.info, id)).filter(Boolean);
    if (extra.length) html += `<div class="sub">switched to ${extra.map((x) => esc(x.hog.name)).join(', ')}</div>`;
    const used = t.ammo.filter((a) => a.type !== 0).map((a) => esc(ammoName(a.type)) + (a.count > 1 ? ` ×${a.count}` : ''));
    if (t.skipped && !used.length) used.push('skipped');
    if (t.placement) html += `<div class="sub">${t.ammo.length ? 'placed on the map' : 'not placed in time: put down at random'}</div>`;
    else html += `<div class="sub">${used.length ? used.join(', ') : 'nothing used'}</div>`;
    for (const v of t.victims.values()) {
      const vh = hogById(S.info, v.hog);
      if (!vh) continue;
      const own = h && vh.teamIndex === h.teamIndex;
      const bits = [];
      if (v.damage) bits.push(`<span class="dmg">−${v.damage}</span>`);
      if (v.poisoned) bits.push('<span class="dmg">poisoned</span>');
      if (v.killed) bits.push(`<span class="dead">${v.waterRose ? 'taken by the rising water' : v.drowned ? `drowned (${v.lost} hp)` : 'died'}</span>`);
      html += `<div class="hit">${dot(vh.team.color)}<span>${esc(vh.hog.name)}${own ? (v.hog === t.hog ? ' <span class="dim">(self)</span>' : ' <span class="dim">(own team)</span>') : ''}</span>${bits.join(' ')}</div>`;
    }
    html += '</div>';
    out.push(html);
    const next = S.turns[i + 1];
    if (t.placement && next && !next.placement) out.push(`<div class="marker start" data-tick="${next.tick}">All hedgehogs placed — the game starts · ${fmt(next.tick)}</div>`);
    for (const m of t.after) {
      out.push(m.type === 'sd'
        ? `<div class="marker sd" data-tick="${m.tick}">Sudden Death begins · ${fmt(m.tick)}</div>`
        : `<div class="marker water" data-tick="${m.tick}">Water starts rising · ${fmt(m.tick)}</div>`);
    }
  });
  if (S.stats) {
    const w = S.stats.winners;
    out.push(`<div class="marker end">${w.length === 1 ? 'Winner: ' + esc(w[0].label) : w.length ? 'Game ended — still alive: ' + w.map((x) => esc(x.label)).join(', ') : 'Draw'} · ${fmt(S.total)}</div>`);
  }
  el.turns.innerHTML = out.join('');
  el.turncount.textContent = `(${S.turns.filter((t) => !t.placement).length})`;
}

function togglePlacement() {
  S.showPlacement = !S.showPlacement;
  el.turns.classList.toggle('placing-open', S.showPlacement);
}
el.turns.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.placing-toggle')) { e.preventDefault(); e.stopPropagation(); togglePlacement(); }
});
el.turns.addEventListener('click', (e) => {
  if (e.target.closest('.placing-toggle')) return togglePlacement();
  const row = e.target.closest('[data-tick]');
  if (row) seek(+row.dataset.tick);
});

function renderMarks() {
  if (!S.total) return;
  const out = [];
  const at = (tick, cls, title, color) => out.push(`<i class="${cls}" style="left:${(tick / S.total * 100).toFixed(3)}%${color ? `;background:${esc(color)}` : ''}" title="${esc(title)}"></i>`);
  for (const t of S.turns) {
    at(t.tick, '', `Turn ${t.n}`);
    for (const m of t.after) at(m.tick, m.type, m.type === 'sd' ? 'Sudden Death' : 'Water starts rising');
  }
  // a death is in the colour of the team that lost the hedgehog
  for (const d of S.stats.deaths) {
    const team = S.stats.teams[d.hog >> 4], hog = S.info && S.info.teams[d.hog >> 4] && S.info.teams[d.hog >> 4].hogs[d.hog & 15];
    at(d.tick, 'kill', `${hog && hog.name ? hog.name : 'A hedgehog'}${team ? ` (${team.label})` : ''} died`, team && team.color);
  }
  el.marks.innerHTML = out.join('');
  renderTimelineGraph();
}

// Team health through the game, drawn over the seek bar on the same time scale: where the lines
// drop is where something happened. The statistics have the same graph with its axes and numbers.
const tgraph = $('tgraph');
function renderTimelineGraph() {
  const game = S.game, st = S.stats;
  tgraph.hidden = !(game && game.analysis && S.info && st && S.total);
  if (tgraph.hidden) return;
  const series = healthStory(game.analysis.events, S.info, S.total);
  series.forEach((pts, i) => { if (st.teams[i]) pts[pts.length - 1][1] = st.teams[i].health; });
  const top = Math.max(...series.map((s) => Math.max(...s.map((p) => p[1]))), 1);
  const x = (tick) => (tick / S.total * 1000).toFixed(1), y = (v) => (2 + 96 * (1 - v / top)).toFixed(1);
  let svg = '';
  for (const turn of S.turns) for (const m of turn.after) svg += `<line class="${m.type}" x1="${x(m.tick)}" x2="${x(m.tick)}" y1="0" y2="100"/>`;
  series.forEach((pts, i) => {
    svg += `<path d="${pts.map((p, k) => (k ? `H${x(p[0])}V${y(p[1])}` : `M${x(p[0])},${y(p[1])}`)).join('')}" stroke="${esc(st.teams[i] ? st.teams[i].color : '#fff')}"/>`;
  });
  const el2 = tgraph.querySelector('svg');
  el2.setAttribute('viewBox', '0 0 1000 100');
  el2.innerHTML = svg;
}
{
  const tickAt = (e) => { const b = tgraph.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * S.total; };
  tgraph.addEventListener('pointermove', (e) => { const h = $('thover'); h.hidden = false; h.style.left = `${(tickAt(e) / S.total * 100).toFixed(3)}%`; tgraph.title = fmt(tickAt(e)); });
  tgraph.addEventListener('pointerleave', () => { $('thover').hidden = true; });
  tgraph.addEventListener('click', (e) => { if (S.total) seek(tickAt(e)); });
}

// ---------------------------------------------------------------- statistics

function topWeapons(map, n = 4) {
  return [...map.entries()].filter(([type]) => type !== 0).sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([type, count]) => `${esc(ammoName(type))} ×${count}`).join(', ') || '<span class="dim">—</span>';
}
const best = (rows, key) => { const m = Math.max(...rows.map((r) => r[key])); return m > 0 ? m : null; };
const cell = (v, max) => `<td${max != null && v === max ? ' class="best"' : ''}>${v}</td>`;

// Sentences about this game; a turn number is a link to that moment.
function highlights(st) {
  const f = gameFacts(st, S.turns, S.total);
  const T = st.teams, out = [];
  const at = (x) => `<a href="#" data-seek="${x.tick}">turn #${x.n}</a>`;
  const team = (i) => (T[i] ? teamLabel(T[i]) : '<span class="dim">nobody</span>');
  const winner = st.winners.length === 1 ? st.winners[0] : null;
  if (f.firstBlood) out.push(`First blood: ${hogLabel(f.firstBlood.killer, true)} killed ${hogLabel(f.firstBlood.hog, true)} in ${at(f.firstBlood)}.`);
  if (f.biggestTurn) out.push(`Biggest turn: ${hogLabel(f.biggestTurn.hog, true)} dealt ${f.biggestTurn.damage} damage in ${at(f.biggestTurn)}${f.biggestTurn.kills ? `, killing ${f.biggestTurn.kills}` : ''}.`);
  if (f.multiKill && (!f.biggestTurn || f.multiKill.n !== f.biggestTurn.n)) out.push(`${hogLabel(f.multiKill.hog, true)} killed ${f.multiKill.kills} hogs in ${at(f.multiKill)}.`);
  if (winner) {
    const share = f.lead.share[winner.index];
    if (f.topDamage >= 0 && f.topDamage !== winner.index) out.push(`${team(winner.index)} won, yet ${team(f.topDamage)} dealt the most damage (${T[f.topDamage].dealtEnemy} against ${winner.dealtEnemy}).`);
    else if (f.topDamage === winner.index) out.push(`${team(winner.index)} won and dealt the most damage too (${winner.dealtEnemy}).`);
    if (share < 0.25 && T.length > 1) out.push(`A win from behind: ${team(winner.index)} led in damage for only ${Math.round(share * 100)}% of the turns.`);
    else if (share > 0.75) out.push(`${team(winner.index)} was ahead in damage for ${Math.round(share * 100)}% of the turns.`);
  }
  if (f.lead.changes > 1) out.push(`The lead in damage changed hands ${f.lead.changes} times.`);
  const rated = T.filter((t) => t.turns >= 5).map((t) => ({ t, rate: t.hitTurns / t.turns })).sort((a, b) => b.rate - a.rate);
  if (rated.length > 1) out.push(`Hit rate (turns that hurt an enemy): ${rated.map((x) => `${team(x.t.index)} ${Math.round(x.rate * 100)}%`).join(', ')}.`);
  const slow = T.filter((t) => t.turns >= 5).map((t) => ({ t, s: t.thinkTicks / t.turns / 1000 })).sort((a, b) => b.s - a.s);
  if (slow.length > 1) out.push(`Time per turn: ${slow.map((x) => `${team(x.t.index)} ${Math.round(x.s)} s`).join(', ')}.`);
  const own = [...T].sort((a, b) => b.dealtTeam - a.dealtTeam)[0];
  if (own && own.dealtTeam >= 30) out.push(`${team(own.index)} hurt their own hogs the most: ${own.dealtTeam} damage${own.teamKills ? `, ${own.teamKills} of them killed` : ''}.`);
  const victim = [...T].sort((a, b) => b.taken - a.taken)[0];
  if (victim && f.totalDamage > 0 && T.length > 2) out.push(`${team(victim.index)} took the most damage: ${victim.taken}, ${Math.round(victim.taken / f.totalDamage * 100)}% of all.`);
  if (f.deaths.byNobody) out.push(`${f.deaths.byNobody} of ${f.deaths.total} deaths were nobody's doing (water, falls, mines).`);
  if (f.revived) out.push(`${f.revived} ${f.revived === 1 ? 'hog was' : 'hogs were'} brought back to life.`);
  if (f.quiet && f.quiet.turns >= 4) out.push(`Quietest stretch: ${f.quiet.turns} turns in a row without damage, from <a href="#" data-seek="${f.quiet.tick}">turn #${f.quiet.from}</a>.`);
  if (f.suddenDeath) out.push(`Sudden Death began in ${at(f.suddenDeath)}; ${f.suddenDeath.deathsBefore} hogs had died before it, ${f.suddenDeath.deathsAfter} died after.`);
  if (f.lastDeath && winner) out.push(`The last hog to fall was ${hogLabel(f.lastDeath.hog, true)} in ${at(f.lastDeath)}${f.lastDeath.killer >= 0 ? `, by ${hogLabel(f.lastDeath.killer)}` : ''}.`);
  return out;
}

// What the group's games table says about this game (the server matched the demo to its row).
function tableCard(t) {
  const text = (s) => esc(s).replace(/\n/g, '<br>');
  let html = '<h3>From the games table</h3>';
  if (t.season) {
    html += `<p class="big">Season ${t.season} · game ${t.numberInSeason} of ${Math.max(t.plannedInSeason || 0, t.gamesInSeason)}</p>`;
    if (t.seasonWinner) html += `<p class="dim">The season went to ${esc(t.seasonWinner)}.</p>`;
    if (t.standings.length) html += '<p><b>Season after this game:</b> ' + t.standings.map((s) => `${s.place}. ${esc(s.player)} <span class="dim">${s.wins} ${s.wins === 1 ? 'win' : 'wins'}</span>`).join(' &nbsp; ') + '</p>';
  }
  if (t.winner) html += `<p><b>Winner in the table:</b> ${esc(t.winner)}</p>`;
  if (t.survivors) html += `<p><b>Survived:</b> ${esc(t.survivors)}</p>`;
  if (t.duration) html += `<p><b>Length noted:</b> ${esc(t.duration)}</p>`;
  if (t.links.length) html += '<p>' + t.links.filter((l) => /^https?:\/\//.test(l)).map((l, i) => `<a href="${esc(l)}" target="_blank" rel="noopener noreferrer">Screenshot ${i + 1}</a>`).join(' &nbsp; ') + '</p>';
  // what the players wrote stays folded away until asked for
  const written = [t.comment && `<p class="quote">${text(t.comment)}</p>`, t.info && `<p class="dim">${text(t.info)}</p>`,
    t.notes && `<p class="dim">${text(t.notes)}</p>`, t.seasonNote && `<p class="dim small">Season note: ${text(t.seasonNote)}</p>`].filter(Boolean);
  if (written.length) html += `<details class="comments"><summary>💬 Comments</summary>${written.join('')}</details>`;
  html += `<p class="dim small">Matched by ${esc(t.matchedBy)}.</p>`;
  return `<div class="card">${html}</div>`;
}

// ---- the game's story: each team's health over time, with the deaths on it. Click to go there.
const STORY = { W: 900, H: 250, l: 44, r: 14, t: 12, b: 26 };
function storyCard(st) {
  const game = S.game;
  if (!game || !game.analysis || !S.info) return '';
  const series = healthStory(game.analysis.events, S.info, st.duration);
  // the health at the very end is known exactly: the line ends there
  series.forEach((pts, i) => { pts[pts.length - 1][1] = st.teams[i].health; });
  const { W, H, l, r, t, b } = STORY;
  const total = Math.max(st.duration, 1), top = Math.max(...series.map((s) => Math.max(...s.map((p) => p[1]))), 1);
  const step = [50, 100, 200, 250, 500, 1000, 2000].find((x) => top / x <= 5) || 5000, yMax = Math.ceil(top / step) * step;
  const x = (tick) => l + (W - l - r) * tick / total, y = (v) => t + (H - t - b) * (1 - v / yMax);
  S.story = { series, total, yMax };
  let svg = '';
  for (let v = 0; v <= yMax; v += step) svg += `<line class="grid" x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  const every = [60, 120, 300, 600, 900, 1800].find((s) => total / 1000 / s <= 9) || 3600;
  for (let s = 0; s * 1000 <= total; s += every) svg += `<text class="ax" x="${x(s * 1000)}" y="${H - 8}" text-anchor="middle">${fmt(s * 1000)}</text>`;
  for (const turn of S.turns || []) for (const m of turn.after || []) {
    svg += `<line class="mark ${m.type}" x1="${x(m.tick)}" x2="${x(m.tick)}" y1="${t}" y2="${H - b}"/><text class="ax" x="${x(m.tick) + 4}" y="${t + (m.type === 'sd' ? 10 : 24)}">${m.type === 'sd' ? 'Sudden Death' : 'Water rises'}</text>`;
  }
  series.forEach((pts, i) => {
    const d = pts.map((p, k) => (k ? `H${x(p[0]).toFixed(1)}V${y(p[1]).toFixed(1)}` : `M${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`)).join('');
    svg += `<path class="line" d="${d}" stroke="${esc(st.teams[i].color)}"/>`;
  });
  // a death sits on its team's line, where the line arrives after it
  const at = (i, tick) => { const pts = series[i]; let v = pts[0][1]; for (const p of pts) { if (p[0] > tick) break; v = p[1]; } return v; };
  for (const [n, d] of st.deaths.entries()) {
    const i = d.hog >> 4;
    svg += `<circle class="death" data-death="${n}" cx="${x(d.tick).toFixed(1)}" cy="${y(at(i, d.tick)).toFixed(1)}" r="4.5" fill="${esc(st.teams[i].color)}"/>`;
  }
  svg += `<line class="cross" x1="0" x2="0" y1="${t}" y2="${H - b}" hidden/>`;
  const legend = st.teams.map((tm) => `<span>${teamLabel(tm)}</span>`).join('') + '<span><i class="deathkey"></i> a hog dies</span>';
  return `<div class="card wide story"><h3>Team health through the game</h3><div class="legend">${legend}</div>`
    + `<div class="plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Team health over time">${svg}</svg><div class="tip" hidden></div></div>`
    + '<p class="dim">Starting health less the damage taken; healing is not reported by the engine, so a team that healed reads lower than it was. Click the graph to go to that moment.</p></div>';
}
function storyTick(e) {
  const svg = e.target.closest('.story svg');
  if (!svg || !S.story) return null;
  const box = svg.getBoundingClientRect(), { W, l, r } = STORY;
  const px = (e.clientX - box.left) / box.width * W;
  return { svg, box, tick: Math.max(0, Math.min(1, (px - l) / (W - l - r))) * S.story.total };
}

// ---- every death of the game, to watch: a click goes to shortly before the hit that did it
// how a hedgehog died, in a few words
function deathHow(d) {
  const own = d.killer >= 0 && (d.killer >> 4) === (d.hog >> 4);
  return d.waterRose ? 'taken by the rising water' : d.drowned ? `drowned with ${d.lost} hp` : d.killer === d.hog ? 'own doing' : own ? 'by its own team' : 'killed';
}
function killsCard(st) {
  if (!st.deaths.length) return '';
  const turnAt = (n) => (S.turns || []).find((t) => t.n === n);
  const rows = st.deaths.map((d) => {
    const turn = turnAt(d.turn);
    const from = Math.max(turn ? turn.tick : 0, (d.hitTick ?? d.tick) - 5000);
    const how = deathHow(d);
    return `<tr><td><a href="#" data-seek="${from}">▶ ${fmt(d.hitTick ?? d.tick)}</a></td><td>#${d.turn}</td>`
      + `<td class="l">${d.killer >= 0 && d.killer !== d.hog ? hogLabel(d.killer, true) : '<span class="dim">–</span>'}</td><td class="l">${hogLabel(d.hog, true)}</td><td class="l">${how}</td>`
      + `<td class="l">${d.weapon != null && d.weapon >= 0 && !d.waterRose ? esc(ammoName(d.weapon)) : '<span class="dim">–</span>'}</td></tr>`;
  });
  return `<div class="card wide"><h3>Kills — click to watch</h3><div class="scroll"><table><tr><th>Time</th><th>Turn</th><th class="l">By</th><th class="l">Victim</th><th class="l">How</th><th class="l" title="The last weapon used in that turn">Weapon of the turn</th></tr>${rows.join('')}</table></div></div>`;
}

function renderStats() {
  const st = S.stats;
  const cards = [];

  // --- result
  {
    let html = '<h3>Result</h3>';
    if (st.winners.length === 1) html += `<p class="big">${teamLabel(st.winners[0])} won</p>`;
    else if (st.winners.length === 0) html += '<p class="big">Draw — nobody survived</p>';
    else html += `<p class="big">No winner yet</p><p class="dim">The demo ends with ${st.winners.length} teams still alive.</p>`;
    html += `<p class="dim">${st.turns} turns · ${fmt(st.duration)}</p>`;
    const alive = st.hogs.filter((h) => h.alive).sort((a, b) => b.health - a.health);
    if (alive.length) html += `<p><b>Left alive:</b> ${alive.map((h) => `${hogLabel(h.id)} <span class="dim">${h.health} hp</span>`).join(' &nbsp; ')}</p>`;
    if (st.eliminationOrder.length) {
      html += '<p><b>Knocked out, in order:</b></p><table><tr><th>#</th><th class="l">Team</th><th>Turn</th><th>Time</th></tr>';
      st.eliminationOrder.forEach((t, i) => {
        html += `<tr><td>${i + 1}${i === 0 ? ' <span class="dim">first</span>' : ''}</td><td class="l">${teamLabel(t)}</td><td>#${t.eliminated.turn}</td><td>${fmt(t.eliminated.tick)}</td></tr>`;
      });
      html += '</table>';
    }
    const first = st.deaths[0], last = st.deaths[st.deaths.length - 1];
    if (first) html += `<p><b>First to die:</b> ${hogLabel(first.hog, true)} <span class="dim">turn #${first.turn}${st.hogs.find((h) => h.id === first.hog)?.revived ? ', later resurrected' : ''}${first.killer >= 0 && first.killer !== first.hog ? ', by ' + esc(hogById(S.info, first.killer)?.hog.name ?? '?') : ''}</span></p>`;
    if (last && last !== first) html += `<p><b>Last to die:</b> ${hogLabel(last.hog, true)} <span class="dim">turn #${last.turn}</span></p>`;
    cards.push(`<div class="card">${html}</div>`);
    if (S.game && S.game.table) cards.push(tableCard(S.game.table));
    const said = highlights(st);
    if (said.length) cards.push(`<div class="card"><h3>Highlights</h3><ul class="facts">${said.map((x) => `<li>${x}</li>`).join('')}</ul></div>`);
  }
  cards.push(storyCard(st), killsCard(st));

  // --- who hurt whom (teams)
  {
    const n = st.teams.length;
    const matrix = (title, m, note) => {
      let html = `<h3>${title}</h3><div class="scroll"><table><tr><th class="l">↓ attacker · victim →</th>${st.teams.map((t) => `<th title="${esc(t.name)}">${dot(t.color)} ${esc(t.label.length > 9 ? t.label.slice(0, 8) + '…' : t.label)}</th>`).join('')}</tr>`;
      const max = Math.max(0, ...m.slice(0, n).flatMap((row, a) => row.filter((_, v) => v !== a)));
      for (let a = 0; a <= n; a++) {
        if (a === n && !m[n].some((x) => x)) continue;
        html += `<tr><td class="l">${a < n ? `<span class="tname" title="${esc(st.teams[a].name)}">${dot(st.teams[a].color)}${esc(st.teams[a].label)}</span>` : '<span class="dim">nobody (falls, water, mines…)</span>'}</td>`
          + m[a].map((x, v) => `<td${a < n && a !== v && x === max && max > 0 ? ' class="best"' : ''}${a === v ? ' style="opacity:.6"' : ''}>${x || '<span class="dim">·</span>'}</td>`).join('') + '</tr>';
      }
      return html + `</table></div><p class="dim">${note}</p>`;
    };
    cards.push(`<div class="card">${matrix('Who attacked whom — turns with a hit', st.attacks, 'Number of turns in which the attacker hurt at least one hog of the victim. The diagonal is damage to their own team.')}</div>`);
    cards.push(`<div class="card">${matrix('Damage dealt', st.damage, 'Total health taken.')}</div>`);
    cards.push(`<div class="card">${matrix('Kills', st.kills, 'Hogs killed.')}</div>`);
  }

  // --- players
  {
    const T = st.teams;
    const mx = { dealtEnemy: best(T, 'dealtEnemy'), kills: best(T, 'kills') };
    let html = '<h3>Players</h3><div class="scroll"><table><tr><th class="l">Team</th><th>Turns</th><th>Skips</th><th>Dmg dealt</th><th>Per turn</th><th>To own</th><th>Dmg taken</th><th>Kills</th><th title="Enemy hogs put in the water, counted in Kills too">Drowned</th><th title="Damage dealt plus the health of the enemies drowned">Health destroyed</th><th>Own kills</th><th>Hogs lost</th><th>Best turn</th><th class="l">Most used</th></tr>';
    for (const t of T) {
      html += `<tr><td class="l">${teamLabel(t)}</td><td>${t.turns}</td><td>${t.skips}</td>${cell(t.dealtEnemy, mx.dealtEnemy)}`
        + `<td>${t.turns ? (t.dealtEnemy / t.turns).toFixed(1) : '–'}</td><td>${t.dealtTeam}</td><td>${t.taken}</td>${cell(t.kills, mx.kills)}<td>${t.waterKills || 0}</td><td>${t.dealtEnemy + (t.drowned || 0)}</td><td>${t.teamKills}</td><td>${t.lost}</td>`
        + `<td>${t.bestTurn ? `<a href="#" data-seek="${t.bestTurn.tick}" style="color:inherit">${t.bestTurn.damage} dmg, #${t.bestTurn.n}</a>` : '–'}</td>`
        + `<td class="l">${topWeapons(t.weapons)}</td></tr>`;
    }
    cards.push(`<div class="card wide">${html}</table></div></div>`);
  }

  // --- hogs
  {
    const Hs = [...st.hogs].sort((a, b) => (b.dealtEnemy - a.dealtEnemy) || (b.turns - a.turns));
    const mx = { turns: best(Hs, 'turns'), dealtEnemy: best(Hs, 'dealtEnemy'), kills: best(Hs, 'kills'), taken: best(Hs, 'taken') };
    let html = '<h3>Hedgehogs</h3><div class="scroll"><table><tr><th class="l">Hog</th><th>Turns</th><th>Dmg dealt</th><th>Kills</th><th title="Enemy hogs put in the water, counted in Kills too">Drowned</th><th>To own</th><th>To self</th><th>Dmg taken</th><th class="l">Fate</th><th class="l">What it used</th></tr>';
    for (const h of Hs) {
      let fate = h.alive ? `alive, ${h.health} hp` : 'gone';
      if (h.death) {
        const k = hogById(S.info, h.death.killer);
        fate = `${h.death.waterRose ? 'taken by the rising water,' : h.death.drowned ? `drowned with ${h.death.lost} hp,` : 'died'} turn #${h.death.turn}` + (k && h.death.killer !== h.id ? ` — ${esc(k.hog.name)}` : h.death.killer === h.id ? ' — own doing' : '');
      }
      html += `<tr class="${h.alive ? '' : 'dead'}"><td class="l">${hogLabel(h.id, true)}</td>${cell(h.turns, mx.turns)}${cell(h.dealtEnemy, mx.dealtEnemy)}${cell(h.kills, mx.kills)}<td>${h.waterKills || ''}</td>`
        + `<td>${h.dealtTeam}</td><td>${h.dealtSelf}</td>${cell(h.taken, mx.taken)}<td class="l">${fate}</td><td class="l">${topWeapons(h.weapons, 5)}</td></tr>`;
    }
    cards.push(`<div class="card wide">${html}</table></div></div>`);
  }

  // --- hog vs hog
  {
    const P = st.pairs.filter((p) => p.attacker !== p.victim).sort((a, b) => (b.hits - a.hits) || (b.damage - a.damage)).slice(0, 12);
    if (P.length) {
      let html = '<h3>Favourite targets (hog → hog)</h3><table><tr><th class="l">Attacker</th><th class="l">Victim</th><th>Turns hit</th><th>Damage</th><th>Kills</th></tr>';
      for (const p of P) html += `<tr><td class="l">${hogLabel(p.attacker)}</td><td class="l">${hogLabel(p.victim)}</td><td>${p.hits}</td><td>${p.damage}</td><td>${p.kills || ''}</td></tr>`;
      cards.push(`<div class="card wide">${html}</table></div>`);
    }
  }

  el.stats.innerHTML = cards.join('');
}

el.stats.addEventListener('mousemove', (e) => {
  const hit = storyTick(e);
  const card = el.stats.querySelector('.story');
  if (!card) return;
  const tip = card.querySelector('.tip'), cross = card.querySelector('.cross');
  if (!hit) { tip.hidden = true; cross.setAttribute('hidden', ''); return; }
  const { W, l, r } = STORY, px = l + (W - l - r) * hit.tick / S.story.total;
  cross.removeAttribute('hidden'); cross.setAttribute('x1', px); cross.setAttribute('x2', px);
  const turn = [...(S.turns || [])].reverse().find((t) => t.tick <= hit.tick);
  const value = (pts) => { let v = pts[0][1]; for (const p of pts) { if (p[0] > hit.tick) break; v = p[1]; } return v; };
  tip.innerHTML = `<b>${fmt(hit.tick)}</b>${turn && turn.n ? ` <span class="dim">turn #${turn.n}</span>` : ''}`
    + S.stats.teams.map((t, i) => `<div>${teamLabel(t)} <b>${value(S.story.series[i])}</b></div>`).join('');
  // on a dot: which hedgehog died there, and how (dots lying on top of each other are all named)
  const dot = e.target.closest('.death');
  if (dot) {
    const at = S.stats.deaths[+dot.dataset.death], near = S.story.total * 5 / (W - l - r);
    tip.innerHTML += '<div class="died">' + S.stats.deaths.filter((d) => Math.abs(d.tick - at.tick) <= near).map((d) =>
      `<div>☠ ${hogLabel(d.hog, true)} <span class="dim">${deathHow(d)}${d.killer >= 0 && d.killer !== d.hog ? ' · by' : ''}</span>${d.killer >= 0 && d.killer !== d.hog ? ' ' + hogLabel(d.killer, true) : ''}</div>`).join('') + '</div>';
  }
  tip.hidden = false;
  const plot = card.querySelector('.plot').getBoundingClientRect();
  const left = e.clientX - plot.left;
  tip.style.left = (left > plot.width / 2 ? left - tip.offsetWidth - 12 : left + 12) + 'px';
});
el.stats.addEventListener('mouseleave', () => { const c = el.stats.querySelector('.story'); if (c) { c.querySelector('.tip').hidden = true; c.querySelector('.cross').setAttribute('hidden', ''); } });
el.stats.addEventListener('click', (e) => {
  const hit = storyTick(e);
  if (hit) { seek(hit.tick); el.stage.scrollIntoView({ block: 'nearest' }); return; }
  const a = e.target.closest('[data-seek]');
  if (a) { e.preventDefault(); seek(+a.dataset.seek); el.stage.scrollIntoView({ block: 'nearest' }); }
});
