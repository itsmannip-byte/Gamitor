/* =========================================================
 * Gamitor — Shelem (4-player team card game)
 * File: games/shelem/index.js
 * Version: 1.0.0
 *
 * Frontend module only. Rules, bot decisions and validation remain
 * on the existing games-api Worker. This module owns the UI lifecycle.
 * Contract: mount(context, container) / unmount(context, container)
 * ========================================================= */

// Keep the existing backend room identifier for API compatibility.
const API_GAME_ID = 'sholam';

const SUITS = Object.freeze(['♠', '♥', '♦', '♣']);
const RANKS = Object.freeze({11: 'J', 12: 'Q', 13: 'K', 14: 'A'});
const SUIT_ORDER = Object.freeze([0, 2, 3, 1]);

const suitOf = card => (Number(card) / 13) | 0;
const rankOf = card => Number(card) % 13 + 2;
const sortHand = cards => (Array.isArray(cards) ? cards.slice() : []).sort((a, b) =>
  SUIT_ORDER.indexOf(suitOf(a)) - SUIT_ORDER.indexOf(suitOf(b)) || rankOf(b) - rankOf(a)
);

function makeCard(doc, card, className = '') {
  const element = doc.createElement('div');
  element.className = 'pc' + (suitOf(card) === 1 || suitOf(card) === 2 ? ' r' : '') + (className ? ' ' + className : '');
  element.textContent = (RANKS[rankOf(card)] || String(rankOf(card))) + '\n' + SUITS[suitOf(card)];
  element.style.whiteSpace = 'pre-line';
  return element;
}

function makeBacks(doc, count, vertical) {
  const fan = doc.createElement('div');
  fan.className = 'fan' + (vertical ? ' v' : '');
  for (let i = 0; i < Math.max(0, Number(count) || 0); i += 1) {
    const card = doc.createElement('div');
    card.className = 'pc back sm';
    fan.appendChild(card);
  }
  return fan;
}

function trickWinner(trick, trump) {
  if (!Array.isArray(trick) || !trick.length) return null;
  const lead = suitOf(trick[0].c);
  const power = item => suitOf(item.c) === trump
    ? 100 + rankOf(item.c)
    : suitOf(item.c) === lead ? rankOf(item.c) : 0;
  let best = trick[0];
  for (const item of trick) if (power(item) > power(best)) best = item;
  return best.seat;
}

function legalCards(hand, trick) {
  if (!Array.isArray(hand)) return [];
  if (!Array.isArray(trick) || !trick.length) return hand;
  const leadSuit = suitOf(trick[0].c);
  const following = hand.filter(card => suitOf(card) === leadSuit);
  return following.length ? following : hand;
}

