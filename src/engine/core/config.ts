/**
 * Settings: typed defaults, deep-merged with the game manifest, then with URL query
 * overrides (docs/SPEC.md §3).
 *
 * ```ts
 * const defaults = { renderer: 'webgl', debug: false, render: { scale: 0 } };
 * const cfg = resolveConfig(defaults, {
 *   manifest: { render: { scale: 3 } },
 *   query: location.search, // ?renderer=canvas&debug=1&render.scale=2
 * });
 * // { renderer: 'canvas', debug: true, render: { scale: 2 } }
 * ```
 *
 * Merge rules: plain objects merge key by key; anything else (arrays, class instances,
 * functions) replaces the value below it; `undefined` leaves the value below unchanged.
 * Inputs are never modified.
 *
 * The query string is written by whoever builds the URL, so it is checked against the
 * defaults: only keys that exist there can be set, and each value is converted to the type
 * of its default (`1`, `true`, `yes`, `on` or an empty value mean `true` for a boolean).
 * Values that do not convert, keys that do not exist, and keys that name an object or array
 * are ignored and reported.
 */

/** `T` with every property optional, recursively through plain objects. */
export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> | undefined }
    : T;

/** True for `{}`-style objects and `Object.create(null)` objects. */
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

/** Keys that could change an object's prototype if merged. They are always skipped. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * `base` with each layer merged over it in order. Returns a new object: plain objects are
 * copied, while arrays and class instances are shared with the inputs.
 */
export function deepMerge<T>(base: T, ...layers: (DeepPartial<T> | undefined)[]): T {
  let out = mergeTwo(base, undefined);
  for (const layer of layers) out = mergeTwo(out, layer);
  return out as T;
}

function mergeTwo(base: unknown, over: unknown): unknown {
  if (over === undefined) return isPlainObject(base) ? mergeTwo({}, base) : base;
  if (!isPlainObject(over)) return over;
  const below = isPlainObject(base) ? base : {};
  const out: Record<string, unknown> = {};
  // Keys keep their order from `base`; new keys from `over` follow.
  for (const k of Object.keys(below)) {
    if (!UNSAFE_KEYS.has(k))
      out[k] = mergeTwo(below[k], Object.hasOwn(over, k) ? over[k] : undefined);
  }
  for (const k of Object.keys(over)) {
    if (!UNSAFE_KEYS.has(k) && !Object.hasOwn(below, k)) out[k] = mergeTwo(undefined, over[k]);
  }
  return out;
}

export interface QueryOverrides<T> {
  overrides: DeepPartial<T>;
  /** Parameters that were not applied, with the reason, e.g. `"foo: unknown setting"`. */
  ignored: string[];
}

/**
 * Reads settings from a query string. Nested settings use dots: `render.scale=2`.
 * `prefix`, if given, limits this to parameters that start with it (`prefix: 'jx.'` reads
 * `jx.debug=1`) so a page can keep its own parameters.
 */
export function queryOverrides<T extends object>(
  defaults: T,
  query: string | URLSearchParams,
  prefix = '',
): QueryOverrides<T> {
  const params = typeof query === 'string' ? new URLSearchParams(query) : query;
  const overrides: Record<string, unknown> = {};
  const ignored: string[] = [];
  for (const [rawKey, raw] of params) {
    if (!rawKey.startsWith(prefix)) continue;
    const key = rawKey.slice(prefix.length);
    const path = key.split('.');
    let def: unknown = defaults;
    let ok = true;
    for (const part of path) {
      if (UNSAFE_KEYS.has(part) || !isPlainObject(def) || !Object.hasOwn(def, part)) {
        ok = false;
        break;
      }
      def = def[part];
    }
    if (!ok) {
      ignored.push(`${rawKey}: unknown setting`);
      continue;
    }
    const value = convert(raw, def);
    if (value === undefined) {
      ignored.push(`${rawKey}: cannot set ${describe(def)} from "${raw}"`);
      continue;
    }
    let node = overrides;
    for (let i = 0; i < path.length - 1; i++) {
      const part = path[i]!;
      const child = node[part];
      if (isPlainObject(child)) node = child;
      else node = node[part] = {};
    }
    node[path[path.length - 1]!] = value;
  }
  return { overrides: overrides as DeepPartial<T>, ignored };
}

function convert(raw: string, def: unknown): unknown {
  switch (typeof def) {
    case 'boolean': {
      const s = raw.trim().toLowerCase();
      if (s === '' || s === '1' || s === 'true' || s === 'yes' || s === 'on') return true;
      if (s === '0' || s === 'false' || s === 'no' || s === 'off') return false;
      return undefined;
    }
    case 'number': {
      const n = Number(raw);
      return raw.trim() !== '' && Number.isFinite(n) ? n : undefined;
    }
    case 'string':
      return raw;
    default:
      // Objects, arrays, null and functions cannot be set from a query string.
      return undefined;
  }
}

function describe(def: unknown): string {
  if (Array.isArray(def)) return 'a list';
  if (def === null) return 'a null setting';
  return typeof def === 'object' ? 'a group of settings' : `a ${typeof def}`;
}

export interface ResolveOptions<T> {
  /** The game manifest's settings. */
  manifest?: DeepPartial<T> | undefined;
  /** The page's query string, e.g. `location.search`. */
  query?: string | URLSearchParams | undefined;
  /** Only read query parameters with this prefix. */
  queryPrefix?: string;
  /** Called with each ignored query parameter. Default: none. */
  onIgnored?: (message: string) => void;
}

/** Defaults, then the manifest, then the query string. Returns a new object. */
export function resolveConfig<T extends object>(defaults: T, opts: ResolveOptions<T> = {}): T {
  let query: DeepPartial<T> | undefined;
  if (opts.query !== undefined) {
    // Check query keys against what the manifest produced, so a manifest may add settings.
    const base = deepMerge(defaults, opts.manifest);
    const q = queryOverrides(base, opts.query, opts.queryPrefix);
    for (const msg of q.ignored) opts.onIgnored?.(msg);
    query = q.overrides;
  }
  return deepMerge(defaults, opts.manifest, query);
}
