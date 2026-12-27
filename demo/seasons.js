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
    out.push(`<b>${esc(first.player)}</b> leads with ${plural(first.wins, 'win')} of ${v.totals.decided} decided games (${pct(first.share)})`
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
    out.push(`A game takes ${v.length.average} minutes on average (${v.length.noted} games timed${v.sources ? `, ${v.sources.minutes.demo} of them by their demo` : ''}); the longest ran ${gameRef(v.length.longest, `${v.length.longest.minutes} min on ${theme(v.length.longest.theme)}`)}, `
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

// survivors and length: the demo's where there is one; the table's note, if it differs, on hover
const survivedCell = (g) => `<td class="l"${g.notedSurvivors ? ` title="${esc(`From the demo. The table notes: ${g.notedSurvivors}`)}"` : ''}>${esc(g.survivors) || '<span class="dim">–</span>'}${g.notedSurvivors ? '<sup class="dim">*</sup>' : ''}</td>`;
const minutesCell = (g) => `<td${g.notedMinutes != null ? ` title="${esc(`From the demo. The table notes ${g.notedMinutes} min`)}"` : ''}>${g.minutes != null ? g.minutes + ' min' : '<span class="dim">–</span>'}</td>`;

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
        + survivedCell(g) + minutesCell(g)
        + cells(run)
        + `<td class="acts">${g.demo ? `<button data-demo="${esc(g.demo)}" title="Watch the demo of this game">▶ watch</button>` : ''}`
        + `${g.comment ? `<button class="say" data-comment title="Show what the players wrote about this game">💬</button>` : ''}</td></tr>`;
      if (g.comment) html += `<tr class="commentrow" hidden><td colspan="${7 + v.players.length}" class="l"><p class="quote">${esc(g.comment).replace(/\n/g, '<br>')}</p></td></tr>`;
    }
    html += '</table></div>';
  }
  return html + '</details>';
}

const card = (title, body, wide = false) => `<div class="card${wide ? ' wide' : ''}"><h3>${title}</h3>${body}</div>`;
const tbl = (head, rows) => `<div class="scroll"><table><tr>${head}</tr>${rows.join('')}</table></div>`;
const num = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const back = '<p class="crumbs"><a href="#seasons" data-all>← Stats</a></p>';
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

  // all games added up, and how they end
  const hours = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
  const tot = [
    col('Win rate', 'Share of the games won', (p) => p.winRate, pct),
    col('Damage', 'Damage dealt to enemies, all games', (p) => p.totals.dealt),
    col('Kills', 'Enemy hogs killed, all games', (p) => p.totals.kills),
    col('Drowned', 'Enemy hogs put in the water, all games', (p) => p.totals.waterKills),
    col('Taken', 'Damage taken, all games', (p) => p.totals.taken, (x) => x, true),
    col('Hogs lost', 'Own hogs lost, all games', (p) => p.totals.lost, (x) => x, true),
    col('Turns', 'Turns played, all games', (p) => p.totals.turns),
    col('Played', 'Time in games', (p) => p.totals.minutes, hours),
    col('Dmg share', 'Average share of a game\'s damage to enemies that was the player\'s', (p) => p.damageShare, pct),
    col('Kill share', 'Average share of a game\'s kills that were the player\'s', (p) => p.killShare, pct),
    col('Left per win', 'Own hogs still alive at the end of a game won, on average', (p) => p.leftPerWin, (x) => x.toFixed(1)),
    col('Last hog', 'Games won with a single hog left', (p) => p.lastStand),
    col('Avg place', 'Average finishing place: the winner first, then by who lasted longer', (p) => p.averagePlace, (x) => x.toFixed(2), true),
  ];
  let th = `<h3>All games added up</h3><div class="scroll"><table><tr><th class="l">Player</th><th>Games</th>${tot.map((c) => `<th${c.hint ? ` title="${esc(c.hint)}"` : ''}>${c.label}</th>`).join('')}<th>Most kills</th></tr>`;
  P.forEach((p, i) => {
    th += `<tr><td class="l">${pl(p.player)}</td><td>${p.games}</td>${tot.map((c) => c.cells[i]).join('')}<td>${p.mostKills && p.mostKills.kills ? watch(p.mostKills, `${p.mostKills.kills} in a game`) : '–'}</td></tr>`;
  });
  cards.push(`<div class="card wide">${th}</table></div></div>`);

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
  if (list.length) cards.push(`<div class="card wide"><h3>${/^How they play/.test(title) ? 'Records' + title.slice('How they play'.length) : `Records ${/season \d/.test(title) ? 'of the season' : 'in the demos'}`}</h3><ul class="facts two">${list.map((x) => `<li>${x}</li>`).join('')}</ul></div>`);
  return cards;
}

// ---- weapons: what each one did, over the games with a demo

