/**
 * Polygon boolean operations: union, intersection, difference, xor and self-union
 * (`simplify`), with holes (docs/SPEC.md §3, §12).
 *
 * Ported from geo: src/core/boolean.js @ 0c04dff (https://github.com/un1tz3r0/geo)
 * Changes:
 * - Straight edges only (polygons), computed in float64; results are `Float32Array` rings.
 * - One engine for every operation. geo classifies each cut piece against the *other*
 *   operand with a keep/drop/reverse table; here every piece is sampled on both sides
 *   against a region predicate (`inA || inB`, `inA && !inB`, ...). That is geo's
 *   `simplify` rule ("keep pieces where filledness flips") generalised to two operands.
 *   It gives the same regions, and self-intersecting inputs need no separate pass.
 * - Crossing edges are found with a uniform grid instead of testing every pair, and
 *   winding queries use an edge index banded by y. Both keep tile maps with tens of
 *   thousands of edges fast enough for load time.
 * - Cut points are snapped: points closer than a small tolerance become one vertex, and
 *   a crossing point is computed once and shared by both edges. Loops therefore close by
 *   vertex identity, not by distance tests.
 * - Collinear vertices are merged in the output (geo's `cleanPath` does this as a separate
 *   step). This removes the seams between tiles (docs/SPEC.md §12, step 4).
 *
 * **Output.** Closed rings with filled space on the left: outer boundaries have positive
 * signed area and holes negative (the `Poly` sign convention, same as geo). Read the result
 * with the nonzero rule, for example `Poly.windingNumber` summed over the rings. Where two
 * boundaries touch at a single vertex, they come out as separate rings that share that
 * vertex.
 *
 * Everything here allocates; it is meant for load time and tools, not per-tick code.
 */
import type { Poly, PolyLike } from './poly';

/** How a set of rings fills space. */
export type FillRule = 'nonzero' | 'evenodd';

/** A two-operand boolean operation. `difference` is A − B. */
export type BooleanOp = 'union' | 'intersect' | 'difference' | 'xor';

export interface BooleanOptions {
  /** Fill rule used to read the input rings. Default `'nonzero'`. */
  fillRule?: FillRule;
  /** Merge vertices where the boundary continues straight on. Default `true`. */
  mergeCollinear?: boolean;
}

/**
 * Union of rings: the space covered by at least one ring. Each ring counts by its own
 * interior, whatever its orientation (flipped tiles are fine). Each ring should be simple;
 * pass a self-intersecting ring through `simplify` first.
 */
export function unionAll(rings: Iterable<PolyLike>, opts: BooleanOptions = {}): Poly[] {
  const oriented: Float64Array[] = [];
  for (const r of rings) {
    const copy = Float64Array.from(r);
    if (ringSignedArea(copy) < 0) reverseRing(copy);
    oriented.push(copy);
  }
  // With every ring positive, the winding number counts covering rings: nonzero = covered.
  return run([oriented], (w) => w[0]! !== 0, opts.mergeCollinear ?? true);
}

/**
 * Self-union: rewrite rings, possibly self-intersecting or overlapping, as clean rings
 * bounding the same filled region under `opts.fillRule` (default nonzero).
 */
export function simplify(rings: Iterable<PolyLike>, opts: BooleanOptions = {}): Poly[] {
  const fill = filler(opts.fillRule);
  return run([toEdgesInput(rings)], (w) => fill(w[0]!), opts.mergeCollinear ?? true);
}

/**
 * Boolean operation on two regions, each given as a set of rings read under
 * `opts.fillRule` (default nonzero; holes are rings of opposite orientation).
 */
export function boolean(
  a: Iterable<PolyLike>,
  b: Iterable<PolyLike>,
  op: BooleanOp,
  opts: BooleanOptions = {},
): Poly[] {
  const fill = filler(opts.fillRule);
  let inside: (w: Int32Array) => boolean;
  switch (op) {
    case 'union':
      inside = (w) => fill(w[0]!) || fill(w[1]!);
      break;
    case 'intersect':
      inside = (w) => fill(w[0]!) && fill(w[1]!);
      break;
    case 'difference':
      inside = (w) => fill(w[0]!) && !fill(w[1]!);
      break;
    case 'xor':
      inside = (w) => fill(w[0]!) !== fill(w[1]!);
      break;
    default:
      throw new TypeError(`Poly.boolean: unknown op '${String(op)}'`);
  }
  return run([toEdgesInput(a), toEdgesInput(b)], inside, opts.mergeCollinear ?? true);
}

