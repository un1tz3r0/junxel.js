/**
 * Convex decomposition of a simple polygon, after Mark Bayazit's algorithm
 * (docs/SPEC.md §3).
 *
 * Physics and collision want convex shapes; level geometry and debris are often concave.
 * The algorithm removes reflex vertices one at a time: from each reflex vertex it cuts to
 * the closest vertex it can see within the vertex's "reflex wedge" (the range where the cut
 * removes the reflex angle on both sides), or, when no vertex lies in that range, to a new
 * Steiner point in the middle of the edge(s) that the two extended neighbouring edges hit.
 * It recurses into both halves, the smaller one first. The result is usually close to the
 * minimum number of pieces, without the cost of an optimal decomposition.
 *
 * It allocates and is meant for load time.
 */
import { type Poly, type PolyLike, isConvex, pinchLoops, signedArea, turn } from './poly';
import { triangulate } from './triangulate';

/** Recursion limit; past it, a piece is triangulated instead (guards against bad input). */
const MAX_DEPTH = 64;

/**
 * Split a simple polygon (no holes, no crossing edges) of either orientation into convex
 * pieces. A ring that touches itself at a vertex (tiles meeting at a corner) is fine.
 * Each piece has positive orientation (see poly.ts). Collinear and repeated vertices are
 * removed first. A polygon that is already convex comes back as one piece.
 */
export function decompose(p: PolyLike): Poly[] {
  const out: Poly[] = [];
  const n = p.length >> 1;
  if (n < 3) return out;
  const flip = signedArea(p) < 0;
  const ring = Array.from({ length: n }, (_, k) => (flip ? n - 1 - k : k));
  for (const loop of pinchLoops(p, ring)) {
    const pts = cleanRing(loop.flatMap((i) => [p[2 * i]!, p[2 * i + 1]!]));
    if (pts.length >= 6) split(pts, out, 0);
  }
  return out;
}

