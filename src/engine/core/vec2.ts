/**
 * 2D vectors (docs/SPEC.md §3).
 *
 * `Vec2` is a small mutable class. Its static functions take any `{x, y}` value and write
 * their result into an `out` argument, so hot code allocates nothing:
 *
 * ```ts
 * Vec2.add(out, a, b); // out = a + b
 * ```
 *
 * `out` may be one of the inputs (`Vec2.add(a, a, b)` adds in place).
 *
 * junxel uses screen coordinates: +x right, +y down. Angles are in radians and grow from
 * +x towards +y, so on screen a positive angle turns clockwise.
 */

/** Anything with numeric `x` and `y`. */
export interface Vec2Like {
  x: number;
  y: number;
}

export class Vec2 implements Vec2Like {
  constructor(
    public x = 0,
    public y = 0,
  ) {}

  /** A new vector with the same components. */
  clone(): Vec2 {
    return new Vec2(this.x, this.y);
  }

  /** Set both components; returns `this`. */
  set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }

  /** Copy `a` into this vector; returns `this`. */
  copy(a: Readonly<Vec2Like>): this {
    this.x = a.x;
    this.y = a.y;
    return this;
  }

  // --- Functions with an `out` argument -------------------------------------------------

  static set<T extends Vec2Like>(out: T, x: number, y: number): T {
    out.x = x;
    out.y = y;
    return out;
  }

  static copy<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>): T {
    out.x = a.x;
    out.y = a.y;
    return out;
  }

  /** out = a + b */
  static add<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>, b: Readonly<Vec2Like>): T {
    out.x = a.x + b.x;
    out.y = a.y + b.y;
    return out;
  }

  /** out = a - b */
  static sub<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>, b: Readonly<Vec2Like>): T {
    out.x = a.x - b.x;
    out.y = a.y - b.y;
    return out;
  }

  /** out = a * s */
  static scale<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>, s: number): T {
    out.x = a.x * s;
    out.y = a.y * s;
    return out;
  }

  /** out = a + b * s */
  static addScaled<T extends Vec2Like>(
    out: T,
    a: Readonly<Vec2Like>,
    b: Readonly<Vec2Like>,
    s: number,
  ): T {
    out.x = a.x + b.x * s;
    out.y = a.y + b.y * s;
    return out;
  }

  /** out = -a */
  static negate<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>): T {
    out.x = -a.x;
    out.y = -a.y;
    return out;
  }

  /** Component-wise product. */
  static mul<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>, b: Readonly<Vec2Like>): T {
    out.x = a.x * b.x;
    out.y = a.y * b.y;
    return out;
  }

  /** out = a + (b - a) * t */
  static lerp<T extends Vec2Like>(
    out: T,
    a: Readonly<Vec2Like>,
    b: Readonly<Vec2Like>,
    t: number,
  ): T {
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    return out;
  }

  /** Unit vector in the direction of `a`. The zero vector stays zero. */
  static normalize<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>): T {
    const l = Math.hypot(a.x, a.y);
    if (l > 0) {
      out.x = a.x / l;
      out.y = a.y / l;
    } else {
      out.x = 0;
      out.y = 0;
    }
    return out;
  }

  /** `a` turned a quarter turn: (x, y) → (-y, x). On screen this is clockwise. */
  static perp<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>): T {
    const x = a.x;
    out.x = -a.y;
    out.y = x;
    return out;
  }

  /** `a` rotated by `angle` radians (clockwise on screen for positive angles). */
  static rotate<T extends Vec2Like>(out: T, a: Readonly<Vec2Like>, angle: number): T {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x = a.x;
    const y = a.y;
    out.x = x * c - y * s;
    out.y = x * s + y * c;
    return out;
  }

  /** Unit vector at `angle` radians. */
  static fromAngle<T extends Vec2Like>(out: T, angle: number, length = 1): T {
    out.x = Math.cos(angle) * length;
    out.y = Math.sin(angle) * length;
    return out;
  }

  // --- Scalar results --------------------------------------------------------------------

  static dot(a: Readonly<Vec2Like>, b: Readonly<Vec2Like>): number {
    return a.x * b.x + a.y * b.y;
  }

  /** z component of the 3D cross product: a.x * b.y - a.y * b.x. */
  static cross(a: Readonly<Vec2Like>, b: Readonly<Vec2Like>): number {
    return a.x * b.y - a.y * b.x;
  }

  static len(a: Readonly<Vec2Like>): number {
    return Math.hypot(a.x, a.y);
  }

  static len2(a: Readonly<Vec2Like>): number {
    return a.x * a.x + a.y * a.y;
  }

  static dist(a: Readonly<Vec2Like>, b: Readonly<Vec2Like>): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  static dist2(a: Readonly<Vec2Like>, b: Readonly<Vec2Like>): number {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return dx * dx + dy * dy;
  }

  /** Angle of `a` from +x, in (-π, π]. */
  static angle(a: Readonly<Vec2Like>): number {
    return Math.atan2(a.y, a.x);
  }

  /** True when each component differs by at most `eps`. */
  static equals(a: Readonly<Vec2Like>, b: Readonly<Vec2Like>, eps = 0): boolean {
    return Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
  }
}
