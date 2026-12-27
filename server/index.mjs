// Webgewars server: serves the site and keeps the shared library of demos.
// No npm dependencies (Node's own http, fs, crypto, zlib).
//
//   GET  /healthz
//   GET  /api/demos                  every stored demo (header facts, summary, thumbnail)
//   A game of under 5 minutes that nobody won is dropped once analyzed ({ removed: true }) and not
//   taken again ({ created: false, rejected: true }).
//   POST /api/demos?name=&date=      body: the .hwd file. Its sha256 is its id, so a demo that is
//                                    already stored is not stored (or analyzed) again
//   GET  /api/demos/:id/file         the .hwd file
//   GET  /api/demos/:id/analysis     the stored analysis
//   PUT  /api/demos/:id/analysis     the analysis a browser computed; only the first one is kept
//   GET  /api/demos/:id/shots        screenshots taken of this demo: [{ file, tick, addedAt }]
//   POST /api/demos/:id/shots?tick=  body: a PNG. Kept with the demo for everyone
//   GET  /api/demos/:id/shots/:file  the PNG
//   GET  /api/demos/:id/videos       recordings of this demo: [{ file, tick, seconds, addedAt }]
//   POST /api/demos/:id/videos?tick=&seconds=   body: a WebM file, written straight to disk
//   GET  /api/demos/:id/videos/:file the WebM (byte ranges supported, for seeking)
//   Each demo carries `table`: its row of the games table (sheet.mjs), or null.
//   GET  /api/media                  the screenshots and videos of all games, grouped by game: [{ demo, shots, videos }]
//   GET  /v-:game16-:stamp           a recording's own page to share (preview tags for chats), ….png its picture
//   GET  /p-:game16-:stamp           a screenshot's own page to share
//   GET  /api/seasons                the games table as seasons, standings and all-time numbers; null without a table
//   DELETE /api/demos/:id            the owner only (header X-Admin-Token = ADMIN_TOKEN): removes the game for good
//   DELETE /api/demos/:id/shots/:file, …/videos/:file   by the browser that made it (X-Media-Key) or the owner
//   POST /api/events                 facts for the events chat (see events.mjs)
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { parseDemo } from '../demo/hwd.js';
import { notifierFromEnv } from './notifier.mjs';
import { createEvents } from './events.mjs';
import { createTableSource, matchDemos, seasonsView } from './sheet.mjs';
import { demoFacts, digest, performance } from './digest.mjs';
import { createAnalyzer, ANALYSIS_VERSION } from './analyzer.mjs';
import { protocolFromName, isSupported, DEFAULT_PROTOCOL, DETECT_ORDER } from '../demo/versions.js';
import { movePrints, sameGame } from './samegame.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MAX_DEMO_BYTES = 4 * 1024 * 1024;
const MAX_ANALYSIS_BYTES = 3 * 1024 * 1024;
const MAX_DEMOS = 5000;
// Not kept: a game of under 5 minutes that nobody won (a false start, a game started again, players
// leaving), and a small file the engine cannot replay at all.
const SHORT_TICKS = 5 * 60_000, SMALL_BYTES = 10_000;
// A game whose release could not be found out (error.tried) is kept: an engine added later may play it.
const notWorthKeeping = (m) => (m.analyzed && m.summary
  ? m.summary.duration < SHORT_TICKS && m.summary.winners.length !== 1
  : !!m.error && !m.error.tried && m.size < SMALL_BYTES);
const MAX_SHOT_BYTES = 4 * 1024 * 1024;
const MAX_SHOTS_PER_DEMO = 200;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const MAX_VIDEOS_PER_DEMO = 30;

// what the site consists of; nothing else in the project folder is served
const STATIC_FILES = new Set(['/index.html', '/demo.html', '/port.html', '/favicon.png']);
const STATIC_DIRS = ['/src/', '/assets/', '/demo/'];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png',
  '.ttf': 'font/ttf', '.bin': 'application/octet-stream', '.ico': 'image/x-icon',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.wasm']);

// the games a player needs in a mode to be listed in its numbers
const MODE_MIN_GAMES = 3;
// … and the share of the mode's games
const MODE_MIN_SHARE = 0.1;

