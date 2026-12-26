import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetError, AssetLoader, type AssetLoaderOptions } from 'junxel/assets';
import { addLogSink, consoleSink, removeLogSink } from 'junxel/core';

const BASE = 'http://localhost/assets/';

/** A loader over in-memory files; `fetched` lists the requested paths. */
function setup(files: Record<string, unknown>, opts: AssetLoaderOptions = {}) {
  const fetched: string[] = [];
  const assets = new AssetLoader({
    base: 'assets',
    fetch: async (url) => {
      const path = url.replace(BASE, '');
      fetched.push(path);
      if (!(path in files)) return new Response('', { status: 404, statusText: 'Not Found' });
      const body = files[path];
      return body instanceof Response ? body.clone() : Response.json(body);
    },
    ...opts,
  });
  return { assets, fetched };
}

afterEach(() => vi.unstubAllGlobals());

describe('AssetLoader', () => {
  it('fetches a file once and shares the value between spellings of its path', async () => {
    const { assets, fetched } = setup({ 'a/b.json': { x: 1 } });
    const [one, two] = await assets.loadAll(['a/b.json', './a/../a/b.json']);
    expect(one).toEqual({ x: 1 });
    expect(two).toBe(one);
    expect(await assets.load('a/b.json')).toBe(one);
    expect(assets.get('a/b.json')).toBe(one);
    expect(assets.has('a/b.json')).toBe(true);
    expect(fetched).toEqual(['a/b.json']);
  });

  it('fetches renamed files from their mapped URL', async () => {
    const { assets, fetched } = setup(
      { 'http://localhost/dist/x-1a2b.json': 7 },
      { files: { './x.json': '/dist/x-1a2b.json' } },
    );
    expect(await assets.load('x.json')).toBe(7);
    expect(fetched).toEqual(['http://localhost/dist/x-1a2b.json']);
  });

  it('names the file in errors, and tries again after a failure', async () => {
    const files: Record<string, unknown> = {
      'page.json': new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
      'bad.json': new Response('{'),
    };
    const { assets } = setup(files);
    await expect(assets.load('late.json')).rejects.toThrow('late.json: HTTP 404 Not Found');
    await expect(assets.load('page.json')).rejects.toThrow(/page\.json: not found/);
    await expect(assets.load('bad.json')).rejects.toThrow(/^bad\.json: /);
    await expect(assets.load('song.xyz')).rejects.toThrow(/song\.xyz: no importer .*json/);
    files['late.json'] = 1;
    expect(await assets.load('late.json')).toBe(1);
  });

  it('loadAll reports every failure after the rest have loaded', async () => {
    const { assets } = setup({ 'ok.json': 1 });
    const err = await assets.loadAll(['x.json', 'ok.json', 'y.json']).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AssetError);
    expect((err as Error).message).toMatch(/2 assets[^]*x\.json[^]*y\.json/);
    expect(assets.has('ok.json')).toBe(true);
  });

  it('loadOptional gives undefined and warns once', async () => {
    const { assets } = setup({});
    const warnings: unknown[] = [];
    removeLogSink(consoleSink);
    const off = addLogSink((r) => warnings.push(r.args[0]));
    expect(await assets.loadOptional('hero.png')).toBeUndefined();
    expect(await assets.loadOptional('hero.png')).toBeUndefined();
    off();
    addLogSink(consoleSink);
    expect(warnings).toEqual(['hero.png: HTTP 404 Not Found']);
  });

  it('loads dependencies relative to the file, and counts them in the progress', async () => {
    const { assets } = setup({ 'maps/one.map': { tiles: '../tiles/t.json' }, 'tiles/t.json': 5 });
    assets.importers.register('.MAP', {
      import: async (ctx) => ctx.load(((await ctx.json()) as { tiles: string }).tiles),
    });
    const seen: string[] = [];
    assets.events.on('progress', (p) => seen.push(`${p.path} ${p.done}/${p.total}`));
    assets.events.on('idle', () => seen.push('idle'));
    expect(await assets.load('maps/one.map')).toBe(5);
    expect(seen).toEqual([
      'maps/one.map 0/1',
      'tiles/t.json 0/2',
      'tiles/t.json 1/2',
      'maps/one.map 2/2',
      'idle',
    ]);
  });

  it('rejects dependency cycles instead of waiting forever', async () => {
    const { assets } = setup({ 'a.ref': 'b.ref', 'b.ref': 'a.ref', 'self.ref': 'self.ref' });
    assets.importers.register('ref', {
      import: async (ctx) => ctx.load((await ctx.json()) as string),
    });
    const both = await Promise.allSettled([assets.load('a.ref'), assets.load('b.ref')]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    await expect(assets.load('self.ref')).rejects.toThrow(/cycle/);
  });

  it('prefers the longest matching extension', async () => {
    const { assets } = setup({ 'hero.anim.json': 1, 'hero.json': 1 });
    assets.importers.register('anim.json', { import: () => 'anim' });
    expect(await assets.loadAll(['hero.anim.json', 'hero.json'])).toEqual(['anim', 1]);
  });

  it('decodes images and closes them on unload', async () => {
    const image = { close: vi.fn() };
    vi.stubGlobal('createImageBitmap', async () => image);
    const { assets } = setup({ 'hero.png': new Response('png') });
    expect(await assets.load('hero.png')).toBe(image);
    expect(assets.unload('hero.png')).toBe(true);
    expect(assets.unload('hero.png')).toBe(false);
    expect(image.close).toHaveBeenCalledOnce();
    expect(assets.get('hero.png')).toBeUndefined();
  });

  it('cancels a load that is unloaded, and frees what it still produces', async () => {
    const { assets } = setup({});
    const dispose = vi.fn();
    let finish = (_: string) => {};
    assets.importers.register('slow', {
      import: () => new Promise<string>((r) => (finish = r)),
      dispose,
    });
    const loading = assets.load('x.slow');
    assets.clear();
    await expect(loading).rejects.toThrow('x.slow: unloaded while loading');
    finish('late');
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledWith('late'));
    expect(assets.has('x.slow')).toBe(false);
  });

  it('survives a listener that throws', async () => {
    const { assets } = setup({ 'a.json': 1 });
    removeLogSink(consoleSink);
    assets.events.on('loaded', () => {
      throw new Error('listener');
    });
    expect(await assets.load('a.json')).toBe(1);
    addLogSink(consoleSink);
  });
});
