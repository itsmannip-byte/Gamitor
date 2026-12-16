/* =========================================================
 * Gamitor — XO (Tic-Tac-Toe) Game Module
 * File: games/xo/index.js
 * Version: 1.0.3
 *
 * Contract:
 *   mount(context, container)
 *   unmount(context, container)
 *
 * Offline rules/AI remain client-side.
 * Online rules and validation remain server-side.
 * ========================================================= */

const LINES = Object.freeze([
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
]);

export function getWinner(board) {
  for (const line of LINES) {
    const mark = board[line[0]];
    if (mark && line.every(index => board[index] === mark)) {
      return mark;
    }
  }
  return null;
}

export function chooseBotMove(board, random = Math.random) {
  function findMove(mark) {
    for (const line of LINES) {
      const values = line.map(index => board[index]);
      if (
        values.filter(value => value === mark).length === 2 &&
        values.includes('')
      ) {
        return line[values.indexOf('')];
      }
    }
    return -1;
  }

  let move = findMove('O');
  if (move < 0) move = findMove('X');
  if (move < 0 && !board[4]) move = 4;

  if (move < 0) {
    const empty = board
      .map((value, index) => value ? -1 : index)
      .filter(index => index >= 0);

    if (!empty.length) return -1;
    move = empty[Math.min(empty.length - 1, Math.floor(random() * empty.length))];
  }

  return move;
}

