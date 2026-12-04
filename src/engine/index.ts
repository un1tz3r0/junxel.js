/**
 * junxel.js public API.
 *
 * Milestone M0: only the version and the default resolution exist.
 * The engine modules arrive from M1 on (see docs/ROADMAP.md).
 */

export const VERSION = '0.0.0';

/** Default low-resolution render target size, in game pixels (docs/SPEC.md §8). */
export const DEFAULT_RESOLUTION = Object.freeze({ width: 384, height: 216 });