const perUse = (w) => (w.uses ? w.damage / w.uses : 0);
/** every weapon over all players: [{ type, uses, damage, kills, hits, best: { player, perUse } }] */
function weaponsOverall(perf) {
  const all = new Map();
  for (const p of perf.players) for (const w of p.arsenal || []) {
    let x = all.get(w.type);
    if (!x) { x = { type: w.type, uses: 0, damage: 0, kills: 0, hits: 0, best: null, most: null }; all.set(w.type, x); }
    x.uses += w.uses; x.damage += w.damage; x.kills += w.kills; x.hits += w.hits;
    if (w.uses >= 5 && (!x.best || perUse(w) > x.best.perUse)) x.best = { player: p.player, perUse: perUse(w) };
    if (!x.most || w.uses > x.most.uses) x.most = { player: p.player, uses: w.uses };
  }
  return [...all.values()].filter((w) => w.uses >= 3 && w.damage > 0).sort((a, b) => b.damage - a.damage);
}
const weaponNote = '<p class="dim">Damage and kills of a turn are put down to the last weapon used in it, so a mine laid earlier or a fall counts for the weapon of the turn it happened in. Hit: share of uses in a turn that hurt an enemy.</p>';
function weaponsCard(perf) {
  if (!perf || !perf.games) return [];
  const W = weaponsOverall(perf);
  if (!W.length) return [];
  const maxPer = Math.max(...W.filter((w) => w.uses >= 10).map(perUse), 0), maxK = Math.max(...W.map((w) => w.kills));
  return [card('Weapons — what works', tbl('<th class="l">Weapon</th><th>Used</th><th>Damage</th><th title="Damage per use">Dmg / use</th><th title="Share of uses in a turn that hurt an enemy">Hit</th><th>Kills</th><th title="Uses per kill">Uses / kill</th><th class="l" title="Most damage per use, among players who used it 5 times or more">Best with it</th><th class="l">Uses it most</th>',
    W.slice(0, 24).map((w) => `<tr><td class="l">${esc(ammoName(w.type))}</td><td>${w.uses}</td><td>${w.damage}</td><td${w.uses >= 10 && perUse(w) === maxPer ? ' class="best"' : ''}>${num(perUse(w), 1)}</td><td>${pct(Math.min(1, w.hits / w.uses))}</td>`
      + `<td${w.kills === maxK && maxK ? ' class="best"' : ''}>${w.kills || '<span class="dim">·</span>'}</td><td>${w.kills ? num(w.uses / w.kills, 1) : '–'}</td>`
      + `<td class="l">${w.best ? `${pl(w.best.player)} <span class="dim">${num(w.best.perUse, 1)}</span>` : '<span class="dim">–</span>'}</td><td class="l">${w.most ? `${esc(w.most.player)} <span class="dim">${w.most.uses}</span>` : ''}</td></tr>`))
    + weaponNote, true)];
}
function playerWeaponsCard(perf, me) {
  const mine = (me.arsenal || []).filter((w) => w.uses >= 2);
  if (!mine.length) return [];
  const all = new Map(weaponsOverall(perf).map((w) => [w.type, w]));
  const rest = (w) => { const a = all.get(w.type); const uses = a ? a.uses - w.uses : 0; return uses >= 3 ? (a.damage - w.damage) / uses : null; };
  return [card('Weapons', tbl('<th class="l">Weapon</th><th>Used</th><th>Damage</th><th>Dmg / use</th><th title="The other players\' damage per use of the same weapon">The others</th><th>Hit</th><th>Kills</th>',
    mine.slice(0, 20).map((w) => { const o = rest(w); return `<tr><td class="l">${esc(ammoName(w.type))}</td><td>${w.uses}</td><td>${w.damage}</td><td${o != null && w.uses >= 5 && perUse(w) > o ? ' class="best"' : ''}>${num(perUse(w), 1)}</td>`
      + `<td class="dim">${o != null ? num(o, 1) : '–'}</td><td>${pct(Math.min(1, w.hits / w.uses))}</td><td>${w.kills || '<span class="dim">·</span>'}</td></tr>`; }))
    + weaponNote, true)];
}

// ---- specialists compared: every hog name (in The Specialists, its role) over all players

function specialistsCard(perf) {
  if (!perf || !perf.games) return [];
  const all = new Map();
  for (const p of perf.players) for (const r of p.roles || []) {
    let x = all.get(r.role);
    if (!x) { x = { role: r.role, games: 0, turns: 0, dealt: 0, kills: 0, waterKills: 0, taken: 0, deaths: 0, survived: 0, teamWon: 0, best: null, players: 0 }; all.set(r.role, x); }
    for (const k of ['games', 'turns', 'dealt', 'kills', 'waterKills', 'taken', 'deaths', 'survived', 'teamWon']) x[k] += r[k] || 0;
    x.players++;
    if (r.games >= 3 && (!x.best || r.dealt / r.games > x.best.value)) x.best = { player: p.player, value: r.dealt / r.games };
  }
  // a role is a name several players field; a hog only one team ever had is not a role to compare
  const R = [...all.values()].filter((r) => r.players > 1 && r.games >= 4).sort((a, b) => b.dealt / b.games - a.dealt / a.games);
  if (R.length < 2) return [];
  const top = (f) => Math.max(...R.map(f));
  const mD = top((r) => r.dealt / r.games), mK = top((r) => r.kills / r.games), mS = top((r) => r.survived / r.games), mT = top((r) => (r.turns ? r.dealt / r.turns : 0)), mW = top((r) => r.waterKills);
  const b = (v, m) => (v === m && m > 0 ? ' class="best"' : '');
  return [card('Specialists compared', tbl('<th class="l">Specialist</th><th>Games</th><th>Dmg / game</th><th>Dmg / turn</th><th>Kills / game</th><th title="Enemies put in the water">Drowned</th><th>Taken / game</th><th title="Alive at the end of the game">Survived</th><th title="Share of its games that its team won">Team won</th><th class="l" title="Most damage per game with it, 3 games or more">Best with it</th>',
    R.map((r) => `<tr><td class="l"><b>${esc(r.role)}</b></td><td>${r.games}</td><td${b(r.dealt / r.games, mD)}>${num(r.dealt / r.games)}</td><td${b(r.turns ? r.dealt / r.turns : 0, mT)}>${r.turns ? num(r.dealt / r.turns, 1) : '–'}</td>`
      + `<td${b(r.kills / r.games, mK)}>${num(r.kills / r.games, 2)}</td><td${b(r.waterKills, mW)}>${r.waterKills || '<span class="dim">·</span>'}</td><td>${num(r.taken / r.games)}</td><td${b(r.survived / r.games, mS)}>${pct(r.survived / r.games)}</td><td>${pct(r.teamWon / r.games)}</td>`
      + `<td class="l">${r.best ? `${pl(r.best.player)} <span class="dim">${num(r.best.value)}</span>` : '<span class="dim">–</span>'}</td></tr>`))
    + '<p class="dim">Every hog by its name, over all players and the games with a demo: in The Specialists the name is the role.</p>', true)];
}

