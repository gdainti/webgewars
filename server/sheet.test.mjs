import test from 'node:test';
import assert from 'node:assert/strict';
import { performance, demoFacts } from './digest.mjs';
import { parseCsv, parseTable, matchDemo, matchDemos, seasonsView, demoDays, exportUrl, createTableSource, withKnownGames, KNOWN_GAMES, linkedGames } from './sheet.mjs';

const CSV = [
  'date,map,gdainti,NotToday,Arond,FreeWind,comment,info,specialists,duration,screens,xx',
  'ONGOING,_,1,1,0,0,/,,,,,',
  'TOTAL,_,3,2,1,0,/,,,,,',
  ',,,,,,,,,,,',
  'Season 1,,2,1,1,0,gdainti,"first season, no stats",,,,',
  '23.01.2018,castle,,1,,0,"said ""hi"", then won",2018-01-23_22-51_12888,,,,',
  '31.01.2018,christmas,1,,,0,"two lines\nof comment",,,,,',
  '01.02.2018,city,1,,,0,,,,,,',
  '01.02.2018,city,,,1,0,second city of the evening,,,,,',
  'Season 2,,1,1,0,0,,,,,,',
  '06.11.2026,golf,,1,,0,falls,soldier,Soldier,69 мин,https://prnt.sc/abc see the end,',
  '08.11.2026,stage,1,,,0,,,Sniper,70 мин,,',
  '09.11.2026,fruit,,,,0,draw,,,,,',
].join('\n');

const demo = (name, theme, winner, extra = {}) => ({
  name, theme, script: 'The Specialists',
  teams: [{ owner: '_gdainti' }, { owner: 'NotToday' }, { owner: 'Arond' }],
  summary: winner == null ? null : { winners: winner < 0 ? [] : [winner] }, ...extra,
});

test('csv with quotes and line breaks', () => {
  assert.deepEqual(parseCsv('a,"b ""c"", d","e\nf"\n1,2,3'), [['a', 'b "c", d', 'e\nf'], ['1', '2', '3']]);
});

test('the table is read into seasons and games', () => {
  const t = parseTable(CSV);
  assert.deepEqual(t.players, ['gdainti', 'NotToday', 'Arond', 'FreeWind']);
  assert.deepEqual(t.seasons.map((s) => [s.number, s.games.length, s.winner]), [[1, 4, 'gdainti'], [2, 3, null]]);
  assert.deepEqual(t.games.map((g) => g.winner), ['NotToday', 'gdainti', 'gdainti', 'Arond', 'NotToday', 'gdainti', null]);
  assert.equal(t.games[1].comment, 'two lines\nof comment');
  assert.equal(parseTable('some,other,sheet\n1,2,3'), null);
});

test('a game past midnight belongs to the evening before', () => {
  assert.deepEqual(demoDays({ name: '2018-02-01_00-08_12888.hwd' }), ['2018-01-31', '2018-02-01']);
  assert.deepEqual(demoDays({ name: '2026-11-08_23-30_15451.59.hwd' }), ['2026-11-08']);
});

test('a demo finds its row', () => {
  const t = parseTable(CSV);
  // by date and theme, the winner agreeing; standings are those after the game
  const m = matchDemo(t, demo('2026-11-08_23-30_15451.59.hwd', 'Stage', 0));
  assert.equal(m.season, 2);
  assert.equal(m.numberInSeason, 2);
  assert.equal(m.matchedBy, 'date, theme and winner');
  assert.equal(m.survivors, 'Sniper');
  assert.deepEqual(m.standings.map((s) => [s.place, s.player, s.wins]), [[1, 'gdainti', 1], [1, 'NotToday', 1], [3, 'Arond', 0]]);
  // past midnight
  assert.equal(matchDemo(t, demo('2018-02-01_00-08_12888.hwd', 'Christmas', 0)).day, '2018-01-31');
  // the file named in the row wins over everything else
  assert.equal(matchDemo(t, demo('2018-01-23_22-51_12888.hwd', 'Nature', 2, { script: null })).matchedBy, 'file name');
  // the same theme twice in one evening: the winner tells them apart
  assert.equal(matchDemo(t, demo('2018-02-01_22-00_1.hwd', 'City', 2)).comment, 'second city of the evening');
  assert.equal(matchDemo(t, demo('2018-02-01_21-00_1.hwd', 'City', 0)).comment, '');
  // not analyzed yet: date and theme are enough
  assert.equal(matchDemo(t, demo('2026-11-06_23-58_1.hwd', 'Golf', null)).matchedBy, 'date and theme');
  assert.deepEqual(matchDemo(t, demo('2026-11-06_23-58_1.hwd', 'Golf', 1)).links, ['https://prnt.sc/abc']);
  assert.equal(matchDemo(t, demo('2026-11-06_23-58_1.hwd', 'Golf', 1)).notes, 'see the end');
});

