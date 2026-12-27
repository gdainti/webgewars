// Turns the raw engine events into a per-turn summary and game statistics.
// Event tuple: [tick, kind, a, b, c, d] — kinds are raised by the patched engine (wasm/patch-engine.py).
// Hog ids are team index * 16 + hog index, in the order the demo file declares them.
export const EV = { turn: 1, ammo: 2, damage: 3, skip: 4, poison: 5, wind: 6, suddenDeath: 7, waterRise: 8, hogSwitch: 9, placing: 10 };

const AM_SKIP = 7;
const GF_PLACE_HOG = 0x8000;
const teamOf = (hogId) => hogId >> 4;
// in a death event's last number: the hog drowned (analyses of version 2 on; see ANALYSIS_VERSION)
const DROWNED = 2;
// …and it was the rising water of Sudden Death that took it: nobody's kill (version 3 on)
const WATER_ROSE = 4;
// 2: deaths say whether the hog drowned and how much health the water took
// 3: …and whether it was the rising water of Sudden Death
// 4: analysis runs with the full-size land picture (games with ice in them went wrong or stopped)
// 5: a weapon use the game refused (a girder that does not fit) is no longer counted as a use
// 6: weapons of older releases told by 1.0.0's numbers (demo/versions.js weaponTo100); a 1.0.0
//    game's analysis is the same as in 5 (the server takes it as 6 without doing it again)
export const ANALYSIS_VERSION = 6;

// The engine reports a use when the hedgehog attacks, and only then finds that a girder does not
// fit or a teleport lands in the ground: it says so with event 11. What an analysis keeps is
// without both: the refusal and the use it takes back (the last one of that hedgehog).
const REFUSED = 11;
export function dropRefused(events) {
  const gone = new Set();
  events.forEach((e, i) => {
    if (e[1] !== REFUSED) return;
    gone.add(i);
    for (let k = i - 1; k >= 0 && events[k][1] !== EV.turn; k--) {
      if (!gone.has(k) && events[k][1] === EV.ammo && events[k][2] === e[2]) { gone.add(k); break; }
    }
  });
  return gone.size ? events.filter((_, i) => !gone.has(i)) : events;
}

// Turns in which a hog is only put on the map ("Place hedgehogs", or kings in King Mode) are marked
// `placement` and are not counted: turn.n numbers the turns of the game proper, starting at 1.
export function buildTurns(events, info) {
  const turns = [];
  let cur = null;
  let waterSeen = false;
  for (const [tick, kind, a, b, c, d] of events) {
    if (kind === EV.turn) {
      if (cur) cur.endTick = tick;
      cur = { n: 0, placement: false, tick, endTick: null, hog: a, hogs: [a], wind: null, ammo: [], victims: new Map(),
              skipped: false, after: [] };
      turns.push(cur);
      continue;
    }
    if (!cur) continue;
    switch (kind) {
      case EV.wind: cur.wind = Math.max(-1, Math.min(1, a / 25000)); break;
      case EV.hogSwitch:
        // the script or the Switch utility handed the turn to another hog of the team
        if (a >= 0 && teamOf(a) === teamOf(cur.hog) && cur.hogs[cur.hogs.length - 1] !== a) {
          // a switch before anything was used replaces the turn's hog; later ones are listed as extra
          if (cur.ammo.length === 0 && cur.victims.size === 0) { cur.hog = a; cur.hogs[cur.hogs.length - 1] = a; }
          else cur.hogs.push(a);
        }
        break;
      case EV.ammo:
        if (b === AM_SKIP) cur.skipped = true;
        else {
          const last = cur.ammo[cur.ammo.length - 1];
          if (last && last.type === b && last.hog === a) last.count++;
          else cur.ammo.push({ type: b, count: 1, tick, hog: a });
        }
        break;
      case EV.skip: cur.skipped = true; break;
      case EV.placing: cur.placement = true; break;
      case EV.damage: {
        const v = victim(cur, a);
        if (d) {
          v.killed = true; v.killer = b;
          // drowned: the kill belongs to whoever's turn it is, and c is the health the water took
          if (d & DROWNED) { v.drowned = true; v.lost = c; v.killer = cur.hogs[cur.hogs.length - 1]; }
          if (d & WATER_ROSE) { v.waterRose = true; v.killer = -1; }
        } else { v.damage += c; if (b >= 0) v.attacker = b; }
        break;
      }
      case EV.poison: victim(cur, a).poisoned = true; break;
      case EV.suddenDeath: cur.after.push({ type: 'sd', tick }); break;
      case EV.waterRise:
        if (!waterSeen) { waterSeen = true; cur.after.push({ type: 'water', tick }); }
        cur.waterRose = true;
        break;
    }
  }
  // analyses made before the engine reported placement: with "Place hedgehogs" every hog takes one turn to place
  if (info && !events.some((e) => e[1] === EV.placing) && (Number(info.vars && info.vars.gmflags) & GF_PLACE_HOG)) {
    const hogs = info.teams.reduce((n, t) => n + t.hogs.length, 0);
    turns.slice(0, hogs).forEach((t) => { t.placement = true; });
  }
  let n = 0;
  for (const t of turns) if (!t.placement) t.n = ++n;
  return turns;
}

