// node bots.mjs [engine dir] [seconds]: a game of bots against bots, headless. Prints how the game
// went and how long the engine took per step, since a bot's thinking happens inside a step.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { gameSetup } from '../../demo/mission.js';
const require = createRequire(import.meta.url);
const dir = path.resolve(process.argv[2] || new URL('../../demo/engine/', import.meta.url).pathname);
const create = require(path.join(dir, 'hwengine.js'));
globalThis.self = globalThis;
await import('../../demo/mount.js');
const root = new URL('../../demo/', import.meta.url);
const log = [], events = [];
let M;
M = await create({ locateFile: (p) => path.join(dir, p), print: (s) => log.push(s), printErr: (s) => log.push(s), onHWEvent: (k, a, b, c, d) => events.push([M._hwengine_HW_GameTicks(), k, a, b, c, d]) });
hwMountData(M, JSON.parse(fs.readFileSync(new URL('data/hwdata.json', root))), new Uint8Array(fs.readFileSync(new URL('data/hwdata.bin', root))));
M.FS.writeFile('/game.hws', gameSetup({ theme: 'Nature', teams: [{ kind: 'bot', level: 5 }, { kind: 'bot', level: 3 }], seed: '{bots-test}' }));
M._hw_headless();
M.callMain(['/game.hws', '--prefix', '/Data', '--user-prefix', '/user', '--stats-only', '--nosound', '--nomusic']);
for (let i = 0; i < 20 && M._hwengine_HW_GameState() < 2; i++) M._hwengine_HW_Frame(0);
console.log('state after start:', M._hwengine_HW_GameState());
const seconds = Number(process.argv[3] || 600), steps = [];
let t = 0;
for (; t < seconds * 1000 && M._hwengine_HW_GameState() === 2; t += 16) {
  const a = performance.now();
  if (M._hwengine_HW_Frame(16)) break;
  steps.push(performance.now() - a);
}
steps.sort((a, b) => a - b);
const turns = events.filter((e) => e[1] === 1).length, dmg = events.filter((e) => e[1] === 3 && !e[5]).reduce((a, e) => a + e[4], 0), deaths = events.filter((e) => e[1] === 3 && e[5]).length;
const hp = []; for (let i = 0; i < 2; i++) for (let h = 0; h < 4; h++) hp.push(M._hwengine_HW_HogHealth(i * 16 + h));
console.log(`played ${Math.round(M._hwengine_HW_GameTicks() / 1000)} s of game: state ${M._hwengine_HW_GameState()}, ${turns} turns, ${events.filter((e) => e[1] === 2).length} weapons used, ${dmg} damage, ${deaths} deaths, health ${hp.join(' ')}`);
console.log(`step time ms: median ${steps[steps.length >> 1].toFixed(2)}, 99% ${steps[Math.floor(steps.length * 0.99)].toFixed(1)}, max ${steps[steps.length - 1].toFixed(0)}; steps over 100 ms: ${steps.filter((x) => x > 100).length}, over 500 ms: ${steps.filter((x) => x > 500).length}`);
if (process.argv[4]) console.log(log.slice(-15).join('\n'));