export async function createApp({ dataDir, notify = async () => {}, addressHeader = '', log = console.log, table = { get: async () => null }, adminToken = '', analyze = null } = {}) {
  const demoDir = path.join(dataDir, 'demos');
  const shotDir = path.join(dataDir, 'shots');
  await fsp.mkdir(demoDir, { recursive: true });
  await fsp.mkdir(shotDir, { recursive: true });
  const videoDir = path.join(dataDir, 'videos');
  await fsp.mkdir(videoDir, { recursive: true });

  // ---- library index, kept in memory and mirrored to <id>.meta.json
  const demos = new Map();
  for (const f of await fsp.readdir(demoDir)) {
    if (!f.endsWith('.meta.json')) continue;
    try {
      const meta = JSON.parse(await fsp.readFile(path.join(demoDir, f), 'utf8'));
      if (isId(meta.id)) demos.set(meta.id, meta);
    } catch (e) { log(`[demos] skipping unreadable ${f}: ${e.message}`); }
  }
  const file = (id, kind) => path.join(demoDir, `${id}.${kind}`);
  const saveMeta = (meta) => writeAtomic(file(meta.id, 'meta.json'), JSON.stringify(meta));
  // The release that recorded a game (protocol, see demo/versions.js) and its seed. Games stored
  // before these were kept were all 1.0.0 games; the seed is read from the file once.
  for (const meta of demos.values()) {
    let changed = false;
    if (meta.protocol === undefined) { meta.protocol = protocolFromName(meta.name) ?? DEFAULT_PROTOCOL; changed = true; }
    if (meta.seed === undefined) {
      try { meta.seed = parseDemo(new Uint8Array(await fsp.readFile(file(meta.id, 'hwd')))).seed || null; } catch { meta.seed = null; }
      changed = true;
    }
    // version 6 changed only games of older releases: a 1.0.0 game's analysis of version 5 is as good
    if (meta.analyzed && meta.analysisVersion === 5 && meta.protocol === DEFAULT_PROTOCOL) { meta.analysisVersion = 6; changed = true; }
    if (changed) await saveMeta(meta);
  }
  // The same game recorded by another player is another file (another id): it is found by its seed
  // and its players' moves (server/samegame.mjs) and not stored twice. The moves' prints are kept
  // here only, worked out from the stored files.
  const prints = new Map();
  for (const meta of demos.values()) {
    try { prints.set(meta.id, movePrints(new Uint8Array(await fsp.readFile(file(meta.id, 'hwd'))))); } catch { prints.set(meta.id, []); }
  }
  // Releases before 1.0.0 record no owner for the recording player's own teams, so in their own files
  // a player shows by a team's name. Every team of one player has the same id in the demo (the hash
  // in "addteam"), so the owner is filled in from games where that id's owner is recorded. An id
  // seen with more than one nick is left alone. The demo file itself is not changed.
  const playerIds = new Map();   // demo id -> each team's player id
  for (const meta of demos.values()) {
    try { playerIds.set(meta.id, parseDemo(new Uint8Array(await fsp.readFile(file(meta.id, 'hwd')))).teams.map((t) => t.player)); } catch { /* unreadable */ }
  }
  function fillOwners() {
    const nicks = new Map();
    for (const meta of demos.values()) (playerIds.get(meta.id) || []).forEach((p, i) => {
      const t = meta.teams[i];
      if (!t || !t.owner || t.ownerFromId) return;
      if (!nicks.has(p)) nicks.set(p, new Set());
      nicks.get(p).add(t.owner);
    });
    const changed = [];
    for (const meta of demos.values()) {
      let ch = false;
      (playerIds.get(meta.id) || []).forEach((p, i) => {
        const t = meta.teams[i], n = nicks.get(p);
        if (!t || (t.owner && !t.ownerFromId)) return;
        const owner = n && n.size === 1 ? [...n][0] : '';
        if (owner === t.owner) return;
        if (owner) { t.owner = owner; t.ownerFromId = true; } else { t.owner = ''; delete t.ownerFromId; }
        ch = true;
      });
      if (ch) { changed.push(meta); digests.delete(meta.id); }
    }
    return changed;
  }
  const findSameGame = (seed, p) => (seed ? [...demos.values()].find((m) => sameGame({ seed, prints: p }, { seed: m.seed, prints: prints.get(m.id) ?? [] })) : undefined);
  // what a client gets: the stored facts plus the game's row of the games table, when there is one
  const publicMeta = async (m) => ({ ...m, pending: wanted(m), table: matchDemos(await table.get(), demos.values()).get(m.id) ?? null });

  // ---- analysis on the server: games are worked out here, one at a time, newest first, so no
  // visitor's browser has to. `pending` in a game's facts tells the page the server will do it.
  // If the engine cannot be run here at all (too little memory), this is given up and the browsers
  // do the work as before.
  const work = { running: null, unavailable: !analyze };
  function wanted(m) {
    if (work.unavailable) return false;
    // recorded by a release this server has no engine for: kept, and worked out once there is one
    if (m.protocol != null && !isSupported(m.protocol)) return false;
    // no engine played it when it was tried: tried again once there is another engine
    if (m.error && m.error.tried) return DETECT_ORDER.some((p) => !m.error.tried.includes(p));
    if (m.analyzed) return (m.analysisVersion || 1) < ANALYSIS_VERSION && m.redoFailed !== ANALYSIS_VERSION;
    return !m.error || (m.error.version || 1) < ANALYSIS_VERSION;
  }
  async function workNext() {
    if (work.running || work.unavailable) return;
    const meta = [...demos.values()].filter(wanted).sort((a, b) => b.date - a.date)[0];
    if (!meta) return;
    work.running = meta.id;
    const started = Date.now();
    try {
      const bytes = new Uint8Array(await fsp.readFile(file(meta.id, 'hwd')));
      const result = await analyze(file(meta.id, 'hwd'), bytes, meta.protocol);
      if (demos.get(meta.id) === meta) {
        if (result.protocol != null) meta.protocol = result.protocol;   // found out by trying the engines
        await storeAnalysis(meta, result, ANALYSIS_VERSION);
        log(`[analysis] ${meta.name}: done in ${Math.round((Date.now() - started) / 1000)} s`);
      }
    } catch (e) {
      if (e.unavailable) {
        work.unavailable = true;
        log(`[analysis] not possible on this server, left to the browsers: ${e.message}`);
      } else if (demos.get(meta.id) === meta) {
        log(`[analysis] ${meta.name}: ${e.message}`);
        // making an older analysis again failed: the older one stays
        if (meta.analyzed) { meta.redoFailed = ANALYSIS_VERSION; await saveMeta(meta); }
        else await storeAnalysis(meta, { error: { message: String(e.message).slice(0, 300), log: (e.log || []).slice(-40).map((l) => String(l).slice(0, 300)), ...(e.tried ? { tried: e.tried } : {}) } }, ANALYSIS_VERSION);
      }
    } finally {
      work.running = null;
      setImmediate(() => workNext().catch((e) => log(`[analysis] ${e.message}`)));
    }
  }
  // what an analysis (or the failure to make one) changes in the library; true when the game was dropped
  async function storeAnalysis(meta, checked, version) {
    if (checked.analysis) {
      await writeAtomic(file(meta.id, 'analysis.json'), JSON.stringify(checked.analysis));
      meta.analyzed = true; meta.analysisVersion = version; digests.delete(meta.id); meta.summary = checked.summary; meta.thumb = checked.thumb; meta.error = null;
      delete meta.redoFailed;
    } else {
      meta.error = { ...checked.error, version };   // remembered, so a demo that cannot be replayed is not tried over and over
    }
    if (notWorthKeeping(meta)) { await dropDemo(meta); return true; }
    await saveMeta(meta);
    return false;
  }

  // a game's digest is worked out once and kept while the server runs; a failed attempt is not retried
  const digests = new Map();
  for (const m of fillOwners()) await saveMeta(m);
  async function digestOf(meta) {
    if (!meta || !meta.analyzed) return null;
    if (!digests.has(meta.id)) {
      let d = null;
      try { d = digest(new Uint8Array(await fsp.readFile(file(meta.id, 'hwd'))), JSON.parse(await fsp.readFile(file(meta.id, 'analysis.json'), 'utf8')), meta.teams.map((t) => t.owner)); }
      catch (e) { log(`[digest] ${meta.id.slice(0, 12)}: ${e.message}`); }
      digests.set(meta.id, d);
    }
    return digests.get(meta.id);
  }

  // Demos that were dropped as not worth keeping: remembered by id, so the same file is not stored
  // and worked out again when someone uploads it once more.
  const rejectedFile = path.join(dataDir, 'rejected.json');
  let rejected = new Set();
  try { rejected = new Set(JSON.parse(await fsp.readFile(rejectedFile, 'utf8'))); } catch { /* none yet */ }
  async function dropDemo(meta, why) {
    demos.delete(meta.id); digests.delete(meta.id);
    rejected.add(meta.id);
    await writeAtomic(rejectedFile, JSON.stringify([...rejected]));
    for (const kind of ['hwd', 'meta.json', 'analysis.json']) await fsp.rm(file(meta.id, kind), { force: true });
    for (const dir of [shotDir, videoDir]) await fsp.rm(path.join(dir, meta.id), { recursive: true, force: true });
    log(`[demos] dropped ${meta.name}: ${why || (meta.error ? 'cannot be replayed' : 'under 5 minutes, no winner')}`);
  }
  for (const meta of [...demos.values()]) if (notWorthKeeping(meta)) await dropDemo(meta);

  function isAdminRequest(req) {
    if (!adminToken) return false;
    const given = Buffer.from(String(req.headers['x-admin-token'] || '')), want = Buffer.from(adminToken);
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  }

  const events = createEvents({ notify, demoName: (id) => demos.get(id)?.name ?? null });
  const limits = { upload: rateLimiter(400, 10 * 60_000), shots: rateLimiter(120, 10 * 60_000), videos: rateLimiter(20, 10 * 60_000), analysis: rateLimiter(400, 10 * 60_000), events: rateLimiter(120, 10 * 60_000) };

  function clientAddress(req) {
    const h = addressHeader && req.headers[addressHeader];
    if (h) return String(h).split(',')[0].trim();
    return req.socket.remoteAddress || '?';
  }

  async function handleApi(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean);   // ['api', 'demos', id?, what?]
    const ip = clientAddress(req);

    if (parts[1] === 'events' && parts.length === 2 && req.method === 'POST') {
      if (!limits.events(ip)) return json(res, 429, { error: 'too many reports' });
      // sendBeacon posts text/plain, so read the body whatever its content type
      const body = await readBody(req, 4096);
      let data;
      try { data = JSON.parse(body.toString('utf8')); } catch { return json(res, 400, { error: 'not JSON' }); }
      const result = events.report(data);
      return result.ok ? json(res, 202, { ok: true }) : json(res, 400, { error: result.error });
    }

    if (parts[1] !== 'demos') return json(res, 404, { error: 'not found' });

    if (parts.length === 2 && req.method === 'GET') {
      { const rows = matchDemos(await table.get(), demos.values()); return json(res, 200, [...demos.values()].map((m) => ({ ...m, pending: wanted(m), table: rows.get(m.id) ?? null }))); }
    }

    if (parts.length === 2 && req.method === 'POST') {
      if (!limits.upload(ip)) return json(res, 429, { error: 'too many uploads, try again later' });
      const bytes = await readBody(req, MAX_DEMO_BYTES);
      const id = crypto.createHash('sha256').update(bytes).digest('hex');
      const existing = demos.get(id);
      if (existing) return json(res, 200, { created: false, demo: await publicMeta(existing) });
      if (rejected.has(id)) return json(res, 200, { created: false, rejected: true });
      if (demos.size >= MAX_DEMOS) return json(res, 507, { error: 'the library is full' });

      let info;
      try { info = parseDemo(bytes); } catch { info = null; }
      if (!info || !info.teams.length || !info.seed) return json(res, 422, { error: 'not a Hedgewars demo file' });
      const movesHere = movePrints(bytes);
      const same = findSameGame(info.seed, movesHere);
      if (same) return json(res, 200, { created: false, duplicate: true, demo: await publicMeta(same) });

      const name = cleanName(url.searchParams.get('name')) || `${id.slice(0, 12)}.hwd`;
      const date = Number(url.searchParams.get('date'));
      const meta = {
        id, name, size: bytes.length, addedAt: Date.now(),
        date: Number.isFinite(date) && date > 0 && date < 4102444800000 ? date : Date.now(),
        script: info.script, theme: info.theme, map: info.map,
        teams: info.teams.map((t) => ({ name: t.name, color: t.color, owner: t.owner })),
        seed: info.seed,
        // null: the name does not say; the analysis finds out by trying the engines
        protocol: protocolFromName(name),
        analyzed: false, summary: null, thumb: null, error: null,
      };
      await writeAtomic(file(id, 'hwd'), bytes);
      prints.set(id, movesHere);
      playerIds.set(id, info.teams.map((t) => t.player));
      demos.set(id, meta);
      // this game may name the owner of a player's teams in other games, or be named by them
      for (const m of fillOwners()) if (m !== meta) await saveMeta(m);
      await saveMeta(meta);
      workNext().catch((e) => log(`[analysis] ${e.message}`));
      // quiet: the owner's own browser (the admin token in its local storage) asks for no message about its uploads
      if (url.searchParams.get('quiet') !== '1') events.demoAdded(meta, cleanVisitor(url.searchParams.get('visitor')));
      return json(res, 201, { created: true, demo: await publicMeta(meta) });
    }

    const meta = demos.get(parts[2]);
    if (!meta) return json(res, 404, { error: 'no such demo' });

    // A screenshot or video is deleted by the browser that made it, or by the site's owner.
    async function deleteMedia(req, res, dir, name, pattern) {
      const m = pattern.exec(name);
      if (!m) return json(res, 404, { error: 'not found' });
      const mine = ownerTag(req);
      if (!isAdminRequest(req) && !(mine && m.groups.owner === mine)) return json(res, 403, { error: 'only whoever made it can delete it' });
      try { await fsp.unlink(path.join(dir, name)); } catch { return json(res, 404, { error: 'not found' }); }
      return json(res, 200, { removed: true });
    }

    // The owner removes a game for good: the demo, its analysis and media go, and the file is not taken again.
    if (parts.length === 3 && req.method === 'DELETE') {
      if (!adminToken) return json(res, 403, { error: 'deleting is not set up on this server (ADMIN_TOKEN)' });
      if (!isAdminRequest(req)) return json(res, 403, { error: 'wrong admin token' });
      await dropDemo(meta, 'deleted by the owner');
      return json(res, 200, { removed: true });
    }

    if (parts[3] === 'file' && req.method === 'GET') {
      return sendFile(req, res, file(meta.id, 'hwd'), { type: 'application/octet-stream', immutable: true });
    }

    if (parts[3] === 'shots') {
      const dir = path.join(shotDir, meta.id);
      if (parts.length === 4 && req.method === 'GET') return json(res, 200, await listMedia(dir, SHOT_NAME, ownerTag(req)));
      if (parts.length === 4 && req.method === 'POST') {
        if (!limits.shots(ip)) return json(res, 429, { error: 'too many screenshots, try again later' });
        const png = await readBody(req, MAX_SHOT_BYTES);
        if (!isPng(png)) return json(res, 422, { error: 'not a PNG image' });
        const tick = intParam(url, 'tick');
        if (!Number.isInteger(tick) || tick < 0 || tick > 0x7fffffff) return json(res, 400, { error: 'bad tick' });
        await fsp.mkdir(dir, { recursive: true });
        if ((await listMedia(dir, SHOT_NAME)).length >= MAX_SHOTS_PER_DEMO) return json(res, 507, { error: 'this game has the most screenshots it can hold' });
        const tried = url.searchParams.get('try') === '1';
        const name = `${String(tick).padStart(10, '0')}-${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}${tried ? '-t' : ''}${ownerTag(req) ? `-u${ownerTag(req)}` : ''}.png`;
        await writeAtomic(path.join(dir, name), png);
        return json(res, 201, { file: name, tick, addedAt: Date.now(), ...(tried ? { try: true } : {}), ...(ownerTag(req) ? { mine: true } : {}) });
      }
      if (parts.length === 5 && req.method === 'DELETE') return deleteMedia(req, res, dir, parts[4], SHOT_NAME);
      if (parts.length === 5 && req.method === 'GET' && SHOT_NAME.test(parts[4])) {
        return sendFile(req, res, path.join(dir, parts[4]), { type: 'image/png', immutable: true });
      }
      return json(res, 404, { error: 'not found' });
    }

    if (parts[3] === 'videos') {
      const dir = path.join(videoDir, meta.id);
      if (parts.length === 4 && req.method === 'GET') return json(res, 200, await listMedia(dir, VIDEO_NAME, ownerTag(req)));
      if (parts.length === 4 && req.method === 'POST') {
        if (!limits.videos(ip)) { req.resume(); return json(res, 429, { error: 'too many videos, try again later' }); }
        const tick = intParam(url, 'tick'), seconds = intParam(url, 'seconds');
        if (!Number.isInteger(tick) || tick < 0 || tick > 0x7fffffff || !Number.isInteger(seconds) || seconds < 0 || seconds > 99999) {
          req.resume(); return json(res, 400, { error: 'bad tick or seconds' });
        }
        await fsp.mkdir(dir, { recursive: true });
        if ((await listMedia(dir, VIDEO_NAME)).length >= MAX_VIDEOS_PER_DEMO) { req.resume(); return json(res, 507, { error: 'this game has the most videos it can hold' }); }
        const tried = url.searchParams.get('try') === '1';
        const name = `${String(tick).padStart(10, '0')}-${String(seconds).padStart(5, '0')}-${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}${tried ? '-t' : ''}${ownerTag(req) ? `-u${ownerTag(req)}` : ''}.webm`;
        const tmp = path.join(dir, `.${name}.part`);
        try {
          await receiveFile(req, tmp, MAX_VIDEO_BYTES, WEBM_MAGIC);
          await fsp.rename(tmp, path.join(dir, name));
        } catch (e) {
          await fsp.rm(tmp, { force: true });
          throw e;
        }
        return json(res, 201, { file: name, tick, seconds, addedAt: Date.now(), ...(tried ? { try: true } : {}), ...(ownerTag(req) ? { mine: true } : {}) });
      }
      if (parts.length === 5 && req.method === 'DELETE') return deleteMedia(req, res, dir, parts[4], VIDEO_NAME);
      if (parts.length === 5 && (req.method === 'GET' || req.method === 'HEAD') && VIDEO_NAME.test(parts[4])) {
        return sendFile(req, res, path.join(dir, parts[4]), { type: 'video/webm', immutable: true, ranges: true });
      }
      return json(res, 404, { error: 'not found' });
    }

    if (parts[3] === 'analysis' && req.method === 'GET') {
      if (!meta.analyzed) return json(res, 404, { error: 'not analyzed yet' });
      return sendFile(req, res, file(meta.id, 'analysis.json'), { type: 'application/json', immutable: true, compress: true });
    }

    if (parts[3] === 'analysis' && req.method === 'PUT') {
      if (!limits.analysis(ip)) return json(res, 429, { error: 'too many requests' });
      const body = await readBody(req, MAX_ANALYSIS_BYTES);
      let data;
      try { data = JSON.parse(body.toString('utf8')); } catch { return json(res, 400, { error: 'not JSON' }); }
      // a stored analysis is replaced only by one of a newer version (a newer engine build reports more)
      const version = Number.isInteger(data && data.version) && data.version > 0 && data.version < 1000 ? data.version : 1;
      if (meta.analyzed && (version <= (meta.analysisVersion || 1) || !(data && data.analysis))) return json(res, 409, { error: 'already analyzed', demo: await publicMeta(meta) });
      const checked = checkAnalysis(data, meta);
      if (typeof checked === 'string') return json(res, 400, { error: checked });
      if (await storeAnalysis(meta, checked, version)) return json(res, 200, { removed: true });
      return json(res, 200, { demo: await publicMeta(meta) });
    }

    return json(res, 405, { error: 'method not allowed' });
  }

  // A recording's or screenshot's own page, for sharing: /v-<the game's id, 16 hex>-<the recording's
  // stamp>, /p-<…>-<the screenshot's stamp>: next to demo.html, so the player can show it in the
  // address bar while its relative addresses still work. Chats such as Telegram build their preview from its tags
  // (a picture, the title, the video); opened, it shows the recording or screenshot and links to the
  // game at that moment. /v-…-<stamp>.png: a recording's picture.
  // A game's own page, for sharing and for the games table's "demo" column: /g-<the game's id, 16 hex>.
  // Chats build their preview from its tags (the map's thumbnail, what was played, who played);
  // opened, it goes on to the game in the player. /g-<…>.png: the map's thumbnail.
  async function gamePage(req, res, url) {
    const m = /^\/g-([0-9a-f]{16})(\.png)?$/.exec(url.pathname);
    const meta = m && [...demos.values()].find((d) => d.id.startsWith(m[1]));
    if (!meta) return json(res, 404, { error: 'no such game' });
    if (m[2]) {
      if (!meta.thumb) return json(res, 404, { error: 'no picture' });
      const png = Buffer.from(meta.thumb.slice(meta.thumb.indexOf(',') + 1), 'base64');
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'public, max-age=86400' });
      return res.end(req.method === 'HEAD' ? undefined : png);
    }
    const { origin, e } = shareWords(req, meta, 0, '');
    const row = matchDemos(await table.get(), demos.values()).get(meta.id);
    const stamp = /(\d{4})-(\d{2})-(\d{2})/.exec(meta.name || '');
    const teams = [...new Set((meta.teams || []).map((t) => t.owner || t.name).filter(Boolean))];
    const won = meta.summary && meta.summary.winners && meta.summary.winners.length === 1 && meta.teams[meta.summary.winners[0]];
    const minutes = meta.summary && meta.summary.duration ? Math.round(meta.summary.duration / 60000) : null;
    const title = `Hedgewars${meta.script ? ` · ${meta.script}` : ''}${meta.theme ? ` · ${meta.theme}` : ''}${stamp ? ` — ${stamp[3]}.${stamp[2]}.${stamp[1]}` : ''}`;
    const about = [row && row.season ? `Season ${row.season}, game ${row.numberInSeason}` : '', teams.join(', '),
      won ? `won by ${won.owner || won.name}` : '', minutes ? `${minutes} min` : ''].filter(Boolean).join(' · ');
    const game = `${origin}/demo.html#g=${meta.id.slice(0, 16)}`;
    const page = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<meta property="og:type" content="website"><meta property="og:site_name" content="Webgewars"><meta property="og:url" content="${e(origin + url.pathname)}">
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(about)}">
${meta.thumb ? `<meta property="og:image" content="${e(`${origin}/g-${m[1]}.png`)}">` : ''}<meta name="twitter:card" content="summary">
<style>body{margin:0;background:#0d0b24;color:#ddd;font:15px system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;gap:12px;padding:16px}a{color:#ffd24a}p{margin:0}</style></head>
<body><p>${e(title)}</p><p style="opacity:.7">${e(about)}</p><p><a href="${e(game)}">Watch the game ▶</a></p>
<script>location.replace(${JSON.stringify(game).replace(/</g, '\\u003c')})</script></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : page);
  }

  async function sharePage(req, res, url) {
    const m = /^\/([vp])-([0-9a-f]{16})-([0-9a-z]{6,20})(\.png)?$/.exec(url.pathname);
    const meta = m && [...demos.values()].find((d) => d.id.startsWith(m[2]));
    if (m && m[1] === 'p' && !m[4]) return sharePicture(req, res, url, meta, m[3]);
    const videos = meta && m[1] === 'v' ? await listMedia(path.join(videoDir, meta.id), VIDEO_NAME) : [];
    const video = videos.find((v) => VIDEO_NAME.exec(v.file).groups.when === m[3]);
    if (!video) return json(res, 404, { error: 'no such recording' });
    // the picture: the game's screenshot nearest the recording, else the map's thumbnail
    const shots = await listMedia(path.join(shotDir, meta.id), SHOT_NAME);
    const near = shots.sort((a, b) => Math.abs(a.tick - video.tick) - Math.abs(b.tick - video.tick))[0];
    if (m[4]) {
      if (near) return sendFile(req, res, path.join(shotDir, meta.id, near.file), { type: 'image/png', immutable: true });
      if (!meta.thumb) return json(res, 404, { error: 'no picture' });
      const png = Buffer.from(meta.thumb.slice(meta.thumb.indexOf(',') + 1), 'base64');
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'public, max-age=86400' });
      return res.end(req.method === 'HEAD' ? undefined : png);
    }
    const { origin, e, title, about, game } = shareWords(req, meta, video.tick, `${video.seconds} s recording${video.try ? ' of a try: the turn played by a viewer, not as in the game' : ''}`);
    const file = `${origin}/api/demos/${meta.id}/videos/${video.file}`, picture = `${origin}/v-${m[2]}-${m[3]}.png`;
    const page = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<meta property="og:type" content="video.other"><meta property="og:site_name" content="Webgewars"><meta property="og:url" content="${e(origin + url.pathname)}">
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(about)}">
<meta property="og:image" content="${e(picture)}">
<meta property="og:video" content="${e(file)}"><meta property="og:video:secure_url" content="${e(file)}"><meta property="og:video:type" content="video/webm">
<meta name="twitter:card" content="summary_large_image">
<style>body{margin:0;background:#0d0b24;color:#ddd;font:15px system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;gap:12px;padding:16px}video{max-width:100%;max-height:80vh;border-radius:6px;background:#000}a{color:#ffd24a}p{margin:0}</style></head>
<body><video src="${e(file)}" poster="${e(picture)}" controls autoplay muted playsinline></video>
<p>${e(title)}</p><p style="opacity:.7">${e(about)}</p><p><a href="${e(game)}">Watch the whole game from here ▶</a> · <a href="${e(file)}" download>Download</a></p></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : page);
  }

  // the words and addresses a shared page is made of
  function shareWords(req, meta, tick, what) {
    // the address the link was opened at: the proxy in front says the scheme
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (/^(localhost|127\.|\[::1\])/.test(req.headers.host || '') ? 'http' : 'https');
    const origin = `${proto}://${req.headers.host}`;
    const e = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const clock = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const stamp = /(\d{4})-(\d{2})-(\d{2})/.exec(meta.name || '');
    const teams = [...new Set((meta.teams || []).map((t) => t.owner || t.name).filter(Boolean))];
    const title = `Hedgewars${meta.script ? ` · ${meta.script}` : ''}${meta.theme ? ` · ${meta.theme}` : ''} — ${clock(tick)} into the game`;
    const about = `${what}${teams.length ? ` · ${teams.join(', ')}` : ''}${stamp ? ` · ${stamp[3]}.${stamp[2]}.${stamp[1]}` : ''}`;
    const game = `${origin}/demo.html#g=${meta.id.slice(0, 16)}&t=${Math.floor(tick / 1000)}`;
    return { origin, e, title, about, game };
  }
  async function sharePicture(req, res, url, meta, when) {
    const shots = meta ? await listMedia(path.join(shotDir, meta.id), SHOT_NAME) : [];
    const shot = shots.find((s) => SHOT_NAME.exec(s.file).groups.when === when);
    if (!shot) return json(res, 404, { error: 'no such screenshot' });
    const { origin, e, title, about, game } = shareWords(req, meta, shot.tick, shot.try ? 'Screenshot of a try: the turn played by a viewer, not as in the game' : 'Screenshot');
    const file = `${origin}/api/demos/${meta.id}/shots/${shot.file}`;
    const page = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<meta property="og:type" content="website"><meta property="og:site_name" content="Webgewars"><meta property="og:url" content="${e(origin + url.pathname)}">
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(about)}">
<meta property="og:image" content="${e(file)}"><meta name="twitter:card" content="summary_large_image">
<style>body{margin:0;background:#0d0b24;color:#ddd;font:15px system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;gap:12px;padding:16px}img{max-width:100%;max-height:80vh;border-radius:6px}a{color:#ffd24a}p{margin:0}</style></head>
<body><img src="${e(file)}" alt="${e(title)}">
<p>${e(title)}</p><p style="opacity:.7">${e(about)}</p><p><a href="${e(game)}">Watch the game from here ▶</a> · <a href="${e(file)}" download>Download</a></p></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : page);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/media' && req.method === 'GET') {
      // every game that has screenshots or videos, with them
      const out = [];
      const ids = new Set([...await fsp.readdir(shotDir).catch(() => []), ...await fsp.readdir(videoDir).catch(() => [])]);
      for (const id of ids) {
        if (!demos.has(id)) continue;
        const mine = ownerTag(req);
        const shots = await listMedia(path.join(shotDir, id), SHOT_NAME, mine), videos = await listMedia(path.join(videoDir, id), VIDEO_NAME, mine);
        if (shots.length || videos.length) out.push({ demo: id, shots, videos });
      }
      return json(res, 200, out);
    }
    if (url.pathname === '/api/seasons' && req.method === 'GET') {
      const t = await table.get();
      const matched = matchDemos(t, demos.values());
      const rows = new Map([...matched].map(([id, m]) => [m.row, id]));
      // the numbers of the table's games whose demo is stored and analyzed
      const played = [];
      for (const [id, m] of matched) played.push({ id, row: m.row, day: m.day, theme: m.theme, season: m.season, winner: m.winner, digest: await digestOf(demos.get(id)) });
      const view = seasonsView(t, rows, new Map(played.filter((g) => g.digest).map((g) => [g.row, demoFacts(g.digest, g.winner)])));
      if (view) {
        view.performance = performance(played, view.players);
        const latest = [...view.seasons].reverse().find((x) => x.games.length);
        view.seasonPerformance = latest ? { season: latest.number, ...performance(played.filter((g) => g.season === latest.number), view.players) } : null;
        // for the season recaps: each season's own numbers, and what every player did in each game
        const byId = new Map(played.map((g) => [g.id, g]));
        for (const season of view.seasons) {
          const own = played.filter((g) => g.season === season.number && g.digest);
          season.performance = own.length ? performance(own, view.players) : null;
          for (const game of season.games) {
            const d = game.demo && byId.get(game.demo)?.digest;
            if (!d) continue;
            game.turns = d.turns; game.ticks = d.ticks;
            game.winnerTeam = d.winner;
            game.stats = d.teams.map((t) => ({ owner: t.owner, dealt: t.dealt, kills: t.kills, lost: t.lost, taken: t.taken, waterKills: t.waterKills, place: t.place,
              dealtTo: t.dealtTo.slice(0, d.teams.length), killed: t.killed.slice(0, d.teams.length) }));
          }
        }
      }
      return json(res, 200, view);
    }
    if (url.pathname === '/api/modes' && req.method === 'GET') {
      // every analyzed demo, table or not, by its game mode: modes play too differently to add up
      const byMode = new Map();
      for (const meta of demos.values()) {
        const d = await digestOf(meta);
        if (!d) continue;
        const mode = meta.script || 'No script';
        const stamp = /(\d{4}-\d{2}-\d{2})/.exec(meta.name || '');
        if (!byMode.has(mode)) byMode.set(mode, []);
        byMode.get(mode).push({ id: meta.id, day: stamp ? stamp[1] : new Date(Number(meta.date) || 0).toISOString().slice(0, 10), theme: (meta.theme || '').toLowerCase(), season: null, digest: d });
      }
      const modes = [...byMode].map(([mode, games]) => {
        // someone who played a few of the games has no numbers worth comparing: per game, one lucky
        // evening would win every award
        const minGames = Math.max(MODE_MIN_GAMES, Math.ceil(games.length * MODE_MIN_SHARE));
        const count = new Map();
        for (const g of games) for (const t of g.digest.teams) if (t.owner) count.set(t.owner, (count.get(t.owner) || 0) + 1);
        const perf = performance(games, [...count].filter(([, n]) => n >= minGames).map(([p]) => p));
        perf.players.sort((a, b) => b.games - a.games);
        return { mode, games: games.length, minGames, performance: perf };
      }).sort((a, b) => b.games - a.games);
      return json(res, 200, { modes });
    }
    if (/^\/g-/.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) return gamePage(req, res, url);
    if (/^\/[vp]-/.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) return sharePage(req, res, url);
    if (url.pathname === '/healthz') return json(res, 200, { ok: true, demos: demos.size });
    if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method not allowed' });

    let p;
    try { p = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error: 'bad path' }); }
    if (p === '/') p = '/index.html';
    if (p === '/demo') p = '/demo.html';
    if (p === '/favicon.ico') p = '/favicon.png';   // what browsers ask for on their own
    if (p.includes('\0') || p.split('/').includes('..')) return json(res, 400, { error: 'bad path' });
    if (!STATIC_FILES.has(p) && !STATIC_DIRS.some((d) => p.startsWith(d))) return json(res, 404, { error: 'not found' });
    const full = path.join(ROOT, p);
    if (!full.startsWith(ROOT + path.sep)) return json(res, 400, { error: 'bad path' });
    const ext = path.extname(full);
    // The game data and the engine are large and change rarely, but their file dates change with every
    // deployment. Their ETag is a hash of the content, so a browser keeps its copy across deployments;
    // asked for with ?v=<that hash>, the answer may be kept for good.
    let etag, immutable = false;
    if (p.startsWith('/demo/data/') || p.startsWith('/demo/engine/')) {
      etag = await contentTag(full);
      immutable = !!etag && url.searchParams.get('v') === etag.slice(1, -1);
    }
    return sendFile(req, res, full, { type: MIME[ext] || 'application/octet-stream', compress: COMPRESSIBLE.has(ext), etag, immutable });
  }

  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    handle(req, res).catch((e) => {
      if (e && e.status) return json(res, e.status, { error: e.message });
      log(`[error] ${req.method} ${req.url}: ${e && e.stack || e}`);
      if (!res.headersSent) json(res, 500, { error: 'server error' }); else res.destroy();
    });
  });
  workNext().catch((e) => log(`[analysis] ${e.message}`));
  return { server, demos, events };
}

