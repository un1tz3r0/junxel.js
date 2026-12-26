import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CONFIG,
  type EngineOptions,
  Registry,
  Rng,
  addLogSink,
  consoleSink,
  createEngine,
  defineComponent,
  definePlugin,
  removeLogSink,
  resolveManifest,
} from 'junxel';

const Health = defineComponent('EngineTest.Health', () => ({ max: 1 }));

const serve =
  (files: Record<string, unknown>): NonNullable<EngineOptions['fetch']> =>
  async (url) => {
    const path = url.replace('http://localhost/assets/', '');
    return path in files ? Response.json(files[path]) : new Response('', { status: 404 });
  };

let logged: string[];
let off: () => void;
beforeEach(() => {
  logged = [];
  removeLogSink(consoleSink);
  off = addLogSink((r) => logged.push(r.args.map(String).join(' ')));
});
afterEach(() => {
  off();
  addLogSink(consoleSink);
});

describe('resolveManifest', () => {
  it('fills in the defaults', () => {
    const cfg = resolveManifest({ title: 'T', resolution: [320, 180], scenes: { entry: 'title' } });
    expect(cfg).toEqual({
      ...DEFAULT_CONFIG,
      title: 'T',
      resolution: [320, 180],
      scenes: { entry: 'title' },
    });
  });

  it('lists every problem at once', () => {
    expect(() =>
      resolveManifest({ tickRate: 0, resolution: [384], layers: ['a', 'a'], prefabs: 'prefabs/' }),
    ).toThrow(/"resolution" must be .*"tickRate" must be .*"layers" must be .*"prefabs" must be/);
  });

  it('reports unknown keys but not $schema', () => {
    const ignored: string[] = [];
    resolveManifest({ $schema: 'x', tickrate: 30 }, undefined, (m) => ignored.push(m));
    expect(ignored).toEqual([expect.stringContaining('unknown setting "tickrate"')]);
  });

  it('lets the query change safe settings only, and drops invalid values', () => {
    const ignored: string[] = [];
    const cfg = resolveManifest(
      { settings: { lives: 3 }, tickRate: 30 },
      '?debug=1&renderer=canvas&settings.lives=9&tickRate=-1&assets=https://evil.example/',
      (m) => ignored.push(m),
    );
    expect(cfg).toMatchObject({ debug: true, renderer: 'canvas', settings: { lives: 9 } });
    expect(cfg.tickRate).toBe(30);
    expect(cfg.assets).toBe('assets/');
    expect(ignored).toEqual([
      'query: assets: unknown setting',
      'query: "tickRate" must be a number above 0',
    ]);
  });
});

describe('Registry', () => {
  it('rejects taken and unknown names, and unregisters only its own entry', () => {
    const r = new Registry<number>('brain');
    const removeFirst = r.register('patrol', 1);
    expect(() => r.register('patrol', 2)).toThrow(/brain "patrol" already registered/);
    r.register('patrol', 2, { replace: true });
    removeFirst();
    expect(r.get('patrol')).toBe(2);
    expect(() => r.get('chase')).toThrow('unknown brain "chase" (known: patrol)');
  });
});

describe('createEngine', () => {
  it('loads prefabs, then runs plugin hooks in order', async () => {
    const calls: string[] = [];
    const plugin = (name: string) =>
      definePlugin({
        name,
        install: () => void calls.push(`${name} install`),
        beforeStart: async (e) => {
          await Promise.resolve();
          calls.push(`${name} start ${e.world.prefabs.ids.join()}`);
        },
        dispose: () => void calls.push(`${name} dispose`),
      });
    const engine = await createEngine(
      { prefabs: ['p.json'], plugins: ['./a.ts', 'b'], seed: 's' },
      {
        fetch: serve({ 'p.json': [{ id: 'crate', components: { [Health.name]: { max: 4 } } }] }),
        plugins: { b: { default: plugin('b') }, './a.ts': async () => ({ default: plugin('a') }) },
      },
    );
    engine.use(plugin('c')).events.on('started', () => calls.push('started'));
    expect(engine.state).toBe('created');
    await Promise.all([engine.start(), engine.start()]);
    expect(engine.state).toBe('started');
    expect(engine.world.get(engine.world.spawn('crate'), Health)).toEqual({ max: 4 });
    expect(engine.rng.uint32()).toBe(new Rng('s').uint32());
    engine.dispose();
    engine.dispose();
    expect(engine.world.count).toBe(0);
    expect(calls).toEqual([
      ...['a install', 'b install', 'c install'],
      ...['a start crate', 'b start crate', 'c start crate', 'started'],
      ...['c dispose', 'b dispose', 'a dispose'],
    ]);
  });

  it('uses importers from plugins', async () => {
    const engine = await createEngine({}, { fetch: serve({ 'a.lvl': { n: 2 } }) });
    engine.use({
      name: 'levels',
      install: (e) => {
        e.registerImporter('lvl', async (ctx) => ((await ctx.json()) as { n: number }).n * 2);
      },
    });
    expect(await engine.assets.load('a.lvl')).toBe(4);
  });

  it('rejects unknown, duplicate, async and late plugins', async () => {
    await expect(createEngine({ plugins: ['x'] }, { plugins: {} })).rejects.toThrow(
      'no code for plugin "x" (given: none)',
    );
    const engine = await createEngine({});
    engine.use({ name: 'a' });
    expect(() => engine.use({ name: 'a' })).toThrow(/already installed/);
    expect(() => engine.use({ name: 'b', install: async () => {} })).toThrow(/synchronous/);
    await engine.start();
    expect(() => engine.use({ name: 'c' })).toThrow(/too late: the engine is started/);
  });

  it('fails to start when a prefab file is missing or malformed', async () => {
    const missing = await createEngine({ prefabs: ['no.json'] }, { fetch: serve({}) });
    await expect(missing.start()).rejects.toThrow('no.json: HTTP 404');
    expect(missing.state).toBe('failed');
    const bad = await createEngine({ prefabs: ['b.json'] }, { fetch: serve({ 'b.json': {} }) });
    await expect(bad.start()).rejects.toThrow(/b\.json: "id" must be/);
  });

  it('can be disposed while starting, and disposes every plugin when one throws', async () => {
    const engine = await createEngine({ prefabs: ['p.json'] }, { fetch: serve({ 'p.json': [] }) });
    const dispose = vi.fn();
    engine.use({ name: 'ok', dispose }).use({
      name: 'broken',
      dispose() {
        throw new Error('boom');
      },
    });
    const starting = engine.start();
    engine.dispose();
    await expect(starting).rejects.toThrow(/unloaded|disposed/);
    expect(engine.state).toBe('disposed');
    expect(dispose).toHaveBeenCalledOnce();
    expect(logged).toEqual([expect.stringContaining('boom')]);
  });
});
