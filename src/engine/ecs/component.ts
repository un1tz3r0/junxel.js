/**
 * Component types (docs/SPEC.md §4).
 *
 * ```ts
 * export const Velocity = defineComponent('Velocity', () => ({ x: 0, y: 0 }));
 * export const Sleeping = defineTag('Sleeping');
 * ```
 *
 * A type is defined once, at module level, with a unique name. Prefab JSON refers to
 * components by that name. Defining a name again replaces the old type in the name lookup
 * (with a warning), so hot module reload keeps working; worlds keep the stores of the old type.
 */
import { isPlainObject } from '../core/config';
import { logger } from '../core/log';

/** Turns a component into JSON-safe data and back. Used by save games and by prefab data. */
export interface ComponentSerializer<T> {
  serialize(value: T): unknown;
  /** Writes `data` (possibly partial, from a prefab) into a fresh default `value`. */
  deserialize(data: unknown, value: T): void;
}

export interface ComponentType<T = unknown> {
  readonly id: number;
  readonly name: string;
  readonly create: () => T;
  readonly serializer: ComponentSerializer<T> | undefined;
  readonly isTag: boolean;
}

/** The value type of a component type. */
export type ComponentValue<C> = C extends ComponentType<infer T> ? T : never;

/** A component with no data. Its value is the same frozen empty object for every entity. */
export type Tag = ComponentType<Readonly<Record<string, never>>>;

const byName = new Map<string, ComponentType>();
let nextId = 0;
const log = logger('ecs');

function register<T>(
  name: string,
  create: () => T,
  serializer: ComponentSerializer<T> | undefined,
  isTag: boolean,
): ComponentType<T> {
  if (byName.has(name)) log.warn(`component "${name}" defined again; the new type replaces it`);
  const type: ComponentType<T> = Object.freeze({ id: nextId++, name, create, serializer, isTag });
  byName.set(name, type as ComponentType);
  return type;
}

export function defineComponent<T extends object>(
  name: string,
  create: () => T,
  serializer?: ComponentSerializer<T>,
): ComponentType<T> {
  return register(name, create, serializer, false);
}

const EMPTY: Readonly<Record<string, never>> = Object.freeze({});

export function defineTag(name: string): Tag {
  return register(name, () => EMPTY, undefined, true);
}

export function componentByName(name: string): ComponentType | undefined {
  return byName.get(name);
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Writes `data` into `target` in place: plain objects merge key by key, anything else
 * replaces with a copy. Unlike `deepMerge` it keeps the target's own objects (class instances, typed
 * arrays) where `data` holds plain objects for them.
 */
export function assignDeep(target: Record<string, unknown>, data: Record<string, unknown>): void {
  for (const k of Object.keys(data)) {
    if (UNSAFE_KEYS.has(k)) continue;
    const v = data[k];
    if (v === undefined) continue;
    const t = target[k];
    if (isPlainObject(v) && t !== null && typeof t === 'object' && !Array.isArray(t)) {
      assignDeep(t as Record<string, unknown>, v);
    } else {
      // Copy objects and arrays, so data shared by many entities (prefabs) stays unchanged.
      target[k] = v !== null && typeof v === 'object' ? structuredClone(v) : v;
    }
  }
}

/** A fresh value of `type` with `data` applied: through its serializer, or `assignDeep`. */
export function createValue<T>(type: ComponentType<T>, data?: unknown): T {
  const value = type.create();
  if (data === undefined || data === true || type.isTag) return value;
  if (type.serializer) type.serializer.deserialize(data, value);
  else if (isPlainObject(data)) assignDeep(value as Record<string, unknown>, data);
  else throw new TypeError(`component "${type.name}" needs an object, got ${JSON.stringify(data)}`);
  return value;
}
