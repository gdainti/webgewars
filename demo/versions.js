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
