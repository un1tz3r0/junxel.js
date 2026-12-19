/**
 * Ear-clipping triangulation of a simple polygon (docs/SPEC.md §3).
 *
 * O(n²) in the usual case and O(n³) at worst. That is fine for level data and debris
 * shapes, which are triangulated once at load time, not every tick.
 */
import { type PolyLike, pinchLoops, signedArea, turn } from './poly';

/**
 * Triangulate a simple polygon (no holes, no crossing edges) of either orientation. A ring
 * that touches itself at a vertex, as tile outlines do where two tiles meet only at a
 * corner, is fine.
 *
 * Writes vertex indices into `out` (cleared first), three per triangle, and returns it.
 * Every triangle has positive orientation (see poly.ts), whatever the input's orientation.
 * A simple polygon with n vertices gives n − 2 triangles. Collinear or repeated vertices
 * that cannot be part of any triangle with area are left out, so degenerate input may give
 * fewer. Input that is not simple still gives triangles, but they may overlap.
 */
export function triangulate(p: PolyLike, out: number[] = []): number[] {
  out.length = 0;
  const n = p.length >> 1;
  if (n < 3) return out;

  // Walk the ring in positive order, one simple loop at a time.
  const flip = signedArea(p) < 0;
  const ring = Array.from({ length: n }, (_, k) => (flip ? n - 1 - k : k));
  const next = new Int32Array(n);
  const prev = new Int32Array(n);
  for (const loop of pinchLoops(p, ring)) {
    if (loop.length < 3) continue;
    loop.forEach((v, k) => {
      const after = loop[(k + 1) % loop.length]!;
      next[v] = after;
      prev[after] = v;
    });
    clipLoop(p, loop[0]!, loop.length, next, prev, out);
  }
  return out;
}

/** Ear-clip the loop through `start` (linked by next/prev, `remaining` long) into `out`. */
function clipLoop(
  p: PolyLike,
  start: number,
  remaining: number,
  next: Int32Array,
  prev: Int32Array,
  out: number[],
): void {
  const x = (i: number) => p[2 * i]!;
  const y = (i: number) => p[2 * i + 1]!;
  const turnAt = (b: number) => {
    const a = prev[b]!;
    const c = next[b]!;
    return turn(x(a), y(a), x(b), y(b), x(c), y(c));
  };

  const isEar = (b: number) => {
    const a = prev[b]!;
    const c = next[b]!;
    if (turnAt(b) <= 0) return false;
    const ax = x(a);
    const ay = y(a);
    const bx = x(b);
    const by = y(b);
    const cx = x(c);
    const cy = y(c);
    // No other vertex may lie inside the triangle or on its edges.
    for (let v = next[c]!; v !== a; v = next[v]!) {
      const vx = x(v);
      const vy = y(v);
      if ((vx === ax && vy === ay) || (vx === bx && vy === by) || (vx === cx && vy === cy)) {
        continue; // a repeated vertex where the ring touches itself
      }
      if (
        turn(ax, ay, bx, by, vx, vy) >= 0 &&
        turn(bx, by, cx, cy, vx, vy) >= 0 &&
        turn(cx, cy, ax, ay, vx, vy) >= 0
      ) {
        return false;
      }
    }
    return true;
  };

  const clip = (b: number, emit: boolean) => {
    const a = prev[b]!;
    const c = next[b]!;
    if (emit) out.push(a, b, c);
    next[a] = c;
    prev[c] = a;
    return c;
  };

  let v = start;
  while (remaining > 3) {
    // Look once around the ring for an ear.
    let found = -1;
    for (let k = 0, u = v; k < remaining; k++, u = next[u]!) {
      if (isEar(u)) {
        found = u;
        break;
      }
    }
    if (found >= 0) {
      v = clip(found, true);
    } else {
      // No ear: drop a vertex that has no area to give, or, for input that is not simple,
      // clip the first convex vertex anyway so the loop always ends.
      let degenerate = -1;
      let convex = -1;
      for (let k = 0, u = v; k < remaining; k++, u = next[u]!) {
        const t = turnAt(u);
        if (t === 0) {
          degenerate = u;
          break;
        }
        if (t > 0 && convex < 0) convex = u;
      }
      if (degenerate >= 0) v = clip(degenerate, false);
      else v = clip(convex >= 0 ? convex : v, true);
    }
    remaining--;
  }
  if (turnAt(v) > 0) out.push(prev[v]!, v, next[v]!);
}
