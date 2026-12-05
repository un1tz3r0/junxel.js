/**
 * Test-oracle helpers for geo (the `vendor/geo` submodule, package `@geo/paths`).
 *
 * geo is junxel's development-time reference for path algorithms (docs/SPEC.md §3).
 * Engine code ports what it needs from geo and optimizes it. Tests use geo, through this
 * module, as the oracle that a port must agree with. Nothing here is part of the build.
 */
import * as Geo from '@geo/paths';

export { Geo };

/** geo fill rules. */
export type FillRule = 'nonzero' | 'evenodd';

/** A geo point/vector value. */
export interface GeoVec2 {
  readonly x: number;
  readonly y: number;
}

/**
 * A geo segment. Every segment has `type` and `p0`; `line` and `arc` end at `p1`,
 * `quad` at `p2`, `cubic` at `p3`.
 */
export interface GeoSegment {
  readonly type: string;
  readonly p0: GeoVec2;
  readonly [key: string]: unknown;
}

/** A geo subpath. A closed subpath includes its closing segment explicitly. */
export interface GeoSubpath {
  readonly segments: readonly GeoSegment[];
  readonly closed: boolean;
}

/** A geo path value. */
export interface GeoPath {
  readonly subpaths: readonly GeoSubpath[];
  readonly fillRule: FillRule;
}

/**
 * geo's JSDoc types many results as plain `object`. This gives them the path shape
 * (no runtime check).
 */
export const asGeoPath = (value: unknown): GeoPath => value as GeoPath;

/** Parse SVG path data (`d`), as used by geo's corpus files. */
export const parse = (d: string): GeoPath => asGeoPath(Geo.parsePath(d));

/**
 * Build a geo path from closed polygon rings given as flat `[x0, y0, x1, y1, ...]`
 * coordinates, the closing edge implied. Rings with fewer than 3 vertices are skipped.
 */
export function pathFromRings(
  rings: Iterable<ArrayLike<number>>,
  fillRule: FillRule = 'nonzero',
): GeoPath {
  const subpaths = [];
  for (const ring of rings) {
    const n = Math.floor(ring.length / 2);
    if (n < 3) continue;
    const segments = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      segments.push(
        Geo.line(
          Geo.vec2(ring[2 * i]!, ring[2 * i + 1]!),
          Geo.vec2(ring[2 * j]!, ring[2 * j + 1]!),
        ),
      );
    }
    subpaths.push(Geo.subpath(segments, { closed: true }));
  }
  return asGeoPath(Geo.path(subpaths, { fillRule }));
}

/**
 * Flatten a geo path (curves included) into closed rings of flat coordinates, with the
 * maximum chord error `tolerance`. Orientation is kept as geo produced it.
 */
export function ringsFromPath(pth: GeoPath, tolerance = 0.25): number[][] {
  const flat = asGeoPath(Geo.linearizePath(pth, tolerance));
  const rings: number[][] = [];
  for (const sp of flat.subpaths) {
    const coords: number[] = [];
    for (const seg of sp.segments) coords.push(seg.p0.x, seg.p0.y);
    // linearizePath emits only lines, so every segment ends at `p1`.
    const last = sp.segments.at(-1) as (GeoSegment & { p1: GeoVec2 }) | undefined;
    if (last && (last.p1.x !== coords[0] || last.p1.y !== coords[1])) {
      coords.push(last.p1.x, last.p1.y); // the loop was left open
    }
    if (coords.length >= 6) rings.push(coords);
  }
  return rings;
}

/** Union polygon rings with geo: merged outlines, with holes around enclosed space. */
export function unionRings(rings: Iterable<ArrayLike<number>>, tolerance = 0.25): number[][] {
  return ringsFromPath(asGeoPath(Geo.simplify(pathFromRings(rings))), tolerance);
}

/** Signed shoelace area of a flat-coordinate ring. */
export function ringArea(ring: ArrayLike<number>): number {
  const n = Math.floor(ring.length / 2);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    sum += ring[2 * i]! * ring[2 * j + 1]! - ring[2 * j]! * ring[2 * i + 1]!;
  }
  return sum / 2;
}
