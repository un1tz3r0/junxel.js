import { describe, expect, it } from 'vitest';
import { Geo, parse, pathFromRings, ringArea, ringsFromPath, unionRings } from '../support/geo';

const square = (x: number, y: number, s: number) => [x, y, x + s, y, x + s, y + s, x, y + s];

// Checks that the geo test oracle (tests/support/geo.ts) works, so later differential
// tests of ported code can rely on it.
describe('geo oracle', () => {
  it('round-trips a polygon ring through a geo path', () => {
    const ring = square(0, 0, 16);
    const rings = ringsFromPath(pathFromRings([ring]));
    expect(rings).toHaveLength(1);
    expect(rings[0]).toEqual(ring);
    expect(Geo.validatePath(pathFromRings([ring]))).toEqual([]);
  });

  it('unions two overlapping squares into one 8-vertex ring', () => {
    const rings = unionRings([square(0, 0, 10), square(5, 5, 10)]);
    expect(rings).toHaveLength(1);
    expect(rings[0]!.length / 2).toBe(8);
    expect(Math.abs(ringArea(rings[0]!))).toBeCloseTo(175, 6);
  });

  it('leaves a hole (hollow region) where tiles enclose empty space', () => {
    // A 3x3 block of 16 px tiles with the centre tile missing.
    const tiles = [];
    for (let ty = 0; ty < 3; ty++)
      for (let tx = 0; tx < 3; tx++)
        if (tx !== 1 || ty !== 1) tiles.push(square(tx * 16, ty * 16, 16));

    const rings = unionRings(tiles);
    expect(rings).toHaveLength(2);
    const areas = rings.map(ringArea).sort((a, b) => Math.abs(b) - Math.abs(a));
    expect(Math.abs(areas[0]!)).toBeCloseTo(48 * 48, 6);
    expect(Math.abs(areas[1]!)).toBeCloseTo(16 * 16, 6);
    expect(Math.sign(areas[0]!)).toBe(-Math.sign(areas[1]!)); // hole winds the other way

    const merged = pathFromRings(rings);
    expect(Geo.containsPoint(merged, Geo.vec2(8, 8))).toBe(true);
    expect(Geo.containsPoint(merged, Geo.vec2(24, 24))).toBe(false); // inside the hole
  });

  it('flattens curved terrain to within the tolerance', () => {
    const circle = parse('M 20 0 A 20 20 0 0 1 -20 0 A 20 20 0 0 1 20 0 Z');
    const [ring] = ringsFromPath(circle, 0.1);
    expect(Math.abs(ringArea(ring!))).toBeGreaterThan(Math.PI * 400 * 0.99);
    expect(Math.abs(ringArea(ring!))).toBeLessThanOrEqual(Math.PI * 400);
  });
});
