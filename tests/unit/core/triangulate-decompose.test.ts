import { describe, expect, it } from 'vitest';
import { AABB, Poly } from 'junxel';
import { unionRings } from '../../support/geo';
import { mulberry32, randomStarPolygon } from '../../support/random';

const ell = [0, 0, 30, 0, 30, 10, 10, 10, 10, 30, 0, 30];
// A comb: a 50 x 10 spine with three 10 x 20 teeth rising from it.
const comb = [
  0, 0, 50, 0, 50, 30, 40, 30, 40, 10, 30, 10, 30, 30, 20, 30, 20, 10, 10, 10, 10, 30, 0, 30,
];
// Two squares meeting only at the corner (10, 10), and a chain of three.
const pinched = [0, 0, 10, 0, 10, 10, 20, 10, 20, 20, 10, 20, 10, 10, 0, 10];
const pinchedChain = [
  0, 0, 10, 0, 10, 10, 20, 10, 20, 20, 30, 20, 30, 30, 20, 30, 20, 20, 10, 20, 10, 10, 0, 10,
];
// A rotated tile outline whose float32 straight edges are no longer quite straight. Bayazit
// cuts at one such vertex to a Steiner point that rounds onto the vertex itself.
const rotatedTiles = [
  989.5736694335938, -1982.8790283203125, 1000.2999877929688, -2000.699951171875,
  982.47906494140625, -2011.4263916015625, 993.2054443359375, -2029.247314453125, 1011.0263671875,
  -2018.5208740234375, 1021.752685546875, -2036.341796875, 1039.5736083984375, -2025.615478515625,
  1057.39453125, -2014.88916015625, 1075.2154541015625, -2004.1627197265625, 1093.036376953125,
  -1993.4364013671875, 1082.31005859375, -1975.615478515625, 1100.1309814453125, -1964.88916015625,
  1089.4046630859375, -1947.0682373046875, 1107.2255859375, -1936.3419189453125, 1096.4991455078125,
  -1918.52099609375, 1114.320068359375, -1907.7945556640625, 1103.59375, -1889.9736328125,
  1085.7728271484375, -1900.7000732421875, 1067.951904296875, -1911.4263916015625,
  1050.1309814453125, -1922.1527099609375, 1032.31005859375, -1932.8790283203125,
  1014.4891357421875, -1943.60546875, 1025.2154541015625, -1961.4263916015625, 1007.39459228515625,
  -1972.1527099609375,
];
// A square with a vertex in the middle of one edge, and a repeated vertex.
const collinear = [0, 0, 5, 0, 10, 0, 10, 10, 10, 10, 0, 10];

/** Every random sample point is inside `p` exactly when it is inside exactly one piece. */
function expectCoverage(p: ArrayLike<number>, pieces: ArrayLike<number>[], seed: number) {
  const rnd = mulberry32(seed);
  const box = Poly.bounds(new AABB(), p);
  for (let k = 0; k < 400; k++) {
    const x = box.minX + rnd() * (box.maxX - box.minX);
    const y = box.minY + rnd() * (box.maxY - box.minY);
    const hits = pieces.filter((q) => Poly.containsPoint(q, x, y)).length;
    expect(hits).toBe(Poly.containsPoint(p, x, y) ? 1 : 0);
  }
}

/**
 * Outlines of random blobs of 16 px tiles (a random walk on a grid), merged with geo's
 * union: the shape of real level terrain, full of collinear edges and right-angle reflex
 * vertices, sometimes pinched at a corner. Only blobs without holes are returned.
 */
function tileOutlines(seed: number, count: number): number[][] {
  const rnd = mulberry32(seed);
  const out: number[][] = [];
  while (out.length < count) {
    const cells = new Set<string>();
    let cx = 0;
    let cy = 0;
    const steps = 4 + Math.floor(rnd() * 40);
    for (let k = 0; k < steps; k++) {
      cells.add(`${cx},${cy}`);
      const d = Math.floor(rnd() * 4);
      cx += d === 0 ? 1 : d === 1 ? -1 : 0;
      cy += d === 2 ? 1 : d === 3 ? -1 : 0;
    }
    const squares = [...cells].map((c) => {
      const [x, y] = c.split(',').map(Number) as [number, number];
      return Array.from(Poly.rect(x * 16, y * 16, 16, 16));
    });
    const rings = unionRings(squares);
    if (rings.length === 1) out.push(rings[0]!);
  }
  return out;
}

