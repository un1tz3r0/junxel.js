import { describe, expect, it } from 'vitest';
import { EventBus } from 'junxel/core';

interface Events {
  hit: { amount: number };
  tick: number;
  paused: void;
}

describe('EventBus', () => {
  it('delivers typed payloads in subscription order', () => {
    const bus = new EventBus<Events>();
    const seen: string[] = [];
    bus.on('hit', (e) => seen.push(`a${e.amount}`));
    bus.on('hit', (e) => seen.push(`b${e.amount}`));
    bus.on('paused', () => seen.push('paused'));
    bus.emit('hit', { amount: 3 });
    bus.emit('paused');
    expect(seen).toEqual(['a3', 'b3', 'paused']);
  });

  it('removes listeners with off, the returned function, and owners', () => {
    const bus = new EventBus<Events>();
    const seen: number[] = [];
    const scene = {};
    const f = (n: number) => seen.push(n);
    bus.on('tick', f);
    const stop = bus.on('tick', (n) => seen.push(n * 10));
    bus.on('tick', (n) => seen.push(n * 100), scene);
    bus.on('hit', () => seen.push(-1), scene);
    bus.emit('tick', 1);
    bus.off('tick', f);
    stop();
    stop(); // a second call does nothing
    bus.emit('tick', 2);
    bus.offOwner(scene);
    bus.emit('tick', 3);
    bus.emit('hit', { amount: 0 });
    expect(seen).toEqual([1, 10, 100, 200]);
    expect(bus.listenerCount()).toBe(0);
  });

  it('runs once listeners once, even if they re-emit', () => {
    const bus = new EventBus<Events>();
    let calls = 0;
    bus.once('tick', (n) => {
      calls++;
      if (n < 3) bus.emit('tick', n + 1);
    });
    bus.emit('tick', 0);
    bus.emit('tick', 0);
    expect(calls).toBe(1);
    expect(bus.listenerCount('tick')).toBe(0);
  });

  it('applies changes made during delivery from the next emit', () => {
    const bus = new EventBus<Events>();
    const seen: string[] = [];
    const late = () => seen.push('late');
    const b = () => seen.push('b');
    bus.on('paused', () => {
      seen.push('a');
      bus.off('paused', b);
      bus.on('paused', late);
    });
    bus.on('paused', b);
    bus.emit('paused');
    expect(seen).toEqual(['a', 'b']);
    seen.length = 0;
    bus.emit('paused');
    expect(seen).toEqual(['a', 'late']);
  });

  it('queues deferred events until flush, and defers events queued during a flush', () => {
    const bus = new EventBus<Events>();
    const seen: number[] = [];
    bus.on('tick', (n) => {
      seen.push(n);
      if (n === 1) bus.emitDeferred('tick', 99);
    });
    bus.emitDeferred('tick', 1);
    bus.emitDeferred('tick', 2);
    expect(seen).toEqual([]);
    expect(bus.pending).toBe(2);
    expect(bus.flush()).toBe(2);
    expect(seen).toEqual([1, 2]);
    expect(bus.pending).toBe(1);
    bus.flush();
    expect(seen).toEqual([1, 2, 99]);
    expect(bus.flush()).toBe(0);
  });

  it('lets a listener exception propagate and keeps the queue usable', () => {
    const bus = new EventBus<Events>();
    bus.on('tick', (n) => {
      if (n === 1) throw new Error('boom');
    });
    bus.emitDeferred('tick', 1);
    expect(() => bus.flush()).toThrow('boom');
    expect(bus.pending).toBe(0);
    bus.emitDeferred('tick', 2);
    expect(bus.flush()).toBe(1);
  });
});
