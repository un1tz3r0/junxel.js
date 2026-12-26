/**
 * Importers turn a fetched file into a value the engine uses (docs/SPEC.md §19).
 *
 * ```ts
 * engine.registerImporter('ldtk', async (ctx) => {
 *   const map = await ctx.json();
 *   const tiles = await ctx.load<ImageBitmap>(map.tileset); // relative to this file
 *   return compile(map, tiles);
 * });
 * ```
 */
import { Registry } from '../plugins/registry';

export interface ImportContext {
  /** The file's path relative to the asset base, or its full URL if it is outside it. */
  readonly path: string;
  /** Aborted if the asset is unloaded while it loads. */
  readonly signal: AbortSignal;
  /** Fetches the file. Rejects if it is missing. */
  fetch(): Promise<Response>;
  /** Fetches the file and parses it as JSON. */
  json(): Promise<unknown>;
  /** Loads another asset by a path relative to this one, through the shared cache. */
  load<T = unknown>(path: string): Promise<T>;
}

export type ImportFn<T = unknown> = (ctx: ImportContext) => T | Promise<T>;

export interface Importer<T = unknown> {
  import: ImportFn<T>;
  /** Frees the value's resources when the asset is unloaded. */
  dispose?(value: T): void;
}

/**
 * Importers by file extension, without the leading dot and in any case. An extension may have
 * several parts: `anim.json` is chosen over `json` for `hero.anim.json`.
 */
export class ImporterRegistry extends Registry<Importer> {
  constructor() {
    super('importer');
  }

  override register(ext: string, item: Importer, opts?: { replace?: boolean }): () => void {
    return super.register(ext.replace(/^\./, '').toLowerCase(), item, opts);
  }

  /** The importer with the longest extension that matches the file name. */
  match(fileName: string): Importer | undefined {
    const parts = fileName.toLowerCase().split('.');
    for (let i = 1; i < parts.length; i++) {
      const found = this.find(parts.slice(i).join('.'));
      if (found) return found;
    }
    return undefined;
  }
}

export const jsonImporter: Importer = { import: (ctx) => ctx.json() };

/** Decodes to an `ImageBitmap` with the file's exact colours: no profile, straight alpha. */
export const imageImporter: Importer<ImageBitmap> = {
  import: async (ctx) => {
    const blob = await (await ctx.fetch()).blob();
    return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  },
  dispose: (image) => image.close(),
};

export function registerBuiltinImporters(importers: ImporterRegistry): void {
  importers.register('json', jsonImporter);
  for (const ext of ['png', 'webp', 'jpg', 'jpeg']) {
    importers.register(ext, imageImporter as Importer);
  }
}