/** A ∪ B. */
export const union = (a: Iterable<PolyLike>, b: Iterable<PolyLike>, opts?: BooleanOptions) =>
  boolean(a, b, 'union', opts);
/** A ∩ B. */
export const intersect = (a: Iterable<PolyLike>, b: Iterable<PolyLike>, opts?: BooleanOptions) =>
  boolean(a, b, 'intersect', opts);
/** A − B. */
export const difference = (a: Iterable<PolyLike>, b: Iterable<PolyLike>, opts?: BooleanOptions) =>
  boolean(a, b, 'difference', opts);
/** (A − B) ∪ (B − A). */
export const xor = (a: Iterable<PolyLike>, b: Iterable<PolyLike>, opts?: BooleanOptions) =>
  boolean(a, b, 'xor', opts);

// ---------------------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------------------

function filler(rule: FillRule = 'nonzero'): (w: number) => boolean {
  if (rule === 'nonzero') return (w) => w !== 0;
  if (rule === 'evenodd') return (w) => (w & 1) !== 0;
  throw new TypeError(`Poly boolean: unknown fill rule '${String(rule)}'`);
}

function toEdgesInput(rings: Iterable<PolyLike>): Float64Array[] {
  const out: Float64Array[] = [];
  for (const r of rings) out.push(Float64Array.from(r));
  return out;
}

/** All input edges in struct-of-arrays form. */
interface Edges {
  n: number;
  x0: Float64Array;
  y0: Float64Array;
  x1: Float64Array;
  y1: Float64Array;
  /** Which operand (0 or 1) the edge belongs to. */
  src: Uint8Array;
}

function collectEdges(operands: Float64Array[][]): Edges {
  let n = 0;
  for (const rings of operands) for (const r of rings) n += r.length >> 1;
  const e: Edges = {
    n: 0,
    x0: new Float64Array(n),
    y0: new Float64Array(n),
    x1: new Float64Array(n),
    y1: new Float64Array(n),
    src: new Uint8Array(n),
  };
  operands.forEach((rings, s) => {
    for (const r of rings) {
      const m = r.length >> 1;
      if (m < 2) continue;
      for (let i = 0; i < m; i++) {
        const j = i + 1 === m ? 0 : i + 1;
        const ax = r[2 * i]!;
        const ay = r[2 * i + 1]!;
        const bx = r[2 * j]!;
        const by = r[2 * j + 1]!;
        if (ax === bx && ay === by) continue; // zero-length edge
        const k = e.n++;
        e.x0[k] = ax;
        e.y0[k] = ay;
        e.x1[k] = bx;
        e.y1[k] = by;
        e.src[k] = s;
      }
    }
  });
  return e;
}

/**
 * Winding numbers of one operand's edges, indexed in horizontal bands so a query only
 * visits the edges that span its y. Same crossing rule as `Poly.windingNumber`.
 */
class WindingIndex {
  private readonly minY: number;
  private readonly bandH: number;
  private readonly bands: number;
  private readonly start: Int32Array;
  private readonly items: Int32Array;

  constructor(
    private readonly e: Edges,
    src: number,
  ) {
    let minY = Infinity;
    let maxY = -Infinity;
    let m = 0;
    for (let i = 0; i < e.n; i++) {
      if (e.src[i] !== src || e.y0[i] === e.y1[i]) continue; // horizontal edges never count
      minY = Math.min(minY, e.y0[i]!, e.y1[i]!);
      maxY = Math.max(maxY, e.y0[i]!, e.y1[i]!);
      m++;
    }
    this.bands = m === 0 ? 1 : Math.max(1, Math.min(4096, Math.ceil(m / 4)));
    this.minY = m === 0 ? 0 : minY;
    this.bandH = m === 0 || maxY === minY ? 1 : (maxY - minY) / this.bands;
    const count = new Int32Array(this.bands + 1);
    const lo = (i: number) => this.band(Math.min(e.y0[i]!, e.y1[i]!));
    const hi = (i: number) => this.band(Math.max(e.y0[i]!, e.y1[i]!));
    for (let i = 0; i < e.n; i++) {
      if (e.src[i] !== src || e.y0[i] === e.y1[i]) continue;
      for (let b = lo(i), h = hi(i); b <= h; b++) count[b + 1]!++;
    }
    for (let b = 0; b < this.bands; b++) count[b + 1]! += count[b]!;
    this.start = count;
    this.items = new Int32Array(count[this.bands]!);
    const fill = count.slice(0, this.bands);
    for (let i = 0; i < e.n; i++) {
      if (e.src[i] !== src || e.y0[i] === e.y1[i]) continue;
      for (let b = lo(i), h = hi(i); b <= h; b++) this.items[fill[b]!++] = i;
    }
  }