function victim(turn, id) {
  let v = turn.victims.get(id);
  if (!v) { v = { hog: id, damage: 0, killed: false, killer: -1, poisoned: false, attacker: -1 }; turn.victims.set(id, v); }
  return v;
}

// Things a hog uses that hurt nobody by themselves: damage in a turn is put down to the last real
// weapon used in it, and to one of these (a rope knock, say) only when nothing else was used.
const PASSIVE = new Set([7, 8, 15, 19, 20, 21, 32, 33, 34, 35, 36, 37, 39, 42, 49, 52, 53, 56]);

// Game statistics.
//   info        parsed demo (hwd.js)
//   finalHealth Map hogId -> health at the end of the demo (-1 / missing = dead)
export function computeStats(events, turns, info, finalHealth, totalTicks) {
  const nTeams = info.teams.length;
  const hogs = new Map();
  info.teams.forEach((team, t) => team.hogs.forEach((h, i) => {
    const id = t * 16 + i;
    const hp = finalHealth.has(id) ? finalHealth.get(id) : -1;
    hogs.set(id, { id, team: t, name: h.name, turns: 0, dealtEnemy: 0, dealtTeam: 0, dealtSelf: 0, taken: 0,
                   kills: 0, teamKills: 0, waterKills: 0, drowned: 0, death: null, deaths: [], revived: 0, health: hp, alive: hp >= 0, weapons: new Map() });
  }));
  const teams = info.teams.map((team, t) => ({
    index: t, name: team.name, label: team.label || team.name, owner: team.owner, color: team.color,
    turns: 0, skips: 0, hitTurns: 0, thinkTicks: 0, dealtEnemy: 0, dealtTeam: 0, taken: 0, kills: 0, teamKills: 0, lost: 0, waterKills: 0, drowned: 0,
    weapons: new Map(), bestTurn: null, eliminated: null, alive: 0, health: 0,
    arsenal: [],   // per weapon: { type, uses, damage, kills, hits }, see below
  }));
  // damage[attackerTeam][victimTeam], kills likewise; index nTeams = nobody (environment)
  const mk = () => Array.from({ length: nTeams + 1 }, () => new Array(nTeams).fill(0));
  const damage = mk(), kills = mk();
  // attacks[a][v]: number of turns in which team a hurt at least one hog of team v
  const attacks = mk();
  const attackSeen = new Set();
  // hog-to-hog: key attacker * 256 + victim -> { attacker, victim, hits (turns), damage, kills }
  const pairs = new Map();
  const pairSeen = new Set();
  const pair = (att, vic) => {
    const k = att * 256 + vic;
    let p = pairs.get(k);
    if (!p) { p = { attacker: att, victim: vic, hits: 0, damage: 0, kills: 0 }; pairs.set(k, p); }
    return p;
  };
  const deaths = [];
  // What each weapon did: enemy damage and kills in a turn go to the weapon last used in it, so a
  // mine laid earlier or a fall counts for whatever was used in the turn it happened in. -1: nothing used.
  const arsenal = teams.map(() => new Map());
  const armed = (team, type) => { let w = arsenal[team].get(type); if (!w) { w = { type, uses: 0, damage: 0, kills: 0, hits: 0, turn: -1 }; arsenal[team].set(type, w); } return w; };
  let lastWeapon = -1, lastAny = -1;
  const lastHit = new Map();   // hog -> tick it was last hurt

  let turnIdx = -1;
  const turnOf = (tick) => { while (turnIdx + 1 < turns.length && turns[turnIdx + 1].tick <= tick) turnIdx++; return turns[turnIdx] || null; };

  // a dead hog that shows up again was brought back (Resurrector, respawn modes)
  const revive = (h) => { if (h && h.death) { h.deaths.push(h.death); h.death = null; h.revived++; } };

  for (const [tick, kind, a, b, c, d] of events) {
    if (kind === EV.turn) { lastWeapon = lastAny = -1; }
    if (kind === EV.ammo && b !== AM_SKIP) { lastAny = b; if (!PASSIVE.has(b)) lastWeapon = b; }
    if (kind === EV.turn || kind === EV.hogSwitch || kind === EV.ammo) { revive(hogs.get(a)); continue; }
    if (kind !== EV.damage) continue;
    const vic = hogs.get(a);
    if (!vic) continue;
    if (!d) revive(vic);
    const turnNow = turnOf(tick);
    const tn = turnNow ? turnNow.n : 0;
    // The engine credits a death to whoever damaged the hog last, however long ago. A drowning
    // belongs to the hog whose turn it is: that is who put the victim in the water.
    // When the water of Sudden Death rises over a hog, that is nobody's kill.
    const drowned = Boolean(d & DROWNED), waterRose = Boolean(d & WATER_ROSE);
    const att = waterRose ? null : (drowned && turnNow && hogs.get(turnNow.hogs[turnNow.hogs.length - 1])) || hogs.get(b) || null;
    const row = att ? att.team : nTeams;
    const usedNow = lastWeapon >= 0 ? lastWeapon : lastAny;
    // only what the team on turn does to others is put down to its weapon
    const byWeapon = att && att.team !== vic.team && turnNow && teamOf(turnNow.hog) === att.team ? armed(att.team, usedNow) : null;
    if (!d) lastHit.set(vic.id, tick);
    if (att && c > 0 && !d) {
      const ak = tn + ':' + att.team + ':' + vic.team;
      if (!attackSeen.has(ak)) { attackSeen.add(ak); attacks[att.team][vic.team]++; }
      const p = pair(att.id, vic.id);
      p.damage += c;
      const pk = tn + ':' + att.id + ':' + vic.id;
      if (!pairSeen.has(pk)) { pairSeen.add(pk); p.hits++; }
    }
    if (att && d && !vic.death) pair(att.id, vic.id).kills++;
    if (!d) {
      vic.taken += c; teams[vic.team].taken += c;
      damage[row][vic.team] += c;
      if (att) {
        if (att.id === vic.id) att.dealtSelf += c;
        else if (att.team === vic.team) { att.dealtTeam += c; }
        else { att.dealtEnemy += c; }
        if (byWeapon) { byWeapon.damage += c; if (byWeapon.turn !== tn) { byWeapon.turn = tn; byWeapon.hits++; } }
        if (att.team === vic.team) teams[att.team].dealtTeam += c; else teams[att.team].dealtEnemy += c;
      }
    } else if (!vic.death) {
      vic.death = { tick, turn: tn, killer: att ? att.id : -1, drowned, waterRose, lost: drowned ? c : 0 };
      // hitTick: when the hog was last hurt in this turn (the moment to watch), weapon: what was used
      const hit = lastHit.get(vic.id);
      deaths.push({ tick, turn: vic.death.turn, hog: vic.id, killer: vic.death.killer, drowned, waterRose, lost: vic.death.lost,
        hitTick: turnNow && hit != null && hit >= turnNow.tick ? hit : tick, weapon: waterRose ? -1 : usedNow });
      if (byWeapon) byWeapon.kills++;
      // waterKills: enemies drowned; drowned: the health they still had, which no damage figure holds
      if (drowned && att && att.team !== vic.team) { att.waterKills++; att.drowned += c; teams[att.team].waterKills++; teams[att.team].drowned += c; }
      kills[row][vic.team]++;
      teams[vic.team].lost++;
      if (att) {
        if (att.team === vic.team) { att.teamKills++; teams[att.team].teamKills++; }
        else { att.kills++; teams[att.team].kills++; }
      }
    }
  }

  const played = turns.filter((t) => !t.placement);
  for (const turn of played) {
    const t = teams[teamOf(turn.hog)];
    if (!t) continue;
    t.turns++;
    if (turn.skipped) t.skips++;
    for (const id of new Set(turn.hogs)) { const h = hogs.get(id); if (h) h.turns++; }
    for (const am of turn.ammo) t.weapons.set(am.type, (t.weapons.get(am.type) || 0) + am.count);
    for (const am of turn.ammo) { const h = hogs.get(am.hog); if (h) h.weapons.set(am.type, (h.weapons.get(am.type) || 0) + am.count); }
    let dealt = 0, killed = 0;
    for (const v of turn.victims.values()) {
      if (teamOf(v.hog) === t.index) continue;
      dealt += v.damage; if (v.killed) killed++;
    }
    if (dealt > 0) t.hitTurns++;
    t.thinkTicks += Math.max(0, (turn.endTick ?? totalTicks) - turn.tick);
    if (dealt > 0 && (!t.bestTurn || dealt > t.bestTurn.damage)) t.bestTurn = { n: turn.n, tick: turn.tick, hog: turn.hog, damage: dealt, kills: killed };
  }
  for (const t of teams) {
    for (const [type, uses] of t.weapons) armed(t.index, type).uses = uses;
    t.arsenal = [...arsenal[t.index].values()].map(({ type, uses, damage: dmg, kills: k, hits }) => ({ type, uses, damage: dmg, kills: k, hits }))
      .sort((x, y) => y.damage - x.damage || y.uses - x.uses);
  }

  // the health query at the end of the demo is the authority on who is alive
  for (const h of hogs.values()) {
    const t = teams[h.team];
    if (h.alive) revive(h);
    if (h.alive) { t.alive++; t.health += h.health; }
  }
  for (const t of teams) {
    if (t.alive > 0) continue;
    const own = deaths.filter(x => teamOf(x.hog) === t.index);
    const last = own[own.length - 1];
    t.eliminated = last ? { tick: last.tick, turn: last.turn } : { tick: totalTicks, turn: played.length };
  }
  const out = teams.filter(t => t.eliminated).sort((x, y) => x.eliminated.tick - y.eliminated.tick);
  const winners = teams.filter(t => t.alive > 0);

  return {
    teams, hogs: [...hogs.values()], damage, kills, attacks, pairs: [...pairs.values()], deaths,
    winners, eliminationOrder: out,
    turns: played.length, placementTurns: turns.length - played.length, duration: totalTicks,
  };
}

