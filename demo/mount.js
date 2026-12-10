// Shared by the page and the analysis worker (classic script: defines globals).
// Mounts the packed game data into an engine instance without copying it:
// every file's contents is a view into the one shared blob.
self.hwMountData = function (M, index, blob) {
  const FS = M.FS;
  const made = new Set();
  for (const [path, off, len] of index) {
    const full = '/Data/' + path;
    const dir = full.slice(0, full.lastIndexOf('/'));
    if (!made.has(dir)) { FS.mkdirTree(dir); made.add(dir); }
    const node = FS.create(full, 0o444);
    node.contents = blob.subarray(off, off + len);
    node.usedBytes = len;
  }
  FS.mkdirTree('/user');
};

// name: hwdata (everything but audio), hwsounds, hwmusic — see wasm/pack-data.py
self.hwLoadData = function (base, name) {
  name = name || 'hwdata';
  return Promise.all([
    fetch(base + 'data/' + name + '.json').then(r => { if (!r.ok) throw new Error('game data index missing: ' + name); return r.json(); }),
    fetch(base + 'data/' + name + '.bin').then(r => { if (!r.ok) throw new Error('game data missing: ' + name); return r.arrayBuffer(); }),
  ]).then(([index, buf]) => ({ index, blob: new Uint8Array(buf) }));
};

// engine GameState values
self.HW_STATE = { landGen: 0, start: 1, game: 2, confirm: 3, exit: 4 };
