import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AABB, Poly, type BooleanOp, type FillRule } from 'junxel';
import { Geo, asGeoPath, parse, pathFromRings, ringsFromPath } from '../../support/geo';
import { mulberry32, randomStarPolygon } from '../../support/random';

type Rings = ArrayLike<number>[];

const windingOf = (rings: Rings, x: number, y: number) =>
  rings.reduce((w, r) => w + Poly.windingNumber(r, x, y), 0);
const inside = (rings: Rings, x: number, y: number) => windingOf(rings, x, y) !== 0;
const totalArea = (rings: Rings) => rings.reduce((a, r) => a + Poly.signedArea(r), 0);
const fills = (rule: FillRule, w: number) => (rule === 'nonzero' ? w !== 0 : (w & 1) !== 0);
const ops: BooleanOp[] = ['union', 'intersect', 'difference', 'xor'];

/** What an op should contain at a point, straight from the inputs. */
function truth(op: BooleanOp, a: Rings, b: Rings, x: number, y: number, rule: FillRule) {
  const ia = fills(rule, windingOf(a, x, y));
  const ib = fills(rule, windingOf(b, x, y));
  return op === 'union'
    ? ia || ib
    : op === 'intersect'
      ? ia && ib
      : op === 'difference'
        ? ia && !ib
        : ia !== ib;
}

/** Distance from (x, y) to the nearest edge of any ring. */
function distToEdges(rings: Rings, x: number, y: number) {
  let best = Infinity;
  for (const r of rings) {
    const n = r.length >> 1;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = r[2 * j]!;
      const ay = r[2 * j + 1]!;
      const dx = r[2 * i]! - ax;
      const dy = r[2 * i + 1]! - ay;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)),
      );
      best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
    }
  }
  return best;
}

/**
 * The result fills exactly the points the op says it should, at random points clear of
 * every input edge, and every ring is simple.
 */
function expectRegion(
  result: Rings,
  expected: (x: number, y: number) => boolean,
  inputs: Rings,
  seed: number,
  samples = 300,
) {
  const rnd = mulberry32(seed);
  const box = AABB.empty();
  for (const r of inputs) AABB.union(box, box, Poly.bounds(new AABB(), r));
  let checked = 0;
  while (checked < samples) {
    const x = box.minX - 5 + rnd() * (box.maxX - box.minX + 10);
    const y = box.minY - 5 + rnd() * (box.maxY - box.minY + 10);
    if (distToEdges(inputs, x, y) < 1e-3) continue;
    expect(inside(result, x, y), `at (${x}, ${y})`).toBe(expected(x, y));
    checked++;
  }
  for (const r of result) expect(Poly.isSimple(r)).toBe(true);
}

describe('Poly booleans: geo corpus', () => {
  // geo's region observables for booleans and simplify. Cases with curves are geo-only.
  const corpus = JSON.parse(
    readFileSync(new URL('../../../vendor/geo/tests/corpus/boolean.json', import.meta.url), 'utf8'),
  ) as {
    id: string;
    op: string;
    input: string;
    args?: {
      other?: string;
      boolOp?: BooleanOp;
      fillRule?: FillRule;
      q?: { x: number; y: number };
      raster?: { transform: { a: number; d: number } };
    };
    expected: number | boolean;
  }[];
  const polygonal = corpus.filter((c) => /^[MLZ\d\s.,-]+$/.test(c.input + (c.args?.other ?? '')));

  it('has polygon cases to run', () => expect(polygonal.length).toBeGreaterThan(15));

  it.each(polygonal.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const args = c.args ?? {};
    const opts = args.fillRule ? { fillRule: args.fillRule } : {};
    const [kind, observable] = c.op.split('.');
    const input = ringsFromPath(parse(c.input));
    const result =
      kind === 'boolean'
        ? Poly.boolean(input, ringsFromPath(parse(args.other!)), args.boolOp!, opts)
        : Poly.simplify(input, opts);
    if (observable === 'subpathCount') expect(result.length).toBe(c.expected);
    else if (observable === 'contains')
      expect(inside(result, args.q!.x, args.q!.y)).toBe(c.expected);
    else if (observable === 'coverageSum') {
      const t = args.raster!.transform;
      expect(totalArea(result) * t.a * t.d).toBeCloseTo(c.expected as number, 6);
    } else throw new Error(`unhandled corpus op ${c.op}`);
  });
});

