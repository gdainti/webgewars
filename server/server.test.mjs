// node --test server/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './index.mjs';

// a minimal demo: length-prefixed records
function demoBytes(seed = 'abc') {
  const recs = ['TD', `eseed {${seed}}`, 'etheme Nature', 'escript Scripts/Multiplayer/The_Specialists.lua',
    'eaddteam 0123 16712196 Reds', 'eowner alice', 'eaddhh 0 100 Hog A', 'eaddteam 0456 2146048 Blues', 'eaddhh 0 100 Hog B'];
  return Buffer.concat(recs.map((r) => Buffer.concat([Buffer.from([Buffer.byteLength(r)]), Buffer.from(r)])));
}

async function start(more = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'webgewars-test-'));
  const sent = [];
  const { server } = await createApp({ dataDir, notify: async (t) => { sent.push(t); }, log() {}, adminToken: 'secret-token', ...more });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, sent, dataDir, close: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }) };
}

const goodAnalysis = { analysis: { events: [[10, 1, 0, 0, 0, 0]], health: [[0, 50]], totalTicks: 1000 },
  summary: { winners: [0], finished: true, turns: 1, duration: 1000 }, thumb: 'data:image/png;base64,AAAA' };

test('a demo is stored once and listed', async () => {
  const s = await start();
  try {
    const up = () => fetch(`${s.base}/api/demos?name=${encodeURIComponent('2026-11-08_23-30_x.59.hwd')}&date=1000`, { method: 'POST', body: demoBytes() });
    const a = await up(); assert.equal(a.status, 201);
    const first = await a.json(); assert.equal(first.created, true);
    assert.deepEqual(first.demo.teams.map((t) => t.name), ['Reds', 'Blues']);
    assert.equal(first.demo.script, 'The Specialists');
    const b = await up(); assert.equal(b.status, 200);
    assert.equal((await b.json()).created, false);
    const list = await (await fetch(`${s.base}/api/demos`)).json();
    assert.equal(list.length, 1);
    const file = Buffer.from(await (await fetch(`${s.base}/api/demos/${first.demo.id}/file`)).arrayBuffer());
    assert.deepEqual(file, demoBytes());
  } finally { await s.close(); }
});

test('only the first analysis is kept', async () => {
  const s = await start();
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=a.hwd`, { method: 'POST', body: demoBytes('one') })).json();
    assert.equal((await fetch(`${s.base}/api/demos/${demo.id}/analysis`)).status, 404);
    const put = (body) => fetch(`${s.base}/api/demos/${demo.id}/analysis`, { method: 'PUT', body: JSON.stringify(body) });
    assert.equal((await put({ analysis: { events: 'x' } })).status, 400);
    assert.equal((await put({ ...goodAnalysis, thumb: 'javascript:alert(1)' })).status, 400);
    assert.equal((await put(goodAnalysis)).status, 200);
    assert.equal((await put(goodAnalysis)).status, 409);
    const got = await (await fetch(`${s.base}/api/demos/${demo.id}/analysis`)).json();
    assert.equal(got.totalTicks, 1000);
    const list = await (await fetch(`${s.base}/api/demos`)).json();
    assert.equal(list[0].analyzed, true);
    assert.deepEqual(list[0].summary.winners, [0]);
    // an analysis of a newer version replaces it; an error or the same version does not
    assert.equal((await put({ error: 'the engine stopped', version: 2 })).status, 409);
    const newer = { ...goodAnalysis, analysis: { ...goodAnalysis.analysis, totalTicks: 2000 }, version: 2 };
    assert.equal((await put(newer)).status, 200);
    assert.equal((await put(newer)).status, 409);
    assert.equal((await (await fetch(`${s.base}/api/demos/${demo.id}/analysis?v=2`)).json()).totalTicks, 2000);
    assert.equal((await (await fetch(`${s.base}/api/demos`)).json())[0].analysisVersion, 2);
  } finally { await s.close(); }
});

test('rejects files that are not demos, and paths outside the site', async () => {
  const s = await start();
  try {
    assert.equal((await fetch(`${s.base}/api/demos?name=x.hwd`, { method: 'POST', body: 'hello world' })).status, 422);
    assert.equal((await fetch(`${s.base}/server/index.mjs`)).status, 404);
    assert.equal((await fetch(`${s.base}/demo/%2e%2e/server/index.mjs`)).status, 404);
    assert.equal((await fetch(`${s.base}/demo.html`)).status, 200);
    assert.equal((await fetch(`${s.base}/healthz`)).status, 200);
  } finally { await s.close(); }
});

test('events become fixed messages', async () => {
  const s = await start();
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=game.hwd&visitor=ab12cd`, { method: 'POST', body: demoBytes('ev') })).json();
    const post = (body) => fetch(`${s.base}/api/events`, { method: 'POST', body: JSON.stringify(body) });
    assert.equal((await post({ type: 'playing', demo: demo.id, visitor: 'ab12cd' })).status, 202);
    assert.equal((await post({ type: 'closed', seconds: 125, demo: demo.id, visitor: 'ab12cd' })).status, 202);
    assert.equal((await post({ type: 'say', text: 'spam' })).status, 400);
    assert.equal((await post({ type: 'playing', demo: 'nope' })).status, 400);
    assert.deepEqual(s.sent, ['▶️ Demo playing: game.hwd (visitor ab12cd)', '🚪 Page closed by visitor ab12cd after 2 min, last demo: game.hwd']);
  } finally { await s.close(); }
});

