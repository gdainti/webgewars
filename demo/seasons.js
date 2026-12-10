// The Seasons view: the group's games table as seasons, standings, all-time numbers and records.
// Data: GET api/seasons (server/sheet.mjs, seasonsView). Pure rendering; the page wires the clicks.
import { themeLabel } from './themes.js';
import { ammoName } from './ammo.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const theme = (t) => esc(themeLabel(cap(t)));
const pct = (x) => Math.round(x * 100) + '%';
const dayFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const day = (d) => dayFmt.format(new Date(d + 'T00:00:00Z'));
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
// the largest of a row gets the highlight the game statistics use; ties all get it
const cells = (values) => { const max = Math.max(...values); return values.map((v) => `<td${v === max && max > 0 ? ' class="best"' : ''}>${v || '<span class="dim">·</span>'}</td>`).join(''); };
const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const pl = (name) => `<a href="#player=${encodeURIComponent(name)}" data-player="${esc(name)}" title="${esc(name)}'s page"><b>${esc(name)}</b></a>`;
const gameRef = (g, text) => (g.demo ? `<a href="#" data-demo="${esc(g.demo)}" title="Watch this game">${text} ▶</a>` : text);

/** sentences about the table as a whole */
function insights(v) {
  const out = [];
  const [first, second] = v.allTime;
  if (first) {
    out.push(`<b>${esc(first.player)}</b> leads all-time with ${plural(first.wins, 'win')} of ${v.totals.decided} decided games (${pct(first.share)})`
      + (second ? `, ${first.wins - second.wins} ahead of ${esc(second.player)}.` : '.'));
  }
  const champs = [...v.allTime].sort((a, b) => b.seasonsWon - a.seasonsWon);
  if (champs[0] && champs[0].seasonsWon) out.push(`Seasons won: ${champs.filter((p) => p.seasonsWon).map((p) => `<b>${esc(p.player)}</b> ${p.seasonsWon}`).join(', ')}.`);
  const streak = [...v.allTime].sort((a, b) => b.bestStreak - a.bestStreak)[0];
  if (streak && streak.bestStreak > 1) out.push(`Longest winning run: <b>${esc(streak.player)}</b>, ${streak.bestStreak} games in a row.`);
  const hot = v.allTime.filter((p) => p.currentStreak > 1)[0];
  if (hot) out.push(`<b>${esc(hot.player)}</b> is on a run of ${hot.currentStreak} right now.`);
  const dry = [...v.allTime].sort((a, b) => b.longestDrought - a.longestDrought)[0];
  if (dry && dry.longestDrought > 4) out.push(`Longest wait for a win: <b>${esc(dry.player)}</b>, ${dry.longestDrought} games.`);
  const form = [...v.allTime].sort((a, b) => b.form.filter(Boolean).length - a.form.filter(Boolean).length)[0];
  if (form && v.totals.decided >= 10) out.push(`Best form: <b>${esc(form.player)}</b> took ${form.form.filter(Boolean).length} of the last ${form.form.length}.`);
  // a theme one player owns: at least 4 games on it and most of them won by the same player
  const owned = v.themes.map((t) => ({ t, max: Math.max(...t.wins) })).filter((x) => x.t.games >= 4 && x.max / x.t.games >= 0.6)
    .sort((a, b) => b.max / b.t.games - a.max / a.t.games || b.max - a.max).slice(0, 3);
  for (const { t, max } of owned) out.push(`${theme(t.theme)} belongs to <b>${esc(v.players[t.wins.indexOf(max)])}</b>: ${max} of ${t.games} games.`);
  for (const p of v.allTime) {
    if (p.wins >= 10 && p.neverWonOn.length && p.neverWonOn.length <= 4) out.push(`<b>${esc(p.player)}</b> has never won on ${p.neverWonOn.map(theme).join(', ')}.`);
  }
  if (v.soleSurvivors.length) {
    const s = v.soleSurvivors[0], all = v.soleSurvivors.reduce((a, x) => a + x.n, 0);
    out.push(`The last one standing is most often the <b>${esc(s.role)}</b>: ${s.n} of ${all} games that ended with a single survivor.`);
  }
  if (v.length) {
    out.push(`A game takes ${v.length.average} minutes on average (${v.length.noted} games timed); the longest ran ${gameRef(v.length.longest, `${v.length.longest.minutes} min on ${theme(v.length.longest.theme)}`)}, `
      + `the shortest ${gameRef(v.length.shortest, `${v.length.shortest.minutes} min on ${theme(v.length.shortest.theme)}`)}.`);
  }
  const r = v.records;
  if (r.clearestSeason != null) out.push(`Clearest season: ${r.clearestSeason}. Closest: ${r.closestSeasons.map((n) => n).join(', ')}.`);
  if (r.mostLeadChanges && r.mostLeadChanges.changes > 1) out.push(`Season ${r.mostLeadChanges.season} changed its leader ${r.mostLeadChanges.changes} times.`);
  const busiest = [...v.weekdays].sort((a, b) => b.games - a.games)[0];
  if (busiest && busiest.games) out.push(`Most games are played on ${WEEKDAYS[busiest.day]} (${busiest.games}).`);
  if (v.totals.draws) out.push(`${plural(v.totals.draws, 'game')} ended without a winner.`);
  return out;
}

