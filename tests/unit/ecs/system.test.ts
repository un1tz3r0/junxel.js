import { describe, expect, it } from 'vitest';
import { type System, type SystemContext, World, sortSystems } from 'junxel/ecs';

const sys = (name: string, extra: Partial<System> = {}): System => ({
  name,
  phase: 'update',
  update() {},
  ...extra,
});
const names = (list: readonly System[]) => list.map((s) => s.name);

describe('system ordering', () => {
  it('honours before/after, then order, then insertion', () => {
    const out = sortSystems([
      sys('c', { order: 1 }),
      sys('a'),
      sys('b', { after: ['c'] }),
      sys('d', { before: ['a'], order: 5 }),
      sys('e', { after: ['missing'] }),
    ]);
    // Ready at the start: c (1), d (5), e (0). a waits for d, b for c.
    expect(names(out)).toEqual(['e', 'c', 'b', 'd', 'a']);
  });

  it('reports cycles by name', () => {
    expect(() => sortSystems([sys('a', { after: ['b'] }), sys('b', { after: ['a'] })])).toThrow(
      /cycle among: a, b/,
    );
  });
});

describe('World systems', () => {
  it('runs tick phases in pipeline order and frame phases separately', () => {
    const w = new World();
    const log: string[] = [];
    const add = (name: string, phase: System['phase']) =>
      w.addSystem({ name, phase, update: () => log.push(name) });
    add('late', 'lateUpdate');
    add('render', 'render');
    add('in', 'input');
    add('phys', 'physics');
    add('upd', 'update');
    const ctx: SystemContext = { world: w, tick: 0, dt: 1 / 60, time: 0 };
    w.runTick(ctx);
    expect(log).toEqual(['in', 'upd', 'phys', 'late']);
    w.runFrame(ctx);
    expect(log.at(-1)).toBe('render');
  });

  it('lets a plugin insert a system between engine systems', () => {
    const w = new World();
    w.addSystem(sys('engine.characterController', { order: 10 }));
    w.addSystem(sys('engine.anim', { order: 20 }));
    w.addSystem(sys('demo.vineGrab', { after: ['engine.characterController'], order: 99 }));
    expect(names(w.systems('update'))).toEqual([
      'engine.characterController',
      'engine.anim',
      'demo.vineGrab',
    ]);
    w.addSystem(sys('demo.first', { before: ['engine.characterController'], order: 50 }));
    expect(names(w.systems('update'))).toEqual([
      'engine.anim',
      'demo.first',
      'engine.characterController',
      'demo.vineGrab',
    ]);
  });

  it('calls init and dispose, rejects duplicates and cycles without changing anything', () => {
    const w = new World();
    const calls: string[] = [];
    w.addSystem(sys('a', { init: () => calls.push('init'), dispose: () => calls.push('dispose') }));
    expect(() => w.addSystem(sys('a'))).toThrow(/already added/);
    expect(() => w.addSystem(sys('b', { before: ['a'], after: ['a'] }))).toThrow(/cycle/);
    expect(names(w.systems('update'))).toEqual(['a']);
    expect(w.removeSystem('a')).toBe(true);
    expect(w.removeSystem('a')).toBe(false);
    expect(calls).toEqual(['init', 'dispose']);
  });

  it('applies systems added during a phase from the next run', () => {
    const w = new World();
    const log: string[] = [];
    w.addSystem(
      sys('spawner', {
        update: () => {
          log.push('spawner');
          if (!w.system('late')) w.addSystem(sys('late', { update: () => log.push('late') }));
        },
      }),
    );
    const ctx: SystemContext = { world: w, tick: 0, dt: 0, time: 0 };
    w.runPhase('update', ctx);
    w.runPhase('update', ctx);
    expect(log).toEqual(['spawner', 'spawner', 'late']);
  });
});
