import { hSuit, hRank, hWinner, hLegal, shuffledDeck } from '../card-utils.js';

export const HOKM2_TARGET_SCORE = 7;
export const HOKM2_PLAYER_COUNT = 2;

export function dealHokm2(state, random = Math.random) {
  const deck = shuffledDeck(random);
  state.hands = [[], []];
  state.hands[state.hakem] = deck.splice(0, 5);
  state.hands[1 - state.hakem] = deck.splice(0, 5);
  state.stock = deck;
  state.trump = null;
  state.phase = 'trump';
  state.turn = state.hakem;
  state.dc = 0;
  state.trick = [];
  state.tricks = [0, 0];
  state.last = null;
  state.ld = null;
}

export function chooseHokm2Trump(state, seat, trump) {
  if (state.phase !== 'trump') return 'مرحله انتخاب حکم تمام شده';
  if (seat !== state.hakem) return 'فقط حاکم می‌تونه خال حکم رو انتخاب کنه';
  if (!Number.isInteger(trump) || trump < 0 || trump > 3) return 'یه خال برای حکم انتخاب کن';
  state.trump = trump;
  state.phase = 'discard';
  // Non-hakem discards 3 cards first; hakem discards 2 cards second.
  state.dc = 0;
  state.turn = 1 - state.hakem;
}

export function discardHokm2Cards(state, seat, cards) {
  if (state.phase !== 'discard') return 'مرحله دورریختن کارت نیست';
  if (seat !== state.turn) return 'نوبت تو نیست';
  const required = state.dc === 0 ? 3 : 2;
  const discard = Array.isArray(cards) ? cards : [];
  const hand = state.hands[seat];
  if (!Array.isArray(hand) || discard.length !== required || new Set(discard).size !== required || !discard.every(card => hand.includes(card))) {
    return `باید دقیقاً ${required} کارت دور بندازی`;
  }
  state.hands[seat] = hand.filter(card => !discard.includes(card));
  if (state.dc === 0) {
    state.dc = 1;
    state.turn = state.hakem;
  } else {
    state.phase = 'draw';
    // First discarder (non-hakem) also draws first. 21 pairs give each player 8 more cards.
    state.turn = 1 - state.hakem;
  }
}

export function drawHokm2Pair(state, seat, keepTop) {
  if (state.phase !== 'draw') return 'مرحله برداشتن کارت نیست';
  if (seat !== state.turn) return 'نوبت تو نیست';
  if (typeof keepTop !== 'boolean') return 'انتخاب نامعتبر';
  if (!Array.isArray(state.stock) || state.stock.length < 2) return 'کارت کافی در انبار باقی نمانده';
  const top = state.stock[state.stock.length - 1];
  const next = state.stock[state.stock.length - 2];
  if (!Number.isInteger(top) || !Number.isInteger(next) || top === next) return 'کارت‌های انبار نامعتبرند';
  // Remove exactly the two displayed cards, then retain one and burn the other.
  state.stock.pop();
  state.stock.pop();
  const kept = keepTop ? top : next;
  const burned = keepTop ? next : top;
  state.hands[seat].push(kept);
  state.ld = { seat, kept: keepTop, card: burned, keptCard: kept, burned };
  if (state.stock.length === 0) {
    state.phase = 'play';
    state.turn = state.hakem;
    state.trick = [];
  } else {
    state.turn = 1 - seat;
  }
}

export function playHokm2Card(state, seat, card, recordFrame = (_state, _delay) => {}) {
  if (state.phase !== 'play') return 'الان زمان بازی کارت نیست';
  if (!Number.isInteger(card) || !state.hands[seat]?.includes(card)) return 'این کارت توی دستت نیست';
  if (!hLegal(state, seat).includes(card)) return 'باید از خال شروع‌شده کارت بازی کنی';

  state.hands[seat] = state.hands[seat].filter(value => value !== card);
  state.trick.push({ seat, c: card });
  if (state.trick.length < 2) {
    state.turn = 1 - seat;
    return;
  }

  state.turn = -1;
  recordFrame(state, 1300);
  const winner = hWinner(state.trick, state.trump);
  const completed = state.trick.map(item => ({ seat: item.seat, c: item.c }));
  state.last = { cards: completed, w: winner };
  state.tricks[winner]++;
  state.trick = [];
  state.turn = winner;

  const totalTricks = state.tricks[0] + state.tricks[1];
  if (state.tricks[winner] < 7) return;
  const opponentTricks = state.tricks[1 - winner];
  // A zero-trick opponent can still win a later trick; confirm kot only after all 13.
  if (opponentTricks === 0 && totalTricks < 13) return;

  const kot = opponentTricks === 0 && totalTricks === 13;
  const points = kot ? (winner === state.hakem ? 2 : 3) : 1;
  state.score[winner] += points;
  state.res = { team: winner, winner, points, pts: points, kot, tricks: state.tricks.slice() };
  if (state.score[winner] >= HOKM2_TARGET_SCORE) {
    state.w = winner;
    state.phase = 'over';
    return;
  }
  state.round++;
  state.hakem = winner;
  dealHokm2(state);
}

export { hSuit, hRank, hWinner, hLegal };
