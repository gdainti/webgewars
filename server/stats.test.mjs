import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTable } from './sheet.mjs';
import { parseFilter, statsView } from './stats.mjs';

const CSV = [
  'date,map,gdainti,NotToday,Arond,FreeWind,comment,info,specialists,duration,demo,xx',
  'Season 1,,2,1,0,0,,,,,,',
  '23.01.2024,castle,,1,,0,,,,,,',
  '31.01.2024,golf,1,,,0,,,,,,',
  '01.02.2024,city,1,,,0,,,,,,',
  'Season 2,,1,1,1,0,,,,,,',
  '06.11.2025,golf,,1,,0,,,,,,',
  '08.11.2025,stage,1,,,0,,,,,,',
  '09.01.2026,golf,,,1,0,,,,,,',
].join('\n');
const teams = (winner) => ['gdainti', 'NotToday', 'Arond'].map((owner, i) => ({ owner, turns: 10, skips: 0, hitTurns: 5, thinkTicks: 400000, dealt: i === winner ? 500 : 200, toOwn: 0, taken: 300, kills: 2, ownKills: 0, lost: 3, waterKills: 0, drowned: 0, hogs: 8, leadShare: 0.3, weapons: [], arsenal: [], place: i === winner ? 1 : 2, hogList: [], dealtTo: [0, 0, 0], killed: [0, 0, 0] }));
const digest = (winner) => ({ turns: 30, ticks: 3600000, winner, teams: teams(winner), facts: { totalDamage: 900, leadChanges: 1, topDamage: winner, firstBlood: null, multiKill: null, quiet: null, deaths: {}, revived: 0, suddenDeathTurn: null } });
const demos = [
  { id: 'a', mode: 'The Specialists', day: '2025-11-06', theme: 'golf', digest: digest(1) },
  { id: 'b', mode: 'The Specialists', day: '2026-01-09', theme: 'golf', digest: digest(2) },
  { id: 'c', mode: 'Highlander', day: '2025-03-01', theme: 'golf', digest: digest(0) },
];
const matched = new Map([['a', { row: 3, season: 2 }], ['b', { row: 5, season: 2 }]]);
const q = (s) => parseFilter(new URLSearchParams(s));

test('the filter picks the table rows and the demos, and the numbers are of those alone', () => {
  const t = parseTable(CSV);
  const all = statsView(t, matched, demos, q(''));
  assert.equal(all.filter.mode, 'The Specialists');
  assert.equal(all.view.totals.games, 6);
  assert.equal(all.demos, 2);
  assert.deepEqual(all.options.seasons.map((s) => s.season), [1, 2]);

  // seasons and years together: only season 2's games of 2025
  const s2 = statsView(t, matched, demos, q('mode=The Specialists&seasons=2&years=2025'));
  assert.deepEqual(s2.view.seasons.map((s) => [s.number, s.games.length]), [[2, 2]]);
  assert.equal(s2.demos, 1);
  assert.deepEqual(s2.view.allTime.map((p) => [p.player, p.wins]).filter(([, w]) => w), [['gdainti', 1], ['NotToday', 1]]);

  // a map across seasons
  const golf = statsView(t, matched, demos, q('maps=golf'));
  assert.deepEqual(golf.view.seasons.map((s) => s.games.map((g) => g.day)), [['2024-01-31'], ['2025-11-06', '2026-01-09']]);
});

test('other modes and all modes go by the demos and years; seasons are The Specialists\' only', () => {
  const t = parseTable(CSV);
  const hl = statsView(t, matched, demos, q('mode=Highlander&seasons=2'));
  assert.equal(hl.view, null);
  assert.deepEqual(hl.filter.seasons, []);
  assert.deepEqual(hl.options.seasons, []);
  assert.equal(hl.demos, 1);
  assert.deepEqual(hl.options.years.map((y) => y.year), ['2025']);
  const every = statsView(t, matched, demos, q('mode=&years=2025'));
  assert.equal(every.view, null);
  assert.equal(every.demos, 2);
  assert.deepEqual(every.options.modes.map((m) => [m.mode, m.games]), [['The Specialists', 2], ['Highlander', 1]]);
});
