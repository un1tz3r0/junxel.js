import { describe, expect, it } from 'vitest';
import { World, defineComponent, defineTag } from 'junxel/ecs';

const Pos = defineComponent('QPos', () => ({ x: 0, y: 0 }));
const Vel = defineComponent('QVel', () => ({ x: 0, y: 0 }));
const Sleeping = defineTag('QSleeping');

function setup(n: number) {
  const w = new World();
  const es = Array.from({ length: n }, (_, i) => {
    const e = w.create();
    w.add(e, Pos, { x: i });
    if (i % 2 === 0) w.add(e, Vel, { x: 1 });
    return e;
  });
  return { w, es };
}

const sorted = (it: Iterable<number>) => [...it].sort((a, b) => a - b);

describe('Query', () => {
  it('matches entities with all types and none of the excluded ones', () => {
    const { w, es } = setup(6);
    w.add(es[2]!, Sleeping);
    const q = w.query(Pos, Vel).without(Sleeping);
    expect(sorted(q)).toEqual(sorted([es[0]!, es[4]!]));
    const xs: number[] = [];
    q.forEach((_e, p, v) => xs.push(p.x + v.x));
    expect(xs.sort()).toEqual([1, 5]);
  });

  it('is cached and stays up to date', () => {
    const { w, es } = setup(4);
    const q = w.query(Pos, Vel);
    expect(w.query(Pos, Vel)).toBe(q);
    expect(q.without(Sleeping)).toBe(w.query(Pos, Vel).without(Sleeping));
    expect(q.count).toBe(2);
    w.add(es[1]!, Vel);
    w.remove(es[0]!, Pos);
    w.destroy(es[2]!);
    expect(sorted(q)).toEqual([es[1]!]);
    w.add(es[1]!, Sleeping);
    expect(q.without(Sleeping).count).toBe(0);
    expect(q.first()).toBe(es[1]);
  });

  it('skips entities removed during iteration and defers ones added', () => {
    const { w, es } = setup(10);
    const q = w.query(Pos, Vel);
    const seen: number[] = [];
    let spawned = 0;
    q.forEach((e) => {
      seen.push(e);
      if (seen.length === 1) {
        // Remove every other member, before or after this one in the packed list.
        for (const other of es) if (other !== e) w.remove(other, Vel);
        const n = w.create();
        w.add(n, Pos);
        w.add(n, Vel);
        spawned = n;
      }
    });
    expect(seen.length).toBe(1);
    expect(sorted(q)).toEqual(sorted([seen[0]!, spawned]));
  });

  it('handles destroy and slot reuse during iteration', () => {
    const { w } = setup(4);
    const q = w.query(Pos, Vel);
    const visited: number[] = [];
    let reborn = 0;
    for (const e of q) {
      visited.push(e);
      if (visited.length === 1) {
        const other = [...q].find((o) => o !== e)!; // nested iteration of the same query
        w.destroy(other);
        reborn = w.create(); // reuses the slot
        w.add(reborn, Pos);
        w.add(reborn, Vel);
      }
    }
    expect(visited.length).toBe(1);
    expect(q.count).toBe(2);
    expect(sorted(q)).toEqual(sorted([visited[0]!, reborn]));
  });

  it('passes values for queries of more than four types', () => {
    const types = [0, 1, 2, 3, 4].map((i) => defineComponent(`QWide${i}`, () => ({ i })));
    const w = new World();
    const e = w.create();
    for (const t of types) w.add(e, t);
    const got: number[] = [];
    w.query(...types).forEach((_e, ...vals) => got.push(...vals.map((v) => v.i)));
    expect(got).toEqual([0, 1, 2, 3, 4]);
  });
});
