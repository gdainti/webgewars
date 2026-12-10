// Library of demos kept in the browser (IndexedDB): the demo file itself, what its header says,
// and the cached analysis so reopening a game is instant.
const DB = 'webgewars-demos', STORE = 'games';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function tx(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req && req.result); };
    t.onerror = t.onabort = () => { db.close(); reject(t.error); };
  }));
}

export const listGames = () => tx('readonly', (s) => s.getAll());
export const putGame = (game) => tx('readwrite', (s) => s.put(game));
export const deleteGame = (id) => tx('readwrite', (s) => s.delete(id));

// Demo files are named like 2026-11-08_23-30_<revision>.59.hwd
export function dateFromName(name, fallback) {
  const m = /(\d{4})-(\d{2})-(\d{2})[_ ](\d{2})-(\d{2})/.exec(name);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : fallback;
}