function trianglesOf(p: ArrayLike<number>, idx: number[]): Float32Array[] {
  const tris: Float32Array[] = [];
  for (let k = 0; k < idx.length; k += 3) {
    tris.push(
      Poly.create([0, 1, 2].flatMap((j) => [p[2 * idx[k + j]!]!, p[2 * idx[k + j]! + 1]!])),
    );
  }
  return tris;
}

function reflexCount(p: ArrayLike<number>): number {
  const q = Poly.orient(Array.from(p), 1);
  const n = q.length >> 1;
  let r = 0;
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n;
    const c = (i + 1) % n;
    if (Poly.turn(q[2 * a]!, q[2 * a + 1]!, q[2 * i]!, q[2 * i + 1]!, q[2 * c]!, q[2 * c + 1]!) < 0)
      r++;
  }
  return r;
}

describe('Poly.triangulate', () => {
  const cases: [string, number[]][] = [
    ['square', Array.from(Poly.rect(0, 0, 10, 10))],
    ['L shape', ell],
    ['L shape, reversed', Poly.reverse([...ell])],
    ['comb', comb],
  ];
  for (const [name, p] of cases) {
    it(`covers the ${name} with n - 2 positive triangles`, () => {
      const idx = Poly.triangulate(p);
      const n = p.length / 2;
      expect(idx.length).toBe(3 * (n - 2));
      const tris = trianglesOf(p, idx);
      for (const t of tris) expect(Poly.orientation(t)).toBe(1);
      expect(tris.reduce((s, t) => s + Poly.area(t), 0)).toBeCloseTo(Poly.area(p), 6);
      expectCoverage(p, tris, n);
    });
  }

  it('handles collinear and repeated vertices', () => {
    const tris = trianglesOf(collinear, Poly.triangulate(collinear));
    expect(tris.reduce((s, t) => s + Poly.area(t), 0)).toBeCloseTo(100, 6);
    for (const t of tris) expect(Poly.area(t)).toBeGreaterThan(0);
  });

  it('returns nothing for fewer than three vertices, and reuses out', () => {
    expect(Poly.triangulate([0, 0, 1, 1])).toEqual([]);
    const out = [1, 2, 3, 4];
    expect(Poly.triangulate(Poly.rect(0, 0, 1, 1), out)).toBe(out);
    expect(out.length).toBe(6);
  });

  for (const [name, p] of [
    ['pinched squares', pinched],
    ['pinched chain', pinchedChain],
  ] as const) {
    it(`fills only the lobes of ${name}`, () => {
      for (const q of [p, Poly.reverse([...p])]) {
        const tris = trianglesOf(q, Poly.triangulate(q));
        expect(tris.reduce((s, t) => s + Poly.area(t), 0)).toBeCloseTo(Poly.area(q), 6);
        expectCoverage(q, tris, 3);
      }
    });
  }

  it('terminates on a self-intersecting polygon', () => {
    expect(Poly.triangulate([0, 0, 10, 10, 10, 0, 0, 10]).length % 3).toBe(0);
  });

  it('triangulates random star-shaped polygons', () => {
    const rnd = mulberry32(100);
    for (let i = 0; i < 100; i++) {
      const p = randomStarPolygon(rnd, 4 + Math.floor(rnd() * 40));
      if (i % 2) Poly.reverse(p);
      const idx = Poly.triangulate(p);
      expect(idx.length).toBe(3 * (p.length / 2 - 2));
      const tris = trianglesOf(p, idx);
      expect(tris.reduce((s, t) => s + Poly.area(t), 0)).toBeCloseTo(Poly.area(p), 3);
      expectCoverage(p, tris, i);
    }
  });
});

