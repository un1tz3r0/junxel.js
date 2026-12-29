/**
 * The game manifest: the settings that turn the engine into a particular game
 * (docs/SPEC.md §19).
 */
import {
  type DeepPartial,
  deepMerge,
  isPlainObject,
  queryOverrides,
  resolveConfig,
} from './core/config';
import type { Seed } from './core/rng';

/** Default low-resolution render target size, in game pixels (docs/SPEC.md §8). */
export const DEFAULT_RESOLUTION = Object.freeze({ width: 384, height: 216 });

/** Every engine setting. Paths are relative to `assets`. */
export interface EngineConfig {
  title: string;
  /** Game resolution as `[width, height]`, in game pixels. */
  resolution: readonly [number, number];
  /** Scale to the window by whole numbers only, or to whatever fits. */
  pixelScale: 'integer' | 'fit';
  /** `auto`, or a name from the renderer registry. */
  renderer: string;
  /** Simulation ticks per second. */
  tickRate: number;
  seed: Seed;
  debug: boolean;
  /** Folder with the game's files, relative to the page. */
  assets: string;
  /** Render layers, back to front. */
  layers: readonly string[];
  collisionLayers: readonly string[];
  palette: string | null;
  input: string | null;
  /** JSON files, each with one definition or a list of them. */
  prefabs: readonly string[];
  materials: readonly string[];
  emitters: readonly string[];
  levels: readonly string[];
  scenes: { entry: string | null };
  /** Plugins to install, by their key in `createEngine`'s `plugins` option. */
  plugins: readonly string[];
  /** Settings of the game and its plugins. The engine does not read them. */
  settings: Record<string, unknown>;
}

export type Manifest = DeepPartial<EngineConfig>;

export const DEFAULT_CONFIG: Readonly<EngineConfig> = Object.freeze({
  title: 'junxel game',
  resolution: [DEFAULT_RESOLUTION.width, DEFAULT_RESOLUTION.height] as const,
  pixelScale: 'integer',
  renderer: 'auto',
  tickRate: 60,
  seed: 0,
  debug: false,
  assets: 'assets/',
  layers: [
    'bgParallax',
    'bgTiles',
    'decorBack',
    'actors',
    'projectiles',
    'particles',
    'fgTiles',
    'decorFront',
    'fgParallax',
    'hud',
    'debug',
  ],
  collisionLayers: ['world', 'player', 'enemy', 'bullet', 'pickup', 'trigger'],
  palette: null,
  input: null,
  prefabs: [],
  materials: [],
  emitters: [],
  levels: [],
  scenes: { entry: null },
  plugins: [],
  settings: {},
});

export class ManifestError extends Error {
  override name = 'ManifestError';
}

/** Returns what a value must be, or undefined if it is that. */
type Check = (v: unknown) => string | undefined;
const must =
  (what: string, ok: (v: unknown) => boolean): Check =>
  (v) =>
    ok(v) ? undefined : what;
const isString = (v: unknown): v is string => typeof v === 'string' && v !== '';
const isSize = (v: unknown) => Number.isInteger(v) && (v as number) > 0;

const text = must('a non-empty string', isString);
const path = must('a path or null', (v) => v === null || isString(v));
const list = (what: string) =>
  must(
    `a list of ${what} without duplicates`,
    (v) => Array.isArray(v) && v.every(isString) && new Set(v).size === v.length,
  );

const CHECKS: { readonly [K in keyof EngineConfig]: Check } = {
  title: text,
  resolution: must(
    '[width, height] in whole pixels',
    (v) => Array.isArray(v) && v.length === 2 && v.every(isSize),
  ),
  pixelScale: must('"integer" or "fit"', (v) => v === 'integer' || v === 'fit'),
  renderer: text,
  tickRate: must('a number above 0', (v) => Number.isFinite(v) && (v as number) > 0),
  seed: must('a number or a string', (v) => Number.isFinite(v) || typeof v === 'string'),
  debug: must('true or false', (v) => typeof v === 'boolean'),
  assets: must('a folder path', (v) => typeof v === 'string'),
  layers: list('layer names'),
  collisionLayers: list('layer names'),
  palette: path,
  input: path,
  prefabs: list('files'),
  materials: list('files'),
  emitters: list('files'),
  levels: list('files'),
  scenes: must(
    'an object with "entry": a scene name or null',
    (v) => isPlainObject(v) && (v['entry'] === null || isString(v['entry'])),
  ),
  plugins: list('plugin names'),
  settings: must('an object', isPlainObject),
};

/**
 * The settings a query string may change. The rest name files and code to load, which a link
 * from someone else must not control.
 */
const QUERY_KEYS = [
  'pixelScale',
  'renderer',
  'tickRate',
  'seed',
  'debug',
  'scenes',
  'settings',
] as const satisfies readonly (keyof EngineConfig)[];

const isKey = (k: string): k is keyof EngineConfig => Object.hasOwn(CHECKS, k);

/**
 * The defaults with the manifest and then the query string applied. Throws a `ManifestError`
 * that lists everything wrong with the manifest. Unknown manifest keys and query parameters
 * that do not apply are passed to `onIgnored` instead.
 */
export function resolveManifest(
  manifest: Manifest | Record<string, unknown>,
  query?: string | URLSearchParams,
  onIgnored: (message: string) => void = () => {},
): EngineConfig {
  if (!isPlainObject(manifest)) throw new ManifestError('the manifest must be an object');
  const known: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(manifest)) {
    if (isKey(k)) known[k] = v;
    else if (k !== '$schema') {
      onIgnored(`manifest: unknown setting "${k}" (put the game's own under "settings")`);
    }
  }
  const config = resolveConfig<EngineConfig>(DEFAULT_CONFIG, { manifest: known as Manifest });
  const problems = Object.keys(CHECKS).flatMap((k) => {
    const want = CHECKS[k as keyof EngineConfig](config[k as keyof EngineConfig]);
    return want ? [`"${k}" must be ${want}`] : [];
  });
  if (problems.length > 0) throw new ManifestError(`manifest: ${problems.join('; ')}`);
  if (query === undefined) return config;

  const open = Object.fromEntries(QUERY_KEYS.map((k) => [k, config[k]])) as Partial<EngineConfig>;
  const { overrides, ignored } = queryOverrides(open, query);
  for (const msg of ignored) onIgnored(`query: ${msg}`);
  let out = config;
  for (const [k, v] of Object.entries(overrides)) {
    const next = deepMerge<EngineConfig>(out, { [k]: v });
    const want = CHECKS[k as keyof EngineConfig](next[k as keyof EngineConfig]);
    if (want) onIgnored(`query: "${k}" must be ${want}`);
    else out = next;
  }
  return out;
}
