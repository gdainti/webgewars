// Is an uploaded demo a game the library already has, recorded by another player?
//
// Each player's recording of one game is another file (other bytes, so another sha256 id): its
// keepalives, chat, the moments players leave and come back and where it ends are its own. What
// all copies share is the seed in the header and the players' moves, each with the tick it came at.
// The seed alone is not enough: a room keeps its seed for the next game, so a room's later games
// have the same seed and other moves. Two demos are the same game when the seed is the same and the
// moves agree as far as the shorter recording goes (a player who left early, or who joined late
// and got the game so far replayed to them, has a shorter or longer copy of the same moves).

import crypto from 'node:crypto';

// the records that are a player's input: walking, aiming, firing, weapon and timer choices, the
// cursor; and the weapon slots (bytes 128 and up)
const MOVES = new Set('LlRrUuDdZzAaSjJ,cpPwt12345fg'.split('').map((c) => c.charCodeAt(0)));
const COMPARED = 100;   // the first moves of a game are enough to tell games apart
const FEW = 10;         // with fewer moves than this, the copies must have all of them alike

// running hashes of the first moves: prints[k] stands for moves 0..k
export function movePrints(bytes) {
  const prints = [];
  let prev = '';
  for (let i = 0; i < bytes.length && prints.length < COMPARED;) {
    const len = bytes[i];
    const rec = bytes.subarray(i + 1, i + 1 + len);
    i += 1 + len;
    if (!len || !(MOVES.has(rec[0]) || rec[0] >= 128)) continue;
    prev = crypto.createHash('sha256').update(prev).update(rec).digest('hex').slice(0, 16);
    prints.push(prev);
  }
  return prints;
}

// a and b: { seed, prints }
export function sameGame(a, b) {
  if (!a.seed || a.seed !== b.seed) return false;
  const n = Math.min(a.prints.length, b.prints.length);
  if (n < FEW) return a.prints.length === b.prints.length && (n === 0 || a.prints[n - 1] === b.prints[n - 1]);
  return a.prints[n - 1] === b.prints[n - 1];
}
