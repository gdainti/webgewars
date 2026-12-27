#!/usr/bin/env node
// Upload a folder of demo files to a webgewars server, the way the page's "Add demos…" does, without a
// message to the events chat about each one. Games the server already has (the same file, or another
// player's recording of the same game) are skipped by the server itself.
// usage: node tools/upload-demos.mjs <server url, e.g. http://localhost:5036> <folder>...
import fs from 'node:fs';
import path from 'node:path';

const [base, ...folders] = process.argv.slice(2);
if (!base || !folders.length) { console.error('usage: upload-demos.mjs <server url> <folder>...'); process.exit(2); }

// Demo files are named like 2026-11-08_23-30_<revision>.59.hwd; the date there is when the game was played
function dateOf(file) {
  const m = /(\d{4})-(\d{2})-(\d{2})[_ ](\d{2})-(\d{2})/.exec(path.basename(file));
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : fs.statSync(file).mtimeMs;
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : /\.hwd$/i.test(e.name) ? [path.join(d, e.name)] : []);
const files = folders.flatMap(walk).sort((a, b) => dateOf(a) - dateOf(b));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tally = {};
for (const [i, f] of files.entries()) {
  const q = new URLSearchParams({ name: path.basename(f), date: String(Math.round(dateOf(f))), quiet: '1' });
  let res, body;
  for (;;) {
    res = await fetch(`${base}/api/demos?${q}`, { method: 'POST', body: fs.readFileSync(f), headers: { 'content-type': 'application/octet-stream' } });
    body = await res.json().catch(() => ({}));
    if (res.status !== 429) break;
    console.log('the server asks to slow down; waiting a minute');
    await sleep(60_000);
  }
  const what = res.status === 201 ? 'added' : body.duplicate ? 'same game already there' : body.rejected ? 'rejected before'
    : res.ok ? 'already there' : `error ${res.status}: ${body.error || ''}`;
  tally[what] = (tally[what] || 0) + 1;
  console.log(`${i + 1}/${files.length} ${path.basename(f)}: ${what}`);
}
console.log(tally);
