/**
 * junxel.js public API.
 *
 * The engine modules arrive milestone by milestone (see docs/ROADMAP.md). So far: core math
 * (Vec2, AABB, Mat2D, Poly with booleans), Pool, EventBus, Rng, config merging and logging; the ECS world with
 * queries, phased systems and prefabs.
 */

export const VERSION = '0.0.0';

/** Default low-resolution render target size, in game pixels (docs/SPEC.md §8). */
export const DEFAULT_RESOLUTION = Object.freeze({ width: 384, height: 216 });

export * from './core';
export * from './ecs';
