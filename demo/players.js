// Nicks (and team names) that are one person, counted as one player: in the stats, the winner
// filter, the match with the games table and the names on the page. The demo files keep what they
// recorded. Names are compared without case, spaces or punctuation ("Not today" is "NotToday").
// Add a person as  'name to show': ['other nick', 'team name', ...].
export const SAME_PLAYER = {
  Arond: ['O O O O O'],   // his team: older releases record no owner for the recording player's own team
  NotToday: ['Not today', 'NotToday4', 'Elder', 'Максим', 'Гость12340'],
  gdainti: ['_gdainti'],
  FreeWind: ['Fair'],
};

export const normName = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const MAIN = new Map();
for (const [main, others] of Object.entries(SAME_PLAYER)) for (const n of [main, ...others]) MAIN.set(normName(n), main);

/** the name a nick is counted under */
export const playerOf = (nick) => (nick && MAIN.get(normName(nick))) || nick;

/** the player a team is counted for: its owner, or, with none recorded, the person its name is listed for ('' if neither) */
export const ownerOf = (team) => (team.owner ? playerOf(team.owner) : MAIN.get(normName(team.name)) || '');
