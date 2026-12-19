/**
 * The world: entities, their components, cached queries, systems and prefabs
 * (docs/SPEC.md §4).
 *
 * ```ts
 * const world = new World();
 * const e = world.create();
 * world.add(e, Velocity, { x: 40 });
 * world.addSystem({ name: 'demo.move', phase: 'update', update: (ctx) => ... });
 * world.prefabs.load(json, 'prefabs/enemies.json');
 * const drone = world.spawn('enemy.drone', { Health: { max: 5 } });
 * world.runTick(ctx);
 * ```
 *
 * Structural changes (create, destroy, add, remove) apply at once, also from inside systems
 * and query iteration; see `Query` for how a query being iterated sees them.
 */
import { EventBus } from '../core/events';
import { type ComponentType, componentByName, createValue } from './component';
import { type Entity, EntityAllocator } from './entity';
import { type PrefabComponents, PrefabError, PrefabRegistry } from './prefab';
import { Query } from './query';
import { SparseSet } from './store';
import {
  FRAME_PHASES,
  type Phase,
  PHASES,
  type System,
  type SystemContext,
  TICK_PHASES,
  sortSystems,
} from './system';

export interface WorldEvents {
  /** After `create` or `spawn`. `prefab` is set for spawned entities, after their components. */
  created: { entity: Entity; prefab: string | undefined };
  /** Before a destroyed entity loses its components, so listeners can still read them. */
  destroying: Entity;
}

export class World {
  readonly events = new EventBus<WorldEvents>();
  readonly prefabs: PrefabRegistry;
  private readonly entities = new EntityAllocator();
  private readonly stores = new Map<ComponentType, SparseSet<unknown>>();
  private readonly watchers = new Map<ComponentType, Query<readonly ComponentType[]>[]>();
  private readonly queries = new Map<string, Query<readonly ComponentType[]>>();
  private readonly added = new Map<Phase, System[]>(PHASES.map((p) => [p, []]));
  private readonly sorted = new Map<Phase, readonly System[]>();
  private readonly names = new Map<string, System>();
  private readonly dying = new Set<Entity>();

  constructor(opts: { prefabs?: PrefabRegistry } = {}) {
    this.prefabs = opts.prefabs ?? new PrefabRegistry();
  }

  /** Live entities. */
  get count(): number {
    return this.entities.count;
  }

  create(): Entity {
    const e = this.entities.create();
    this.events.emit('created', { entity: e, prefab: undefined });
    return e;
  }

  /** Destroys an entity and removes its components. Returns false if it was not alive. */
  destroy(e: Entity): boolean {
    if (!this.entities.isAlive(e) || this.dying.has(e)) return false;
    this.dying.add(e);
    try {
      this.events.emit('destroying', e);
      for (const [type, store] of this.stores) {
        if (store.delete(e) !== undefined) this.notify(type, e);
      }
    } finally {
      this.dying.delete(e);
      this.entities.destroy(e);
    }
    return true;
  }

  isAlive(e: Entity): boolean {
    return this.entities.isAlive(e);
  }

  /**
   * Adds a component made by its type's factory, with `data` applied (see `createValue`), and
   * returns it. Replaces the component if the entity has one.
   */
  add<T>(e: Entity, type: ComponentType<T>, data?: unknown): T {
    const value = createValue(type, data);
    this.set(e, type, value);
    return value;
  }

  /** Adds or replaces a component with the given value. */
  set<T>(e: Entity, type: ComponentType<T>, value: T): void {
    if (!this.entities.isAlive(e)) throw new Error(`entity ${e} is not alive`);
    const store = this.storeOf(type);
    const had = store.has(e);
    store.set(e, value);
    if (!had) this.notify(type, e);
  }

  /** Removes a component. Returns false if the entity did not have it. */
  remove(e: Entity, type: ComponentType): boolean {
    const store = this.stores.get(type);
    if (!store || store.delete(e) === undefined) return false;
    this.notify(type, e);
    return true;
  }

  get<T>(e: Entity, type: ComponentType<T>): T | undefined {
    return (this.stores.get(type) as SparseSet<T> | undefined)?.get(e);
  }

  has(e: Entity, type: ComponentType): boolean {
    return this.stores.get(type)?.has(e) ?? false;
  }

