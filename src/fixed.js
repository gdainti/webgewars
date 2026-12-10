// Faithful port of Hedgewars hwFloat (uFloat.pas): 64-bit fixed point, 32 fractional bits.
// Representation: { neg: boolean, v: bigint }  where v is the unsigned QWordValue (magnitude * 2^32).
// This matches the original's {isNegative, QWordValue} exactly, so rounding/collision behaviour is identical.
import { SinTable } from './sintable.js';

const MASK64 = (1n << 64n) - 1n;
const FRAC = 32n;
const ONE_V = 1n << 32n; // 2^32 == 1.0

export class HWFloat {
  constructor(neg, v) {
    this.neg = neg;
    this.v = v & MASK64;
  }
  clone() { return new HWFloat(this.neg, this.v); }
}

export function fromRaw(neg, v) { return new HWFloat(neg, BigInt(v) & MASK64); }

// int2hwFloat
export function int2hw(i) {
  i = i | 0;
  return new HWFloat(i < 0, (BigInt(Math.abs(i)) << FRAC) & MASK64);
}

// hwf_new(numerator, denominator)  == int2hwFloat(num)/den
export function hwNew(num, den) { return div_int(int2hw(num), den); }

export function hwFloat2Float(a) {
  const f = Number(a.v) / 4294967296.0;
  return a.neg ? -f : f;
}

// --- comparisons ---
export function eq(a, b) { return (a.neg === b.neg && a.v === b.v); }
export function isZero(a) { return a.v === 0n; }
export function isNegative(a) { return a.neg; }

export function lt(a, b) {
  if (a.neg !== b.neg) return a.neg;
  if (a.v === b.v) return false;
  return (b.v < a.v) === a.neg;
}
export function gt(a, b) {
  if (a.neg !== b.neg) return b.neg;
  if (a.v === b.v) return false;
  return (a.v > b.v) !== b.neg;
}

// --- arithmetic ---
export function add(a, b) {
  if (a.neg === b.neg) return new HWFloat(a.neg, (a.v + b.v) & MASK64);
  if (a.v > b.v) return new HWFloat(a.neg, (a.v - b.v) & MASK64);
  return new HWFloat(b.neg, (b.v - a.v) & MASK64);
}
export function sub(a, b) {
  if (a.neg === b.neg) {
    if (a.v > b.v) return new HWFloat(a.neg, (a.v - b.v) & MASK64);
    return new HWFloat(!b.neg, (b.v - a.v) & MASK64);
  }
  return new HWFloat(a.neg, (a.v + b.v) & MASK64);
}
export function neg(a) { return new HWFloat(!a.neg, a.v); }

export function mul(a, b) {
  // z.QWordValue = (a.v * b.v) >> 32  (exact; matches classic Round/Frac decomposition)
  return new HWFloat(a.neg !== b.neg, ((a.v * b.v) >> FRAC) & MASK64);
}
export function mul_int(a, n) {
  n = n | 0;
  return new HWFloat(a.neg !== (n < 0), (a.v * BigInt(Math.abs(n))) & MASK64);
}
export function div(a, b) {
  // exact: (a.v << 32) / b.v
  return new HWFloat(a.neg !== b.neg, ((a.v << FRAC) / b.v) & MASK64);
}
export function div_int(a, n) {
  n = n | 0;
  return new HWFloat(a.neg !== (n < 0), a.v / BigInt(Math.abs(n)));
}

// --- functions ---
export function hwRound(a) {
  // returns integer part (Round field) with sign; Round = v >> 32, masked with 0x7FFFFFFF
  const r = Number((a.v >> FRAC) & 0x7FFFFFFFn);
  return a.neg ? -r : r;
}
export function hwAbs(a) { return new HWFloat(false, a.v); }

export function hwSqr(a) {
  return new HWFloat(false, ((a.v * a.v) >> FRAC) & MASK64);
}

// classic bit-by-bit integer sqrt of the 64-bit QWordValue, then <<16
export function hwSqrt(a) {
  let t = 0x4000000000000000n;
  let r = 0n;
  let q = a.v;
  for (let i = 0; i < 32; i++) {
    const s = r + t;
    r = r >> 1n;
    if (s <= q) { q -= s; r += t; }
    t = t >> 2n;
  }
  return new HWFloat(false, (r << 16n) & MASK64);
}

export function Distance(dx, dy) {
  const r = dx.v | dy.v;
  if (r < 0x10000n) return new HWFloat(false, r);
  return hwSqrt(add(hwSqr(dx), hwSqr(dy)));
}
export function DistanceI(dx, dy) {
  dx = dx | 0; dy = dy | 0;
  return hwSqrt(int2hw(dx * dx + dy * dy));
}
export function SqrDistance(dx, dy) { return add(hwSqr(dx), hwSqr(dy)); }

export function SignAs(num, signum) { return new HWFloat(signum.neg, num.v); }
export function WithSign(num, isNeg) { return new HWFloat(!!isNeg, num.v); }
export function hwSign(a) { return a.neg ? -1 : 1; }

// AngleSin/AngleCos from the sin table (values are sin*2^32)
function sinRaw(idx) { return BigInt(SinTable[idx]); }
export function AngleSin(angle) {
  angle = angle & 0xFFFFFFFF;
  if (angle < 1024) return new HWFloat(false, sinRaw(angle));
  return new HWFloat(false, sinRaw(2048 - angle));
}
export function AngleCos(angle) {
  if (angle < 1024) return new HWFloat(false, sinRaw(1024 - angle));
  return new HWFloat(angle > 1024, sinRaw(angle - 1024));
}

export function min(a, b) { return lt(a, b) ? a : b; }
export function max(a, b) { return gt(a, b) ? a : b; }
