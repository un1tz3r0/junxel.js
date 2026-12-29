/**
 * junxel.js public API.
 *
 * The engine modules arrive milestone by milestone (see docs/ROADMAP.md). So far: core math
 * (Vec2, AABB, Mat2D, Poly with booleans), Pool, EventBus, Rng, config merging and logging; the ECS world with
 * queries, phased systems and prefabs; the asset loader; the engine object with its manifest,
 * plugins and registries.
 */

import { version } from '../../package.json';

/** Engine version. package.json is the only place it is written (README, Versioning). */
export const VERSION: string = version;

export * from './core';
export * from './ecs';
export * from './assets';
export * from './plugins';
export * from './manifest';
export * from './engine';
