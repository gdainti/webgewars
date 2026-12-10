// The setup the game's own frontend sends the engine to start a training mission, as a file the
// engine reads instead: <length byte><text> records. "TL" makes it a local game, so when the records
// run out the engine does not stop (as for a demo) but hands the game to the player.

const enc = new TextEncoder();

export function missionSetup(script, { team = 'Hedgehogs', color = 0xff0204,
  hogs = ['Sonic', 'Spiky', 'Prickles', 'Quill', 'Bramble', 'Thistle', 'Needle', 'Hazel'] } = {}) {
  const seed = '{' + (globalThis.crypto?.randomUUID?.() ?? String(Math.random()).slice(2)) + '}';
  const records = [
    'TL',
    `esetmissteam ${'0'.repeat(32)} ${color} ${team}`,
    'egrave Statue', 'efort Plane', 'evoicepack Default', 'eflag hedgewars',
    ...hogs.flatMap((name) => [`eaddmisshh 0 100 ${name}`, 'ehat NoHat']),
    `eseed ${seed}`,
    `escript ${script}`,
  ];
  const parts = records.map((r) => { const b = enc.encode(r); return [Uint8Array.of(b.length), b]; }).flat();
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ---------------------------------------------------------------------------------------------
// A local game: you against bots, or several players taking turns at one keyboard. The records are
// the ones the game's frontend sends for a game with the default scheme and the default weapons.

const AMMO = [
  'eammloadt 93919294221991210322351110012000000002111001010111110001000',
  'eammprob 04050405416006555465544647765766666661555101011154111111107',
  'eammdelay 00000000000002055000000400070040000000002200000006000200000',
  'eammreinf 13111103121111111231141111111111111112111111111111111111111',
  'eammstore',
];
export const THEMES = ['Nature', 'Art', 'Bamboo', 'Bath', 'Beach', 'Brick', 'Cake', 'Castle', 'Cave', 'Cheese', 'Christmas', 'City', 'Compost',
  'Desert', 'EarthRise', 'Freeway', 'Fruit', 'Golf', 'Halloween', 'Hell', 'Hoggywood', 'Island', 'Jungle', 'Olympics', 'Sheep', 'Snow', 'Stage', 'Underwater'];
// the game's clan colours, as the frontend numbers them
export const COLORS = [0xff0204, 0x4980c1, 0x1de6ba, 0xb541ef, 0xe55bb0, 0x20bf00, 0xfe8b0e, 0x5f3605];
export const STYLES = [
  ['', 'Normal game'],
  ['Scripts/Multiplayer/Highlander.lua', 'Highlander'],
  ['Scripts/Multiplayer/The_Specialists.lua', 'The Specialists'],
  ['Scripts/Multiplayer/Random_Weapon.lua', 'Random Weapon'],
  ['Scripts/Multiplayer/No_Jumping.lua', 'No Jumping'],
  ['Scripts/Multiplayer/Gravity.lua', 'Gravity'],
];
const BOT_TEAMS = [
  { name: 'Robots', hat: 'cyborg1', hogs: ['Bolt', 'Rivet', 'Gasket', 'Sprocket', 'Piston', 'Widget', 'Cog', 'Diode'], grave: 'Rip', fort: 'Tank' },
  { name: 'Pirates', hat: 'pirate_jack', hogs: ['Blackbeard', 'Morgan', 'Kidd', 'Bonny', 'Rackham', 'Teach', 'Drake', 'Flint'], grave: 'chest', fort: 'Wood' },
  { name: 'Vikings', hat: 'Viking', hogs: ['Ragnar', 'Bjorn', 'Leif', 'Ivar', 'Harald', 'Sigurd', 'Erik', 'Olaf'], grave: 'Rip', fort: 'Castle' },
  { name: 'Ninjas', hat: 'NinjaFull', hogs: ['Hanzo', 'Kotaro', 'Sasuke', 'Saizo', 'Goemon', 'Jinichi', 'Momochi', 'Fuma'], grave: 'Rip', fort: 'Plane' },
  { name: 'Wizards', hat: 'WizardHat', hogs: ['Merlin', 'Gandalf', 'Morgana', 'Prospero', 'Circe', 'Rincewind', 'Medea', 'Elminster'], grave: 'Rip', fort: 'Castle' },
];
const HUMAN_HOGS = [
  ['Sonic', 'Spiky', 'Prickles', 'Quill', 'Bramble', 'Thistle', 'Needle', 'Hazel'],
  ['Conker', 'Burr', 'Nettle', 'Thorn', 'Briar', 'Holly', 'Juniper', 'Rowan'],
  ['Pip', 'Dot', 'Fig', 'Nut', 'Bean', 'Pea', 'Kip', 'Tad'],
  ['Ash', 'Elm', 'Oak', 'Yew', 'Fir', 'Bay', 'Ivy', 'Sage'],
];

function pack(records) {
  const parts = records.map((r) => { const b = enc.encode(r); if (b.length > 255) throw new Error('setup record too long'); return [Uint8Array.of(b.length), b]; }).flat();
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/**
 * teams: [{ kind: 'human' | 'bot', name?, level? }] in turn order. A bot's level is 1 (weakest) to 5.
 * Everything else has the game's defaults: 45 s turns, 100 health, Sudden Death after 15 turns.
 */
export function gameSetup({ theme = 'Nature', style = '', teams, hogs = 4, health = 100, turnTime = 45, seed } = {}) {
  seed = seed || '{' + (globalThis.crypto?.randomUUID?.() ?? String(Math.random()).slice(2)) + '}';
  const records = ['TL', `etheme ${theme}`, `eseed ${seed}`];
  if (style) records.push(`escript ${style}`);
  records.push('e$gmflags 0', 'e$damagepct 100', `e$turntime ${turnTime * 1000}`, `e$inithealth ${health}`, 'e$sd_turns 15', 'e$casefreq 5',
    'e$minestime 3000', 'e$minesnum 4', 'e$minedudpct 0', 'e$explosives 2', 'e$airmines 0', 'e$healthprob 35', 'e$hcaseamount 25',
    'e$waterrise 47', 'e$healthdec 5', 'e$ropepct 100', 'e$getawaytime 100', 'e$worldedge 0', 'e$template_filter 0', 'e$feature_size 12',
    'e$mapgen 0', 'e$scriptparam ');
  let humans = 0, bots = 0;
  teams.forEach((t, i) => {
    const bot = t.kind === 'bot';
    const look = bot ? BOT_TEAMS[bots++ % BOT_TEAMS.length] : { name: `Player ${humans + 1}`, hat: 'NoHat', hogs: HUMAN_HOGS[humans++ % HUMAN_HOGS.length], grave: 'Statue', fort: 'Plane' };
    // the engine's bot levels run the other way: 1 is the strongest, 5 the weakest
    const level = bot ? 6 - Math.max(1, Math.min(5, t.level || 3)) : 0;
    records.push(...AMMO, `eaddteam ${String(i).padStart(32, '0')} ${COLORS[i % COLORS.length]} ${t.name || look.name}`,
      `egrave ${look.grave}`, `efort ${look.fort}`, 'evoicepack Default', 'eflag hedgewars');
    for (let h = 0; h < hogs; h++) records.push(`eaddhh ${level} ${health} ${look.hogs[h % look.hogs.length]}`, `ehat ${look.hat}`);
  });
  return pack(records);
}
