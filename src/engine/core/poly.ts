/**
 * Polygons (docs/SPEC.md §3).
 *
 * A polygon is a flat list of vertex coordinates `[x0, y0, x1, y1, ...]`, stored for
 * runtime use as a `Float32Array`. The closing edge (last vertex → first) is implied.
 * Functions that only read accept any `ArrayLike<number>` (`PolyLike`), and compute in
 * float64.
 *
 * **Orientation.** The signed area is positive for a ring that runs counter-clockwise in a
 * y-up frame, which in junxel's y-down screen space looks *clockwise*. This is the same sign
 * convention as geo, so its results can be compared directly. `orientation()` returns +1
 * for such a ring, -1 for the opposite, 0 for a degenerate one.
 *
 * Triangulation and convex decomposition, which allocate and run at load time, are in
 * `triangulate.ts` and `decompose.ts`.
 */
import type { AABBLike } from './aabb';
import { AABB } from './aabb';
import type { Mat2DLike } from './mat2d';
import type { Vec2Like } from './vec2';

/** A polygon for runtime use: flat vertex coordinates. */
export type Poly = Float32Array;

/** Any flat vertex coordinate list. */
export type PolyLike = ArrayLike<number>;

/** A new polygon from flat coordinates, or from `{x, y}` points. */
export function create(coords: PolyLike | Iterable<Readonly<Vec2Like>>): Poly {
  if (isArrayLike(coords)) return Float32Array.from(coords);
  const out: number[] = [];
  for (const p of coords) out.push(p.x, p.y);
  return Float32Array.from(out);
}

/** An axis-aligned rectangle as a polygon (positive orientation). */
export function rect(x: number, y: number, w: number, h: number): Poly {
  return Float32Array.of(x, y, x + w, y, x + w, y + h, x, y + h);
}

/** A regular polygon with `n` vertices (positive orientation). */
export function regular(n: number, cx: number, cy: number, r: number, rot = 0): Poly {
  const out = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) {
    const t = rot + (2 * Math.PI * i) / n;
    out[2 * i] = cx + r * Math.cos(t);
    out[2 * i + 1] = cy + r * Math.sin(t);
  }
  return out;
}

/** Number of vertices. */
export function count(p: PolyLike): number {
  return p.length >> 1;
}

/**
 * Signed area (shoelace formula). Positive for the orientation described in the header.
 * Coordinates are taken relative to the first vertex, which keeps precision for polygons
 * far from the origin.
 */
export function signedArea(p: PolyLike): number {
  const n = p.length >> 1;
  if (n < 3) return 0;
  const ox = p[0]!;
  const oy = p[1]!;
  let sum = 0;
  let px = 0; // vertex 0, relative to itself
  let py = 0;
  for (let i = 1; i <= n; i++) {
    const k = i === n ? 0 : 2 * i;
    const x = p[k]! - ox;
    const y = p[k + 1]! - oy;
    sum += px * y - x * py;
    px = x;
    py = y;
  }
  return sum / 2;
}

/** Unsigned area. */
export function area(p: PolyLike): number {
  return Math.abs(signedArea(p));
}

/** +1, -1, or 0 for a degenerate (zero-area) polygon. See the header for the convention. */
export function orientation(p: PolyLike): 1 | -1 | 0 {
  const a = signedArea(p);
  return a > 0 ? 1 : a < 0 ? -1 : 0;
}

/** Reverse the vertex order in place, flipping the orientation. Returns `p`. */
export function reverse<T extends { [i: number]: number; length: number }>(p: T): T {
  const n = p.length >> 1;
  for (let i = 0, j = n - 1; i < j; i++, j--) {
    const x = p[2 * i]!;
    const y = p[2 * i + 1]!;
    p[2 * i] = p[2 * j]!;
    p[2 * i + 1] = p[2 * j + 1]!;
    p[2 * j] = x;
    p[2 * j + 1] = y;
  }
  return p;
}

/**
 * Reverse `p` in place if needed so its orientation is `sign`. Degenerate polygons are left
 * alone. Returns `p`.
 */
export function orient<T extends { [i: number]: number; length: number }>(p: T, sign: 1 | -1): T {
  const o = orientation(p);
  if (o !== 0 && o !== sign) reverse(p);
  return p;
}

/**
 * Area centroid into `out`. For a degenerate polygon (zero area) it is the mean of the
 * vertices instead.
 */
