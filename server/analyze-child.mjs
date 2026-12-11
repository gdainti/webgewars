// One game, replayed by the engine without drawing: started by analyzer.mjs as a process of its
// own, so the memory the engine takes (some 350 MB) is given back when the game is done, and an
// engine that hangs or is killed does not take the server with it.
// Told { demo: <path> }; answers { progress } now and then, and { done, analysis } or { error, log }.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const DEMO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo');
const require = createRequire(import.meta.url);

process.on('message', async ({ demo }) => {
  const log = [];
  const keep = (s) => { log.push(String(s)); if (log.length > 400) log.splice(0, 200); };
  try {
    const createHWEngine = require(path.join(DEMO, 'engine', 'hwengine.js'));
    globalThis.self = globalThis;
    await import(path.join(DEMO, 'mount.js'));
    const index = JSON.parse(fs.readFileSync(path.join(DEMO, 'data', 'hwdata.json'), 'utf8'));
    const blob = new Uint8Array(fs.readFileSync(path.join(DEMO, 'data', 'hwdata.bin')));
    const events = [];
    let M;
    M = await createHWEngine({
      print: keep, printErr: keep,
      onHWEvent: (k, a, b, c, d) => events.push([M._hwengine_HW_GameTicks(), k, a, b, c, d]),
    });
    globalThis.hwMountData(M, index, blob);
    M.FS.writeFile('/demo.hwd', new Uint8Array(fs.readFileSync(demo)));
    M._hw_headless();
    M.callMain(['/demo.hwd', '--prefix', '/Data', '--user-prefix', '/user', '--stats-only', '--nosound', '--nomusic']);
    const GAME = 2;   // HW_STATE.game, see demo/mount.js
    for (let i = 0; i < 10 && M._hwengine_HW_GameState() < GAME; i++) M._hwengine_HW_Frame(0);
    if (M._hwengine_HW_GameState() < GAME) throw new Error('engine did not start the game');
    const p = M._hwengine_HW_LandPreview();
    const preview = Buffer.from(M.HEAPU8.slice(p, p + 256 * 128)).toString('base64');
    let last = Date.now();
    while (M._hwengine_HW_GameState() === GAME) {
      const before = M._hwengine_HW_GameTicks();
      M._hwengine_HW_Advance(20000);
      const now = M._hwengine_HW_GameTicks();
      if (now === before) break;
      if (Date.now() - last > 1000) { last = Date.now(); process.send({ progress: now }); }
    }
    const health = [];
    for (let t = 0; t < 8; t++) for (let i = 0; i < 8; i++) {
      const hp = M._hwengine_HW_HogHealth(t * 16 + i);
      if (hp >= 0) health.push([t * 16 + i, hp]);
    }
    process.send({ done: true, analysis: { events, health, totalTicks: M._hwengine_HW_GameTicks() }, preview }, () => process.exit(0));
  } catch (err) {
    process.send({ error: String(err && err.message || err).slice(0, 300), log: log.slice(-40) }, () => process.exit(0));
  }
});
