/* Gamitor Hokm 2P — standalone frontend module v1.0.0
 * Uses the existing /room/* API and the existing Hokm2 backend engine.
 * Card face, hand fan and two-tap play follow the approved Hokm4 mobile reference.
 */

const SUITS = [
  { symbol: '♠', name: 'پیک', red: false },
  { symbol: '♥', name: 'دل', red: true },
  { symbol: '♦', name: 'خشت', red: true },
  { symbol: '♣', name: 'گشنیز', red: false }
];
const RANKS = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const suitOf = card => Math.floor(Number(card) / 13);
const rankOf = card => Number(card) % 13 + 2;
const cardText = card => (RANKS[rankOf(card)] || String(rankOf(card))) + SUITS[suitOf(card)].symbol;
const SUIT_ORDER = [2, 0, 1, 3]; // خشت، پیک، دل، گشنیز
const sortHand = cards => (Array.isArray(cards) ? cards : []).slice().sort((a, b) => {
  const sa = SUIT_ORDER.indexOf(suitOf(a));
  const sb = SUIT_ORDER.indexOf(suitOf(b));
  return sa !== sb ? sa - sb : rankOf(b) - rankOf(a);
});
const PIPS = {
  2: [[50, 25], [50, 75]],
  3: [[50, 18], [50, 50], [50, 82]],
  4: [[28, 25], [72, 25], [28, 75], [72, 75]],
  5: [[28, 22], [72, 22], [50, 50], [28, 78], [72, 78]],
  6: [[28, 20], [72, 20], [28, 50], [72, 50], [28, 80], [72, 80]],
  7: [[28, 18], [72, 18], [28, 43], [72, 43], [50, 57], [28, 82], [72, 82]],
  8: [[28, 18], [72, 18], [28, 43], [72, 43], [28, 57], [72, 57], [28, 82], [72, 82]],
  9: [[28, 16], [72, 16], [28, 36], [72, 36], [50, 50], [28, 64], [72, 64], [28, 84], [72, 84]],
  10: [[28, 14], [72, 14], [28, 32], [72, 32], [28, 50], [72, 50], [28, 68], [72, 68], [28, 86], [72, 86]]
};

export function legalHokm2Cards(hand, trick) {
  const cards = Array.isArray(hand) ? hand : [];
  if (!Array.isArray(trick) || !trick.length) return cards.slice();
  const leadSuit = suitOf(trick[0].c);
  const following = cards.filter(card => suitOf(card) === leadSuit);
  return following.length ? following : cards.slice();
}

export function winnerOfHokm2Trick(trick, trump) {
  if (!Array.isArray(trick) || !trick.length) return -1;
  const leadSuit = suitOf(trick[0].c);
  const power = item => {
    const suit = suitOf(item.c);
    return suit === trump ? 100 + rankOf(item.c) : suit === leadSuit ? rankOf(item.c) : 0;
  };
  let best = trick[0];
  for (const item of trick.slice(1)) if (power(item) > power(best)) best = item;
  return Number(best.seat);
}

