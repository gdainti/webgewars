// The group's games table (a Google spreadsheet): seasons, the games of each season, who won,
// comments. A stored demo is matched to its row, and the row's facts are shown with the game.
//
// Layout of the sheet, as exported to CSV:
//   header:   date, map, <one column per player>, comment, info, specialists, duration, demo, …
//             ("demo" was called "screens": links to the game in the player, /g-<id> or #g=<id>,
//             screenshot links and notes)
//   "Season N" rows start a season; their player columns hold the season's totals, and "comment"
//             names the season's winner once it is over
//   game rows start with a date (dd.mm.yyyy); "map" is the theme, a 1 marks the winner's column
//   other rows (ONGOING, TOTAL, blank) are ignored
//
// Everything here is optional: no address, an unreachable sheet or an unexpected layout mean
// "no table", never an error.
import { normName, ownerOf } from '../demo/players.js';
export { normName };

const REFRESH_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 6000;

/** RFC 4180: quoted fields may hold commas, quotes ("") and line breaks */
export function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** names are compared without case and punctuation: "_gdainti" is the table's "gdainti" */

const pad = (n) => String(n).padStart(2, '0');

/** the parsed table: { players, seasons: [{ number, totals, winner, note, games }], games }, or null if it is not that table */
export function parseTable(csv) {
  const rows = parseCsv(csv);
  const head = (rows[0] || []).map((h) => h.trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  const iDate = col('date'), iMap = col('map'), iComment = col('comment');
  if (iDate !== 0 || iMap !== 1 || iComment < 3) return null;
  const players = rows[0].slice(2, iComment).map((p) => p.trim());
  const cell = (r, name) => { const i = col(name); return i >= 0 ? (r[i] || '').trim() : ''; };

  const seasons = [], games = [];
  const everWon = new Set(players.filter((_, i) => rows.some((r) => /^\d/.test(r[0] || '') && (r[2 + i] || '').trim() === '1')));
  let season = null;
  for (const r of rows.slice(1)) {
    const first = (r[0] || '').trim();
    const s = /^season\s+(\d+)$/i.exec(first);
    if (s) {
      season = {
        number: Number(s[1]),
        totals: players.map((_, i) => Number(r[2 + i]) || 0),
        winner: players.find((p) => normName(p) === normName(cell(r, 'comment'))) || null,
        note: cell(r, 'info'),
        games: [], slots: 0,
      };
      seasons.push(season);
      continue;
    }
    if (season) season.slots++;   // a row of the season, played or still empty
    const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(first);
    if (!d) continue;
    const wins = players.map((_, i) => (r[2 + i] || '').trim() === '1');
    const game = {
      day: `${d[3]}-${pad(d[2])}-${pad(d[1])}`,
      theme: (r[iMap] || '').trim().toLowerCase(),
      winner: wins.filter(Boolean).length === 1 ? players[wins.indexOf(true)] : null,
      comment: cell(r, 'comment'), info: cell(r, 'info'), survivors: cell(r, 'specialists'),
      duration: cell(r, 'duration'), screens: cell(r, 'demo') || cell(r, 'screens'),
      season: season ? season.number : null, numberInSeason: 0, standings: null,
    };
    if (season) {
      season.games.push(game);
      game.numberInSeason = season.games.length;
      // the season's table after this game: wins so far, and the place they give (equal wins share a place)
      const won = players.map((p) => season.games.filter((g) => g.winner === p).length);
      game.standings = players.map((p, i) => ({ player: p, wins: won[i], place: 1 + won.filter((w) => w > won[i]).length }))
        .filter((x) => x.wins > 0 || everWon.has(x.player))   // not a column of someone who never played
        .sort((a, b) => a.place - b.place || a.player.localeCompare(b.player));
    }
    games.push(game);
  }
  // How many games a season is meant to have: the rows the table keeps for it, counting the empty
  // ones of games not played yet. The last season's rows run to the end of the sheet, so there the
  // usual length stands in.
  const counts = new Map();
  for (const s of seasons.slice(0, -1)) if (s.games.length) counts.set(s.slots, (counts.get(s.slots) || 0) + 1);
  const usual = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || 0;
  seasons.forEach((s, i) => {
    const rows = i === seasons.length - 1 ? Math.min(s.slots, usual || s.slots) : s.slots;
    s.planned = Math.max(rows, s.games.length);
  });
  return games.length ? { players, seasons, games } : null;
}

// Games the table keeps only as a season's totals, known from their demos. Season 1 (Jan to Mar
// 2017) has no game rows: its games are the last 16 games of The Specialists that gdainti, NotToday
// and Arond played together before season 2, and their winners add up to the table's totals
// (5, 4, 4; the other three had no winner).
export const KNOWN_GAMES = {
  1: [
    { day: '2017-01-28', theme: 'cheese', winner: 'gdainti', demo: 'e533906edd4eb668' },   // 2017-01-28_17-05
    { day: '2017-02-05', theme: 'desert', winner: 'Arond', demo: '2ce2d14dd4ffd68e' },   // 2017-02-05_21-08
    { day: '2017-02-05', theme: 'cheese', winner: 'Arond', demo: '522de4e329cc5257' },   // 2017-02-05_22-06
    { day: '2017-02-12', theme: 'compost', winner: 'gdainti', demo: 'c9b20e1cb669dedb' },   // 2017-02-12_14-49
    { day: '2017-02-12', theme: 'city', winner: null, demo: '10ccd760a7637c35' },   // 2017-02-12_15-25, not finished
    { day: '2017-02-18', theme: 'desert', winner: null, demo: 'b9630277ed040cd7' },   // 2017-02-18_15-59, the demo does not play
    { day: '2017-02-18', theme: 'city', winner: 'NotToday', demo: 'c9dbbbdc175ed710' },   // 2017-02-18_17-13
    { day: '2017-02-19', theme: 'stage', winner: 'gdainti', demo: '502f8570c31188bb' },   // 2017-02-19_17-53
    { day: '2017-02-19', theme: 'snow', winner: 'NotToday', demo: 'c66e93122eb9e9a7' },   // 2017-02-19_18-54
    { day: '2017-02-23', theme: 'hell', winner: 'gdainti', demo: '9bb89c8bb8b6a359' },   // 2017-02-23_21-47
    { day: '2017-02-24', theme: 'bamboo', winner: 'NotToday', demo: '014f5981e3b479ad' },   // 2017-02-24_21-59
    { day: '2017-02-25', theme: 'castle', winner: null, demo: '09ea44f7d40d55c4' },   // 2017-02-25_23-21, a draw
    { day: '2017-02-26', theme: 'sheep', winner: 'Arond', demo: 'f72856753122524c' },   // 2017-02-26_20-08
    { day: '2017-03-04', theme: 'hoggywood', winner: 'gdainti', demo: '9fd15f358e1347d7' },   // 2017-03-04_13-20
    { day: '2017-03-04', theme: 'underwater', winner: 'Arond', demo: 'f33b05d4348cc630' },   // 2017-03-04_14-55
    { day: '2017-03-12', theme: 'island', winner: 'NotToday', demo: '493687a17ee1e55c' },   // 2017-03-12_14-56
  ],
};
/** the table with the games of KNOWN_GAMES in the seasons that have no game rows of their own */
export function withKnownGames(table, known = KNOWN_GAMES) {
  if (!table) return table;
  for (const s of table.seasons) {
    const list = known[s.number];
    if (!list || s.games.length) continue;
    const added = list.map((k, i) => ({
      day: k.day, theme: k.theme, winner: table.players.find((p) => normName(p) === normName(k.winner)) || null,
      comment: '', info: '', survivors: '', duration: '',
      screens: `https://webgewars.gdainti.com/g-${k.demo}`,   // ties the game to its demo (see linkedGames)
      season: s.number, numberInSeason: i + 1, standings: null, known: true,
    }));
    added.forEach((g, i) => {
      const won = table.players.map((p) => added.slice(0, i + 1).filter((x) => x.winner === p).length);
      g.standings = table.players.map((p, k) => ({ player: p, wins: won[k], place: 1 + won.filter((w) => w > won[k]).length }))
        .filter((x) => list.some((k) => normName(k.winner) === normName(x.player)))
        .sort((a, b) => a.place - b.place || a.player.localeCompare(b.player));
    });
    s.games = added;
    s.planned = Math.max(s.planned, added.length);
    // in the table's order: before the games of the seasons that come later
    const at = table.games.findIndex((g) => g.season != null && g.season > s.number);
    table.games.splice(at < 0 ? table.games.length : at, 0, ...added);
  }
  return table;
}

// a link to a game in the player: …/g-<16 hex> (its own page) or …demo.html#g=<12+ hex>
const GAME_LINK = /https?:\/\/[^\s"<>]*?(?:\/g-([0-9a-f]{16})(?![0-9a-z.])|[#&]g=([0-9a-f]{12,64}))[^\s"<>]*/g;
const LINK = /https?:\/\/[^\s"<>]+/g;
/** the game ids (or their first digits) a cell links to */
export function linkedGames(text) {
  return [...String(text || '').matchAll(GAME_LINK)].map((m) => m[1] || m[2]);
}

const stampOf = (demo) => {
  const m = /(\d{4})-(\d{2})-(\d{2})[_ ](\d{2})-(\d{2})/.exec(demo.name || '');
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : Number(demo.date);
  return Number.isFinite(t) ? t : null;
};
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** the day a demo belongs to: games that run past midnight count for the evening they started */
export function demoDays(demo) {
  const t = stampOf(demo);
  if (t == null) return [];
  // a demo is named when the game ends: before 06:00 it is last evening's game
  return [...new Set([dayOf(t - 6 * 3600_000), dayOf(t)])];
}
/** the table is filled in by hand, sometimes dated a day off: the days either side, tried last */
function nearDays(demo) {
  const t = stampOf(demo);
  if (t == null) return [];
  const exact = demoDays(demo);
  return [dayOf(t - 30 * 3600_000), dayOf(t + 24 * 3600_000)].filter((d) => !exact.includes(d));
}

/**
 * The table row of a stored demo, or null. A row fits when
 *  - its "info" names the demo file (old seasons list the file there), or
 *  - the game is The Specialists, the theme is the row's map, the day is the row's date (the
 *    evening the game started, or a day either side), and the winner, where both sides know one,
 *    is the same.
 */
export function matchDemo(table, demo) {
  if (!table || !demo) return null;
  // a link to the game, put in the table by hand or by the bot, says it outright
  const linked = table.games.filter((g) => linkedGames(g.screens).some((id) => demo.id.startsWith(id)));
  if (linked.length) return describe(table, linked[0], 'link in the table');
  const stamp = /\d{4}-\d{2}-\d{2}[_ ]\d{2}-\d{2}/.exec(demo.name || '');
  if (stamp) {
    const named = table.games.filter((g) => g.info.includes(stamp[0]));
    if (named.length === 1) return describe(table, named[0], 'file name');
  }
  if (demo.script !== 'The Specialists' || !demo.theme) return null;
  const theme = demo.theme.toLowerCase();
  const winners = demo.summary && Array.isArray(demo.summary.winners) ? demo.summary.winners : null;
  const owner = winners && winners.length === 1 && demo.teams[winners[0]] ? normName(ownerOf(demo.teams[winners[0]])) : null;
  const exact = demoDays(demo);
  for (const day of [...exact, ...nearDays(demo)]) {
    // a row that links to another game is that game's
    let fits = table.games.filter((g) => g.day === day && g.theme === theme && !linkedGames(g.screens).length);
    // the same theme twice in an evening is told apart by the winner
    if (owner) fits = fits.filter((g) => !g.winner || normName(g.winner) === owner);
    if (fits.length) {
      return describe(table, fits[0], (owner && fits[0].winner ? 'date, theme and winner' : 'date and theme')
        + (exact.includes(day) ? '' : ' (the table dates it a day apart)'));
    }
  }
  return null;
}

function describe(table, g, matchedBy) {
  const season = table.seasons.find((s) => s.number === g.season) || null;
  return {
    row: table.games.indexOf(g), matchedBy,
    day: g.day, theme: g.theme, winner: g.winner,
    season: g.season, numberInSeason: g.numberInSeason, gamesInSeason: season ? season.games.length : 0,
    plannedInSeason: season ? season.planned : 0,
    seasonWinner: season ? season.winner : null, seasonNote: season ? season.note : '',
    standings: g.standings || [],
    comment: g.comment, info: g.info, survivors: g.survivors, duration: g.duration,
    // other links (screenshots) are shown as links, the rest of the cell as a note
    links: (g.screens.replace(GAME_LINK, '').match(LINK) || []).slice(0, 10),
    notes: g.screens.replace(LINK, '').trim(),
  };
}

/**
 * The rows of many demos at once: Map of demo id -> row. A game that was started again leaves
 * several demos for one row; the row goes to the one that was played to the end (then the longest),
 * the others get none.
 */
export function matchDemos(table, demos) {
  const out = new Map(), claims = new Map();
  if (!table) return out;
  for (const demo of demos) {
    const m = matchDemo(table, demo);
    if (m) claims.set(m.row, [...(claims.get(m.row) || []), { demo, m }]);
  }
  const weight = ({ demo, m }) => [
    m.matchedBy === 'link in the table' ? 1 : 0,
    m.matchedBy.includes('winner') || m.matchedBy === 'file name' ? 1 : 0,
    demo.summary && demo.summary.finished !== false ? 1 : 0,
    (demo.summary && demo.summary.duration) || 0,
    demo.size || 0,
  ];
  for (const list of claims.values()) {
    list.sort((a, b) => { const x = weight(a), y = weight(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; });
    out.set(list[0].demo.id, list[0].m);
  }
  return out;
}

/**
 * The whole table for the seasons page: every season with its games and final standings, all-time
 * numbers per player and facts worth pointing out. `demoOfRow` maps a row to the id of its stored demo;
 * `fromDemo` maps a row to what its demo says: { survivors: [hog names], minutes }. What the demo says
 * goes before the table's hand-written notes, which stand in for the games without a demo.
 */
export function seasonsView(table, demoOfRow = new Map(), fromDemo = new Map()) {
  if (!table) return null;
  const players = table.players.filter((p, i) => table.games.some((g) => g.winner === p) || table.seasons.some((x) => x.totals[i] > 0));
  const rowOf = new Map(table.games.map((g, i) => [g, i]));
  const demoSays = (g) => fromDemo.get(rowOf.get(g));
  const noted = (g) => { const m = /\d+/.exec(g.duration); return m ? Number(m[0]) : null; };
  const minutes = (g) => demoSays(g)?.minutes ?? noted(g);
  const count = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (k != null && k !== '') m.set(k, (m.get(k) || 0) + 1); } return m; };
  const top = (m) => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  const notedRoles = (g) => g.survivors.split(/[,;/]+/).map((r) => r.trim()).filter(Boolean);
  const roles = (g) => demoSays(g)?.survivors ?? notedRoles(g);
  const same = (a, b) => [...a].map(normName).sort().join() === [...b].map(normName).sort().join();

  const seasons = table.seasons.map((s) => {
    // a season kept only as totals (no game rows) still counts with those totals
    const wins = players.map((p) => (s.games.length ? s.games.filter((g) => g.winner === p).length : s.totals[table.players.indexOf(p)] || 0));
    const standings = players.map((p, i) => ({ player: p, wins: wins[i], place: 1 + wins.filter((w) => w > wins[i]).length }))
      .sort((a, b) => a.place - b.place || a.player.localeCompare(b.player));
    // who was in front after each game: '' while the lead is shared
    let lead = '', changes = 0;
    const run = players.map(() => 0);
    for (const g of s.games) {
      const i = players.indexOf(g.winner);
      if (i >= 0) run[i]++;
      const max = Math.max(...run), ahead = players.filter((_, k) => run[k] === max);
      const now = ahead.length === 1 ? ahead[0] : '';
      if (now && now !== lead) { if (lead) changes++; lead = now; }
    }
    const sorted = [...wins].sort((a, b) => b - a);
    return {
      number: s.number, winner: s.winner, note: s.note, standings, leadChanges: changes,
      over: Boolean(s.winner) || (s.games.length > 0 && s.games.length >= s.planned)
        || (s !== table.seasons[table.seasons.length - 1] && s !== [...table.seasons].reverse().find((x) => x.games.length)),
      planned: s.planned, left: Math.max(0, s.planned - s.games.length),
      untracked: s.games.length ? 0 : wins.reduce((a, b) => a + b, 0),
      margin: sorted.length > 1 ? sorted[0] - sorted[1] : 0,
      games: s.games.map((g) => ({
        n: g.numberInSeason, day: g.day, theme: g.theme, winner: g.winner, survivors: roles(g).join(', '), minutes: minutes(g),
        // the table's own notes, where the demo says otherwise
        ...(demoSays(g) && g.survivors && !same(roles(g), notedRoles(g)) ? { notedSurvivors: g.survivors } : {}),
        ...(demoSays(g) && noted(g) != null && noted(g) !== minutes(g) ? { notedMinutes: noted(g) } : {}),
        comment: [g.comment, g.info].filter(Boolean).join('\n\n'),
        demo: demoOfRow.get(table.games.indexOf(g)) ?? null,
      })),
    };
  });

  const games = table.games, decided = games.filter((g) => g.winner);
  // wins of the seasons that have no game rows
  const bare = table.seasons.filter((x) => !x.games.length);
  const extra = (p) => bare.reduce((a, x) => a + (x.totals[table.players.indexOf(p)] || 0), 0);
  const extraAll = players.reduce((a, p) => a + extra(p), 0);
  const allTime = players.map((p) => {
    let best = 0, run = 0;
    for (const g of decided) { run = g.winner === p ? run + 1 : 0; best = Math.max(best, run); }
    let dry = 0, worst = 0;
    for (const g of decided) { dry = g.winner === p ? 0 : dry + 1; worst = Math.max(worst, dry); }
    const themes = top(count(decided.filter((g) => g.winner === p), (g) => g.theme));
    const never = [...new Set(games.map((g) => g.theme))].filter((t) => !themes.some(([k]) => k === t)).sort();
    const won = decided.filter((g) => g.winner === p);
    const mins = won.map(minutes).filter((m) => m != null);
    return {
      player: p, wins: won.length + extra(p), share: decided.length + extraAll ? (won.length + extra(p)) / (decided.length + extraAll) : 0,
      seasonsWon: table.seasons.filter((s) => s.winner === p).length,
      bestStreak: best, currentStreak: run, longestDrought: worst,
      form: decided.slice(-10).map((g) => g.winner === p),
      bestThemes: themes.slice(0, 3).map(([theme, wins]) => ({ theme, wins })), neverWonOn: never,
      roles: top(count(won.flatMap(roles), (r) => r)).slice(0, 4).map(([role, n]) => ({ role, n })),
      averageWinMinutes: mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null,
    };
  }).sort((a, b) => b.wins - a.wins || a.player.localeCompare(b.player));

  const themeNames = [...new Set(games.map((g) => g.theme))].sort();
  const themes = themeNames.map((theme) => {
    const on = games.filter((g) => g.theme === theme);
    return { theme, games: on.length, wins: players.map((p) => on.filter((g) => g.winner === p).length), draws: on.filter((g) => !g.winner).length };
  });
  const timed = games.filter((g) => minutes(g) != null);
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const on = games.filter((g) => new Date(g.day + 'T00:00:00Z').getUTCDay() === d);
    return { day: d, games: on.length, wins: players.map((p) => on.filter((g) => g.winner === p).length) };
  });
  const years = top(count(games, (g) => g.day.slice(0, 4))).sort((a, b) => a[0].localeCompare(b[0])).map(([year]) => {
    const on = games.filter((g) => g.day.startsWith(year));
    return { year, games: on.length, wins: players.map((p) => on.filter((g) => g.winner === p).length) };
  });
  const ref = (g) => g && { day: g.day, theme: g.theme, winner: g.winner, season: g.season, minutes: minutes(g), demo: demoOfRow.get(games.indexOf(g)) ?? null };
  const byLength = [...timed].sort((a, b) => minutes(a) - minutes(b));
  const done = seasons.filter((s) => s.winner);
  return {
    players, seasons, allTime, themes, weekdays, years,
    totals: { games: games.length + extraAll, decided: decided.length + extraAll, draws: games.length - decided.length, seasons: seasons.length,
      first: games[0]?.day ?? null, last: games[games.length - 1]?.day ?? null, withDemo: demoOfRow.size },
    // how many of the survivors and lengths came from a demo, the rest from the table's notes
    sources: {
      survivors: { demo: games.filter((g) => demoSays(g)?.survivors).length, table: games.filter((g) => !demoSays(g)?.survivors && notedRoles(g).length).length },
      minutes: { demo: games.filter((g) => demoSays(g)?.minutes != null).length, table: games.filter((g) => demoSays(g)?.minutes == null && noted(g) != null).length },
    },
    survivors: top(count(games.flatMap(roles), (r) => r)).map(([role, n]) => ({ role, n })),
    soleSurvivors: top(count(games.filter((g) => roles(g).length === 1), (g) => roles(g)[0])).map(([role, n]) => ({ role, n })),
    length: timed.length ? {
      noted: timed.length, average: Math.round(timed.reduce((a, g) => a + minutes(g), 0) / timed.length),
      shortest: ref(byLength[0]), longest: ref(byLength[byLength.length - 1]),
    } : null,
    records: {
      closestSeasons: done.filter((s) => s.margin === Math.min(...done.map((x) => x.margin))).map((s) => s.number),
      clearestSeason: done.length ? [...done].sort((a, b) => b.margin - a.margin)[0].number : null,
      mostLeadChanges: seasons.length ? [...seasons].sort((a, b) => b.leadChanges - a.leadChanges)[0] && { season: [...seasons].sort((a, b) => b.leadChanges - a.leadChanges)[0].number, changes: Math.max(...seasons.map((s) => s.leadChanges)) } : null,
    },
  };
}

