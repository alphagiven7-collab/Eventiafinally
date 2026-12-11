// Polyfills pour Safari 15.0-15.3 et anciens navigateurs
// Next.js 16 + React 19 nécessitent ces APIs

if (typeof window !== 'undefined') {
  // structuredClone - requis par React 19 et Next.js
  if (typeof globalThis.structuredClone !== 'function') {
    globalThis.structuredClone = function structuredClone<T>(value: T): T {
      return JSON.parse(JSON.stringify(value));
    };
  }

  // Array.prototype.at() - Safari < 15.4
  if (!Array.prototype.at) {
    Array.prototype.at = function at(index: number) {
      const len = this.length;
      const relativeIndex = index < 0 ? len + index : index;
      if (relativeIndex < 0 || relativeIndex >= len) return undefined;
      return this[relativeIndex];
    };
  }

  // String.prototype.at() - Safari < 15.4
  if (!String.prototype.at) {
    String.prototype.at = function at(index: number) {
      const len = this.length;
      const relativeIndex = index < 0 ? len + index : index;
      if (relativeIndex < 0 || relativeIndex >= len) return undefined;
      return this[relativeIndex];
    };
  }

  // Object.hasOwn() - Safari < 15.4
  if (typeof Object.hasOwn !== 'function') {
    Object.hasOwn = function hasOwn(obj: object, prop: PropertyKey) {
      return Object.prototype.hasOwnProperty.call(obj, prop);
    };
  }

  // Array.prototype.findLast() - Safari < 15.4
  if (!Array.prototype.findLast) {
    Array.prototype.findLast = function findLast(callback: (value: unknown, index: number, array: unknown[]) => unknown, thisArg?: unknown) {
      for (let i = this.length - 1; i >= 0; i--) {
        if (callback.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    };
  }

  // Array.prototype.findLastIndex() - Safari < 15.4
  if (!Array.prototype.findLastIndex) {
    Array.prototype.findLastIndex = function findLastIndex(callback, thisArg) {
      for (let i = this.length - 1; i >= 0; i--) {
        if (callback.call(thisArg, this[i], i, this)) return i;
      }
      return -1;
    };
  }

  // Array.prototype.toReversed() - Safari < 16
  if (!Array.prototype.toReversed) {
    Array.prototype.toReversed = function toReversed() {
      return [...this].reverse();
    };
  }

  // Array.prototype.toSorted() - Safari < 16
  if (!Array.prototype.toSorted) {
    Array.prototype.toSorted = function toSorted(compareFn) {
      return [...this].sort(compareFn);
    };
  }

  // Promise.any() - Safari < 14
  if (typeof Promise.any !== 'function') {
    Promise.any = function any<T>(promises: Iterable<T | PromiseLike<T>>): Promise<Awaited<T>> {
      return new Promise<Awaited<T>>((resolve, reject) => {
        const errors: unknown[] = [];
        let count = 0;
        let rejected = 0;
        let resolved = false;
        for (const p of promises) {
          const i = count;
          count++;
          Promise.resolve(p).then(
            (val) => { if (!resolved) { resolved = true; resolve(val); } },
            (err: unknown) => { errors[i] = err; rejected++; if (rejected === count && !resolved) reject(new AggregateError(errors, 'All promises were rejected')); }
          );
        }
        if (count === 0) reject(new AggregateError([], 'All promises were rejected'));
      });
    };
  }

  // queueMicrotask - Safari < 12 (rare mais safe)
  if (typeof globalThis.queueMicrotask !== 'function') {
    globalThis.queueMicrotask = function queueMicrotask(fn: () => void) {
      Promise.resolve().then(fn);
    };
  }

  // crypto.randomUUID() - Safari < 15.4
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID !== 'function') {
    crypto.randomUUID = function randomUUID() {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    };
  }

  // AggregateError - Safari < 14
  if (typeof globalThis.AggregateError !== 'function') {
    Object.defineProperty(globalThis, 'AggregateError', {
      configurable: true,
      writable: true,
      value: class AggregateError extends Error {
        errors: unknown[];
        constructor(errors: Iterable<unknown>, message?: string, options?: ErrorOptions) {
          super(message, options);
          this.name = 'AggregateError';
          this.errors = Array.from(errors);
        }
      },
    });
  }
}
