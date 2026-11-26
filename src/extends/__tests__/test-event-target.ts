type Listener = (...arguments_: unknown[]) => void;
const noopEventListener: EventListener = () => void 0;

/** EventTarget with the small EventEmitter API used by test doubles. */
export class TestEventTarget extends EventTarget {
  private readonly _listeners = new Map<string, Map<Listener, EventListener>>();

  emit(eventName: string, ...arguments_: unknown[]) {
    return this.dispatchEvent(
      new CustomEvent(eventName, { detail: arguments_ }),
    );
  }

  listenerCount(eventName: string) {
    return this._listeners.getOrInsertComputed(eventName, () => new Map()).size;
  }

  on(eventName: string, listener: Listener) {
    this._addListener(eventName, listener, false);
    return this;
  }

  once(eventName: string, listener: Listener) {
    this._addListener(eventName, listener, true);
    return this;
  }

  removeListener(eventName: string, listener: Listener) {
    const eventListeners = this._listeners.getOrInsertComputed(
      eventName,
      () => new Map(),
    );
    const eventListener = eventListeners.getOrInsert(
      listener,
      noopEventListener,
    );
    this.removeEventListener(eventName, eventListener);
    eventListeners.delete(listener);
    return this;
  }

  private _addListener(eventName: string, listener: Listener, once: boolean) {
    const eventListeners = this._listeners.getOrInsertComputed(
      eventName,
      () => new Map(),
    );

    const eventListener: EventListener = (event) => {
      if (once) this.removeListener(eventName, listener);
      listener(...(event as CustomEvent<unknown[]>).detail);
    };

    eventListeners.set(listener, eventListener);
    this.addEventListener(eventName, eventListener);
  }
}
