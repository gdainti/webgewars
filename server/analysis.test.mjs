import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTurns, computeStats, EV, dropRefused } from '../demo/analysis.js';

const info = { vars: {}, teams: [
  { name: 'A', owner: 'a', color: 0, hogs: [{ name: 'a1' }, { name: 'a2' }] },
  { name: 'B', owner: 'b', color: 1, hogs: [{ name: 'b1' }, { name: 'b2' }] },
] };

test('a drowning is the kill of whoever is on turn, with the health the water took', () => {
  const events = [
    [1000, EV.turn, 0, 0, 0, 0],
    [1500, EV.damage, 16, 0, 30, 0],     // a1 shoots b1…
    [2000, EV.damage, 16, 0, 70, 3],     // …into the water with 70 health left
    [2100, EV.damage, 1, 0, 10, 0],      // and scratches its own a2
    [5000, EV.turn, 17, 0, 0, 0],
    [6000, EV.damage, 1, 0, 90, 3],      // b2 knocks a2 in; the engine names a1, who damaged it last
  ];
  const turns = buildTurns(events, info);
  const st = computeStats(events, turns, info, new Map([[0, 100], [17, 100]]), 9000);
  const [A, B] = st.teams;
  assert.deepEqual([A.kills, A.waterKills, A.drowned, A.dealtEnemy, A.teamKills], [1, 1, 70, 30, 0]);
  assert.deepEqual([B.kills, B.waterKills, B.drowned, B.dealtEnemy], [1, 1, 90, 0]);
  assert.deepEqual(st.deaths.map((d) => [d.hog, d.killer, d.drowned, d.lost]), [[16, 0, true, 70], [1, 17, true, 90]]);
  assert.equal(st.kills[1][0], 1);
  const v = turns[1].victims.get(1);
  assert.deepEqual([v.killed, v.drowned, v.lost, v.killer, v.damage], [true, true, 90, 17, 0]);
});

test('a hog the rising water of Sudden Death takes is nobody\'s kill', () => {
  const events = [[1000, EV.turn, 0, 0, 0, 0], [1500, EV.damage, 16, 0, 20, 0], [4000, EV.damage, 16, 0, 1, 7]];
  const turns = buildTurns(events, info);
  const st = computeStats(events, turns, info, new Map([[0, 100], [1, 100], [17, 100]]), 9000);
  assert.deepEqual([st.teams[0].kills, st.teams[0].waterKills, st.teams[0].drowned, st.teams[1].lost], [0, 0, 0, 1]);
  assert.deepEqual(st.deaths.map((d) => [d.hog, d.killer, d.drowned, d.waterRose]), [[16, -1, true, true]]);
  assert.equal(st.kills[2][1], 1);   // the row of deaths that were nobody's doing
  assert.deepEqual([turns[0].victims.get(16).killer, turns[0].victims.get(16).waterRose], [-1, true]);
});

test('a death from an analysis made before drownings were reported counts as before', () => {
  const events = [[1000, EV.turn, 0, 0, 0, 0], [1500, EV.damage, 16, 0, 100, 0], [1600, EV.damage, 16, 0, 0, 1]];
  const st = computeStats(events, buildTurns(events, info), info, new Map([[0, 100], [1, 100], [17, 100]]), 9000);
  assert.deepEqual([st.teams[0].kills, st.teams[0].waterKills, st.teams[0].drowned, st.deaths[0].drowned], [1, 0, 0, false]);
});

test('a weapon use the game refused is taken back', () => {
  const GIRDER = 20;
  const events = [
    [1000, EV.turn, 0, 0, 0, 0],
    [1100, EV.ammo, 0, GIRDER, 0, 0],    // placed
    [1200, EV.ammo, 0, GIRDER, 0, 0],    // does not fit…
    [1200, 11, 0, 0, 0, 0],              // …and is refused
    [1300, EV.ammo, 0, GIRDER, 0, 0],    // refused again
    [1300, 11, 0, 0, 0, 0],
    [1400, EV.ammo, 0, GIRDER, 0, 0],    // placed
    [5000, EV.turn, 17, 0, 0, 0],
    [5100, 11, 0, 0, 0, 0],              // nothing of this turn to take back
  ];
  const kept = dropRefused(events);
  assert.deepEqual(kept.map((e) => e[0]), [1000, 1100, 1400, 5000]);
  assert.equal(dropRefused(kept), kept);   // nothing to drop: the same list
});