// a season still being played: how many of its games are left, and what the leaders need
const toPlay = (s) => (!s.over && s.left > 0 && s.games.length ? s.left : 0);
const gamesOf = (s) => (toPlay(s) ? `${s.games.length} of ${s.planned} games · ${s.left} to play` : plural(s.games.length || s.untracked, 'game'));
function outlook(s) {
  const left = toPlay(s);
  if (!left) return '';
  const wins = s.standings.map((x) => x.wins).sort((a, b) => b - a);
  const top = wins[0] || 0, lead = s.standings.filter((x) => x.wins === top).map((x) => x.player);
  const rival = lead.length > 1 ? top : wins[1] || 0;
  if (top - rival > left) return `${plural(left, 'game')} still to play, but ${esc(lead[0])} can no longer be caught.`;
  const need = Math.floor((rival + left - top) / 2) + 1;
  return `${plural(left, 'game')} still to play: ${need > left ? 'it can go to the last game' : `${plural(need, 'more win')} would put ${lead.map(esc).join(' or ')} out of reach`}.`;
}

function seasonBlock(v, s, open) {
  const lead = s.standings.filter((x) => x.place === 1).map((x) => x.player);
  const state = s.winner ? `won by <b>${esc(s.winner)}</b>` : s.over && lead.length > 1 ? 'shared' : !s.games.length && !s.untracked ? 'not started' : lead.length === 1 ? `${esc(lead[0])} leads` : 'level at the top';
  const score = s.standings.map((x) => `${esc(x.player)} ${x.wins}`).join(' · ');
  let html = `<details class="season"${open ? ' open' : ''}><summary><b>Season ${s.number}</b> <span class="dim">${gamesOf(s)} · ${state}</span><span class="score">${score}</span><a class="recap" href="#season=${s.number}" data-season="${s.number}">Recap →</a></summary>`;
  if (s.note) html += `<details class="comments"><summary>💬 Season note</summary><p class="quote">${esc(s.note).replace(/\n/g, '<br>')}</p></details>`;
  if (!s.games.length && s.untracked) html += '<p class="dim">Only the totals of this season were kept.</p>';
  if (s.games.length) {
    html += '<div class="scroll"><table><tr><th>#</th><th class="l">Date</th><th class="l">Map</th><th class="l">Winner</th><th class="l">Survived</th><th>Length</th>'
      + v.players.map((p) => `<th title="Wins in the season after this game">${esc(p)}</th>`).join('') + '<th></th></tr>';
    const run = v.players.map(() => 0);
    for (const g of s.games) {
      const i = v.players.indexOf(g.winner);
      if (i >= 0) run[i]++;
      html += `<tr><td>${g.n}</td><td class="l">${day(g.day)}</td><td class="l">${theme(g.theme)}</td><td class="l">${g.winner ? `<b>${esc(g.winner)}</b>` : '<span class="dim">no winner</span>'}</td>`
        + `<td class="l">${esc(g.survivors) || '<span class="dim">–</span>'}</td><td>${g.minutes != null ? g.minutes + ' min' : '<span class="dim">–</span>'}</td>`
        + cells(run)
        + `<td class="acts">${g.demo ? `<button data-demo="${esc(g.demo)}" title="Watch the demo of this game">▶ watch</button>` : ''}`
        + `${g.comment ? `<button class="say" data-comment title="Show what the players wrote about this game">💬</button>` : ''}</td></tr>`;
      if (g.comment) html += `<tr class="commentrow" hidden><td colspan="${7 + v.players.length}" class="l"><p class="quote">${esc(g.comment).replace(/\n/g, '<br>')}</p></td></tr>`;
    }
    html += '</table></div>';
  }
  return html + '</details>';
}

