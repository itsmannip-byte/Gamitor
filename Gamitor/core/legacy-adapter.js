/* Gamitor Legacy Adapter v2.0.0 */
(function (root) {
  'use strict';
  const Core = root.GamitorCore = root.GamitorCore || {};
  if (Core.LegacyAdapter) throw new Error('[LegacyAdapter] Already initialized');
  const Registry = Core.GameRegistry;
  if (!Registry) throw new Error('[LegacyAdapter] GameRegistry is required');
  let initialized = false;
  let sourceGames = [];
  const byId = new Map();

  function validGame(g) {
    if (!g || Object.getPrototypeOf(g) !== Object.prototype) throw new TypeError('[LegacyAdapter] Game must be a plain object');
    if (typeof g.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(g.id)) throw new TypeError('[LegacyAdapter] Invalid game id');
    if (typeof g.name !== 'string') throw new TypeError('[LegacyAdapter] Legacy game needs a name');
    if (g.mp && (typeof g.mp !== 'object' || typeof g.mp.render !== 'function')) throw new TypeError('[LegacyAdapter] Multiplayer renderer must provide render()');
    if (typeof g.start !== 'function' && !(g.mp && typeof g.mp.render === 'function')) throw new TypeError('[LegacyAdapter] Game needs start() or a multiplayer renderer');
  }
  function registerGames(games) {
    if (initialized) throw new Error('[LegacyAdapter] Already initialized');
    if (!Array.isArray(games)) throw new TypeError('[LegacyAdapter] Games must be an array');
    const ids = new Set();
    games.forEach(g => { validGame(g); if (ids.has(g.id) || Registry.has(g.id)) throw new Error('[LegacyAdapter] Duplicate game: ' + g.id); ids.add(g.id); });
    const descriptors = games.map(g => ({
      id:g.id, type:'legacy', legacyKey:g.id, mode:g.mp ? (typeof g.start === 'function' ? 'both' : 'multi') : 'single', enabled:!g.soon,
      name:g.name, description:g.desc || '', version:'legacy', category:g.cat || 'general',
      capabilities:{multiplayer:!!g.mp,bots:!!(g.mp && g.mp.bots),onlineRooms:!!g.mp},
      metadata:{emoji:g.emoji || '',color:g.color || '',low:!!g.low,noLb:!!g.noLb}
    }));
    Registry.registerBatch(descriptors);
    games.forEach(g => byId.set(g.id, g));
    sourceGames = games.slice(); initialized = true;
    return games.length;
  }
  function getLegacyGame(id) { return byId.get(id) || null; }
  function getLegacyStart(id) { const g = getLegacyGame(id); return g && g.start || null; }
  function getLegacyMultiplayerRenderer(id) { const g = getLegacyGame(id); return g && g.mp && g.mp.render || null; }
  function getInfo(id) { const g = getLegacyGame(id); return g ? Object.freeze({id:g.id,name:g.name,description:g.desc || '',hasMultiplayer:!!g.mp}) : null; }
  function list() { return sourceGames.slice(); }
  function getStatus() { return Object.freeze({initialized, count:byId.size, ids:Array.from(byId.keys())}); }
  Core.LegacyAdapter = Object.freeze({version:'2.0.0',registerGames,getLegacyGame,getLegacyStart,getLegacyMultiplayerRenderer,getInfo,list,getStatus,get isInitialized(){return initialized;}});
})(typeof globalThis !== 'undefined' ? globalThis : window);
