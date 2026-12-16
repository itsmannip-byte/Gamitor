/* Gamitor Game Registry v2.0.0 */
(function (root) {
  'use strict';
  const Core = root.GamitorCore = root.GamitorCore || {};
  if (Core.GameRegistry) throw new Error('[GameRegistry] Already initialized');

  const records = new Map();
  const TYPES = new Set(['module', 'legacy']);
  const MODES = new Set(['single', 'multi', 'both']);
  const CAPABILITIES = ['multiplayer', 'bots', 'onlineRooms'];

  function plain(value) {
    if (!value || typeof value !== 'object') return false;
    const p = Object.getPrototypeOf(value);
    return p === Object.prototype || p === null;
  }
  function clone(value, depth) {
    depth = depth || 0;
    if (depth > 12) throw new TypeError('[GameRegistry] Metadata is too deep');
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('[GameRegistry] Invalid number');
      return value;
    }
    if (Array.isArray(value)) return value.map(v => clone(v, depth + 1));
    if (!plain(value)) throw new TypeError('[GameRegistry] Metadata must contain only plain JSON-like values');
    const out = {};
    for (const key of Object.keys(value)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new TypeError('[GameRegistry] Unsafe metadata key');
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (!d || !Object.prototype.hasOwnProperty.call(d, 'value')) throw new TypeError('[GameRegistry] Metadata accessors are not allowed');
      out[key] = clone(d.value, depth + 1);
    }
    return out;
  }
  function freeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.keys(value).forEach(k => freeze(value[k]));
    return Object.freeze(value);
  }
  function normalize(input) {
    if (!plain(input)) throw new TypeError('[GameRegistry] Descriptor must be a plain object');
    const id = typeof input.id === 'string' ? input.id.trim() : '';
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) throw new TypeError('[GameRegistry] Invalid game id');
    const type = input.type;
    if (!TYPES.has(type)) throw new TypeError('[GameRegistry] type must be module or legacy');
    const mode = input.mode;
    if (!MODES.has(mode)) throw new TypeError('[GameRegistry] Invalid game mode');
    if (typeof input.enabled !== 'boolean') throw new TypeError('[GameRegistry] enabled must be boolean');
    const capabilities = input.capabilities;
    if (!plain(capabilities)) throw new TypeError('[GameRegistry] capabilities must be a plain object');
    const caps = {};
    for (const key of CAPABILITIES) {
      if (typeof capabilities[key] !== 'boolean') throw new TypeError('[GameRegistry] capability ' + key + ' must be boolean');
      caps[key] = capabilities[key];
    }
    if ((mode === 'multi' || mode === 'both') && !caps.multiplayer) throw new TypeError('[GameRegistry] Multiplayer mode requires multiplayer capability');
    if (mode === 'single' && caps.multiplayer) throw new TypeError('[GameRegistry] Single mode cannot enable multiplayer');
    if ((caps.bots || caps.onlineRooms) && !caps.multiplayer) throw new TypeError('[GameRegistry] bots/onlineRooms require multiplayer');
    let entry = null, legacyKey = null;
    if (type === 'module') {
      if (typeof input.entry !== 'string' || !/^[a-zA-Z0-9_./-]+\.js$/.test(input.entry) || input.entry.startsWith('/') || input.entry.split('/').includes('..')) throw new TypeError('[GameRegistry] Invalid module entry');
      entry = input.entry;
    } else {
      if (typeof input.legacyKey !== 'string' || !input.legacyKey.trim()) throw new TypeError('[GameRegistry] Legacy games require legacyKey');
      legacyKey = input.legacyKey.trim();
    }
    const out = {
      id, type, mode, enabled: input.enabled,
      name: typeof input.name === 'string' ? input.name : id,
      description: typeof input.description === 'string' ? input.description : '',
      version: typeof input.version === 'string' ? input.version : '1.0.0',
      category: typeof input.category === 'string' ? input.category : 'general',
      entry, legacyKey, capabilities: Object.freeze(caps),
      metadata: freeze(clone(input.metadata || {}))
    };
    return Object.freeze(out);
  }
  function register(input) {
    const item = normalize(input);
    if (records.has(item.id)) throw new Error('[GameRegistry] Game already registered: ' + item.id);
    records.set(item.id, item);
    return item;
  }
  function registerBatch(items) {
    if (!Array.isArray(items)) throw new TypeError('[GameRegistry] Batch must be an array');
    const prepared = items.map(normalize);
    const ids = new Set();
    for (const item of prepared) {
      if (ids.has(item.id) || records.has(item.id)) throw new Error('[GameRegistry] Duplicate game id: ' + item.id);
      ids.add(item.id);
    }
    prepared.forEach(item => records.set(item.id, item));
    return prepared.slice();
  }
  function registerLegacyFromArray(games) {
    if (!Array.isArray(games)) throw new TypeError('[GameRegistry] Legacy games must be an array');
    return registerBatch(games.map(g => ({
      id: g.id, type: 'legacy', legacyKey: g.id, mode: g.mp ? 'both' : 'single', enabled: !g.soon,
      name: g.name, description: g.desc || '', version: 'legacy', category: g.cat || 'general',
      capabilities: { multiplayer: !!g.mp, bots: !!(g.mp && g.mp.bots), onlineRooms: !!g.mp },
      metadata: { emoji: g.emoji || '', color: g.color || '', noLb: !!g.noLb }
    })));
  }
  function get(id) { return records.get(id) || null; }
  function has(id) { return records.has(id); }
  function list(options) {
    const opts = options || {};
    return Array.from(records.values()).filter(x => opts.includeDisabled || x.enabled).filter(x => !opts.type || x.type === opts.type);
  }
  const api = Object.freeze({version:'2.0.0', register, registerBatch, registerLegacyFromArray, get, has, list, count:() => records.size, ids:() => Array.from(records.keys())});
  Core.GameRegistry = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
