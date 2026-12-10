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
