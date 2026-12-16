import { hSuit, hRank, hWinner, hLegal } from '../card-utils.js';
import {
  dealHokm2, chooseHokm2Trump, discardHokm2Cards, drawHokm2Pair,
  playHokm2Card, HOKM2_PLAYER_COUNT
} from './rules.js';
import { hokm2BotAction } from './bots.js';

export function createHokm2Game(recordFrame = (_state, _delay) => {}) {
  const game = {
    max: HOKM2_PLAYER_COUNT,
    bots: true,
    init() {
      const state = { hakem: Math.random() < 0.5 ? 0 : 1, round: 1, score: [0, 0], w: null, last: null, res: null };
      dealHokm2(state);
      return state;
    },
    view(state, seat) {
      const safeSeat = Number.isInteger(seat) && seat >= 0 && seat < 2 ? seat : 0;
      return {
        hand: state.hands[safeSeat].slice(),
        counts: state.hands.map(hand => hand.length),
        hakem: state.hakem, trump: state.trump, phase: state.phase, turn: state.turn,
        dc: state.dc, stock: state.stock.length,
        // The active player sees both cards in the exact order consumed by drawHokm2Pair:
        // index 0 = top card (keep: true), index 1 = next card (keep: false).
        // Never expose either candidate to the opponent.
        drawOptions: state.phase === 'draw' && state.turn === safeSeat && state.stock.length >= 2
          ? [state.stock[state.stock.length - 1], state.stock[state.stock.length - 2]] : null,
        ld: state.ld && state.ld.seat === safeSeat ? { kept: state.ld.kept, card: state.ld.card, keptCard: state.ld.keptCard, burned: state.ld.burned } : null,
        trick: state.trick.map(item => ({ seat: item.seat, c: item.c })),
        last: state.last, tricks: state.tricks.slice(), score: state.score.slice(),
        round: state.round, res: state.res,
        w: state.w === null ? null : (state.w === safeSeat ? 1 : -1)
      };
    },
    move(state, seat, move) {
      if (!move || typeof move !== 'object') return 'حرکت نامعتبره';
      if (state.w !== null || state.phase === 'over') return 'بازی تموم شده';
      if (!Number.isInteger(seat) || seat < 0 || seat >= 2) return 'بازیکن نامعتبره';
      if (state.turn !== seat) return 'نوبت تو نیست';
      if (state.phase === 'trump') return chooseHokm2Trump(state, seat, move.trump);
      if (state.phase === 'discard') return discardHokm2Cards(state, seat, move.discard);
      if (state.phase === 'draw') return drawHokm2Pair(state, seat, move.keep);
      return playHokm2Card(state, seat, move.c, recordFrame);
    },
    botMove(state) {
      const action = hokm2BotAction(state);
      if (!action) return 'حرکت ربات نامعتبره';
      return game.move(state, state.turn, action);
    },
    auto(state, players) {
      for (let count = 0; count < 500 && state.w === null && players?.[state.turn]?.bot; count++) {
        const error = game.botMove(state);
        if (error) break;
        recordFrame(state, 0);
      }
    }
  };
  return Object.freeze(game);
}

export { hSuit, hRank, hWinner, hLegal };