  private band(y: number): number {
    const b = Math.floor((y - this.minY) / this.bandH);
    return b < 0 ? 0 : b >= this.bands ? this.bands - 1 : b;
  }

  winding(x: number, y: number): number {
    const { e, items } = this;
    const b = this.band(y);
    let w = 0;
    for (let k = this.start[b]!, end = this.start[b + 1]!; k < end; k++) {
      const i = items[k]!;
      const x0 = e.x0[i]!;
      const y0 = e.y0[i]!;
      const x1 = e.x1[i]!;
      const y1 = e.y1[i]!;
      if (y0 <= y) {
        if (y1 > y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) > 0) w++;
      } else if (y1 <= y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) < 0) {
        w--;
      }
    }
    return w;
  }
}

/**
 * Vertices merged by distance: a point within `tol` of an existing vertex reuses it.
 * Lookups check the neighbouring grid cells, so two close points never miss each other
 * across a cell border.
 */
class VertexSet {
  readonly xs: number[] = [];
  readonly ys: number[] = [];
  private readonly cells = new Map<string, number[]>();

  constructor(private readonly tol: number) {}

  id(x: number, y: number): number {
    const t = this.tol;
    const cx = Math.floor(x / t);
    const cy = Math.floor(y / t);
    const t2 = t * t;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.cells.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (const v of list) {
          const ex = this.xs[v]! - x;
          const ey = this.ys[v]! - y;
          if (ex * ex + ey * ey <= t2) return v;
        }
      }
    }
    const v = this.xs.length;
    this.xs.push(x);
    this.ys.push(y);
    const key = `${cx},${cy}`;
    const list = this.cells.get(key);
    if (list) list.push(v);
    else this.cells.set(key, [v]);
    return v;
  }
}

/** Split points per edge, as flat triples `[t, x, y, ...]`. */
type Splits = (number[] | undefined)[];

function addSplit(splits: Splits, i: number, t: number, x: number, y: number): void {
  const s = splits[i];
  if (s) s.push(t, x, y);
  else splits[i] = [t, x, y];
}

/**
 * Find every place where two edges meet and record the split points on both. A crossing
 * point is computed once and stored on both edges, and points within `tol` of an edge end
 * snap to that end, so the pieces share exact coordinates.
 */
