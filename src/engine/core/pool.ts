/**
 * Object pools (docs/SPEC.md §3).
 *
 * A pool keeps released objects on a free list and hands them out again, so hot code
 * (contacts, ray hits, temporary vectors) can reuse objects instead of allocating new ones:
 *
 * ```ts
 * const hits = new Pool({ create: () => new RayHit(), reset: (h) => h.clear() });
 * const h = hits.acquire();
 * // ... use h ...
 * hits.release(h);
 * ```
 *
 * After `release`, the caller must not use the object again. In development builds the pool
 * checks this: releasing an object twice, or releasing one it did not create, throws.
 * Production builds skip the check.
 */

export interface PoolOptions<T> {
  /** Makes a new object when the free list is empty. */
  create: () => T;
  /** Clears an object when it is released, so `acquire` returns it clean. */
  reset?: (item: T) => void;
  /** Objects to create up front. Default 0. */
  initial?: number;
  /**
   * The most objects the free list keeps. Releases beyond this drop the object for the
   * garbage collector. Default: unlimited.
   */
  maxFree?: number;
  /** Check for double releases and foreign objects. Default: on in development builds. */
  debug?: boolean;
}

export class Pool<T extends object> {
  private readonly free: T[] = [];
  private readonly create: () => T;
  private readonly reset: ((item: T) => void) | undefined;
  private readonly maxFree: number;
  /** Debug only: every object this pool made, and whether it is on the free list now. */
  private readonly owned: WeakMap<T, boolean> | undefined;
  private created = 0;
  private live = 0;

  constructor(opts: PoolOptions<T>) {
    this.create = opts.create;
    this.reset = opts.reset;
    this.maxFree = opts.maxFree ?? Infinity;
    if (opts.debug ?? import.meta.env.DEV) this.owned = new WeakMap();
    this.prewarm(opts.initial ?? 0);
  }

  /** Objects handed out and not yet released. */
  get inUse(): number {
    return this.live;
  }

  /** Objects waiting on the free list. */
  get available(): number {
    return this.free.length;
  }

  /** Objects this pool has created in total. */
  get total(): number {
    return this.created;
  }

  /** Creates objects until at least `n` are on the free list (bounded by `maxFree`). */
  prewarm(n: number): void {
    const target = Math.min(n, this.maxFree);
    while (this.free.length < target) {
      const item = this.make();
      this.owned?.set(item, true);
      this.free.push(item);
    }
  }

  /** An object from the free list, or a new one if the list is empty. */
  acquire(): T {
    const item = this.free.pop() ?? this.make();
    this.owned?.set(item, false);
    this.live++;
    return item;
  }

  /** Returns an object to the pool. The caller must not use it afterwards. */
  release(item: T): void {
    if (this.owned) {
      const isFree = this.owned.get(item);
      if (isFree === undefined)
        throw new Error('Pool.release: object was not created by this pool');
      if (isFree) throw new Error('Pool.release: object released twice');
      this.owned.set(item, true);
    }
    this.live--;
    this.reset?.(item);
    if (this.free.length < this.maxFree) this.free.push(item);
    else this.owned?.delete(item);
  }

  /** Releases every object in `items`, then empties the array. */
  releaseAll(items: T[]): void {
    for (const item of items) this.release(item);
    items.length = 0;
  }

  /** Drops the free list. Objects in use stay valid and may still be released. */
  clear(): void {
    if (this.owned) for (const item of this.free) this.owned.delete(item);
    this.free.length = 0;
  }

  private make(): T {
    this.created++;
    return this.create();
  }
}