function makeElement(document, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function clearContainer(container) {
  container.replaceChildren();
}

const XO_STYLE_ID = 'gamitor-xo-polish-v2';
const XO_STYLES = `
.gm-memory-shell{width:100%;max-width:460px;margin:0 auto;padding:12px 10px 18px;color:#f3f6ff;box-sizing:border-box}
.gm-memory-head{text-align:center;margin:5px 0 14px}.gm-memory-title{font-size:clamp(19px,5vw,25px);font-weight:900;letter-spacing:-.3px}.gm-memory-sub{font-size:12px;color:#c4d7cb;margin-top:5px;line-height:1.6}
.gm-memory-panel{background:linear-gradient(145deg,#173b32,#0d2924);border:1px solid #ffffff1c;border-radius:20px;padding:14px;box-shadow:0 14px 36px rgba(0,0,0,.22),inset 0 1px rgba(255,255,255,.05);margin:10px 0}
.gm-memory-actions{display:grid;gap:8px;margin-top:12px}.gm-memory-actions button{min-height:42px}
#stage .xo-shell{width:min(100%,440px);margin:8px auto 14px;padding:clamp(12px,3vw,20px);border:1px solid rgba(255,255,255,.14);border-radius:26px;background:linear-gradient(145deg,rgba(25,39,67,.96),rgba(12,19,36,.98));box-shadow:0 18px 45px rgba(0,0,0,.28),inset 0 1px rgba(255,255,255,.08);color:#f8fafc;position:relative;overflow:hidden}
#stage .xo-shell:before{content:"";position:absolute;inset:-45% -20% auto;height:180px;background:radial-gradient(ellipse,rgba(79,140,255,.19),transparent 68%);pointer-events:none}
#stage .xo-heading{position:relative;text-align:center;font-size:clamp(18px,4vw,23px);font-weight:950;margin:2px 0 13px;color:#fff;text-shadow:0 2px 14px rgba(80,140,255,.3)}
#stage .xo-subtitle{font-size:12px;font-weight:650;color:#aebbd0;margin-top:4px}
#stage .xo-shell .msg{position:relative;min-height:0;margin:0 auto 14px;padding:12px 14px;border-radius:15px;text-align:center;font-weight:900;background:rgba(255,255,255,.075);border:1px solid rgba(255,255,255,.12);color:#f8fafc;box-shadow:inset 0 1px rgba(255,255,255,.05)}
#stage .xo-shell .msg.xo-win{background:linear-gradient(135deg,rgba(22,163,74,.28),rgba(21,128,61,.15));border:1px solid rgba(74,222,128,.62);color:#bbf7d0;box-shadow:0 0 24px rgba(34,197,94,.13),inset 0 1px rgba(255,255,255,.08)}
#stage .xo-shell .msg.xo-lose{background:linear-gradient(135deg,rgba(220,38,38,.28),rgba(153,27,27,.15));border:1px solid rgba(248,113,113,.65);color:#fecaca;box-shadow:0 0 24px rgba(239,68,68,.13)}
#stage .xo-shell .msg.xo-draw{background:linear-gradient(135deg,rgba(202,138,4,.3),rgba(161,98,7,.16));border:1px solid rgba(250,204,21,.65);color:#fef08a;box-shadow:0 0 24px rgba(234,179,8,.13)}
#stage .xo-shell .xo{width:min(100%,360px);gap:9px;margin:0 auto;position:relative;z-index:1}
#stage .xo-shell .cell{aspect-ratio:1;border-radius:20px;border:1px solid rgba(255,255,255,.13);background:linear-gradient(145deg,#263752,#17243a);color:#fff;font-size:clamp(38px,10vw,62px);font-weight:1000;box-shadow:0 7px 15px rgba(0,0,0,.23),inset 0 1px rgba(255,255,255,.08);transition:transform .16s ease,filter .16s ease,border-color .16s ease}
#stage .xo-shell .cell:not(:disabled):hover{transform:translateY(-3px);filter:brightness(1.2);border-color:rgba(147,197,253,.6)}
#stage .xo-shell .cell.X{color:#ff4545;text-shadow:0 0 18px rgba(255,45,45,.35);background:linear-gradient(145deg,#3a2634,#241c2b);border-color:rgba(248,113,113,.32)}
#stage .xo-shell .cell.O{color:#fff;text-shadow:0 0 18px rgba(255,255,255,.3);background:linear-gradient(145deg,#34445a,#202b3d);border-color:rgba(255,255,255,.4)}
#stage .xo-shell .cell:disabled{opacity:1;cursor:default}
#stage .xo-shell .btn{position:relative;margin:14px auto 0;min-width:150px;border-radius:14px;padding:11px 22px;background:linear-gradient(135deg,#4f8cff,#315fca);color:white;box-shadow:0 8px 18px rgba(49,95,202,.28);border:1px solid rgba(255,255,255,.17)}
#stage .xo-shell .btn.xo-exit{background:linear-gradient(135deg,#ef4444,#b91c1c);box-shadow:0 8px 18px rgba(185,28,28,.24)}
#stage .xo-shell .xo-party{position:absolute;inset:0;z-index:4;pointer-events:none;overflow:hidden;border-radius:26px}
#stage .xo-shell .xo-party i{position:absolute;top:-14px;width:8px;height:13px;border-radius:3px;background:var(--confetti);opacity:.9;animation:xoRain var(--duration) linear infinite;animation-delay:var(--delay);left:var(--left);transform:rotate(var(--rotate))}
@keyframes xoRain{0%{transform:translateY(-15px) rotate(0deg);opacity:0}10%{opacity:1}100%{transform:translateY(520px) rotate(720deg);opacity:.85}}
#stage .xo-left-card{width:min(100%,420px);margin:20px auto;padding:22px 18px;border-radius:22px;text-align:center;background:linear-gradient(145deg,rgba(127,29,29,.45),rgba(30,20,35,.96));border:1px solid rgba(248,113,113,.55);box-shadow:0 15px 40px rgba(0,0,0,.25)}
#stage .xo-left-title{font-size:20px;font-weight:950;color:#fecaca;margin-bottom:8px}
#stage .xo-left-detail{font-size:14px;color:#e5e7eb;line-height:1.8}
#stage .xo-countdown{position:absolute;inset:0;z-index:8;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;border-radius:26px;background:rgba(5,10,22,.78);backdrop-filter:blur(5px);color:#fff;text-align:center;pointer-events:none}
#stage .xo-countdown strong{display:grid;place-items:center;width:104px;height:104px;border:3px solid rgba(147,197,253,.85);border-radius:50%;background:linear-gradient(145deg,#315fca,#172b52);box-shadow:0 0 36px rgba(79,140,255,.38);font-size:54px;font-weight:1000;animation:xoCountPulse .85s ease-in-out infinite alternate}
#stage .xo-countdown span{font-size:15px;font-weight:850;color:#dbeafe}
@keyframes xoCountPulse{from{transform:scale(.94);filter:brightness(.9)}to{transform:scale(1.04);filter:brightness(1.2)}}
`;

function installXoStyles(doc) {
  let style = doc.getElementById(XO_STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = XO_STYLE_ID;
    style.textContent = XO_STYLES;
    (doc.head || doc.documentElement).appendChild(style);
  }
  return style;
}

function addCelebration(doc, shell) {
  const party = makeElement(doc, 'div', 'xo-party');
  party.setAttribute('aria-hidden', 'true');
  const colors = ['#facc15','#fb7185','#60a5fa','#4ade80','#c084fc','#fff'];
  for (let i = 0; i < 30; i += 1) {
    const bit = makeElement(doc, 'i');
    bit.style.setProperty('--left', (i * 37 % 100) + '%');
    bit.style.setProperty('--delay', (-(i % 12) * .22) + 's');
    bit.style.setProperty('--duration', (2.3 + (i % 5) * .35) + 's');
    bit.style.setProperty('--rotate', (i * 29 % 180) + 'deg');
    bit.style.setProperty('--confetti', colors[i % colors.length]);
    party.appendChild(bit);
  }
  shell.appendChild(party);
  return party;
}

function getHost(context) {
  if (!context || !context.host) {
    throw new Error('[XO] GameHost is required.');
  }
  return context.host;
}

function safePlayers(view) {
  return Array.isArray(view && view.players) ? view.players : [];
}

export async function mount(context, container) {
  if (!container || typeof container.replaceChildren !== 'function') {
    throw new TypeError('[XO] A valid container is required.');
  }

  const host = getHost(context);
  const doc = container.ownerDocument || document;
  const storage = host.storage;
  const effects = host.effects;
  const services = host.services;
  const styleElement = installXoStyles(doc);

  let destroyed = false;
  let roomRequestPending = false;
  let offline = null;
  let online = null;
  const timers = new Set();

  function later(callback, delay) {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!destroyed) callback();
    }, delay);
    timers.add(id);
    return id;
  }

  function clearTimers() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }

  function beginOnlineCountdown() {
    if (!online || !online.alive || online.countdownActive) return;
    online.countdownActive = true;
    online.countdown = 3;
    const tick = () => {
      if (!online || !online.alive || destroyed) return;
      online.countdown -= 1;
      if (online.countdown <= 0) {
        online.countdown = 0;
        online.countdownActive = false;
        online.countdownTimer = null;
        renderOnline();
        return;
      }
      renderOnline();
      online.countdownTimer = later(tick, 1000);
    };
    online.countdownTimer = later(tick, 1000);
  }

  function stopOffline() {
    if (!offline) return;
    offline.active = false;
    if (offline.aiTimer) {
      clearTimeout(offline.aiTimer);
      timers.delete(offline.aiTimer);
      offline.aiTimer = null;
    }
    offline = null;
  }

  function stopOnline(sendLeave) {
    if (!online) return;
    const current = online;
    online = null;
    current.alive = false;

    if (current.pollTimer) {
      clearTimeout(current.pollTimer);
      timers.delete(current.pollTimer);
      current.pollTimer = null;
    }
    if (current.countdownTimer) {
      clearTimeout(current.countdownTimer);
      timers.delete(current.countdownTimer);
      current.countdownTimer = null;
    }

    if (current.frameTimers) {
      for (const id of current.frameTimers) {
        clearTimeout(id);
        timers.delete(id);
      }
      current.frameTimers.clear();
    }

    if (
      sendLeave &&
      current.view &&
      current.view.code
    ) {
      services.request('/room/leave', { code: current.view.code })
        .catch(() => {});
    }
  }

  function setGlobalHud(visible) {
    const hud = doc.getElementById('globalHud');
    if (hud) hud.classList.toggle('hide', !visible);
  }

  function makeShell(title, subtitle) {
    const shell = makeElement(doc, 'section', 'xo-shell');
    const heading = makeElement(doc, 'div', 'xo-heading', title || 'دوز');
    if (subtitle) heading.appendChild(makeElement(doc, 'div', 'xo-subtitle', subtitle));
    shell.appendChild(heading);
    return shell;
  }

  function isOpponentLeft(state) {
    if (!state || state.status === 'waiting' || !Array.isArray(state.online)) return false;
    const opponentSeat = 1 - (Number(state.you) || 0);
    return Array.isArray(state.uids) && state.uids[opponentSeat] >= 0 && state.online[opponentSeat] === false;
  }

  function renderOpponentLeft() {
    if (!online || !online.alive) return;
    clearContainer(container);
    const shell = makeShell('ارتباط بازی قطع شد', 'وضعیت اتاق آنلاین');
    const card = makeElement(doc, 'div', 'xo-left-card');
    card.append(
      makeElement(doc, 'div', 'xo-left-title', 'حریفت از بازی خارج شد'),
      makeElement(doc, 'div', 'xo-left-detail', 'بازیکن مقابل لفت داده و دیگر در این دست حضور ندارد. برای برگشت به صفحه بازی، دکمه زیر را بزن.')
    );
    const exit = makeElement(doc, 'button', 'btn xo-exit', 'خروج از بازی');
    exit.type = 'button';
    exit.addEventListener('click', async () => {
      exit.disabled = true;
      exit.textContent = 'در حال خروج...';
      try {
        if (online && online.view && online.view.code) {
          await services.request('/room/leave', { code: online.view.code });
        }
      } catch (_) {}
      if (typeof window.home === 'function') window.home();
      else {
        stopOnline(false);
        renderChooser();
      }
    });
    card.appendChild(exit);
    shell.appendChild(card);
    container.appendChild(shell);
  }

  function renderChooser() {
    stopOffline();
    stopOnline(false);
    setGlobalHud(false);
    clearContainer(container);

    const shell = makeElement(doc, 'div', 'gm-memory-shell');
    const head = makeElement(doc, 'div', 'gm-memory-head');
    head.append(makeElement(doc, 'div', 'gm-memory-title', 'چطوری بازی کنیم؟'));
    head.append(makeElement(doc, 'div', 'gm-memory-sub', 'یکی از روش‌های زیر رو برای شروع انتخاب کن.'));
    const panel = makeElement(doc, 'div', 'gm-memory-panel');
    const sharedMenu = globalThis.GamitorCore && globalThis.GamitorCore.GameStartMenu;
    const choices = [
      {label: '🎲 حریف تصادفی', description: 'بازی آنلاین با یک بازیکن دیگر', onClick: () => createOrQuickRoom(true)},
      {label: '👥 بازی با دوست', description: 'ساخت اتاق و دعوت با کد', onClick: () => createOrQuickRoom(false)},
      {label: '🧠 بازی تک‌نفره', description: 'تمرین و ثبت رکورد شخصی', onClick: () => startOffline()}
    ];
    if (sharedMenu) panel.appendChild(sharedMenu.create(doc, {choices}).element);
    else choices.forEach(choice => {
      const b = makeElement(doc, 'button', 'btn wide', choice.label + ' — ' + choice.description);
      b.type = 'button'; b.addEventListener('click', choice.onClick); panel.appendChild(b);
    });
    const actions = makeElement(doc, 'div', 'gm-memory-actions');
    const back = makeElement(doc, 'button', 'btn', 'بازگشت به صفحه اصلی');
    back.type = 'button'; back.addEventListener('click', () => { if (typeof window.home === 'function') window.home(); });
    actions.appendChild(back);
    shell.append(head, panel, actions);
    container.appendChild(shell);
  }

  function updateScore(wins, final) {
    if (services && typeof services.reportScore === 'function') {
      services.reportScore(wins, !!final);
    }
  }

  function startOffline() {
    if (destroyed) return;

    stopOnline(false);
    stopOffline();
    setGlobalHud(true);

    const saved = storage.get('xo_wins', 0);
    const wins = Number.isFinite(Number(saved)) ? Number(saved) : 0;

    offline = {
      active: true,
      board: Array(9).fill(''),
      over: false,
      thinking: false,
      wins,
      seen: Array(9).fill(false),
      messageText: 'نوبت توئه (❌)',
      aiTimer: null
    };

    updateScore(wins, false);
    renderOffline();
  }

  function renderOffline() {
    if (!offline || !offline.active || destroyed) return;

    const state = offline;
    clearContainer(container);

    const shell = makeShell('دوز', '❌ تو: X قرمز  •  ⭕ ربات: O سفید');
    const messageClass = state.messageText === 'بردی! 🎉' ? 'msg xo-win' : state.messageText === 'باختی 😅' ? 'msg xo-lose' : state.messageText === 'مساوی شد' ? 'msg xo-draw' : 'msg';
    const message = makeElement(doc, 'div', messageClass, state.messageText || 'نوبت توئه (X)');
    const boardElement = makeElement(doc, 'div', 'xo');
    const restart = state.over ? makeRestartButton('🔄 شروع دست جدید', () => startOffline()) : null;

    state.board.forEach((mark, index) => {
      const cell = makeElement(
        doc,
        'button',
        'cell' + (mark ? ' ' + mark : '') + (mark && !state.seen[index] ? ' pop' : ''),
        mark || ''
      );
      cell.type = 'button';
      cell.setAttribute('aria-label', mark ? (mark === 'X' ? 'خانه ضربدر' : 'خانه دایره') : 'خانه خالی');
      cell.disabled = state.over || state.thinking || !!mark;
      cell.addEventListener('click', () => playOffline(index));
      boardElement.appendChild(cell);
      if (mark) state.seen[index] = true;
    });

    shell.append(message, boardElement);
    // A new-round button is shown only after the current round has ended.
    if (restart) shell.appendChild(restart);
    if (state.over && state.messageText === 'بردی! 🎉') addCelebration(doc, shell);
    container.appendChild(shell);
    state.message = message;
  }

  function finishOffline(result) {
    if (!offline || offline.over) return;
    offline.over = true;
    offline.thinking = false;

    if (result === 'X') {
      offline.wins += 1;
      storage.set('xo_wins', offline.wins);
      offline.messageText = 'بردی! 🎉';
      effects.celebrate();
      effects.haptic('win');
      updateScore(offline.wins, true);
    } else if (result === 'O') {
      offline.messageText = 'باختی 😅';
    } else {
      offline.messageText = 'مساوی شد';
    }

    renderOffline();
  }

  function playOffline(index) {
    if (!offline || !offline.active || offline.over || offline.thinking || offline.board[index]) return;

    effects.haptic('light');
    offline.board[index] = 'X';

    const winner = getWinner(offline.board);
    if (winner) return finishOffline(winner);
    if (!offline.board.includes('')) return finishOffline('draw');

    offline.thinking = true;
    offline.messageText = 'ربات داره فکر می‌کنه...';
    renderOffline();

    offline.aiTimer = later(() => {
      if (!offline || !offline.active || destroyed) return;

      const move = chooseBotMove(offline.board);
      if (move >= 0) offline.board[move] = 'O';

      const botWinner = getWinner(offline.board);
      if (botWinner) {
        offline.over = false;
        finishOffline(botWinner);
      } else if (!offline.board.includes('')) {
        offline.over = false;
        finishOffline('draw');
      } else {
        offline.thinking = false;
        offline.messageText = 'نوبت توئه (❌)';
        renderOffline();
      }

      if (offline) offline.aiTimer = null;
    }, 700);
  }

  async function createOrQuickRoom(quick) {
    if (destroyed || roomRequestPending) return;
    roomRequestPending = true;

    stopOffline();
    stopOnline(false);
    clearContainer(container);
    const waiting = makeElement(doc, 'div', 'msg', quick ? 'در حال پیدا کردن حریف...' : 'در حال ساخت اتاق...');
    container.appendChild(waiting);

    try {
      const result = quick
        ? await services.request('/room/quick', { game: 'xo' })
        : await services.request('/room/create', { game: 'xo', bots: false });

      if (destroyed) return;
      if (!result || !result.code) {
        throw new Error((result && result.error) || 'اتاق ساخته نشد. دوباره امتحان کن.');
      }
      startOnline(result);
    } catch (error) {
      if (destroyed) return;
      clearContainer(container);
      const message = makeElement(doc, 'div', 'msg', error && error.message ? error.message : 'اتصال برقرار نشد، دوباره امتحان کن.');
      const retry = makeElement(doc, 'button', 'btn', 'تلاش دوباره');
      retry.type = 'button';
      retry.addEventListener('click', renderChooser);
      container.append(message, retry);
    } finally {
      roomRequestPending = false;
    }
  }

  function renderLobby(state) {
    if (!online || !online.alive) return;
    clearContainer(container);

    if (String(state.code || '').charAt(0) === 'Q') {
      const title = makeElement(doc, 'div', 'msg srch', '🔎 در حال پیدا کردن حریف...');
      const detail = makeElement(doc, 'div', 'msg', 'به‌محض اینکه یکی وصل بشه بازی شروع می‌شه. تا اون موقع صفحه رو باز نگه دار.');
      detail.style.cssText = 'font-size:13px;color:var(--mute)';
      const cancel = makeElement(doc, 'button', 'btn', 'لغو');
      cancel.type = 'button';
      cancel.addEventListener('click', () => {
        if (typeof window.home === 'function') window.home();
        else {
          stopOnline(true);
          renderChooser();
        }
      });
      container.append(title, detail, cancel);
      return;
    }

    const title = makeElement(doc, 'div', 'msg', 'منتظر دوستت...');
    const code = makeElement(doc, 'div', 'code', String(state.code || ''));
    const invite = makeElement(doc, 'button', 'btn', '📨 دعوت دوست');
    invite.type = 'button';
    invite.addEventListener('click', () => {
      if (typeof window.invite === 'function') window.invite(state.code);
      else if (navigator.clipboard) navigator.clipboard.writeText(String(state.code || '')).catch(() => {});
    });

    const players = makeElement(
      doc,
      'div',
      'msg',
      'بازیکنان: ' + safePlayers(state).join('، ') + ' (' + safePlayers(state).length + '/' + (state.max || 2) + ')'
    );
    players.style.cssText = 'font-size:13px;color:var(--mute)';
    container.append(title, code, invite, players);
  }

  function setOnlineStatus(state, onlineFlags) {
    const target = doc.getElementById('onl');
    if (!target || !Array.isArray(state.uids) || !Array.isArray(onlineFlags)) return;

    const names = safePlayers(state).map((name, index) => {
      if (index === state.you || state.uids[index] < 0) return '';
      return (onlineFlags[index] ? '🟢 ' : '⚫ ') + String(name || 'بازیکن');
    }).filter(Boolean);

    target.textContent = names.join('     ');
  }

  function showEntrance(state) {
    if (!online || online.entered || !Array.isArray(state.tiers)) return;
    online.entered = true;

    state.tiers.forEach((tier, index) => {
      if (tier > 0 && typeof window.entrance === 'function') {
        later(() => {
          const name = String(safePlayers(state)[index] || 'بازیکن').replace(/ [👑💎]$/u, '');
          window.entrance(name, tier);
        }, 400 + index * 2300);
      }
    });
  }

  function makeRestartButton(label, onClick) {
    const button = makeElement(doc, 'button', 'xo-restart', label);
    button.type = 'button';
    button.setAttribute('aria-label', 'شروع دست جدید');
    // Explicit important inline properties keep the control visible on desktop and mobile,
    // regardless of global .btn/.hide rules or responsive site styles.
    button.style.cssText = [
      'display:flex!important', 'visibility:visible!important', 'opacity:1!important',
      'position:relative', 'z-index:20', 'box-sizing:border-box',
      'align-items:center', 'justify-content:center', 'width:min(100%,280px)',
      'min-height:52px', 'margin:18px auto 6px', 'padding:13px 20px',
      'border:1px solid #86efac', 'border-radius:15px',
      'background:linear-gradient(135deg,#16a34a,#15803d)', 'color:#ffffff',
      'font-size:16px', 'font-weight:900', 'line-height:1.4', 'text-align:center',
      'box-shadow:0 9px 22px rgba(22,163,74,.3)', 'cursor:pointer', 'pointer-events:auto'
    ].join(';');
    button.addEventListener('click', onClick);
    return button;
  }

  function renderOnlineGame(state) {
    if (!online || !online.alive || destroyed) return;

    const gameState = state.state || {};
    const mySeat = Number(state.you) || 0;
    const opponent = String(safePlayers(state)[1 - mySeat] || 'حریف');
    const won = gameState.w;

    if (isOpponentLeft(state)) {
      renderOpponentLeft();
      return;
    }

    clearContainer(container);
    const shell = makeShell('دوز آنلاین', 'X قرمز  •  O سفید');

    let messageText;
    if (online.countdownActive) {
      messageText = 'بازی به‌زودی شروع می‌شود';
    } else if (won === null || won === undefined) {
      messageText = gameState.turn === mySeat
        ? 'نوبت توئه (' + (mySeat ? 'O' : 'X') + ')'
        : 'نوبت ' + opponent + '...';
    } else if (won === 'draw') {
      messageText = 'مساوی شد';
    } else {
      messageText = won === mySeat ? 'بردی! 🎉' : 'باختی 😅';
    }

    const messageClass = won === null || won === undefined ? 'msg' : won === 'draw' ? 'msg xo-draw' : won === mySeat ? 'msg xo-win' : 'msg xo-lose';
    const message = makeElement(doc, 'div', messageClass, messageText);
    const boardElement = makeElement(doc, 'div', 'xo');
    const board = Array.isArray(gameState.b) ? gameState.b : Array(9).fill('');

    board.forEach((mark, index) => {
      const cell = makeElement(
        doc,
        'button',
        'cell' + (mark ? ' ' + mark : '') + (mark && !(online.previousBoard || [])[index] ? ' pop' : ''),
        mark || ''
      );
      cell.type = 'button';
      cell.disabled = online.countdownActive || won !== null && won !== undefined || gameState.turn !== mySeat || !!mark || online.playing;
      cell.addEventListener('click', () => {
        if (
          !online || !online.alive || online.playing ||
          gameState.w !== null || gameState.turn !== mySeat || mark
        ) return;

        effects.haptic('light');
        services.request('/room/move', {
          code: online.view.code,
          move: { i: index }
        }).then(applyOnlineResult).catch(showOnlineError);
      });
      boardElement.appendChild(cell);
    });

    online.previousBoard = board.slice();

    shell.append(message, boardElement);
    if (online.countdownActive) {
      const countdown = makeElement(doc, 'div', 'xo-countdown');
      countdown.append(
        makeElement(doc, 'strong', '', String(online.countdown || 3)),
        makeElement(doc, 'span', '', 'آماده شو! بازی شروع می‌شود')
      );
      shell.appendChild(countdown);
    }
    // Do not create the restart control at all until the server marks the round finished.
    if (won !== null && won !== undefined) {
      const again = makeRestartButton('🔄 شروع دست جدید', () => {
        if (!online || !online.alive) return;
        services.request('/room/reset', { code: online.view.code })
          .then(applyOnlineResult)
          .catch(showOnlineError);
      });
      shell.appendChild(again);
    }
    if (won !== null && won !== undefined && won === mySeat) addCelebration(doc, shell);
    container.appendChild(shell);

    if (won === null || won === undefined) {
      online.fxPlayed = false;
    } else if (!online.fxPlayed) {
      online.fxPlayed = true;
      if (won === mySeat) {
        effects.celebrate();
        effects.haptic('win');
      } else if (won !== 'draw') {
        effects.haptic('lose');
      }
    }
  }

  function renderOnline() {
    if (!online || !online.alive) return;
    const view = online.view;

    if (view.status === 'waiting') {
      renderLobby(view);
    } else {
      renderOnlineGame(view);
      showEntrance(view);
    }

    if (view.online) setOnlineStatus(view, view.online);
  }

  function playOnlineFrames(data) {
    if (!online || !online.alive) return;

    online.version = data.v;
    const frames = Array.isArray(data.frames) && data.frames.length > 1
      ? data.frames
      : null;

    if (!frames) {
      online.view = data;
      renderOnline();
      return;
    }

    online.playing = true;
    container.classList.add('lock');
    let index = 0;

    const step = () => {
      if (!online || !online.alive || destroyed) return;
      online.view = Object.assign({}, data, { state: frames[index].s });
      renderOnline();
      const hold = Math.max(650, Number(frames[index].h) || 0);
      index += 1;

      if (index < frames.length) {
        let id = null;
        id = later(() => {
          if (online && online.frameTimers) online.frameTimers.delete(id);
          step();
        }, hold);
        online.frameTimers.add(id);
      } else {
        online.playing = false;
        container.classList.remove('lock');
        online.view = data;
        renderOnline();
      }
    };

    step();
  }

  function applyOnlineResult(data) {
    if (!online || !online.alive || destroyed || !data) return;
    if (data.error) {
      showOnlineError(new Error(String(data.error)));
      return;
    }
    const previousState = online.view && online.view.state;
    const nextState = data.state;
    const nextBoard = nextState && Array.isArray(nextState.b) ? nextState.b : [];
    const emptyBoard = nextBoard.length === 9 && nextBoard.every(cell => !cell);
    const justStarted = online.view && online.view.status === 'waiting' && data.status === 'playing';
    const newRound = previousState && previousState.w !== null && previousState.w !== undefined && nextState && (nextState.w === null || nextState.w === undefined) && emptyBoard;
    if (justStarted || newRound) beginOnlineCountdown();
    playOnlineFrames(data);
  }

  function showOnlineError(error) {
    if (!online || !online.alive || destroyed) return;
    const message = error && error.message
      ? error.message
      : 'اتصال برقرار نشد، دوباره امتحان کن.';
    const notice = makeElement(doc, 'div', 'msg', message);
    container.prepend(notice);
  }

  function schedulePoll() {
    if (!online || !online.alive || destroyed) return;

    online.pollTimer = later(async () => {
      if (!online || !online.alive || destroyed) return;

      try {
        const data = await services.request('/room/state', {
          code: online.view.code,
          v: online.version
        });

        if (!online || !online.alive || destroyed || !data) return;

        if (data.online) {
          online.view.online = data.online;
          setOnlineStatus(online.view, data.online);
          if (isOpponentLeft(online.view)) renderOnline();
        }
        if (!online.playing && !data.same && !data.error) {
          applyOnlineResult(data);
        }
      } catch (_) {
        // Temporary polling errors are intentionally silent, as in the old room loop.
      } finally {
        if (online && online.alive && !destroyed) schedulePoll();
      }
    }, 2000);
  }

  function startOnline(roomView) {
    if (destroyed || !roomView || !roomView.code) return;

    stopOffline();
    stopOnline(false);

    online = {
      alive: true,
      view: roomView,
      version: Number(roomView.v) || 0,
      playing: false,
      pollTimer: null,
      countdownTimer: null,
      countdownActive: false,
      countdown: 0,
      frameTimers: new Set(),
      previousBoard: [],
      fxPlayed: false,
      entered: false
    };
    const initialState = roomView.state;
    if (roomView.status === 'playing' && initialState && Array.isArray(initialState.b) && initialState.b.length === 9 && initialState.b.every(cell => !cell)) {
      beginOnlineCountdown();
    }

    const status = doc.getElementById('onl');
    if (status) status.textContent = '';

    renderOnline();
    schedulePoll();
  }

  function cleanup(sendLeave) {
    if (destroyed) return;
    destroyed = true;
    stopOffline();
    stopOnline(sendLeave !== false);
    clearTimers();
    if (styleElement && styleElement.parentNode) styleElement.parentNode.removeChild(styleElement);
  }

  if (context.cleanup && typeof context.cleanup.add === 'function') {
    context.cleanup.add(() => cleanup(true));
  }

  if (context.room && context.room.code) {
    startOnline(context.room);
  } else {
    renderChooser();
  }

  return {
    startOffline,
    startOnline,
    unmount() {
      cleanup(true);
      clearContainer(container);
    }
  };
}

export function unmount(context, container) {
  // Instance cleanup is registered through context.cleanup.add() in mount().
  // GameLoader also disposes the SDK context after calling this hook.
  if (container) clearContainer(container);
}
