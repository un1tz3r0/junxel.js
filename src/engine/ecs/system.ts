/**
 * Systems and the pipeline (docs/SPEC.md §4).
 *
 * A system belongs to one phase. Phases run in the fixed order of `TICK_PHASES` every
 * simulation tick, and `FRAME_PHASES` once per rendered frame. Inside a phase, systems are
 * sorted so that every `before`/`after` constraint holds; among systems free to go in either
 * order, the lower `order` runs first, then the one added first. Constraints that name a
 * system not in the same phase are ignored, so a plugin can name an optional system.
 */
import type { World } from './world';

export const TICK_PHASES = [
  'input',
  'preUpdate',
  'update',
  'physics',
  'postPhysics',
  'animate',
  'lateUpdate',
] as const;
export const FRAME_PHASES = ['preRender', 'render', 'postRender'] as const;
export const PHASES = [...TICK_PHASES, ...FRAME_PHASES] as const;

export type Phase = (typeof PHASES)[number];

/** What a system's `update` receives. The main loop (M2) adds to it. */
export interface SystemContext {
  readonly world: World;
  /** Simulation ticks since start. */
  readonly tick: number;
  /** Seconds per tick (or since the last frame, in frame phases). */
  readonly dt: number;
  /** Simulation seconds since start. */
  readonly time: number;
}

export interface System {
  /** Unique within the world, e.g. `engine.characterController`, `demo.vineGrab`. */
  readonly name: string;
  readonly phase: Phase;
  /** Default 0. */
  readonly order?: number;
  readonly before?: readonly string[];
  readonly after?: readonly string[];
  update(ctx: SystemContext): void;
  /** Called by `addSystem`. */
  init?(world: World): void;
  /** Called by `removeSystem` and `world.dispose`. */
  dispose?(world: World): void;
}

/** Sorts one phase's systems (given in the order they were added). Throws on a cycle. */
export function sortSystems(systems: readonly System[]): System[] {
  const n = systems.length;
  const index = new Map(systems.map((s, i) => [s.name, i]));
  const next: number[][] = systems.map(() => []);
  const indegree = new Array<number>(n).fill(0);
  const edge = (from: number | undefined, to: number | undefined) => {
    if (from === undefined || to === undefined || from === to) return;
    next[from]!.push(to);
    indegree[to]!++;
  };
  systems.forEach((s, i) => {
    for (const name of s.before ?? []) edge(i, index.get(name));
    for (const name of s.after ?? []) edge(index.get(name), i);
  });
  const rank = (i: number) => systems[i]!.order ?? 0;
  const ready: number[] = [];
  for (let i = 0; i < n; i++) if (indegree[i] === 0) ready.push(i);
  const out: System[] = [];
  while (ready.length > 0) {
    // Few systems per phase: a linear scan for the best ready one is enough.
    let best = 0;
    for (let k = 1; k < ready.length; k++) {
      const a = ready[k]!;
      const b = ready[best]!;
      if (rank(a) < rank(b) || (rank(a) === rank(b) && a < b)) best = k;
    }
    const i = ready.splice(best, 1)[0]!;
    out.push(systems[i]!);
    for (const j of next[i]!) if (--indegree[j]! === 0) ready.push(j);
  }
  if (out.length < n) {
    const stuck = systems.filter((s) => !out.includes(s)).map((s) => s.name);
    throw new Error(`system order has a cycle among: ${stuck.join(', ')}`);
  }
  return out;
}
