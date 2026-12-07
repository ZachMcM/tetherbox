interface PendingInbox<T> {
  items: T[];
  timer: NodeJS.Timeout | undefined;
  ready: boolean;
}

/**
 * Holds inbound messages per inbox so a burst of texts becomes one turn. A batch flushes once no
 * message has arrived for `debounceMs`, and waits while that inbox already has a turn in flight.
 */
export class InboxBuffer<T> {
  readonly #debounceMs: number;
  readonly #flush: (key: string, items: T[]) => void;
  readonly #pending = new Map<string, PendingInbox<T>>();
  readonly #busy = new Set<string>();

  constructor({
    debounceMs,
    flush,
  }: {
    debounceMs: number;
    flush: (key: string, items: T[]) => void;
  }) {
    this.#debounceMs = debounceMs;
    this.#flush = flush;
  }

  push(key: string, item: T): void {
    const pending = this.#pending.get(key) ?? { items: [], timer: undefined, ready: false };

    clearTimeout(pending.timer);
    pending.items.push(item);
    pending.ready = false;
    pending.timer = setTimeout(() => {
      pending.timer = undefined;
      pending.ready = true;
      this.#flushIfIdle(key);
    }, this.#debounceMs);
    this.#pending.set(key, pending);
  }

  setBusy(key: string, busy: boolean): void {
    if (busy) {
      this.#busy.add(key);

      return;
    }

    this.#busy.delete(key);
    this.#flushIfIdle(key);
  }

  clear(): void {
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
    }

    this.#pending.clear();
    this.#busy.clear();
  }

  #flushIfIdle(key: string): void {
    const pending = this.#pending.get(key);

    if (pending === undefined || !pending.ready || this.#busy.has(key)) {
      return;
    }

    this.#pending.delete(key);
    this.#flush(key, pending.items);
  }
}
