// Headless run of a demo in Node: node headless.cjs <demo.hwd> <DataDir> [maxTicks]
// Prints analysis events and timing; used to check that a demo replays in sync.
const fs = require('fs');
const create = require('../build/out/hwengine.js');
const [demo, dataDir, maxTicksArg] = process.argv.slice(2);
const maxTicks = +(maxTicksArg || 1e12);
const KIND = { 1: 'turn', 2: 'ammo', 3: 'damage', 4: 'skip', 5: 'poison' };

(async () => {
  const events = [];
  let M;
  const log = [];
  M = await create({
    print: s => log.push(s),
    printErr: s => log.push('ERR ' + s),
    onHWEvent: (k, a, b, c, d) => events.push([M._hwengine_HW_GameTicks(), KIND[k] || k, a, b, c, d]),
  });
  M.FS.mkdir('/Data');
  M.FS.mount(M.FS.filesystems.NODEFS, { root: dataDir }, '/Data');
  M.FS.mkdir('/user');
  M.FS.writeFile('/demo.hwd', fs.readFileSync(demo));
  M._hw_headless();
  const t0 = Date.now();
  let rc;
  try {
    rc = M.callMain(['/demo.hwd', '--prefix', '/Data', '--user-prefix', '/user', '--stats-only', '--nosound', '--nomusic']);
    let over = 0, guard = 0;
    while (!over && M._hwengine_HW_GameState() < 2 && guard++ < 10) over = M._hwengine_HW_Frame(0);
    console.log('setup ms', Date.now() - t0, 'state', M._hwengine_HW_GameState(), 'rc', rc);
    const t1 = Date.now();
    while (M._hwengine_HW_GameState() === 2 && M._hwengine_HW_GameTicks() < maxTicks) {
      const before = M._hwengine_HW_GameTicks();
      M._hwengine_HW_Advance(10000);
      if (M._hwengine_HW_GameTicks() === before) break;
    }
    const ticks = M._hwengine_HW_GameTicks();
    console.log('ticks', ticks, 'sim ms', Date.now() - t1, 'speed x', (ticks / (Date.now() - t1)).toFixed(0), 'state', M._hwengine_HW_GameState());
  } catch (e) {
    console.log('EXCEPTION', e && e.stack || e);
  }
  console.log('--- engine log tail'); console.log(log.slice(-25).join('\n'));
  console.log('--- events', events.length);
  for (const e of events.slice(0, 60)) console.log(e.join(' '));
  try { for (const f of M.FS.readdir('/user/Logs')) if (f.endsWith('.log')) fs.writeFileSync('/tmp/claude-1000/s/411980782720/scratchpad/' + f, M.FS.readFile('/user/Logs/' + f)); } catch (e) {}
})();