  /** The cached query for entities that have all of `types`. */
  query<T extends ComponentType[]>(...types: T): Query<T> {
    return this.cachedQuery(types, []);
  }

  /**
   * Creates an entity from a prefab, with `overrides` (component name → data, `null` to drop
   * a component) merged over the prefab's data.
   */
  spawn(id: string, overrides?: PrefabComponents): Entity {
    const data = this.prefabs.compose(id, overrides);
    const parts: [ComponentType, unknown][] = Object.entries(data).map(([name, d]) => {
      const type = componentByName(name);
      if (!type) throw new PrefabError(`prefab "${id}": unknown component "${name}"`);
      return [type, d];
    });
    const values = parts.map(([type, d]) => {
      try {
        return createValue(type, d);
      } catch (err) {
        throw new PrefabError(`prefab "${id}": ${(err as Error).message}`, { cause: err });
      }
    });
    const e = this.entities.create();
    parts.forEach(([type], i) => this.set(e, type, values[i]));
    this.events.emit('created', { entity: e, prefab: id });
    return e;
  }

  addSystem(system: System): void {
    if (this.names.has(system.name)) throw new Error(`system "${system.name}" already added`);
    if (!PHASES.includes(system.phase)) {
      throw new Error(`system "${system.name}": unknown phase "${system.phase}"`);
    }
    const list = [...this.added.get(system.phase)!, system];
    const sorted = sortSystems(list); // throws before anything changes if there is a cycle
    this.added.set(system.phase, list);
    this.sorted.set(system.phase, sorted);
    this.names.set(system.name, system);
    system.init?.(this);
  }

  removeSystem(name: string): boolean {
    const system = this.names.get(name);
    if (!system) return false;
    const list = this.added.get(system.phase)!.filter((s) => s !== system);
    this.added.set(system.phase, list);
    this.sorted.set(system.phase, sortSystems(list));
    this.names.delete(name);
    system.dispose?.(this);
    return true;
  }

  system(name: string): System | undefined {
    return this.names.get(name);
  }

  /** A phase's systems in the order they run. */
  systems(phase: Phase): readonly System[] {
    return this.sorted.get(phase) ?? [];
  }

  /** Runs one phase. Systems added or removed meanwhile take part from the next run. */
  runPhase(phase: Phase, ctx: SystemContext): void {
    for (const s of this.systems(phase)) s.update(ctx);
  }

  /** Runs the simulation phases, `input` to `lateUpdate`. */
  runTick(ctx: SystemContext): void {
    for (const p of TICK_PHASES) this.runPhase(p, ctx);
  }

  /** Runs the frame phases, `preRender` to `postRender`. */
  runFrame(ctx: SystemContext): void {
    for (const p of FRAME_PHASES) this.runPhase(p, ctx);
  }

  /** Removes every system (calling `dispose`), entity and listener. */
  dispose(): void {
    for (const p of [...PHASES].reverse()) {
      for (const s of [...this.systems(p)].reverse()) this.removeSystem(s.name);
    }
    for (const e of [...this.entities.alive()]) this.destroy(e);
    this.events.clear();
  }

  // QuerySource

  /** The store for a component type, created on first use. */
  storeOf<T>(type: ComponentType<T>): SparseSet<T> {
    let store = this.stores.get(type);
    if (!store) this.stores.set(type, (store = new SparseSet()));
    return store as SparseSet<T>;
  }

  watch(query: Query<readonly ComponentType[]>): void {
    for (const t of new Set(query.watched)) {
      let list = this.watchers.get(t);
      if (!list) this.watchers.set(t, (list = []));
      list.push(query);
    }
  }

  cachedQuery<T extends readonly ComponentType[]>(
    types: T,
    without: readonly ComponentType[],
  ): Query<T> {
    const not = [...new Set(without)].sort((a, b) => a.id - b.id);
    const key = `${types.map((t) => t.id).join(',')}|${not.map((t) => t.id).join(',')}`;
    let q = this.queries.get(key);
    if (!q) this.queries.set(key, (q = new Query(this, types, not)));
    return q as unknown as Query<T>;
  }

  private notify(type: ComponentType, e: Entity): void {
    const list = this.watchers.get(type);
    if (list) for (const q of list) q.changed(e);
  }
}
