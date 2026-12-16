// Shared card primitives for Hokm variants. Card IDs are 0..51.
export const CARD_COUNT = 52;
export const SUIT_COUNT = 4;
export const hSuit = card => Math.floor(card / 13);
export const hRank = card => (card % 13) + 2; // 2..14 (Ace high)
export const isCard = card => Number.isInteger(card) && card >= 0 && card < CARD_COUNT;

export function shuffledDeck(random = Math.random) {
  const deck = Array.from({ length: CARD_COUNT }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// Supports both a two-card (Hokm 2) and four-card (Hokm 4) trick.
export function hWinner(trick, trump) {
  if (!Array.isArray(trick) || (trick.length !== 2 && trick.length !== 4)) {
    throw new TypeError('A trick must contain exactly two or four cards');
  }
  if (!Number.isInteger(trump) || trump < 0 || trump > 3) throw new TypeError('Invalid trump suit');
  const lead = hSuit(trick[0].c);
  const power = item => {
    const suit = hSuit(item.c);
    return suit === trump ? 100 + hRank(item.c) : suit === lead ? hRank(item.c) : 0;
  };
  let best = trick[0];
  for (const item of trick) if (power(item) > power(best)) best = item;
  return best.seat;
}

export function hLegal(state, seat) {
  const hand = state.hands?.[seat] || [];
  if (!Array.isArray(state.trick) || state.trick.length === 0) return hand.slice();
  const lead = hSuit(state.trick[0].c);
  const following = hand.filter(card => hSuit(card) === lead);
  return following.length ? following : hand.slice();
}