/** `pts` with repeated and collinear vertices removed, in place. */
function cleanRing(pts: number[]): number[] {
  // Remove repeats and collinear vertices until none are left.
  let changed = true;
  while (changed && pts.length >= 6) {
    changed = false;
    const m = pts.length >> 1;
    for (let i = 0; i < m && pts.length >= 6; i++) {
      const cnt = pts.length >> 1;
      const a = (i + cnt - 1) % cnt;
      const c = (i + 1) % cnt;
      const t = turn(
        pts[2 * a]!,
        pts[2 * a + 1]!,
        pts[2 * i]!,
        pts[2 * i + 1]!,
        pts[2 * c]!,
        pts[2 * c + 1]!,
      );
      if (t === 0) {
        pts.splice(2 * i, 2);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

function split(poly: number[], out: Poly[], depth: number): void {
  const n = poly.length >> 1;
  if (n < 3) return;
  if (depth > MAX_DEPTH) {
    pushTriangles(poly, out);
    return;
  }

  const X = (i: number) => poly[2 * mod(i, n)]!;
  const Y = (i: number) => poly[2 * mod(i, n) + 1]!;
  const T = (a: number, b: number, c: number) => turn(X(a), Y(a), X(b), Y(b), X(c), Y(c));
  const isReflex = (i: number) => T(i - 1, i, i + 1) < 0;

  for (let i = 0; i < n; i++) {
    if (!isReflex(i)) continue;

    // Extend the two edges at i past i and find the nearest edges they hit.
    let lowerDist = Infinity;
    let upperDist = Infinity;
    let lowerIndex = 0;
    let upperIndex = 0;
    let lowerX = 0;
    let lowerY = 0;
    let upperX = 0;
    let upperY = 0;
    for (let j = 0; j < n; j++) {
      // Edge (j-1, j) against the extension of edge (i-1, i).
      if (T(i - 1, i, j) > 0 && T(i - 1, i, j - 1) <= 0) {
        const hit = lineIntersection(
          X(i - 1),
          Y(i - 1),
          X(i),
          Y(i),
          X(j),
          Y(j),
          X(j - 1),
          Y(j - 1),
        );
        if (hit && turn(X(i + 1), Y(i + 1), X(i), Y(i), hit.x, hit.y) < 0) {
          const d = dist2(X(i), Y(i), hit.x, hit.y);
          if (d < lowerDist) {
            lowerDist = d;
            lowerX = hit.x;
            lowerY = hit.y;
            lowerIndex = j;
          }
        }
      }
      // Edge (j, j+1) against the extension of edge (i+1, i).
      if (T(i + 1, i, j + 1) > 0 && T(i + 1, i, j) <= 0) {
        const hit = lineIntersection(
          X(i + 1),
          Y(i + 1),
          X(i),
          Y(i),
          X(j),
          Y(j),
          X(j + 1),
          Y(j + 1),
        );
        if (hit && turn(X(i - 1), Y(i - 1), X(i), Y(i), hit.x, hit.y) > 0) {
          const d = dist2(X(i), Y(i), hit.x, hit.y);
          if (d < upperDist) {
            upperDist = d;
            upperX = hit.x;
            upperY = hit.y;
            upperIndex = j;
          }
        }
      }
    }
    if (lowerDist === Infinity || upperDist === Infinity) continue; // numerical trouble

    const lower: number[] = [];
    const upper: number[] = [];
    if (lowerIndex === (upperIndex + 1) % n) {
      // No vertex in the wedge: cut to a Steiner point between the two hits.
      const sx = (lowerX + upperX) / 2;
      const sy = (lowerY + upperY) / 2;
      if (i < upperIndex) {
        append(lower, poly, i, upperIndex + 1);
        lower.push(sx, sy);
        upper.push(sx, sy);
        if (lowerIndex !== 0) append(upper, poly, lowerIndex, n);
        append(upper, poly, 0, i + 1);
      } else {
        if (i !== 0) append(lower, poly, i, n);
        append(lower, poly, 0, upperIndex + 1);
        lower.push(sx, sy);
        upper.push(sx, sy);
        append(upper, poly, lowerIndex, i + 1);
      }
    } else {
      // Cut to the closest visible vertex in the wedge.
      if (lowerIndex > upperIndex) upperIndex += n;
      let best = -1;
      let bestDist = Infinity;
      for (let j = lowerIndex; j <= upperIndex; j++) {
        const jj = j % n;
        if (jj === i || jj === mod(i - 1, n) || jj === mod(i + 1, n)) continue;
        if (T(i - 1, i, jj) >= 0 && T(i + 1, i, jj) <= 0) {
          const d = dist2(X(i), Y(i), X(jj), Y(jj));
          if (d < bestDist && canSee(poly, i, jj)) {
            bestDist = d;
            best = jj;
          }
        }
      }
      if (best < 0) continue; // numerical trouble; try the next reflex vertex
      if (i < best) {
        append(lower, poly, i, best + 1);
        if (best !== 0) append(upper, poly, best, n);
        append(upper, poly, 0, i + 1);
      } else {
        if (i !== 0) append(lower, poly, i, n);
        append(lower, poly, 0, best + 1);
        append(upper, poly, best, i + 1);
      }
    }

    // Each half must be smaller than the whole, or we would loop forever.
    if (lower.length >= poly.length + 2 || upper.length >= poly.length + 2) continue;
    if (lower.length < upper.length) {
      split(lower, out, depth + 1);
      split(upper, out, depth + 1);
    } else {
      split(upper, out, depth + 1);
      split(lower, out, depth + 1);
    }
    return;
  }

  // No reflex vertex could be cut: the piece is convex (or we give up on it).
  if (isConvex(poly)) emit(poly, out);
  else pushTriangles(poly, out);
}

/** Fallback: one piece per triangle. */
function pushTriangles(poly: number[], out: Poly[]): void {
  const idx = triangulate(poly);
  for (let k = 0; k < idx.length; k += 3) {
    emit(
      [idx[k]!, idx[k + 1]!, idx[k + 2]!].flatMap((i) => [poly[2 * i]!, poly[2 * i + 1]!]),
      out,
    );
  }
}

/**
 * Push a piece rounded to float32. Rounding can merge a Steiner point into a vertex a hair
 * away, so the rounded ring is cleaned again; slivers that collapse are dropped.
 */
function emit(poly: number[], out: Poly[]): void {
  const q = cleanRing(poly.map(Math.fround));
  if (q.length >= 6) out.push(Float32Array.from(q));
}

/**
 * Can vertex a see vertex b through the inside of the polygon? The cut a→b must not touch
 * any edge except at a and b. (The caller has already checked that b lies in a's wedge,
 * which puts the start of the cut inside.)
 */
function canSee(poly: number[], a: number, b: number): boolean {
  const n = poly.length >> 1;
  const ax = poly[2 * a]!;
  const ay = poly[2 * a + 1]!;
  const bx = poly[2 * b]!;
  const by = poly[2 * b + 1]!;
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    if (k === a || k1 === a || k === b || k1 === b) continue;
    const cx = poly[2 * k]!;
    const cy = poly[2 * k + 1]!;
    const dx = poly[2 * k1]!;
    const dy = poly[2 * k1 + 1]!;
    const d1 = turn(ax, ay, bx, by, cx, cy);
    const d2 = turn(ax, ay, bx, by, dx, dy);
    const d3 = turn(cx, cy, dx, dy, ax, ay);
    const d4 = turn(cx, cy, dx, dy, bx, by);
    if (d1 * d2 <= 0 && d3 * d4 <= 0) {
      // They cross or touch, unless the two segments are collinear and apart.
      if (d1 === 0 && d2 === 0) {
        if (overlapCollinear(ax, ay, bx, by, cx, cy, dx, dy)) return false;
        continue;
      }
      return false;
    }
  }
  return true;
}

function overlapCollinear(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  // Project onto the longer axis of ab.
  const useX = Math.abs(bx - ax) >= Math.abs(by - ay);
  const a0 = useX ? Math.min(ax, bx) : Math.min(ay, by);
  const a1 = useX ? Math.max(ax, bx) : Math.max(ay, by);
  const c0 = useX ? Math.min(cx, dx) : Math.min(cy, dy);
  const c1 = useX ? Math.max(cx, dx) : Math.max(cy, dy);
  return a0 <= c1 && c0 <= a1;
}

/** Intersection of the infinite lines through ab and cd, or null if they are parallel. */
function lineIntersection(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): { x: number; y: number } | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (den === 0) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  return { x: ax + t * rx, y: ay + t * ry };
}

/** Append vertices [from, to) of `src` to `dst`. */
function append(dst: number[], src: number[], from: number, to: number): void {
  for (let i = from; i < to; i++) dst.push(src[2 * i]!, src[2 * i + 1]!);
}

function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function mod(i: number, n: number): number {
  return ((i % n) + n) % n;
}