// ---- awards: who stood out, from a set of games' numbers

// each award with the browser's own hover text (title): what the number is and where everyone stands
const awardItem = (head, rest, tip) => `<li class="hastip" title="${esc(tip)}"><span class="award">${head}</span> ${rest}</li>`;
function awards(perf) {
  if (!perf || !perf.games || perf.players.length < 2) return [];
  const P = perf.players, out = [];
  const over = `Over the ${plural(perf.games, 'game')} with a demo.`;
  const give = (icon, title, value, show, { lower = false, min = 0, about = '' } = {}) => {
    const vals = P.map(value), bestV = lower ? Math.min(...vals) : Math.max(...vals);
    if (!Number.isFinite(bestV) || (!lower && bestV <= min) || vals.every((x) => x === bestV)) return;
    const ranked = P.map((p, i) => ({ p, v: vals[i] })).filter((x) => Number.isFinite(x.v)).sort((a, b) => (lower ? a.v - b.v : b.v - a.v));
    const tip = `${about} ${lower ? 'The lowest wins.' : 'The highest wins.'}\n${over}\n\n`
      + ranked.map((x, i) => `${i + 1}. ${x.p.player} — ${show(x.v)} · ${plural(x.p.games, 'game')}`).join('\n');
    out.push(awardItem(`${icon} ${title}`, `${P.filter((_, i) => vals[i] === bestV).map((p) => pl(p.player)).join(' and ')} <span class="dim">— ${show(bestV)}</span>`, tip));
  };
  give('🔪', 'The Butcher', (p) => p.damagePerGame, (x) => `${num(x)} damage a game`,
    { about: 'Damage dealt to enemy hogs, on average per game. Damage to one\'s own hogs does not count.' });
  give('💀', 'The Executioner', (p) => p.killsPerGame, (x) => `${num(x, 1)} kills a game`,
    { about: 'Enemy hogs killed, on average per game, drowned ones included.' });
  give('🌊', 'The Drowner', (p) => p.waterKills || 0, (x) => `${plural(x, 'enemy', 'enemies')} put in the water`,
    { about: 'Enemy hogs they put in the water, in all the games together.' });
  give('🎯', 'Sharpshooter', (p) => p.hitRate, (x) => `${pct(x)} of turns hurt an enemy`,
    { about: 'Share of their turns in which at least one enemy hog lost health.' });
  give('🛡️', 'Hard to hit', (p) => p.takenPerGame, (x) => `${num(x)} damage taken a game`,
    { lower: true, about: 'Damage their own hogs took, from anyone or anything, on average per game.' });
  give('🩸', 'First blood', (p) => p.firstBloods, (x) => plural(x, 'first kill'),
    { about: 'Games in which they killed the first enemy hog of the game.' });
  give('🏃', 'Front runner', (p) => p.leadShare, (x) => `ahead in damage for ${pct(x)} of a game`,
    { about: 'After each turn, who has dealt the most damage to enemies so far is ahead. This is the share of a game\'s turns they were ahead, on average per game.' });
  const turnTime = 'Average length of their turns: from the start of the turn to the start of the next one, so the aiming, the shot, the retreat and what happens until the next turn begins.';
  give('⚡', 'Quick draw', (p) => p.secondsPerTurn, (x) => `${num(x)} s a turn`, { lower: true, about: turnTime });
  give('🤔', 'The Thinker', (p) => p.secondsPerTurn, (x) => `${num(x)} s a turn`, { about: turnTime });
  give('🤝', 'Friendly fire', (p) => p.ownDamagePerGame, (x) => `${num(x)} damage to the own team a game`,
    { about: 'Damage they dealt to their own hogs, on average per game.' });
  give('🕊️', 'The Pacifist', (p) => p.skips, (x) => plural(x, 'turn') + ' skipped',
    { about: 'Turns they skipped, in all the games together.' });
  give('🏭', 'Damage machine', (p) => p.totals.dealt, (x) => `${x} damage in all`,
    { about: 'Damage dealt to enemy hogs, in all the games together: more games played means more.' });
  give('⚰️', 'Most kills', (p) => p.totals.kills, (x) => `${x} kills in all`,
    { about: 'Enemy hogs killed, in all the games together.' });
  give('🧹', 'Flawless', (p) => p.flawless, (x) => plural(x, 'win') + ' without losing a hog',
    { about: 'Games they won without a single hog of theirs dying.' });
  give('🦔', 'Last hog standing', (p) => p.lastStand, (x) => plural(x, 'win') + ' with one hog left',
    { about: 'Games they won with just one hog still alive.' });
  give('❤️', 'Keeps them alive', (p) => p.leftPerWin, (x) => `${num(x, 1)} hogs left in a win`,
    { about: 'How many of their hogs were still alive at the end of the games they won, on average.' });
  const R = perf.records || {};
  if (R.biggestTurn) out.push(awardItem('💥 Biggest turn', `${pl(R.biggestTurn.player)} <span class="dim">— ${R.biggestTurn.value} damage with the ${esc(R.biggestTurn.hogName)},</span> ${watch(R.biggestTurn, `turn #${R.biggestTurn.n}, ${where(R.biggestTurn)}`)}`,
    `The most damage dealt to enemy hogs in a single turn, in any game. Click the link to watch that turn.\n${over}`));
  if (R.winFromBehind) out.push(awardItem('🎲 Least likely win', `${pl(R.winFromBehind.player)} <span class="dim">— won after leading for ${pct(R.winFromBehind.value)} of the turns,</span> ${watch(R.winFromBehind, where(R.winFromBehind))}`,
    `The win in which the winner was ahead in damage for the smallest share of the turns: they spent most of the game behind.\n${over}`));
  for (const p of P) {
    const w = (p.arsenal || []).find((x) => x.damage > 0);
    if (w) out.push(awardItem(`🧰 ${esc(p.player)}'s weapon`, `${esc(ammoName(w.type))} <span class="dim">— ${w.damage} damage in ${plural(w.uses, 'use')}, ${plural(w.kills, 'kill')}</span>`,
      'The weapon they dealt the most damage to enemies with, in all their games together.\n\n'
      + (p.arsenal || []).filter((x) => x.damage > 0).slice(0, 5).map((x, i) => `${i + 1}. ${ammoName(x.type)} — ${x.damage} damage, ${plural(x.uses, 'use')}, ${plural(x.kills, 'kill')}`).join('\n')));
  }
  return out;
}
function awardsCard(perf, title) {
  const list = awards(perf);
  return list.length ? [`<div class="card wide"><h3>${title}</h3><ul class="facts two awards">${list.map((x) => x).join('')}</ul></div>`] : [];
}

