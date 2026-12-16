import { hSuit, hRank, hLegal } from '../card-utils.js';

export function hokm4BotAction(state) {
  const seat = state.turn;
  const hand = state.hands[seat] || [];
  const trump = state.trump;
  if (state.phase === 'trump') {
    const strength = [0, 0, 0, 0];
    hand.slice(0, 5).forEach(card => { strength[hSuit(card)] += 10 + hRank(card); });
    return { trump: strength.indexOf(Math.max(...strength)) };
  }

  const legal = hLegal(state, seat);
  if (!legal.length) return null;
  const lowest = cards => cards.slice().sort((a, b) => hRank(a) - hRank(b))[0];
  const discard = cards => {
    const nonTrump = cards.filter(card => hSuit(card) !== trump);
    return lowest(nonTrump.length ? nonTrump : cards);
  };
  if (!state.trick.length) {
    const aces = legal.filter(card => hRank(card) === 14 && hSuit(card) !== trump);
    return { c: aces.length ? aces[0] : discard(legal) };
  }

  const lead = hSuit(state.trick[0].c);
  const power = item => hSuit(item.c) === trump ? 100 + hRank(item.c) : hSuit(item.c) === lead ? hRank(item.c) : 0;
  let current = state.trick[0];
  for (const item of state.trick) if (power(item) > power(current)) current = item;
  if (current.seat % 2 === seat % 2) return { c: discard(legal) };

  const winners = legal.filter(card => power({ c: card }) > power(current))
    .sort((a, b) => power({ c: a }) - power({ c: b }));
  return { c: winners.length ? winners[0] : discard(legal) };
}