test('screenshots are stored with their demo', async () => {
  const s = await start();
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=a.hwd`, { method: 'POST', body: demoBytes('shots') })).json();
    // a 1x1 PNG
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const url = `${s.base}/api/demos/${demo.id}/shots`;
    assert.deepEqual(await (await fetch(url)).json(), []);
    assert.equal((await fetch(`${url}?tick=1200`, { method: 'POST', body: 'not an image' })).status, 422);
    assert.equal((await fetch(`${url}?tick=-1`, { method: 'POST', body: png })).status, 400);
    const made = await fetch(`${url}?tick=65000`, { method: 'POST', body: png });
    assert.equal(made.status, 201);
    const { file } = await made.json();
    const list = await (await fetch(url)).json();
    assert.equal(list.length, 1);
    assert.equal(list[0].tick, 65000);
    assert.ok(Math.abs(list[0].addedAt - Date.now()) < 60000);
    const got = await fetch(`${url}/${file}`);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), png);
    assert.equal((await fetch(`${url}/..%2f..%2fdemos%2f${demo.id}.hwd`)).status, 404);
  } finally { await s.close(); }
});

test('videos are stored with their demo and served in ranges', async () => {
  const s = await start();
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=a.hwd`, { method: 'POST', body: demoBytes('videos') })).json();
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(5000, 7)]);
    const url = `${s.base}/api/demos/${demo.id}/videos`;
    assert.equal((await fetch(`${url}?tick=10&seconds=3`, { method: 'POST', body: 'plain text, not a video' })).status, 422);
    assert.equal((await fetch(`${url}?tick=10`, { method: 'POST', body: webm })).status, 400);
    const made = await fetch(`${url}?tick=655000&seconds=42`, { method: 'POST', body: webm });
    assert.equal(made.status, 201);
    const { file } = await made.json();
    const list = await (await fetch(url)).json();
    assert.equal(list.length, 1);
    assert.deepEqual([list[0].tick, list[0].seconds], [655000, 42]);
    const whole = await fetch(`${url}/${file}`);
    assert.equal(whole.headers.get('content-type'), 'video/webm');
    assert.deepEqual(Buffer.from(await whole.arrayBuffer()), webm);
    const part = await fetch(`${url}/${file}`, { headers: { Range: 'bytes=2-5' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes 2-5/${webm.length}`);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), webm.subarray(2, 6));
    assert.equal((await fetch(`${url}/${file}`, { headers: { Range: 'bytes=999999-' } })).status, 416);
    const media = await (await fetch(`${s.base}/api/media`)).json();
    assert.deepEqual(media.map((m) => [m.demo, m.shots.length, m.videos.length]), [[demo.id, 0, 1]]);
    // nothing half-written is left behind or listed
    const dir = path.join(s.dataDir, 'videos', demo.id);
    assert.deepEqual((await fs.readdir(dir)).filter((f) => f.endsWith('.part')), []);
  } finally { await s.close(); }
});

test('a demo carries its row of the games table, and none when there is no table', async () => {
  const s = await start();
  try {
    const made = await (await fetch(`${s.base}/api/demos?name=a.hwd`, { method: 'POST', body: demoBytes('table') })).json();
    assert.equal(made.demo.table, null);
    assert.equal((await (await fetch(`${s.base}/api/demos`)).json())[0].table, null);
  } finally { await s.close(); }
});

test('a short game nobody won is dropped and not taken again', async () => {
  const s = await start();
  try {
    const up = (seed) => fetch(`${s.base}/api/demos?name=${seed}.hwd`, { method: 'POST', body: demoBytes(seed) });
    const put = (id, body) => fetch(`${s.base}/api/demos/${id}/analysis`, { method: 'PUT', body: JSON.stringify(body) });
    const summary = (o) => ({ ...goodAnalysis, summary: { winners: [], finished: false, turns: 2, duration: 120000, ...o } });
    const short = (await (await up('short')).json()).demo, long = (await (await up('long')).json()).demo, won = (await (await up('won')).json()).demo;
    await fetch(`${s.base}/api/demos/${short.id}/shots?tick=5`, { method: 'POST', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
    assert.deepEqual(await (await put(short.id, summary())).json(), { removed: true });
    assert.equal((await put(long.id, summary({ duration: 1500000 }))).status, 200);          // unfinished but long: kept
    assert.ok((await (await put(won.id, summary({ winners: [1], finished: true }))).json()).demo);   // short but won: kept
    const list = await (await fetch(`${s.base}/api/demos`)).json();
    assert.deepEqual(list.map((d) => d.id).sort(), [long.id, won.id].sort());
    assert.deepEqual((await fs.readdir(path.join(s.dataDir, 'demos'))).filter((f) => f.startsWith(short.id)), []);
    assert.equal((await fetch(`${s.base}/api/demos/${short.id}/file`)).status, 404);
    await assert.rejects(fs.stat(path.join(s.dataDir, 'shots', short.id)));
    assert.deepEqual(await (await up('short')).json(), { created: false, rejected: true });
    // a small file the engine cannot replay goes the same way
    const broken = (await (await up('broken')).json()).demo;
    assert.deepEqual(await (await put(broken.id, { error: 'the engine stopped responding' })).json(), { removed: true });
  } finally { await s.close(); }
});

test('a quiet upload is stored without a message to the events chat', async () => {
  const s = await start();
  try {
    const made = await fetch(`${s.base}/api/demos?name=q.hwd&quiet=1`, { method: 'POST', body: demoBytes('quiet') });
    assert.equal(made.status, 201);
    await new Promise((r) => setTimeout(r, 5600));
    assert.deepEqual(s.sent, []);
  } finally { await s.close(); }
});

test('game data keeps its tag across deployments and may be cached for good by that tag', async () => {
  const s = await start();
  try {
    const url = `${s.base}/demo/engine/package.json`;
    const head = await fetch(url, { method: 'HEAD' });
    const tag = head.headers.get('etag');
    assert.match(tag, /^"[0-9a-f]{32}"$/);
    assert.equal(head.headers.get('cache-control'), 'no-cache');
    assert.equal((await fetch(url, { headers: { 'If-None-Match': tag } })).status, 304);
    const kept = await fetch(`${url}?v=${tag.slice(1, -1)}`);
    assert.match(kept.headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(`${url}?v=other`)).headers.get('cache-control'), 'no-cache');
  } finally { await s.close(); }
});

test('only the owner deletes a game, and it stays deleted', async () => {
  const s = await start();
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=d.hwd`, { method: 'POST', body: demoBytes('del') })).json();
    const del = (token) => fetch(`${s.base}/api/demos/${demo.id}`, { method: 'DELETE', headers: token ? { 'X-Admin-Token': token } : {} });
    assert.equal((await del()).status, 403);
    assert.equal((await del('guess')).status, 403);
    assert.equal((await (await fetch(`${s.base}/api/demos`)).json()).length, 1);
    assert.deepEqual(await (await del('secret-token')).json(), { removed: true });
    assert.equal((await (await fetch(`${s.base}/api/demos`)).json()).length, 0);
    assert.deepEqual(await (await fetch(`${s.base}/api/demos?name=d.hwd`, { method: 'POST', body: demoBytes('del') })).json(), { created: false, rejected: true });
  } finally { await s.close(); }
});

