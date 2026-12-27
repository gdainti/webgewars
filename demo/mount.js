// Shared by the page and the analysis worker (classic script: defines globals).
// Mounts the packed game data into an engine instance without copying it:
// every file's contents is a view into the one shared blob. A pack mounted later replaces the files
// it shares with an earlier one: an older release's changed files over the 1.0.0 data. An entry with
// offset -1 takes a file away (the older release did not have it).
self.hwMountData = function (M, index, blob) {
  const FS = M.FS;
  const made = new Set();
  for (const [path, off, len] of index) {
    const full = '/Data/' + path;
    if (off < 0) { try { FS.unlink(full); } catch (e) { /* not there */ } continue; }
    const dir = full.slice(0, full.lastIndexOf('/'));
    if (!made.has(dir)) { FS.mkdirTree(dir); made.add(dir); }
    let node;
    try { node = FS.create(full, 0o444); }
    catch (e) { FS.unlink(full); node = FS.create(full, 0o444); }
    node.contents = blob.subarray(off, off + len);
    node.usedBytes = len;
  }
  FS.mkdirTree('/user');
};

// name: hwdata (everything but audio), hwsounds, hwmusic — see wasm/pack-data.py;
// v55/hwdata and the like: an older release's changed files (wasm/legacy/pack-overlay.py)
self.hwLoadData = function (base, name) {
  name = name || 'hwdata';
  return Promise.all([
    fetch(base + 'data/' + name + '.json').then(r => { if (!r.ok) throw new Error('game data index missing: ' + name); return r.json(); }),
    hwCachedBytes(base + 'data/' + name + '.bin', 'game data missing: ' + name),
  ]).then(([index, buf]) => ({ index, blob: new Uint8Array(buf) }));
};

// A large file that is downloaded once and then kept in the browser's Cache Storage: the server
// gives the file's content hash as its ETag, and the copy is stored under that hash. Each later
// visit asks only for the hash (a HEAD request) and reads the bytes from disk. When the file
// changes on the server the hash changes, the new one is fetched and the old copy dropped.
// Anything going wrong here (no Cache Storage, no ETag, quota) falls back to a plain download.
self.hwCachedBytes = async function (url, missing) {
  const plain = async () => { const r = await fetch(url); if (!r.ok) throw new Error(missing); return r.arrayBuffer(); };
  if (!self.caches) return plain();
  let cache;
  try { cache = await caches.open('hw-packs-1'); } catch (e) { return plain(); }
  const mine = new URL(url, location.href).pathname;
  let tag = null;
  try {
    const head = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    tag = head.ok ? (head.headers.get('ETag') || '').replace(/^W\//, '').replace(/"/g, '') : null;
  } catch (e) {
    // offline: whatever copy is kept will do
    try {
      for (const req of await cache.keys()) if (new URL(req.url).pathname === mine) return (await cache.match(req)).arrayBuffer();
    } catch (e2) { /* fall through */ }
  }
  if (!tag) return plain();
  const keyed = url + '?v=' + encodeURIComponent(tag);
  try {
    const hit = await cache.match(keyed);
    if (hit) return await hit.arrayBuffer();
  } catch (e) { /* a damaged entry: fetch again */ }
  const res = await fetch(keyed);
  if (!res.ok) throw new Error(missing);
  const buf = await res.arrayBuffer();
  try {
    for (const req of await cache.keys()) if (new URL(req.url).pathname === mine) await cache.delete(req);
    await cache.put(keyed, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } }));
  } catch (e) { /* kept in memory for this visit only */ }
  return buf;
};

// engine GameState values
self.HW_STATE = { landGen: 0, start: 1, game: 2, confirm: 3, exit: 4 };