export async function mount(context, container) {
  if (!container || typeof container.replaceChildren !== 'function') {
    throw new TypeError('[Hokm2] Invalid mount container');
  }

  const { services, effects, timers } = context;
  const doc = container.ownerDocument || document;
  const win = doc.defaultView || globalThis;
  let room = context.room || null;
  let dead = false;
  let busy = false;
  let polling = false;
  let pollId = null;
  let displayState = null;
  let collectWinner = null;
  let selectedCard = null;
  let selectedDiscard = [];
  let phaseKey = '';
  let previousTurn = null;
  let celebrated = false;
  const shownTrickCards = new Set();

  const request = (path, payload = {}) => services.request(path, payload);
  const notify = message => services.notify(message);
  const haptic = type => effects.haptic(type || 'light');
  const node = (tag, className, text) => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  };
  const button = (label, handler, className = 'hk2-btn') => {
    const el = node('button', className, label);
    el.type = 'button';
    el.addEventListener('click', handler);
    return el;
  };
  const shell = node('section', 'gm-hokm2');
  shell.setAttribute('aria-label', 'بازی حکم دونفره');
  container.replaceChildren(shell);

  function stopPoll() {
    if (pollId !== null) {
      timers.clearTimeout(pollId);
      pollId = null;
    }
  }

  function schedulePoll() {
    stopPoll();
    if (!room || dead) return;
    pollId = timers.setTimeout(poll, 1600);
  }

  async function poll() {
    if (dead || !room || busy || polling) return schedulePoll();
    polling = true;
    const current = room;
    try {
      const next = await request('/room/state', { code: current.code, v: current.v });
      if (!dead && !busy && room && room.code === current.code && next && !next.same && !next.error) {
        await applyRoom(next);
      }
    } catch (_) {
      // A temporary network error must not tear down the table.
    } finally {
      polling = false;
      schedulePoll();
    }
  }

  async function applyRoom(next) {
    if (!next || !next.code) return;
    room = next;
    displayState = null;
    collectWinner = null;
    const frames = Array.isArray(next.frames) && next.frames.length ? next.frames : null;
    if (frames) {
      busy = true;
      for (let i = 0; i < frames.length; i++) {
        if (dead) return;
        const frame = frames[i];
        displayState = frame.s;
        collectWinner = null;
        render();
        const trick = Array.isArray(frame.s?.trick) ? frame.s.trick : [];
        if (trick.length === 2) {
          // Keep both played cards visible before collecting them to the winner.
          await new Promise(resolve => timers.setTimeout(resolve, Math.max(900, Number(frame.h) || 1300)));
          const laterLast = frames.slice(i + 1).map(item => item.s?.last).find(last => Array.isArray(last?.cards) && last.cards.length === 2);
          const finalLast = next.state?.last;
          const last = laterLast || finalLast;
          collectWinner = Number.isInteger(last?.w) ? last.w : winnerOfHokm2Trick(trick, Number(frame.s.trump));
          render();
          await new Promise(resolve => timers.setTimeout(resolve, 560));
          collectWinner = null;
        } else {
          await new Promise(resolve => timers.setTimeout(resolve, Math.max(320, Number(frame.h) || 0)));
        }
      }
      displayState = null;
      collectWinner = null;
      busy = false;
    }
    room = next;
    render();
  }

  async function acceptRoom(next) {
    if (!next || !next.code) throw new Error('پاسخ اتاق معتبر نیست');
    room = next;
    await applyRoom(next);
    schedulePoll();
  }

  async function quickMatch() {
    if (dead || busy) return;
    try {
      await acceptRoom(await request('/room/quick', { game: 'hokm2' }));
    } catch (error) {
      notify(error?.message || 'اتصال به حریف برقرار نشد');
    }
  }

  async function createRoom() {
    if (dead || busy) return;
    try {
      await acceptRoom(await request('/room/create', { game: 'hokm2' }));
    } catch (error) {
      notify(error?.message || 'ساخت اتاق انجام نشد');
    }
  }

  async function playBots() {
    if (dead || busy) return;
    try {
      await acceptRoom(await request('/room/create', { game: 'hokm2', bots: true }));
    } catch (error) {
      notify(error?.message || 'شروع بازی با ربات ممکن نشد');
    }
  }

  async function joinRoom(code) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) return notify('کد اتاق رو وارد کن');
    try {
      await acceptRoom(await request('/room/join', { code: cleanCode }));
    } catch (error) {
      notify(error?.message || 'ورود به اتاق ممکن نشد');
    }
  }

  async function leave(toMenu = true) {
    stopPoll();
    const old = room;
    room = null;
    displayState = null;
    if (old?.code) {
      try { await request('/room/leave', { code: old.code }); } catch (_) {}
    }
    if (!dead && toMenu) renderMenu();
  }

  async function move(payload) {
    if (!room || dead || busy) return;
    busy = true;
    haptic('light');
    try {
      const next = await request('/room/move', { code: room.code, v: room.v, move: payload });
      if (next && next.code) await applyRoom(next);
    } catch (error) {
      notify(error?.message || 'این حرکت انجام نشد');
    } finally {
      busy = false;
      schedulePoll();
    }
  }

  async function fillWithBot() {
    if (!room || dead || busy) return;
    try {
      const next = await request('/room/fill', { code: room.code, v: room.v });
      if (next && next.code) await applyRoom(next);
    } catch (error) {
      notify(error?.message || 'اضافه کردن ربات انجام نشد');
    }
  }

  function inviteFriend() {
    if (!room) return;
    const appUrl = 'https://t.me/Gamitor_bot?startapp=' + encodeURIComponent(room.code);
    const shareUrl = 'https://t.me/share/url?url=' + encodeURIComponent(appUrl) +
      '&text=' + encodeURIComponent('بیا حکم دونفره بازی کنیم! ♠️');
    const telegram = win.Telegram?.WebApp;
    if (telegram && typeof telegram.openTelegramLink === 'function') telegram.openTelegramLink(shareUrl);
    else if (typeof win.open === 'function') win.open(shareUrl, '_blank', 'noopener');
    else notify('کد اتاق: ' + room.code);
  }

  function renderMenu() {
    stopPoll();
    room = null;
    shell.replaceChildren();
    const head = node('header', 'hk2-head');
    head.append(
      node('div', 'hk2-kicker', 'GAMITOR • CARD TABLE'),
      node('h2', 'hk2-title', 'حکم دونفره'),
      node('p', 'hk2-sub', 'یک‌به‌یک؛ با دوستت، حریف تصادفی یا ربات بازی کن.')
    );
    shell.append(head);

    const options = [
      { icon: '🎲', title: 'حریف تصادفی', description: 'پیدا کردن یک بازیکن آنلاین', onClick: () => { haptic(); quickMatch(); } },
      { icon: '👥', title: 'بازی با دوست', description: 'ساخت اتاق و ارسال کد دعوت', onClick: () => { haptic(); createRoom(); } },
      { icon: '🤖', title: 'تمرین با ربات', description: 'یک بازی کامل یک‌به‌یک', onClick: () => { haptic(); playBots(); } }
    ];
    const sharedMenu = globalThis.GamitorCore && globalThis.GamitorCore.GameStartMenu;
    if (sharedMenu && typeof sharedMenu.create === 'function') {
      const menu = sharedMenu.create(doc, { heading: 'روش بازی رو انتخاب کن', choices: options });
      shell.append(menu.element);
    } else {
      const choices = node('div', 'hk2-choices');
      for (const option of options) {
        const card = button('', option.onClick, 'hk2-choice');
        card.append(node('span', 'hk2-choice-icon', option.icon));
        const copy = node('span', 'hk2-choice-copy');
        copy.append(node('strong', '', option.title), node('small', '', option.description));
        card.append(copy, node('span', 'hk2-choice-arrow', '‹'));
        choices.append(card);
      }
      shell.append(choices);
    }

    const joinForm = node('form', 'hk2-join');
    const input = node('input', 'hk2-code');
    input.placeholder = 'کد اتاق دوستت';
    input.maxLength = 8;
    input.autocomplete = 'off';
    input.dir = 'ltr';
    input.setAttribute('aria-label', 'کد اتاق');
    const joinBtn = button('ورود به اتاق', () => joinRoom(input.value), 'hk2-btn hk2-primary');
    joinForm.addEventListener('submit', event => { event.preventDefault(); joinRoom(input.value); });
    joinForm.append(input, joinBtn);
    shell.append(joinForm);

    const rules = node('div', 'hk2-rules');
    rules.append(
      node('strong', '', 'روند بازی'),
      node('p', '', 'حاکم خال حکم را انتخاب می‌کند؛ سپس ۳ و ۲ کارت دور ریخته می‌شود. در هر نوبت از دو کارت انبار یکی برداشته و دیگری سوخته می‌شود. بعد از تمام شدن انبار، بازی ۱۳ دست ادامه دارد.'),
      node('small', '', 'برای بازی کارت باید از خال شروع‌شده پیروی کنی؛ اگر آن خال را نداری، هر کارتی مجاز است.')
    );
    shell.append(rules);
  }

  function renderWaiting() {
    shell.replaceChildren();
    const panel = node('div', 'hk2-wait');
    panel.append(node('div', 'hk2-wait-icon', '♠️'));
    panel.append(node('h2', 'hk2-title', room.code?.[0] === 'Q' ? 'در حال پیدا کردن حریف' : 'اتاق حکم دونفره آماده است'));
    panel.append(node('div', 'hk2-room-code', room.code || ''));
    const players = Array.isArray(room.players) ? room.players : [];
    panel.append(node('p', 'hk2-sub', `بازیکنان حاضر: ${players.filter(Boolean).length} از 2`));
    const seats = node('div', 'hk2-wait-seats');
    for (let i = 0; i < 2; i++) {
      const seat = node('div', 'hk2-wait-seat');
      seat.append(
        node('b', '', players[i] || 'در انتظار بازیکن'),
        node('small', '', players[i] ? (i === Number(room.you) ? 'تو' : 'حریف') : 'صندلی خالی')
      );
      seats.append(seat);
    }
    panel.append(seats);
    if (room.code?.[0] !== 'Q') panel.append(button('دعوت دوست', inviteFriend, 'hk2-btn hk2-primary'));
    if (room.code?.[0] !== 'Q' && Number(room.you) === 0) panel.append(button('شروع با ربات', fillWithBot, 'hk2-btn'));
    panel.append(button('لغو و خروج', () => leave(true), 'hk2-btn hk2-quiet'));
    shell.append(panel);
  }

  function makeCard(card, className = '', tag = 'div') {
    const suit = SUITS[suitOf(card)] || SUITS[0];
    const rank = rankOf(card);
    const label = RANKS[rank] || String(rank);
    const el = node(tag, 'pc' + (suit.red ? ' r' : '') + (className ? ' ' + className : ''));
    el.setAttribute('aria-label', cardText(card));
    el.dataset.card = String(card);
    if (tag === 'button') el.type = 'button';
    const corner = classNameExtra => {
      const box = node('span', 'pc-index ' + classNameExtra);
      box.append(node('b', 'pc-index-rank', label), node('i', 'pc-index-suit', suit.symbol));
      return box;
    };
    el.append(corner('pc-index-tl'));
    const face = node('span', 'pc-face');
    if (rank === 14) {
      face.append(node('span', 'pc-ace-pip', suit.symbol));
    } else if (rank >= 11) {
      const court = node('span', 'pc-court pc-court-' + label.toLowerCase());
      court.append(
        node('span', 'pc-court-frame'), node('span', 'pc-court-crown'),
        node('span', 'pc-court-head'), node('span', 'pc-court-body'),
        node('span', 'pc-court-scepter'), node('span', 'pc-court-center', suit.symbol)
      );
      face.append(court);
    } else {
      for (const [x, y] of (PIPS[rank] || [])) {
        const pip = node('span', 'pc-pip', suit.symbol);
        pip.style.left = x + '%';
        pip.style.top = y + '%';
        if (y > 50) pip.classList.add('is-lower');
        face.append(pip);
      }
    }
    el.append(face, corner('pc-index-br'));
    return el;
  }

  function cardBacks(count) {
    const fan = node('div', 'hk2-back-fan');
    const amount = Math.max(0, Math.min(13, Number(count) || 0));
    for (let i = 0; i < amount; i++) fan.append(node('span', 'hk2-card-back', '✦'));
    return fan;
  }

  function renderGame() {
    const s = displayState || room.state;
    const me = Number(room.you) || 0;
    const opponent = 1 - me;
    const players = Array.isArray(room.players) ? room.players : [];
    const myName = 'تو';
    const opponentName = players[opponent] || 'حریف';
    const myTurn = Number(s.turn) === me && s.phase !== 'over';
    const finished = s.phase === 'over' || s.w !== null;
    const key = `${s.round}:${s.phase}:${s.dc}`;
    if (phaseKey !== key) {
      phaseKey = key;
      selectedCard = null;
      selectedDiscard = [];
    }

    const top = node('div', 'hk2-topline');
    const score = node('div', 'hk2-score');
    score.append(
      node('span', 'hk2-score-label', 'تو'), node('strong', '', String(s.score?.[me] ?? 0)),
      node('i', '', '—'), node('span', 'hk2-score-label', 'حریف'),
      node('strong', '', String(s.score?.[opponent] ?? 0))
    );
    const turnText = finished ? 'پایان بازی' : s.phase === 'trump'
      ? (s.hakem === me ? 'انتخاب حکم با تو' : 'انتخاب حکم با حریف')
      : s.phase === 'discard' ? (myTurn ? 'نوبت دورریختن کارت تو' : 'حریف در حال دورریختن کارت')
      : s.phase === 'draw' ? (myTurn ? 'نوبت برداشتن از انبار' : 'نوبت حریف برای انبار')
      : myTurn ? 'نوبت توئه؛ کارت بازی کن' : 'نوبت حریف';
    top.append(score, node('div', 'hk2-turn-badge' + (myTurn ? ' is-mine' : ''), turnText),
      node('div', 'hk2-round', `دور ${s.round || 1} · تا ۷ امتیاز`));

    const table = node('div', 'hk2-table');
    const trump = s.trump === null || s.trump === undefined
      ? 'حکم مشخص نشده' : `حکم: ${SUITS[s.trump]?.symbol || '?'} ${SUITS[s.trump]?.name || ''}`;
    table.append(node('div', 'hk2-trump', trump));

    const opponentSeat = node('div', 'hk2-seat hk2-seat-top' + (s.turn === opponent && !finished ? ' is-turn' : ''));
    opponentSeat.append(node('b', 'hk2-seat-name', (s.hakem === opponent ? '👑 ' : '') + opponentName));
    opponentSeat.append(node('small', 'hk2-seat-meta', `${s.counts?.[opponent] ?? 0} کارت`));
    if (s.counts?.[opponent]) opponentSeat.append(cardBacks(s.phase === 'trump' ? 5 : s.counts[opponent]));
    table.append(opponentSeat);

    const mySeat = node('div', 'hk2-seat hk2-seat-bottom' + (s.turn === me && !finished ? ' is-turn' : ''));
    mySeat.append(node('b', 'hk2-seat-name', (s.hakem === me ? '👑 ' : '') + myName));
    mySeat.append(node('small', 'hk2-seat-meta', `${s.hand?.length ?? 0} کارت`));
    table.append(mySeat);

    const stockVisible = ['trump', 'discard', 'draw'].includes(s.phase) && Number(s.stock) > 0;
    if (stockVisible) {
      const stock = node('div', 'hk2-stock');
      stock.append(node('span', 'hk2-stock-card', '✦'), node('b', '', 'انبار'), node('small', '', String(s.stock)));
      table.append(stock);
    }

    const center = node('div', 'hk2-center');
    const trick = Array.isArray(s.trick) ? s.trick : [];
    const trickGrid = node('div', 'hk2-trick' + (trick.length === 2 ? ' is-complete' : '') + (collectWinner !== null ? ' is-collecting' : ''));
    for (const seat of [opponent, me]) {
      const slot = node('div', 'hk2-trick-slot');
      const played = trick.find(item => Number(item.seat) === seat);
      if (played) {
        const card = makeCard(Number(played.c), 'hk2-table-card' + (collectWinner === seat ? ' is-winner' : ''));
        const animationKey = `${Number(s.round) || 1}:${seat}:${Number(played.c)}`;
        if (shownTrickCards.has(animationKey)) card.style.animation = 'none';
        else shownTrickCards.add(animationKey);
        if (collectWinner !== null) {
          const direction = seat === collectWinner ? (seat === me ? 'to-bottom' : 'to-top') : 'to-center';
          card.classList.add('hk2-collect-' + direction);
        }
        slot.append(card);
      } else {
        slot.append(node('span', 'hk2-empty-card', '·'));
      }
      trickGrid.append(slot);
    }
    center.append(trickGrid);
    if (trick.length === 2) center.append(node('div', 'hk2-trick-note', collectWinner === null ? 'دست کامل شد' : `دست برای ${collectWinner === me ? 'تو' : opponentName} جمع می‌شود`));
    if (s.last?.w !== undefined && !trick.length) {
      center.append(node('div', 'hk2-last-winner', `برنده دست قبل: ${Number(s.last.w) === me ? 'تو' : opponentName}`));
    }
    if (s.res && s.phase === 'trump') {
      center.append(node('div', 'hk2-round-result', `${s.res.kot ? 'کُت! ' : 'دست تمام شد · '}${s.res.points || s.res.pts || 1} امتیاز برای ${Number(s.res.team) === me ? 'تو' : opponentName}`));
    }
    table.append(center);

    const action = node('div', 'hk2-action');
    if (finished) {
      action.append(node('div', 'hk2-result-banner', s.w === 1 ? '🎉 تو برنده شدی!' : 'این بازی به پایان رسید'));
      action.append(button('بازگشت به منو', () => leave(true), 'hk2-btn hk2-primary'));
    } else if (s.phase === 'trump') {
      action.append(node('div', 'hk2-action-title', s.hakem === me ? 'حاکمی؛ خال حکم رو انتخاب کن 👑' : 'منتظر انتخاب حکم توسط حریف هستیم…'));
      if (s.hakem === me) {
        const choices = node('div', 'hk2-suit-choices');
        SUITS.forEach((suit, index) => choices.append(button(`${suit.symbol} ${suit.name}`, () => move({ trump: index }), 'hk2-suit' + (suit.red ? ' red' : ''))));
        action.append(choices);
      }
    } else if (s.phase === 'discard') {
      const need = Number(s.dc) === 0 ? 3 : 2;
      action.append(node('div', 'hk2-action-title', myTurn ? `دقیقاً ${need} کارت برای دورریختن انتخاب کن (${selectedDiscard.length}/${need})` : `منتظر دورریختن ${need} کارت توسط حریف…`));
      if (myTurn) {
        const discard = button(`تأیید دورریختن (${selectedDiscard.length}/${need})`, () => {
          if (selectedDiscard.length !== need) return;
          const cards = selectedDiscard.slice();
          selectedDiscard = [];
          move({ discard: cards });
        }, 'hk2-btn hk2-primary');
        discard.disabled = selectedDiscard.length !== need || busy;
        action.append(discard);
      }
    } else if (s.phase === 'draw') {
      action.append(node(
        'div',
        'hk2-action-title',
        myTurn
          ? 'یکی از دو کارت زیر رو انتخاب کن؛ کارت دیگه سوخته می‌شه'
          : 'حریف در حال انتخاب یکی از دو کارت انبار است…'
      ));

      // Backend exposes the two actual candidates only to the active player.
      // Index 0 is the top card (keep: true); index 1 is the next card (keep: false).
      const options = Array.isArray(s.drawOptions) ? s.drawOptions : [];

      if (myTurn && options.length === 2) {
        const choices = node('div', 'hk2-draw-choices');

        options.forEach((value, index) => {
          const keepTop = index === 0;
          const choice = makeCard(
            Number(value),
            'hk2-peek-card hk2-draw-option',
            'button'
          );

          choice.disabled = busy;
          choice.setAttribute('aria-label', `نگه‌داشتن کارت ${cardText(value)}`);
          choice.title = 'برای نگه‌داشتن این کارت لمس کن';

          choice.addEventListener('click', () => {
            if (!busy) move({ keep: keepTop });
          });

          const label = node(
            'span',
            'hk2-draw-label',
            keepTop ? 'کارت بالایی' : 'کارت بعدی'
          );

          const option = node('div', 'hk2-draw-option-wrap');
          option.append(choice, label);
          choices.append(option);
        });

        action.append(choices);
      } else if (myTurn) {
        action.append(node(
          'small',
          'hk2-draw-wait',
          'در انتظار دریافت کارت‌های انبار…'
        ));
      }
    } else if (s.phase === 'play') {
      action.append(node('div', 'hk2-action-title', myTurn ? 'نوبت توئه؛ کارت انتخاب‌شده رو دوباره لمس کن تا بازی بشه' : `نوبت ${opponentName} است`));
    }
    if (s.ld && s.phase !== 'trump') {
      const label = s.ld.kept ? `کارت بعدی سوخت: ${cardText(s.ld.card)}` : `کارت برداشته‌شده: ${cardText(s.ld.card)}`;
      action.append(node('small', 'hk2-last-draw', label));
    }
    table.append(action);

    const handWrap = node('section', 'hk2-hand-wrap');
    const handCards = sortHand(s.hand);
    const trickCards = trick;
    const legal = s.phase === 'play' && myTurn ? legalHokm2Cards(handCards, trickCards) : [];
    if (selectedCard !== null && (!handCards.includes(selectedCard) || !legal.includes(selectedCard) || !myTurn || s.phase !== 'play')) selectedCard = null;
    const needDiscard = Number(s.dc) === 0 ? 3 : 2;
    handWrap.append(node('div', 'hk2-hand-title', `دست تو · ${handCards.length} کارت`));
    const hand = node('div', 'hk2-hand');
    hand.addEventListener('click', event => {
      if (event.target === hand && selectedCard !== null) {
        selectedCard = null;
        render();
      }
    });
    handCards.forEach((card, index) => {
      const allowed = legal.includes(card);
      const isDiscardSelected = selectedDiscard.includes(card);
      const cardButton = makeCard(card, 'hc' + (s.phase === 'play' && myTurn ? (allowed ? ' ok' : ' no') : '') +
        (selectedCard === card ? ' is-selected' : '') + (isDiscardSelected ? ' is-discard-selected' : ''), 'button');
      const offset = index - (handCards.length - 1) / 2;
      const maxAngle = Math.min(27, Math.max(10, handCards.length * 2.1));
      const angle = handCards.length > 1 ? offset * maxAngle / (handCards.length - 1) : 0;
      cardButton.style.setProperty('--fan-angle', angle.toFixed(2) + 'deg');
      cardButton.style.setProperty('--fan-lift', (Math.pow(Math.abs(offset), 1.25) * 1.8).toFixed(1) + 'px');
      cardButton.disabled = busy || !(s.phase === 'discard' ? myTurn : s.phase === 'play' && myTurn && allowed);
      cardButton.setAttribute('aria-pressed', String(selectedCard === card || isDiscardSelected));
      cardButton.addEventListener('click', () => {
        if (busy || cardButton.disabled) return;
        haptic('light');
        if (s.phase === 'discard') {
          selectedDiscard = isDiscardSelected
            ? selectedDiscard.filter(value => value !== card)
            : selectedDiscard.length < needDiscard ? selectedDiscard.concat(card) : selectedDiscard;
          render();
          return;
        }
        if (selectedCard === card) {
          selectedCard = null;
          move({ c: card });
        } else {
          selectedCard = card;
          render();
        }
      });
      hand.append(cardButton);
    });
    handWrap.append(hand);

    const footer = node('div', 'hk2-footer');
    footer.append(node('span', '', `دست‌های برده‌شده: ${s.tricks?.[me] ?? 0} ـ ${s.tricks?.[opponent] ?? 0}`));
    footer.append(button('خروج از میز', () => leave(true), 'hk2-btn hk2-quiet'));

    shell.replaceChildren(top, table, handWrap, footer);
    if (previousTurn !== s.turn) {
      previousTurn = s.turn;
      if (myTurn) haptic('light');
    }
    if (finished && s.w === 1 && !celebrated) {
      celebrated = true;
      effects.celebrate();
    }
    if (!finished) celebrated = false;
  }

  function render() {
    if (dead) return;
    if (!room) return renderMenu();
    if (room.status === 'waiting' || !room.state) return renderWaiting();
    return renderGame();
  }

  if (room) {
    render();
    schedulePoll();
  } else {
    renderMenu();
  }

  const unmount = async () => {
    if (dead) return;
    dead = true;
    stopPoll();
    const old = room;
    room = null;
    if (old?.code) {
      try { await request('/room/leave', { code: old.code }); } catch (_) {}
    }
    shell.replaceChildren();
  };
  context.cleanup.add(() => {
    dead = true;
    stopPoll();
  });
  return { unmount, destroy: unmount };
}