export function centroid<T extends Vec2Like>(out: T, p: PolyLike): T {
  const n = p.length >> 1;
  if (n === 0) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  const ox = p[0]!;
  const oy = p[1]!;
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  let px = 0;
  let py = 0;
  for (let i = 1; i <= n; i++) {
    const k = i === n ? 0 : 2 * i;
    const x = p[k]! - ox;
    const y = p[k + 1]! - oy;
    const cr = px * y - x * py;
    a2 += cr;
    cx += (px + x) * cr;
    cy += (py + y) * cr;
    px = x;
    py = y;
  }
  if (a2 !== 0) {
    out.x = ox + cx / (3 * a2);
    out.y = oy + cy / (3 * a2);
    return out;
  }
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += p[2 * i]!;
    sy += p[2 * i + 1]!;
  }
  out.x = sx / n;
  out.y = sy / n;
  return out;
}

/**
 * Winding number of the polygon around (x, y): positive inside a positively oriented ring.
 * Works for self-intersecting polygons. Points exactly on an edge get a deterministic but
 * unspecified answer.
 */
export function windingNumber(p: PolyLike, x: number, y: number): number {
  const n = p.length >> 1;
  let w = 0;
  let x0 = p[2 * n - 2]!;
  let y0 = p[2 * n - 1]!;
  for (let i = 0; i < n; i++) {
    const x1 = p[2 * i]!;
    const y1 = p[2 * i + 1]!;
    if (y0 <= y) {
      // Upward crossing with the point on the left of the edge.
      if (y1 > y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) > 0) w++;
    } else if (y1 <= y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) < 0) {
      w--; // downward crossing with the point on the right
    }
    x0 = x1;
    y0 = y1;
  }
  return w;
}

/** Point-in-polygon with the nonzero fill rule. */
export function containsPoint(p: PolyLike, x: number, y: number): boolean {
  return windingNumber(p, x, y) !== 0;
}

/** Bounding box into `out`. An empty polygon gives an empty box. */
export function bounds<T extends AABBLike>(out: T, p: PolyLike): T {
  AABB.setEmpty(out);
  for (let i = 0; i + 1 < p.length; i += 2) AABB.addPoint(out, p[i]!, p[i + 1]!);
  return out;
}

/** Apply `m` to every vertex of `p`, writing into `out` (which may be `p`). Returns `out`. */
export function transform<T extends { [i: number]: number; length: number }>(
  out: T,
  p: PolyLike,
  m: Readonly<Mat2DLike>,
): T {
  for (let i = 0; i + 1 < p.length; i += 2) {
    const x = p[i]!;
    const y = p[i + 1]!;
    out[i] = m.a * x + m.c * y + m.e;
    out[i + 1] = m.b * x + m.d * y + m.f;
  }
  return out;
}

/**
 * True for a convex polygon of either orientation: every turn goes the same way and the
 * boundary goes around once. Collinear and repeated vertices are allowed; a polygon with
 * zero area is not convex.
 */
export function isConvex(p: PolyLike): boolean {
  const n = p.length >> 1;
  if (n < 3) return false;
  const edge = (i: number): [number, number] => {
    const j = (i + 1) % n;
    return [p[2 * j]! - p[2 * i]!, p[2 * j + 1]! - p[2 * i + 1]!];
  };
  // Turns are measured between consecutive edges of nonzero length, starting from the last.
  let ux = 0;
  let uy = 0;
  for (let i = n - 1; i >= 0 && ux === 0 && uy === 0; i--) [ux, uy] = edge(i);
  if (ux === 0 && uy === 0) return false;
  let sign = 0;
  let turning = 0;
  for (let i = 0; i < n; i++) {
    const [vx, vy] = edge(i);
    if (vx === 0 && vy === 0) continue;
    const cr = ux * vy - uy * vx;
    const dot = ux * vx + uy * vy;
    if (cr !== 0) {
      const s = cr > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    } else if (dot < 0) {
      return false; // the boundary doubles back on itself
    }
    turning += Math.atan2(cr, dot);
    ux = vx;
    uy = vy;
  }
  // A star polygon also turns one way only, but goes around more than once.
  return sign !== 0 && Math.abs(Math.abs(turning) - 2 * Math.PI) < 1e-6;
}

/**
 * True when no two edges cross or touch, except neighbouring edges at their shared vertex.
 * O(n²); meant for validating data at load time and in tests.
 */