// Facts worth pointing out about one game, from its statistics and turns. Everything is a number
// or an id, so the page can word it and the server can add it up over many games.
//   firstBlood   the first hog killed by an enemy
//   biggestTurn  most damage to enemies in one turn; multiKill: most enemy hogs killed in one turn
//   lead         who was ahead in damage dealt, turn by turn: changes of leader, and each team's share of the turns in front
//   quiet        the longest run of turns in which nobody was hurt
export function gameFacts(st, turns, totalTicks) {
  const played = turns.filter((t) => !t.placement);
  const n = st.teams.length;
  const enemyDeath = st.deaths.find((d) => d.killer >= 0 && teamOf(d.killer) !== teamOf(d.hog));
  let biggestTurn = null, multiKill = null, quiet = { turns: 0, from: 0, tick: 0 }, calm = 0, calmStart = null;
  const dealt = new Array(n).fill(0), ahead = new Array(n).fill(0);
  let leader = -1, changes = 0, suddenDeath = null;
  for (const turn of played) {
    const team = teamOf(turn.hog);
    let dmg = 0, kills = 0, any = 0;
    for (const v of turn.victims.values()) {
      any += v.damage;
      if (teamOf(v.hog) === team) continue;
      dmg += v.damage; if (v.killed) kills++;
    }
    if (dmg > 0 && (!biggestTurn || dmg > biggestTurn.damage)) biggestTurn = { team, hog: turn.hog, damage: dmg, kills, n: turn.n, tick: turn.tick };
    if (kills > 1 && (!multiKill || kills > multiKill.kills)) multiKill = { team, hog: turn.hog, kills, damage: dmg, n: turn.n, tick: turn.tick };
    if (any > 0) { calm = 0; calmStart = null; }
    else {
      if (!calm) calmStart = turn;
      if (++calm > quiet.turns) quiet = { turns: calm, from: calmStart.n, tick: calmStart.tick };
    }
    if (team < n) dealt[team] += dmg;
    const max = Math.max(...dealt), top = dealt.flatMap((d, i) => (d === max && max > 0 ? [i] : []));
    if (top.length === 1) {
      if (leader >= 0 && top[0] !== leader) changes++;
      leader = top[0];
      ahead[leader]++;
    }
    if (!suddenDeath && turn.after.some((x) => x.type === 'sd')) suddenDeath = { n: turn.n, tick: turn.after.find((x) => x.type === 'sd').tick };
  }
  const total = st.teams.reduce((a, t) => a + t.taken, 0);
  const byDamage = [...st.teams].sort((a, b) => b.dealtEnemy - a.dealtEnemy);
  const last = st.deaths[st.deaths.length - 1] || null;
  return {
    firstBlood: enemyDeath ? { killer: enemyDeath.killer, hog: enemyDeath.hog, n: enemyDeath.turn, tick: enemyDeath.tick } : null,
    biggestTurn, multiKill,
    quiet: quiet.turns > 1 ? quiet : null,
    lead: { changes, share: ahead.map((a) => (played.length ? a / played.length : 0)) },
    suddenDeath: suddenDeath && { ...suddenDeath, deathsAfter: st.deaths.filter((d) => d.tick >= suddenDeath.tick).length, deathsBefore: st.deaths.filter((d) => d.tick < suddenDeath.tick).length },
    totalDamage: total,
    deaths: { total: st.deaths.length, byNobody: st.deaths.filter((d) => d.killer < 0).length,
      byOwnTeam: st.deaths.filter((d) => d.killer >= 0 && teamOf(d.killer) === teamOf(d.hog)).length },
    revived: st.hogs.reduce((a, h) => a + h.revived, 0),
    topDamage: byDamage[0] && byDamage[0].dealtEnemy > 0 ? byDamage[0].index : -1,
    lastDeath: last && { killer: last.killer, hog: last.hog, n: last.turn, tick: last.tick },
    turnSeconds: played.length ? Math.round(totalTicks / played.length / 1000) : 0,
  };
}