test('what does not fit is not matched', () => {
  const t = parseTable(CSV);
  assert.equal(matchDemo(t, demo('2026-11-08_23-30_1.hwd', 'Golf', 0)), null);                       // other theme
  assert.equal(matchDemo(t, demo('2026-11-11_23-30_1.hwd', 'Stage', 0)), null);                      // other day
  assert.equal(matchDemo(t, demo('2026-11-08_23-30_1.hwd', 'Stage', 1)), null);                      // other winner
  assert.equal(matchDemo(t, demo('2026-11-08_23-30_1.hwd', 'Stage', 0, { script: 'Highlander' })), null);
  assert.equal(matchDemo(null, demo('2026-11-08_23-30_1.hwd', 'Stage', 0)), null);
});

test('the spreadsheet link becomes an export address, anything else is refused', () => {
  assert.equal(exportUrl('https://docs.google.com/spreadsheets/d/1AbC_defGHIjklMNOpqrSTUvwxyz012345/edit?gid=42#gid=42'),
    'https://docs.google.com/spreadsheets/d/1AbC_defGHIjklMNOpqrSTUvwxyz012345/export?format=csv&gid=42');
  assert.equal(exportUrl('https://example.com/spreadsheets/d/1AbC_defGHIjklMNOpqrSTUvwxyz012345/edit'), null);
  assert.equal(exportUrl('not a link'), null);
});

test('a sheet that cannot be read is no table, not an error', async () => {
  const link = 'https://docs.google.com/spreadsheets/d/1AbC_defGHIjklMNOpqrSTUvwxyz012345/edit';
  const logs = [];
  const down = createTableSource({ link, log: (l) => logs.push(l), fetchImpl: async () => { throw new Error('is unreachable'); } });
  assert.equal(await down.get(), null);
  assert.equal(logs.length, 1);
  const denied = createTableSource({ link, log() {}, fetchImpl: async () => new Response('<html>sign in</html>', { status: 401 }) });
  assert.equal(await denied.get(), null);
  const html = createTableSource({ link, log() {}, fetchImpl: async () => new Response('<html>sign in</html>') });
  assert.equal(await html.get(), null);
  const ok = createTableSource({ link, log() {}, fetchImpl: async () => new Response(CSV) });
  assert.equal((await ok.get()).games.length, 7);
  assert.equal(await createTableSource({}).get(), null);
});

test('a table date a day off still fits, and says so', () => {
  const t = parseTable(CSV);
  const m = matchDemo(t, demo('2026-11-07_23-48_1.hwd', 'Stage', 0));
  assert.equal(m.day, '2026-11-08');
  assert.match(m.matchedBy, /a day apart/);
  assert.equal(matchDemo(t, demo('2026-11-09_23-48_1.hwd', 'Stage', 0)).day, '2026-11-08');
});

test('a restarted game: the row goes to the demo that was played out', () => {
  const t = parseTable(CSV);
  const aborted = { ...demo('2026-11-08_22-20_1.hwd', 'Stage', -1), id: 'a', size: 3000 };
  aborted.summary = { winners: [], finished: false, duration: 60000 };
  const played = { ...demo('2026-11-08_23-30_1.hwd', 'Stage', 0), id: 'b', size: 88000 };
  played.summary = { winners: [0], finished: true, duration: 4200000 };
  const fresh = { ...demo('2026-11-06_23-58_1.hwd', 'Golf', null), id: 'c', size: 90000 };
  const rows = matchDemos(t, [aborted, played, fresh]);
  assert.deepEqual([...rows.keys()].sort(), ['b', 'c']);
  assert.equal(rows.get('b').numberInSeason, 2);
  assert.equal(matchDemos(null, [played]).size, 0);
});

