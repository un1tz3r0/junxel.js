import { describe, expect, it } from 'vitest';
import { deepMerge, queryOverrides, resolveConfig } from 'junxel/core';

const defaults = {
  renderer: 'webgl' as 'webgl' | 'canvas' | 'null',
  debug: false,
  seed: 1,
  render: { scale: 0, smoothing: true, size: { width: 384, height: 216 } },
  bindings: ['a', 'b'],
};

describe('deepMerge', () => {
  it('merges plain objects, replaces arrays, skips undefined', () => {
    const out = deepMerge(
      defaults,
      { render: { scale: 3, size: { width: 320 } }, bindings: ['x'] },
      undefined,
      { debug: true, render: { smoothing: undefined } },
    );
    expect(out).toEqual({
      renderer: 'webgl',
      debug: true,
      seed: 1,
      render: { scale: 3, smoothing: true, size: { width: 320, height: 216 } },
      bindings: ['x'],
    });
  });

  it('never modifies its inputs or shares plain objects with them', () => {
    const before = structuredClone(defaults);
    const layer = { render: { size: { height: 100 } } };
    const out = deepMerge(defaults, layer);
    expect(defaults).toEqual(before);
    expect(out.render).not.toBe(defaults.render);
    expect(out.render.size).not.toBe(layer.render.size);
    expect(deepMerge(defaults)).not.toBe(defaults);
    expect(deepMerge(defaults)).toEqual(defaults);
  });

  it('keeps the key order of the base', () => {
    const out = deepMerge({ a: 1, b: 2, c: 3 }, { c: 4, a: 5 } as never);
    expect(Object.keys(out)).toEqual(['a', 'b', 'c']);
  });

  it('ignores prototype-changing keys', () => {
    const evil = JSON.parse('{"__proto__": {"polluted": true}, "constructor": {"x": 1}}') as object;
    const out = deepMerge({ a: 1 }, evil as never);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect((out as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.hasOwn(out, 'constructor')).toBe(false);
  });
});

describe('queryOverrides', () => {
  it('converts values to the type of their default', () => {
    const q = queryOverrides(
      defaults,
      '?renderer=canvas&debug=1&seed=42&render.scale=2&render.smoothing=off',
    );
    expect(q.ignored).toEqual([]);
    expect(q.overrides).toEqual({
      renderer: 'canvas',
      debug: true,
      seed: 42,
      render: { scale: 2, smoothing: false },
    });
  });

  it('treats an empty boolean value as true', () => {
    expect(queryOverrides(defaults, 'debug').overrides).toEqual({ debug: true });
  });

  it('reports unknown keys, groups, lists and bad values', () => {
    const q = queryOverrides(
      defaults,
      'nope=1&render=2&bindings=x&seed=abc&debug=maybe&render.size.depth=3&__proto__=1&toString=1',
    );
    expect(q.overrides).toEqual({});
    expect(q.ignored).toEqual([
      'nope: unknown setting',
      'render: cannot set a group of settings from "2"',
      'bindings: cannot set a list from "x"',
      'seed: cannot set a number from "abc"',
      'debug: cannot set a boolean from "maybe"',
      'render.size.depth: unknown setting',
      '__proto__: unknown setting',
      'toString: unknown setting',
    ]);
  });

  it('reads only prefixed parameters when asked', () => {
    const q = queryOverrides(defaults, 'debug=1&jx.seed=9&utm_source=x', 'jx.');
    expect(q.overrides).toEqual({ seed: 9 });
    expect(q.ignored).toEqual([]);
  });
});

describe('resolveConfig', () => {
  it('applies defaults, then the manifest, then the query', () => {
    const ignored: string[] = [];
    const cfg = resolveConfig(defaults, {
      manifest: { seed: 5, render: { scale: 3 } },
      query: new URLSearchParams('render.scale=4&bogus=1'),
      onIgnored: (m) => ignored.push(m),
    });
    expect(cfg.seed).toBe(5);
    expect(cfg.render.scale).toBe(4);
    expect(cfg.render.smoothing).toBe(true);
    expect(ignored).toEqual(['bogus: unknown setting']);
  });

  it('returns a copy of the defaults when given nothing', () => {
    const cfg = resolveConfig(defaults);
    expect(cfg).toEqual(defaults);
    expect(cfg).not.toBe(defaults);
  });
});
