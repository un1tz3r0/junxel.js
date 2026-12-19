import { describe, expect, it } from 'vitest';
import { PrefabError, World, defineComponent, defineTag } from 'junxel/ecs';

const Health = defineComponent('Health', () => ({ max: 1, hp: 1 }));
const Brain = defineComponent('Brain', () => ({ type: 'idle', speed: 0, path: [] as number[] }));
const Shadow = defineTag('Shadow');
const Boss = defineTag('Boss');
const Rect = defineComponent('Rect', () => ({ w: 0, h: 0 }), {
  serialize: (r) => [r.w, r.h],
  deserialize: (d, r) => {
    const [w, h] = d as [number, number];
    r.w = w;
    r.h = h;
  },
});

const prefabs = [
  { id: 'base.actor', components: { Health: { max: 2, hp: 2 }, Shadow: true } },
  {
    id: 'enemy.drone',
    extends: 'base.actor',
    components: { Health: { max: 3 }, Brain: { type: 'patrol', path: [1, 2] }, Rect: [8, 6] },
  },
  { id: 'enemy.ghost', extends: 'enemy.drone', components: { Shadow: null, Boss: true } },
];

describe('World', () => {
  it('adds, gets, replaces and removes components', () => {
    const w = new World();
    const e = w.create();
    const h = w.add(e, Health, { hp: 0 });
    expect(h).toEqual({ max: 1, hp: 0 });
    expect(w.get(e, Health)).toBe(h);
    w.set(e, Health, { max: 9, hp: 9 });
    expect(w.get(e, Health)!.max).toBe(9);
    expect(w.remove(e, Health)).toBe(true);
    expect(w.has(e, Health)).toBe(false);
    expect(() => w.add(e, Health, 5)).toThrow(/needs an object/);
  });

  it('lets destroy listeners read components, then removes them', () => {
    const w = new World();
    const e = w.create();
    w.add(e, Health, { hp: 7 });
    let seen = -1;
    w.events.on('destroying', (d) => {
      seen = w.get(d, Health)!.hp;
      w.destroy(d); // re-entrant destroy is ignored
    });
    expect(w.destroy(e)).toBe(true);
    expect(seen).toBe(7);
    expect(w.isAlive(e)).toBe(false);
    expect(w.get(e, Health)).toBeUndefined();
    expect(() => w.add(e, Health)).toThrow(/not alive/);
    expect(w.count).toBe(0);
  });

  it('disposes systems and entities', () => {
    const w = new World();
    const disposed: string[] = [];
    w.addSystem({ name: 's', phase: 'update', update() {}, dispose: () => disposed.push('s') });
    w.create();
    w.add(w.create(), Health);
    w.dispose();
    expect(disposed).toEqual(['s']);
    expect(w.count).toBe(0);
  });
});

describe('prefabs', () => {
  it('resolves inheritance with deep merge and null removal', () => {
    const w = new World();
    w.prefabs.load(prefabs, 'enemies.json');
    expect(w.prefabs.resolve('enemy.ghost')).toEqual({
      Health: { max: 3, hp: 2 },
      Brain: { type: 'patrol', path: [1, 2] },
      Rect: [8, 6],
      Boss: true,
    });
  });

  it('spawns entities with overrides, through serializers, without sharing data', () => {
    const w = new World();
    w.prefabs.load(prefabs);
    const created: (string | undefined)[] = [];
    w.events.on('created', (c) => created.push(c.prefab));
    const a = w.spawn('enemy.drone', { Health: { hp: 1 }, Shadow: null });
    const b = w.spawn('enemy.drone');
    expect(w.get(a, Health)).toEqual({ max: 3, hp: 1 });
    expect(w.has(a, Shadow)).toBe(false);
    expect(w.has(b, Shadow)).toBe(true);
    expect(w.get(a, Brain)).toEqual({ type: 'patrol', speed: 0, path: [1, 2] });
    expect(w.get(a, Rect)).toEqual({ w: 8, h: 6 });
    w.get(a, Brain)!.path.push(3);
    expect(w.get(b, Brain)!.path).toEqual([1, 2]);
    expect(w.prefabs.resolve('enemy.drone').Brain).toEqual({ type: 'patrol', path: [1, 2] });
    const ghost = w.spawn('enemy.ghost');
    expect(w.has(ghost, Boss) && !w.has(ghost, Shadow)).toBe(true);
    expect(created).toEqual(['enemy.drone', 'enemy.drone', 'enemy.ghost']);
  });

  it('reports bad definitions, cycles, unknown parents and components clearly', () => {
    const w = new World();
    expect(() => w.prefabs.load([{ id: 'a', components: {} }, { id: 3 }], 'x.json')).toThrow(
      'x.json[1]: "id" must be a non-empty string',
    );
    expect(() => w.prefabs.load({ id: 'a', comps: {} })).toThrow(/neither/);
    expect(() => w.prefabs.load({ id: 'a', components: {}, extra: 1 })).toThrow(/unknown key/);
    w.prefabs.load([
      { id: 'loop.a', extends: 'loop.b' },
      { id: 'loop.b', extends: 'loop.a' },
      { id: 'orphan', extends: 'nobody' },
      { id: 'typo', components: { Helth: {} } },
      { id: 'bad', components: { Health: 'full' } },
    ]);
    expect(() => w.spawn('loop.a')).toThrow('prefab inheritance cycle: loop.a → loop.b → loop.a');
    expect(() => w.spawn('orphan')).toThrow('unknown prefab "nobody" (extended by "orphan")');
    expect(() => w.spawn('typo')).toThrow(PrefabError);
    expect(() => w.spawn('typo')).toThrow('prefab "typo": unknown component "Helth"');
    expect(() => w.spawn('bad')).toThrow(/prefab "bad": component "Health" needs an object/);
    expect(w.count).toBe(0);
  });

  it('picks up redefined prefabs', () => {
    const w = new World();
    w.prefabs.load(prefabs);
    w.prefabs.resolve('enemy.ghost');
    w.prefabs.add({ id: 'base.actor', components: { Health: { hp: 50 } } });
    expect(w.prefabs.resolve('enemy.ghost').Health).toEqual({ max: 3, hp: 50 });
  });
});
