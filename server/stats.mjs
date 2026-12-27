// The stats page with a filter: a game mode (or all of them), and any years and maps; for The
// Specialists, the mode the games table keeps, any of its seasons too.
// Everything on the page is worked out from the games that pass it: the games table's rows (wins,
// seasons, maps) and the stored demos (how they play, awards, records).
import { seasonsView, normName } from './sheet.mjs';
import { demoFacts, performance } from './digest.mjs';

// the games table keeps The Specialists only
export const TABLE_MODE = 'The Specialists';
// someone who played a few of the games has no numbers worth comparing: per game, one lucky
// evening would win every award
const MIN_GAMES = 3, MIN_SHARE = 0.1;

const list = (s) => [...new Set(String(s || '').split(',').map((x) => x.trim()).filter(Boolean))];
/** the filter from the address: ?mode=…&seasons=10,11&years=2025&maps=golf,stage */
export function parseFilter(q) {
  return {
    mode: q.get('mode') ?? TABLE_MODE,
    seasons: list(q.get('seasons')).map(Number).filter(Number.isInteger),
    years: list(q.get('years')).filter((y) => /^\d{4}$/.test(y)),
    maps: list(q.get('maps')).map((m) => m.toLowerCase()),
  };
}

/**
 * table: the parsed games table or null; matched: Map demo id -> its row (matchDemos);
 * demos: [{ id, mode, day, theme, digest }] every analyzed demo. Returns what the page shows.
 */
export function statsView(table, matched, demos, filter) {
  const { mode, years, maps } = filter;
  const seasons = mode === TABLE_MODE ? filter.seasons : [];
  const rowOf = new Map([...matched].map(([id, m]) => [id, m]));
  // the table is of The Specialists only: its rows (and seasons) go with that mode alone
  const withTable = !!table && mode === TABLE_MODE;
  const all = demos.map((d) => ({ ...d, season: rowOf.get(d.id)?.season ?? null, row: rowOf.get(d.id)?.row ?? null }));

  // what can be chosen: the modes over every demo; seasons, years and maps within the chosen mode
  const modes = [...all.reduce((m, d) => m.set(d.mode, (m.get(d.mode) || 0) + 1), new Map())]
    .map(([name, games]) => ({ mode: name, games })).sort((a, b) => b.games - a.games);
  const inMode = all.filter((d) => !mode || d.mode === mode);
  const count = (values) => [...values.reduce((m, v) => (v == null || v === '' ? m : m.set(v, (m.get(v) || 0) + 1)), new Map())];
  const tableGames = withTable ? table.games : [];
  const options = {
    modes,
    seasons: withTable ? table.seasons.filter((s) => s.games.length).map((s) => ({ season: s.number, games: s.games.length })) : [],
    years: count([...tableGames.map((g) => g.day.slice(0, 4)), ...inMode.filter((d) => d.row == null || !withTable).map((d) => d.day.slice(0, 4))])
      .sort((a, b) => b[0].localeCompare(a[0])).map(([year, games]) => ({ year, games })),
    maps: count([...tableGames.map((g) => g.theme), ...inMode.filter((d) => d.row == null || !withTable).map((d) => d.theme)])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([map, games]) => ({ map, games })),
  };

  const keep = (day, theme, season) => (!seasons.length || seasons.includes(season))
    && (!years.length || years.includes(day.slice(0, 4))) && (!maps.length || maps.includes(theme));
  const picked = inMode.filter((d) => keep(d.day, d.theme, d.season));

  // the table's part: its rows that pass, as a table of their own, so that every number of it
  // (wins, seasons, maps, weekdays) is of those rows only
  let view = null;
  if (withTable) {
    const rows = table.games.map((g, i) => ({ g, i })).filter(({ g }) => keep(g.day, g.theme, g.season));
    const index = new Map(rows.map(({ i }, k) => [i, k]));
    const narrowed = years.length || maps.length;
    const sub = {
      players: table.players,
      // a season kept only as totals has no rows to filter: it counts while only seasons are chosen
      seasons: table.seasons.filter((s) => (!seasons.length || seasons.includes(s.number)) && (s.games.length ? s.games.some((g) => index.has(table.games.indexOf(g))) : !narrowed))
        .map((s) => ({ ...s, games: s.games.filter((g) => index.has(table.games.indexOf(g))) })),
      games: rows.map(({ g }) => g),
    };
    if (sub.games.length || sub.seasons.length) {
      const demoOfRow = new Map(), fromDemo = new Map();
      for (const d of picked) if (d.row != null && index.has(d.row)) {
        demoOfRow.set(index.get(d.row), d.id);
        fromDemo.set(index.get(d.row), demoFacts(d.digest, table.games[d.row].winner));
      }
      view = seasonsView(sub, demoOfRow, fromDemo);
      // the season recaps link to a season as a whole; what every player did in each game, for its table
      const byId = new Map(picked.map((d) => [d.id, d]));
      for (const s of view.seasons) for (const game of s.games) {
        const d = game.demo && byId.get(game.demo)?.digest;
        if (d) { game.turns = d.turns; game.ticks = d.ticks; }
      }
    }
  }

  // the demos' part: the players with enough of the games, by the table's names where it has them
  const names = new Map((table ? table.players : []).map((p) => [normName(p), p]));
  const played = new Map();
  for (const d of picked) for (const t of d.digest.teams) {
    if (!t.owner) continue;
    const name = names.get(normName(t.owner)) || t.owner;
    played.set(name, (played.get(name) || 0) + 1);
  }
  const minGames = Math.min(Math.max(MIN_GAMES, Math.ceil(picked.length * MIN_SHARE)), Math.max(1, picked.length));
  const perf = performance(picked, [...played].filter(([, n]) => n >= minGames).map(([p]) => p));
  perf.players.sort((a, b) => b.games - a.games || b.wins - a.wins);
  return { filter: { ...filter, seasons }, options, withTable, demos: picked.length, minGames, performance: perf, view };
}
