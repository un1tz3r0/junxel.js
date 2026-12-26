/**
 * Named extension points (docs/SPEC.md §19): a map from name to implementation that explains
 * itself when a name is missing or taken.
 */
export class Registry<T> {
  private readonly items = new Map<string, T>();

  /** `kind` names the entries in error messages, e.g. `"renderer"`. */
  constructor(readonly kind: string) {}

  /**
   * Adds an entry. Returns a function that removes it. A name that is taken is an error
   * unless `replace` is set, so two plugins cannot silently override each other.
   */
  register(name: string, item: T, opts: { replace?: boolean } = {}): () => void {
    if (name === '') throw new Error(`a ${this.kind} needs a name`);
    if (this.items.has(name) && !opts.replace) {
      throw new Error(`${this.kind} "${name}" already registered (pass { replace: true })`);
    }
    this.items.set(name, item);
    return () => {
      if (this.items.get(name) === item) this.items.delete(name);
    };
  }

  has(name: string): boolean {
    return this.items.has(name);
  }

  find(name: string): T | undefined {
    return this.items.get(name);
  }

  /** The entry called `name`. Throws, listing the known names, if there is none. */
  get(name: string): T {
    if (!this.items.has(name)) {
      throw new Error(`unknown ${this.kind} "${name}" (known: ${this.names.join(', ') || 'none'})`);
    }
    return this.items.get(name)!;
  }

  get names(): string[] {
    return [...this.items.keys()];
  }
}
