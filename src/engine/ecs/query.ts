/**
 * Cached queries (docs/SPEC.md §4).
 *
 * ```ts
 * const moving = world.query(Transform, Velocity).without(Sleeping);
 * moving.forEach((e, t, v) => {
 *   t.x += v.x * dt;
 *   t.y += v.y * dt;
 * });
 * for (const e of moving) world.get(e, Transform)!.x = 0;
 * ```
 *
 * A query keeps its own packed list of matching entities, built on first use and updated by
 * the world whenever a component it cares about is added or removed.
 *
 * Changes during iteration are safe. Components added or removed while a query is being
 * iterated take effect in the stores at once, but the query's membership changes when the
 * iteration ends: an entity that stops matching is skipped for the rest of the pass, and one
 * that starts matching is first visited by the next pass.
 */
import type { ComponentType, ComponentValue } from './component';
import type { Entity } from './entity';
import { SparseSet } from './store';

/** The value types of a tuple of component types. */
export type ComponentValues<T extends readonly ComponentType[]> = {
  [K in keyof T]: ComponentValue<T[K]>;
};

export type QueryCallback<T extends readonly ComponentType[]> = (
  e: Entity,
  ...values: ComponentValues<T>
) => void;

/** What a query needs from its world. */
export interface QuerySource {
  storeOf<T>(type: ComponentType<T>): SparseSet<T>;
  watch(query: Query<readonly ComponentType[]>): void;
  cachedQuery<T extends readonly ComponentType[]>(
    types: T,
    without: readonly ComponentType[],
  ): Query<T>;
}

export class Query<T extends readonly ComponentType[]> {
  /** Every type the query reads or excludes; the world notifies it about these. */
  readonly watched: readonly ComponentType[];
  private readonly with: SparseSet<unknown>[];
  private readonly not: SparseSet<unknown>[];
  private readonly members = new SparseSet<0>();
  private built = false;
  private locks = 0;
  private dirty: Entity[] = [];
  private args: unknown[] = [];

  constructor(
    private readonly source: QuerySource,
    readonly types: T,
    readonly excluded: readonly ComponentType[],
  ) {
    if (types.length === 0) throw new Error('a query needs at least one component type');
    this.with = types.map((t) => source.storeOf(t));
    this.not = excluded.map((t) => source.storeOf(t));
    this.watched = [...types, ...excluded];
  }

  /** The same query, also excluding entities that have any of `types`. */
  without(...types: ComponentType[]): Query<T> {
    return this.source.cachedQuery(this.types, [...this.excluded, ...types]);
  }

  /** Matching entities. During iteration it still counts entities whose changes are pending. */
  get count(): number {
    this.build();
    return this.members.size;
  }

  matches(e: Entity): boolean {
    for (const s of this.with) if (!s.has(e)) return false;
    for (const s of this.not) if (s.has(e)) return false;
    return true;
  }

  /** The first matching entity, if any. */
  first(): Entity | undefined {
    for (const e of this) return e;
    return undefined;
  }

  forEach(fn: QueryCallback<T>): void {
    this.build();
    const ents = this.members.entities;
    const n = ents.length;
    const s = this.with;
    const f = fn as (e: Entity, ...v: unknown[]) => void;
    this.locks++;
    try {
      for (let i = 0; i < n; i++) {
        const e = ents[i]!;
        if (this.dirty.length > 0 && !this.matches(e)) continue;
        switch (s.length) {
          case 1:
            f(e, s[0]!.at(e));
            break;
          case 2:
            f(e, s[0]!.at(e), s[1]!.at(e));
            break;
          case 3:
            f(e, s[0]!.at(e), s[1]!.at(e), s[2]!.at(e));
            break;
          case 4:
            f(e, s[0]!.at(e), s[1]!.at(e), s[2]!.at(e), s[3]!.at(e));
            break;
          default: {
            const args = this.args;
            for (let k = 0; k < s.length; k++) args[k] = s[k]!.at(e);
            f(e, ...args);
          }
        }
      }
    } finally {
      this.unlock();
    }
  }

  *[Symbol.iterator](): IterableIterator<Entity> {
    this.build();
    const ents = this.members.entities;
    const n = ents.length;
    this.locks++;
    try {
      for (let i = 0; i < n; i++) {
        const e = ents[i]!;
        if (this.dirty.length > 0 && !this.matches(e)) continue;
        yield e;
      }
    } finally {
      this.unlock();
    }
  }

  /** Called by the world when one of the watched components of `e` was added or removed. */
  changed(e: Entity): void {
    if (!this.built) return;
    if (this.locks > 0) this.dirty.push(e);
    else this.reconcile(e);
  }

  private reconcile(e: Entity): void {
    if (this.matches(e)) this.members.set(e, 0);
    else this.members.delete(e);
  }

  private unlock(): void {
    if (--this.locks > 0 || this.dirty.length === 0) return;
    const dirty = this.dirty;
    this.dirty = [];
    for (const e of dirty) this.reconcile(e);
  }

  private build(): void {
    if (this.built) return;
    this.built = true;
    let smallest = this.with[0]!;
    for (const s of this.with) if (s.size < smallest.size) smallest = s;
    for (const e of smallest.entities) if (this.matches(e)) this.members.set(e, 0);
    this.source.watch(this as Query<readonly ComponentType[]>);
  }
}
