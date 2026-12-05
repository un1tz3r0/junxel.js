import { describe, expect, it } from 'vitest';
import { Mat2D, Vec2 } from 'junxel';
import { Geo } from '../../support/geo';
import { mulberry32 } from '../../support/random';

const near = (m: Mat2D, n: { a: number; b: number; c: number; d: number; e: number; f: number }) =>
  Mat2D.equals(m, n, 1e-9);

describe('Mat2D', () => {
  it('starts as the identity', () => {
    const m = new Mat2D();
    expect(Mat2D.transformPoint(new Vec2(), m, { x: 3, y: 4 })).toEqual(new Vec2(3, 4));
    expect(Mat2D.determinant(m)).toBe(1);
  });

  it('builds TRS transforms: scale, then rotate, then translate', () => {
    const m = Mat2D.fromTRS(new Mat2D(), 10, 20, Math.PI / 2, 2);
    const p = Mat2D.transformPoint(new Vec2(), m, { x: 1, y: 0 });
    expect(p.x).toBeCloseTo(10, 12);
    expect(p.y).toBeCloseTo(22, 12);
    const expected = new Mat2D();
    Mat2D.translate(expected, expected, 10, 20);
    Mat2D.rotate(expected, expected, Math.PI / 2);
    Mat2D.scale(expected, expected, 2);
    expect(near(m, expected)).toBe(true);
  });

  it('ignores translation for vectors', () => {
    const m = Mat2D.fromTranslation(new Mat2D(), 5, 5);
    expect(Mat2D.transformVector(new Vec2(), m, { x: 1, y: 2 })).toEqual(new Vec2(1, 2));
  });

  it('refuses to invert a singular matrix and leaves out unchanged', () => {
    const out = new Mat2D(9, 9, 9, 9, 9, 9);
    expect(Mat2D.invert(out, Mat2D.fromScaling(new Mat2D(), 0, 1))).toBe(false);
    expect(out).toEqual(new Mat2D(9, 9, 9, 9, 9, 9));
  });

  it('agrees with geo on compose, invert, rotation and applyPoint', () => {
    const rnd = mulberry32(7);
    const r = () => rnd() * 20 - 10;
    const out = new Mat2D();
    const pt = new Vec2();
    for (let i = 0; i < 200; i++) {
      const m = new Mat2D(r(), r(), r(), r(), r(), r());
      const n = new Mat2D(r(), r(), r(), r(), r(), r());
      expect(near(Mat2D.multiply(out, m, n), Geo.compose(m, n))).toBe(true);

      // Aliasing out with either input gives the same result.
      const m2 = m.clone();
      expect(near(Mat2D.multiply(m2, m2, n), Geo.compose(m, n))).toBe(true);
      const n2 = n.clone();
      expect(near(Mat2D.multiply(n2, m, n2), Geo.compose(m, n))).toBe(true);

      if (Math.abs(Mat2D.determinant(m)) > 1e-3) {
        expect(Mat2D.invert(out, m)).toBe(true);
        expect(Mat2D.equals(out, Geo.invert(m), 1e-6)).toBe(true);
      }

      const t = r();
      expect(near(Mat2D.fromRotation(out, t), Geo.rotation(t))).toBe(true);
      expect(near(Mat2D.rotate(out, m, t), Geo.compose(m, Geo.rotation(t)))).toBe(true);

      const p = { x: r(), y: r() };
      expect(Vec2.equals(Mat2D.transformPoint(pt, m, p), Geo.applyPoint(m, p), 1e-9)).toBe(true);
    }
  });
});