// Each team's health through the game, for the story graph: a step series per team,
// [[tick, health of the team's living hogs], …]. Health is the starting health less the damage
// taken; the engine does not report healing (crates, vampirism), so a healed team reads low.
export function healthStory(events, info, totalTicks) {
  const start = new Map(), hp = new Map(), dead = new Set();
  info.teams.forEach((team, t) => team.hogs.forEach((h, i) => { start.set(t * 16 + i, h.health); hp.set(t * 16 + i, h.health); }));
  const sum = (t) => { let s = 0; for (const [id, v] of hp) if (teamOf(id) === t && !dead.has(id)) s += v; return s; };
  const series = info.teams.map((_, t) => [[0, sum(t)]]);
  const note = (tick, id) => {
    const s = series[teamOf(id)], v = sum(teamOf(id));
    if (s[s.length - 1][0] === tick) s[s.length - 1][1] = v; else if (s[s.length - 1][1] !== v) s.push([tick, v]);
  };
  const back = (tick, id) => { if (dead.has(id)) { dead.delete(id); hp.set(id, start.get(id)); note(tick, id); } };
  for (const [tick, kind, a, , c, d] of events) {
    if (kind === EV.turn || kind === EV.hogSwitch || kind === EV.ammo) { if (hp.has(a)) back(tick, a); continue; }
    if (kind !== EV.damage || !hp.has(a)) continue;
    if (d) dead.add(a);
    else { back(tick, a); hp.set(a, Math.max(0, hp.get(a) - c)); }
    note(tick, a);
  }
  for (const s of series) s.push([totalTicks, s[s.length - 1][1]]);
  return series;
}
