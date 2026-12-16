/* =========================================================
 * Gamitor — Game Host Bridge
 * Version: 1.2.0
 *
 * Compatible with:
 *   GameSDK 2.2.0
 *   GameLoader 2.2.2
 *
 * Public API:
 *   GamitorCore.GameHost.create(options)
 *   GamitorCore.GameHost.createTransport(options)
 * ========================================================= */

(function (root) {
  'use strict';

  const Core = root.GamitorCore = root.GamitorCore || {};

  if (Core.GameHost) {
    throw new Error('[GameHost] Already initialized');
  }

  const VERSION = '1.2.0';

  const ALLOWED_API_PATHS = new Set([
    '/room/create', '/room/quick', '/room/join', '/room/fill',
    '/room/move', '/room/reset', '/room/state', '/room/leave',
    '/room/bj-tables', '/room/bj-create', '/room/bj-start',
    '/game-chips/state', '/game-chips/claim-daily', '/game-chips/buy'
  ]);

  function isPlainObject(value) {
    if (value === null || typeof value !== 'object') return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function normalizePath(path) {
    if (typeof path !== 'string') throw new TypeError('[GameHost] API path must be a string');
    const normalized = path.trim();
    if (!normalized.startsWith('/') || normalized.includes('?') || normalized.includes('#') || normalized.includes('..') || normalized.includes('\\')) {
      throw new Error('[GameHost] Invalid API path');
    }
    if (!ALLOWED_API_PATHS.has(normalized)) throw new Error('[GameHost] API endpoint is not allowed: ' + normalized);
    return normalized;
  }

  function clonePayload(payload) {
    if (payload == null) return {};
    if (!isPlainObject(payload)) throw new TypeError('[GameHost] API payload must be a plain object');
    const result = {};
    for (const key of Object.keys(payload)) {
      if (key === '__proto__' || key === 'prototype' || key === 'constructor' || key === 'initData') continue;
      const descriptor = Object.getOwnPropertyDescriptor(payload, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
        throw new TypeError('[GameHost] Accessor properties are not allowed');
      }
      Object.defineProperty(result, key, { value: descriptor.value, enumerable: true, configurable: true, writable: true });
    }
    return result;
  }

  function createEventBus() {
    const listeners = new Map();
    let closed = false;
    function subscribe(eventName, callback) {
      if (typeof eventName === 'function') { callback = eventName; eventName = '*'; }
      if (typeof eventName !== 'string' || !eventName.trim()) throw new TypeError('[GameHost] Invalid event name');
      if (typeof callback !== 'function') throw new TypeError('[GameHost] Event callback must be a function');
      if (closed) return function noop() {};
      const name = eventName.trim();
      let group = listeners.get(name);
      if (!group) { group = new Set(); listeners.set(name, group); }
      group.add(callback);
      let active = true;
      return function unsubscribe() {
        if (!active) return;
        active = false;
        const current = listeners.get(name);
        if (!current) return;
        current.delete(callback);
        if (!current.size) listeners.delete(name);
      };
    }
    function publish(eventName, payload) {
      if (closed || typeof eventName !== 'string' || !eventName.trim()) return;
      const event = Object.freeze({ type: eventName, payload: payload === undefined ? null : payload, timestamp: Date.now() });
      const targets = [...(listeners.get(eventName) || []), ...(listeners.get('*') || [])];
      for (const callback of targets) {
        try { callback(event); } catch (error) { console.error('[GameHost] Event listener failed:', error); }
      }
    }
    function close() { if (!closed) { closed = true; listeners.clear(); } }
    function count(eventName) {
      if (eventName) return (listeners.get(eventName) || new Set()).size;
      let total = 0;
      for (const group of listeners.values()) total += group.size;
      return total;
    }
    return Object.freeze({ subscribe, publish, close, count, get closed() { return closed; } });
  }

  function createTransport(options) {
    if (!isPlainObject(options)) throw new TypeError('[GameHost] Transport options must be a plain object');
    const apiRequest = options.apiRequest;
    const sendHandler = options.send;
    if (typeof apiRequest !== 'function') throw new TypeError('[GameHost] apiRequest must be a function');
    if (sendHandler !== undefined && typeof sendHandler !== 'function') throw new TypeError('[GameHost] send must be a function');
    const events = createEventBus();
    let disposed = false;
    let activeRequests = 0;
    let activeSends = 0;

    async function request(path, payload) {
      if (disposed) throw new Error('[GameHost] Transport has been disposed');
      const endpoint = normalizePath(path);
      const body = clonePayload(payload);
      activeRequests++;
      try {
        const result = await apiRequest(endpoint, body);
        if (disposed) throw new Error('[GameHost] Transport disposed during request');
        if (result && typeof result === 'object' && result.error) {
          const error = new Error(String(result.error)); error.response = result; throw error;
        }
        events.publish('request:success', { path: endpoint, result });
        return result;
      } catch (error) {
        events.publish('request:error', { path: endpoint, message: error && error.message ? String(error.message) : 'Request failed' });
        throw error;
      } finally { activeRequests--; }
    }

    async function send() {
      if (disposed) throw new Error('[GameHost] Transport has been disposed');
      if (typeof sendHandler !== 'function') throw new Error('[GameHost] No message sender is configured. Use transport.request() for REST API operations.');
      const args = Array.from(arguments);
      activeSends++;
      try {
        const result = await sendHandler.apply(null, args);
        if (disposed) throw new Error('[GameHost] Transport disposed during send');
        events.publish('send:success', { result });
        return result;
      } catch (error) {
        events.publish('send:error', { message: error && error.message ? String(error.message) : 'Send failed' });
        throw error;
      } finally { activeSends--; }
    }

    function dispose() { if (disposed) return; disposed = true; events.close(); }
    return Object.freeze({
      request, send, subscribe: events.subscribe, publish: events.publish, dispose,
      get connected() { return !disposed; },
      get isDisposed() { return disposed; },
      get activeRequests() { return activeRequests; },
      get activeSends() { return activeSends; }
    });
  }

  function create(options) {
    if (!isPlainObject(options)) throw new TypeError('[GameHost] Options must be a plain object');
    const store = options.store || null;
    const haptic = options.haptic || null;
    const celebrate = options.celebrate || null;
    const report = options.report || null;
    const notifyHandler = options.notify || null;
    const navigateHandler = options.navigate || null;

    if (haptic !== null && typeof haptic !== 'function') throw new TypeError('[GameHost] haptic must be a function');
    if (celebrate !== null && typeof celebrate !== 'function') throw new TypeError('[GameHost] celebrate must be a function');
    if (notifyHandler !== null && typeof notifyHandler !== 'function') throw new TypeError('[GameHost] notify must be a function');
    if (navigateHandler !== null && typeof navigateHandler !== 'function') throw new TypeError('[GameHost] navigate must be a function');
    if (report !== null && typeof report !== 'function') throw new TypeError('[GameHost] report must be a function');

    const transport = createTransport({ apiRequest: options.apiRequest, send: options.send });
    let disposed = false;
    function assertActive() { if (disposed) throw new Error('[GameHost] Host has been disposed'); }

    const storage = Object.freeze({
      get(key, fallback) {
        assertActive();
        if (typeof key !== 'string' || !key.trim()) throw new TypeError('[GameHost] Invalid storage key');
        if (!store || typeof store.get !== 'function') return fallback === undefined ? null : fallback;
        const value = store.get(key);
        return value == null ? (fallback === undefined ? null : fallback) : value;
      },
      set(key, value) {
        assertActive();
        if (typeof key !== 'string' || !key.trim()) throw new TypeError('[GameHost] Invalid storage key');
        if (!store || typeof store.set !== 'function') throw new Error('[GameHost] Storage is not available');
        store.set(key, value);
      }
    });

    const effects = Object.freeze({
      haptic(type) {
        assertActive(); if (!haptic) return;
        try { haptic(type || 'light'); } catch (error) { console.warn('[GameHost] Haptic failed:', error); }
      },
      celebrate() {
        assertActive(); if (!celebrate) return;
        try { celebrate(); } catch (error) { console.warn('[GameHost] Celebrate effect failed:', error); }
      }
    });

    function notify(message, type) {
      assertActive(); if (!notifyHandler) return;
      try { return notifyHandler(String(message), type || 'info'); }
      catch (error) { console.warn('[GameHost] Notification failed:', error); }
    }
    function navigate(destination, data) {
      assertActive();
      if (!navigateHandler) throw new Error('[GameHost] Navigation is not available');
      return navigateHandler(destination, data);
    }
    function reportScore(score, final) {
      assertActive(); if (!report) return;
      try { return report(score, !!final); }
      catch (error) { console.warn('[GameHost] Score report failed:', error); }
    }

    const services = Object.freeze({
      request(path, payload) { assertActive(); return transport.request(path, payload); },
      notify, navigate, reportScore
    });

    function dispose() { if (disposed) return; disposed = true; transport.dispose(); }
    return Object.freeze({
      transport, storage, effects, services, notify, navigate, reportScore, dispose,
      get isDisposed() { return disposed; }
    });
  }

  Core.GameHost = Object.freeze({ version: VERSION, create, createTransport });
})(typeof globalThis !== 'undefined' ? globalThis : window);
