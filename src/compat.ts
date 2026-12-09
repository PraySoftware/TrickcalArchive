/**
 * Lightweight runtime polyfills for older mobile browsers / embedded WebViews
 * (e.g. Safari < 16.4, Chrome/WebView < 103, WeChat/QQ built-in browsers).
 * No-ops on modern runtimes that already implement these standard APIs.
 */

function deepClone<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value as object)) return seen.get(value as object) as T;

  if (value instanceof Date) return new Date(value.getTime()) as unknown as T;
  if (value instanceof RegExp) return new RegExp(value.source, value.flags) as unknown as T;

  if (value instanceof ArrayBuffer) {
    return value.slice(0) as unknown as T;
  }
  if (ArrayBuffer.isView(value)) {
    const copyBuffer = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
    if (value instanceof DataView) return new DataView(copyBuffer) as unknown as T;
    const typed = value as unknown as Uint8Array;
    const Ctor = typed.constructor as new (
      buffer: ArrayBuffer,
      byteOffset: number,
      length: number,
    ) => ArrayBufferView;
    return new Ctor(copyBuffer, 0, typed.length) as unknown as T;
  }

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    seen.set(value, out);
    for (let i = 0; i < value.length; i++) {
      if (i in value) out[i] = deepClone(value[i], seen);
    }
    return out as unknown as T;
  }

  if (value instanceof Map) {
    const out = new Map();
    seen.set(value, out);
    for (const [k, v] of value.entries()) out.set(deepClone(k, seen), deepClone(v, seen));
    return out as unknown as T;
  }

  if (value instanceof Set) {
    const out = new Set();
    seen.set(value, out);
    for (const v of value.values()) out.add(deepClone(v, seen));
    return out as unknown as T;
  }

  const out: Record<PropertyKey, unknown> = {};
  seen.set(value as object, out);
  for (const key of Object.keys(value as Record<string, unknown>)) {
    out[key] = deepClone((value as Record<string, unknown>)[key], seen);
  }
  return out as T;
}

export function installBrowserCompat(g: typeof globalThis = globalThis): void {
  if (typeof g.structuredClone !== 'function') {
    (g as unknown as {structuredClone: typeof structuredClone}).structuredClone = <T>(value: T): T =>
      deepClone(value);
  }

  if (typeof Object.hasOwn !== 'function') {
    Object.defineProperty(Object, 'hasOwn', {
      value(obj: object, prop: PropertyKey) {
        if (obj == null) throw new TypeError('Cannot convert undefined or null to object');
        return Object.prototype.hasOwnProperty.call(Object(obj), prop);
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof Array.prototype.at !== 'function') {
    Object.defineProperty(Array.prototype, 'at', {
      value<T>(this: T[], index: number): T | undefined {
        const len = this.length >>> 0;
        let k = Math.trunc(index) || 0;
        if (k < 0) k += len;
        return k < 0 || k >= len ? undefined : this[k];
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof String.prototype.at !== 'function') {
    Object.defineProperty(String.prototype, 'at', {
      value(this: string, index: number): string | undefined {
        const s = String(this);
        const len = s.length;
        let k = Math.trunc(index) || 0;
        if (k < 0) k += len;
        return k < 0 || k >= len ? undefined : s[k];
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof Array.prototype.findLastIndex !== 'function') {
    Object.defineProperty(Array.prototype, 'findLastIndex', {
      value<T>(
        this: T[],
        predicate: (value: T, index: number, array: T[]) => unknown,
        thisArg?: unknown,
      ): number {
        for (let i = (this.length >>> 0) - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) return i;
        }
        return -1;
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof Array.prototype.findLast !== 'function') {
    Object.defineProperty(Array.prototype, 'findLast', {
      value<T>(
        this: T[],
        predicate: (value: T, index: number, array: T[]) => unknown,
        thisArg?: unknown,
      ): T | undefined {
        for (let i = (this.length >>> 0) - 1; i >= 0; i--) {
          const item = this[i];
          if (predicate.call(thisArg, item, i, this)) return item;
        }
        return undefined;
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof String.prototype.replaceAll !== 'function') {
    Object.defineProperty(String.prototype, 'replaceAll', {
      value(this: string, search: string | RegExp, replacement: string): string {
        const str = String(this);
        if (search instanceof RegExp) {
          if (!search.global) throw new TypeError('replaceAll must be called with a global RegExp');
          return str.replace(search, replacement);
        }
        return str.split(String(search)).join(String(replacement));
      },
      configurable: true,
      writable: true,
    });
  }

  if (
    typeof g.AbortSignal === 'function' &&
    typeof g.AbortController === 'function' &&
    typeof g.AbortSignal.timeout !== 'function'
  ) {
    Object.defineProperty(g.AbortSignal, 'timeout', {
      value(ms: number): AbortSignal {
        const controller = new g.AbortController();
        setTimeout(() => {
          try {
            controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
          } catch {
            controller.abort();
          }
        }, ms);
        return controller.signal;
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof g.Intl === 'object' && g.Intl && typeof (g.Intl as {Segmenter?: unknown}).Segmenter !== 'function') {
    (g.Intl as unknown as {Segmenter: unknown}).Segmenter = class FallbackSegmenter {
      segment(input: string) {
        const chars = Array.from(String(input));
        let offset = 0;
        const items = chars.map(segment => {
          const item = {segment, index: offset, input};
          offset += segment.length;
          return item;
        });
        return items[Symbol.iterator]();
      }
    };
  }
}

installBrowserCompat();