export function isSimple(p: PolyLike): boolean {
  const n = p.length >> 1;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const i1 = (i + 1) % n;
    for (let j = i + 1; j < n; j++) {
      const j1 = (j + 1) % n;
      const ax = p[2 * i]!;
      const ay = p[2 * i + 1]!;
      const bx = p[2 * i1]!;
      const by = p[2 * i1 + 1]!;
      const cx = p[2 * j]!;
      const cy = p[2 * j + 1]!;
      const dx = p[2 * j1]!;
      const dy = p[2 * j1 + 1]!;
      if (j === i1 || i === j1) {
        // Neighbours share one vertex; they must not fold back over each other.
        const sx = j === i1 ? ax : cx; // the vertex not shared, of the first edge
        const sy = j === i1 ? ay : cy;
        const ex = j === i1 ? dx : bx; // the vertex not shared, of the second edge
        const ey = j === i1 ? dy : by;
        const mx = j === i1 ? bx : ax; // the shared vertex
        const my = j === i1 ? by : ay;
        const ux = sx - mx;
        const uy = sy - my;
        const vx = ex - mx;
        const vy = ey - my;
        if (ux * vy - uy * vx === 0 && ux * vx + uy * vy > 0) return false;
        continue;
      }
      if (segmentsTouch(ax, ay, bx, by, cx, cy, dx, dy)) return false;
    }
  }
  return true;
}

// --- Shared helpers (also used by triangulate.ts and decompose.ts) ------------------------

/** (b - a) × (c - a): positive when a → b → c turns the positive way. */
export function turn(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** True when the closed segments ab and cd share at least one point. */
export function segmentsTouch(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const d1 = turn(cx, cy, dx, dy, ax, ay);
  const d2 = turn(cx, cy, dx, dy, bx, by);
  const d3 = turn(ax, ay, bx, by, cx, cy);
  const d4 = turn(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return (
    (d1 === 0 && onSegment(cx, cy, dx, dy, ax, ay)) ||
    (d2 === 0 && onSegment(cx, cy, dx, dy, bx, by)) ||
    (d3 === 0 && onSegment(ax, ay, bx, by, cx, cy)) ||
    (d4 === 0 && onSegment(ax, ay, bx, by, dx, dy))
  );
}

/**
 * Split a ring of vertex indices into p at the vertices it revisits, where it touches
 * itself (tiles meeting only at a corner). Ear clipping and Bayazit both take the two
 * copies of such a vertex for neighbours of everything around them, and fill the gap
 * between the lobes; each lobe on its own is simple. A split is made only when both sides
 * keep the ring's orientation; loops with no area (spikes, repeated vertices) are dropped.
 */
export function pinchLoops(p: PolyLike, ring: number[], out: number[][] = []): number[][] {
  const sign = Math.sign(loopArea(p, ring));
  const seen = new Map<string, number>();
  for (let j = 0; j < ring.length; j++) {
    const key = `${p[2 * ring[j]!]},${p[2 * ring[j]! + 1]}`;
    const i = seen.get(key);
    seen.set(key, j);
    if (i === undefined) continue;
    const inner = ring.slice(i, j);
    const outer = ring.slice(0, i).concat(ring.slice(j));
    const si = Math.sign(loopArea(p, inner));
    const so = Math.sign(loopArea(p, outer));
    if (si === 0 && so === sign) return pinchLoops(p, outer, out);
    if (si === sign && so === 0) return pinchLoops(p, inner, out);
    if (si === sign && so === sign) {
      pinchLoops(p, inner, out);
      return pinchLoops(p, outer, out);
    }
  }
  out.push(ring);
  return out;
}

/** Signed area of the ring through vertices `ring` of p (same sign as `signedArea`). */
function loopArea(p: PolyLike, ring: number[]): number {
  const n = ring.length;
  if (n < 3) return 0;
  const ox = p[2 * ring[0]!]!;
  const oy = p[2 * ring[0]! + 1]!;
  let sum = 0;
  for (let k = 1; k + 1 < n; k++) {
    const b = ring[k]!;
    const c = ring[k + 1]!;
    sum += turn(ox, oy, p[2 * b]!, p[2 * b + 1]!, p[2 * c]!, p[2 * c + 1]!);
  }
  return sum / 2;
}

/** For p collinear with ab: is p within the segment's box? */
function onSegment(ax: number, ay: number, bx: number, by: number, px: number, py: number) {
  return (
    Math.min(ax, bx) <= px &&
    px <= Math.max(ax, bx) &&
    Math.min(ay, by) <= py &&
    py <= Math.max(ay, by)
  );
}

function isArrayLike(v: unknown): v is PolyLike {
  return (
    ArrayBuffer.isView(v) || (Array.isArray(v) && (v.length === 0 || typeof v[0] === 'number'))
  );
}
