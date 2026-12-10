// node turns.mjs <demo.hwd>: runs the demo headless and prints the turn summary the page would build
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { parseDemo } from '../../demo/hwd.js';
import { buildTurns, computeStats } from '../../demo/analysis.js';
const require = createRequire(import.meta.url);
const create = require('../../demo/engine/hwengine.js');
globalThis.self = globalThis;
await import('../../demo/mount.js');
const root = new URL('../../demo/', import.meta.url);
const demo = fs.readFileSync(process.argv[2]);
const events = []; let M;
M = await create({ print() {}, printErr() {}, onHWEvent: (k, a, b, c, d) => events.push([M._hwengine_HW_GameTicks(), k, a, b, c, d]) });
hwMountData(M, JSON.parse(fs.readFileSync(new URL('data/hwdata.json', root))), new Uint8Array(fs.readFileSync(new URL('data/hwdata.bin', root))));
M.FS.writeFile('/demo.hwd', demo);
M._hw_headless();
M.callMain(['/demo.hwd', '--prefix', '/Data', '--user-prefix', '/user', '--stats-only', '--nosound', '--nomusic']);
for (let i = 0; i < 10 && M._hwengine_HW_GameState() < 2; i++) M._hwengine_HW_Frame(0);
while (M._hwengine_HW_GameState() === 2) { const b = M._hwengine_HW_GameTicks(); M._hwengine_HW_Advance(20000); if (M._hwengine_HW_GameTicks() === b) break; }
const health = new Map();
for (let t = 0; t < 8; t++) for (let i = 0; i < 8; i++) { const hp = M._hwengine_HW_HogHealth(t * 16 + i); if (hp >= 0) health.set(t * 16 + i, hp); }
const info = parseDemo(new Uint8Array(demo));
const turns = buildTurns(events, info);
const stats = computeStats(events, turns, info, health, M._hwengine_HW_GameTicks());
const old = buildTurns(events.filter((e) => e[1] !== 10), info);   // what an analysis from before event 10 gives
console.log(JSON.stringify({
  turns: turns.length, placement: turns.filter((t) => t.placement).length, played: stats.turns,
  firstPlayed: turns.find((t) => !t.placement)?.tick, placementByFallback: old.filter((t) => t.placement).length,
  sameAsFallback: old.every((t, i) => t.placement === turns[i].placement),
  teamTurns: stats.teams.map((t) => `${t.label}:${t.turns}`), winners: stats.winners.map((t) => t.label),
  kills: stats.teams.map((t) => `${t.label}: ${t.kills} kills, ${t.waterKills} by water (${t.drowned} hp), ${t.dealtEnemy} dmg`),
  deaths: stats.deaths.map((d) => `#${d.turn} ${d.hog}<-${d.killer}${d.waterRose ? " water rose" : d.drowned ? ` drowned ${d.lost}hp` : ""}`),
}));