function findSplits(e: Edges, tol: number): Splits {
  const splits: Splits = new Array(e.n);
  if (e.n < 2) return splits;

  // Uniform grid over the edges' bounding boxes. The cell is about twice the mean edge
  // length, capped so the grid stays under ~1M cells.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let lenSum = 0;
  for (let i = 0; i < e.n; i++) {
    minX = Math.min(minX, e.x0[i]!, e.x1[i]!);
    minY = Math.min(minY, e.y0[i]!, e.y1[i]!);
    maxX = Math.max(maxX, e.x0[i]!, e.x1[i]!);
    maxY = Math.max(maxY, e.y0[i]!, e.y1[i]!);
    lenSum += Math.hypot(e.x1[i]! - e.x0[i]!, e.y1[i]! - e.y0[i]!);
  }
  minX -= tol;
  minY -= tol;
  maxX += tol;
  maxY += tol;
  let cell = Math.max((2 * lenSum) / e.n, tol * 16);
  cell = Math.max(cell, (maxX - minX) / 1024, (maxY - minY) / 1024);
  const gw = Math.floor((maxX - minX) / cell) + 1;
  const grid = new Map<number, number[]>();
  const bx0 = new Float64Array(e.n);
  const by0 = new Float64Array(e.n);
  const bx1 = new Float64Array(e.n);
  const by1 = new Float64Array(e.n);
  for (let i = 0; i < e.n; i++) {
    bx0[i] = Math.min(e.x0[i]!, e.x1[i]!) - tol;
    by0[i] = Math.min(e.y0[i]!, e.y1[i]!) - tol;
    bx1[i] = Math.max(e.x0[i]!, e.x1[i]!) + tol;
    by1[i] = Math.max(e.y0[i]!, e.y1[i]!) + tol;
    const cx0 = Math.floor((bx0[i]! - minX) / cell);
    const cy0 = Math.floor((by0[i]! - minY) / cell);
    const cx1 = Math.floor((bx1[i]! - minX) / cell);
    const cy1 = Math.floor((by1[i]! - minY) / cell);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = cy * gw + cx;
        const list = grid.get(key);
        if (list) list.push(i);
        else grid.set(key, [i]);
      }
    }
  }

  for (const [key, list] of grid) {
    const cx = key % gw;
    const cy = (key - cx) / gw;
    for (let p = 0; p < list.length; p++) {
      const i = list[p]!;
      for (let q = p + 1; q < list.length; q++) {
        const j = list[q]!;
        if (bx0[i]! > bx1[j]! || bx0[j]! > bx1[i]! || by0[i]! > by1[j]! || by0[j]! > by1[i]!) {
          continue;
        }
        // Test each pair once: in the cell holding the corner of the boxes' overlap.
        const ox = Math.floor((Math.max(bx0[i]!, bx0[j]!) - minX) / cell);
        const oy = Math.floor((Math.max(by0[i]!, by0[j]!) - minY) / cell);
        if (ox !== cx || oy !== cy) continue;
        intersectEdges(e, i, j, tol, splits);
      }
    }
  }
  return splits;
}

function intersectEdges(e: Edges, i: number, j: number, tol: number, splits: Splits): void {
  const px = e.x0[i]!;
  const py = e.y0[i]!;
  const rx = e.x1[i]! - px;
  const ry = e.y1[i]! - py;
  const qx = e.x0[j]!;
  const qy = e.y0[j]!;
  const sx = e.x1[j]! - qx;
  const sy = e.y1[j]! - qy;
  const rl = Math.hypot(rx, ry);
  const sl = Math.hypot(sx, sy);
  const denom = rx * sy - ry * sx;
  const wx = qx - px;
  const wy = qy - py;

  if (Math.abs(denom) > 1e-12 * rl * sl) {
    const t = (wx * sy - wy * sx) / denom;
    const u = (wx * ry - wy * rx) / denom;
    const te = tol / rl;
    const ue = tol / sl;
    if (t < -te || t > 1 + te || u < -ue || u > 1 + ue) return;
    // Snap to an edge end when the crossing is within tol of it.
    let x: number;
    let y: number;
    const tEnd = t <= te ? 0 : t >= 1 - te ? 1 : -1;
    const uEnd = u <= ue ? 0 : u >= 1 - ue ? 1 : -1;
    if (tEnd >= 0) {
      x = tEnd === 0 ? px : e.x1[i]!;
      y = tEnd === 0 ? py : e.y1[i]!;
    } else if (uEnd >= 0) {
      x = uEnd === 0 ? qx : e.x1[j]!;
      y = uEnd === 0 ? qy : e.y1[j]!;
    } else {
      x = px + t * rx;
      y = py + t * ry;
    }
    if (tEnd < 0) addSplit(splits, i, t, x, y);
    if (uEnd < 0) addSplit(splits, j, u, x, y);
    return;
  }

  // Parallel. Only collinear overlaps matter: split each edge at the other's ends.
  if (Math.abs(wx * ry - wy * rx) > tol * rl) return;
  const rr = rl * rl;
  const ss = sl * sl;
  const te = tol / rl;
  const ue = tol / sl;
  const splitAt = (
    edge: number,
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    dd: number,
    eps: number,
    x: number,
    y: number,
  ) => {
    const t = ((x - ox) * dx + (y - oy) * dy) / dd;
    if (t > eps && t < 1 - eps) addSplit(splits, edge, t, x, y);
  };
  splitAt(i, px, py, rx, ry, rr, te, qx, qy);
  splitAt(i, px, py, rx, ry, rr, te, e.x1[j]!, e.y1[j]!);
  splitAt(j, qx, qy, sx, sy, ss, ue, px, py);
  splitAt(j, qx, qy, sx, sy, ss, ue, e.x1[i]!, e.y1[i]!);
}

