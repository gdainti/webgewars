// A game's numbers in brief, worked out from its demo and stored analysis with the same code the
// page uses, and those numbers added up over many games into each player's performance.
import { parseDemo } from '../demo/hwd.js';
import { ownerOf } from '../demo/players.js';
import { buildTurns, computeStats, gameFacts } from '../demo/analysis.js';
import { normName } from './sheet.mjs';

/** { teams: [{ owner, … }], facts, turns, ticks } for one game, or null if it cannot be worked out;
 * owners: each team's owner as the server knows it, for teams the demo records none for */
export function digest(bytes, analysis, owners = null) {
  try {
    const info = parseDemo(bytes);
    // owners the demo does not record, filled in by the server (see fillOwners in server/index.mjs)
    if (owners) info.teams.forEach((t, i) => { if (!t.owner && owners[i]) t.owner = owners[i]; });
    // one person's nicks count as one player (demo/players.js)
    info.teams.forEach((t) => { t.owner = ownerOf(t); });
    const turns = buildTurns(analysis.events, info);
    const st = computeStats(analysis.events, turns, info, new Map(analysis.health), analysis.totalTicks);
    const f = gameFacts(st, turns, analysis.totalTicks);
    const hogName = (id) => { const t = info.teams[id >> 4]; return (t && t.hogs[id & 15] && t.hogs[id & 15].name) || ''; };
    // finishing place: the winner (or whoever is still standing) first, then by who lasted longer
    const outAt = (t) => (t.eliminated ? t.eliminated.tick : Infinity);
    const place = (t) => 1 + st.teams.filter((o) => outAt(o) > outAt(t)).length;
    const withNames = (x) => x && { ...x, hogName: hogName(x.hog), owner: info.teams[x.hog >> 4]?.owner ?? '' };
    return {
      turns: st.turns, ticks: analysis.totalTicks,
      winner: st.winners.length === 1 ? st.winners[0].index : -1,
      teams: st.teams.map((t) => ({
        owner: t.owner, turns: t.turns, skips: t.skips, hitTurns: t.hitTurns, thinkTicks: t.thinkTicks,
        dealt: t.dealtEnemy, toOwn: t.dealtTeam, taken: t.taken, kills: t.kills, ownKills: t.teamKills, lost: t.lost,
        // enemies put in the water (counted in kills too) and the health they still had
        waterKills: t.waterKills || 0, drowned: t.drowned || 0,
        hogs: info.teams[t.index].hogs.length, leadShare: f.lead.share[t.index] || 0,
        best: t.bestTurn && { damage: t.bestTurn.damage, n: t.bestTurn.n, tick: t.bestTurn.tick, hogName: hogName(t.bestTurn.hog) },
        weapons: [...t.weapons].sort((a, b) => b[1] - a[1]).slice(0, 8),
        // what each weapon did: [type, uses, damage, kills, turns it hurt someone in]
        arsenal: (t.arsenal || []).filter((w) => w.type >= 0).slice(0, 30).map((w) => [w.type, w.uses, w.damage, w.kills, w.hits]),
        place: place(t),
        // each hog: in The Specialists its name is its role
        hogList: st.hogs.filter((h) => h.team === t.index).map((h) => ({ name: h.name, turns: h.turns, dealt: h.dealtEnemy, kills: h.kills, waterKills: h.waterKills || 0, taken: h.taken, alive: h.alive, deaths: h.deaths.length + (h.death ? 1 : 0) })),
        // damage and kills against each other team, by team index
        dealtTo: st.damage[t.index].slice(), killed: st.kills[t.index].slice(),
      })),
      facts: {
        totalDamage: f.totalDamage, leadChanges: f.lead.changes, topDamage: f.topDamage,
        firstBlood: f.firstBlood && { ...withNames(f.firstBlood), killerOwner: info.teams[f.firstBlood.killer >> 4]?.owner ?? '', killerName: hogName(f.firstBlood.killer) },
        multiKill: withNames(f.multiKill), quiet: f.quiet, deaths: f.deaths, revived: f.revived,
        suddenDeathTurn: f.suddenDeath ? f.suddenDeath.n : null,
      },
    };
  } catch { return null; }
}

/**
 * What a game's demo says of the things the table also notes: the winner's hogs still alive at the
 * end (in The Specialists their names are the roles), and the length in minutes. `tableWinner`: the
 * table's winner, for a game whose demo names none.
 */
export function demoFacts(d, tableWinner = null) {
  if (!d) return null;
  const w = d.teams[d.winner] || (tableWinner && d.teams.find((t) => normName(t.owner) === normName(tableWinner)));
  return {
    survivors: w && w.hogList ? w.hogList.filter((h) => h.alive).map((h) => h.name) : null,
    minutes: d.ticks ? Math.round(d.ticks / 60000) : null,
  };
}