// ---- rivalry: two players against each other

const rivalryLink = (a, b, text) => `<a href="#rivalry=${encodeURIComponent(a + ',' + b)}" data-rivalry="${esc(a + ',' + b)}">${text}</a>`;
function rivalriesCard(v) {
  const P = v.allTime.map((x) => x.player).filter((p) => v.allTime.find((x) => x.player === p).wins > 0);
  if (P.length < 2) return [];
  const rows = [];
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
    const a = v.allTime.find((x) => x.player === P[i]), b = v.allTime.find((x) => x.player === P[j]);
    const vs = v.performance && (v.performance.players.find((x) => x.player === P[i]) || {}).versus;
    const x = vs && vs.find((y) => y.player === P[j]);
    rows.push(`<tr><td class="l">${rivalryLink(P[i], P[j], `<b>${esc(P[i])}</b> – <b>${esc(P[j])}</b>`)}</td><td>${a.wins} : ${b.wins}</td><td>${a.seasonsWon} : ${b.seasonsWon}</td>`
      + `<td>${x ? `${x.dealt} : ${x.taken}` : '<span class="dim">·</span>'}</td><td>${x ? `${x.kills} : ${x.lost}` : '<span class="dim">·</span>'}</td><td class="l">${rivalryLink(P[i], P[j], 'Open →')}</td></tr>`);
  }
  return [card('Rivalries', tbl('<th class="l">Pair</th><th>Wins</th><th>Seasons won</th><th title="Damage to each other\'s hogs, from the demos">Damage</th><th title="Each other\'s hogs killed, from the demos">Kills</th><th></th>', rows))];
}

