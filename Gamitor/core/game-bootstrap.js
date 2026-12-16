/* Gamitor Game Bootstrap v2.0.0 */
(function (root) {
  'use strict';
  const Core = root.GamitorCore = root.GamitorCore || {};
  if (Core.GameBootstrap) throw new Error('[GameBootstrap] Already initialized');
  const required = ['GameRegistry','GameSDK','GameLoader','LegacyAdapter'];
  let initialized = false;
  function inspect() {
    return Object.freeze({ready:required.every(k => !!Core[k]),missing:required.filter(k => !Core[k]),versions:Object.fromEntries(required.filter(k => Core[k]).map(k => [k,Core[k].version || 'unknown']))});
  }
  function validateGames(games) {
    if (!Array.isArray(games)) throw new TypeError('[GameBootstrap] Games must be an array');
    const ids = new Set();
    games.forEach(g => {
      if (!g || typeof g.id !== 'string') throw new TypeError('[GameBootstrap] Invalid game descriptor');
      if (ids.has(g.id)) throw new Error('[GameBootstrap] Duplicate game id: ' + g.id);
      ids.add(g.id);
      if (Core.GameRegistry.has(g.id)) throw new Error('[GameBootstrap] Registry collision: ' + g.id);
    });
    return Object.freeze({valid:true,count:games.length,ids:Array.from(ids)});
  }
  function initializeLegacy(games) {
    if (initialized) throw new Error('[GameBootstrap] Already initialized');
    const state = inspect();
    if (!state.ready) throw new Error('[GameBootstrap] Missing dependencies: ' + state.missing.join(', '));
    validateGames(games);
    const count = Core.LegacyAdapter.registerGames(games);
    initialized = true;
    return Object.freeze({initialized:true,count});
  }
  function getStatus() { return Object.freeze({initialized,dependencies:inspect()}); }
  Core.GameBootstrap = Object.freeze({version:'2.0.0',inspect,validateGames,initializeLegacy,getStatus,get isInitialized(){return initialized;}});
})(typeof globalThis !== 'undefined' ? globalThis : window);
