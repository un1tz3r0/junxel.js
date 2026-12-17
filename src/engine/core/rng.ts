/**
 * Seeded random numbers (docs/SPEC.md §3).
 *
 * The generator is sfc32 (Chris Doty-Humphrey's Small Fast Counting generator): 128 bits of
 * state, fast with 32-bit integer maths, and it passes PractRand. The same seed gives the
 * same sequence in every browser, so sim tests and input replays reproduce exactly.
 *
 * Each subsystem takes its own stream with `fork`:
 *
 * ```ts
 * const rng = new Rng('level-3');
 * const particles = rng.fork('particles');
 * const ai = rng.fork('ai');
 * ```
 *
 * A fork's sequence depends only on the parent's seed and the fork's name, not on how many
 * numbers anyone has drawn. Spawning more particles therefore never changes what the AI
 * rolls. Forking the same name twice gives two copies of the same stream.
 */

/** A seed: any number (used as 32 bits) or a string (hashed). */
export type Seed = number | string;

/** Everything needed to resume a stream: see `Rng.state` and `Rng.restore`. */
export type RngState = readonly [number, number, number, number];

/** FNV-1a over the UTF-16 code units, then a final avalanche. */
export function hashString(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return mix32(h);
}

/** A 32-bit finaliser (from MurmurHash3): small input changes flip about half the bits. */
function mix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function seedToU32(seed: Seed): number {
  return typeof seed === 'string' ? hashString(seed) : mix32(Math.trunc(seed) >>> 0);
}

export class Rng {
  /** The 32-bit seed this stream started from. Forks derive from it. */
  readonly seed: number;
  private a = 0;
  private b = 0;
  private c = 0;
  private d = 0;
  /** A second normal deviate from the last Box–Muller pair, or NaN. */
  private spare = NaN;

  constructor(seed: Seed = 0) {
    this.seed = seedToU32(seed);
    // Expand the seed with splitmix32, then discard the first outputs so that nearby seeds
    // diverge (the usual way to start sfc32).
    let s = this.seed;
    const next = () => {
      s = (s + 0x9e3779b9) >>> 0;
      return mix32(s);
    };
    this.a = next();
    this.b = next();
    this.c = next();
    this.d = 1; // sfc32's counter
    for (let i = 0; i < 12; i++) this.uint32();
  }

  /** An independent stream named `name`: see the module comment. */
  fork(name: string): Rng {
    return new Rng(hashString(name, this.seed));
  }

  /** A uniformly random 32-bit unsigned integer. */
  uint32(): number {
    const a = this.a;
    const b = this.b;
    const c = this.c;
    const d = this.d;
    const t = (((a + b) | 0) + d) | 0;
    this.d = (d + 1) | 0;
    this.a = b ^ (b >>> 9);
    this.b = (c + (c << 3)) | 0;
    this.c = ((c << 21) | (c >>> 11)) + t;
    this.c |= 0;
    return t >>> 0;
  }

  /** A float in [0, 1), with 32 bits of randomness. */
  next(): number {
    return this.uint32() / 4294967296;
  }

  /** A float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** An integer in [min, max], both ends included. Unbiased. */
  int(min: number, max: number): number {
    min = Math.ceil(min);
    max = Math.floor(max);
    if (max < min) throw new RangeError(`Rng.int: empty range [${min}, ${max}]`);
    const span = max - min + 1;
    if (span > 4294967296) return min + Math.floor(this.next() * span);
    if (span === 4294967296) return min + this.uint32();
    // Rejection sampling: drop draws from the incomplete last block of `span` values.
    const limit = 4294967296 - (4294967296 % span);
    let x = this.uint32();
    while (x >= limit) x = this.uint32();
    return min + (x % span);
  }

  /** True with probability `p`. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** -1 or +1. */
  sign(): number {
    return this.uint32() & 1 ? 1 : -1;
  }

  /** An angle in [0, 2π). */
  angle(): number {
    return this.next() * 2 * Math.PI;
  }

  /** A normally distributed number (Box–Muller). */
  normal(mean = 0, stdDev = 1): number {
    let z = this.spare;
    if (Number.isNaN(z)) {
      // 1 - next() is in (0, 1], so the log is finite.
      const r = Math.sqrt(-2 * Math.log(1 - this.next()));
      const t = this.angle();
      z = r * Math.cos(t);
      this.spare = r * Math.sin(t);
    } else {
      this.spare = NaN;
    }
    return mean + stdDev * z;
  }

  /** A random element of `items`. Throws if it is empty. */
  pick<T>(items: ArrayLike<T>): T {
    if (items.length === 0) throw new RangeError('Rng.pick: empty list');
    return items[this.int(0, items.length - 1)]!;
  }

  /** An index chosen with probability proportional to `weights[i]`. Weights must be ≥ 0. */
  weighted(weights: ArrayLike<number>): number {
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i]!;
    if (!(total > 0)) throw new RangeError('Rng.weighted: weights must sum to more than 0');
    let r = this.next() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i]!;
      if (r < 0) return i;
    }
    // Rounding left r at 0: return the last index with weight.
    for (let i = weights.length - 1; ; i--) if (weights[i]! > 0) return i;
  }

  /** Shuffles `items` in place (Fisher–Yates) and returns it. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const t = items[i]!;
      items[i] = items[j]!;
      items[j] = t;
    }
    return items;
  }

  /**
   * The stream's position, for saves and replays. A cached normal deviate is dropped, so call
   * this between frames rather than between two `normal()` calls if that matters.
   */
  state(): RngState {
    return [this.a >>> 0, this.b >>> 0, this.c >>> 0, this.d >>> 0];
  }

  /** Continues from a position returned by `state()`. */
  restore(state: RngState): this {
    [this.a, this.b, this.c, this.d] = state.map((v) => v | 0) as unknown as RngState;
    this.spare = NaN;
    return this;
  }

  /** A copy at the same position. The copy keeps this stream's seed, so it forks the same. */
  clone(): Rng {
    const r = new Rng(0);
    (r as { seed: number }).seed = this.seed;
    r.restore(this.state());
    r.spare = this.spare;
    return r;
  }
}