test('media is deleted by whoever made it, or by the owner', async () => {
  const s = await start();
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=m.hwd`, { method: 'POST', body: demoBytes('mine') })).json();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const url = `${s.base}/api/demos/${demo.id}/shots`;
    const key = (k) => ({ 'X-Media-Key': k });
    const a = await (await fetch(`${url}?tick=5`, { method: 'POST', body: png, headers: key('aaaaaaaaaaaaaaaaaaaa') })).json();
    const b = await (await fetch(`${url}?tick=6`, { method: 'POST', body: png, headers: key('bbbbbbbbbbbbbbbbbbbb') })).json();
    const old = await (await fetch(`${url}?tick=7`, { method: 'POST', body: png })).json();
    assert.equal(a.mine, true);
    assert.deepEqual((await (await fetch(url, { headers: key('aaaaaaaaaaaaaaaaaaaa') })).json()).map((x) => !!x.mine), [true, false, false]);
    assert.deepEqual((await (await fetch(url)).json()).map((x) => !!x.mine), [false, false, false]);
    const del = (file, headers) => fetch(`${url}/${file}`, { method: 'DELETE', headers });
    assert.equal((await del(b.file, key('aaaaaaaaaaaaaaaaaaaa'))).status, 403);       // someone else's
    assert.equal((await del(old.file, key('aaaaaaaaaaaaaaaaaaaa'))).status, 403);     // nobody's
    assert.equal((await del(a.file)).status, 403);
    assert.equal((await del(a.file, key('aaaaaaaaaaaaaaaaaaaa'))).status, 200);
    assert.equal((await del(old.file, { 'X-Admin-Token': 'secret-token' })).status, 200);
    assert.deepEqual((await (await fetch(url)).json()).map((x) => x.file), [b.file]);
    assert.equal((await fetch(`${url}/${b.file}`)).status, 200);
  } finally { await s.close(); }
});

const until = async (fn) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timed out'); };

test('the server works a game out itself and says so while it is pending', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const s = await start({ analyze: async () => { await gate; return { analysis: goodAnalysis.analysis, summary: goodAnalysis.summary, thumb: goodAnalysis.thumb }; } });
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=a.hwd`, { method: 'POST', body: demoBytes('srv') })).json();
    assert.equal(demo.pending, true);
    release();
    const done = await until(async () => { const l = await (await fetch(`${s.base}/api/demos`)).json(); return l[0].analyzed && l[0]; });
    assert.equal(done.pending, false);
    assert.deepEqual(done.summary.winners, [0]);
    assert.equal((await (await fetch(`${s.base}/api/demos/${demo.id}/analysis`)).json()).totalTicks, 1000);
  } finally { await s.close(); }
});