const mmss = (ticks) => { const s = Math.round(ticks / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// a link that opens the game, at a moment of it when the record has one
const watch = (r, text) => `<a href="#" data-demo="${esc(r.demo)}"${r.tick != null ? ` data-tick="${r.tick}"` : ''} title="Watch">${text} ▶</a>`;
const where = (r) => `${theme(r.theme)}, ${day(r.day)}`;

/** what the stored demos say: each player's numbers per game, and the records */
function performanceCards(perf, title, note) {
  if (!perf || !perf.games) return [];
  const P = perf.players;
  const col = (label, hint, value, show = (x) => x, lower = false) => {
    const vals = P.map(value), bestV = lower ? Math.min(...vals) : Math.max(...vals);
    return { label, hint, cells: vals.map((x) => `<td${x === bestV && P.length > 1 && vals.some((y) => y !== x) ? ' class="best"' : ''}>${show(x)}</td>`) };
  };
  const one = (x) => x.toFixed(1), whole = (x) => Math.round(x);
  const cols = [
    col('Games', 'Games of the table with an analyzed demo here', (p) => p.games),
    col('Won', '', (p) => p.wins),
    col('Dmg / game', 'Damage dealt to enemies per game', (p) => p.damagePerGame, whole),
    col('Dmg / turn', 'Damage dealt to enemies per turn played', (p) => p.damagePerTurn, one),
    col('Taken / game', 'Damage taken per game', (p) => p.takenPerGame, whole, true),
    col('Kills / game', '', (p) => p.killsPerGame, one),
    col('Drowned / game', 'Enemy hogs put in the water per game (counted in kills too)', (p) => p.waterKillsPerGame || 0, one),
    col('Destroyed / game', 'Damage dealt plus the health of the enemies drowned, per game', (p) => p.destroyedPerGame || p.damagePerGame, whole),
    col('Lost / game', 'Own hogs lost per game (a revived hog that dies again counts again)', (p) => p.lostPerGame, one, true),
    col('Kills per loss', '', (p) => p.killsPerLoss, (x) => x.toFixed(2)),
    col('Hit rate', 'Share of turns that hurt an enemy', (p) => p.hitRate, pct),
    col('In front', 'Average share of a game spent ahead in damage dealt', (p) => p.leadShare, pct),
    col('Top damage', 'Games in which the player dealt the most damage', (p) => p.topDamageGames),
    col('First bloods', 'Games in which the player made the first kill', (p) => p.firstBloods),
    col('To own / game', 'Damage to the own team per game', (p) => p.ownDamagePerGame, whole, true),
    col('Own kills', 'Own hogs killed, in all games', (p) => p.ownKills, (x) => x, true),
    col('Skips', 'Turns skipped, in all games', (p) => p.skips),
    col('Sec / turn', 'Average length of a turn', (p) => p.secondsPerTurn, whole, true),
  ];
  let html = `<h3>${title}</h3><p class="dim">${note}</p><div class="scroll"><table><tr><th class="l">Player</th>${cols.map((c) => `<th${c.hint ? ` title="${esc(c.hint)}"` : ''}>${c.label}</th>`).join('')}<th>Best turn</th><th class="l">Uses most</th></tr>`;
  P.forEach((p, i) => {
    html += `<tr><td class="l">${pl(p.player)}</td>${cols.map((c) => c.cells[i]).join('')}`
      + `<td>${p.best ? watch(p.best, `${p.best.damage} dmg`) : '–'}</td><td class="l uses">${p.weapons.slice(0, 3).map(([t, n]) => `${esc(ammoName(t))} ${n}`).join(', ')}</td></tr>`;
  });
  const cards = [`<div class="card wide">${html}</table></div></div>`];

  const R = perf.records, list = [];
  const add = (r, text) => { if (r) list.push(text(r)); };
  add(R.biggestTurn, (r) => `Biggest turn: <b>${esc(r.player)}</b>'s ${esc(r.hogName)} dealt ${r.value} damage — ${watch(r, `turn #${r.n}, ${where(r)}`)}`);
  add(R.multiKill, (r) => `Most kills in one turn: ${r.value}, by <b>${esc(r.player)}</b>'s ${esc(r.hogName)} — ${watch(r, `turn #${r.n}, ${where(r)}`)}`);
  add(R.mostDamage, (r) => `Most damage in a game: <b>${esc(r.player)}</b>, ${r.value} — ${watch(r, where(r))}`);
  add(R.mostKills, (r) => `Most kills in a game: <b>${esc(r.player)}</b>, ${r.value} — ${watch(r, where(r))}`);
  add(R.fastestFirstBlood, (r) => `Fastest first blood: turn #${r.value}, by <b>${esc(r.player)}</b> — ${watch(r, where(r))}`);
  add(R.winFromBehind, (r) => `Least likely win: <b>${esc(r.player)}</b> won after leading in damage for ${pct(r.value)} of the turns — ${watch(r, where(r))}`);
  add(R.mostOwnDamage, (r) => `Most damage to the own team: <b>${esc(r.player)}</b>, ${r.value} — ${watch(r, where(r))}`);
  add(R.bloodiest, (r) => `Bloodiest game: ${r.value} damage in all — ${watch(r, where(r))}`);
  add(R.mostLeadChanges, (r) => `Most changes of the damage lead: ${r.value} — ${watch(r, where(r))}`);
  add(R.longestQuiet, (r) => `Longest quiet stretch: ${r.value} turns without damage — ${watch(r, `from turn #${r.n}, ${where(r)}`)}`);
  add(R.mostRevived, (r) => `Most hogs brought back in a game: ${r.value} — ${watch(r, where(r))}`);
  if (perf.games > 1) {
    add(R.longest, (r) => `Longest game: ${mmss(r.value)} — ${watch(r, where(r))}`);
    add(R.shortest, (r) => `Shortest game: ${mmss(r.value)} — ${watch(r, where(r))}`);
    add(R.mostTurns, (r) => `Most turns: ${r.value} — ${watch(r, where(r))}; fewest: ${R.fewestTurns.value} — ${watch(R.fewestTurns, where(R.fewestTurns))}`);
  }
  if (list.length) cards.push(`<div class="card wide"><h3>Records ${title.includes('season') ? 'of the season' : 'in the demos'}</h3><ul class="facts two">${list.map((x) => `<li>${x}</li>`).join('')}</ul></div>`);
  return cards;
}

export function renderSeasons(v) {
  if (!v) return '<p class="dim pad">There is no games table to show.</p>';
  const P = v.players;
  const head = P.map((p) => `<th>${esc(p)}</th>`).join('');
  const cards = [];

  cards.push(`<div class="card"><h3>All time</h3><p class="big">${v.totals.games} games · ${v.totals.seasons} seasons</p>`
    + `<p class="dim">${v.totals.first ? `${day(v.totals.first)} – ${day(v.totals.last)}` : ''} · ${plural(v.totals.withDemo, 'game')} with a demo here</p>`
    + '<div class="scroll"><table><tr><th class="l">Player</th><th>Wins</th><th>Share</th><th>Seasons won</th><th>Best run</th><th>Now</th><th class="l" title="The last ten decided games, oldest first">Last 10</th></tr>'
    + v.allTime.map((p, i) => `<tr><td class="l">${i + 1}. ${pl(p.player)}</td><td${i === 0 ? ' class="best"' : ''}>${p.wins}</td><td>${pct(p.share)}</td><td>${p.seasonsWon}</td><td>${p.bestStreak}</td>`
      + `<td>${p.currentStreak || '<span class="dim">·</span>'}</td><td class="l form">${p.form.map((w) => `<i class="${w ? 'w' : ''}" title="${w ? 'won' : 'did not win'}"></i>`).join('')}</td></tr>`).join('')
    + '</table></div></div>');

  const said = insights(v);
  if (said.length) cards.push(`<div class="card"><h3>Worth knowing</h3><ul class="facts">${said.map((x) => `<li>${x}</li>`).join('')}</ul></div>`);

  cards.push('<div class="card"><h3>Players\' favourites</h3><div class="scroll"><table><tr><th class="l">Player</th><th class="l">Wins most on</th><th class="l">Wins with (survivors)</th><th title="Average noted length of the games won">Avg win</th></tr>'
    + v.allTime.map((p) => `<tr><td class="l"><b>${esc(p.player)}</b></td><td class="l">${p.bestThemes.map((t) => `${theme(t.theme)} ${t.wins}`).join(', ') || '–'}</td>`
      + `<td class="l">${p.roles.map((r) => `${esc(r.role)} ${r.n}`).join(', ') || '–'}</td><td>${p.averageWinMinutes != null ? p.averageWinMinutes + ' min' : '–'}</td></tr>`).join('')
    + '</table></div></div>');

  if (v.survivors.length) {
    const max = v.survivors[0].n;
    cards.push('<div class="card"><h3>Who survives</h3><table><tr><th class="l">Specialist</th><th>Games survived</th><th>As the only one</th></tr>'
      + v.survivors.map((s) => `<tr><td class="l">${esc(s.role)}</td><td${s.n === max ? ' class="best"' : ''}>${s.n}</td><td>${(v.soleSurvivors.find((x) => x.role === s.role) || {}).n || '<span class="dim">·</span>'}</td></tr>`).join('')
      + '</table><p class="dim">Counted from the games whose survivors are noted in the table.</p></div>');
  }

  cards.push(`<div class="card"><h3>Wins by year</h3><table><tr><th class="l">Year</th><th>Games</th>${head}</tr>`
    + v.years.map((y) => `<tr><td class="l">${y.year}</td><td>${y.games}</td>${cells(y.wins)}</tr>`).join('') + '</table></div>');
  cards.push(`<div class="card"><h3>Wins by weekday</h3><table><tr><th class="l">Day</th><th>Games</th>${head}</tr>`
    + v.weekdays.filter((d) => d.games).map((d) => `<tr><td class="l">${WEEKDAYS[d.day]}</td><td>${d.games}</td>${cells(d.wins)}</tr>`).join('') + '</table></div>');

  cards.push(`<div class="card wide"><h3>Wins by map</h3><div class="scroll"><table class="themes"><tr><th class="l">Map</th><th>Games</th>${head}<th>No winner</th></tr>`
    + v.themes.map((t) => `<tr><td class="l">${theme(t.theme)}</td><td>${t.games}</td>${cells(t.wins)}<td>${t.draws || '<span class="dim">·</span>'}</td></tr>`).join('')
    + '</table></div></div>');

  const all = v.performance, now = v.seasonPerformance;
  cards.push(...performanceCards(all, 'How they play — all demos', `From the ${plural(all ? all.games : 0, 'game')} of the table whose demo is stored here and analyzed. Add more demos to widen it.`));
  if (now && now.games && all && now.games < all.games) cards.push(...performanceCards(now, `How they play — season ${now.season}`, `From the ${plural(now.games, 'game')} of season ${now.season} with a demo.`));

  const seasons = [...v.seasons].reverse();
  const current = seasons.find((s) => s.games.length) || seasons[0];
  cards.push(`<div class="card wide"><h3>Seasons</h3>${seasons.map((s) => seasonBlock(v, s, s === current)).join('')}</div>`);
  return cards.join('');
}

const back = '<p class="crumbs"><a href="#seasons" data-all>← All seasons</a></p>';
const card = (title, body, wide = false) => `<div class="card${wide ? ' wide' : ''}"><h3>${title}</h3>${body}</div>`;
const tbl = (head, rows) => `<div class="scroll"><table><tr>${head}</tr>${rows.join('')}</table></div>`;
const num = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '–');

/** one player's page: the table's history, and how they play in the stored demos */
export function renderPlayer(v, name) {
  const p = v && v.allTime.find((x) => norm(x.player) === norm(name));
  if (!p) return back + '<p class="dim pad">No such player in the games table.</p>';
  const i = v.players.indexOf(p.player), rank = v.allTime.indexOf(p) + 1;
  const cards = [];

  cards.push(card(esc(p.player), `<p class="big">${plural(p.wins, 'win')} · ${pct(p.share)} of decided games · #${rank} all-time</p>`
    + `<p>Seasons won: <b>${p.seasonsWon}</b>${p.seasonsWon ? ` (${v.seasons.filter((s) => s.winner === p.player).map((s) => `<a href="#season=${s.number}" data-season="${s.number}">${s.number}</a>`).join(', ')})` : ''}</p>`
    + `<p>Best winning run: <b>${p.bestStreak}</b> · longest wait for a win: <b>${p.longestDrought}</b> games · current run: <b>${p.currentStreak}</b></p>`
    + `<p class="form">Last 10: ${p.form.map((w) => `<i class="${w ? 'w' : ''}" title="${w ? 'won' : 'did not win'}"></i>`).join('')}</p>`
    + (p.averageWinMinutes != null ? `<p class="dim">Wins take ${p.averageWinMinutes} minutes on average (all games: ${v.length ? v.length.average : '–'}).</p>` : '')));

  // season by season
  const rows = v.seasons.filter((s) => s.games.length || s.untracked).map((s) => {
    const st = s.standings.find((x) => x.player === p.player), total = s.standings.reduce((a, x) => a + x.wins, 0);
    return `<tr><td class="l"><a href="#season=${s.number}" data-season="${s.number}">Season ${s.number}</a>${s.winner === p.player ? ' 🏆' : ''}</td><td>${s.games.length || s.untracked}</td>`
      + `<td${st && st.place === 1 ? ' class="best"' : ''}>${st ? st.wins : 0}</td><td>${total ? pct((st ? st.wins : 0) / total) : '–'}</td><td>${st ? st.place : '–'}</td></tr>`;
  }).reverse();
  cards.push(card('Season by season', tbl('<th class="l">Season</th><th>Games</th><th>Wins</th><th>Share of wins</th><th>Place</th>', rows)));

  // maps
  const maps = v.themes.map((t) => ({ t, wins: t.wins[i], rate: t.games ? t.wins[i] / t.games : 0 })).sort((a, b) => b.wins - a.wins || b.rate - a.rate);
  cards.push(card('Maps', tbl('<th class="l">Map</th><th>Games</th><th>Wins</th><th>Win rate</th>',
    maps.map((m) => `<tr><td class="l">${theme(m.t.theme)}</td><td>${m.t.games}</td><td${m.wins === maps[0].wins && m.wins ? ' class="best"' : ''}>${m.wins || '<span class="dim">·</span>'}</td><td>${m.t.games ? pct(m.rate) : '–'}</td></tr>`))));

  cards.push(card('When and with what', (p.roles.length ? `<p><b>Survivors in their wins:</b> ${p.roles.map((r) => `${esc(r.role)} ${r.n}`).join(', ')}</p>` : '')
    + tbl('<th class="l">Year</th><th>Games</th><th>Wins</th><th>Share</th>', v.years.map((y) => `<tr><td class="l">${y.year}</td><td>${y.games}</td><td>${y.wins[i]}</td><td>${y.games ? pct(y.wins[i] / y.games) : '–'}</td></tr>`))
    + tbl('<th class="l">Day</th><th>Games</th><th>Wins</th><th>Share</th>', v.weekdays.filter((d) => d.games).map((d) => `<tr><td class="l">${WEEKDAYS[d.day]}</td><td>${d.games}</td><td>${d.wins[i]}</td><td>${pct(d.wins[i] / d.games)}</td></tr>`))));

  // from the demos
  const perf = v.performance, me = perf && perf.players.find((x) => x.player === p.player);
  if (me) {
    const others = perf.players.filter((x) => x !== me);
    const line = (label, key, show, lower = false) => {
      const mine = me[key], place = 1 + perf.players.filter((x) => (lower ? x[key] < mine : x[key] > mine)).length;
      const avg = others.length ? others.reduce((a, x) => a + x[key], 0) / others.length : mine;
      return `<tr><td class="l">${label}</td><td${place === 1 && perf.players.length > 1 ? ' class="best"' : ''}>${show(mine)}</td><td class="dim">${show(avg)}</td><td>${place}</td></tr>`;
    };
    const whole = (x) => num(x), one = (x) => num(x, 1);
    cards.push(card(`How ${esc(p.player)} plays`, `<p class="dim">From ${plural(me.games, 'game')} with a demo here; ${me.wins} won.</p>`
      + tbl('<th class="l"></th><th>Value</th><th>The others</th><th>Place</th>', [
        line('Damage per game', 'damagePerGame', whole), line('Damage per turn', 'damagePerTurn', one), line('Damage taken per game', 'takenPerGame', whole, true),
        line('Kills per game', 'killsPerGame', one), line('Drowned per game', 'waterKillsPerGame', one), line('Health destroyed per game', 'destroyedPerGame', whole), line('Hogs lost per game', 'lostPerGame', one, true), line('Kills per loss', 'killsPerLoss', (x) => num(x, 2)),
        line('Hit rate', 'hitRate', pct), line('Share of a game in front', 'leadShare', pct), line('Games with the most damage', 'topDamageGames', whole),
        line('First bloods', 'firstBloods', whole), line('Damage to own team per game', 'ownDamagePerGame', whole, true), line('Own hogs killed', 'ownKills', whole, true),
        line('Turns skipped', 'skips', whole), line('Seconds per turn', 'secondsPerTurn', whole, true)])));

    if (me.roles.length) {
      const R = me.roles, maxD = Math.max(...R.map((r) => r.dealt / r.games)), maxS = Math.max(...R.map((r) => r.survived / r.games));
      cards.push(card('Specialists', tbl('<th class="l">Hog</th><th>Games</th><th>Dmg / game</th><th>Dmg / turn</th><th>Kills</th><th>Taken / game</th><th>Deaths</th><th>Survived</th>',
        R.map((r) => `<tr><td class="l">${esc(r.role)}</td><td>${r.games}</td><td${r.dealt / r.games === maxD ? ' class="best"' : ''}>${num(r.dealt / r.games)}</td><td>${r.turns ? num(r.dealt / r.turns, 1) : '–'}</td>`
          + `<td>${r.kills}</td><td>${num(r.taken / r.games)}</td><td>${r.deaths}</td><td${r.survived / r.games === maxS && maxS > 0 ? ' class="best"' : ''}>${pct(r.survived / r.games)}</td></tr>`))
        + '<p class="dim">Each hog by its name: in The Specialists that is its role. Survived: alive at the end of the game.</p>'));
    }
    if (me.versus.length) {
      cards.push(card('Head to head', tbl('<th class="l">Against</th><th>Games</th><th>Dmg dealt</th><th>Dmg taken</th><th>Balance</th><th>Killed</th><th>Lost to</th>',
        me.versus.map((x) => `<tr><td class="l">${pl(x.player)}</td><td>${x.games}</td><td>${x.dealt}</td><td>${x.taken}</td><td${x.dealt > x.taken ? ' class="best"' : ''}>${x.dealt - x.taken > 0 ? '+' : ''}${x.dealt - x.taken}</td><td>${x.kills}</td><td>${x.lost}</td></tr>`))
        + '<p class="dim">Damage and kills between the two players\' hogs, over the games with a demo.</p>'));
    }
    let extra = `<p><b>Uses most:</b> ${me.weapons.map(([t, n]) => `${esc(ammoName(t))} ${n}`).join(', ')}</p>`;
    if (me.best) extra += `<p><b>Best turn:</b> ${me.best.damage} damage with the ${esc(me.best.hogName)} — ${watch(me.best, `turn #${me.best.n}, ${where(me.best)}`)}</p>`;
    if (me.bestGame) extra += `<p><b>Best game:</b> ${me.bestGame.damage} damage, ${plural(me.bestGame.kills, 'kill')} — ${watch(me.bestGame, where(me.bestGame))}</p>`;
    cards.push(card('Weapons and records', extra));
  }

  // every game of the table, newest first, with what the player did where a demo is stored
  const games = v.seasons.flatMap((s) => s.games.map((g) => ({ g, s }))).reverse();
  const grows = games.slice(0, 60).map(({ g, s }) => {
    const mine = g.stats && g.stats.find((x) => norm(x.owner) === norm(p.player));
    const won = g.winner === p.player;
    return `<tr><td class="l">${day(g.day)}</td><td class="l"><a href="#season=${s.number}" data-season="${s.number}">S${s.number}</a> #${g.n}</td><td class="l">${theme(g.theme)}</td>`
      + `<td class="l">${won ? '<b class="won">won</b>' : g.winner ? `<span class="dim">${esc(g.winner)} won</span>` : '<span class="dim">no winner</span>'}</td>`
      + `<td>${mine ? mine.dealt : '<span class="dim">·</span>'}</td><td>${mine ? mine.kills : '<span class="dim">·</span>'}</td><td>${mine ? mine.lost : '<span class="dim">·</span>'}</td>`
      + `<td class="acts">${g.demo ? `<button data-demo="${esc(g.demo)}">▶ watch</button>` : ''}</td></tr>`;
  });
  cards.push(card(`Games${games.length > 60 ? ' — the last 60' : ''}`, tbl('<th class="l">Date</th><th class="l">Season</th><th class="l">Map</th><th class="l">Result</th><th>Damage</th><th>Kills</th><th>Hogs lost</th><th></th>', grows), true));
  return back + cards.join('');
}

/** one season told from start to end */
export function renderSeasonRecap(v, number) {
  const s = v && v.seasons.find((x) => x.number === Number(number));
  if (!s) return back + '<p class="dim pad">No such season in the games table.</p>';
  const P = v.players, cards = [];
  const lead = s.standings.filter((x) => x.place === 1);
  const others = v.seasons.filter((x) => x.games.length || x.untracked);
  const prev = others[others.indexOf(s) - 1], next = others[others.indexOf(s) + 1];
  const nav = `<p class="crumbs"><a href="#seasons" data-all>← All seasons</a>${prev ? ` · <a href="#season=${prev.number}" data-season="${prev.number}">‹ Season ${prev.number}</a>` : ''}${next ? ` · <a href="#season=${next.number}" data-season="${next.number}">Season ${next.number} ›</a>` : ''}</p>`;
  const total = s.standings.reduce((a, x) => a + x.wins, 0);
  const timed = s.games.filter((g) => g.minutes != null);

  let head = `<p class="big">${s.winner ? `🏆 ${pl(s.winner)} won the season` : s.over && lead.length > 1 ? `Shared by ${lead.map((x) => pl(x.player)).join(' and ')}` : lead.length === 1 ? `${pl(lead[0].player)} leads` : 'Level at the top'}</p>`;
  head += `<p class="dim">${gamesOf(s)}${s.games.length ? ` · ${day(s.games[0].day)} – ${day(s.games[s.games.length - 1].day)}` : ''}${timed.length ? ` · ${Math.round(timed.reduce((a, g) => a + g.minutes, 0) / timed.length)} min a game` : ''}</p>`;
  head += tbl('<th class="l">Place</th><th class="l">Player</th><th>Wins</th><th>Share</th>', s.standings.map((x) => `<tr><td class="l">${x.place}</td><td class="l">${pl(x.player)}</td><td${x.place === 1 ? ' class="best"' : ''}>${x.wins}</td><td>${total ? pct(x.wins / total) : '–'}</td></tr>`));
  if (s.note) head += `<details class="comments"><summary>💬 Season note</summary><p class="quote">${esc(s.note).replace(/\n/g, '<br>')}</p></details>`;
  cards.push(card(`Season ${s.number}`, head));

  if (s.games.length) {
    // the story: who led after each game, runs, and when the title was out of reach
    const story = [], run = P.map(() => 0);
    let led = false, leader = '', streak = { player: '', n: 0 }, cur = { player: '', n: 0 }, decidedAt = null;
    s.games.forEach((g, k) => {
      const i = P.indexOf(g.winner);
      if (i >= 0) run[i]++;
      if (g.winner) { cur = cur.player === g.winner ? { player: g.winner, n: cur.n + 1 } : { player: g.winner, n: 1 }; if (cur.n > streak.n) streak = { ...cur }; }
      const max = Math.max(...run), ahead = P.filter((_, j) => run[j] === max);
      if (ahead.length === 1 && ahead[0] !== leader) {
        const score = run.join(' : ');
        story.push(leader ? `After game ${g.n} (${theme(g.theme)}) ${pl(ahead[0])} took the lead from ${esc(leader)}, ${score}.`
          : led ? `${pl(ahead[0])} went in front again in game ${g.n} (${theme(g.theme)}), ${score}.`
          : `${pl(ahead[0])} took the first lead in game ${g.n} (${theme(g.theme)}).`);
        leader = ahead[0]; led = true;
      } else if (ahead.length > 1 && leader && max > 0 && k > 0) {
        const was = leader; leader = '';
        story.push(`Game ${g.n} (${theme(g.theme)}) brought ${ahead.map(esc).join(' and ')} level, ending ${esc(was)}'s lead.`);
      }
      const left = (toPlay(s) ? s.planned : s.games.length) - 1 - k, second = [...run].sort((a, b) => b - a)[1] || 0;
      if (decidedAt == null && (s.over || toPlay(s)) && ahead.length === 1 && max - second > left) decidedAt = g.n;
    });
    if (streak.n > 1) story.push(`Longest run: ${pl(streak.player)}, ${streak.n} wins in a row.`);
    const length = toPlay(s) ? s.planned : s.games.length;
    if (decidedAt != null) story.push(decidedAt === length ? 'The season was decided in its last game.' : `The season was decided after game ${decidedAt}, with ${plural(length - decidedAt, 'game')} to spare.`);
    else if (outlook(s)) story.push(outlook(s));
    const none = s.games.filter((g) => !g.winner).length;
    if (none) story.push(`${plural(none, 'game')} ended without a winner.`);
    const surv = new Map();
    for (const g of s.games) for (const r of g.survivors.split(/[,;/]+/).map((x) => x.trim()).filter(Boolean)) surv.set(r, (surv.get(r) || 0) + 1);
    const top = [...surv].sort((a, b) => b[1] - a[1])[0];
    if (top) story.push(`The specialist that survived most often: ${esc(top[0])}, ${plural(top[1], 'time')}.`);
    if (timed.length > 1) { const sorted = [...timed].sort((a, b) => a.minutes - b.minutes); story.push(`Longest game: ${sorted[sorted.length - 1].minutes} min on ${theme(sorted[sorted.length - 1].theme)}; shortest: ${sorted[0].minutes} min on ${theme(sorted[0].theme)}.`); }
    cards.push(card('How it went', `<ul class="facts">${story.map((x) => `<li>${x}</li>`).join('')}</ul>`));

    // game by game with the running score and, where a demo is stored, each player's damage and kills
    const run2 = P.map(() => 0);
    const rows = s.games.map((g) => {
      const i = P.indexOf(g.winner); if (i >= 0) run2[i]++;
      const stat = (p) => { const x = g.stats && g.stats.find((y) => norm(y.owner) === norm(p)); return x ? `${x.dealt}<span class="dim"> / ${x.kills}</span>` : '<span class="dim">·</span>'; };
      let row = `<tr><td>${g.n}</td><td class="l">${day(g.day)}</td><td class="l">${theme(g.theme)}</td><td class="l">${g.winner ? pl(g.winner) : '<span class="dim">no winner</span>'}</td>`
        + `<td class="l">${esc(g.survivors) || '<span class="dim">–</span>'}</td><td>${g.minutes != null ? g.minutes + ' min' : '<span class="dim">–</span>'}</td><td>${run2.join(' : ')}</td>`
        + P.map((p) => `<td>${stat(p)}</td>`).join('')
        + `<td class="acts">${g.demo ? `<button data-demo="${esc(g.demo)}">▶ watch</button>` : ''}${g.comment ? '<button class="say" data-comment title="Show what the players wrote about this game">💬</button>' : ''}</td></tr>`;
      if (g.comment) row += `<tr class="commentrow" hidden><td colspan="${8 + P.length}" class="l"><p class="quote">${esc(g.comment).replace(/\n/g, '<br>')}</p></td></tr>`;
      return row;
    });
    cards.push(card('Game by game', tbl(`<th>#</th><th class="l">Date</th><th class="l">Map</th><th class="l">Winner</th><th class="l">Survived</th><th>Length</th><th title="${esc(P.join(' : '))}">Score</th>`
      + P.map((p) => `<th title="Damage dealt / kills, from the demo">${esc(p)}</th>`).join('') + '<th></th>', rows)
      + '<p class="dim">Per player: damage dealt / kills, for the games whose demo is stored.</p>', true));
    cards.push(...performanceCards(s.performance, `How they played — season ${s.number}`, `From the ${plural(s.performance ? s.performance.games : 0, 'game')} of this season with a demo.`));
  } else if (s.untracked) cards.push(card('How it went', '<p class="dim">Only the totals of this season were kept.</p>'));
  return nav + cards.join('');
}
