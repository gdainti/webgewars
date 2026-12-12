// What gets reported to the events chat, and the message each report becomes.
// The browser sends facts, never text: every message is written here from checked fields,
// so POST /api/events cannot be used to post anything else to the chat.

import { themeLabel } from '../demo/themes.js';

const BATCH_MS = 5000;

export function createEvents({ notify, demoName }) {
  const who = (visitor) => (visitor ? `visitor ${visitor}` : 'a visitor');
  const mins = (s) => (s < 90 ? `${s} s` : `${Math.round(s / 60)} min`);

  // adding a folder of demos is one message, not one per file
  const pending = new Map();   // visitor -> { names: [], first: meta, timer }
  function demoAdded(meta, visitor) {
    const key = visitor || '';
    let batch = pending.get(key);
    if (!batch) {
      batch = { metas: [], timer: null };
      pending.set(key, batch);
    }
    batch.metas.push(meta);
    clearTimeout(batch.timer);
    batch.timer = setTimeout(() => {
      pending.delete(key);
      const m = batch.metas;
      if (m.length === 1) {
        const d = m[0];
        notify(`📼 Demo added by ${who(visitor)}: ${d.name}\n${d.script || 'Normal game'} · ${[themeLabel(d.theme), d.map].filter(Boolean).join(' ') || '?'} · ${d.teams.map((t) => t.owner || t.name).join(' vs ')}`);
      } else {
        notify(`📼 ${m.length} demos added by ${who(visitor)}`);
      }
    }, BATCH_MS);
    batch.timer.unref?.();
  }

  // what draws the picture there and how many processor cores: only plain characters are let through
  const machine = (b) => {
    const gpu = typeof b.gpu === 'string' ? b.gpu.replace(/[^\w .,()\/+-]/g, '').trim().slice(0, 80) : '';
    const cores = Number.isInteger(b.cores) && b.cores > 0 && b.cores <= 1024 ? b.cores : 0;
    const screen = typeof b.screen === 'string' && /^\d{2,5}x\d{2,5}@\d(\.\d{1,2})?$/.test(b.screen) ? `screen ${b.screen}` : '';
    return gpu || cores || screen ? `\n${[gpu, cores ? `${cores} cores` : '', screen].filter(Boolean).join(' · ')}` : '';
  };

  function report(b) {
    if (!b || typeof b !== 'object') return { ok: false, error: 'expected an object' };
    const visitor = typeof b.visitor === 'string' && /^[0-9a-z]{4,12}$/.test(b.visitor) ? b.visitor : null;
    const name = typeof b.demo === 'string' && /^[0-9a-f]{64}$/.test(b.demo) ? demoName(b.demo) : null;
    switch (b.type) {
      case 'playing':
        if (!name) return { ok: false, error: 'playing needs a stored demo' };
        notify(`▶️ Demo playing: ${name} (${who(visitor)})${machine(b)}`);
        return { ok: true };
      // the game does not run smoothly there: under 20 frames a second for a while
      case 'slow': {
        if (!Number.isInteger(b.fps) || b.fps < 0 || b.fps > 1000) return { ok: false, error: 'slow needs fps' };
        notify(`🐢 Slow playback for ${who(visitor)}: ${b.fps} fps${typeof b.size === 'string' && /^\d{2,5}x\d{2,5}$/.test(b.size) ? ` at ${b.size}` : ''}${b.low === true ? ' in low quality' : ''}${name ? `, ${name}` : ''}${machine(b)}`);
        return { ok: true };
      }
      case 'closed': {
        const s = b.seconds;
        if (!Number.isInteger(s) || s < 0 || s > 7 * 24 * 3600) return { ok: false, error: 'closed needs seconds' };
        notify(`🚪 Page closed by ${who(visitor)} after ${mins(s)}${name ? `, last demo: ${name}` : ''}`);
        return { ok: true };
      }
      default:
        return { ok: false, error: 'type must be playing, slow or closed' };
    }
  }

  return { demoAdded, report };
}