export function renderRivalry(v, id) {
  const [na, nb] = String(id || '').split(',');
  const A = v && v.allTime.find((x) => norm(x.player) === norm(na)), B = v && v.allTime.find((x) => norm(x.player) === norm(nb));
  if (!A || !B || A === B) return back + '<p class="dim pad">No such pair of players in the games table.</p>';
  const ia = v.players.indexOf(A.player), ib = v.players.indexOf(B.player), cards = [];
  const two = (x, y, lower = false) => `<td${(lower ? x < y : x > y) ? ' class="best"' : ''}>${x}</td><td${(lower ? y < x : y > x) ? ' class="best"' : ''}>${y}</td>`;
  const hd = `<th>${esc(A.player)}</th><th>${esc(B.player)}</th>`;

  // the table: wins, seasons, maps
  const seasons = v.seasons.filter((s) => s.games.length || s.untracked);
  const placeOf = (s, name) => (s.standings.find((x) => x.player === name) || {}).place;
  const winsOf = (s, name) => (s.standings.find((x) => x.player === name) || {}).wins || 0;
  const done = seasons.filter((s) => s.over);
  const above = done.filter((s) => placeOf(s, A.player) < placeOf(s, B.player)).length, below = done.filter((s) => placeOf(s, A.player) > placeOf(s, B.player)).length;
  // the games one of the two won, in order: runs and the latest form between them
  const duel = v.seasons.flatMap((s) => s.games).filter((g) => g.winner === A.player || g.winner === B.player).map((g) => g.winner === A.player);
  let runA = 0, runB = 0, cur = 0, last = null;
  for (const w of duel) { cur = w === last ? cur + 1 : 1; last = w; if (w) runA = Math.max(runA, cur); else runB = Math.max(runB, cur); }
  let head = `<p class="big">${pl(A.player)} ${A.wins} : ${B.wins} ${pl(B.player)}</p><p class="dim">Games won, all seasons. ${A.wins === B.wins ? 'Level.' : `${esc(A.wins > B.wins ? A.player : B.player)} is ${Math.abs(A.wins - B.wins)} ahead.`}</p>`;
  head += tbl(`<th class="l"></th>${hd}`, [
    `<tr><td class="l">Games won</td>${two(A.wins, B.wins)}</tr>`,
    `<tr><td class="l">Seasons won</td>${two(A.seasonsWon, B.seasonsWon)}</tr>`,
    `<tr><td class="l" title="Finished seasons in which one placed above the other">Seasons finished above the other</td>${two(above, below)}</tr>`,
    `<tr><td class="l" title="Wins in a row, counting only the games one of the two won">Longest run against the other</td>${two(runA, runB)}</tr>`,
    `<tr><td class="l">Best run of wins</td>${two(A.bestStreak, B.bestStreak)}</tr>`,
  ]);
  if (duel.length) head += `<p class="dim">The last ${Math.min(20, duel.length)} games one of them won, oldest first:</p><p class="form duel">${duel.slice(-20).map((w) => `<i class="${w ? 'w' : 'b'}" title="${esc(w ? A.player : B.player)}"></i>`).join('')}</p><p class="dim"><i class="key w"></i> ${esc(A.player)} <i class="key b"></i> ${esc(B.player)}</p>`;
  cards.push(card(`${esc(A.player)} against ${esc(B.player)}`, head));

  cards.push(card('Season by season', tbl(`<th class="l">Season</th><th>Games</th>${hd}<th class="l">Ahead</th>`,
    [...seasons].reverse().map((s) => { const x = winsOf(s, A.player), y = winsOf(s, B.player);
      return `<tr><td class="l"><a href="#season=${s.number}" data-season="${s.number}">Season ${s.number}</a></td><td>${s.games.length || s.untracked}</td>${two(x, y)}<td class="l">${x === y ? '<span class="dim">level</span>' : esc(x > y ? A.player : B.player)}${!s.over && (s.games.length) ? ' <span class="dim">(running)</span>' : ''}</td></tr>`; }))));

  const maps = v.themes.filter((t) => t.wins[ia] || t.wins[ib]).map((t) => ({ t, d: t.wins[ia] - t.wins[ib] })).sort((x, y) => y.d - x.d || y.t.games - x.t.games);
  cards.push(card('Maps', tbl(`<th class="l">Map</th><th>Games</th>${hd}`, maps.map((m) => `<tr><td class="l">${theme(m.t.theme)}</td><td>${m.t.games}</td>${two(m.t.wins[ia], m.t.wins[ib])}</tr>`))));

  // the demos: what their hogs did to each other
  const perf = v.performance, pa = perf && perf.players.find((x) => x.player === A.player), pb = perf && perf.players.find((x) => x.player === B.player);
  const x = pa && pa.versus.find((y) => y.player === B.player);
  if (x && x.games) {
    cards.push(card('Hog against hog', `<p class="dim">From ${plural(x.games, 'game')} with a demo in which both played.</p>` + tbl(`<th class="l"></th>${hd}`, [
      `<tr><td class="l">Won of those games</td>${two(x.wins, x.losses)}</tr>`,
      `<tr><td class="l" title="Games in which one lasted longer than the other">Outlasted the other</td>${two(x.ahead, x.behind)}</tr>`,
      `<tr><td class="l">Damage to the other's hogs</td>${two(x.dealt, x.taken)}</tr>`,
      `<tr><td class="l">Per game</td>${two(Math.round(x.dealt / x.games), Math.round(x.taken / x.games))}</tr>`,
      `<tr><td class="l">The other's hogs killed</td>${two(x.kills, x.lost)}</tr>`,
      `<tr><td class="l">Damage per game overall</td>${two(Math.round(pa.damagePerGame), Math.round(pb.damagePerGame))}</tr>`,
      `<tr><td class="l">Hit rate</td>${two(pct(pa.hitRate), pct(pb.hitRate)).replace(/ class="best"/g, '')}</tr>`,
    ])));
    // game by game, newest first
    const rows = [];
    let worstA = null, worstB = null;
    for (const s of [...v.seasons].reverse()) for (const g of [...s.games].reverse()) {
      if (!g.stats) continue;
      const i = g.stats.findIndex((t) => norm(t.owner) === norm(A.player)), j = g.stats.findIndex((t) => norm(t.owner) === norm(B.player));
      if (i < 0 || j < 0 || !g.stats[i].dealtTo) continue;
      const ab = g.stats[i].dealtTo[j] || 0, ba = g.stats[j].dealtTo[i] || 0, ka = g.stats[i].killed[j] || 0, kb = g.stats[j].killed[i] || 0;
      if (!worstA || ab > worstA.value) worstA = { value: ab, demo: g.demo, day: g.day, theme: g.theme };
      if (!worstB || ba > worstB.value) worstB = { value: ba, demo: g.demo, day: g.day, theme: g.theme };
      rows.push(`<tr><td class="l">${day(g.day)}</td><td class="l"><a href="#season=${s.number}" data-season="${s.number}">S${s.number}</a> #${g.n}</td><td class="l">${theme(g.theme)}</td><td class="l">${g.winner ? esc(g.winner) : '<span class="dim">no winner</span>'}</td>`
        + `${two(ab, ba)}${two(ka, kb)}<td>${g.stats[i].place || ''} · ${g.stats[j].place || ''}</td><td class="acts">${g.demo ? `<button data-demo="${esc(g.demo)}">▶ watch</button>` : ''}</td></tr>`);
    }
    if (rows.length) {
      let extra = '';
      if (worstA && worstA.value) extra += `<p><b>${esc(A.player)}'s hardest game on ${esc(B.player)}:</b> ${worstA.value} damage — ${watch(worstA, where(worstA))}</p>`;
      if (worstB && worstB.value) extra += `<p><b>${esc(B.player)}'s hardest game on ${esc(A.player)}:</b> ${worstB.value} damage — ${watch(worstB, where(worstB))}</p>`;
      cards.push(card(`Game by game${rows.length > 40 ? ' — the last 40' : ''}`, extra + tbl(`<th class="l">Date</th><th class="l">Season</th><th class="l">Map</th><th class="l">Winner</th><th title="Damage to the other's hogs">${esc(A.player)} dmg</th><th>${esc(B.player)} dmg</th><th title="The other's hogs killed">${esc(A.player)} kills</th><th>${esc(B.player)} kills</th><th title="Finishing places of the two">Places</th><th></th>`, rows.slice(0, 40)), true));
    }
  } else cards.push(card('Hog against hog', '<p class="dim">No game with a demo in which both played.</p>'));
  return back + cards.join('');
}

