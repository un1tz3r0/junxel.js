import { describe, expect, it } from 'vitest';
import { World, defineComponent } from 'junxel/ecs';

const Pos = defineComponent('BPos', () => ({ x: 0, y: 0 }));
const Vel = defineComponent('BVel', () => ({ x: 1, y: 2 }));
const Acc = defineComponent('BAcc', () => ({ x: 0, y: 0.5 }));

// ROADMAP M1 exit criterion: iterating 10k entities with 3 components takes under 1 ms.
describe('ECS iteration benchmark', () => {
  it('updates 10k entities with 3 components in under 1 ms', () => {
    const w = new World();
    for (let i = 0; i < 10_000; i++) {
      const e = w.create();
      w.add(e, Pos);
      w.add(e, Vel);
      w.add(e, Acc);
    }
    const q = w.query(Pos, Vel, Acc);
    const step = () =>
      q.forEach((_e, p, v, a) => {
        v.x += a.x;
        v.y += a.y;
        p.x += v.x;
        p.y += v.y;
      });
    for (let i = 0; i < 50; i++) step(); // warm up the JIT
    let best = Infinity;
    for (let i = 0; i < 50; i++) {
      const t = performance.now();
      step();
      best = Math.min(best, performance.now() - t);
    }
    console.info(`ECS: 10k entities × 3 components in ${(best * 1000).toFixed(0)} µs`);
    expect(best).toBeLessThan(1);
  });
});