// ---------------------------------------------------------------- helpers

// a query parameter that must be there and be digits; NaN otherwise
const intParam = (url, name) => { const v = url.searchParams.get(name); return v !== null && /^\d{1,10}$/.test(v) ? Number(v) : NaN; };
const isId = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

// <tick, 10 digits>-<when and a random part>.png: the name carries what the list needs
// <tick>-<when and a random part>[-u<who made it>].png
const SHOT_NAME = /^(?<tick>\d{10})-(?<when>[0-9a-z]{6,20})(?<try>-t)?(?:-u(?<owner>[0-9a-f]{12}))?\.png$/;
// <tick>-<length in seconds, 5 digits>-<when and a random part>[-u<who made it>].webm
// -t: made while a viewer played a turn themselves (a try), not the game as it was
const VIDEO_NAME = /^(?<tick>\d{10})-(?<seconds>\d{5})-(?<when>[0-9a-z]{6,20})(?<try>-t)?(?:-u(?<owner>[0-9a-f]{12}))?\.webm$/;
const WEBM_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
// Who made a screenshot or video: the browser sends a secret of its own (header X-Media-Key) and a
// hash of it goes into the file name. Showing the same secret later proves the file is theirs.
function ownerTag(req) {
  const key = String(req.headers['x-media-key'] || '');
  return /^[0-9a-z]{16,64}$/.test(key) ? crypto.createHash('sha256').update(key).digest('hex').slice(0, 12) : '';
}
// `mine`: the tag of the asking browser; its own items are marked so the page can offer to delete them
async function listMedia(dir, pattern, mine = '') {
  let names;
  try { names = await fsp.readdir(dir); } catch { return []; }
  const out = [];
  for (const file of names.sort()) {
    const m = pattern.exec(file);
    if (!m) continue;
    const g = m.groups;
    const item = { file, tick: Number(g.tick), addedAt: parseInt(g.when.slice(0, -6), 36) || 0 };
    if (g.seconds) item.seconds = Number(g.seconds);
    if (g.try) item.try = true;
    if (mine && g.owner === mine) item.mine = true;
    out.push(item);
  }
  return out;
}