// the games table's part of the stats: who won, when, where, and the seasons
function tableCards(v, scope) {
  const P = v.players;
  const head = P.map((p) => `<th>${esc(p)}</th>`).join('');
  const cards = [];
  cards.push(`<div class="card"><h3>Standings${scope}</h3><p class="big">${plural(v.totals.games, 'game')} · ${plural(v.totals.seasons, 'season')}</p>`
    + `<p class="dim">${v.totals.first ? `${day(v.totals.first)} – ${day(v.totals.last)}` : ''} · ${plural(v.totals.withDemo, 'game')} with a demo here</p>`
    + '<div class="scroll"><table><tr><th class="l">Player</th><th>Wins</th><th>Share</th><th>Seasons won</th><th>Best run</th><th>Now</th><th class="l" title="The last ten decided games, oldest first">Last 10</th></tr>'
    + v.allTime.map((p, i) => `<tr><td class="l who">${i + 1}. ${pl(p.player)}</td><td${i === 0 ? ' class="best"' : ''}>${p.wins}</td><td>${pct(p.share)}</td><td>${p.seasonsWon}</td><td>${p.bestStreak}</td>`
      + `<td>${p.currentStreak || '<span class="dim">·</span>'}</td><td class="l form">${p.form.map((w) => `<i class="${w ? 'w' : ''}" title="${w ? 'won' : 'did not win'}"></i>`).join('')}</td></tr>`).join('')
    + '</table></div></div>');

  const said = insights(v);
  if (said.length) cards.push(`<div class="card"><h3>Worth knowing${scope}</h3><ul class="facts">${said.map((x) => `<li>${x}</li>`).join('')}</ul></div>`);

  cards.push(`<div class="card"><h3>Players' favourites${scope}</h3><div class="scroll"><table><tr><th class="l">Player</th><th class="l">Wins most on</th><th class="l">Wins with (survivors)</th><th title="Average noted length of the games won">Avg win</th></tr>`
    + v.allTime.map((p) => `<tr><td class="l"><b>${esc(p.player)}</b></td><td class="l">${p.bestThemes.map((t) => `${theme(t.theme)} ${t.wins}`).join(', ') || '–'}</td>`
      + `<td class="l">${p.roles.map((r) => `${esc(r.role)} ${r.n}`).join(', ') || '–'}</td><td>${p.averageWinMinutes != null ? p.averageWinMinutes + ' min' : '–'}</td></tr>`).join('')
    + '</table></div></div>');

  if (v.survivors.length) {
    const max = v.survivors[0].n;
    cards.push(`<div class="card"><h3>Who survives${scope}</h3><table><tr><th class="l">Specialist</th><th>Games survived</th><th>As the only one</th></tr>`
      + v.survivors.map((s) => `<tr><td class="l">${esc(s.role)}</td><td${s.n === max ? ' class="best"' : ''}>${s.n}</td><td>${(v.soleSurvivors.find((x) => x.role === s.role) || {}).n || '<span class="dim">·</span>'}</td></tr>`).join('')
      + `</table><p class="dim">The winner's hogs alive at the end: from the demo of ${plural(v.sources ? v.sources.survivors.demo : 0, 'game')}, from the table's notes for ${plural(v.sources ? v.sources.survivors.table : 0, 'game')} without one.</p></div>`);
  }

  if (v.years.length > 1) {
    cards.push(`<div class="card"><h3>Wins by year${scope}</h3><table><tr><th class="l">Year</th><th>Games</th>${head}</tr>`
      + v.years.map((y) => `<tr><td class="l">${y.year}</td><td>${y.games}</td>${cells(y.wins)}</tr>`).join('') + '</table></div>');
  }
  cards.push(`<div class="card"><h3>Wins by weekday${scope}</h3><table><tr><th class="l">Day</th><th>Games</th>${head}</tr>`
    + v.weekdays.filter((d) => d.games).map((d) => `<tr><td class="l">${WEEKDAYS[d.day]}</td><td>${d.games}</td>${cells(d.wins)}</tr>`).join('') + '</table></div>');
  if (v.themes.length > 1) {
    cards.push(`<div class="card wide"><h3>Wins by map${scope}</h3><div class="scroll"><table class="themes"><tr><th class="l">Map</th><th>Games</th>${head}<th>No winner</th></tr>`
      + v.themes.map((t) => `<tr><td class="l">${theme(t.theme)}</td><td>${t.games}</td>${cells(t.wins)}<td>${t.draws || '<span class="dim">·</span>'}</td></tr>`).join('')
      + '</table></div></div>');
  }
  return cards;
}

