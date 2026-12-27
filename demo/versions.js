// Which Hedgewars release recorded a demo, and which engine plays it.
// A demo holds only the players' inputs, so it replays only on the engine of the release that
// recorded it. The file name says which: the protocol number before .hwd (…_15451-3102d95a870e.59.hwd).
// Engines other than 1.0.0 are built by wasm/legacy and play on the 1.0.0 game data with their own
// changed files mounted over it (demo/data/v<protocol>/hwdata).

export const DEFAULT_PROTOCOL = 59;

// protocol -> { release, engine: folder under demo/, overlay: data pack folder under demo/data/ or null }
export const ENGINES = {
  59: { release: '1.0.0', engine: 'engine/', overlay: null },
  55: { release: '0.9.24', engine: 'engine/v55/', overlay: 'v55' },
  53: { release: '0.9.23', engine: 'engine/v53/', overlay: 'v53' },
  51: { release: '0.9.22', engine: 'engine/v51/', overlay: 'v51' },
};

// releases whose demos are known but not playable here (yet)
const RELEASES = {
  58: '1.0.0 beta', 57: '0.9.25 beta', 56: '0.9.25 beta', 54: '0.9.24 beta', 52: '0.9.23 beta',
  50: '0.9.22 beta', 49: '0.9.21', 48: '0.9.21 beta', 47: '0.9.20', 46: '0.9.20 beta',
  45: '0.9.19', 44: '0.9.19 beta', 43: '0.9.18', 42: '0.9.18 beta', 41: '0.9.17', 39: '0.9.16', 38: '0.9.16 beta', 37: '0.9.15',
};

// Weapons are numbers in the engine's list of them, and the page names them by 1.0.0's list. The
// lists agree up to the Tardis (53 entries); after it, older releases still had the Structure (and
// 0.9.24 and 0.9.23 the Duck), which 1.0.0 dropped, so every later weapon has another number there.
const WEAPONS_AFTER_TARDIS = {
  59: ['LandGun', 'IceGun', 'Knife', 'Rubber', 'AirMine', 'Creeper', 'Minigun'],
  55: ['Structure', 'LandGun', 'IceGun', 'Knife', 'Rubber', 'AirMine', 'Duck', 'Minigun'],
  53: ['Structure', 'LandGun', 'IceGun', 'Knife', 'Rubber', 'AirMine', 'Duck'],
  51: ['Structure', 'LandGun', 'IceGun', 'Knife', 'Rubber', 'AirMine'],
};
const SAME_WEAPONS = 53;

// weapons 1.0.0 no longer has get numbers of their own after its list (demo/ammo.js names them)
export const OLD_WEAPONS = { Structure: 100, Duck: 101 };

// a weapon's number in a game of this release -> its number in 1.0.0's list (or in OLD_WEAPONS)
export function weaponTo100(protocol) {
  const tail = WEAPONS_AFTER_TARDIS[protocol];
  if (!tail || protocol === DEFAULT_PROTOCOL) return (n) => n;
  const ours = WEAPONS_AFTER_TARDIS[DEFAULT_PROTOCOL];
  return (n) => (n < SAME_WEAPONS ? n : (() => { const name = tail[n - SAME_WEAPONS], i = ours.indexOf(name); return i >= 0 ? SAME_WEAPONS + i : OLD_WEAPONS[name] ?? -1; })());
}

// the protocol in a demo's file name, or null when the name does not carry one
export function protocolFromName(name) {
  const m = /\.(\d{2})\.hwd$/i.exec(String(name || '').trim());
  return m ? Number(m[1]) : null;
}

export const isSupported = (protocol) => Object.prototype.hasOwnProperty.call(ENGINES, protocol);

// what to call the release on the page: "Hedgewars 0.9.24"
export function releaseName(protocol) {
  const r = ENGINES[protocol]?.release ?? RELEASES[protocol];
  return r ? `Hedgewars ${r}` : protocol ? `protocol ${protocol}` : 'an unknown version';
}

// the protocols a demo whose name carries none is tried with, most likely first
export const DETECT_ORDER = [59, 55, 53, 51];