test('the seasons page gets standings, all-time numbers and records', () => {
  const t = parseTable(CSV);
  const v = seasonsView(t, new Map([[5, 'demo-b']]));
  assert.deepEqual(v.players, ['gdainti', 'NotToday', 'Arond']);
  assert.deepEqual(v.seasons[0].standings.map((s) => [s.place, s.player, s.wins]), [[1, 'gdainti', 2], [2, 'Arond', 1], [2, 'NotToday', 1]]);
  assert.equal(v.seasons[0].leadChanges, 1);                 // NotToday led, then gdainti
  assert.equal(v.seasons[1].games[1].demo, 'demo-b');
  assert.equal(v.seasons[1].games[0].minutes, 69);
  const g = v.allTime[0];
  assert.deepEqual([g.player, g.wins, g.seasonsWon, g.bestStreak, g.currentStreak], ['gdainti', 3, 1, 2, 1]);
  assert.deepEqual(g.form, [false, true, true, false, false, true]);
  assert.deepEqual(v.totals, { games: 7, decided: 6, draws: 1, seasons: 2, first: '2018-01-23', last: '2026-11-09', withDemo: 1 });
  assert.deepEqual(v.survivors, [{ role: 'Sniper', n: 1 }, { role: 'Soldier', n: 1 }]);
  assert.equal(v.length.longest.minutes, 70);
  assert.equal(v.themes.find((x) => x.theme === 'city').games, 2);
  assert.equal(seasonsView(null), null);
  // a season kept only as totals counts with them
  const bare = seasonsView(parseTable(CSV.replace('TOTAL,_,3,2,1,0,/,,,,,', 'Season 0,,5,4,4,0,gdainti,,,,,')));
  assert.deepEqual(bare.allTime.map((p) => p.wins), [8, 6, 5]);
  assert.deepEqual([bare.seasons[0].untracked, bare.totals.games], [13, 20]);
});

test('performance adds the games up per player and keeps the records', () => {
  const team = (owner, o = {}) => ({ owner, turns: 20, skips: 1, hitTurns: 10, thinkTicks: 600000, dealt: 500, toOwn: 20, taken: 400, kills: 4, ownKills: 0, lost: 3, hogs: 8, leadShare: 0.5, best: { damage: 90, n: 7, tick: 5000, hogName: 'Sniper' }, weapons: [[19, 12]], ...o });
  const facts = (o = {}) => ({ totalDamage: 1500, leadChanges: 3, topDamage: 0, firstBlood: { killerOwner: 'NotToday', n: 4, tick: 9000 }, multiKill: null, quiet: null, deaths: {}, revived: 0, ...o });
  const games = [
    { id: 'a', day: '2026-11-06', theme: 'golf', season: 2, digest: { turns: 60, ticks: 3600000, winner: 1, teams: [team('_gdainti'), team('NotToday', { dealt: 700, best: { damage: 150, n: 9, tick: 7000, hogName: 'Demo' } }), team('Stranger')], facts: facts() } },
    { id: 'b', day: '2026-11-08', theme: 'stage', season: 2, digest: { turns: 80, ticks: 4200000, winner: 0, teams: [team('_gdainti', { dealt: 900, leadShare: 0.1 }), team('NotToday')], facts: facts({ totalDamage: 2100 }) } },
    { id: 'c', day: '2026-11-09', theme: 'fruit', season: 2, digest: null },
  ];
  const p = performance(games, ['gdainti', 'NotToday', 'Arond']);
  assert.equal(p.games, 2);
  assert.deepEqual(p.players.map((x) => [x.player, x.games, x.wins, x.damagePerGame, x.firstBloods]), [['gdainti', 2, 1, 700, 0], ['NotToday', 2, 1, 600, 2]]);
  assert.equal(p.players[0].hitRate, 0.5);
  assert.deepEqual([p.records.biggestTurn.value, p.records.biggestTurn.player, p.records.biggestTurn.demo], [150, 'NotToday', 'a']);
  assert.deepEqual([p.records.bloodiest.value, p.records.bloodiest.demo], [2100, 'b']);
  assert.deepEqual([p.records.winFromBehind.player, p.records.winFromBehind.value], ['gdainti', 0.1]);
  assert.equal(p.records.shortest.demo, 'a');
  // per-specialist numbers and head-to-head, when the digests carry them
  const hog = (name, o = {}) => ({ name, turns: 5, dealt: 100, kills: 1, taken: 80, alive: false, deaths: 1, ...o });
  const g2 = [{ id: 'z', day: '2026-11-08', theme: 'stage', season: 2, digest: { turns: 60, ticks: 3600000, winner: 0, facts: facts(), teams: [
    team('_gdainti', { hogList: [hog('Sniper', { dealt: 300, alive: true, deaths: 0 }), hog('Soldier')], dealtTo: [10, 350, 50], killed: [0, 3, 1] }),
    team('NotToday', { hogList: [hog('Sniper')], dealtTo: [200, 0, 100], killed: [2, 0, 1] })] } }];
  const q = performance(g2, ['gdainti', 'NotToday']).players[0];
  assert.deepEqual(q.roles.map((r) => [r.role, r.dealt, r.survived]), [['Sniper', 300, 1], ['Soldier', 100, 0]]);
  assert.deepEqual(q.versus, [{ player: 'NotToday', games: 1, dealt: 350, taken: 200, kills: 3, lost: 2, wins: 1, losses: 0, ahead: 0, behind: 0 }]);
});