test('a game the engine cannot replay is remembered as failed; an engine that cannot run leaves it to the browsers', async () => {
  const failing = await start({ analyze: async () => { throw Object.assign(new Error('Desync detected'), { log: ['a', 'b'] }); } });
  try {
    // big enough to be kept: a small file that cannot be replayed is dropped
    await fetch(`${failing.base}/api/demos?name=a.hwd`, { method: 'POST', body: Buffer.concat([demoBytes('bad'), Buffer.alloc(12000)]) });
    const m = await until(async () => { const l = await (await fetch(`${failing.base}/api/demos`)).json(); return l[0] && l[0].error && l[0]; });
    assert.equal(m.error.message, 'Desync detected');
    assert.equal(m.pending, false);
  } finally { await failing.close(); }
  const none = await start({ analyze: async () => { throw Object.assign(new Error('killed'), { unavailable: true }); } });
  try {
    await fetch(`${none.base}/api/demos?name=a.hwd`, { method: 'POST', body: demoBytes('oom') });
    const m = await until(async () => { const l = await (await fetch(`${none.base}/api/demos`)).json(); return l[0] && !l[0].pending && l[0]; });
    assert.equal(m.error, null);
    assert.equal(m.analyzed, false);
    // …and a browser's analysis is taken as before
    assert.equal((await fetch(`${none.base}/api/demos/${m.id}/analysis`, { method: 'PUT', body: JSON.stringify(goodAnalysis) })).status, 200);
  } finally { await none.close(); }
});

