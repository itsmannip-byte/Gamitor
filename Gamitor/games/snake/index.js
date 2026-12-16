/* =========================================================
 * Gamitor Snake — standalone single-player game module
 * Contract: mount(context, container) / unmount(context, container)
 * ========================================================= */

const GRID = 20;
const BOARD = 400;
const SPEEDS = Object.freeze([
  { id: 'slow', label: 'آرام', ms: 245 },
  { id: 'normal', label: 'معمولی', ms: 220 },
  { id: 'fast', label: 'تند', ms: 195 }
]);
const VECTORS = Object.freeze({
  U: Object.freeze({ x: 0, y: -1 }),
  D: Object.freeze({ x: 0, y: 1 }),
  L: Object.freeze({ x: -1, y: 0 }),
  R: Object.freeze({ x: 1, y: 0 })
});

function opposite(a, b) { return !!a && !!b && a.x === -b.x && a.y === -b.y; }
function randomFood(snake, random = Math.random) {
  const occupied = new Set(snake.map(p => p.y * GRID + p.x));
  const free = [];
  for (let i = 0; i < GRID * GRID; i++) if (!occupied.has(i)) free.push({ x: i % GRID, y: Math.floor(i / GRID) });
  return free.length ? free[Math.floor(random() * free.length)] : null;
}
export function createInitialState(random = Math.random) {
  const snake = [
    { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }
  ];
  return { snake, direction: { ...VECTORS.R }, queue: [], food: randomFood(snake, random), score: 0, status: 'ready' };
}
export function queueDirection(state, key) {
  const next = VECTORS[key];
  if (!next || state.status === 'over') return false;
  const last = state.queue.length ? state.queue[state.queue.length - 1] : state.direction;
  if (opposite(last, next) || state.queue.length >= 2) return false;
  state.queue.push({ ...next });
  return true;
}
export function stepState(state, random = Math.random) {
  if (state.status !== 'running') return state;
  if (state.queue.length) state.direction = state.queue.shift();
  const head = state.snake[0];
  const next = { x: head.x + state.direction.x, y: head.y + state.direction.y };
  const eating = !!state.food && next.x === state.food.x && next.y === state.food.y;
  const body = eating ? state.snake : state.snake.slice(0, -1);
  if (next.x < 0 || next.y < 0 || next.x >= GRID || next.y >= GRID || body.some(p => p.x === next.x && p.y === next.y)) {
    state.status = 'over';
    return state;
  }
  state.snake.unshift(next);
  if (eating) {
    state.score++;
    state.food = randomFood(state.snake, random);
    if (!state.food) state.status = 'won';
  } else state.snake.pop();
  return state;
}