function reducedMotion(win) {
  try { return !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  catch (_) { return false; }
}

function flyIn(win, element, source, options = {}) {
  if (!element || !source || !element.animate || reducedMotion(win)) return;
  const a = element.getBoundingClientRect();
  const b = source.getBoundingClientRect();
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  let rest = 'none';
  try { rest = win.getComputedStyle(element).transform || 'none'; } catch (_) {}
  const rotation = options.rot === undefined ? (dx < 0 ? -14 : 14) : options.rot;
  element.animate([
    {transform: `translate(${dx}px,${dy}px) scale(${options.from || 0.6}) rotate(${rotation}deg)`, opacity: 0.5},
    {transform: rest, opacity: 1}
  ], {duration: options.ms || 480, delay: options.delay || 0, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards'});
}

function captureCards(elements) {
  return elements.map(element => {
    const rect = element.getBoundingClientRect();
    return {node: element.cloneNode(true), rect: {left: rect.left, top: rect.top, width: rect.width, height: rect.height}};
  });
}

function sweepCards(win, ghosts, destination) {
  if (!ghosts || !destination || reducedMotion(win)) return;
  const target = destination.getBoundingClientRect();
  ghosts.forEach((ghost, index) => {
    const node = ghost.node;
    const rect = ghost.rect;
    node.style.cssText += `;position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;margin:0;z-index:60;pointer-events:none`;
    win.document.body.appendChild(node);
    const dx = target.left + target.width / 2 - (rect.left + rect.width / 2);
    const dy = target.top + target.height / 2 - (rect.top + rect.height / 2);
    if (!node.animate) { node.remove(); return; }
    const animation = node.animate([
      {transform: 'none', opacity: 1},
      {transform: `translate(${dx}px,${dy}px) scale(.45) rotate(${index % 2 ? 12 : -12}deg)`, opacity: 0}
    ], {duration: 650, delay: index * 60, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards'});
    animation.onfinish = () => node.remove();
  });
}

function getHost(context) {
  if (!context || !context.host || !context.host.services || typeof context.host.services.request !== 'function') {
    throw new Error('[Shelem] GameHost services are required.');
  }
  return context.host;
}

export async function mount(context, container) {
  if (!container || typeof container.replaceChildren !== 'function') {
    throw new TypeError('[Shelem] A valid container is required.');
  }

  const host = getHost(context);
  const win = container.ownerDocument.defaultView || window;
  const doc = container.ownerDocument;
  const services = host.services;
  const effects = host.effects || {};
  const timers = new Set();
  let destroyed = false;
  let online = null;
  let renderContext = {discard: [], trickCards: new Set(), roundPhase: null, ghosts: null, turnWasMine: false, fxPlayed: false};

  const later = (callback, delay) => {
    const timer = win.setTimeout(() => {
      timers.delete(timer);
      if (!destroyed) callback();
    }, delay);
    timers.add(timer);
    return timer;
  };

  const clearTimers = () => {
    for (const timer of timers) win.clearTimeout(timer);
    timers.clear();
  };

  const haptic = kind => {
    try { if (typeof effects.haptic === 'function') effects.haptic(kind || 'light'); } catch (_) {}
  };

  const showError = error => {
    if (destroyed) return;
    const message = doc.createElement('div');
    message.className = 'msg sh-error';
    message.textContent = error && error.message ? error.message : 'ارتباط با سرور برقرار نشد. دوباره تلاش کن.';
    container.prepend(message);
  };

  function stopOnline(sendLeave = true) {
    if (!online) return;
    const current = online;
    online = null;
    current.alive = false;
    if (current.pollTimer) {
      win.clearTimeout(current.pollTimer);
      timers.delete(current.pollTimer);
    }
    for (const timer of current.frameTimers || []) {
      win.clearTimeout(timer);
      timers.delete(timer);
    }
    if (sendLeave && current.view && current.view.status === 'waiting' && current.view.code) {
      services.request('/room/leave', {code: current.view.code}).catch(() => {});
    }
  }

  function renderChooser() {
    stopOnline(false);
    container.replaceChildren();
    const shell = doc.createElement('section');
    shell.className = 'shelem-menu';
    const title = doc.createElement('div');
    title.className = 'shelem-menu-title';
    title.textContent = 'شلم چهار نفره';
    const subtitle = doc.createElement('div');
    subtitle.className = 'msg';
    subtitle.textContent = 'روش بازی رو انتخاب کن و وارد مسابقه شو.';
    const choices = [
      ['🎲 حریف تصادفی', 'ورود به صف بازی آنلاین', () => createRoom('quick')],
      ['👥 بازی با دوست', 'ساخت اتاق و ارسال کد دعوت', () => createRoom('friend')],
      ['🤖 تمرین با ربات', 'بازی با سه ربات؛ بدون انتظار برای حریف', () => createRoom('bots')]
    ];
    for (const [label, detail, action] of choices) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'btn wide shelem-choice';
      const strong = doc.createElement('strong');
      strong.textContent = label;
      const small = doc.createElement('small');
      small.textContent = detail;
      button.append(strong, small);
      button.addEventListener('click', action);
      shell.appendChild(button);
    }
    const back = doc.createElement('button');
    back.type = 'button';
    back.className = 'btn shelem-back';
    back.textContent = 'بازگشت به صفحه اصلی';
    back.addEventListener('click', () => {
      if (typeof win.home === 'function') win.home();
      else if (typeof services.navigate === 'function') services.navigate('home');
    });
    shell.append(title, subtitle, back);
    container.appendChild(shell);
  }

  async function createRoom(kind) {
    if (destroyed) return;
    stopOnline(false);
    container.replaceChildren();
    const wait = doc.createElement('div');
    wait.className = 'msg';
    wait.textContent = kind === 'quick' ? 'در حال پیدا کردن حریف...' : kind === 'bots' ? 'در حال آماده‌سازی میز و ربات‌ها...' : 'در حال ساخت اتاق...';
    container.appendChild(wait);
    try {
      const result = kind === 'quick'
        ? await services.request('/room/quick', {game: API_GAME_ID})
        : await services.request('/room/create', {game: API_GAME_ID, bots: kind === 'bots'});
      if (destroyed) return;
      if (!result || !result.code) throw new Error((result && result.error) || 'اتاق ساخته نشد. دوباره امتحان کن.');
      startOnline(result);
    } catch (error) {
      if (destroyed) return;
      container.replaceChildren();
      showError(error);
      const retry = doc.createElement('button');
      retry.className = 'btn';
      retry.type = 'button';
      retry.textContent = 'تلاش دوباره';
      retry.addEventListener('click', renderChooser);
      container.appendChild(retry);
    }
  }

  function renderLobby(view) {
    if (!online || !online.alive) return;
    container.replaceChildren();
    const title = doc.createElement('div');
    title.className = 'msg srch';
    title.textContent = String(view.code || '').startsWith('Q') ? '🔎 در حال پیدا کردن حریف...' : 'منتظر دوستت...';
    const detail = doc.createElement('div');
    detail.className = 'msg sh-lobby-detail';
    detail.textContent = String(view.code || '').startsWith('Q')
      ? 'به‌محض اینکه بازیکن‌های لازم وصل بشن، بازی شروع می‌شه.'
      : 'کد اتاق رو برای دوستت بفرست.';
    container.append(title, detail);
    if (view.code && !String(view.code).startsWith('Q')) {
      const code = doc.createElement('div');
      code.className = 'code';
      code.textContent = view.code;
      const invite = doc.createElement('button');
      invite.className = 'btn';
      invite.type = 'button';
      invite.textContent = '📨 دعوت دوست';
      invite.addEventListener('click', () => {
        if (typeof win.invite === 'function') win.invite(view.code);
        else if (win.navigator.clipboard) win.navigator.clipboard.writeText(String(view.code)).catch(() => {});
      });
      container.append(code, invite);
    }
    const players = doc.createElement('div');
    players.className = 'msg sh-lobby-detail';
    players.textContent = 'بازیکنان: ' + (Array.isArray(view.players) ? view.players.join('، ') : '') + ' (' + (view.players || []).length + '/4)';
    const cancel = doc.createElement('button');
    cancel.className = 'btn';
    cancel.type = 'button';
    cancel.textContent = 'لغو و بازگشت';
    cancel.addEventListener('click', () => {
      stopOnline(true);
      renderChooser();
    });
    container.append(players, cancel);
  }

  function renderGame(view) {
    if (!online || !online.alive || destroyed) return;
    const state = view.state || {};
    const me = Number(view.you) || 0;
    const myTeam = me % 2;
    const names = Array.isArray(view.players) ? view.players : ['بازیکن ۱', 'بازیکن ۲', 'بازیکن ۳', 'بازیکن ۴'];
    const relative = seat => (seat - me + 4) % 4;
    const hand = sortHand(state.hand);
    const root = doc.createElement('section');
    root.className = 'shelem-module';
    root.innerHTML = '<div class="game-hud sh-info"></div><div class="msg sh-message"></div><div class="felt tall sh-felt"></div><div class="row sh-actions"></div><div class="hand hk2 sh-hand"></div><button class="btn hide sh-again">بازی جدید</button><div class="hk sh-footnote">شلم چهار نفره · دو تیم دونفره</div>';
    container.replaceChildren(root);
    const info = root.querySelector('.sh-info');
    const message = root.querySelector('.sh-message');
    const felt = root.querySelector('.sh-felt');
    const actions = root.querySelector('.sh-actions');
    const handElement = root.querySelector('.sh-hand');
    const again = root.querySelector('.sh-again');
    const turnLabel = state.phase === 'over' ? 'پایان بازی'
      : state.trick.length === 4 ? 'پایان دست'
      : state.phase === 'trump' ? (state.turn === me ? 'انتخاب حکم با تو' : 'انتخاب حکم با ' + names[state.turn])
      : state.turn === me ? 'نوبت تو 🎴' : 'نوبت ' + names[state.turn];
    const previousWinner = state.trick.length === 4
      ? trickWinner(state.trick, state.trump)
      : state.last ? state.last.w : null;

    const score = doc.createElement('span');
    score.className = 'hud-score';
    score.textContent = `امتیاز کل بازی: ${state.score[myTeam]} ـ حریف: ${state.score[1 - myTeam]}`;
    const turn = doc.createElement('span');
    turn.className = 'hud-turn';
    turn.textContent = turnLabel;
    const detail = doc.createElement('span');
    detail.className = 'hud-detail';
    detail.textContent = `دست‌ها: ${state.tricks[myTeam]} ـ ${state.tricks[1 - myTeam]} | حکم: ${state.trump === null ? '؟' : SUITS[state.trump]}`;
    const winner = doc.createElement('span');
    winner.className = 'hud-winner';
    winner.textContent = previousWinner === null || previousWinner === undefined ? 'برنده دست قبل: —' : 'برنده دست قبل: ' + names[previousWinner];
    info.append(score, turn, detail, winner);

    let msg = '';
    if (state.phase === 'auction') msg = state.turn === me
      ? 'مزایده: پیشنهاد فعلی ' + (state.highBid < 100 ? '۱۰۰' : state.highBid + 5) + ' یا پاس بده'
      : 'در انتظار پیشنهاد ' + names[state.turn] + ' · بالاترین پیشنهاد: ' + (state.highBid < 100 ? '—' : state.highBid);
    if (state.phase === 'discard') msg = state.turn === me ? 'چهار کارت برای کنار گذاشتن انتخاب کن' : 'برنده مزایده در حال انتخاب چهار کارت است';
    if (state.phase === 'trump') msg = state.turn === me ? 'حکم را انتخاب کن' : 'در انتظار انتخاب حکم توسط ' + names[state.turn];
    if (state.phase === 'play') msg = state.trick.length === 4 ? 'دست کامل شد...' : state.turn === me ? 'نوبت توئه؛ کارت بازی کن' : 'نوبت ' + names[state.turn];
    if (state.phase === 'over') msg = state.w === 1 ? 'تیم تو برنده شد! 🎉' : 'تیم حریف برنده شد';
    if (state.res && state.phase === 'auction') msg = 'دور قبل: ' + (state.res.made ? 'قرارداد انجام شد' : 'قرارداد شکست خورد') + ' · پیشنهاد ' + state.res.bid + ' · امتیاز تیم‌ها ' + state.res.points.join(' - ');
    message.textContent = msg;
    message.classList.toggle('hide', !msg);

    const fresh = renderContext.roundPhase !== state.round + state.phase;
    const seatBoxes = [];
    for (let seat = 0; seat < 4; seat += 1) {
      const position = relative(seat);
      const box = doc.createElement('div');
      box.className = 'sb r' + position + (state.turn === seat && state.phase !== 'over' ? ' act' : '');
      const name = doc.createElement('div');
      name.className = 'nmx2';
      name.textContent = (seat === state.dealer ? '🃏 ' : '') + (seat === me ? 'تو' : String(names[seat] || 'بازیکن')) + (seat % 2 === myTeam && seat !== me ? ' 🤝' : '');
      box.appendChild(name);
      const count = state.phase === 'trump' ? 12 : Number(state.counts && state.counts[seat]) || 0;
      if (position !== 0 && count) box.appendChild(makeBacks(doc, count, position % 2 === 1));
      felt.appendChild(box);
      seatBoxes[position] = box;
    }

    const myScore = doc.createElement('div');
    myScore.className = 'sh-live-score mine';
    myScore.innerHTML = '<span class="team">امتیاز جاری تیم تو</span><strong>' + (Number(state.points && state.points[myTeam]) || 0) + '</strong>';
    const opponentScore = doc.createElement('div');
    opponentScore.className = 'sh-live-score enemy';
    opponentScore.innerHTML = '<span class="team">امتیاز جاری حریف</span><strong>' + (Number(state.points && state.points[1 - myTeam]) || 0) + '</strong>';
    felt.append(myScore, opponentScore);

    const previousCards = renderContext.trickCards || new Set();
    const cardElements = [];
    const winningSeat = state.trick && state.trick.length === 4 ? trickWinner(state.trick, state.trump) : -1;
    (state.trick || []).forEach(item => {
      const slot = doc.createElement('div');
      const card = makeCard(doc, item.c, item.seat === winningSeat ? 'hl' : '');
      slot.className = 'sp s' + relative(item.seat);
      slot.appendChild(card);
      felt.appendChild(slot);
      cardElements.push([card, item.seat, !previousCards.has(item.c)]);
    });

    if (state.phase === 'auction' && state.turn === me) {
      if (state.highBid < 165) {
        const bid = doc.createElement('button');
        bid.type = 'button'; bid.className = 'btn';
        bid.textContent = state.highBid < 100 ? 'پیشنهاد ۱۰۰' : 'پیشنهاد ' + (state.highBid + 5);
        bid.addEventListener('click', () => { haptic('light'); sendMove({bid: state.highBid < 100 ? 100 : state.highBid + 5}); });
        actions.appendChild(bid);
      }
      const pass = doc.createElement('button');
      pass.type = 'button'; pass.className = 'btn'; pass.textContent = 'پاس';
      pass.addEventListener('click', () => { haptic('light'); sendMove({pass: true}); });
      actions.appendChild(pass);
    }

    if (state.phase === 'trump' && state.turn === me) {
      SUITS.forEach((suit, index) => {
        const button = doc.createElement('button');
        button.type = 'button'; button.className = 'btn sh-trump'; button.textContent = suit;
        if (index === 1 || index === 2) button.style.color = '#d64545';
        button.addEventListener('click', () => { haptic('light'); sendMove({trump: index}); });
        actions.appendChild(button);
      });
    }

    const selected = new Set(renderContext.discard || []);
    const myTurn = state.turn === me && state.phase === 'play';
    if (myTurn && !renderContext.turnWasMine) haptic('light');
    renderContext.turnWasMine = myTurn;
    const legal = myTurn ? legalCards(hand, state.trick) : [];
    hand.forEach(cardValue => {
      const isDiscard = state.phase === 'discard' && state.turn === me;
      const classes = 'hc' + (isDiscard && selected.has(cardValue) ? ' ok sel'
        : myTurn ? (legal.includes(cardValue) ? ' ok' : ' no') : '');
      const card = makeCard(doc, cardValue, classes);
      if (isDiscard) {
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        const toggle = () => {
          const next = new Set(renderContext.discard || []);
          if (next.has(cardValue)) next.delete(cardValue);
          else if (next.size < 4) next.add(cardValue);
          renderContext.discard = Array.from(next);
          card.classList.toggle('ok', next.has(cardValue));
          card.classList.toggle('sel', next.has(cardValue));
          const confirm = root.querySelector('.sh-discard-confirm');
          if (confirm) {
            confirm.textContent = 'کنار گذاشتن چهار کارت (' + next.size + '/4)';
            confirm.disabled = next.size !== 4;
          }
        };
        card.addEventListener('click', toggle);
        card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); } });
      } else if (myTurn && legal.includes(cardValue)) {
        card.addEventListener('click', () => { haptic('light'); sendMove({c: cardValue}); });
      }
      handElement.appendChild(card);
      if (fresh) flyIn(win, card, felt, {delay: handElement.children.length * 65, ms: 460, rot: -8});
    });

    if (state.phase === 'discard' && state.turn === me) {
      const confirm = doc.createElement('button');
      confirm.type = 'button'; confirm.className = 'btn sh-discard-confirm';
      confirm.textContent = 'کنار گذاشتن چهار کارت (' + selected.size + '/4)';
      confirm.disabled = selected.size !== 4;
      confirm.addEventListener('click', () => {
        const discard = (renderContext.discard || []).slice();
        if (discard.length !== 4) return;
        renderContext.discard = [];
        sendMove({discard});
      });
      actions.appendChild(confirm);
    } else if (state.phase !== 'discard') {
      renderContext.discard = [];
    }

    if (renderContext.ghosts && state.trick.length < 4 && state.last) {
      sweepCards(win, renderContext.ghosts, seatBoxes[relative(state.last.w)]);
    }
    renderContext.ghosts = state.trick.length === 4 ? captureCards(cardElements.map(item => item[0])) : null;
    cardElements.forEach(([element, seat, isNew]) => {
      if (isNew) flyIn(win, element, seat === me ? handElement : seatBoxes[relative(seat)], {ms: 520});
    });
    if (fresh) seatBoxes.forEach(box => {
      if (box) box.querySelectorAll('.pc').forEach((element, index) => flyIn(win, element, felt, {delay: index * 45, ms: 420, rot: 0}));
    });
    renderContext.trickCards = new Set((state.trick || []).map(item => item.c));
    renderContext.roundPhase = state.round + state.phase;

    if (state.w === null || state.w === undefined) renderContext.fxPlayed = false;
    else if (!renderContext.fxPlayed) {
      renderContext.fxPlayed = true;
      if (state.w === 1) {
        try { if (typeof effects.celebrate === 'function') effects.celebrate(); } catch (_) {}
        haptic('win');
      } else if (state.w === -1) haptic('lose');
    }

    if (state.phase === 'over') {
      again.classList.remove('hide');
      again.addEventListener('click', () => services.request('/room/reset', {code: online.view.code}).then(applyResult).catch(showError), {once: true});
    }
  }

  function render(view) {
    if (!online || !online.alive) return;
    if (view.status === 'waiting') renderLobby(view);
    else {
      renderGame(view);
      if (!online.entered && Array.isArray(view.tiers)) {
        online.entered = true;
        view.tiers.forEach((tier, index) => {
          if (tier > 0 && typeof win.entrance === 'function') {
            later(() => win.entrance(String(view.players[index] || 'بازیکن').replace(/ [👑💎]$/u, ''), tier), 400 + index * 2300);
          }
        });
      }
    }
    if (view.online && Array.isArray(view.uids)) {
      const names = (view.players || []).map((name, index) => index === view.you || view.uids[index] < 0 ? '' : (view.online[index] ? '🟢 ' : '⚫ ') + name).filter(Boolean);
      const status = doc.getElementById('onl');
      if (status) status.textContent = names.join('     ');
    }
  }

  function playFrames(data) {
    if (!online || !online.alive) return;
    online.version = Number(data.v) || online.version;
    const frames = Array.isArray(data.frames) && data.frames.length > 1 ? data.frames : null;
    if (!frames) { online.view = data; render(data); return; }
    online.playing = true;
    container.classList.add('lock');
    let index = 0;
    const step = () => {
      if (!online || !online.alive || destroyed) return;
      const frame = frames[index];
      online.view = Object.assign({}, data, {state: frame.s});
      render(online.view);
      index += 1;
      if (index < frames.length) {
        const timer = later(() => { online.frameTimers.delete(timer); step(); }, Math.max(650, Number(frame.h) || 0));
        online.frameTimers.add(timer);
      } else {
        online.playing = false;
        container.classList.remove('lock');
        online.view = data;
        render(data);
      }
    };
    step();
  }

  function applyResult(data) {
    if (!online || !online.alive || destroyed || !data) return;
    if (data.error) { if (online) online.sending = false; showError(new Error(String(data.error))); return; }
    online.sending = false;
    playFrames(data);
  }

  function schedulePoll() {
    if (!online || !online.alive || destroyed) return;
    online.pollTimer = later(async () => {
      if (!online || !online.alive || destroyed) return;
      try {
        const data = await services.request('/room/state', {code: online.view.code, v: online.version});
        if (!online || !online.alive || destroyed || !data) return;
        if (!online.playing && !online.sending && !data.same && !data.error) applyResult(data);
      } catch (_) {
        // Transient polling failures are retried by the next scheduled poll.
      } finally {
        if (online && online.alive && !destroyed) schedulePoll();
      }
    }, 2000);
  }

  function startOnline(roomView) {
    if (destroyed || !roomView || !roomView.code) return;
    stopOnline(false);
    renderContext = {discard: [], trickCards: new Set(), roundPhase: null, ghosts: null, turnWasMine: false, fxPlayed: false};
    online = {alive: true, view: roomView, version: Number(roomView.v) || 0, playing: false, sending: false, pollTimer: null, frameTimers: new Set(), entered: false};
    render(roomView);
    schedulePoll();
  }

  const sendMove = move => {
    if (!online || !online.alive || online.playing || online.sending) return;
    online.sending = true;
    services.request('/room/move', {code: online.view.code, move}).then(applyResult).catch(error => {
      if (online) online.sending = false;
      showError(error);
    });
  };

  if (context.cleanup && typeof context.cleanup.add === 'function') {
    context.cleanup.add(() => {
      if (destroyed) return;
      destroyed = true;
      stopOnline(true);
      clearTimers();
    });
  }

  if (context.room && context.room.code) startOnline(context.room);
  else renderChooser();

  return {
    startOnline,
    unmount() {
      if (!destroyed) {
        destroyed = true;
        stopOnline(true);
        clearTimers();
      }
      container.replaceChildren();
    }
  };
}

export function unmount(context, container) {
  if (container) container.replaceChildren();
}
