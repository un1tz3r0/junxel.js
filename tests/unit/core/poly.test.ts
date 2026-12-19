import { describe, expect, it } from 'vitest';
import { AABB, Mat2D, Poly, Vec2 } from 'junxel';
import { Geo, pathFromRings } from '../../support/geo';
import { mulberry32, randomStarPolygon } from '../../support/random';

const square = Poly.rect(0, 0, 10, 10);
// An L shape, 3 units wide arms (positive orientation).
const ell = Poly.create([0, 0, 30, 0, 30, 10, 10, 10, 10, 30, 0, 30]);

describe('Poly basics', () => {
  it('measures area with the geo sign convention', () => {
    expect(Poly.signedArea(square)).toBe(100);
    expect(Poly.orientation(square)).toBe(1);
    expect(Poly.signedArea(Poly.reverse(Poly.rect(0, 0, 10, 10)))).toBe(-100);
    expect(Poly.area(ell)).toBe(500);
    expect(Poly.orientation(Poly.create([0, 0, 1, 1, 2, 2]))).toBe(0);
    expect(Poly.orientation(Poly.regular(6, 0, 0, 10))).toBe(1);
  });

  it('keeps precision far from the origin', () => {
    const far = Poly.create([1e6, 1e6, 1e6 + 1, 1e6, 1e6 + 1, 1e6 + 1, 1e6, 1e6 + 1]);
    expect(Poly.signedArea(far)).toBe(1);
  });

  it('orients in place', () => {
    const p = Poly.reverse(Poly.rect(0, 0, 2, 2));
    expect(Poly.orient(p, 1)).toBe(p);
    expect(Poly.orientation(p)).toBe(1);
    expect(Poly.orientation(Poly.orient(p, -1))).toBe(-1);
  });

  it('builds from points', () => {
    expect(Array.from(Poly.create([{ x: 1, y: 2 }, new Vec2(3, 4)]))).toEqual([1, 2, 3, 4]);
    expect(Poly.count(ell)).toBe(6);
  });

  it('finds area centroids', () => {
    expect(Poly.centroid(new Vec2(), square)).toEqual(new Vec2(5, 5));
    // L shape = 30x10 bar (centre 15,5) + 10x20 leg (centre 5,20), areas 300 and 200.
    const c = Poly.centroid(new Vec2(), ell);
    expect(c.x).toBeCloseTo((300 * 15 + 200 * 5) / 500, 10);
    expect(c.y).toBeCloseTo((300 * 5 + 200 * 20) / 500, 10);
    // Degenerate: the mean of the vertices.
    expect(Poly.centroid(new Vec2(), Poly.create([0, 0, 2, 0, 4, 0]))).toEqual(new Vec2(2, 0));
  });

  it('tests points with the winding number', () => {
    expect(Poly.containsPoint(ell, 5, 25)).toBe(true);
    expect(Poly.containsPoint(ell, 20, 20)).toBe(false);
    expect(Poly.windingNumber(square, 5, 5)).toBe(1);
    expect(Poly.windingNumber(Poly.reverse(Poly.rect(0, 0, 10, 10)), 5, 5)).toBe(-1);
  });

  it('computes bounds and applies transforms', () => {
    expect(Poly.bounds(new AABB(), ell)).toEqual(new AABB(0, 0, 30, 30));
    const moved = Poly.transform(
      new Float32Array(8),
      square,
      Mat2D.fromTranslation(new Mat2D(), 5, 1),
    );
    expect(Poly.bounds(new AABB(), moved)).toEqual(new AABB(5, 1, 15, 11));
    const p = Poly.rect(0, 0, 1, 1);
    Poly.transform(p, p, Mat2D.fromScaling(new Mat2D(), 2)); // in place
    expect(Poly.area(p)).toBe(4);
  });

  it('recognizes convex polygons', () => {
    expect(Poly.isConvex(square)).toBe(true);
    expect(Poly.isConvex(Poly.reverse(Poly.rect(0, 0, 1, 1)))).toBe(true);
    expect(Poly.isConvex(Poly.regular(12, 0, 0, 5))).toBe(true);
    expect(Poly.isConvex(ell)).toBe(false);
    // A pentagram turns the same way at every vertex but is not convex.
    const star = Poly.create(
      [0, 2, 4, 1, 3].flatMap((k) => [
        Math.cos((2 * Math.PI * k) / 5),
        Math.sin((2 * Math.PI * k) / 5),
      ]),
    );
    expect(Poly.isConvex(star)).toBe(false);
    expect(Poly.isConvex(Poly.create([0, 0, 1, 0, 2, 0, 2, 2]))).toBe(true); // collinear vertex
    expect(Poly.isConvex([0, 0, 0, 0, 2, 0, 2, 2, 0, 2])).toBe(true); // repeated vertex
  });

  it('recognizes simple polygons', () => {
    expect(Poly.isSimple(square)).toBe(true);
    expect(Poly.isSimple(ell)).toBe(true);
    expect(Poly.isSimple(Poly.create([0, 0, 10, 10, 10, 0, 0, 10]))).toBe(false); // bow tie
    expect(Poly.isSimple(Poly.create([0, 0, 10, 0, 5, 0, 5, 5]))).toBe(false); // spike back
  });
});

describe('Poly agrees with geo', () => {
  it('on signed area of random polygons, simple or not', () => {
    const rnd = mulberry32(42);
    for (let i = 0; i < 200; i++) {
      const n = 3 + Math.floor(rnd() * 20);
      const p = Poly.create(Array.from({ length: 2 * n }, () => rnd() * 200 - 100));
      const geoArea = Geo.pathArea(pathFromRings([p]));
      expect(Poly.signedArea(p)).toBeCloseTo(geoArea, 6);
    }
  });

  it('on the winding number at random points, self-intersecting polygons included', () => {
    const rnd = mulberry32(43);
    for (let i = 0; i < 100; i++) {
      const n = 3 + Math.floor(rnd() * 12);
      const p = Poly.create(Array.from({ length: 2 * n }, () => rnd() * 200 - 100));
      const path = pathFromRings([p]);
      for (let k = 0; k < 50; k++) {
        const x = rnd() * 220 - 110;
        const y = rnd() * 220 - 110;
        expect(Poly.windingNumber(p, x, y)).toBe(Geo.windingAt(path, Geo.vec2(x, y)));
      }
    }
  });

  it('on simple star-shaped polygons', () => {
    const rnd = mulberry32(44);
    for (let i = 0; i < 50; i++) {
      const p = Poly.create(randomStarPolygon(rnd, 5 + Math.floor(rnd() * 30)));
      expect(Poly.orientation(p)).toBe(1);
      expect(Poly.isSimple(p)).toBe(true);
    }
  });
});
