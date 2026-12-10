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

function seasonBlock(v, s, open) {
  const lead = s.standings.filter((x) => x.place === 1).map((x) => x.player);
  const state = s.winner ? `won by <b>${esc(s.winner)}</b>` : s.over && lead.length > 1 ? 'shared' : !s.games.length && !s.untracked ? 'not started' : lead.length === 1 ? `${esc(lead[0])} leads` : 'level at the top';
  const score = s.standings.map((x) => `${esc(x.player)} ${x.wins}`).join(' · ');
  let html = `<details class="season"${open ? ' open' : ''}><summary><b>Season ${s.number}</b> <span class="dim">${plural(s.games.length || s.untracked, 'game')} · ${state}</span><span class="score">${score}</span></summary>`;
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
    html += `<tr><td class="l"><b>${esc(p.player)}</b></td>${cols.map((c) => c.cells[i]).join('')}`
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
    + v.allTime.map((p, i) => `<tr><td class="l">${i + 1}. <b>${esc(p.player)}</b></td><td${i === 0 ? ' class="best"' : ''}>${p.wins}</td><td>${pct(p.share)}</td><td>${p.seasonsWon}</td><td>${p.bestStreak}</td>`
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
