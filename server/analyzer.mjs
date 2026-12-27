// Works a demo out on the server: the engine replays it in a process of its own (analyze-child.mjs)
// and what it reports becomes the analysis, the summary and the map thumbnail that a browser would
// otherwise have to make and send in.
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDemo } from '../demo/hwd.js';
import { buildTurns, computeStats, dropRefused, ANALYSIS_VERSION } from '../demo/analysis.js';
import { DEFAULT_PROTOCOL, DETECT_ORDER, releaseName } from '../demo/versions.js';

export { ANALYSIS_VERSION };
const CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'analyze-child.mjs');

// A game is given up when the engine says nothing for this long (it hangs on some demos).
const SILENCE_MS = 120_000;

/**
 * analyze(demoPath, bytes, protocol) resolves to { analysis, summary, thumb, protocol }.
 * protocol picks the engine (demo/versions.js); null when the file name does not say it: then the
 * engines are tried in turn, and the first one that plays the game through without a desync is
 * the one (a wrong engine stops at the start, or its checksums differ at the first turn's end).
 * It rejects with an error whose .unavailable is true when the engine could not be run at all here
 * (the process was killed, as when the machine is short of memory): that says nothing about the game.
 */
export function createAnalyzer({ child = CHILD, silence = SILENCE_MS } = {}) {
  function run(demoPath, protocol) {
    return new Promise((resolve, reject) => {
      let proc, settled = false, timer = null, hung = false;
      const finish = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); try { proc.kill('SIGKILL'); } catch { /* gone */ } fn(v); };
      const watch = () => { clearTimeout(timer); timer = setTimeout(() => { hung = true; finish(reject, Object.assign(new Error('the engine stopped responding'), { log: [] })); }, silence); };
      try { proc = fork(child, [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [] }); }
      catch (e) { return reject(Object.assign(new Error(`cannot start the engine: ${e.message}`), { unavailable: true })); }
      try { os.setPriority(proc.pid, 10); } catch { /* not allowed: runs at normal priority */ }
      watch();
      proc.on('message', (m) => {
        if (m.progress != null) return watch();
        if (m.error) return finish(reject, Object.assign(new Error(m.error), { log: m.log || [] }));
        finish(resolve, m);
      });
      proc.on('error', (e) => finish(reject, Object.assign(new Error(`cannot run the engine: ${e.message}`), { unavailable: true })));
      proc.on('exit', (code, signal) => {
        if (hung) return;
        finish(reject, Object.assign(new Error(`the engine process ended (${signal || 'code ' + code})`), { unavailable: true }));
      });
      proc.send({ demo: demoPath, protocol });
    });
  }

  function result(m, bytes, protocol) {
    try {
      const info = parseDemo(bytes), { health, totalTicks } = m.analysis, events = dropRefused(m.analysis.events);
      const turns = buildTurns(events, info);
      const st = computeStats(events, turns, info, new Map(health), totalTicks);
      return {
        analysis: { events, health, totalTicks },
        // a demo that stops with several teams standing (players left, recording cut) has no winner
        summary: { winners: st.winners.length === 1 ? [st.winners[0].index] : [], finished: st.winners.length <= 1, turns: st.turns, duration: totalTicks },
        thumb: makeThumb(Buffer.from(m.preview, 'base64')),
        protocol,
      };
    } catch (e) { throw Object.assign(new Error(`could not read the engine's report: ${e.message}`), { log: [] }); }
  }

  return async function analyze(demoPath, bytes, protocol = DEFAULT_PROTOCOL) {
    if (protocol != null) return result(await run(demoPath, protocol), bytes, protocol);
    let first = null;
    for (const p of DETECT_ORDER) {
      try {
        const m = await run(demoPath, p);
        // played through, and no turn's checksum differed: this engine recorded it
        if (!m.desync && m.analysis.events.some((e) => e[1] === 1)) return result(m, bytes, p);
        first ??= Object.assign(new Error('Desync detected'), { log: [] });
      } catch (e) {
        if (e.unavailable) throw e;
        first ??= e;
      }
    }
    // most likely recorded by a release there is no engine for yet: .tried says which were tried
    throw Object.assign(new Error(`none of the engines here plays this demo (tried ${DETECT_ORDER.map(releaseName).join(', ')}): ${first.message}`), { log: first.log || [], tried: [...DETECT_ORDER] });
  };
}

// Map shape thumbnail from the engine's 256x128 land coverage map, as demo/player.js draws it:
// cropped to the rows that have land, in the page's colours.
export function makeThumb(preview) {
  let top = 0, bottom = 127;
  const rowHas = (y) => { for (let x = 0; x < 256; x++) if (preview[y * 256 + x] > 24) return true; return false; };
  while (top < 127 && !rowHas(top)) top++;
  while (bottom > top && !rowHas(bottom)) bottom--;
  top = Math.max(0, top - 4);
  const h = Math.max(32, bottom - top + 1);
  const raw = Buffer.alloc(h * (1 + 256 * 3));
  for (let y = 0; y < h; y++) {
    const row = y * (1 + 256 * 3);   // each row starts with its filter type, 0
    for (let x = 0; x < 256; x++) {
      const a = (preview[(top + y) * 256 + x] || 0) / 255, i = row + 1 + x * 3;
      raw[i] = 28 + a * 200; raw[i + 1] = 30 + a * 175; raw[i + 2] = 90 + a * 40;
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(256, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;   // 8 bits, RGB
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + png.toString('base64');
}

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}
