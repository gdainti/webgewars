// node missions.mjs [engine dir]: starts every challenge, scenario and campaign mission headless,
// without a player, and prints which of them get going (the game runs and time passes) and what
// they asked the page to keep or to give back (high scores, campaign progress).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { missionSetup } from '../../demo/mission.js';
const require = createRequire(import.meta.url);
const dir = path.resolve(process.argv[2] || new URL('../../demo/engine/', import.meta.url).pathname);
const create = require(path.join(dir, 'hwengine.js'));
globalThis.self = globalThis;
await import('../../demo/mount.js');
const root = new URL('../../demo/', import.meta.url);
const index = JSON.parse(fs.readFileSync(new URL('data/hwdata.json', root))), blob = new Uint8Array(fs.readFileSync(new URL('data/hwdata.bin', root)));
const scripts = index.map((x) => x[0]).filter((p) => /^Missions\/(Challenge|Scenario|Campaign\/[^/]+)\/.*\.lua$/.test(p) && !p.endsWith('global_functions.lua'));
const out = {};
for (const script of scripts) {
  const log = [], asked = new Set(), kept = new Map();
  let verdict;
  try {
    const M = await create({ locateFile: (p) => path.join(dir, p), print: (s) => log.push(s), printErr: (s) => log.push(s),
      hwGetVar: (kind, name) => { asked.add(name); return kept.get(name) ?? ''; }, hwSetVar: (kind, name, value) => kept.set(name, value) });
    hwMountData(M, index, blob);
    M.FS.writeFile('/mission.hws', missionSetup(script));
    M._hw_headless();
    M.callMain(['/mission.hws', '--prefix', '/Data', '--user-prefix', '/user', '--stats-only', '--nosound', '--nomusic']);
    for (let i = 0; i < 20 && M._hwengine_HW_GameState() < 2; i++) M._hwengine_HW_Frame(0);
    const started = M._hwengine_HW_GameState();
    for (let i = 0; i < 100 && M._hwengine_HW_GameState() === 2; i++) M._hwengine_HW_Frame(100);
    const ticks = M._hwengine_HW_GameTicks();
    const bad = log.filter((l) => /error|attempt to|nil value|cannot|not found/i.test(l) && !/random\(0\)/.test(l)).slice(0, 2).join(' | ');
    verdict = started === 2 && ticks > 5000 ? 'ok' : `no: state ${started}, ${ticks} ticks`;
    if (bad) verdict += ` — ${bad.slice(0, 160)}`;
  } catch (e) { verdict = `no: ${String(e.message || e).slice(0, 120)} — ${log.slice(-2).join(' | ').slice(0, 160)}`; }
  out[script] = verdict;
  console.log(`${verdict.startsWith('ok') ? 'OK ' : 'NO '} ${script.replace('Missions/', '')}${verdict === 'ok' ? '' : '  ' + verdict}${asked.size ? `  [asked: ${[...asked].slice(0, 6).join(', ')}]` : ''}${kept.size ? `  [kept: ${[...kept].slice(0, 4).map(([k, v]) => k + '=' + v).join(', ')}]` : ''}`);
}
process.exit(0);