function el(doc, tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export async function mount(context, container) {
  if (!container || typeof container.replaceChildren !== 'function') throw new TypeError('[Snake] Invalid mount container');
  const host = context.host;
  const services = host.services;
  const effects = host.effects;
  const storage = host.storage;
  const doc = container.ownerDocument || document;
  let state = createInitialState();
  let timer = null;
  let destroyed = false;
  let speed = SPEEDS[0];
  let best = Number(storage.get('best_snake', 0)) || 0;
  let swipeStart = null;

  function installStyles() {
    if (doc.getElementById && doc.getElementById('gm-snake-styles')) return;
    const style = el(doc, 'style');
    style.id = 'gm-snake-styles';
    style.textContent = `
      .gm-snake{width:100%;max-width:480px;margin:0 auto;padding:4px 10px 18px;color:#f4f7ff;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;gap:12px}
      .gm-snake *{box-sizing:border-box}
      .gm-snake-top{width:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
      .gm-snake-stat{background:linear-gradient(145deg,#1b3454,#14263f);border:1px solid rgba(151,190,239,.15);border-radius:15px;padding:9px 8px;text-align:center;min-width:0}
      .gm-snake-stat small{display:block;color:#9fb4d1;font-size:11px;font-weight:700}.gm-snake-stat b{display:block;font-size:21px;line-height:1.35;font-weight:900;color:#f7fbff;font-variant-numeric:tabular-nums}
      .gm-snake-hint{width:100%;text-align:center;color:#b8c8df;font-size:12px;line-height:1.8;min-height:22px}
      .gm-snake-board-wrap{position:relative;width:min(100%,420px);aspect-ratio:1;border-radius:22px;padding:7px;background:linear-gradient(145deg,#29466d,#172b48);box-shadow:0 14px 35px rgba(0,0,0,.28),inset 0 1px rgba(255,255,255,.1);touch-action:none;overflow:hidden}
      .gm-snake-canvas{display:block;width:100%;height:100%;border-radius:16px;background:#0b1628;touch-action:none}
      .gm-snake-overlay{position:absolute;inset:7px;border-radius:16px;background:rgba(5,13,25,.76);backdrop-filter:blur(5px);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:22px;gap:10px}
      .gm-snake-overlay[hidden]{display:none}.gm-snake-overlay strong{font-size:24px;font-weight:900}.gm-snake-overlay span{font-size:13px;color:#c1d0e5;line-height:1.8}
      .gm-snake-primary{border:0;border-radius:15px;min-height:52px;padding:0 28px;background:linear-gradient(135deg,#63e0b4,#32b98d);color:#09271e;font-family:inherit;font-size:16px;font-weight:900;cursor:pointer;box-shadow:0 7px 18px rgba(50,185,141,.22)}
      .gm-snake-tools{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:9px}
      .gm-snake-tool{min-height:48px;border:1px solid rgba(148,183,228,.18);border-radius:14px;background:#1a304e;color:#edf4ff;font-family:inherit;font-size:14px;font-weight:800;cursor:pointer}
      .gm-snake-tool:disabled{opacity:.45;cursor:default}
      .gm-snake-speed{width:100%;display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
      .gm-snake-speed-label{font-size:12px;color:#aebfd7;font-weight:700}
      .gm-snake-speed button{min-width:74px;min-height:39px;border:1px solid rgba(148,183,228,.18);border-radius:12px;background:#152944;color:#cbd9ec;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer}
      .gm-snake-speed button.active{background:#294f70;border-color:#6edbb4;color:#fff;box-shadow:0 0 0 2px rgba(110,219,180,.12)}
      .gm-snake-controls{direction:ltr;display:grid;grid-template-columns:repeat(3,minmax(76px,88px));grid-template-rows:repeat(2,70px);grid-template-areas:'. up .' 'left down right';gap:9px;justify-content:center;width:100%;max-width:310px;margin:2px auto 0;touch-action:manipulation}
      .gm-snake-dir{border:1px solid rgba(160,194,235,.2);border-radius:19px;background:linear-gradient(145deg,#29476c,#1b3453);color:#f5f8ff;font-size:30px;font-weight:900;display:grid;place-items:center;min-width:76px;min-height:68px;box-shadow:0 5px 0 #10233b,0 8px 16px rgba(0,0,0,.2);cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:manipulation}
      .gm-snake-dir:active{transform:translateY(3px);box-shadow:0 2px 0 #10233b}.gm-snake-dir[data-dir=U]{grid-area:up}.gm-snake-dir[data-dir=L]{grid-area:left}.gm-snake-dir[data-dir=D]{grid-area:down}.gm-snake-dir[data-dir=R]{grid-area:right}
      .gm-snake-foot{font-size:11px;color:#8298b8;text-align:center;line-height:1.7}
      @media(max-width:360px){.gm-snake{padding-left:3px;padding-right:3px;gap:10px}.gm-snake-controls{grid-template-columns:repeat(3,minmax(72px,82px));grid-template-rows:repeat(2,66px);gap:8px}.gm-snake-dir{min-width:72px;min-height:64px;font-size:27px}.gm-snake-board-wrap{padding:5px;border-radius:17px}.gm-snake-overlay{inset:5px}}
      @media (hover:none) and (pointer:coarse){.gm-snake-controls{display:none}.gm-snake-foot{display:none}.gm-snake-hint{font-size:13px;min-height:24px}.gm-snake-board-wrap{touch-action:none;user-select:none;-webkit-user-select:none}}
      @media(prefers-reduced-motion:reduce){.gm-snake *{scroll-behavior:auto!important;transition:none!important}}
    `;
    (doc.head || doc.documentElement).appendChild(style);
  }

  installStyles();
  const root = el(doc, 'div', 'gm-snake');
  const top = el(doc, 'div', 'gm-snake-top');
  const scoreBox = el(doc, 'div', 'gm-snake-stat');
  const bestBox = el(doc, 'div', 'gm-snake-stat');
  const paceBox = el(doc, 'div', 'gm-snake-stat');
  const scoreLabel = el(doc, 'small', '', 'امتیاز');
  const scoreValue = el(doc, 'b', '', '۰');
  const bestLabel = el(doc, 'small', '', 'رکورد');
  const bestValue = el(doc, 'b', '', String(best).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]));
  const paceLabel = el(doc, 'small', '', 'سرعت');
  const paceValue = el(doc, 'b', '', 'آرام');
  scoreBox.append(scoreLabel, scoreValue); bestBox.append(bestLabel, bestValue); paceBox.append(paceLabel, paceValue); top.append(scoreBox, bestBox, paceBox);
  const hint = el(doc, 'div', 'gm-snake-hint', 'برای تغییر مسیر، روی صفحه بازی به جهت دلخواه بکش.');
  const boardWrap = el(doc, 'div', 'gm-snake-board-wrap');
  const canvas = el(doc, 'canvas', 'gm-snake-canvas');
  canvas.width = BOARD * (Math.min(2, Math.max(1, Number(doc.defaultView && doc.defaultView.devicePixelRatio) || 1)));
  canvas.height = canvas.width;
  canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'صفحه بازی مار');
  const overlay = el(doc, 'div', 'gm-snake-overlay');
  const overlayTitle = el(doc, 'strong', '', '🐍 آماده‌ای؟');
  const overlayText = el(doc, 'span', '', 'سیب‌ها را بخور و مراقب دیوارها و برخورد با خودت باش.');
  const startButton = el(doc, 'button', 'gm-snake-primary', 'شروع بازی'); startButton.type = 'button';
  overlay.append(overlayTitle, overlayText, startButton);
  boardWrap.append(canvas, overlay);
  const tools = el(doc, 'div', 'gm-snake-tools');
  const pauseButton = el(doc, 'button', 'gm-snake-tool', '⏸ مکث'); pauseButton.type = 'button'; pauseButton.disabled = true;
  const restartButton = el(doc, 'button', 'gm-snake-tool', '↻ شروع دوباره'); restartButton.type = 'button';
  tools.append(pauseButton, restartButton);
  const speedRow = el(doc, 'div', 'gm-snake-speed');
  speedRow.appendChild(el(doc, 'span', 'gm-snake-speed-label', 'تنظیم سرعت:'));
  const speedButtons = new Map();
  SPEEDS.forEach(item => {
    const b = el(doc, 'button', '', item.label); b.type = 'button'; b.dataset.speed = item.id;
    b.addEventListener('click', () => { speed = item; paceValue.textContent = item.label; updateSpeedButtons(); if (state.status === 'running') restartTimer(); effects.haptic('light'); });
    speedButtons.set(item.id, b); speedRow.appendChild(b);
  });
  const controls = el(doc, 'div', 'gm-snake-controls');
  const directions = [['U','▲','بالا'],['L','◀','چپ'],['D','▼','پایین'],['R','▶','راست']];
  directions.forEach(([dir, glyph, label]) => {
    const b = el(doc, 'button', 'gm-snake-dir', glyph); b.type = 'button'; b.dataset.dir = dir; b.setAttribute('aria-label', 'حرکت ' + label);
    b.addEventListener('click', () => handleDirection(dir)); controls.appendChild(b);
  });
  const foot = el(doc, 'div', 'gm-snake-foot', 'روی صفحه بکش یا از کلیدهای جهت‌دار / WASD استفاده کن · فاصله برای مکث');
  root.append(top, hint, boardWrap, tools, speedRow, controls, foot);
  container.replaceChildren(root);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('[Snake] Canvas 2D is not available');

  function updateSpeedButtons() {
    speedButtons.forEach((button, id) => { const active = id === speed.id; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active ? 'true' : 'false'); });
  }
  function setOverlay(title, message, action, visible = true) {
    overlayTitle.textContent = title; overlayText.textContent = message; startButton.textContent = action; overlay.hidden = !visible;
  }
  function draw() {
    const dpr = canvas.width / BOARD;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, BOARD, BOARD);
    ctx.fillStyle = '#0b1628'; ctx.fillRect(0, 0, BOARD, BOARD);
    ctx.strokeStyle = 'rgba(145,177,218,.075)'; ctx.lineWidth = 1;
    for (let i = 1; i < GRID; i++) { const p = i * (BOARD / GRID); ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, BOARD); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(BOARD, p); ctx.stroke(); }
    if (state.food) {
      const cx = state.food.x * 20 + 10, cy = state.food.y * 20 + 10;
      ctx.fillStyle = '#ff6e68'; ctx.beginPath(); ctx.arc(cx, cy + 1, 7.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#65d99c'; ctx.beginPath(); ctx.ellipse(cx + 4, cy - 8, 4, 2.2, -.55, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(cx - 2.5, cy - 2, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    state.snake.forEach((part, index) => {
      const x = part.x * 20 + 1.4, y = part.y * 20 + 1.4;
      const size = 17.2;
      ctx.fillStyle = index === 0 ? '#8af0c5' : `hsl(${155 - Math.min(index, 12) * 1.8} 54% ${55 - Math.min(index, 12) * .7}%)`;
      roundedRect(ctx, x, y, size, size, index === 0 ? 6 : 5); ctx.fill();
      if (index === 0) {
        ctx.fillStyle = '#102a2b';
        const dx = state.direction.x, dy = state.direction.y;
        const eyeA = { x: x + 8 + (dx * 3) + (dy * -3), y: y + 8 + (dy * 3) + (dx * 3) };
        const eyeB = { x: x + 8 + (dx * 3) + (dy * 3), y: y + 8 + (dy * 3) + (dx * -3) };
        ctx.beginPath(); ctx.arc(eyeA.x, eyeA.y, 1.35, 0, Math.PI * 2); ctx.arc(eyeB.x, eyeB.y, 1.35, 0, Math.PI * 2); ctx.fill();
      }
    });
  }
  function roundedRect(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function updateScore() {
    scoreValue.textContent = String(state.score).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    bestValue.textContent = String(best).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    services.reportScore(state.score, false);
  }
  function stopTimer() { if (timer !== null) clearInterval(timer); timer = null; }
  function startTimer() { stopTimer(); timer = setInterval(tick, speed.ms); }
  function restartTimer() { if (state.status === 'running') startTimer(); }
  function begin() {
    if (destroyed) return;
    if (state.status === 'over' || state.status === 'won') { state = createInitialState(); updateScore(); }
    state.status = 'running';
    setOverlay('', '', '', false); pauseButton.disabled = false; pauseButton.textContent = '⏸ مکث';
    hint.textContent = 'برای تغییر مسیر، روی صفحه بازی به چپ، راست، بالا یا پایین بکش.';
    startTimer(); draw(); effects.haptic('light');
  }
  function finish(won) {
    stopTimer(); state.status = won ? 'won' : 'over'; pauseButton.disabled = true;
    if (state.score > best) { best = state.score; storage.set('best_snake', best); }
    updateScore(); services.reportScore(state.score, true);
    if (won) { setOverlay('🏆 فوق‌العاده!', 'تمام خانه‌های صفحه را پر کردی.', 'بازی دوباره', true); effects.celebrate(); effects.haptic('win'); }
    else { setOverlay('🐍 بازی تموم شد', `امتیازت ${state.score} بود. یک بار دیگه امتحان کن!`, 'تلاش دوباره', true); effects.haptic('lose'); }
    hint.textContent = won ? 'تو برنده شدی!' : 'برای شروع دوباره دکمه تلاش دوباره را بزن.';
  }
  function tick() {
    if (destroyed || state.status !== 'running') return;
    const before = state.score;
    stepState(state);
    if (state.status === 'over' || state.status === 'won') { draw(); finish(state.status === 'won'); return; }
    if (state.score !== before) { updateScore(); effects.haptic('light'); }
    draw();
  }
  function handleDirection(dir) {
    if (destroyed || state.status === 'over' || state.status === 'won') return;
    const accepted = queueDirection(state, dir);
    if (!accepted) return;
    effects.haptic('light');
    if (state.status === 'ready' || state.status === 'paused') begin();
  }
  function togglePause() {
    if (state.status === 'ready') { begin(); return; }
    if (state.status === 'running') {
      stopTimer(); state.status = 'paused'; pauseButton.textContent = '▶ ادامه';
      setOverlay('⏸ بازی متوقف شد', 'هر وقت آماده بودی ادامه بده.', 'ادامه بازی', true); hint.textContent = 'بازی در حالت مکث است.';
    } else if (state.status === 'paused') begin();
  }
  function reset() {
    stopTimer(); state = createInitialState(); updateScore(); pauseButton.disabled = true; pauseButton.textContent = '⏸ مکث';
    setOverlay('🐍 آماده‌ای؟', 'سیب‌ها را بخور و مراقب دیوارها و برخورد با خودت باش.', 'شروع بازی', true);
    hint.textContent = 'برای تغییر مسیر، روی صفحه بازی به جهت دلخواه بکش.'; draw();
  }
  function onKey(event) {
    const map = { ArrowUp:'U', ArrowDown:'D', ArrowLeft:'L', ArrowRight:'R', w:'U', W:'U', s:'D', S:'D', a:'L', A:'L', d:'R', D:'R' };
    if (map[event.key]) { event.preventDefault(); handleDirection(map[event.key]); }
    else if (event.code === 'Space') { event.preventDefault(); togglePause(); }
  }
  function onPointerDown(event) { swipeStart = { x: event.clientX, y: event.clientY }; }
  function onPointerUp(event) {
    if (!swipeStart) return;
    const dx = event.clientX - swipeStart.x, dy = event.clientY - swipeStart.y; swipeStart = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    handleDirection(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'));
  }
  startButton.addEventListener('click', () => { if (state.status === 'paused') togglePause(); else begin(); });
  pauseButton.addEventListener('click', togglePause);
  restartButton.addEventListener('click', reset);
  boardWrap.addEventListener('pointerdown', onPointerDown);
  boardWrap.addEventListener('pointerup', onPointerUp);
  boardWrap.addEventListener('pointercancel', () => { swipeStart = null; });
  doc.addEventListener('keydown', onKey);
  updateSpeedButtons(); updateScore(); draw();

  function dispose() {
    if (destroyed) return;
    destroyed = true; stopTimer(); doc.removeEventListener('keydown', onKey);
    boardWrap.removeEventListener('pointerdown', onPointerDown); boardWrap.removeEventListener('pointerup', onPointerUp);
    container.replaceChildren();
  }
  return dispose;
}

export async function unmount(_context, container) {
  if (container && typeof container.replaceChildren === 'function') container.replaceChildren();
}