// A large upload goes to disk as it arrives. Rejects (with .status) when it is too big or does not start with `magic`.
function receiveFile(req, target, limit, magic) {
  return new Promise((resolve, reject) => {
    const fail = (status, message) => { out.destroy(); req.resume(); reject(Object.assign(new Error(message), { status })); };
    if (Number(req.headers['content-length']) > limit) { req.resume(); return reject(Object.assign(new Error('file too large'), { status: 413 })); }
    const out = fs.createWriteStream(target);
    let size = 0, checked = false, done = false;
    req.on('data', (chunk) => {
      if (done) return;
      if (!checked) {
        checked = true;
        if (chunk.length < magic.length || !chunk.subarray(0, magic.length).equals(magic)) { done = true; return fail(422, 'not a WebM video'); }
      }
      size += chunk.length;
      if (size > limit) { done = true; return fail(413, 'file too large'); }
      if (!out.write(chunk)) { req.pause(); out.once('drain', () => req.resume()); }
    });
    req.on('end', () => { if (done) return; done = true; if (!size) return fail(422, 'empty file'); out.end(() => resolve(size)); });
    req.on('error', (e) => { if (!done) { done = true; out.destroy(); reject(e); } });
    out.on('error', (e) => { if (!done) { done = true; req.resume(); reject(e); } });
  });
}
// the PNG signature and a first chunk that is a header of sane size
function isPng(b) {
  if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(4) !== 0x0d0a1a0a) return false;
  if (b.toString('latin1', 12, 16) !== 'IHDR') return false;
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  return w > 0 && h > 0 && w <= 8192 && h <= 8192;
}

