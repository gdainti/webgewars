// Keyframes: copies of the engine's whole state taken while a demo runs, so a jump can start from
// the nearest one instead of replaying the game from its first tick.
//
// The state is the WebAssembly memory, plus the few things that live outside it:
//  - open files and their read positions (Emscripten keeps those in JS),
//  - textures on the graphics card: memory only holds their ids, so a texture the engine deleted
//    after a keyframe was taken must still exist when that keyframe comes back (see trackTextures).
// Memory is stored in 64 KiB pages, and a page that did not change since the previous keyframe is
// shared with it, so a keyframe costs only what changed.
//
// capture() and restore() must be called between engine calls, never from inside one: the machine
// stack pointer is not part of the memory and is only at rest then.

const PAGE = 65536, WORDS = PAGE / 4;
const ZERO = new Uint32Array(WORDS);

function samePage(heap, at, page) {
  for (let i = 0; i < WORDS; i++) if (heap[at + i] !== page[i]) return false;
  return true;
}

export function createKeyframes(M, { interval = 60000, budget = 768 * 1024 * 1024, gl = null } = {}) {
  const frames = [];        // sorted by tick
  let bytes = 0;            // memory held by pages (shared pages counted once)
  const refs = new Map();   // page -> number of keyframes using it
  const tex = gl ? trackTextures(M, gl, () => frames) : null;

  const use = (page) => { if (page === ZERO) return; const n = refs.get(page) || 0; if (!n) bytes += PAGE; refs.set(page, n + 1); };
  const drop = (page) => { if (page === ZERO) return; const n = refs.get(page) - 1; if (n) refs.set(page, n); else { refs.delete(page); bytes -= PAGE; } };

  function before(tick) {   // index of the last keyframe at or before tick, or -1
    let lo = 0, hi = frames.length - 1, at = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (frames[mid].tick <= tick) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    return at;
  }

  function capture(tick) {
    const i = before(tick);
    if (i >= 0 && frames[i].tick === tick) return frames[i];
    const heap = new Uint32Array(M.HEAPU8.buffer);
    const n = heap.length / WORDS;
    // nothing above the top of the engine's heap was ever written, so it is not read here either
    const used = M._sbrk ? Math.ceil(M._sbrk(0) / PAGE) : n;
    const near = i >= 0 ? frames[i].pages : (frames[0] ? frames[0].pages : []);
    const pages = new Array(n);
    for (let p = 0; p < n; p++) {
      const at = p * WORDS, prev = near[p];
      if (p >= used) pages[p] = ZERO;
      else if (prev && samePage(heap, at, prev)) pages[p] = prev;
      else if (samePage(heap, at, ZERO)) pages[p] = ZERO;
      else pages[p] = heap.slice(at, at + WORDS);
      use(pages[p]);
    }
    const frame = {
      tick, pages,
      streams: M.FS.streams.map((s) => (s ? { s, position: s.position } : null)),
      tex: tex ? tex.mark() : null,
    };
    frames.splice(i + 1, 0, frame);
    while (bytes > budget && frames.length > 2) thin(frame);
    return frame;
  }

  // over budget: forget the keyframe whose loss leaves the smallest gap (never the first or the newest)
  function thin(keep) {
    let worst = -1, gap = Infinity;
    for (let i = 1; i < frames.length - 1; i++) {
      if (frames[i] === keep) continue;
      const g = frames[i + 1].tick - frames[i - 1].tick;
      if (g < gap) { gap = g; worst = i; }
    }
    if (worst < 0) { budget = Infinity; return; }
    for (const page of frames[worst].pages) drop(page);
    frames.splice(worst, 1);
    if (tex) tex.sweep();
  }

  function restore(frame) {
    const heap = new Uint32Array(M.HEAPU8.buffer);
    const n = frame.pages.length;
    for (let p = 0; p < n; p++) heap.set(frame.pages[p], p * WORDS);
    // memory the engine obtained after this keyframe: it expects fresh memory to be zero
    if (heap.length > n * WORDS) heap.fill(0, n * WORDS);
    const streams = M.FS.streams;
    streams.length = 0;
    for (const e of frame.streams) { if (e) e.s.position = e.position; streams.push(e ? e.s : null); }
    if (tex) tex.restore(frame.tex);
  }

  return {
    interval,
    get count() { return frames.length; },
    get bytes() { return bytes; },
    ticks: () => frames.map((f) => f.tick),
    /** the keyframe to start from to reach `tick` (the first one when `tick` is before it), or null when there is none */
    best(tick) { const i = before(tick); return frames[Math.max(i, 0)] || null; },
    /** true when the game passed a point where a keyframe is due */
    due(tick) { const i = before(tick); return i < 0 || Math.floor(tick / interval) > Math.floor(frames[i].tick / interval); },
    capture, restore,
  };
}

// Emscripten gives every texture a number that is never reused, and the engine's memory refers to
// textures by that number. Deleting is therefore postponed: a texture that was alive when some
// keyframe was taken is kept (off the table, in `kept`) until that keyframe is gone.
function trackTextures(M, gl, getFrames) {
  let seq = 1;                 // advances at every keyframe; orders births, deaths and keyframes
  const born = new Map();      // id -> seq at creation
  const kept = new Map();      // id -> { texture, born, died } deleted by the engine, still needed by a keyframe
  const table = M.GL.textures;
  const realDelete = gl.deleteTexture.bind(gl), realCreate = gl.createTexture.bind(gl);

  const captured = (b, d) => getFrames().some((f) => f.tex.seq > b && f.tex.seq <= d);

  gl.createTexture = () => { const t = realCreate(); if (t) t.__born = seq; return t; };
  gl.deleteTexture = (t) => {
    if (!t) return;
    const id = t.name;       // Emscripten clears it right after this call
    const b = t.__born ?? 0;
    if (id && captured(b, seq)) kept.set(id, { texture: t, born: b, died: seq });
    else realDelete(t);
  };

  return {
    mark() { return { seq: ++seq - 1 + 0.5 }; },   // strictly between the events before and after it
    restore(mark) {
      // textures the engine deleted later, but which were alive at this keyframe, go back on the table
      for (const [id, k] of kept) {
        if (k.born < mark.seq && k.died > mark.seq) { k.texture.name = id; table[id] = k.texture; kept.delete(id); }
      }
      // textures made after this keyframe: the restored memory does not know them. Later keyframes may.
      for (let id = 1; id < table.length; id++) {
        const t = table[id];
        if (!t || (t.__born ?? 0) < mark.seq) continue;
        table[id] = null; t.name = 0;
        if (captured(t.__born, Infinity)) kept.set(id, { texture: t, born: t.__born, died: Infinity });
        else realDelete(t);
      }
      seq++;
    },
    sweep() { for (const [id, k] of kept) if (!captured(k.born, k.died)) { realDelete(k.texture); kept.delete(id); } },
  };
}
