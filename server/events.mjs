// What gets reported to the events chat, and the message each report becomes.
// The browser sends facts, never text: every message is written here from checked fields,
// so POST /api/events cannot be used to post anything else to the chat.

import { themeLabel } from '../demo/themes.js';
import { TRAINING, CHALLENGES, SCENARIOS, CAMPAIGNS } from '../demo/missions.js';
import { STYLES, THEMES } from '../demo/mission.js';

// the missions of the play page by their script, to name the one a browser says it started
const MISSION_NAMES = new Map([
  ...TRAINING.map(([title, script]) => [script, `training “${title}”`]),
  ...CHALLENGES.map(([title, script]) => [script, `challenge “${title}”`]),
  ...SCENARIOS.map(([title, script]) => [script, `scenario “${title}”`]),
  ...CAMPAIGNS.flatMap((c) => c.missions.map(([title, script]) => [script, `campaign ${c.title}, “${title}”`])),
]);
const STYLE_NAMES = new Map(STYLES.map(([script, name]) => [script, name]));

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
      // a game on the play page: a mission, or a single game of a style on a theme
      case 'game': {
        if (typeof b.mission === 'string') {
          const mission = MISSION_NAMES.get(b.mission);
          if (!mission) return { ok: false, error: 'unknown mission' };
          notify(`🎮 Game started by ${who(visitor)}: ${mission}`);
          return { ok: true };
        }
        const style = STYLE_NAMES.get(b.style);
        const count = (n) => Number.isInteger(n) && n >= 0 && n <= 8;
        if (style === undefined || !THEMES.includes(b.theme) || !count(b.humans) || !count(b.bots)) return { ok: false, error: 'game needs a mission, or style, theme, humans and bots' };
        const players = [b.humans ? `${b.humans} player${b.humans > 1 ? 's' : ''}` : '', b.bots ? `${b.bots} bot${b.bots > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ');
        notify(`🎮 Game started by ${who(visitor)}: ${style} on ${b.theme}${players ? `, ${players}` : ''}`);
        return { ok: true };
      }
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
        return { ok: false, error: 'type must be playing, game, slow or closed' };
    }
  }

  return { demoAdded, report };
}
