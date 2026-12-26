/**
 * The engine object: one game's configuration, world, assets, registries and plugins
 * (docs/SPEC.md §19).
 *
 * ```ts
 * const engine = await createEngine(manifest, {
 *   query: location.search,
 *   plugins: import.meta.glob('./scripts/*.ts'),
 * });
 * engine.use(myPlugin);
 * await engine.start();
 * engine.world.spawn('player');
 * ```
 */
import type { ImportFn, Importer } from './assets/importer';
import { AssetLoader, type AssetLoaderOptions } from './assets/loader';
import { EventBus } from './core/events';
import { logger } from './core/log';
import { Rng } from './core/rng';
import { World } from './ecs/world';
import { type EngineConfig, type Manifest, ManifestError, resolveManifest } from './manifest';
import { type Plugin, PluginHost, type PluginSource, loadPlugin } from './plugins/plugin';
import { type Registries, createRegistries } from './plugins/registries';

/** Plugins and games add their own events by declaring this interface again. */
export interface EngineEvents {
  /** `start` has finished: prefabs are loaded and plugins are ready. */
  started: void;
  /** `dispose` was called. Everything is still usable. */
  disposing: void;
}

export type EngineState = 'created' | 'starting' | 'started' | 'failed' | 'disposed';

export interface EngineOptions extends Pick<AssetLoaderOptions, 'files' | 'fetch'> {
  /** The page's query string, for overrides such as `?debug=1`. Default: none. */
  query?: string | URLSearchParams;
  /** Code for the plugins the manifest names. */
  plugins?: Readonly<Record<string, PluginSource>>;
}

const log = logger('engine');

export class Engine {
  readonly events = new EventBus<EngineEvents>();
  readonly world = new World();
  readonly registries: Registries = createRegistries();
  readonly plugins = new PluginHost(this);
  readonly assets: AssetLoader;
  /** The root random stream. Subsystems take their own with `rng.fork(name)`. */
  readonly rng: Rng;
  private starting: Promise<void> | undefined;
  private current: EngineState = 'created';

  constructor(
    readonly config: Readonly<EngineConfig>,
    opts: Pick<EngineOptions, 'files' | 'fetch'> = {},
  ) {
    this.rng = new Rng(config.seed);
    this.assets = new AssetLoader({
      base: config.assets,
      importers: this.registries.importers,
      ...(opts.files && { files: opts.files }),
      ...(opts.fetch && { fetch: opts.fetch }),
    });
  }

  get state(): EngineState {
    return this.current;
  }

  /** Installs a plugin. Only possible before `start`. */
  use(plugin: Plugin): this {
    if (this.current !== 'created') {
      throw new Error(`plugin "${plugin.name}" added too late: the engine is ${this.current}`);
    }
    this.plugins.install(plugin);
    return this;
  }

  /** Registers an importer for a file extension: see `ImporterRegistry`. */
  registerImporter<T>(
    ext: string,
    importer: ImportFn<T> | Importer<T>,
    opts?: { replace?: boolean },
  ): () => void {
    const item = typeof importer === 'function' ? { import: importer } : importer;
    return this.registries.importers.register(ext, item as Importer, opts);
  }

  /** Loads the manifest's prefabs and runs `beforeStart` hooks. Later calls do nothing more. */
  start(): Promise<void> {
    return (this.starting ??= this.run());
  }

  /** Disposes plugins, the world and assets. The engine cannot be used afterwards. */
  dispose(): void {
    if (this.current === 'disposed') return;
    this.current = 'disposed';
    this.events.emit('disposing');
    for (const err of this.plugins.dispose()) log.error('plugin dispose failed:', err);
    this.world.dispose();
    this.assets.clear();
    this.events.clear();
  }

  private async run(): Promise<void> {
    this.assertLive();
    this.current = 'starting';
    try {
      const { prefabs } = this.config;
      const loaded = await this.assets.loadAll(prefabs);
      this.assertLive();
      loaded.forEach((json, i) => this.world.prefabs.load(json, prefabs[i]));
      await this.plugins.beforeStart();
      this.assertLive();
    } catch (err) {
      if (this.state !== 'disposed') this.current = 'failed';
      throw err;
    }
    this.current = 'started';
    this.events.emit('started');
  }

  private assertLive(): void {
    if (this.current === 'disposed') throw new Error('the engine is disposed');
  }
}

/**
 * Creates an engine from a game manifest (an object, e.g. an imported JSON file) and installs
 * the plugins it names. Call `start` on the result to load the game's data.
 */
export async function createEngine(
  manifest: Manifest | Record<string, unknown>,
  opts: EngineOptions = {},
): Promise<Engine> {
  const config = resolveManifest(manifest, opts.query, (msg) => log.warn(msg));
  const sources = config.plugins.map((name) => {
    const source = opts.plugins && Object.hasOwn(opts.plugins, name) && opts.plugins[name];
    if (source) return source;
    const known = Object.keys(opts.plugins ?? {}).join(', ') || 'none';
    throw new ManifestError(`manifest: no code for plugin "${name}" (given: ${known})`);
  });
  const plugins = await Promise.all(sources.map(loadPlugin));
  const engine = new Engine(config, opts);
  try {
    for (const plugin of plugins) engine.use(plugin);
  } catch (err) {
    engine.dispose();
    throw err;
  }
  return engine;
}
