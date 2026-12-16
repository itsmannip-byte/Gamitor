import { hSuit, hRank, hLegal } from '../card-utils.js';

const cardStrength = (card, trump) => (hSuit(card) === trump ? 20 : 0) + hRank(card);
const lowest = cards => cards.slice().sort((a, b) => hRank(a) - hRank(b))[0];

export function hokm2BotAction(state) {
  const seat = state.turn;
  const hand = state.hands[seat] || [];
  const trump = state.trump;

  if (state.phase === 'trump') {
    const strength = [0, 0, 0, 0];
    hand.forEach(card => { strength[hSuit(card)] += 10 + hRank(card); });
    return { trump: strength.indexOf(Math.max(...strength)) };
  }
  if (state.phase === 'discard') {
    const need = state.dc === 0 ? 3 : 2;
    return { discard: hand.slice().sort((a, b) => cardStrength(a, trump) - cardStrength(b, trump)).slice(0, need) };
  }
  if (state.phase === 'draw') {
    const top = state.stock[state.stock.length - 1];
    const next = state.stock[state.stock.length - 2];
    if (!Number.isInteger(top) || !Number.isInteger(next)) return { keep: true };
    // Compare the visible top card with the next hidden card by suit/rank value.
    return { keep: cardStrength(top, trump) >= cardStrength(next, trump) };
  }

  const legal = hLegal(state, seat);
  if (!legal.length) return null;
  if (!state.trick.length) {
    const aces = legal.filter(card => hRank(card) === 14 && hSuit(card) !== trump);
    return { c: aces.length ? aces[0] : lowest(legal) };
  }
  const lead = hSuit(state.trick[0].c);
  const power = card => hSuit(card) === trump ? 100 + hRank(card) : hSuit(card) === lead ? hRank(card) : 0;
  const opponentCard = state.trick[0].c;
  const winners = legal.filter(card => power(card) > power(opponentCard)).sort((a, b) => power(a) - power(b));
  return { c: winners.length ? winners[0] : lowest(legal) };
}
