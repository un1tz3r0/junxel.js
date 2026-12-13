import { describe, expect, it } from 'vitest';
import { Rng, hashString } from 'junxel/core';

const draw = (r: Rng, n: number) => Array.from({ length: n }, () => r.uint32());

describe('Rng', () => {
  it('repeats the same sequence for the same seed', () => {
    expect(draw(new Rng(42), 20)).toEqual(draw(new Rng(42), 20));
    expect(draw(new Rng('level-3'), 20)).toEqual(draw(new Rng('level-3'), 20));
    expect(draw(new Rng(42), 5)).not.toEqual(draw(new Rng(43), 5));
    expect(draw(new Rng('a'), 5)).not.toEqual(draw(new Rng('b'), 5));
  });

  it('pins the sequence, so a change to the generator is noticed', () => {
    // If this fails, recorded replays and sim tests made with the old generator break.
    expect(draw(new Rng(1), 4)).toMatchInlineSnapshot(`
      [
        3978398699,
        2964016621,
        250326268,
        2030334307,
      ]
    `);
  });

  it('forks streams that ignore how much the parent has drawn', () => {
    const a = new Rng(7);
    const b = new Rng(7);
    draw(b, 1000);
    expect(draw(a.fork('ai'), 10)).toEqual(draw(b.fork('ai'), 10));
    expect(draw(a.fork('ai'), 10)).not.toEqual(draw(a.fork('particles'), 10));
    expect(draw(new Rng(8).fork('ai'), 10)).not.toEqual(draw(a.fork('ai'), 10));
  });

  it('saves and restores its position', () => {
    const r = new Rng(5);
    draw(r, 17);
    const saved = r.state();
    const next = draw(r, 10);
    expect(draw(new Rng(0).restore(saved), 10)).toEqual(next);
    const c = new Rng(9);
    draw(c, 3);
    const copy = c.clone();
    expect(draw(copy, 10)).toEqual(draw(c, 10));
    expect(copy.seed).toBe(c.seed);
  });

  it('keeps every helper in range', () => {
    const r = new Rng(123);
    for (let i = 0; i < 5000; i++) {
      const f = r.next();
      expect(f >= 0 && f < 1).toBe(true);
      const x = r.range(-2, 3);
      expect(x >= -2 && x < 3).toBe(true);
      const n = r.int(-3, 4);
      expect(Number.isInteger(n) && n >= -3 && n <= 4).toBe(true);
      expect([-1, 1]).toContain(r.sign());
    }
    expect(r.int(5, 5)).toBe(5);
    expect(() => r.int(3, 2)).toThrow(RangeError);
    expect(() => r.pick([])).toThrow(RangeError);
  });

  it('draws integers without bias', () => {
    const r = new Rng(2024);
    const counts = new Array<number>(6).fill(0);
    const n = 60000;
    for (let i = 0; i < n; i++) counts[r.int(1, 6) - 1]!++;
    // Each face expects 10000, standard deviation about 91: allow 5 sigma.
    for (const c of counts) expect(Math.abs(c - n / 6)).toBeLessThan(460);
  });

  it('draws normals with the right mean and spread', () => {
    const r = new Rng(77);
    const n = 40000;
    let sum = 0;
    let sq = 0;
    for (let i = 0; i < n; i++) {
      const z = r.normal(10, 2);
      sum += z;
      sq += z * z;
    }
    const mean = sum / n;
    const sd = Math.sqrt(sq / n - mean * mean);
    expect(mean).toBeCloseTo(10, 1);
    expect(sd).toBeCloseTo(2, 1);
  });

  it('chooses weighted indices in proportion, never a zero weight', () => {
    const r = new Rng(3);
    const counts = [0, 0, 0];
    for (let i = 0; i < 30000; i++) counts[r.weighted([1, 0, 3])]!++;
    expect(counts[1]).toBe(0);
    expect(counts[2]! / counts[0]!).toBeCloseTo(3, 0);
    expect(() => r.weighted([0, 0])).toThrow(RangeError);
  });

  it('shuffles into a permutation', () => {
    const r = new Rng(11);
    const items = Array.from({ length: 50 }, (_, i) => i);
    const shuffled = r.shuffle(items.slice());
    expect(shuffled).not.toEqual(items);
    expect(shuffled.slice().sort((a, b) => a - b)).toEqual(items);
  });

  it('hashes strings to well-spread 32-bit values', () => {
    expect(hashString('abc')).toBe(hashString('abc'));
    expect(hashString('abc')).not.toBe(hashString('abd'));
    expect(hashString('abc') >>> 0).toBe(hashString('abc'));
  });
});