/**
 * Performance over many games. `games`: [{ id, day, theme, season, digest }]; `players`: the
 * table's player names (a demo's "_gdainti" is the table's "gdainti"). Players outside the list are left out.
 */
export function performance(games, players) {
  const key = new Map(players.map((p) => [normName(p), p]));
  const rows = new Map(players.map((p) => [p, { player: p, games: 0, wins: 0, turns: 0, skips: 0, hitTurns: 0, thinkTicks: 0, dealt: 0, toOwn: 0, taken: 0,
    kills: 0, ownKills: 0, lost: 0, waterKills: 0, drowned: 0, hogs: 0, leadShare: 0, topDamage: 0, firstBloods: 0, best: null,
    survived: 0, survivedWon: 0, flawless: 0, lastStand: 0, places: 0, ticks: 0, damageShare: 0, killShare: 0, mostKills: null, worstGame: null, weapons: new Map(), arsenal: new Map(), roles: new Map(), versus: new Map(), bestGame: null }]));
  const records = {};
  const record = (name, value, game, extra, lower = false) => {
    if (value == null) return;
    const r = records[name];
    if (!r || (lower ? value < r.value : value > r.value)) records[name] = { value, demo: game.id, day: game.day, theme: game.theme, season: game.season, ...extra };
  };
  let counted = 0;
  for (const g of games) {
    const d = g.digest;
    if (!d) continue;
    counted++;
    const name = (owner) => key.get(normName(owner)) || owner;
    d.teams.forEach((t, i) => {
      const r = rows.get(key.get(normName(t.owner)));
      if (r) {
        r.games++; if (d.winner === i) r.wins++;
        // hogs alive at the end; a win without losing a hog; a win with one hog left
        const alive = (t.hogList || []).filter((h) => h.alive).length;
        r.survived += alive;
        if (d.winner === i) r.survivedWon += alive;
        if (d.winner === i && !t.lost) r.flawless++;
        if (d.winner === i && alive === 1) r.lastStand++;
        r.places += t.place || 0; r.ticks += d.ticks || 0;
        // the player's share of all the damage dealt to enemies, and of all kills, in the game
        const allDealt = d.teams.reduce((a, o) => a + (o.dealt || 0), 0), allKills = d.teams.reduce((a, o) => a + (o.kills || 0), 0);
        if (allDealt) r.damageShare += t.dealt / allDealt;
        if (allKills) r.killShare += t.kills / allKills;
        if (!r.mostKills || t.kills > r.mostKills.kills) r.mostKills = { kills: t.kills, damage: t.dealt, demo: g.id, day: g.day, theme: g.theme };
        if (!r.worstGame || t.taken > r.worstGame.taken) r.worstGame = { taken: t.taken, demo: g.id, day: g.day, theme: g.theme };
        for (const k of ['turns', 'skips', 'hitTurns', 'thinkTicks', 'dealt', 'toOwn', 'taken', 'kills', 'ownKills', 'lost', 'waterKills', 'drowned', 'hogs', 'leadShare']) r[k] += t[k] || 0;
        if (d.facts.topDamage === i) r.topDamage++;
        for (const [type, n] of t.weapons) r.weapons.set(type, (r.weapons.get(type) || 0) + n);
        for (const [type, uses, dmg, k, hits] of t.arsenal || []) {
          let w = r.arsenal.get(type);
          if (!w) { w = { type, uses: 0, damage: 0, kills: 0, hits: 0, games: 0 }; r.arsenal.set(type, w); }
          w.uses += uses; w.damage += dmg; w.kills += k; w.hits += hits; w.games++;
        }
        if (t.best && (!r.best || t.best.damage > r.best.damage)) r.best = { ...t.best, demo: g.id, day: g.day, theme: g.theme };
        if (!r.bestGame || t.dealt > r.bestGame.damage) r.bestGame = { damage: t.dealt, kills: t.kills, demo: g.id, day: g.day, theme: g.theme };
        for (const h of t.hogList || []) {
          let x = r.roles.get(h.name);
          if (!x) { x = { role: h.name, games: 0, turns: 0, dealt: 0, kills: 0, waterKills: 0, taken: 0, deaths: 0, survived: 0, teamWon: 0 }; r.roles.set(h.name, x); }
          if (d.winner === i) x.teamWon++;
          x.waterKills += h.waterKills || 0;
          x.games++; x.turns += h.turns; x.dealt += h.dealt; x.kills += h.kills; x.taken += h.taken; x.deaths += h.deaths; if (h.alive) x.survived++;
        }
        d.teams.forEach((o, j) => {
          const other = key.get(normName(o.owner));
          if (j === i || !other || !t.dealtTo) return;
          let x = r.versus.get(other);
          if (!x) { x = { player: other, games: 0, dealt: 0, taken: 0, kills: 0, lost: 0, wins: 0, losses: 0, ahead: 0, behind: 0 }; r.versus.set(other, x); }
          if (d.winner === i) x.wins++; else if (d.winner === j) x.losses++;
          if (t.place && o.place) { if (t.place < o.place) x.ahead++; else if (t.place > o.place) x.behind++; }
          x.games++; x.dealt += t.dealtTo[j] || 0; x.kills += t.killed[j] || 0; x.taken += (o.dealtTo && o.dealtTo[i]) || 0; x.lost += (o.killed && o.killed[i]) || 0;
        });
      }
      if (r && t.best) record('biggestTurn', t.best.damage, g, { player: name(t.owner), hogName: t.best.hogName, n: t.best.n, tick: t.best.tick });
      if (r) record('mostDamage', t.dealt, g, { player: name(t.owner) });
      if (r) record('mostKills', t.kills, g, { player: name(t.owner) });
      if (r) record('mostOwnDamage', t.toOwn > 0 ? t.toOwn : null, g, { player: name(t.owner) });
      if (r && d.winner === i) record('winFromBehind', t.leadShare, g, { player: name(t.owner) }, true);
    });
    const f = d.facts;
    if (f.firstBlood) {
      const r = rows.get(key.get(normName(f.firstBlood.killerOwner)));
      if (r) r.firstBloods++;
      if (r) record('fastestFirstBlood', f.firstBlood.n, g, { player: name(f.firstBlood.killerOwner), n: f.firstBlood.n, tick: f.firstBlood.tick }, true);
    }
    if (f.multiKill && rows.get(key.get(normName(f.multiKill.owner)))) record('multiKill', f.multiKill.kills, g, { player: name(f.multiKill.owner), hogName: f.multiKill.hogName, n: f.multiKill.n, tick: f.multiKill.tick });
    record('bloodiest', f.totalDamage, g, {});
    record('mostLeadChanges', f.leadChanges || null, g, {});
    record('longestQuiet', f.quiet ? f.quiet.turns : null, g, f.quiet ? { n: f.quiet.from, tick: f.quiet.tick } : {});
    record('mostTurns', d.turns, g, {});
    record('fewestTurns', d.turns, g, {}, true);
    record('longest', d.ticks, g, {});
    record('shortest', d.ticks, g, {}, true);
    record('mostRevived', f.revived || null, g, {});
  }
  const per = (a, b) => (b ? a / b : 0);
  return {
    games: counted,
    players: [...rows.values()].filter((r) => r.games).map((r) => ({
      player: r.player, games: r.games, wins: r.wins, winRate: per(r.wins, r.games),
      // over all the games, not per game
      totals: { dealt: r.dealt, kills: r.kills, taken: r.taken, lost: r.lost, waterKills: r.waterKills, turns: r.turns, toOwn: r.toOwn, survived: r.survived, hogs: r.hogs, minutes: Math.round(r.ticks / 60000) },
      survivedShare: per(r.survived, r.hogs), leftPerWin: per(r.survivedWon, r.wins), flawless: r.flawless, lastStand: r.lastStand, averagePlace: per(r.places, r.games),
      damageShare: per(r.damageShare, r.games), killShare: per(r.killShare, r.games), mostKills: r.mostKills, worstGame: r.worstGame,
      damagePerGame: per(r.dealt, r.games), takenPerGame: per(r.taken, r.games), damagePerTurn: per(r.dealt, r.turns),
      waterKills: r.waterKills, waterKillsPerGame: per(r.waterKills, r.games), destroyedPerGame: per(r.dealt + r.drowned, r.games),
      killsPerGame: per(r.kills, r.games), lostPerGame: per(r.lost, r.games), killsPerLoss: per(r.kills, r.lost),
      hitRate: per(r.hitTurns, r.turns), skips: r.skips, secondsPerTurn: per(r.thinkTicks, r.turns) / 1000,
      ownDamagePerGame: per(r.toOwn, r.games), ownKills: r.ownKills,
      leadShare: per(r.leadShare, r.games), topDamageGames: r.topDamage, firstBloods: r.firstBloods,
      arsenal: [...r.arsenal.values()].sort((a, b) => b.damage - a.damage || b.uses - a.uses),
      best: r.best, bestGame: r.bestGame, weapons: [...r.weapons].sort((a, b) => b[1] - a[1]).slice(0, 8),
      roles: [...r.roles.values()].sort((a, b) => b.dealt - a.dealt), versus: [...r.versus.values()],
    })),
    records,
  };
}
