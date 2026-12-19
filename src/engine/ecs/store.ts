/**
 * Sparse sets: a packed array of entities and their values, plus a sparse array from entity
 * slot index to packed position. Add, remove, has and get are O(1); removal swaps the last
 * entry into the hole, so packed order is not stable.
 */
import { type Entity, entityIndex } from './entity';

export class SparseSet<T> {
  readonly entities: Entity[] = [];
  readonly values: T[] = [];
  private sparse = new Int32Array(256).fill(-1);

  get size(): number {
    return this.entities.length;
  }

  has(e: Entity): boolean {
    const i = entityIndex(e);
    if (i >= this.sparse.length) return false;
    const p = this.sparse[i]!;
    return p >= 0 && this.entities[p] === e;
  }

  get(e: Entity): T | undefined {
    const i = entityIndex(e);
    if (i >= this.sparse.length) return undefined;
    const p = this.sparse[i]!;
    return p >= 0 && this.entities[p] === e ? this.values[p] : undefined;
  }

  /** The value of an entity known to be in the set. */
  at(e: Entity): T {
    return this.values[this.sparse[entityIndex(e)]!]!;
  }

  /** Adds or replaces the entity's value. */
  set(e: Entity, value: T): void {
    const i = entityIndex(e);
    if (i >= this.sparse.length) this.grow(i);
    const p = this.sparse[i]!;
    if (p >= 0 && this.entities[p] === e) {
      this.values[p] = value;
      return;
    }
    this.sparse[i] = this.entities.length;
    this.entities.push(e);
    this.values.push(value);
  }

  /** Removes the entity. Returns its value, or undefined if it was not in the set. */
  delete(e: Entity): T | undefined {
    const i = entityIndex(e);
    if (i >= this.sparse.length) return undefined;
    const p = this.sparse[i]!;
    if (p < 0 || this.entities[p] !== e) return undefined;
    const value = this.values[p]!;
    const last = this.entities.length - 1;
    if (p !== last) {
      const moved = this.entities[last]!;
      this.entities[p] = moved;
      this.values[p] = this.values[last]!;
      this.sparse[entityIndex(moved)] = p;
    }
    this.entities.pop();
    this.values.pop();
    this.sparse[i] = -1;
    return value;
  }

  clear(): void {
    for (const e of this.entities) this.sparse[entityIndex(e)] = -1;
    this.entities.length = 0;
    this.values.length = 0;
  }

  private grow(index: number): void {
    let n = this.sparse.length;
    while (n <= index) n *= 2;
    const sparse = new Int32Array(n).fill(-1);
    sparse.set(this.sparse);
    this.sparse = sparse;
  }
}