describe('Poly booleans: hand cases', () => {
  const sq = (x: number, y: number, s: number) => Poly.rect(x, y, s, s);

  it('merges shared and partly overlapping edges into one clean outline', () => {
    const r = Poly.boolean([Poly.rect(0, 0, 10, 10)], [Poly.rect(5, 0, 10, 10)], 'union');
    expect(r).toHaveLength(1);
    expect(Poly.count(r[0]!)).toBe(4); // collinear vertices merged
    expect(totalArea(r)).toBeCloseTo(150, 9);
  });

  it('turns a block of tiles into one 4-vertex ring', () => {
    const tiles = [];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) tiles.push(sq(x * 16, y * 16, 16));
    const r = Poly.unionAll(tiles);
    expect(r).toHaveLength(1);
    expect(Poly.count(r[0]!)).toBe(4);
    expect(totalArea(r)).toBe(96 * 64);
  });

  it('leaves a hole where tiles enclose empty space', () => {
    const tiles = [];
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++) if (x !== 1 || y !== 1) tiles.push(sq(x * 16, y * 16, 16));
    const r = Poly.unionAll(tiles);
    expect(r).toHaveLength(2);
    const areas = r.map((q) => Poly.signedArea(q)).sort((a, b) => b - a);
    expect(areas).toEqual([48 * 48, -16 * 16]); // outer positive, hole negative
    expect(inside(r, 24, 24)).toBe(false);
    expect(inside(r, 8, 8)).toBe(true);
  });

  it('ignores ring orientation in unionAll (flipped tiles)', () => {
    const a = Poly.rect(0, 0, 10, 10);
    const b = Poly.reverse(Poly.rect(5, 5, 10, 10));
    expect(totalArea(Poly.unionAll([a, b]))).toBeCloseTo(175, 9);
  });

  it('handles squares touching at one corner', () => {
    const r = Poly.unionAll([sq(0, 0, 10), sq(10, 10, 10)]);
    expect(totalArea(r)).toBeCloseTo(200, 9);
    expect(inside(r, 5, 5) && inside(r, 15, 15)).toBe(true);
    expect(inside(r, 15, 5) || inside(r, 5, 15)).toBe(false);
  });

  it('handles a hole that touches the outer boundary at a vertex', () => {
    // A diamond hole whose left corner sits on the outer square's left edge.
    const hole = [0, 10, 5, 5, 10, 10, 5, 15];
    const r = Poly.difference([sq(0, 0, 20)], [hole]);
    expect(totalArea(r)).toBeCloseTo(400 - 50, 9);
    // The hole stays its own ring, touching the outer one at (0, 10).
    expect(r.map((q) => Poly.signedArea(q)).sort((a, b) => b - a)).toEqual([400, -50]);
    expectRegion(
      r,
      (x, y) => truth('difference', [sq(0, 0, 20)], [hole], x, y, 'nonzero'),
      [sq(0, 0, 20), hole],
      7,
    );
  });

  it('simplifies a pentagram under each fill rule', () => {
    const star: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = (i * 4 * Math.PI) / 5;
      star.push(100 * Math.cos(t), 100 * Math.sin(t));
    }
    const nonzero = Poly.simplify([star]);
    const evenodd = Poly.simplify([star], { fillRule: 'evenodd' });
    expect(nonzero).toHaveLength(1);
    expect(Poly.count(nonzero[0]!)).toBe(10);
    expect(inside(nonzero, 0, 0)).toBe(true);
    expect(inside(evenodd, 0, 0)).toBe(false);
    expect(evenodd).toHaveLength(5); // the five points, touching at the inner pentagon's corners
    const geoArea = (rule: FillRule) =>
      Geo.pathArea(asGeoPath(Geo.simplify(pathFromRings([star], rule))));
    expect(Math.abs(totalArea(nonzero))).toBeCloseTo(Math.abs(geoArea('nonzero')), 2);
    expect(Math.abs(totalArea(evenodd))).toBeCloseTo(Math.abs(geoArea('evenodd')), 2);
  });

  it('returns nothing for empty input and for A − A', () => {
    expect(Poly.unionAll([])).toEqual([]);
    expect(Poly.difference([sq(0, 0, 10)], [sq(0, 0, 10)])).toEqual([]);
  });
});

