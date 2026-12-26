/**
 * The asset loader: fetches files, runs their importer and caches the result
 * (docs/SPEC.md §2, §19).
 *
 * ```ts
 * const assets = new AssetLoader({ base: 'assets/' });
 * assets.events.on('progress', (p) => bar.set(p.done / p.total));
 * const hero = await assets.load<ImageBitmap>('sprites/hero.png');
 * assets.get('sprites/hero.png'); // the same image, without waiting
 * ```
 *
 * Paths are URLs relative to `base`. Loading a path that is loaded or on its way returns the
 * same value. A failed load is not cached, so loading it again tries again.
 */
import { EventBus, type PayloadArgs } from '../core/events';
import { logger } from '../core/log';
import { type Importer, ImporterRegistry, registerBuiltinImporters } from './importer';

export class AssetError extends Error {
  override name = 'AssetError';
}

export interface AssetProgress {
  /** The asset that just finished, or that was just requested. */
  path: string;
  /** Finished assets, failed ones included, since the loader was last idle. */
  done: number;
  failed: number;
  /** Requested assets since the loader was last idle. Grows as files request others. */
  total: number;
}

export interface AssetEvents {
  /** An asset was requested or finished. */
  progress: AssetProgress;
  loaded: { path: string; value: unknown };
  failed: { path: string; error: AssetError };
  /** Nothing is loading any more. */
  idle: void;
}

export interface AssetLoaderOptions {
  /** Folder that paths are relative to, itself relative to the page. Default: the page's. */
  base?: string;
  /**
   * Where to fetch individual paths from instead of `base`, for files a bundler renames:
   * `import.meta.glob('./prefabs/*.json', { query: '?url', import: 'default', eager: true })`.
   */
  files?: Readonly<Record<string, string>>;
  /** Default: one with the built-in importers. */
  importers?: ImporterRegistry;
  /** Replaces `fetch`, e.g. in tests. */
  fetch?: (url: string, init: { signal: AbortSignal }) => Promise<Response>;
}

interface Entry {
  readonly path: string;
  readonly importer: Importer;
  readonly abort: AbortController;
  /** Assets this one is waiting for, to detect cycles. */
  readonly waitsFor: Set<Entry>;
  promise: Promise<unknown>;
  ready: boolean;
  value: unknown;
}

