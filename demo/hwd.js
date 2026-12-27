// Parser for Hedgewars demo files (.hwd): a stream of <length byte><payload> records.
// The first records are the game setup ("e..." engine commands); the rest are timestamped inputs.

import { ownerOf } from './players.js';

const dec = new TextDecoder('utf-8');

export function parseDemo(bytes) {
  const info = { teams: [], script: null, theme: null, map: null, seed: null, vars: {}, records: 0 };
  let team = null;
  for (let i = 0; i < bytes.length;) {
    const len = bytes[i];
    const rec = bytes.subarray(i + 1, i + 1 + len);
    i += 1 + len;
    info.records++;
    if (rec[0] !== 0x65 /* 'e' */) continue;
    const s = dec.decode(rec.subarray(1));
    const sp = s.indexOf(' ');
    const cmd = sp < 0 ? s : s.slice(0, sp);
    const arg = sp < 0 ? '' : s.slice(sp + 1);
    switch (cmd) {
      case 'addteam': {
        // <hash> <color> <name>; the hash is the same for every team of one player, whatever its name
        const m = /^(\S+) (\S+) (.*)$/.exec(arg);
        const c = Number(m[2]) >>> 0;
        team = { name: m[3], color: '#' + (c & 0xffffff).toString(16).padStart(6, '0'), owner: '', player: m[1], hogs: [] };
        info.teams.push(team);
        break;
      }
      case 'owner': if (team) team.owner = arg; break;
      case 'addhh': {
        // <bot level> <health> <name>
        const m = /^(\S+) (\S+) (.*)$/.exec(arg);
        if (team) team.hogs.push({ name: m[3], health: +m[2], bot: +m[1], hat: '' });
        break;
      }
      case 'hat': if (team && team.hogs.length) team.hogs[team.hogs.length - 1].hat = arg; break;
      case 'script': info.script = arg.replace(/^Scripts\/Multiplayer\//, '').replace(/\.lua$/, '').replace(/_/g, ' '); break;
      case 'theme': info.theme = arg; break;
      case 'map': info.map = arg; break;
      case 'seed': info.seed = arg; break;
      default:
        if (cmd[0] === '$') info.vars[cmd.slice(1)] = arg;
    }
  }
  applySpecialistRoles(info);
  playerLabels(info.teams).forEach((label, i) => { info.teams[i].label = label; });
  return info;
}

// What to call each team on the page: the player who owns it, which is how people know each other.
// The team's own name is used when the owner is not recorded, or when one player owns several teams.
// merged: each person under one name (demo/players.js), for the winner filter, which asks who
// won: a person with two teams in a game is still that person. Otherwise the nicks as the game
// recorded them, which is what a game shows, and a player with two teams is told apart by them.
export function playerLabels(teams, merged = false) {
  if (merged) return teams.map((t) => ownerOf(t) || t.name);
  const count = new Map();
  const owners = teams.map((t) => t.owner);
  for (const o of owners) if (o) count.set(o, (count.get(o) || 0) + 1);
  return teams.map((t, i) => (owners[i] && count.get(owners[i]) === 1 ? owners[i] : t.name));
}

// The Specialists gives every hog a role by its position in the team (script parameter t=…, or t1=… per team)
// and renames the hog to that role in game, so show the role instead of the name from the team file.
const ROLES = { S: 'Soldier', E: 'Engineer', N: 'Ninja', D: 'Demo', X: 'Sniper', H: 'Saint', P: 'Pyro', L: 'Loon' };
function applySpecialistRoles(info) {
  if (info.script !== 'The Specialists') return;
  const params = {};
  for (const kv of (info.vars.scriptparam || '').split(',')) {
    const eq = kv.indexOf('=');
    if (eq > 0) params[kv.slice(0, eq).trim()] = kv.slice(eq + 1).trim().toUpperCase();
  }
  info.teams.forEach((team, t) => {
    const roles = 'SENDXHPL'.split('');
    for (const src of [params.t, params['t' + (t + 1)]]) {
      if (src) for (let j = 0; j < 8 && j < src.length; j++) roles[j] = src[j];
    }
    team.hogs.forEach((hog, j) => {
      const role = ROLES[roles[j]];
      if (role) { hog.realName = hog.name; hog.name = role; hog.role = role; }
    });
  });
}

// hog id used by the engine's analysis events: team index * 16 + hog index
export function hogById(info, id) {
  if (id < 0) return null;
  const team = info.teams[id >> 4];
  const hog = team && team.hogs[id & 15];
  return hog ? { team, hog, teamIndex: id >> 4 } : null;
}
