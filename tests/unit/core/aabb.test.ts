import { describe, expect, it } from 'vitest';
import { AABB } from 'junxel';

describe('AABB', () => {
  it('builds boxes from rects and centres', () => {
    expect(AABB.fromRect(new AABB(), 1, 2, 3, 4)).toEqual(new AABB(1, 2, 4, 6));
    expect(AABB.fromCenter(new AABB(), 0, 0, 2, 1)).toEqual(new AABB(-2, -1, 2, 1));
    const b = new AABB(1, 2, 4, 6);
    expect(b.width).toBe(3);
    expect(b.height).toBe(4);
    expect(b.clone()).toEqual(b);
  });

  it('uses half-open ranges for points and overlap', () => {
    const a = new AABB(0, 0, 16, 16);
    expect(AABB.containsPoint(a, 0, 0)).toBe(true);
    expect(AABB.containsPoint(a, 15.9, 15.9)).toBe(true);
    expect(AABB.containsPoint(a, 16, 8)).toBe(false);
    expect(AABB.overlaps(a, new AABB(16, 0, 32, 16))).toBe(false); // touching tiles
    expect(AABB.overlaps(a, new AABB(15, 15, 32, 32))).toBe(true);
  });

  it('grows from empty with addPoint and union', () => {
    const e = AABB.empty();
    expect(AABB.isEmpty(e)).toBe(true);
    AABB.addPoint(e, 3, 4);
    AABB.addPoint(e, -1, 10);
    expect(e).toEqual(new AABB(-1, 4, 3, 10));
    expect(AABB.union(new AABB(), AABB.empty(), e)).toEqual(e);
  });

  it('intersects, reporting when there is no overlap', () => {
    const out = new AABB();
    expect(AABB.intersect(out, new AABB(0, 0, 10, 10), new AABB(5, 5, 20, 20))).toBe(true);
    expect(out).toEqual(new AABB(5, 5, 10, 10));
    expect(AABB.intersect(out, new AABB(0, 0, 10, 10), new AABB(10, 0, 20, 10))).toBe(false);
    expect(AABB.isEmpty(out)).toBe(true);
  });

  it('expands, translates and tests containment', () => {
    const a = new AABB(0, 0, 10, 10);
    expect(AABB.expand(new AABB(), a, 2)).toEqual(new AABB(-2, -2, 12, 12));
    expect(AABB.translate(new AABB(), a, 5, -5)).toEqual(new AABB(5, -5, 15, 5));
    expect(AABB.containsBox(a, new AABB(1, 1, 10, 10))).toBe(true);
    expect(AABB.containsBox(a, new AABB(1, 1, 11, 10))).toBe(false);
    AABB.translate(a, a, 1, 1); // aliasing
    expect(a).toEqual(new AABB(1, 1, 11, 11));
  });
});