// ---- the stats page: a filter, and everything below worked out from the games it picks
// (server/stats.mjs). The filter: { mode: '' for every mode, seasons: [n], years: ['yyyy'], maps: [theme] }
const chip = (f, v, label, on, n) => `<button class="tab${on ? ' on' : ''}" data-f="${f}" data-v="${esc(v)}">${label}${n != null ? ` <span class="dim">${n}</span>` : ''}</button>`;
function filterBar(st) {
  const f = st.filter, o = st.options;
  const row = (label, f2, items, chosen) => `<div class="frow"><span class="flabel">${label}</span>${chip(f2, '', 'All', !chosen.length)}${items.join('')}</div>`;
  let html = '<div class="card wide statfilter">';
  html += `<div class="frow"><span class="flabel">Mode</span>${chip('mode', '', 'All modes', f.mode === '', o.modes.reduce((a, m) => a + m.games, 0))}`
    + o.modes.map((m) => chip('mode', m.mode, esc(m.mode), f.mode === m.mode, m.games)).join('') + '</div>';
  if (o.seasons.length) html += row('Season', 'seasons', [...o.seasons].reverse().map((x) => chip('seasons', x.season, String(x.season), f.seasons.includes(x.season), null)), f.seasons);
  if (o.years.length) html += row('Year', 'years', o.years.map((x) => chip('years', x.year, x.year, f.years.includes(x.year), x.games)), f.years);
  if (o.maps.length > 1) {
    const shown = o.maps.map((x) => chip('maps', x.map, theme(x.map), f.maps.includes(x.map), x.games));
    html += `<details class="frow maps"${f.maps.length ? ' open' : ''}><summary><span class="flabel">Map</span>${f.maps.length ? f.maps.map(theme).join(', ') : 'All'} <span class="dim">— choose</span></summary>`
      + `${chip('maps', '', 'All', !f.maps.length)}${shown.join('')}</details>`;
  }
  const what = [st.view ? `${plural(st.view.totals.games, 'game')} of the games table` : '', `${plural(st.demos, 'demo')} analyzed`].filter(Boolean).join(' · ');
  html += `<p class="dim small">Showing ${what}. Click to pick, click again to drop; several ${o.seasons.length ? 'seasons, years' : 'years'} or maps can be picked at once.`
    + `${f.seasons.length || f.years.length || f.maps.length ? ' <a href="#" data-f="clear">Clear the filter</a>' : ''}</p></div>`;
  return html;
}
/** a few words for the card titles: what the filter picked */
export function filterLabel(f) {
  const parts = [f.mode === '' ? 'every mode' : f.mode];
  if (f.seasons.length) parts.push(`season${f.seasons.length > 1 ? 's' : ''} ${[...f.seasons].sort((a, b) => a - b).join(', ')}`);
  if (f.years.length) parts.push([...f.years].sort().join(', '));
  if (f.maps.length) parts.push(f.maps.map(cap).join(', '));
  return parts.join(' · ');
}
export function renderStats(st) {
  if (!st) return '<p class="dim pad">Adding up the games…</p>';
  const scope = ` <span class="dim">— ${esc(filterLabel(st.filter))}</span>`;
  const cards = [filterBar(st)];
  const v = st.view, perf = st.performance;
  if (v) v.performance = perf;   // the rivalries' numbers between two players
  if (!v && !st.demos) cards.push(card('Nothing to show', '<p class="dim">No game passes this filter.</p>'));
  if (v) cards.push(...tableCards(v, scope));
  if (st.demos && !perf.players.length) cards.push(card(`From the demos${scope}`, `<p class="dim">${plural(st.demos, 'demo')}, but no player has ${st.minGames} of them.</p>`));
  if (perf.players.length) {
    const note = `From the ${plural(st.demos, 'analyzed demo')} that pass the filter${v ? ', in the games table or not' : ''}. Players with ${st.minGames} of those games or more${st.minGames > 1 ? ' (a tenth of them, at least 3)' : ''}.`;
    cards.push(...awardsCard(perf, `Awards${scope}`));
    cards.push(...performanceCards(perf, `How they play${scope}`, note));
    if (v) cards.push(...rivalriesCard(v));
    if (st.filter.mode === 'The Specialists') cards.push(...specialistsCard(perf));
    cards.push(...weaponsCard(perf));
  }
  if (v && v.seasons.length) {
    const seasons = [...v.seasons].reverse();
    const current = seasons.find((s) => s.games.length) || seasons[0];
    cards.push(`<div class="card wide"><h3>Seasons${scope}</h3>${seasons.map((s) => seasonBlock(v, s, s === current)).join('')}</div>`);
  }
  return cards.join('');
}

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
        line('Turns skipped', 'skips', whole), line('Seconds per turn', 'secondsPerTurn', whole, true),
        line('Share of a game\'s damage', 'damageShare', pct), line('Share of a game\'s kills', 'killShare', pct),
        line('Own hogs left in a win', 'leftPerWin', (x) => num(x, 1)), line('Average place', 'averagePlace', (x) => num(x, 2), true)])));
    const T = me.totals;
    cards.push(card('Added up', `<p>${T.dealt} damage dealt · ${plural(T.kills, 'kill')} (${T.waterKills} drowned) · ${T.taken} damage taken · ${plural(T.lost, 'hog')} lost · ${plural(T.turns, 'turn')} · ${Math.round(T.minutes / 6) / 10} hours of play</p>`
      + `<p>${me.flawless ? `${plural(me.flawless, 'win')} without losing a hog · ` : ''}${plural(me.lastStand, 'win')} with one hog left</p>`
      + (me.mostKills && me.mostKills.kills ? `<p><b>Most kills in a game:</b> ${me.mostKills.kills} — ${watch(me.mostKills, where(me.mostKills))}</p>` : '')
      + (me.worstGame && me.worstGame.taken ? `<p><b>Hardest game:</b> ${me.worstGame.taken} damage taken — ${watch(me.worstGame, where(me.worstGame))}</p>` : '')));

    if (me.roles.length) {
      const R = me.roles, maxD = Math.max(...R.map((r) => r.dealt / r.games)), maxS = Math.max(...R.map((r) => r.survived / r.games));
      cards.push(card('Specialists', tbl('<th class="l">Hog</th><th>Games</th><th>Dmg / game</th><th>Dmg / turn</th><th>Kills</th><th>Taken / game</th><th>Deaths</th><th>Survived</th>',
        R.map((r) => `<tr><td class="l">${esc(r.role)}</td><td>${r.games}</td><td${r.dealt / r.games === maxD ? ' class="best"' : ''}>${num(r.dealt / r.games)}</td><td>${r.turns ? num(r.dealt / r.turns, 1) : '–'}</td>`
          + `<td>${r.kills}</td><td>${num(r.taken / r.games)}</td><td>${r.deaths}</td><td${r.survived / r.games === maxS && maxS > 0 ? ' class="best"' : ''}>${pct(r.survived / r.games)}</td></tr>`))
        + '<p class="dim">Each hog by its name: in The Specialists that is its role. Survived: alive at the end of the game.</p>'));
    }
    if (me.versus.length) {
      cards.push(card('Head to head', tbl('<th class="l">Against</th><th>Games</th><th>Dmg dealt</th><th>Dmg taken</th><th>Balance</th><th>Killed</th><th>Lost to</th><th></th>',
        me.versus.map((x) => `<tr><td class="l">${pl(x.player)}</td><td>${x.games}</td><td>${x.dealt}</td><td>${x.taken}</td><td${x.dealt > x.taken ? ' class="best"' : ''}>${x.dealt - x.taken > 0 ? '+' : ''}${x.dealt - x.taken}</td><td>${x.kills}</td><td>${x.lost}</td><td class="l">${rivalryLink(p.player, x.player, 'Rivalry →')}</td></tr>`))
        + '<p class="dim">Damage and kills between the two players\' hogs, over the games with a demo.</p>'));
    }
    let extra = `<p><b>Uses most:</b> ${me.weapons.map(([t, n]) => `${esc(ammoName(t))} ${n}`).join(', ')}</p>`;
    if (me.best) extra += `<p><b>Best turn:</b> ${me.best.damage} damage with the ${esc(me.best.hogName)} — ${watch(me.best, `turn #${me.best.n}, ${where(me.best)}`)}</p>`;
    if (me.bestGame) extra += `<p><b>Best game:</b> ${me.bestGame.damage} damage, ${plural(me.bestGame.kills, 'kill')} — ${watch(me.bestGame, where(me.bestGame))}</p>`;
    cards.push(card('Records', extra));
    cards.push(...playerWeaponsCard(perf, me));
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
  const nav = `<p class="crumbs"><a href="#seasons" data-all>← Stats</a>${prev ? ` · <a href="#season=${prev.number}" data-season="${prev.number}">‹ Season ${prev.number}</a>` : ''}${next ? ` · <a href="#season=${next.number}" data-season="${next.number}">Season ${next.number} ›</a>` : ''}</p>`;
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
        + survivedCell(g) + minutesCell(g) + `<td>${run2.join(' : ')}</td>`
        + P.map((p) => `<td>${stat(p)}</td>`).join('')
        + `<td class="acts">${g.demo ? `<button data-demo="${esc(g.demo)}">▶ watch</button>` : ''}${g.comment ? '<button class="say" data-comment title="Show what the players wrote about this game">💬</button>' : ''}</td></tr>`;
      if (g.comment) row += `<tr class="commentrow" hidden><td colspan="${8 + P.length}" class="l"><p class="quote">${esc(g.comment).replace(/\n/g, '<br>')}</p></td></tr>`;
      return row;
    });
    cards.push(card('Game by game', tbl(`<th>#</th><th class="l">Date</th><th class="l">Map</th><th class="l">Winner</th><th class="l">Survived</th><th>Length</th><th title="${esc(P.join(' : '))}">Score</th>`
      + P.map((p) => `<th title="Damage dealt / kills, from the demo">${esc(p)}</th>`).join('') + '<th></th>', rows)
      + '<p class="dim">Per player: damage dealt / kills, for the games whose demo is stored.</p>', true));
    cards.push(...awardsCard(s.performance, `Awards of season ${s.number}`));
    cards.push(...performanceCards(s.performance, `How they played — season ${s.number}`, `From the ${plural(s.performance ? s.performance.games : 0, 'game')} of this season with a demo.`));
  } else if (s.untracked) cards.push(card('How it went', '<p class="dim">Only the totals of this season were kept.</p>'));
  return nav + cards.join('');
}