function cleanName(name) {
  if (typeof name !== 'string') return '';
  // keep the base name only, drop control characters
  return name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
}
function cleanVisitor(v) { return typeof v === 'string' && /^[0-9a-z]{4,12}$/.test(v) ? v : null; }

function checkAnalysis(data, meta) {
  if (!data || typeof data !== 'object') return 'expected an object';
  if (typeof data.error === 'string') return { error: { message: data.error.slice(0, 300), log: [] } };
  const a = data.analysis;
  if (!a || !Array.isArray(a.events) || !Array.isArray(a.health)) return 'analysis needs events and health';
  if (!Number.isInteger(a.totalTicks) || a.totalTicks < 0) return 'bad totalTicks';
  if (a.events.length > 200_000) return 'too many events';
  for (const e of a.events) if (!Array.isArray(e) || e.length !== 6 || !e.every(Number.isInteger)) return 'bad event';
  for (const h of a.health) if (!Array.isArray(h) || h.length !== 2 || !h.every(Number.isInteger)) return 'bad health';
  const s = data.summary;
  if (!s || !Array.isArray(s.winners) || !s.winners.every((w) => Number.isInteger(w) && w >= 0 && w < meta.teams.length)) return 'bad summary';
  if (!Number.isInteger(s.turns) || s.turns < 0 || !Number.isInteger(s.duration)) return 'bad summary';
  const thumb = data.thumb;
  if (typeof thumb !== 'string' || thumb.length > 100_000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(thumb)) return 'bad thumbnail';
  return {
    analysis: { events: a.events, health: a.health, totalTicks: a.totalTicks },
    summary: { winners: s.winners, finished: s.finished !== false, turns: s.turns, duration: s.duration },
    thumb,
  };
}