function run(
  operands: Float64Array[][],
  inside: (w: Int32Array) => boolean,
  mergeCollinear: boolean,
): Poly[] {
  const e = collectEdges(operands);
  if (e.n === 0) return [];

  // Tolerances scale with the input's extent: 1e-10 of it for snapping (1e-5 px across a
  // 100,000 px level), but never below 1e-9.
  let extent = 0;
  for (let i = 0; i < e.n; i++) {
    extent = Math.max(extent, Math.abs(e.x0[i]!), Math.abs(e.y0[i]!));
  }
  const tol = Math.max(extent * 1e-10, 1e-9);

  const splits = findSplits(e, tol);
  const verts = new VertexSet(tol);

  // Cut every edge into pieces between consecutive split points; drop duplicates of
  // pieces that lie on top of each other (shared tile edges), keeping one.
  const pieceU: number[] = [];
  const pieceV: number[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < e.n; i++) {
    let prev = verts.id(e.x0[i]!, e.y0[i]!);
    const s = splits[i];
    if (s) {
      const order: number[] = [];
      for (let k = 0; k < s.length; k += 3) order.push(k);
      order.sort((a, b) => s[a]! - s[b]!);
      for (const k of order) prev = addPiece(prev, verts.id(s[k + 1]!, s[k + 2]!));
    }
    addPiece(prev, verts.id(e.x1[i]!, e.y1[i]!));
  }
  function addPiece(u: number, v: number): number {
    if (u === v) return v;
    const key = u < v ? `${u},${v}` : `${v},${u}`;
    if (!seen.has(key)) {
      seen.add(key);
      pieceU.push(u);
      pieceV.push(v);
    }
    return v;
  }

  // Keep the pieces where filledness differs across the boundary, oriented with the
  // filled side on the left.
  const index = operands.map((_, s) => new WindingIndex(e, s));
  const w = new Int32Array(operands.length);
  const filledAt = (x: number, y: number) => {
    for (let s = 0; s < index.length; s++) w[s] = index[s]!.winding(x, y);
    return inside(w);
  };
  const xs = verts.xs;
  const ys = verts.ys;
  const from: number[] = [];
  const to: number[] = [];
  for (let k = 0; k < pieceU.length; k++) {
    const u = pieceU[k]!;
    const v = pieceV[k]!;
    const dx = xs[v]! - xs[u]!;
    const dy = ys[v]! - ys[u]!;
    const len = Math.hypot(dx, dy);
    const mx = (xs[u]! + xs[v]!) / 2;
    const my = (ys[u]! + ys[v]!) / 2;
    // Sample just off the midpoint: well clear of the snapping tolerance, small against
    // the piece and against any detail of the level.
    const h = Math.max(Math.min(len * 1e-3, 1e-3), 8 * tol) / len;
    const left = filledAt(mx - dy * h, my + dx * h);
    const right = filledAt(mx + dy * h, my - dx * h);
    if (left === right) continue;
    from.push(left ? u : v);
    to.push(left ? v : u);
  }

  return mergeRings(chain(from, to, xs, ys), xs, ys, mergeCollinear);
}

/**
 * Link directed pieces into closed loops of vertex ids. Where several pieces leave the
 * same vertex, take the sharpest left turn (geo's rule), which keeps runs deterministic.
 * Loops that pass through a vertex twice (a hole touching its outer boundary at one
 * point, two lobes meeting at a point) are then split there, so every output ring visits
 * each vertex once. That keeps holes as their own rings, which the level compiler needs.
 */
