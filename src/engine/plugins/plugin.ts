/**
 * Plugins (docs/SPEC.md §19).
 *
 * ```ts
 * export default definePlugin({
 *   name: 'demo.minimap',
 *   install(engine) {
 *     engine.world.addSystem(minimapSystem);
 *   },
 * });
 * ```
 */
import type { Engine } from '../engine';

export interface Plugin {
  /** Unique within the engine. */
  readonly name: string;
  /**
   * Called by `engine.use`: register systems, importers and other extensions here. It must be
   * synchronous, so that plugins install in a fixed order. Load files in `beforeStart`.
   */
  install?(engine: Engine): void;
  /** Called by `engine.start`, after the manifest's prefabs have loaded. */
  beforeStart?(engine: Engine): void | Promise<void>;
  /** Called by `engine.dispose`, last plugin first, before the world is disposed. */
  dispose?(engine: Engine): void;
}

/** Returns its argument. Gives a plugin's hooks their types without an annotation. */
export const definePlugin = (plugin: Plugin): Plugin => plugin;

/**
 * Code for the plugins a manifest names: the plugin, its module, or a function that imports
 * it, which is what `import.meta.glob('./scripts/*.ts')` gives.
 */
export type PluginSource = Plugin | PluginModule | (() => Promise<Plugin | PluginModule>);
export interface PluginModule {
  default: Plugin;
}

export async function loadPlugin(source: PluginSource): Promise<Plugin> {
  const loaded = typeof source === 'function' ? await source() : source;
  return 'default' in loaded ? loaded.default : loaded;
}

/** The installed plugins and their lifecycle. */
export class PluginHost {
  private readonly plugins = new Map<string, Plugin>();

  constructor(private readonly engine: Engine) {}

  get names(): string[] {
    return [...this.plugins.keys()];
  }

  has(name: string): boolean {
    return this.plugins.has(name);
  }

  install(plugin: Plugin): void {
    if (typeof plugin?.name !== 'string' || plugin.name === '') {
      throw new Error('a plugin needs a name');
    }
    if (this.has(plugin.name)) throw new Error(`plugin "${plugin.name}" already installed`);
    // TypeScript accepts an async function here, but nothing would wait for it.
    const result: unknown = plugin.install?.(this.engine);
    if (result instanceof Promise) {
      result.catch(() => {});
      throw new Error(`plugin "${plugin.name}": install must be synchronous; use beforeStart`);
    }
    this.plugins.set(plugin.name, plugin);
  }

  async beforeStart(): Promise<void> {
    for (const p of this.plugins.values()) await p.beforeStart?.(this.engine);
  }

  /** Disposes every plugin, even if some fail. Returns the errors. */
  dispose(): unknown[] {
    const errors: unknown[] = [];
    for (const p of [...this.plugins.values()].reverse()) {
      try {
        p.dispose?.(this.engine);
      } catch (err) {
        errors.push(err);
      }
    }
    this.plugins.clear();
    return errors;
  }
}