test('the release a demo was recorded with picks the engine; one without an engine here is kept and waits', async () => {
  const asked = [];
  const s = await start({ analyze: async (file, bytes, protocol) => { asked.push(protocol); return { ...goodAnalysis, protocol: protocol ?? 55 }; } });
  try {
    const up = (name, seed) => fetch(`${s.base}/api/demos?name=${encodeURIComponent(name)}`, { method: 'POST', body: demoBytes(seed) }).then((r) => r.json());
    const old = await up('2019-01-03_22-39_13337-bb074fa5c532.55.hwd', 'p55');
    assert.equal(old.demo.protocol, 55);
    const none = await up('2015-06-20_20-57_10715-dd5e2427b3b2.49.hwd', 'p49');
    assert.equal(none.demo.protocol, 49);
    assert.equal(none.demo.pending, false);   // no engine for 0.9.21: not worked out, not failed
    const named = await up('Snow Epic Battle.hwd', 'pnone');
    assert.equal(named.demo.protocol, null);  // the name does not say: the analysis finds out
    const list = await until(async () => { const l = await (await fetch(`${s.base}/api/demos`)).json(); return l.filter((m) => m.analyzed).length === 2 && l; });
    assert.deepEqual(asked.sort(), [55, null].sort());
    assert.equal(list.find((m) => m.id === named.demo.id).protocol, 55);
    const waiting = list.find((m) => m.id === none.demo.id);
    assert.equal(waiting.analyzed, false); assert.equal(waiting.error, null);
  } finally { await s.close(); }
});

// players' moves (records with a two-byte tick at the end), as many as `count`, the first one `first`
function moves(count, first = 'L') {
  return Buffer.concat(Array.from({ length: count }, (_, k) => Buffer.from([3, (k ? 'R' : first).charCodeAt(0), 0, k + 1])));
}

test('the same game recorded by another player is not stored twice', async () => {
  const s = await start();
  try {
    const first = await (await fetch(`${s.base}/api/demos?name=a.59.hwd`, { method: 'POST', body: Buffer.concat([demoBytes('same'), moves(30)]) })).json();
    // another recording of that game: other bytes (a keepalive and chat of its own), the same seed
    // and moves, and it ends earlier
    const other = Buffer.concat([demoBytes('same'), Buffer.from([3, 0x2b, 0, 0]), moves(20), Buffer.from([2, 0x73, 0x41])]);
    const r = await (await fetch(`${s.base}/api/demos?name=b.59.hwd`, { method: 'POST', body: other })).json();
    assert.equal(r.created, false); assert.equal(r.duplicate, true); assert.equal(r.demo.id, first.demo.id);
    assert.equal((await (await fetch(`${s.base}/api/demos`)).json()).length, 1);
  } finally { await s.close(); }
});

