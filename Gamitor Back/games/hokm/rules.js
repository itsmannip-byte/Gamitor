import { hSuit, hRank, hWinner, hLegal, shuffledDeck } from '../card-utils.js';

export const HOKM4_TARGET_SCORE = 7;
export const HOKM4_PLAYER_COUNT = 4;

export function dealHokm4(state, random = Math.random) {
  const deck = shuffledDeck(random);
  state.hands = [0, 1, 2, 3].map(seat => deck.slice(seat * 13, seat * 13 + 13));
  state.trump = null;
  state.phase = 'trump';
  state.turn = state.hakem;
  state.trick = [];
  state.tricks = [0, 0];
  state.last = null;
  state.res = null; // پاک‌کردن نتیجه‌ی دست قبلی هنگام شروع دست جدید
}

export function chooseHokm4Trump(state, seat, trump) {
  if (state.phase !== 'trump') return 'مرحله انتخاب حکم تمام شده';
  if (seat !== state.hakem) return 'فقط حاکم می‌تونه خال حکم رو انتخاب کنه';
  if (!Number.isInteger(trump) || trump < 0 || trump > 3) return 'یه خال برای حکم انتخاب کن';
  state.trump = trump;
  state.phase = 'play';
}

export function playHokm4Card(state, seat, card, recordFrame = (_state, _delay) => {}) {
  if (state.phase !== 'play') return 'الان زمان بازی کارت نیست';
  if (!Number.isInteger(card) || !state.hands[seat]?.includes(card)) return 'این کارت توی دستت نیست';
  const legal = hLegal(state, seat);
  if (!legal.includes(card)) return 'باید از خال شروع‌شده کارت بازی کنی';

  state.hands[seat] = state.hands[seat].filter(value => value !== card);
  state.trick.push({ seat, c: card });
  if (state.trick.length < 4) {
    state.turn = (seat + 1) % 4;
    return;
  }

  // Keep the complete trick visible for the table animation.
  state.turn = -1;
  recordFrame(state, 1300);
  const winner = hWinner(state.trick, state.trump);
  const completed = state.trick.map(item => ({ seat: item.seat, c: item.c }));
  state.last = { cards: completed, w: winner };
  state.tricks[winner % 2]++;
  state.trick = [];
  state.turn = winner;

  const totalTricks = state.tricks[0] + state.tricks[1];
  const winningTeam = state.tricks[0] >= 7 ? 0 : state.tricks[1] >= 7 ? 1 : -1;
  if (winningTeam < 0) return;

  const opponentTricks = state.tricks[1 - winningTeam];
  // If the opponents have zero tricks, play all 13 before confirming a kot.
  if (opponentTricks === 0 && totalTricks < 13) return;

  const kot = opponentTricks === 0 && totalTricks === 13;
  const hakemTeamWon = state.hakem % 2 === winningTeam;
  const points = kot ? (hakemTeamWon ? 2 : 3) : 1;
  state.score[winningTeam] += points;
  state.res = { team: winningTeam, points, kot, hakemTeamWon, tricks: state.tricks.slice() };

  if (state.score[winningTeam] >= HOKM4_TARGET_SCORE) {
    state.w = winningTeam;
    state.phase = 'over';
    return;
  }

  state.round++;
  if (!hakemTeamWon) state.hakem = (state.hakem + 1) % 4;
  dealHokm4(state);
}

export { hSuit, hRank, hWinner, hLegal };
