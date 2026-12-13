/**
 * 2D affine transforms (docs/SPEC.md §3).
 *
 * Same convention as Canvas 2D `setTransform(a, b, c, d, e, f)`, SVG `matrix(...)` and geo:
 *
 * ```
 * x' = a·x + c·y + e
 * y' = b·x + d·y + f
 * ```
 *
 * `(a, b)` is the image of +x, `(c, d)` the image of +y and `(e, f)` the translation.
 * `Mat2D.multiply(out, m, n)` is `m · n`: apply `n` first, then `m`.
 *
 * Static functions write into `out` (which may be an input), so hot code allocates nothing.
 */
import type { Vec2Like } from './vec2';

/** Anything with the six matrix fields. */
export interface Mat2DLike {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export class Mat2D implements Mat2DLike {
  constructor(
    public a = 1,
    public b = 0,
    public c = 0,
    public d = 1,
    public e = 0,
    public f = 0,
  ) {}

  clone(): Mat2D {
    return new Mat2D(this.a, this.b, this.c, this.d, this.e, this.f);
  }

  // --- Functions with an `out` argument -------------------------------------------------

  static set<T extends Mat2DLike>(
    out: T,
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ): T {
    out.a = a;
    out.b = b;
    out.c = c;
    out.d = d;
    out.e = e;
    out.f = f;
    return out;
  }

  static identity<T extends Mat2DLike>(out: T): T {
    return Mat2D.set(out, 1, 0, 0, 1, 0, 0);
  }

  static copy<T extends Mat2DLike>(out: T, m: Readonly<Mat2DLike>): T {
    return Mat2D.set(out, m.a, m.b, m.c, m.d, m.e, m.f);
  }

  static fromTranslation<T extends Mat2DLike>(out: T, x: number, y: number): T {
    return Mat2D.set(out, 1, 0, 0, 1, x, y);
  }

  /** Rotation about the origin; positive angles turn clockwise on screen (+y is down). */
  static fromRotation<T extends Mat2DLike>(out: T, angle: number): T {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return Mat2D.set(out, c, s, -s, c, 0, 0);
  }

  static fromScaling<T extends Mat2DLike>(out: T, sx: number, sy = sx): T {
    return Mat2D.set(out, sx, 0, 0, sy, 0, 0);
  }

  /**
   * Translate · rotate · scale, the usual transform of a sprite or body: scale first, then
   * rotate, then move to (x, y).
   */
  static fromTRS<T extends Mat2DLike>(
    out: T,
    x: number,
    y: number,
    angle: number,
    sx = 1,
    sy = sx,
  ): T {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return Mat2D.set(out, c * sx, s * sx, -s * sy, c * sy, x, y);
  }

  /** out = m · n (apply `n`, then `m`). */
  static multiply<T extends Mat2DLike>(out: T, m: Readonly<Mat2DLike>, n: Readonly<Mat2DLike>): T {
    const { a: ma, b: mb, c: mc, d: md, e: me, f: mf } = m;
    const { a: na, b: nb, c: nc, d: nd, e: ne, f: nf } = n;
    return Mat2D.set(
      out,
      ma * na + mc * nb,
      mb * na + md * nb,
      ma * nc + mc * nd,
      mb * nc + md * nd,
      ma * ne + mc * nf + me,
      mb * ne + md * nf + mf,
    );
  }

  /** out = m · translation(x, y): move in `m`'s local frame (like `ctx.translate`). */
  static translate<T extends Mat2DLike>(out: T, m: Readonly<Mat2DLike>, x: number, y: number): T {
    return Mat2D.set(out, m.a, m.b, m.c, m.d, m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f);
  }

  /** out = m · rotation(angle) (like `ctx.rotate`). */
  static rotate<T extends Mat2DLike>(out: T, m: Readonly<Mat2DLike>, angle: number): T {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const { a, b, c: mc, d } = m;
    return Mat2D.set(out, a * c + mc * s, b * c + d * s, mc * c - a * s, d * c - b * s, m.e, m.f);
  }

  /** out = m · scaling(sx, sy) (like `ctx.scale`). */
  static scale<T extends Mat2DLike>(out: T, m: Readonly<Mat2DLike>, sx: number, sy = sx): T {
    return Mat2D.set(out, m.a * sx, m.b * sx, m.c * sy, m.d * sy, m.e, m.f);
  }

  /**
   * Inverse of `m`. Returns `false` and leaves `out` unchanged when `m` is singular
   * (|determinant| ≤ `eps`).
   */
  static invert(out: Mat2DLike, m: Readonly<Mat2DLike>, eps = 1e-12): boolean {
    const { a, b, c, d, e, f } = m;
    const det = a * d - b * c;
    if (!(Math.abs(det) > eps)) return false;
    const id = 1 / det;
    Mat2D.set(out, d * id, -b * id, -c * id, a * id, (c * f - d * e) * id, (b * e - a * f) * id);
    return true;
  }

  /** out = m applied to point p (translation included). */
  static transformPoint<T extends Vec2Like>(
    out: T,
    m: Readonly<Mat2DLike>,
    p: Readonly<Vec2Like>,
  ): T {
    const x = p.x;
    const y = p.y;
    out.x = m.a * x + m.c * y + m.e;
    out.y = m.b * x + m.d * y + m.f;
    return out;
  }

  /** out = m applied to direction v (translation ignored). */
  static transformVector<T extends Vec2Like>(
    out: T,
    m: Readonly<Mat2DLike>,
    v: Readonly<Vec2Like>,
  ): T {
    const x = v.x;
    const y = v.y;
    out.x = m.a * x + m.c * y;
    out.y = m.b * x + m.d * y;
    return out;
  }

  // --- Scalar results --------------------------------------------------------------------

  static determinant(m: Readonly<Mat2DLike>): number {
    return m.a * m.d - m.b * m.c;
  }

  static equals(m: Readonly<Mat2DLike>, n: Readonly<Mat2DLike>, eps = 0): boolean {
    return (
      Math.abs(m.a - n.a) <= eps &&
      Math.abs(m.b - n.b) <= eps &&
      Math.abs(m.c - n.c) <= eps &&
      Math.abs(m.d - n.d) <= eps &&
      Math.abs(m.e - n.e) <= eps &&
      Math.abs(m.f - n.f) <= eps
    );
  }
}