const log = logger('assets');
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export class AssetLoader {
  readonly events = new EventBus<AssetEvents>();
  readonly importers: ImporterRegistry;
  /** Absolute URL of the base folder. Cache keys are absolute URLs too. */
  private readonly base: string;
  private readonly files: ReadonlyMap<string, string>;
  private readonly fetchFile: NonNullable<AssetLoaderOptions['fetch']>;
  private readonly entries = new Map<string, Entry>();
  private readonly warned = new Set<string>();
  private done = 0;
  private failed = 0;
  private total = 0;

  constructor(opts: AssetLoaderOptions = {}) {
    const page = globalThis.document?.baseURI ?? 'http://localhost/';
    this.base = new URL((opts.base ?? '').replace(/([^/])$/, '$1/'), page).href;
    this.files = new Map(
      Object.entries(opts.files ?? {}).map(([p, url]) => [this.key(p), new URL(url, page).href]),
    );
    if (opts.importers) this.importers = opts.importers;
    else registerBuiltinImporters((this.importers = new ImporterRegistry()));
    this.fetchFile = opts.fetch ?? ((url, init) => fetch(url, init));
  }

  /** Loads an asset, or returns the cached one. Rejects with an `AssetError`. */
  load<T = unknown>(path: string): Promise<T> {
    try {
      return this.request(this.key(path)).promise as Promise<T>;
    } catch (err) {
      return Promise.reject(err);
    }
  }

  /**
   * Loads several assets and waits for all of them, in the order given. If any fail, rejects
   * once the rest have finished, with one error that lists every failure.
   */
  async loadAll<T = unknown>(paths: readonly string[]): Promise<T[]> {
    const results = await Promise.allSettled(paths.map((p) => this.load<T>(p)));
    const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
      throw new AssetError(
        `${errors.length} assets failed to load:\n${errors.map((e) => `- ${message(e)}`).join('\n')}`,
        { cause: new AggregateError(errors) },
      );
    }
    return results.map((r) => (r as PromiseFulfilledResult<T>).value);
  }

  /**
   * Like `load`, but a failure gives `undefined` and one warning per path. For art, which may
   * be missing (docs/ASSETS.md §10).
   */
  async loadOptional<T = unknown>(path: string): Promise<T | undefined> {
    try {
      return await this.load<T>(path);
    } catch (err) {
      if (!this.warned.has(path)) log.warn(message(err));
      this.warned.add(path);
      return undefined;
    }
  }

  /** The asset if it has finished loading. */
  get<T = unknown>(path: string): T | undefined {
    return this.entries.get(this.key(path))?.value as T | undefined;
  }

  has(path: string): boolean {
    return this.entries.get(this.key(path))?.ready ?? false;
  }

  /**
   * Drops an asset and frees its resources, or cancels it if it is still loading. Assets it
   * loaded itself stay. Returns false if it was neither loaded nor loading.
   */
  unload(path: string): boolean {
    const key = this.key(path);
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.entries.delete(key);
    if (entry.ready) entry.importer.dispose?.(entry.value);
    else entry.abort.abort(new AssetError(`${entry.path}: unloaded while loading`));
    return true;
  }

  /** Unloads everything. */
  clear(): void {
    for (const key of [...this.entries.keys()]) this.unload(key);
  }

  private key(path: string, from = this.base): string {
    try {
      return new URL(path, from).href;
    } catch (err) {
      throw new AssetError(`"${path}" is not a valid asset path`, { cause: err });
    }
  }

  private request(key: string): Entry {
    const cached = this.entries.get(key);
    if (cached) return cached;
    const path = key.startsWith(this.base) ? key.slice(this.base.length) : key;
    const importer = this.importers.match(new URL(key).pathname.split('/').at(-1)!);
    if (!importer) {
      throw new AssetError(
        `${path}: no importer for this file type (known: ${this.importers.names.join(', ')})`,
      );
    }
    const entry: Entry = {
      path,
      importer,
      abort: new AbortController(),
      waitsFor: new Set(),
      promise: Promise.resolve(),
      ready: false,
      value: undefined,
    };
    this.entries.set(key, entry);
    if (this.done === this.total) this.done = this.failed = this.total = 0;
    this.total++;
    entry.promise = this.run(key, entry);
    this.notify('progress', this.progress(path));
    return entry;
  }

  private async run(key: string, entry: Entry): Promise<unknown> {
    const { path, importer, abort } = entry;
    const { signal } = abort;
    let error: AssetError | undefined;
    try {
      const value = await this.import(key, entry);
      if (signal.aborted) {
        importer.dispose?.(value);
        throw signal.reason;
      }
      entry.value = value;
      entry.ready = true;
    } catch (err) {
      const cause: unknown = signal.aborted ? signal.reason : err;
      error =
        cause instanceof AssetError && cause.message.startsWith(`${path}: `)
          ? cause
          : new AssetError(`${path}: ${message(cause)}`, { cause });
      if (this.entries.get(key) === entry) this.entries.delete(key);
      this.failed++;
    }
    this.done++;
    if (error) this.notify('failed', { path, error });
    else this.notify('loaded', { path, value: entry.value });
    this.notify('progress', this.progress(path));
    if (this.done === this.total) this.notify('idle');
    if (error) throw error;
    return entry.value;
  }

  private async import(key: string, entry: Entry): Promise<unknown> {
    const { path, importer, abort } = entry;
    const { signal } = abort;
    const get = async () => {
      const res = await this.fetchFile(this.files.get(key) ?? key, { signal });
      if (!res.ok) throw new AssetError(`${path}: HTTP ${res.status} ${res.statusText}`.trim());
      // Single-page app servers answer a missing file with index.html and status 200.
      if (res.headers.get('content-type')?.startsWith('text/html') && !/\.html?$/i.test(path)) {
        throw new AssetError(`${path}: not found (the server sent an HTML page)`);
      }
      return res;
    };
    // An importer may ignore the signal, so an unload has to end the wait by itself.
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
    });
    const work = (async () =>
      importer.import({
        path,
        signal,
        fetch: get,
        json: async () => (await get()).json() as Promise<unknown>,
        load: <T>(rel: string) => this.loadFrom<T>(entry, this.key(rel, key)),
      }))();
    try {
      return await Promise.race([work, aborted]);
    } catch (err) {
      // The import may still finish after an unload: free what it made.
      if (signal.aborted) work.then((v) => importer.dispose?.(v)).catch(() => {});
      throw err;
    }
  }

  private async loadFrom<T>(parent: Entry, key: string): Promise<T> {
    const child = this.request(key);
    if (!child.ready && reaches(child, parent)) {
      throw new AssetError(`${parent.path}: "${child.path}" is waiting for this file (a cycle)`);
    }
    parent.waitsFor.add(child);
    try {
      return (await child.promise) as T;
    } finally {
      parent.waitsFor.delete(child);
    }
  }

  private progress(path: string): AssetProgress {
    return { path, done: this.done, failed: this.failed, total: this.total };
  }

  /** Emits an event. A listener that throws must not make the asset fail. */
  private notify<K extends keyof AssetEvents>(type: K, ...args: PayloadArgs<AssetEvents[K]>): void {
    try {
      this.events.emit(type, ...args);
    } catch (err) {
      log.error(`"${type}" listener failed:`, err);
    }
  }
}

/** Whether `from` is `to` or waits for it, directly or through others. */
function reaches(from: Entry, to: Entry): boolean {
  if (from === to) return true;
  for (const next of from.waitsFor) if (reaches(next, to)) return true;
  return false;
}
