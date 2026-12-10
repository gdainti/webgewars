// Emoji for the map themes, the same ones the group's bot (sfbot) uses for them.
const EMOJI = {
  art: '🥫', bamboo: '🎋', bath: '🛀', brick: '🏗️', cake: '🎂', castle: '🏰', cave: '⛰️', cheese: '🧀',
  christmas: '🎄', city: '🏙️', compost: '💩', desert: '🏜️', earthrise: '🌎', freeway: '🛣️', fruit: '🍉',
  golf: '🏌️', halloween: '🎃', hell: '👿', hoggywood: '🎥', island: '🏝️', jungle: '🐒', nature: '🐌',
  olympics: '🏆', sheep: '🐑', snow: '❄️', stage: '🎸', underwater: '🦀', beach: '🏖️',
};

/** "🎸Stage": the theme's emoji directly followed by its name; just the name for a theme without one */
export function themeLabel(theme) {
  if (!theme) return '';
  return (EMOJI[String(theme).toLowerCase()] || '') + theme;
}