describe('Poly booleans: differential against geo', () => {
  it.each(ops)('%s of random star polygons matches the inputs and geo', (op) => {
    const rnd = mulberry32(op.length * 1009);
    for (let k = 0; k < 25; k++) {
      const a = [randomStarPolygon(rnd, 5 + Math.floor(rnd() * 12), 0, 0, 20, 100)];
      const b = [
        randomStarPolygon(
          rnd,
          5 + Math.floor(rnd() * 12),
          rnd() * 80 - 40,
          rnd() * 80 - 40,
          20,
          100,
        ),
      ];
      const ours = Poly.boolean(a, b, op);
      expectRegion(ours, (x, y) => truth(op, a, b, x, y, 'nonzero'), [...a, ...b], k, 150);
      const theirs = asGeoPath(Geo.booleanPath(pathFromRings(a), pathFromRings(b), op));
      expect(totalArea(ours)).toBeCloseTo(Geo.pathArea(theirs), 1);
    }
  });

  it('simplifies random self-intersecting polygons like geo', () => {
    const rnd = mulberry32(42);
    for (let k = 0; k < 25; k++) {
      const n = 5 + Math.floor(rnd() * 10);
      const ring: number[] = [];
      for (let i = 0; i < n; i++) ring.push(rnd() * 200, rnd() * 200);
      for (const rule of ['nonzero', 'evenodd'] as const) {
        const ours = Poly.simplify([ring], { fillRule: rule });
        expectRegion(ours, (x, y) => fills(rule, Poly.windingNumber(ring, x, y)), [ring], k, 150);
        const theirs = asGeoPath(Geo.simplify(pathFromRings([ring], rule)));
        expect(totalArea(ours)).toBeCloseTo(Geo.pathArea(theirs), 1);
      }
    }
  });
});

describe('Poly booleans: tile maps', () => {
  /** A w x h map of 16 px tiles, each filled with probability `p`. */
  function tileMap(seed: number, w: number, h: number, p: number) {
    const rnd = mulberry32(seed);
    const filled: boolean[] = [];
    const tiles: Float32Array[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const f = rnd() < p;
        filled.push(f);
        if (f) tiles.push(Poly.rect(x * 16, y * 16, 16, 16));
      }
    }
    return { filled, tiles };
  }

  it('covers exactly the filled tiles, with exact areas', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { filled, tiles } = tileMap(seed, 24, 16, 0.55);
      const r = Poly.unionAll(tiles);
      expect(totalArea(r)).toBe(tiles.length * 256);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 24; x++) {
          expect(inside(r, x * 16 + 8, y * 16 + 8)).toBe(filled[y * 24 + x]);
        }
      }
      for (const ring of r) {
        // No vertex left in the middle of a straight run.
        const n = Poly.count(ring);
        for (let i = 0; i < n; i++) {
          const a = (i + n - 1) % n;
          const c = (i + 1) % n;
          expect(
            Poly.turn(
              ring[2 * a]!,
              ring[2 * a + 1]!,
              ring[2 * i]!,
              ring[2 * i + 1]!,
              ring[2 * c]!,
              ring[2 * c + 1]!,
            ),
          ).not.toBe(0);
        }
      }
    }
  });

  it('unions irregular polygon tiles, some flipped, like geo', () => {
    const rnd = mulberry32(99);
    const tiles: number[][] = [];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        if (rnd() < 0.3) continue;
        // A slope or a rock: a random polygon inside the 16 px cell.
        const t = randomStarPolygon(rnd, 4 + Math.floor(rnd() * 4), x * 16 + 8, y * 16 + 8, 6, 11);
        tiles.push(rnd() < 0.5 ? t : (Poly.reverse(t.slice()) as number[]));
      }
    }
    const ours = Poly.unionAll(tiles);
    const positive = tiles.map((t) => Poly.orient(t.slice(), 1));
    expectRegion(ours, (x, y) => positive.some((t) => Poly.containsPoint(t, x, y)), tiles, 3, 400);
    const theirs = asGeoPath(Geo.simplify(pathFromRings(positive)));
    expect(totalArea(ours)).toBeCloseTo(Geo.pathArea(theirs), 1);
  });

  it('unions a 128 x 128 tile map quickly', () => {
    const { tiles } = tileMap(7, 128, 128, 0.6);
    const t0 = performance.now();
    const r = Poly.unionAll(tiles);
    const ms = performance.now() - t0;
    expect(totalArea(r)).toBe(tiles.length * 256);
    // ~9,800 tiles, ~39,000 edges. Generous bound for slow CI machines.
    expect(ms).toBeLessThan(3000);
  });
});
