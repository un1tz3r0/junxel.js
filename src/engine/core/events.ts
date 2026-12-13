/**
 * Typed publish/subscribe (docs/SPEC.md §3).
 *
 * ```ts
 * interface GameEvents {
 *   damage: { target: Entity; amount: number };
 *   checkpoint: number;
 *   paused: void;
 * }
 * const bus = new EventBus<GameEvents>();
 * const off = bus.on('damage', (e) => hud.flash(e.target), scene); // owner: scene
 * bus.emit('damage', { target, amount: 3 });
 * bus.emit('paused');
 * bus.offOwner(scene); // removes every listener the scene added
 * ```
 *
 * Delivery rules:
 * - Listeners run in the order they were added.
 * - Adding or removing listeners while an event is being delivered is safe. The change
 *   applies from the next `emit`: a listener removed mid-delivery still sees the current
 *   event, and one added mid-delivery does not.
 * - An exception in a listener propagates out of `emit`. Listeners after it do not run.
 * - `emitDeferred` queues an event. `flush()` delivers queued events in order; the engine
 *   calls it at a fixed point in the tick. Events queued during a flush wait for the next one.
 */

/** A map from event name to payload type. Use `void` for events without a payload. */
export type EventMap = object;

export type Listener<P> = (payload: P) => void;

/** `emit('x')` for `void` payloads, `emit('x', payload)` otherwise. */
export type PayloadArgs<P> = [P] extends [void] ? [payload?: P] : [payload: P];

interface Entry {
  fn: Listener<never>;
  owner: unknown;
  once: boolean;
  /** For `once` listeners: it has run. */
  fired: boolean;
}

export class EventBus<Events extends EventMap> {
  /** Listener lists are copied on change, so `emit` can iterate one without guards. */
  private readonly lists = new Map<keyof Events, readonly Entry[]>();
  private queueTypes: (keyof Events)[] = [];
  private queuePayloads: unknown[] = [];
  private spareTypes: (keyof Events)[] = [];
  private sparePayloads: unknown[] = [];

  /** Adds a listener. Returns a function that removes it. */
  on<K extends keyof Events>(type: K, fn: Listener<Events[K]>, owner?: unknown): () => void {
    return this.add(type, fn, owner, false);
  }

  /** Adds a listener that removes itself after its first event. */
  once<K extends keyof Events>(type: K, fn: Listener<Events[K]>, owner?: unknown): () => void {
    return this.add(type, fn, owner, true);
  }

  /** Removes a listener. Removes every copy if it was added more than once. */
  off<K extends keyof Events>(type: K, fn: Listener<Events[K]>): void {
    const list = this.lists.get(type);
    if (!list) return;
    this.setList(
      type,
      list.filter((e) => e.fn !== fn),
    );
  }

  /** Removes every listener added with this owner, for any event. */
  offOwner(owner: unknown): void {
    if (owner === undefined) return;
    for (const [type, list] of this.lists) {
      if (list.some((e) => e.owner === owner)) {
        this.setList(
          type,
          list.filter((e) => e.owner !== owner),
        );
      }
    }
  }

  /** Delivers an event to its listeners now. */
  emit<K extends keyof Events>(type: K, ...args: PayloadArgs<Events[K]>): void {
    this.deliver(type, args[0]);
  }

  /** Queues an event for the next `flush()`. */
  emitDeferred<K extends keyof Events>(type: K, ...args: PayloadArgs<Events[K]>): void {
    this.queueTypes.push(type);
    this.queuePayloads.push(args[0]);
  }

  /** Delivers queued events in order. Returns how many were delivered. */
  flush(): number {
    const types = this.queueTypes;
    const payloads = this.queuePayloads;
    if (types.length === 0) return 0;
    // Swap in the spare queue, so events queued by listeners wait for the next flush.
    this.queueTypes = this.spareTypes;
    this.queuePayloads = this.sparePayloads;
    const n = types.length;
    try {
      for (let i = 0; i < n; i++) this.deliver(types[i]!, payloads[i]);
    } finally {
      types.length = 0;
      payloads.length = 0;
      this.spareTypes = types;
      this.sparePayloads = payloads;
    }
    return n;
  }

  /** Events waiting for `flush()`. */
  get pending(): number {
    return this.queueTypes.length;
  }

  /** Listeners for one event, or for all events. */
  listenerCount(type?: keyof Events): number {
    if (type !== undefined) return this.lists.get(type)?.length ?? 0;
    let n = 0;
    for (const list of this.lists.values()) n += list.length;
    return n;
  }

  /** Removes every listener and drops queued events. */
  clear(): void {
    this.lists.clear();
    this.queueTypes.length = 0;
    this.queuePayloads.length = 0;
  }

  private add(type: keyof Events, fn: Listener<never>, owner: unknown, once: boolean): () => void {
    const entry: Entry = { fn, owner, once, fired: false };
    this.setList(type, [...(this.lists.get(type) ?? []), entry]);
    return () => {
      const list = this.lists.get(type);
      if (list?.includes(entry)) {
        this.setList(
          type,
          list.filter((e) => e !== entry),
        );
      }
    };
  }

  private deliver(type: keyof Events, payload: unknown): void {
    const list = this.lists.get(type);
    if (!list) return;
    for (const entry of list) {
      if (entry.once) {
        // Mark and remove before calling, so a listener that emits the same event
        // cannot run it twice.
        if (entry.fired) continue;
        entry.fired = true;
        const current = this.lists.get(type);
        if (current?.includes(entry)) {
          this.setList(
            type,
            current.filter((e) => e !== entry),
          );
        }
      }
      (entry.fn as Listener<unknown>)(payload);
    }
  }

  private setList(type: keyof Events, list: readonly Entry[]): void {
    if (list.length === 0) this.lists.delete(type);
    else this.lists.set(type, list);
  }
}