function json(res, status, body) {
  if (res.headersSent) return;
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (declared > limit) { req.resume(); return reject(Object.assign(new Error('body too large'), { status: 413 })); }
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { req.destroy(); return reject(Object.assign(new Error('body too large'), { status: 413 })); }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function writeAtomic(target, data) {
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, target);
}

// Files are revalidated on every load (ETag), so a deploy shows up at once and unchanged blobs cost one 304.
// '"<sha-256, 32 hex digits>"' of a file, worked out once per file state; null if it cannot be read
const contentTags = new Map();
async function contentTag(full) {
  let st;
  try { st = await fsp.stat(full); } catch { return null; }
  if (!st.isFile()) return null;
  const state = `${st.size}-${st.mtimeMs}`;
  const known = contentTags.get(full);
  if (known && known.state === state) return known.tag;
  const hash = crypto.createHash('sha256');
  try { for await (const chunk of fs.createReadStream(full)) hash.update(chunk); } catch { return null; }
  const tag = `"${hash.digest('hex').slice(0, 32)}"`;
  contentTags.set(full, { state, tag });
  return tag;
}

async function sendFile(req, res, full, { type, compress = false, immutable = false, ranges = false, etag: givenTag = null }) {
  let st;
  try { st = await fsp.stat(full); } catch { return json(res, 404, { error: 'not found' }); }
  if (!st.isFile()) return json(res, 404, { error: 'not found' });
  const etag = givenTag || `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  const headers = { 'Content-Type': type, ETag: etag, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  if (ranges) {
    headers['Accept-Ranges'] = 'bytes';
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
      let end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      const part = fs.createReadStream(full, { start, end });
      part.on('error', () => res.destroy());
      return part.pipe(res);
    }
  }
  const gzip = compress && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (gzip) { headers['Content-Encoding'] = 'gzip'; headers.Vary = 'Accept-Encoding'; } else headers['Content-Length'] = st.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(full);
  stream.on('error', () => res.destroy());
  if (gzip) stream.pipe(zlib.createGzip({ level: 6 })).pipe(res); else stream.pipe(res);
}

function rateLimiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k);
    let h = hits.get(key);
    if (!h || now - h.start > windowMs) { h = { start: now, n: 0 }; hits.set(key, h); }
    return ++h.n <= max;
  };
}

// ---------------------------------------------------------------- start

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5036);
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
  const { notify, why } = notifierFromEnv(process.env);
  const table = createTableSource({ link: process.env.STATS_SPREADSHEET_URL });
  const { server, demos } = await createApp({ dataDir, notify, table, adminToken: (process.env.ADMIN_TOKEN || '').trim(),
    // SERVER_ANALYSIS=off leaves the analysis of games to the browsers
    analyze: process.env.SERVER_ANALYSIS === 'off' ? null : createAnalyzer(), addressHeader: (process.env.ADDRESS_HEADER || '').toLowerCase() });
  server.listen(port, () => {
    console.log(`webgewars listening on :${port}, ${demos.size} demos in ${dataDir}, events chat ${why}, games table ${table.why}`);
    notify('🚀 webgewars started');
  });
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
}
