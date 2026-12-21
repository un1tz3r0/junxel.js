/**
 * Entity handles (docs/SPEC.md §4).
 *
 * An entity is a 32-bit number: the low 20 bits are a slot index, the high 12 bits a
 * generation. Destroying an entity bumps its slot's generation, so an old handle never
 * points at the entity that reuses the slot. Generations start at 1, so `0` is never a
 * live handle and can mean "no entity" in typed arrays.
 */

export type Entity = number;

export const NO_ENTITY: Entity = 0;

const INDEX_BITS = 20;
const INDEX_MASK = (1 << INDEX_BITS) - 1;
const GEN_LIMIT = 1 << 12;
/** The most entities alive at once. */
export const MAX_ENTITIES = INDEX_MASK + 1;

export const entityIndex = (e: Entity): number => e & INDEX_MASK;
export const entityGeneration = (e: Entity): number => Math.floor(e / MAX_ENTITIES);
const makeHandle = (index: number, gen: number): Entity => gen * MAX_ENTITIES + index;

export class EntityAllocator {
  private gens = new Uint16Array(1024).fill(1);
  private inUse = new Uint8Array(1024);
  private readonly free: number[] = [];
  private slots = 0;
  private live = 0;

  get count(): number {
    return this.live;
  }

  /** One more than the highest slot index used so far. */
  get capacity(): number {
    return this.slots;
  }

  create(): Entity {
    let index = this.free.pop();
    if (index === undefined) {
      if (this.slots === MAX_ENTITIES) throw new Error(`more than ${MAX_ENTITIES} entities`);
      index = this.slots++;
      if (index === this.gens.length) this.grow();
    }
    this.inUse[index] = 1;
    this.live++;
    return makeHandle(index, this.gens[index]!);
  }

  /** Frees the handle's slot. Returns false if it was not alive. */
  destroy(e: Entity): boolean {
    if (!this.isAlive(e)) return false;
    const index = entityIndex(e);
    this.inUse[index] = 0;
    const next = this.gens[index]! + 1;
    this.gens[index] = next === GEN_LIMIT ? 1 : next;
    this.free.push(index);
    this.live--;
    return true;
  }

  isAlive(e: Entity): boolean {
    const index = entityIndex(e);
    return (
      index < this.slots && this.inUse[index] === 1 && this.gens[index] === entityGeneration(e)
    );
  }

  /** Live handles, in slot order. */
  *alive(): IterableIterator<Entity> {
    for (let i = 0; i < this.slots; i++)
      if (this.inUse[i] === 1) yield makeHandle(i, this.gens[i]!);
  }

  private grow(): void {
    const n = this.gens.length * 2;
    const gens = new Uint16Array(n).fill(1);
    gens.set(this.gens);
    const alive = new Uint8Array(n);
    alive.set(this.inUse);
    this.gens = gens;
    this.inUse = alive;
  }
}
