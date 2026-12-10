// The group's games table (a Google spreadsheet): seasons, the games of each season, who won,
// comments. A stored demo is matched to its row, and the row's facts are shown with the game.
//
// Layout of the sheet, as exported to CSV:
//   header:   date, map, <one column per player>, comment, info, specialists, duration, screens, …
//   "Season N" rows start a season; their player columns hold the season's totals, and "comment"
//             names the season's winner once it is over
//   game rows start with a date (dd.mm.yyyy); "map" is the theme, a 1 marks the winner's column
//   other rows (ONGOING, TOTAL, blank) are ignored
//
// Everything here is optional: no address, an unreachable sheet or an unexpected layout mean
// "no table", never an error.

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
export const normName = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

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
        games: [],
      };
      seasons.push(season);
      continue;
    }
    const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(first);
    if (!d) continue;
    const wins = players.map((_, i) => (r[2 + i] || '').trim() === '1');
    const game = {
      day: `${d[3]}-${pad(d[2])}-${pad(d[1])}`,
      theme: (r[iMap] || '').trim().toLowerCase(),
      winner: wins.filter(Boolean).length === 1 ? players[wins.indexOf(true)] : null,
      comment: cell(r, 'comment'), info: cell(r, 'info'), survivors: cell(r, 'specialists'),
      duration: cell(r, 'duration'), screens: cell(r, 'screens'),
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
  return games.length ? { players, seasons, games } : null;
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
  const stamp = /\d{4}-\d{2}-\d{2}[_ ]\d{2}-\d{2}/.exec(demo.name || '');
  if (stamp) {
    const named = table.games.filter((g) => g.info.includes(stamp[0]));
    if (named.length === 1) return describe(table, named[0], 'file name');
  }
  if (demo.script !== 'The Specialists' || !demo.theme) return null;
  const theme = demo.theme.toLowerCase();
  const winners = demo.summary && Array.isArray(demo.summary.winners) ? demo.summary.winners : null;
  const owner = winners && winners.length === 1 && demo.teams[winners[0]] ? normName(demo.teams[winners[0]].owner) : null;
  const exact = demoDays(demo);
  for (const day of [...exact, ...nearDays(demo)]) {
    let fits = table.games.filter((g) => g.day === day && g.theme === theme);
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
    seasonWinner: season ? season.winner : null, seasonNote: season ? season.note : '',
    standings: g.standings || [],
    comment: g.comment, info: g.info, survivors: g.survivors, duration: g.duration,
    links: (g.screens.match(/https?:\/\/[^\s"<>]+/g) || []).slice(0, 10),
    notes: g.screens.replace(/https?:\/\/[^\s"<>]+/g, '').trim(),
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
      table = parsed;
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