test("survivors and lengths come from a game's demo; the table's notes stand in for games without one", () => {
  const t = parseTable(CSV);
  // row 4 (golf) has a demo that saw two survivors and 64 minutes; row 5 (stage) has none
  const v = seasonsView(t, new Map([[4, 'demo-a']]), new Map([[4, { survivors: ['Soldier', 'Engineer'], minutes: 64 }]]));
  const [golf, stage] = v.seasons[1].games;
  assert.deepEqual([golf.survivors, golf.notedSurvivors, golf.minutes, golf.notedMinutes], ['Soldier, Engineer', 'Soldier', 64, 69]);
  assert.deepEqual([stage.survivors, stage.minutes, 'notedSurvivors' in stage], ['Sniper', 70, false]);
  assert.deepEqual(v.survivors, [{ role: 'Engineer', n: 1 }, { role: 'Sniper', n: 1 }, { role: 'Soldier', n: 1 }]);
  assert.deepEqual(v.sources, { survivors: { demo: 1, table: 1 }, minutes: { demo: 1, table: 1 } });
  assert.equal(v.length.average, 67);
  // what a digest says: the winner's hogs alive at the end, the table's winner when the demo has none
  const hog = (name, alive) => ({ name, alive });
  const d = { ticks: 3840000, winner: 1, teams: [{ owner: 'Arond', hogList: [hog('Saint', true)] }, { owner: 'NotToday', hogList: [hog('Sniper', true), hog('Pyro', false)] }] };
  assert.deepEqual(demoFacts(d), { survivors: ['Sniper'], minutes: 64 });
  assert.deepEqual(demoFacts({ ...d, winner: -1 }, 'arond').survivors, ['Saint']);
  assert.equal(demoFacts({ ...d, winner: -1 }).survivors, null);
});

test('totals, shares and records count the listed players only', () => {
  const team = (owner, o = {}) => ({ owner, turns: 10, dealt: 300, taken: 200, kills: 2, lost: 4, hogs: 4, place: 2, hogList: [{ name: 'A', alive: false }], weapons: [], ...o });
  const facts = { totalDamage: 900, firstBlood: null, multiKill: null, quiet: null };
  const games = [
    { id: 'a', day: '2026-01-01', theme: 'golf', digest: { turns: 30, ticks: 600000, winner: 0, facts, teams: [team('Arond', { place: 1, lost: 0, hogList: [{ name: 'A', alive: true }, { name: 'B', alive: true }] }), team('Guest', { dealt: 600, kills: 6 })] } },
    { id: 'b', day: '2026-01-02', theme: 'golf', digest: { turns: 30, ticks: 1200000, winner: 1, facts, teams: [team('Arond'), team('Guest', { place: 1, hogList: [{ name: 'A', alive: true }] })] } },
  ];
  const p = performance(games, ['Arond']);
  const a = p.players[0];
  assert.deepEqual(a.totals, { dealt: 600, kills: 4, taken: 400, lost: 4, waterKills: 0, turns: 20, toOwn: 0, survived: 2, hogs: 8, minutes: 30 });
  assert.deepEqual([a.winRate, a.leftPerWin, a.flawless, a.lastStand, a.averagePlace], [0.5, 2, 1, 0, 1.5]);
  assert.equal(a.damageShare, (1 / 3 + 1 / 2) / 2);
  assert.deepEqual([a.mostKills.kills, a.mostKills.demo], [2, 'a']);
  // the guest's 600 damage and 6 kills are no record: it is not a listed player
  assert.deepEqual([p.records.mostDamage.player, p.records.mostKills.value], ['Arond', 2]);
});

