// The challenges and scenarios that come with the game: [title, script]. Their scripts bring the map,
// the teams and the weapons themselves.
const C = 'Missions/Challenge/', S = 'Missions/Scenario/';
export const TRAINING = [
  ['Basic Movement Training', 'Missions/Training/Basic_Training_-_Movement.lua'],
  ['Basic Bazooka Training', 'Missions/Training/Basic_Training_-_Bazooka.lua'],
  ['Basic Grenade Training', 'Missions/Training/Basic_Training_-_Grenade.lua'],
  ['Basic Rope Training', 'Missions/Training/Basic_Training_-_Rope.lua'],
  ['Basic Flying Saucer Training', 'Missions/Training/Basic_Training_-_Flying_Saucer.lua'],
];
export const CHALLENGES = [
  ['Target Practice: Bazooka (easy)', C + 'Target_Practice_-_Bazooka_easy.lua'],
  ['Target Practice: Bazooka (hard)', C + 'Target_Practice_-_Bazooka_hard.lua'],
  ['Target Practice: Grenade (easy)', C + 'Target_Practice_-_Grenade_easy.lua'],
  ['Target Practice: Grenade (hard)', C + 'Target_Practice_-_Grenade_hard.lua'],
  ['Target Practice: Cluster Bomb', C + 'Target_Practice_-_Cluster_Bomb.lua'],
  ['Target Practice: Shotgun', C + 'Target_Practice_-_Shotgun.lua'],
  ['Target Practice: Homing Bee', C + 'Target_Practice_-_Homing_Bee.lua'],
  ['Sniper Rifle Training', C + 'Basic_Training_-_Sniper_Rifle.lua'],
  ['Speed Shoppa: Hedgelove', C + 'Challenge_-_Speed_Shoppa_-_Hedgelove.lua'],
  ['Speed Shoppa: Ropes', C + 'Challenge_-_Speed_Shoppa_-_Ropes.lua'],
  ['Speed Shoppa: ShoppaKing', C + 'Challenge_-_Speed_Shoppa_-_ShoppaKing.lua'],
  ['Climb Home', C + 'ClimbHome.lua'],
  ['RC Plane Challenge', C + 'User_Mission_-_RCPlane_Challenge.lua'],
  ['Rope-knocking Challenge', C + 'User_Mission_-_Rope_Knock_Challenge.lua'],
  ['That Sinking Feeling', C + 'User_Mission_-_That_Sinking_Feeling.lua'],
];
export const SCENARIOS = [
  ['Bazooka Battlefield', S + 'Bazooka_Battlefield.lua'],
  ['Big Armory', S + 'Big_Armory.lua'],
  ['Tentacle Terror', S + 'Tentacle_Terror.lua'],
  ['Bamboo Thicket', S + 'User_Mission_-_Bamboo_Thicket.lua'],
  ['Dangerous Ducklings', S + 'User_Mission_-_Dangerous_Ducklings.lua'],
  ['Diver', S + 'User_Mission_-_Diver.lua'],
  ['Newton and the Hammock', S + 'User_Mission_-_Newton_and_the_Hammock.lua'],
  ['Nobody Laugh', S + 'User_Mission_-_Nobody_Laugh.lua'],
  ['Spooky Tree', S + 'User_Mission_-_Spooky_Tree.lua'],
  ['Teamwork', S + 'User_Mission_-_Teamwork.lua'],
  ['Teamwork 2', S + 'User_Mission_-_Teamwork_2.lua'],
  ['The Great Escape', S + 'User_Mission_-_The_Great_Escape.lua'],
  ['Portal', S + 'portal.lua'],
];

// The two campaigns: missions in the order of their campaign.ini, numbered from 1 as the scripts
// number them when they unlock one another.
const F = 'Missions/Campaign/A_Classic_Fairytale/', A = 'Missions/Campaign/A_Space_Adventure/';
export const CAMPAIGNS = [
  { id: 'A_Classic_Fairytale', title: 'A Classic Fairytale', missions: [
    ['Mission 1: First Blood', F + 'first_blood.lua'], ['Mission 2: The Shadow Falls', F + 'shadow.lua'], ['Mission 3: The Journey Back', F + 'journey.lua'],
    ['Mission 4: United We Stand', F + 'united.lua'], ['Mission 5: Backstab', F + 'backstab.lua'], ['Mission 6: Dragon\'s Lair', F + 'dragon.lua'],
    ['Mission 7: Family Reunion', F + 'family.lua'], ['Mission 8: Long Live The Queen', F + 'queen.lua'], ['Mission 9: The Enemy Of My Enemy', F + 'enemy.lua'],
    ['Mission 10: Epilogue', F + 'epil.lua'],
  ] },
  { id: 'A_Space_Adventure', title: 'A Space Adventure', missions: [
    ['Menu: Spacetrip', A + 'cosmos.lua'], ['Main Mission: The first stop', A + 'moon01.lua'], ['Main Mission: Bad timing', A + 'fruit01.lua'],
    ['Main Mission: Searching in the dust', A + 'desert01.lua'], ['Main Mission: A frozen adventure', A + 'ice01.lua'], ['Side Mission: Hard flying', A + 'ice02.lua'],
    ['Side Mission: Running for survival', A + 'desert02.lua'], ['Main Mission: Getting to the device', A + 'fruit02.lua'], ['Main Mission: The last encounter', A + 'death01.lua'],
    ['Side Mission: Precise shooting', A + 'fruit03.lua'], ['Side Mission: Killing the specialists', A + 'death02.lua'], ['Side Mission: Precise flying', A + 'desert03.lua'],
    ['Side Mission: Chasing the blue hog', A + 'moon02.lua'], ['Main Mission: The big bang', A + 'final.lua'],
  ] },
];

// What a mission or a campaign keeps between games (high scores, campaign progress) lives in the
// browser's local storage, one entry per value. A campaign's values are shared by its missions.
const varKey = (scope, name) => `hw-var:${scope}:${name}`;
export const savedVars = (scope) => ({
  get: (name) => { try { return localStorage.getItem(varKey(scope, name)) ?? ''; } catch (e) { return ''; } },
  set: (name, value) => { try { localStorage.setItem(varKey(scope, name), value); } catch (e) { /* not kept */ } },
  clear: () => { try { for (const k of Object.keys(localStorage)) if (k.startsWith(varKey(scope, ''))) localStorage.removeItem(k); } catch (e) { /* nothing to clear */ } },
});

/**
 * The missions of a campaign that can be played now, as the game's frontend works it out from the
 * values the scripts save: either "Progress" (missions done, in order) or a list the scripts keep
 * themselves ("UnlockedMissions", "Mission1"…). [{ n, title, script, won }], newest first.
 */
export function campaignMissions(campaign, vars = savedVars('c:' + campaign.id)) {
  const count = campaign.missions.length;
  const progress = parseInt(vars.get('Progress'), 10) || 0, unlocked = parseInt(vars.get('UnlockedMissions'), 10) || 0;
  const numbers = [];
  if (unlocked > 0) for (let i = 1; i <= unlocked; i++) { const n = parseInt(vars.get('Mission' + i), 10); if (n >= 1 && n <= count) numbers.push(n); }
  else for (let n = Math.min(progress + 1, count); n >= 1; n--) numbers.push(n);
  return numbers.map((n) => ({ n, title: campaign.missions[n - 1][0], script: campaign.missions[n - 1][1], won: vars.get(`Mission${n}Won`) === 'true' }));
}