/** the CSV export address of a spreadsheet's "edit" link, or null */
export function exportUrl(link) {
  let url;
  try { url = new URL(link); } catch { return null; }
  const id = /\/spreadsheets\/d\/([\w-]{20,})/.exec(url.pathname);
  if (url.hostname !== 'docs.google.com' || !id) return null;
  const gid = /gid=(\d+)/.exec(url.search + url.hash);
  return `https://docs.google.com/spreadsheets/d/${id[1]}/export?format=csv${gid ? `&gid=${gid[1]}` : ''}`;
}

/**
 * The table, fetched now and then and kept in memory. get() answers with what is known: it waits
 * for the first fetch only, later ones happen behind an answer. Never throws.
 */
export function createTableSource({ link, log = console.log, fetchImpl = fetch } = {}) {
  const url = link ? exportUrl(link) : null;
  if (!url) return { why: link ? 'off (STATS_SPREADSHEET_URL is not a Google spreadsheet link)' : 'off (STATS_SPREADSHEET_URL is empty)', get: async () => null };
  let table = null, fetchedAt = 0, running = null, warnedAt = 0;
  const refresh = () => (running ??= (async () => {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'follow' });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      const parsed = parseTable(await res.text());
      if (!parsed) throw new Error('is not laid out as the games table');
      table = withKnownGames(parsed);
    } catch (e) {
      if (Date.now() - warnedAt > REFRESH_MS) { warnedAt = Date.now(); log(`[table] the spreadsheet ${e.message || e}; going on without it`); }
    } finally { fetchedAt = Date.now(); running = null; }
    return table;
  })());
  return {
    why: 'on',
    async get() {
      if (!fetchedAt) return refresh();
      if (Date.now() - fetchedAt > REFRESH_MS) refresh();
      return table;
    },
  };
}