test('a later game in the same room has the same seed but other moves: it is stored', async () => {
  const s = await start();
  try {
    await fetch(`${s.base}/api/demos?name=a.59.hwd`, { method: 'POST', body: Buffer.concat([demoBytes('room'), moves(30)]) });
    const r = await (await fetch(`${s.base}/api/demos?name=b.59.hwd`, { method: 'POST', body: Buffer.concat([demoBytes('room'), moves(30, 'U')]) })).json();
    assert.equal(r.created, true);
    assert.equal((await (await fetch(`${s.base}/api/demos`)).json()).length, 2);
  } finally { await s.close(); }
});

test("a team with no owner recorded gets its player's nick from other games with that player's id", async () => {
  const s = await start();
  const rec = (rs) => Buffer.concat(rs.map((r) => Buffer.concat([Buffer.from([Buffer.byteLength(r)]), Buffer.from(r)])));
  const game = (seed, teams) => rec(['TD', `eseed {${seed}}`, 'etheme Nature', ...teams.flatMap(([id, name, owner]) => [`eaddteam ${id} 16712196 ${name}`, ...(owner ? [`eowner ${owner}`] : []), 'eaddhh 0 100 Hog'])]);
  const up = (name, bytes) => fetch(`${s.base}/api/demos?name=${name}`, { method: 'POST', body: bytes }).then((r) => r.json());
  try {
    // an old release's file: the recording player's own team has no owner
    const old = await up('old.55.hwd', game('s1', [['aaaa', 'O O O O O', ''], ['bbbb', 'Blues', 'bob'], ['cccc', 'Greens', '']]));
    assert.equal(old.demo.teams[0].owner, '');
    // another player's file names him, with another team of his
    await up('new.59.hwd', game('s2', [['aaaa', 'Reds', 'arond'], ['bbbb', 'Blues', 'bob'], ['cccc', 'X', 'one'], ['dddd', 'Y', 'z']]));
    await up('more.59.hwd', game('s3', [['cccc', 'X', 'two'], ['bbbb', 'Blues', 'bob']]));
    const list = await (await fetch(`${s.base}/api/demos`)).json();
    const teams = list.find((m) => m.id === old.demo.id).teams;
    assert.equal(teams[0].owner, 'arond');   // filled in from his id
    assert.equal(teams[1].owner, 'bob');     // recorded: kept
    assert.equal(teams[2].owner, '');        // that id had two nicks: left alone
  } finally { await s.close(); }
});

test("one person's nicks and team name count as one player (demo/players.js)", async () => {
  const { playerLabels } = await import('../demo/hwd.js');
  const { ownerOf } = await import('../demo/players.js');
  const game = [{ name: 'DOTA team', owner: 'Elder' }, { name: 'O O O O O', owner: '' }, { name: 'X', owner: 'bob' }];
  assert.deepEqual(playerLabels(game, true), ['NotToday', 'Arond', 'bob']);   // the winner filter
  assert.deepEqual(playerLabels(game), ['Elder', 'O O O O O', 'bob']);         // a game shows what it recorded
  // one person with two teams in a game (two nicks, or one nick twice): the filter names the person,
  // the game tells the teams apart by their names
  assert.deepEqual(playerLabels([{ name: 'DOTA team', owner: 'Elder' }, { name: 'X', owner: 'not today' }], true), ['NotToday', 'NotToday']);
  const twice = [{ name: 'AOW Heroes', owner: 'Arond' }, { name: 'O O O O O', owner: 'Arond' }];
  assert.deepEqual([playerLabels(twice, true), playerLabels(twice)], [['Arond', 'Arond'], ['AOW Heroes', 'O O O O O']]);
  assert.equal(ownerOf({ name: 'Reds', owner: 'NotToday4' }), 'NotToday');
  assert.equal(ownerOf({ name: 'Reds', owner: '' }), '');
  assert.equal(ownerOf({ name: 'Reds', owner: 'FreeWind' }), 'FreeWind');
});

