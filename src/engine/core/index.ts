/**
 * Core: math, pools, events, rng, config, log (docs/SPEC.md §3).
 */
import * as PolyFunctions from './polygon';

export { Vec2, type Vec2Like } from './vec2';
export { AABB, type AABBLike } from './aabb';
export { Mat2D, type Mat2DLike } from './mat2d';
export type { PolyLike } from './poly';
export type { BooleanOp, BooleanOptions, FillRule } from './boolean';

/** Polygon functions: `Poly.area(p)`, `Poly.triangulate(p)`, ... (see poly.ts). */
export const Poly = PolyFunctions;
/** A polygon for runtime use: flat vertex coordinates `[x0, y0, x1, y1, ...]`. */
export type Poly = Float32Array;