function chain(from: number[], to: number[], xs: number[], ys: number[]): number[][] {
  const out = new Map<number, number[]>();
  for (let k = 0; k < from.length; k++) {
    const list = out.get(from[k]!);
    if (list) list.push(k);
    else out.set(from[k]!, [k]);
  }
  const used = new Uint8Array(from.length);
  const loops: number[][] = [];
  for (let k0 = 0; k0 < from.length; k0++) {
    if (used[k0]) continue;
    used[k0] = 1;
    const start = from[k0]!;
    const loop = [start];
    let k = k0;
    for (let guard = 0; guard <= from.length; guard++) {
      const v = to[k]!;
      if (v === start) break;
      loop.push(v);
      const list = out.get(v);
      if (!list) break;
      const inx = xs[v]! - xs[from[k]!]!;
      const iny = ys[v]! - ys[from[k]!]!;
      let best = -1;
      let bestTurn = -Infinity;
      for (const c of list) {
        if (used[c]) continue;
        const ox = xs[to[c]!]! - xs[v]!;
        const oy = ys[to[c]!]! - ys[v]!;
        const turn = Math.atan2(inx * oy - iny * ox, inx * ox + iny * oy);
        if (turn > bestTurn) {
          bestTurn = turn;
          best = c;
        }
      }
      if (best < 0) break;
      used[best] = 1;
      k = best;
    }
    if (to[k] === start) splitAtRepeats(loop, loops);
  }
  return loops;
}

/**
 * Split a closed loop wherever it revisits a vertex, pushing each simple loop to `out`.
 * Uses a stack: when a vertex comes round again, everything since its first visit is one
 * closed loop. Loops of fewer than 3 vertices (spikes) enclose nothing and are dropped.
 */
function splitAtRepeats(loop: number[], out: number[][]): void {
  const stack: number[] = [];
  const at = new Map<number, number>();
  const pop = (from: number) => {
    const sub = stack.splice(from);
    for (const v of sub) at.delete(v);
    if (sub.length >= 3) out.push(sub);
  };
  for (const v of loop) {
    const k = at.get(v);
    if (k !== undefined) pop(k);
    at.set(v, stack.length);
    stack.push(v);
  }
  pop(0);
}

/** Turn vertex-id loops into rings, merging collinear vertices if asked. */
function mergeRings(loops: number[][], xs: number[], ys: number[], merge: boolean): Poly[] {
  const rings: Poly[] = [];
  for (let loop of loops) {
    if (merge) loop = dropCollinear(loop, xs, ys);
    if (loop.length < 3) continue;
    const ring = new Float32Array(loop.length * 2);
    loop.forEach((v, i) => {
      ring[2 * i] = xs[v]!;
      ring[2 * i + 1] = ys[v]!;
    });
    rings.push(ring);
  }
  return rings;
}

function dropCollinear(loop: number[], xs: number[], ys: number[]): number[] {
  let cur = loop;
  for (;;) {
    const n = cur.length;
    if (n < 3) return cur;
    const next: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = cur[(i + n - 1) % n]!;
      const b = cur[i]!;
      const c = cur[(i + 1) % n]!;
      const abx = xs[b]! - xs[a]!;
      const aby = ys[b]! - ys[a]!;
      const bcx = xs[c]! - xs[b]!;
      const bcy = ys[c]! - ys[b]!;
      const cross = abx * bcy - aby * bcx;
      const dot = abx * bcx + aby * bcy;
      // Straight on: no turn, and not doubling back.
      if (Math.abs(cross) <= 1e-12 * Math.hypot(abx, aby) * Math.hypot(bcx, bcy) && dot > 0) {
        continue;
      }
      next.push(b);
    }
    if (next.length === n) return cur;
    cur = next;
  }
}

function ringSignedArea(r: Float64Array): number {
  const n = r.length >> 1;
  let s = 0;
  for (let i = 0, j = n - 1; i < n; j = i++)
    s += r[2 * j]! * r[2 * i + 1]! - r[2 * i]! * r[2 * j + 1]!;
  return s / 2;
}

function reverseRing(r: Float64Array): void {
  const n = r.length >> 1;
  for (let i = 0, j = n - 1; i < j; i++, j--) {
    const x = r[2 * i]!;
    const y = r[2 * i + 1]!;
    r[2 * i] = r[2 * j]!;
    r[2 * i + 1] = r[2 * j + 1]!;
    r[2 * j] = x;
    r[2 * j + 1] = y;
  }
}
