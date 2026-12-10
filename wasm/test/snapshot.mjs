// node snapshot.mjs <demo.hwd>
// Checks that a game resumed from a keyframe ends exactly like the game run straight through,
// and prints what keyframes cost.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createKeyframes } from '../../demo/keyframes.js';
const require = createRequire(import.meta.url);
const create = require('../../demo/engine/hwengine.js');
globalThis.self = globalThis;
await import('../../demo/mount.js');
const root = new URL('../../demo/', import.meta.url);
const index = JSON.parse(fs.readFileSync(new URL('data/hwdata.json', root)));
const blob = new Uint8Array(fs.readFileSync(new URL('data/hwdata.bin', root)));
const demo = fs.readFileSync(process.argv[2]);

const events = []; let M;
M = await create({ print() {}, printErr() {}, onHWEvent: (k, a, b, c, d) => events.push([M._hwengine_HW_GameTicks(), k, a, b, c, d]) });
hwMountData(M, index, blob);
M.FS.writeFile('/demo.hwd', demo);
M._hw_headless();
M.callMain(['/demo.hwd', '--prefix', '/Data', '--user-prefix', '/user', '--stats-only', '--nosound', '--nomusic']);
for (let i = 0; i < 10 && M._hwengine_HW_GameState() < 2; i++) M._hwengine_HW_Frame(0);
const ticks = () => M._hwengine_HW_GameTicks();
const health = () => { const h = []; for (let t = 0; t < 8; t++) for (let i = 0; i < 8; i++) { const hp = M._hwengine_HW_HogHealth(t * 16 + i); if (hp >= 0) h.push([t * 16 + i, hp]); } return JSON.stringify(h); };
function runTo(target) {
  while (M._hwengine_HW_GameState() === 2 && ticks() < target) { const b = ticks(); M._hwengine_HW_Advance(Math.min(20000, target - b)); if (ticks() === b) break; }
}

const kf = createKeyframes(M, { interval: 60000 });
let t0 = performance.now(), captureMs = 0;
while (M._hwengine_HW_GameState() === 2) {
  const b = ticks();
  runTo((Math.floor(b / kf.interval) + 1) * kf.interval);
  if (ticks() === b) break;
  if (M._hwengine_HW_GameState() === 2) { const c = performance.now(); kf.capture(ticks()); captureMs += performance.now() - c; }
}
const straight = { events: JSON.stringify(events), health: health(), total: ticks(), state: M._hwengine_HW_GameState() };
console.log(`straight run: ${straight.total} ticks in ${((performance.now() - t0 - captureMs) / 1000).toFixed(1)} s, ${events.length} events`);
console.log(`keyframes: ${kf.count}, ${(kf.bytes / 1048576).toFixed(0)} MB held (${(kf.bytes / 1048576 / kf.count).toFixed(1)} MB each), capture ${(captureMs / kf.count).toFixed(0)} ms each, heap ${(M.HEAPU8.length / 1048576).toFixed(0)} MB, used ${(M._sbrk(0) / 1048576).toFixed(0)} MB`);

let ok = true;
for (const frac of [0.5, 0.02, 0.97, 0.5]) {
  const frame = kf.best(Math.floor(straight.total * frac));
  const kept = events.filter((e) => e[0] <= frame.tick).length;
  // events raised exactly at the keyframe tick may sit on either side of it: compare from the next tick on
  const expect = JSON.stringify(JSON.parse(straight.events).filter((e) => e[0] > frame.tick));
  events.length = 0;
  t0 = performance.now();
  kf.restore(frame);
  const restoreMs = performance.now() - t0;
  const at = ticks();
  runTo(Infinity);
  const got = JSON.stringify(events.filter((e) => e[0] > frame.tick));
  const same = got === expect && health() === straight.health && ticks() === straight.total && M._hwengine_HW_GameState() === straight.state;
  ok &&= same && at === frame.tick;
  console.log(`resume from ${frame.tick} (restore ${restoreMs.toFixed(0)} ms, ticks after restore ${at}): ${same ? 'identical to the straight run' : 'DIFFERENT'} (${events.length} events, end ${ticks()})`);
}
process.exit(ok ? 0 : 1);
