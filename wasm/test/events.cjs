// node events.cjs <demo.hwd> <DataDir>  -> writes events JSON to stdout (same pass the analysis worker does)
const fs = require('fs');
const create = require('../build/out/hwengine.js');
const [demo, dataDir] = process.argv.slice(2);
(async () => {
  const events = []; let M;
  M = await create({ print() {}, printErr() {}, onHWEvent: (k, a, b, c, d) => events.push([M._hwengine_HW_GameTicks(), k, a, b, c, d]) });
  M.FS.mkdir('/Data'); M.FS.mount(M.FS.filesystems.NODEFS, { root: dataDir }, '/Data'); M.FS.mkdir('/user');
  M.FS.writeFile('/demo.hwd', fs.readFileSync(demo));
  M._hw_headless();
  M.callMain(['/demo.hwd', '--prefix', '/Data', '--user-prefix', '/user', '--stats-only', '--nosound', '--nomusic']);
  for (let i = 0; i < 10 && M._hwengine_HW_GameState() < 2; i++) M._hwengine_HW_Frame(0);
  while (M._hwengine_HW_GameState() === 2) { const b = M._hwengine_HW_GameTicks(); M._hwengine_HW_Advance(20000); if (M._hwengine_HW_GameTicks() === b) break; }
  const health = [];
  for (let t = 0; t < 8; t++) for (let i = 0; i < 8; i++) { const hp = M._hwengine_HW_HogHealth(t * 16 + i); if (hp >= 0) health.push([t * 16 + i, hp]); }
  process.stdout.write(JSON.stringify({ events, health, totalTicks: M._hwengine_HW_GameTicks(), state: M._hwengine_HW_GameState() }));
})();
