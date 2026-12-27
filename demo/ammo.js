// Display names for the engine's TAmmoType ordinals (Hedgewars 1.0.0, uTypes.pas).
export const AMMO = [
  'Nothing', 'Grenade', 'Cluster Bomb', 'Bazooka', 'Homing Bee', 'Shotgun', 'Pick Hammer',
  'Skip', 'Rope', 'Mine', 'Desert Eagle', 'Dynamite', 'Shoryuken', 'Whip',
  'Baseball Bat', 'Parachute', 'Air Attack', 'Mine Strike', 'Blow Torch',
  'Girder', 'Teleport', 'Switch Hedgehog', 'Mortar', 'Kamikaze', 'Cake',
  'Seduction', 'Watermelon Bomb', 'Hellish Hand-Grenade', 'Napalm', 'Drill Rocket', 'Ball Gun',
  'RC Plane', 'Low Gravity', 'Extra Damage', 'Invulnerable', 'Extra Time',
  'Laser Sight', 'Vampirism', 'Sniper Rifle', 'Flying Saucer', 'Molotov Cocktail', 'Birdy', 'Portable Portal Device',
  'Piano Strike', 'Old Limburger', 'Sine Gun', 'Flamethrower', 'Sticky Mine', 'Hammer',
  'Resurrector', 'Drill Strike', 'Mudball', 'Time Box', 'Land Spray',
  'Freezer', 'Cleaver', 'Rubber', 'Air Mine', 'Creeper', 'Minigun',
];
// weapons of older releases that 1.0.0 dropped (numbers from demo/versions.js OLD_WEAPONS)
const OLD = { 100: 'Structure', 101: 'Duck' };
export const ammoName = (t) => AMMO[t] || OLD[t] || ('Ammo #' + t);
