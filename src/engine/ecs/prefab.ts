/**
 * Prefabs: JSON bundles of component data with single inheritance (docs/SPEC.md §4).
 *
 * ```json
 * { "id": "enemy.drone", "extends": "base.actor",
 *   "components": { "Health": { "max": 3 }, "Sleeping": true, "Shadow": null } }
 * ```
 *
 * Components are named as in `defineComponent`. A child's data deep-merges over its parent's
 * (`deepMerge` rules: plain objects merge, everything else replaces). `null` removes a
 * component the parent has, and `true` adds a tag or a component with its default values.
 * Names are looked up when an entity is spawned, so prefabs can be loaded before the
 * plugins that define their components.
 */
import { deepMerge, isPlainObject } from '../core/config';

export type PrefabComponents = Record<string, unknown>;

export interface PrefabDef {
  id: string;
  extends?: string;
  components: PrefabComponents;
}

export class PrefabError extends Error {
  override name = 'PrefabError';
}

export class PrefabRegistry {
  private readonly defs = new Map<string, PrefabDef>();
  private readonly resolved = new Map<string, Readonly<PrefabComponents>>();

  /**
   * Adds prefabs from parsed JSON: one definition or an array of them. Checks their shape and
   * throws a `PrefabError` naming the source and the problem. An id that exists is replaced.
   */
  load(json: unknown, source = 'prefab data'): string[] {
    const list = Array.isArray(json) ? json : [json];
    const defs = list.map((d, i) => check(d, list.length > 1 ? `${source}[${i}]` : source));
    for (const def of defs) this.defs.set(def.id, def);
    this.resolved.clear();
    return defs.map((d) => d.id);
  }

  add(def: PrefabDef): void {
    this.load(def);
  }

  has(id: string): boolean {
    return this.defs.has(id);
  }

  get ids(): string[] {
    return [...this.defs.keys()];
  }

  /** The prefab's own definition, without inheritance. */
  def(id: string): PrefabDef | undefined {
    return this.defs.get(id);
  }

  /** The prefab's components with inheritance applied. Do not modify the result. */
  resolve(id: string): Readonly<PrefabComponents> {
    return this.resolveChain(id, []);
  }

  /** The resolved components with `overrides` merged over them, as a new object. */
  compose(id: string, overrides?: PrefabComponents): PrefabComponents {
    return withoutNulls(deepMerge(this.resolve(id) as PrefabComponents, overrides));
  }

  clear(): void {
    this.defs.clear();
    this.resolved.clear();
  }

  private resolveChain(id: string, chain: string[]): Readonly<PrefabComponents> {
    const cached = this.resolved.get(id);
    if (cached) return cached;
    if (chain.includes(id)) {
      throw new PrefabError(`prefab inheritance cycle: ${[...chain, id].join(' → ')}`);
    }
    const def = this.defs.get(id);
    if (!def) {
      const by = chain.length > 0 ? ` (extended by "${chain[chain.length - 1]}")` : '';
      throw new PrefabError(`unknown prefab "${id}"${by}`);
    }
    const parent = def.extends ? this.resolveChain(def.extends, [...chain, id]) : {};
    const out = Object.freeze(withoutNulls(deepMerge(parent as PrefabComponents, def.components)));
    this.resolved.set(id, out);
    return out;
  }
}

function withoutNulls(c: PrefabComponents): PrefabComponents {
  for (const k of Object.keys(c)) if (c[k] === null) delete c[k];
  return c;
}

function check(d: unknown, where: string): PrefabDef {
  const fail = (msg: string): never => {
    throw new PrefabError(`${where}: ${msg}`);
  };
  if (!isPlainObject(d)) return fail('a prefab must be an object');
  const { id, extends: parent, components } = d;
  if (typeof id !== 'string' || id === '') return fail('"id" must be a non-empty string');
  if (parent !== undefined && typeof parent !== 'string') {
    return fail(`prefab "${id}": "extends" must be a string`);
  }
  if (components === undefined && parent === undefined) {
    return fail(`prefab "${id}" has neither "components" nor "extends"`);
  }
  if (components !== undefined && !isPlainObject(components)) {
    return fail(`prefab "${id}": "components" must be an object`);
  }
  for (const k of Object.keys(d)) {
    if (k !== 'id' && k !== 'extends' && k !== 'components') {
      return fail(`prefab "${id}": unknown key "${k}"`);
    }
  }
  const def: PrefabDef = { id, components: (components as PrefabComponents) ?? {} };
  if (parent !== undefined) def.extends = parent;
  return def;
}
