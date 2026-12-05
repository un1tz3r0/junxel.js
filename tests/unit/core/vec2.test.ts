import { describe, expect, it } from 'vitest';
import { Vec2 } from 'junxel';
import { Geo } from '../../support/geo';
import { mulberry32 } from '../../support/random';

describe('Vec2', () => {
  it('does arithmetic into an out argument', () => {
    const a = new Vec2(1, 2);
    const b = new Vec2(3, -4);
    const out = new Vec2();
    expect(Vec2.add(out, a, b)).toBe(out);
    expect(out).toEqual(new Vec2(4, -2));
    expect(Vec2.sub(out, a, b)).toEqual(new Vec2(-2, 6));
    expect(Vec2.scale(out, a, 3)).toEqual(new Vec2(3, 6));
    expect(Vec2.addScaled(out, a, b, 2)).toEqual(new Vec2(7, -6));
    expect(Vec2.mul(out, a, b)).toEqual(new Vec2(3, -8));
    expect(Vec2.negate(out, a)).toEqual(new Vec2(-1, -2));
    expect(Vec2.lerp(out, a, b, 0.5)).toEqual(new Vec2(2, -1));
  });

  it('allows out to alias an input', () => {
    const a = new Vec2(1, 2);
    Vec2.add(a, a, a);
    expect(a).toEqual(new Vec2(2, 4));
    Vec2.perp(a, a);
    expect(a).toEqual(new Vec2(-4, 2));
    Vec2.rotate(a, a, Math.PI);
    expect(Vec2.equals(a, { x: 4, y: -2 }, 1e-12)).toBe(true);
  });

  it('works on plain {x, y} objects', () => {
    const out = { x: 0, y: 0 };
    Vec2.add(out, { x: 1, y: 1 }, { x: 2, y: 3 });
    expect(out).toEqual({ x: 3, y: 4 });
  });

  it('computes scalar results', () => {
    const a = { x: 3, y: 4 };
    expect(Vec2.len(a)).toBe(5);
    expect(Vec2.len2(a)).toBe(25);
    expect(Vec2.dot(a, { x: 2, y: 1 })).toBe(10);
    expect(Vec2.cross({ x: 1, y: 0 }, { x: 0, y: 1 })).toBe(1);
    expect(Vec2.dist(a, { x: 0, y: 0 })).toBe(5);
    expect(Vec2.dist2(a, { x: 0, y: 0 })).toBe(25);
    expect(Vec2.angle({ x: 0, y: 1 })).toBeCloseTo(Math.PI / 2);
  });

  it('normalizes, leaving the zero vector alone', () => {
    expect(Vec2.normalize(new Vec2(), { x: 3, y: 4 })).toEqual(new Vec2(0.6, 0.8));
    expect(Vec2.normalize(new Vec2(), { x: 0, y: 0 })).toEqual(new Vec2(0, 0));
  });

  it('rotates +x towards +y for positive angles', () => {
    const out = Vec2.rotate(new Vec2(), { x: 1, y: 0 }, Math.PI / 2);
    expect(out.x).toBeCloseTo(0, 12);
    expect(out.y).toBeCloseTo(1, 12);
    const f = Vec2.fromAngle(new Vec2(), Math.PI / 2, 2);
    expect(f.y).toBeCloseTo(2, 12);
  });

  it('has instance helpers', () => {
    const a = new Vec2(1, 2);
    const c = a.clone();
    expect(c).not.toBe(a);
    expect(c.set(5, 6).copy(a)).toEqual(a);
  });

  it('agrees with geo on rotate, perp, normalize and cross', () => {
    const rnd = mulberry32(1);
    const out = new Vec2();
    for (let i = 0; i < 200; i++) {
      const a = { x: rnd() * 200 - 100, y: rnd() * 200 - 100 };
      const b = { x: rnd() * 200 - 100, y: rnd() * 200 - 100 };
      const t = rnd() * 10 - 5;
      expect(Vec2.equals(Vec2.rotate(out, a, t), Geo.Vec2.rotate(a, t), 1e-9)).toBe(true);
      expect(Vec2.equals(Vec2.perp(out, a), Geo.Vec2.perp(a), 0)).toBe(true);
      expect(Vec2.equals(Vec2.normalize(out, a), Geo.Vec2.normalize(a), 1e-12)).toBe(true);
      expect(Vec2.cross(a, b)).toBeCloseTo(Geo.Vec2.cross(a, b), 9);
    }
  });
});