test("a recording's own page carries the preview tags a chat needs, and its picture", async () => {
  const s = await start();
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=2026-11-08_22-10_15000-aabbccddeeff.59.hwd`, { method: 'POST', body: demoBytes('share') })).json();
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(100, 7)]);
    const { file } = await (await fetch(`${s.base}/api/demos/${demo.id}/videos?tick=125000&seconds=12`, { method: 'POST', body: webm })).json();
    const stamp = /^\d{10}-\d{5}-([0-9a-z]+)/.exec(file)[1];
    const page = await fetch(`${s.base}/v-${demo.id.slice(0, 16)}-${stamp}`, { headers: { 'X-Forwarded-Proto': 'https' } });
    const site = `https://${new URL(s.base).host}`.replace(/[.]/g, '\\.');
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, new RegExp(`<meta property="og:video" content="${site}/api/demos/${demo.id}/videos/${file}">`));
    assert.match(html, new RegExp(`<meta property="og:image" content="${site}/v-${demo.id.slice(0, 16)}-${stamp}.png">`));
    assert.match(html, /og:title" content="Hedgewars · The Specialists · Nature — 2:05 into the game"/);
    assert.match(html, /#g=[0-9a-f]{16}&amp;t=125"/);
    // no screenshot and no analysis yet: no picture, but the page stands
    assert.equal((await fetch(`${s.base}/v-${demo.id.slice(0, 16)}-${stamp}.png`)).status, 404);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    await fetch(`${s.base}/api/demos/${demo.id}/shots?tick=120000`, { method: 'POST', body: png });
    const pic = await fetch(`${s.base}/v-${demo.id.slice(0, 16)}-${stamp}.png`);
    assert.deepEqual([pic.status, pic.headers.get('content-type')], [200, 'image/png']);
    assert.equal((await fetch(`${s.base}/v-${demo.id.slice(0, 16)}-zzzzzzzz`)).status, 404);
    assert.equal((await fetch(`${s.base}/v-0000000000000000-${stamp}`)).status, 404);
    // a screenshot's own page: the screenshot is the preview picture
    const shotFile = (await (await fetch(`${s.base}/api/demos/${demo.id}/shots`)).json())[0].file;
    const shotPage = await (await fetch(`${s.base}/p-${demo.id.slice(0, 16)}-${/^\d{10}-([0-9a-z]+)/.exec(shotFile)[1]}`, { headers: { 'X-Forwarded-Proto': 'https' } })).text();
    assert.match(shotPage, new RegExp(`<meta property="og:image" content="${site}/api/demos/${demo.id}/shots/${shotFile}">`));
    assert.match(shotPage, /2:00 into the game/);
  } finally { await s.close(); }
});

test("a game's own page previews it and goes on to the game in the player", async () => {
  const s = await start();
  try {
    const { demo } = await (await fetch(`${s.base}/api/demos?name=2026-11-08_22-10_15000-aabbccddeeff.59.hwd`, { method: 'POST', body: demoBytes('gamepage') })).json();
    const page = await fetch(`${s.base}/g-${demo.id.slice(0, 16)}`, { headers: { 'X-Forwarded-Proto': 'https' } });
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /og:title" content="Hedgewars · The Specialists · Nature — 08\.11\.2026"/);
    assert.match(html, new RegExp(`location\\.replace\\("https://[^"]+/demo\\.html#g=${demo.id.slice(0, 16)}"\\)`));
    // no analysis yet: no thumbnail
    assert.equal((await fetch(`${s.base}/g-${demo.id.slice(0, 16)}.png`)).status, 404);
    assert.equal((await fetch(`${s.base}/g-0000000000000000`)).status, 404);
  } finally { await s.close(); }
});