test('a season counts the games not played yet', () => {
  const head = 'date,map,gdainti,NotToday,Arond,FreeWind,comment,info,specialists,duration,screens,xx';
  const empty = ',,,,,,,,,,,';
  const t = parseTable([head,
    'Season 1,,2,1,0,0,gdainti,,,,,', '01.01.2026,city,1,,,0,,,,,,', '02.01.2026,city,,1,,0,,,,,,', '03.01.2026,city,1,,,0,,,,,,',
    'Season 2,,1,0,0,0,,,,,,', '04.01.2026,golf,1,,,0,,,,,,', empty, empty,
    'Season 3,,0,0,0,0,,,,,,', empty, empty, empty, empty, empty, empty].join('\n'));
  assert.deepEqual(t.seasons.map((s) => [s.number, s.games.length, s.planned]), [[1, 3, 3], [2, 1, 3], [3, 0, 3]]);
  const v = seasonsView(t, new Map());
  assert.deepEqual(v.seasons.map((s) => [s.number, s.over, s.left]).sort((a, b) => a[0] - b[0]), [[1, true, 0], [2, false, 2], [3, false, 3]]);
  assert.equal(matchDemo(t, { name: '2026-01-04_22-00', theme: 'Golf', script: 'The Specialists', teams: [{ owner: 'gdainti' }, { owner: 'NotToday' }], summary: { winners: [0] } }).plannedInSeason, 3);
});

test('a link to the game in the "demo" column matches it outright, and keeps the row from other demos', () => {
  const id = 'abcdef0123456789' + '0'.repeat(48), other = '1111222233334444' + '0'.repeat(48);
  const csv = [
    'date,map,gdainti,NotToday,Arond,FreeWind,comment,info,specialists,duration,demo,xx',
    'Season 1,,1,1,0,0,,,,,,',
    `06.11.2026,golf,,1,,0,,,,,https://webgewars.gdainti.com/g-${id.slice(0, 16)} https://prnt.sc/abc,`,
    `10.11.2026,stage,1,,,0,,,,,https://webgewars.gdainti.com/demo.html#g=${other.slice(0, 16)}&t=30,`,
  ].join('\n');
  const t = parseTable(csv);
  // the table dates it weeks off and names another map: the link still finds it
  const m = matchDemo(t, demo('2026-12-01_22-00_1-x.hwd', 'castle', 1, { id }));
  assert.equal(m.matchedBy, 'link in the table');
  assert.equal(m.day, '2026-11-06');
  assert.deepEqual(m.links, ['https://prnt.sc/abc']);
  // a demo of that evening and map, but not the linked one, does not take the row
  assert.equal(matchDemo(t, demo('2026-11-10_23-00_1-y.hwd', 'stage', 0, { id: '9'.repeat(64) })), null);
  assert.equal(matchDemo(t, demo('2026-11-10_23-00_1-y.hwd', 'stage', 0, { id: other })).matchedBy, 'link in the table');
  // the old name of the column is still read
  assert.equal(parseTable(csv.replace(',demo,', ',screens,')).games[0].screens.includes('/g-'), true);
});

test('a season kept only as totals gets its games from the known list; one with rows keeps them', () => {
  const csv = CSV + '\nSeason 3,,1,0,0,0,,,,,,';
  const known = {
    2: [{ day: '2026-11-06', theme: 'golf', winner: 'NotToday', demo: '0123456789abcdef' }],
    3: [{ day: '2027-01-01', theme: 'snow', winner: 'gdainti', demo: 'fedcba9876543210' }, { day: '2027-01-02', theme: 'hell', winner: null, demo: 'aaaaaaaaaaaaaaaa' }],
  };
  const t = withKnownGames(parseTable(csv), known);
  assert.equal(t.seasons[1].games.length, 3);   // season 2 has rows of its own: the list is not used
  const s3 = t.seasons[2];
  assert.deepEqual(s3.games.map((g) => [g.numberInSeason, g.day, g.winner]), [[1, '2027-01-01', 'gdainti'], [2, '2027-01-02', null]]);
  assert.deepEqual(linkedGames(s3.games[0].screens), ['fedcba9876543210']);   // tied to its demo
  assert.equal(s3.planned, 2);
  assert.equal(t.games.at(-1), s3.games[1]);
  const view = seasonsView(t, new Map());
  assert.deepEqual(view.seasons[2].standings.map((x) => [x.player, x.wins]).slice(0, 1), [['gdainti', 1]]);
  assert.equal(view.seasons[2].untracked, 0);
});

test('season 1, from its demos, adds up to the totals the table keeps (gdainti 5, Arond 4, NotToday 4)', () => {
  const g = KNOWN_GAMES[1];
  assert.equal(g.length, 16);
  const wins = (p) => g.filter((x) => x.winner === p).length;
  assert.deepEqual([wins('gdainti'), wins('Arond'), wins('NotToday'), wins(null)], [5, 4, 4, 3]);
});
