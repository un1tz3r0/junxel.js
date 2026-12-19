import { describe, expect, it } from 'vitest';
import {
  EntityAllocator,
  MAX_ENTITIES,
  NO_ENTITY,
  SparseSet,
  entityGeneration,
  entityIndex,
} from 'junxel/ecs';

describe('EntityAllocator', () => {
  it('packs index and generation, and never hands out 0', () => {
    const a = new EntityAllocator();
    const e = a.create();
    expect(e).not.toBe(NO_ENTITY);
    expect(entityIndex(e)).toBe(0);
    expect(entityGeneration(e)).toBe(1);
  });

  it('reuses slots with a new generation, so stale handles stay dead', () => {
    const a = new EntityAllocator();
    const e = a.create();
    expect(a.destroy(e)).toBe(true);
    expect(a.destroy(e)).toBe(false);
    const f = a.create();
    expect(entityIndex(f)).toBe(entityIndex(e));
    expect(f).not.toBe(e);
    expect(a.isAlive(e)).toBe(false);
    expect(a.isAlive(f)).toBe(true);
    expect(a.count).toBe(1);
  });

  it('wraps generations past 12 bits, skipping 0', () => {
    const a = new EntityAllocator();
    let e = a.create();
    for (let i = 0; i < 4095; i++) {
      a.destroy(e);
      e = a.create();
    }
    expect(entityGeneration(e)).toBe(1);
    expect(e).toBeLessThan(MAX_ENTITIES * 4096);
    expect([...a.alive()]).toEqual([e]);
  });

  it('grows past its initial capacity', () => {
    const a = new EntityAllocator();
    const all = Array.from({ length: 5000 }, () => a.create());
    expect(new Set(all).size).toBe(5000);
    expect(all.every((e) => a.isAlive(e))).toBe(true);
  });
});

describe('SparseSet', () => {
  it('adds, replaces, gets and swap-removes in O(1)', () => {
    const a = new EntityAllocator();
    const [e1, e2, e3] = [a.create(), a.create(), a.create()];
    const s = new SparseSet<string>();
    s.set(e1, 'a');
    s.set(e2, 'b');
    s.set(e3, 'c');
    s.set(e2, 'B');
    expect(s.size).toBe(3);
    expect(s.delete(e1)).toBe('a');
    expect(s.delete(e1)).toBeUndefined();
    expect(s.entities).toEqual([e3, e2]);
    expect(s.get(e2)).toBe('B');
    expect(s.at(e3)).toBe('c');
    expect(s.has(e1)).toBe(false);
  });

  it('does not mistake a stale handle for the slot’s new entity', () => {
    const a = new EntityAllocator();
    const old = a.create();
    const s = new SparseSet<number>();
    s.set(old, 1);
    s.delete(old);
    a.destroy(old);
    const fresh = a.create();
    s.set(fresh, 2);
    expect(s.has(old)).toBe(false);
    expect(s.get(old)).toBeUndefined();
    expect(s.get(fresh)).toBe(2);
  });

  it('handles entities beyond its initial sparse size', () => {
    const s = new SparseSet<number>();
    const e = 1 * MAX_ENTITIES + 100_000;
    s.set(e, 7);
    expect(s.get(e)).toBe(7);
    s.clear();
    expect(s.has(e)).toBe(false);
    expect(s.size).toBe(0);
  });
});
