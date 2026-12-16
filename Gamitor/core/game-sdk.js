/* Gamitor Game SDK v2.2.0 */
(function (root) {
  'use strict';
  const Core = root.GamitorCore = root.GamitorCore || {};
  if (Core.GameSDK) throw new Error('[GameSDK] Already initialized');
  const contexts = new Set();

  function plain(value) {
    if (!value || typeof value !== 'object') return false;
    const p = Object.getPrototypeOf(value);
    return p === Object.prototype || p === null;
  }
  function safeSnapshot(value, depth, seen) {
    depth = depth || 0; seen = seen || new WeakSet();
    if (depth > 20) throw new TypeError('[GameSDK] Snapshot too deep');
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') { if (!Number.isFinite(value)) throw new TypeError('[GameSDK] Invalid number'); return value; }
    if (typeof value !== 'object') throw new TypeError('[GameSDK] Unsupported snapshot value');
    if (seen.has(value)) throw new TypeError('[GameSDK] Circular snapshot');
    seen.add(value);
    let out;
    if (Array.isArray(value)) out = value.map(v => safeSnapshot(v, depth + 1, seen));
    else {
      if (!plain(value)) throw new TypeError('[GameSDK] Snapshot objects must be plain');
      out = {};
      for (const key of Object.keys(value)) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) continue;
        const d = Object.getOwnPropertyDescriptor(value, key);
        if (!d || !Object.prototype.hasOwnProperty.call(d, 'value')) throw new TypeError('[GameSDK] Accessors are not allowed');
        out[key] = safeSnapshot(d.value, depth + 1, seen);
      }
    }
    seen.delete(value);
    return out;
  }
  function deepFreeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.keys(value).forEach(k => deepFreeze(value[k]));
    return Object.freeze(value);
  }
  function createContext(gameId, options) {
    const opts = options || {};
    const host = opts.host;
    if (!plain(host) || typeof host.dispose !== 'function') throw new TypeError('[GameSDK] A valid host with dispose() is required');
    if (opts.transport && host.transport && opts.transport !== host.transport) throw new Error('[GameSDK] Conflicting transports');
    const transport = opts.transport || host.transport || null;
    let disposed = false;
    const cleanups = [];
    const timers = new Set();
    const listeners = new Set();
    const lifecycleListeners = new Set();
    const bus = new Map();

    function assertActive() { if (disposed) throw new Error('[GameSDK] Context disposed'); }
    const cleanup = Object.freeze({
      add(fn) { assertActive(); if (typeof fn !== 'function') throw new TypeError('[GameSDK] Cleanup must be a function'); cleanups.push(fn); return fn; },
      remove(fn) { const i = cleanups.lastIndexOf(fn); if (i >= 0) cleanups.splice(i, 1); },
      get size() { return cleanups.length; }
    });
    const timerApi = Object.freeze({
      setTimeout(fn, ms) { assertActive(); const id = root.setTimeout(() => { timers.delete(id); if (!disposed) fn(); }, ms); timers.add(id); return id; },
      clearTimeout(id) { root.clearTimeout(id); timers.delete(id); },
      setInterval(fn, ms) { assertActive(); const id = root.setInterval(() => { if (!disposed) fn(); }, ms); timers.add(id); return id; },
      clearInterval(id) { root.clearInterval(id); timers.delete(id); },
      clearAll() { for (const id of timers) { root.clearTimeout(id); root.clearInterval(id); } timers.clear(); },
      get size() { return timers.size; }
    });
    const dom = Object.freeze({
      listen(target, type, handler, options) {
        assertActive(); if (!target || typeof target.addEventListener !== 'function' || typeof handler !== 'function') throw new TypeError('[GameSDK] Invalid DOM listener');
        target.addEventListener(type, handler, options);
        const remove = () => target.removeEventListener(type, handler, options);
        listeners.add(remove); return () => { remove(); listeners.delete(remove); };
      },
      on(target, type, handler, options) { return this.listen(target, type, handler, options); },
      clear() { for (const remove of listeners) { try { remove(); } catch (_) {} } listeners.clear(); }
    });
    const events = Object.freeze({
      on(name, fn) { assertActive(); if (typeof name !== 'string' || typeof fn !== 'function') throw new TypeError('[GameSDK] Invalid event subscription'); const set = bus.get(name) || new Set(); set.add(fn); bus.set(name, set); const off = () => { set.delete(fn); if (!set.size) bus.delete(name); }; cleanup.add(off); return off; },
      emit(name, data) { assertActive(); const set = bus.get(name); if (set) Array.from(set).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); },
      clear() { bus.clear(); }
    });
    const lifecycle = Object.freeze({
      on(type, fn) { assertActive(); if (typeof fn !== 'function') throw new TypeError('[GameSDK] Lifecycle listener must be a function'); const item = {type, fn}; lifecycleListeners.add(item); return () => lifecycleListeners.delete(item); },
      emit(type, data) { for (const item of lifecycleListeners) if (item.type === type || item.type === '*') { try { item.fn(data); } catch (e) { console.error(e); } } }
    });

    function dispose() {
      if (disposed) return;
      disposed = true;
      timerApi.clearAll();
      dom.clear();
      for (let i = cleanups.length - 1; i >= 0; i--) { try { cleanups[i](); } catch (e) { console.error('[GameSDK] Cleanup failed:', e); } }
      cleanups.length = 0;
      bus.clear(); lifecycleListeners.clear();
      try { host.dispose(); } catch (e) { console.error('[GameSDK] Host disposal failed:', e); }
      contexts.delete(context);
    }
    const context = Object.freeze({
      gameId: String(gameId || ''), host, transport, room: opts.room || null, options: opts.options || null,
      storage: host.storage, effects: host.effects, services: host.services,
      cleanup, timers: timerApi, dom, events, lifecycle,
      snapshot: safeSnapshot, dispose,
      get isDisposed() { return disposed; }
    });
    contexts.add(context);
    lifecycle.emit('mount', {gameId:context.gameId});
    return context;
  }
  function getContext(gameId) { for (const c of contexts) if (c.gameId === gameId) return c; return null; }
  function disposeAll() { Array.from(contexts).forEach(c => c.dispose()); }
  Core.GameSDK = Object.freeze({version:'2.2.0', createContext, getContext, activeCount:() => contexts.size, disposeAll, safeSnapshot, deepFreeze});
})(typeof globalThis !== 'undefined' ? globalThis : window);
