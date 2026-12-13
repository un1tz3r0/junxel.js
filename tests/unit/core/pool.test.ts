import { describe, expect, it } from 'vitest';
import { Pool } from 'junxel/core';

class Thing {
  value = 0;
}

describe('Pool', () => {
  it('reuses released objects and resets them', () => {
    const pool = new Pool({ create: () => new Thing(), reset: (t) => (t.value = 0) });
    const a = pool.acquire();
    a.value = 5;
    pool.release(a);
    const b = pool.acquire();
    expect(b).toBe(a);
    expect(b.value).toBe(0);
    expect(pool.total).toBe(1);
  });

  it('counts objects in use, free and created', () => {
    const pool = new Pool({ create: () => new Thing(), initial: 3 });
    expect([pool.inUse, pool.available, pool.total]).toEqual([0, 3, 3]);
    const items = [pool.acquire(), pool.acquire(), pool.acquire(), pool.acquire()];
    expect([pool.inUse, pool.available, pool.total]).toEqual([4, 0, 4]);
    pool.releaseAll(items);
    expect(items).toHaveLength(0);
    expect([pool.inUse, pool.available, pool.total]).toEqual([0, 4, 4]);
  });

  it('keeps at most maxFree objects', () => {
    const pool = new Pool({ create: () => new Thing(), maxFree: 2 });
    const items = [pool.acquire(), pool.acquire(), pool.acquire()];
    pool.releaseAll(items);
    expect(pool.available).toBe(2);
    pool.prewarm(10);
    expect(pool.available).toBe(2);
  });

  it('detects double releases and foreign objects in debug mode', () => {
    const pool = new Pool({ create: () => new Thing(), debug: true });
    const a = pool.acquire();
    pool.release(a);
    expect(() => pool.release(a)).toThrow(/twice/);
    expect(() => pool.release(new Thing())).toThrow(/not created by this pool/);
    // An object dropped past maxFree or by clear() is forgotten, not "released twice".
    pool.clear();
    expect(() => pool.release(a)).toThrow(/not created/);
  });

  it('skips the checks when debug is off', () => {
    const pool = new Pool({ create: () => new Thing(), debug: false });
    expect(() => pool.release(new Thing())).not.toThrow();
  });
});
