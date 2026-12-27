// Runs a whole demo headless (no drawing) and reports the analysis events the patched engine raises,
// the health of every hog at the end, and the shape of the map.
// Jobs are handled one at a time: { id, demo: ArrayBuffer, engine, overlay, weapons } -> { id, progress } ... { id, done | error }
// engine: the folder of the release's engine (demo/versions.js); overlay: its data pack over the 1.0.0 one, or null;
// weapons: a weapon's number in that release -> its number in 1.0.0's list (event 2 carries one).
importScripts('mount.js');

// each engine script defines the global createHWEngine: the function is kept per folder
const engines = {};
function engineIn(folder) {
  if (!engines[folder]) { importScripts(folder + 'hwengine.js'); engines[folder] = self.createHWEngine; }
  return engines[folder];
}
const packs = {};
const pack = (name) => (packs[name] ??= hwLoadData('', name));

let chain = Promise.resolve();
onmessage = (e) => { chain = chain.then(() => run(e.data)); };

async function run({ id, demo, engine = 'engine/', overlay = null, weapons = null }) {
  const log = [];
  const keep = (s) => { log.push(s); if (log.length > 400) log.splice(0, 200); };
  try {
    const data = await pack('hwdata'), extra = overlay ? await pack(overlay) : null;
    const createHWEngine = engineIn(engine);
    const events = [];
    let M;
    M = await createHWEngine({
      locateFile: (p) => engine + p,
      print: keep, printErr: keep,
      onHWEvent: (k, a, b, c, d) => events.push([M._hwengine_HW_GameTicks(), k, a, k === 2 && weapons ? (weapons[b] ?? -1) : b, c, d]),
    });
    hwMountData(M, data.index, data.blob);
    if (extra) hwMountData(M, extra.index, extra.blob);
    M.FS.writeFile('/demo.hwd', new Uint8Array(demo));
    M._hw_headless();
    M.callMain(['/demo.hwd', '--prefix', '/Data', '--user-prefix', '/user', '--stats-only', '--nosound', '--nomusic']);
    for (let i = 0; i < 10 && M._hwengine_HW_GameState() < HW_STATE.game; i++) M._hwengine_HW_Frame(0);
    if (M._hwengine_HW_GameState() < HW_STATE.game) throw new Error('engine did not start the game');

    const p = M._hwengine_HW_LandPreview();
    const preview = M.HEAPU8.slice(p, p + 256 * 128);

    let last = performance.now();
    while (M._hwengine_HW_GameState() === HW_STATE.game) {
      const before = M._hwengine_HW_GameTicks();
      M._hwengine_HW_Advance(20000);
      const now = M._hwengine_HW_GameTicks();
      if (now === before) break;
      if (performance.now() - last > 150) { last = performance.now(); postMessage({ id, progress: now }); }
    }
    const health = [];
    for (let t = 0; t < 8; t++) for (let i = 0; i < 8; i++) {
      const hp = M._hwengine_HW_HogHealth(t * 16 + i);
      if (hp >= 0) health.push([t * 16 + i, hp]);
    }
    postMessage({ id, done: true, analysis: { events, health, totalTicks: M._hwengine_HW_GameTicks(), preview } });
  } catch (err) {
    postMessage({ id, error: String(err && err.message || err), log: log.slice(-40) });
  }
}