describe('tile terrain outlines', () => {
  const outlines = tileOutlines(300, 150);

  it('include pinched outlines, where tiles meet only at a corner', () => {
    // Such a ring touches itself at one vertex, so it is not strictly simple. Level
    // geometry is full of these; triangulate and decompose must handle them.
    expect(outlines.filter((p) => !Poly.isSimple(p)).length).toBeGreaterThan(0);
  });

  it('triangulate without gaps or overlaps', () => {
    outlines.forEach((p, i) => {
      const tris = trianglesOf(p, Poly.triangulate(p));
      for (const t of tris) expect(Poly.area(t)).toBeGreaterThan(0);
      expect(tris.reduce((s, t) => s + Poly.area(t), 0)).toBeCloseTo(Poly.area(p), 6);
      expectCoverage(p, tris, i);
    });
  });

  it('decompose into convex pieces without gaps or overlaps', () => {
    outlines.forEach((p, i) => {
      const pieces = Poly.decompose(p);
      for (const q of pieces) expect(Poly.isConvex(q)).toBe(true);
      expect(pieces.length).toBeLessThanOrEqual(reflexCount(p) + 1);
      expect(pieces.reduce((s, q) => s + Poly.area(q), 0)).toBeCloseTo(Poly.area(p), 6);
      expectCoverage(p, pieces, i);
    });
  });
});

describe('Poly.decompose', () => {
  it('returns a convex polygon as one piece', () => {
    const pieces = Poly.decompose(Poly.regular(8, 0, 0, 10));
    expect(pieces).toHaveLength(1);
  });

  it('splits an L shape into two convex pieces', () => {
    const pieces = Poly.decompose(ell);
    expect(pieces).toHaveLength(2);
    for (const q of pieces) expect(Poly.isConvex(q)).toBe(true);
    expectCoverage(ell, pieces, 1);
  });

  it('splits a comb into at most reflex + 1 pieces', () => {
    const pieces = Poly.decompose(comb);
    expect(pieces.length).toBeLessThanOrEqual(reflexCount(comb) + 1);
    for (const q of pieces) {
      expect(Poly.isConvex(q)).toBe(true);
      expect(Poly.orientation(q)).toBe(1);
    }
    expect(pieces.reduce((s, q) => s + Poly.area(q), 0)).toBeCloseTo(Poly.area(comb), 6);
    expectCoverage(comb, pieces, 2);
  });

  for (const [name, p] of [
    ['pinched squares', pinched],
    ['pinched chain', pinchedChain],
    ['rotated tile outline', rotatedTiles],
  ] as const) {
    it(`splits the ${name} into convex pieces without gaps or overlaps`, () => {
      for (const q of [p, Poly.reverse([...p])]) {
        const pieces = Poly.decompose(q);
        for (const r of pieces) expect(Poly.isConvex(r)).toBe(true);
        expect(pieces.reduce((s, r) => s + Poly.area(r), 0)).toBeCloseTo(Poly.area(q), 2);
        expectCoverage(q, pieces, 4);
      }
    });
  }

  it('drops collinear and repeated vertices', () => {
    const pieces = Poly.decompose(collinear);
    expect(pieces).toHaveLength(1);
    expect(Poly.count(pieces[0]!)).toBe(4);
  });

  it('decomposes random star-shaped polygons into convex pieces', () => {
    const rnd = mulberry32(200);
    for (let i = 0; i < 100; i++) {
      const p = randomStarPolygon(rnd, 4 + Math.floor(rnd() * 40));
      if (i % 2) Poly.reverse(p);
      const pieces = Poly.decompose(p);
      for (const q of pieces) {
        expect(Poly.isConvex(q)).toBe(true);
        expect(Poly.orientation(q)).toBe(1);
      }
      expect(pieces.length).toBeLessThanOrEqual(reflexCount(p) + 1);
      expect(pieces.reduce((s, q) => s + Poly.area(q), 0)).toBeCloseTo(Poly.area(p), 2);
      expectCoverage(p, pieces, i);
    }
  });
});
