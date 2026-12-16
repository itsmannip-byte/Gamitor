/* Gamitor Game Loader v2.2.2 */
(function (root) {
  'use strict';
  const Core = root.GamitorCore = root.GamitorCore || {};
  if (Core.GameLoader) throw new Error('[GameLoader] Already initialized');
  const Registry = Core.GameRegistry;
  const SDK = Core.GameSDK;
  if (!Registry || !SDK) throw new Error('[GameLoader] GameRegistry and GameSDK are required');

  const instances = new Map();
  const byContainer = new WeakMap();
  const queues = new WeakMap();
  const pending = new Set();
  let disposed = false;
  let disposing = false;

  function assertAvailable() {
    if (disposed || disposing) throw new Error('[GameLoader] Loader is disposing or disposed');
  }
  function isElement(value) { return !!value && typeof value === 'object' && value.nodeType === 1; }
  function resolveContainer(value) {
    if (isElement(value)) return value;
    if (typeof value === 'string' && root.document) {
      const el = root.document.querySelector(value);
      if (el) return el;
    }
    throw new TypeError('[GameLoader] A valid container element or selector is required');
  }
  function enqueue(container, task) {
    const previous = queues.get(container) || Promise.resolve();
    const current = previous.catch(() => {}).then(task);
    queues.set(container, current.catch(() => {}));
    return current;
  }
  function normalizeEntry(entry) {
    if (typeof entry !== 'string' || !/^[a-zA-Z0-9_./-]+\.js$/.test(entry) || entry.startsWith('/') || entry.split('/').includes('..') || entry.includes('%') || entry.includes('\\')) {
      throw new Error('[GameLoader] Unsafe module path');
    }
    const base = root.document && root.document.baseURI ? root.document.baseURI : root.location.href;
    const url = new URL(entry, base);
    if (url.origin !== root.location.origin) throw new Error('[GameLoader] Cross-origin module paths are not allowed');
    return url.href;
  }
  function getRuntimeValue(name, fallback) {
    try { return typeof root[name] !== 'undefined' ? root[name] : fallback; } catch (_) { return fallback; }
  }
  function makeFallbackHost(options) {
    const opts = options || {};
    const transport = opts.transport;
    const store = opts.store || getRuntimeValue('store', null);
    const haptic = opts.haptic || getRuntimeValue('haptic', null);
    const celebrate = opts.celebrate || getRuntimeValue('celebrate', null);
    const report = opts.report || opts.reportScore || null;
    let active = true;
    const assert = () => { if (!active) throw new Error('[GameLoader] Host disposed'); };
    const storage = Object.freeze({
      get(k, d) { assert(); if (!store || typeof store.get !== 'function') return d == null ? null : d; const v = store.get(k); return v == null ? (d == null ? null : d) : v; },
      set(k, v) { assert(); if (!store || typeof store.set !== 'function') throw new Error('[GameLoader] Storage unavailable'); store.set(k, v); }
    });
    const effects = Object.freeze({
      haptic(type) { assert(); if (typeof haptic === 'function') { try { haptic(type || 'light'); } catch (e) { console.warn(e); } } },
      celebrate() { assert(); if (typeof celebrate === 'function') { try { celebrate(); } catch (e) { console.warn(e); } } }
    });
    const services = Object.freeze({
      request(path, payload) { assert(); if (!transport || typeof transport.request !== 'function') throw new Error('[GameLoader] Transport unavailable'); return transport.request(path, payload); },
      reportScore(score, final) { assert(); if (typeof report === 'function') return report(score, !!final); },
      notify(message) { assert(); const fn = getRuntimeValue('toast', null); if (typeof fn === 'function') fn(String(message)); },
      navigate(destination) { assert(); if (typeof opts.navigate === 'function') return opts.navigate(destination); }
    });
    return Object.freeze({transport,storage,effects,services,dispose(){if(!active)return;active=false;if(transport&&typeof transport.dispose==='function')transport.dispose();},get isDisposed(){return !active;}});
  }
  function createHost(options) {
    const opts = options || {};
    if (opts.host && opts.host !== true) return {host:opts.host, owned:false};
    const hostOptions = Object.assign({}, opts.hostOptions || {});
    const apiRequest = opts.apiRequest || hostOptions.apiRequest || getRuntimeValue('api', null);
    if (opts.transport) {
      return {host:makeFallbackHost({
        transport:opts.transport,
        store:hostOptions.store,
        haptic:hostOptions.haptic,
        celebrate:hostOptions.celebrate,
        report:opts.report || opts.reportScore || hostOptions.report || hostOptions.reportScore,
        navigate:hostOptions.navigate
      }), owned:true};
    }
    if (opts.host === false) {
      const transport = apiRequest ? {request:(path,payload)=>apiRequest(path,payload),dispose(){}} : null;
      return {host:makeFallbackHost({transport,store:hostOptions.store,haptic:hostOptions.haptic,celebrate:hostOptions.celebrate,report:opts.report || hostOptions.report}),owned:true};
    }
    if (!Core.GameHost || typeof Core.GameHost.create !== 'function') throw new Error('[GameLoader] GameHost is required');
    if (typeof apiRequest !== 'function') throw new Error('[GameLoader] Global api() or apiRequest option is required');
    const report = opts.report || opts.reportScore || hostOptions.report || hostOptions.reportScore || getRuntimeValue('reportScore', null);
    const host = Core.GameHost.create({
      apiRequest,
      store: hostOptions.store || getRuntimeValue('store', null),
      haptic: hostOptions.haptic || getRuntimeValue('haptic', null),
      celebrate: hostOptions.celebrate || getRuntimeValue('celebrate', null),
      report,
      notify: hostOptions.notify || getRuntimeValue('toast', null),
      navigate: hostOptions.navigate || null
    });
    return {host,owned:true};
  }
  function addStyles(descriptor) {
    const nodes = [];
    const styles = descriptor.metadata && Array.isArray(descriptor.metadata.styles) ? descriptor.metadata.styles : [];
    styles.forEach(path => {
      if (typeof path !== 'string' || !/^[a-zA-Z0-9_./-]+\.css$/.test(path) || path.startsWith('/') || path.split('/').includes('..')) throw new Error('[GameLoader] Unsafe stylesheet path');
      const link = root.document.createElement('link');
      link.rel = 'stylesheet'; link.href = new URL(path, root.document.baseURI).href;
      link.dataset.gamitorGame = descriptor.id;
      root.document.head.appendChild(link); nodes.push(link);
    });
    return nodes;
  }
  async function cleanupInstance(instance, reason) {
    if (!instance || instance.disposed) return;
    instance.disposed = true;
    instances.delete(instance.id);
    if (byContainer.get(instance.container) === instance) byContainer.delete(instance.container);
    try {
      if (instance.module && typeof instance.module.unmount === 'function') await instance.module.unmount(instance.context, instance.container, reason || 'unload');
    } catch (e) { console.error('[GameLoader] Module unmount failed:', e); }
    try {
      if (instance.gameResult && typeof instance.gameResult.unmount === 'function') await instance.gameResult.unmount(instance.context, instance.container, reason || 'unload');
      else if (typeof instance.gameResult === 'function') await instance.gameResult();
    } catch (e) { console.error('[GameLoader] Game result cleanup failed:', e); }
    try { if (instance.context && !instance.context.isDisposed) instance.context.dispose(); }
    catch (e) { console.error('[GameLoader] Context disposal failed:', e); }
    instance.styles.forEach(node => { try { node.remove(); } catch (_) {} });
    if (instance.options && instance.options.clearOnUnload !== false) {
      try { instance.container.replaceChildren(); } catch (_) { instance.container.innerHTML = ''; }
    }
  }
  async function unloadInternal(container, reason) {
    const instance = byContainer.get(container);
    if (!instance) return false;
    await cleanupInstance(instance, reason);
    return true;
  }
  async function loadInternal(gameId, container, options) {
    assertAvailable();
    const descriptor = Registry.get(gameId);
    if (!descriptor || !descriptor.enabled) throw new Error('[GameLoader] Game is not registered or disabled: ' + gameId);
    if (descriptor.type !== 'module') throw new Error('[GameLoader] Game is not a module: ' + gameId);
    await unloadInternal(container, 'replace');
    assertAvailable();

    const styles = addStyles(descriptor);
    let hostRecord = null, context = null, instance = null;
    try {
      hostRecord = createHost(options);
      context = SDK.createContext(gameId, {host:hostRecord.host,transport:options && options.transport,room:options && options.room,options});
      const moduleUrl = normalizeEntry(descriptor.entry);
      const module = await import(moduleUrl);
      assertAvailable();
      if (!module || typeof module.mount !== 'function') throw new Error('[GameLoader] Module must export mount(context, container)');
      instance = {
        id:gameId, gameId, container, descriptor, module, context,
        gameResult:null, host:hostRecord.host, hostOwned:hostRecord.owned,
        styles, options:options || {}, disposed:false, mountedAt:Date.now()
      };
      instances.set(gameId, instance);
      byContainer.set(container, instance);
      const result = await module.mount(context, container, options || {});
      if (instance.disposed || context.isDisposed) throw new Error('[GameLoader] Module was disposed during mount');
      instance.gameResult = result;
      return instance;
    } catch (error) {
      if (instance) await cleanupInstance(instance, 'mount-failed');
      else {
        if (context && !context.isDisposed) context.dispose();
        if (hostRecord && hostRecord.owned && !context) { try { hostRecord.host.dispose(); } catch (_) {} }
        styles.forEach(node => { try { node.remove(); } catch (_) {} });
      }
      throw error;
    }
  }
  function load(gameId, containerValue, options) {
    assertAvailable();
    if (typeof gameId !== 'string' || !gameId.trim()) return Promise.reject(new TypeError('[GameLoader] gameId is required'));
    let container;
    try { container = resolveContainer(containerValue); } catch (e) { return Promise.reject(e); }
    const task = enqueue(container, () => loadInternal(gameId, container, options || {}));
    pending.add(task);
    task.finally(() => pending.delete(task)).catch(() => {});
    return task;
  }
  function unload(target, reason) {
    if (typeof target === 'string' && instances.has(target)) {
      const instance = instances.get(target);
      return enqueue(instance.container, () => cleanupInstance(instance, reason));
    }
    let container;
    try { container = resolveContainer(target); } catch (e) { return Promise.reject(e); }
    return enqueue(container, () => unloadInternal(container, reason));
  }
  async function unloadAll(reason) {
    const current = Array.from(instances.values());
    await Promise.all(current.map(instance => enqueue(instance.container, () => cleanupInstance(instance, reason || 'unload-all'))));
    return current.length;
  }
  function getInstance(gameId) { return instances.get(gameId) || null; }
  function getInstanceByGameId(gameId) { return getInstance(gameId); }
  async function dispose() {
    if (disposed || disposing) return;
    disposing = true;
    await Promise.all(Array.from(pending).map(p => p.catch(() => {})));
    await unloadAll('loader-dispose');
    disposed = true; disposing = false;
  }
  const api = {
    version:'2.2.2', load, unload, unloadAll, getInstance, getInstanceByGameId,
    activeCount:() => instances.size,
    dispose,
    get isDisposed(){return disposed;}, get isDisposing(){return disposing;}, get pendingCount(){return pending.size;}
  };
  Core.GameLoader = Object.freeze(api);
})(typeof globalThis !== 'undefined' ? globalThis : window);
