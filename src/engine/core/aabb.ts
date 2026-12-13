/**
 * Axis-aligned bounding boxes (docs/SPEC.md §3).
 *
 * A box covers the half-open ranges [minX, maxX) × [minY, maxY), like pixels and tiles: two
 * boxes that only share an edge do not overlap, and a point on the max edge is outside.
 *
 * Static functions write into `out` (which may be an input), so hot code allocates nothing.
 * An *empty* box has min > max; `AABB.empty()` makes one that any `addPoint` or `union`
 * turns into a real box.
 */

/** Anything with the four AABB fields. */
export interface AABBLike {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class AABB implements AABBLike {
  constructor(
    public minX = 0,
    public minY = 0,
    public maxX = 0,
    public maxY = 0,
  ) {}

  get width(): number {
    return this.maxX - this.minX;
  }

  get height(): number {
    return this.maxY - this.minY;
  }

  clone(): AABB {
    return new AABB(this.minX, this.minY, this.maxX, this.maxY);
  }

  /** A new empty box (min = +∞, max = -∞). */
  static empty(): AABB {
    return AABB.setEmpty(new AABB());
  }

  // --- Functions with an `out` argument -------------------------------------------------

  static set<T extends AABBLike>(
    out: T,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): T {
    out.minX = minX;
    out.minY = minY;
    out.maxX = maxX;
    out.maxY = maxY;
    return out;
  }

  /** Box from a top-left corner and a size. */
  static fromRect<T extends AABBLike>(out: T, x: number, y: number, w: number, h: number): T {
    return AABB.set(out, x, y, x + w, y + h);
  }

  /** Box from a centre and half-extents. */
  static fromCenter<T extends AABBLike>(
    out: T,
    cx: number,
    cy: number,
    halfW: number,
    halfH: number,
  ): T {
    return AABB.set(out, cx - halfW, cy - halfH, cx + halfW, cy + halfH);
  }

  static copy<T extends AABBLike>(out: T, a: Readonly<AABBLike>): T {
    return AABB.set(out, a.minX, a.minY, a.maxX, a.maxY);
  }

  /** Make `out` empty, ready for `addPoint`/`union`. */
  static setEmpty<T extends AABBLike>(out: T): T {
    return AABB.set(out, Infinity, Infinity, -Infinity, -Infinity);
  }

  /** Grow `out` to include the point. */
  static addPoint<T extends AABBLike>(out: T, x: number, y: number): T {
    if (x < out.minX) out.minX = x;
    if (y < out.minY) out.minY = y;
    if (x > out.maxX) out.maxX = x;
    if (y > out.maxY) out.maxY = y;
    return out;
  }

  /** Smallest box containing both. */
  static union<T extends AABBLike>(out: T, a: Readonly<AABBLike>, b: Readonly<AABBLike>): T {
    return AABB.set(
      out,
      Math.min(a.minX, b.minX),
      Math.min(a.minY, b.minY),
      Math.max(a.maxX, b.maxX),
      Math.max(a.maxY, b.maxY),
    );
  }

  /**
   * Overlap of the two boxes. Returns `false` (and leaves an empty box in `out`) when they
   * do not overlap.
   */
  static intersect(out: AABBLike, a: Readonly<AABBLike>, b: Readonly<AABBLike>): boolean {
    AABB.set(
      out,
      Math.max(a.minX, b.minX),
      Math.max(a.minY, b.minY),
      Math.min(a.maxX, b.maxX),
      Math.min(a.maxY, b.maxY),
    );
    return out.minX < out.maxX && out.minY < out.maxY;
  }

  /** Box grown by `margin` on every side (shrunk when negative). */
  static expand<T extends AABBLike>(out: T, a: Readonly<AABBLike>, margin: number): T {
    return AABB.set(out, a.minX - margin, a.minY - margin, a.maxX + margin, a.maxY + margin);
  }

  static translate<T extends AABBLike>(out: T, a: Readonly<AABBLike>, dx: number, dy: number): T {
    return AABB.set(out, a.minX + dx, a.minY + dy, a.maxX + dx, a.maxY + dy);
  }

  // --- Tests -----------------------------------------------------------------------------

  /** True when the box has no area (including boxes made by `setEmpty`). */
  static isEmpty(a: Readonly<AABBLike>): boolean {
    return !(a.minX < a.maxX && a.minY < a.maxY);
  }

  /** True when the interiors overlap. Boxes that only touch do not overlap. */
  static overlaps(a: Readonly<AABBLike>, b: Readonly<AABBLike>): boolean {
    return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
  }

  /** Point test with half-open ranges: min edges are inside, max edges are not. */
  static containsPoint(a: Readonly<AABBLike>, x: number, y: number): boolean {
    return x >= a.minX && x < a.maxX && y >= a.minY && y < a.maxY;
  }

  /** True when `b` lies entirely inside `a`. */
  static containsBox(a: Readonly<AABBLike>, b: Readonly<AABBLike>): boolean {
    return b.minX >= a.minX && b.maxX <= a.maxX && b.minY >= a.minY && b.maxY <= a.maxY;
  }
}
