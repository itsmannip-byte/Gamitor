/*
 * Gamitor — Blackjack (21) server-authoritative engine
 * Version: 1.0.0
 *
 * Five independent player seats versus one shared automated dealer.
 * No wallet, persistence, HTTP, DOM, or other-game dependencies.
 */

const SUITS = Object.freeze(['♠', '♥', '♦', '♣']);
const RANKS = Object.freeze(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']);
const DECK_COUNT = 6;
const MAX_SEATS = 5;
const MAX_SPLIT_HANDS = 2;

function cardValue(rank) {
  if (rank === 'A') return 11;
  if (rank === 'K' || rank === 'Q' || rank === 'J') return 10;
  return Number(rank);
}

export function scoreHand(cards) {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    total += cardValue(card.r);
    if (card.r === 'A') aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0, blackjack: cards.length === 2 && total === 21 };
}

export function createShoe(random = Math.random) {
  const shoe = [];
  for (let deck = 0; deck < DECK_COUNT; deck++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) shoe.push({ r: rank, s: suit });
    }
  }
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

function cloneCard(card) {
  return { r: card.r, s: card.s };
}

function handRecord(cards, bet, original = true) {
  const score = scoreHand(cards);
  return {
    cards,
    bet,
    status: score.blackjack ? 'blackjack' : 'playing',
    result: null,
    net: 0,
    original,
    fromSplit: false,
    doubled: false,
    splitAces: false
  };
}

export function createBlackjackEngine(options = {}) {
  const random = typeof options.random === 'function' ? options.random : Math.random;
  const shoeFactory = typeof options.shoeFactory === 'function' ? options.shoeFactory : () => createShoe(random);

  function draw(state) {
    if (!Array.isArray(state.shoe) || state.shoe.length === 0) {
      state.shoe = shoeFactory();
    }
    return cloneCard(state.shoe.pop());
  }

  function currentHand(state) {
    const player = state.players[state.turn];
    return player && player.hands[state.handIndex];
  }

  function dealerPlay(state) {
    state.phase = 'dealer';
    state.turn = -1;
    state.handIndex = -1;
    let score = scoreHand(state.dealer);
    // Dealer stands on every 17, including soft 17.
    while (score.total < 17) {
      state.dealer.push(draw(state));
      score = scoreHand(state.dealer);
    }
    settle(state);
  }

  function settle(state) {
    const dealer = scoreHand(state.dealer);
    for (const player of state.players) {
      let playerNet = 0;
      for (const hand of player.hands) {
        const score = scoreHand(hand.cards);
        let result;
        let net;
        if (hand.status === 'bust' || score.total > 21) {
          result = 'lose';
          net = -hand.bet;
        } else if (hand.original && !hand.fromSplit && score.blackjack) {
          if (dealer.blackjack) {
            result = 'push';
            net = 0;
          } else {
            result = 'blackjack';
            net = hand.bet * 1.5;
          }
        } else if (dealer.blackjack) {
          result = 'lose';
          net = -hand.bet;
        } else if (dealer.total > 21 || score.total > dealer.total) {
          result = 'win';
          net = hand.bet;
        } else if (score.total < dealer.total) {
          result = 'lose';
          net = -hand.bet;
        } else {
          result = 'push';
          net = 0;
        }
        hand.result = result;
        hand.net = net;
        hand.status = 'settled';
        playerNet += net;
      }
      player.net = playerNet;
    }
    state.phase = 'result';
    state.turn = -1;
    state.handIndex = -1;
    state.w = 'round-complete';
  }

  function advance(state, fromSeat, fromHand) {
    for (let seat = fromSeat; seat < state.players.length; seat++) {
      const player = state.players[seat];
      const start = seat === fromSeat ? fromHand : 0;
      for (let index = start; index < player.hands.length; index++) {
        if (player.hands[index].status === 'playing') {
          state.turn = seat;
          state.handIndex = index;
          state.phase = 'players';
          return;
        }
      }
    }
    dealerPlay(state);
  }

  function init(playerCount = 1, input = {}) {
    const count = Math.max(1, Math.min(MAX_SEATS, Math.trunc(Number(playerCount) || 1)));
    const bets = Array.isArray(input && input.bets) ? input.bets : [];
    const players = Array.from({ length: count }, (_, seat) => ({
      seat,
      hands: [],
      net: 0,
      bet: Number.isSafeInteger(bets[seat]) && bets[seat] > 0 ? bets[seat] : 10
    }));
    const state = {
      version: 1,
      phase: 'dealing',
      players,
      dealer: [],
      shoe: shoeFactory(),
      turn: -1,
      handIndex: -1,
      w: null
    };

    // Standard blackjack deal order: one card to each player, dealer upcard,
    // second card to each player, then dealer hole card.
    for (const player of players) player.hands.push(handRecord([draw(state)], player.bet));
    state.dealer.push(draw(state));
    for (const player of players) player.hands[0].cards.push(draw(state));
    state.dealer.push(draw(state));

    const dealerNatural = scoreHand(state.dealer).blackjack;
    if (dealerNatural) {
      for (const player of players) {
        const natural = scoreHand(player.hands[0].cards).blackjack;
        player.hands[0].status = natural ? 'blackjack' : 'stood';
      }
      settle(state);
      return state;
    }

    for (const player of players) {
      if (scoreHand(player.hands[0].cards).blackjack) player.hands[0].status = 'blackjack';
    }
    state.phase = 'players';
    advance(state, 0, 0);
    return state;
  }

  function view(state, seat) {
    const ownSeat = Number.isInteger(seat) && seat >= 0 && seat < state.players.length ? seat : -1;
    const revealDealer = state.phase === 'dealer' || state.phase === 'result';
    const dealerCards = state.dealer.map((card, index) =>
      !revealDealer && index === 1 ? null : cloneCard(card)
    );
    const dealerScore = revealDealer ? scoreHand(state.dealer) : null;
    return {
      version: state.version,
      phase: state.phase,
      turn: state.turn,
      handIndex: state.handIndex,
      you: ownSeat,
      maxSeats: MAX_SEATS,
      occupiedSeats: state.players.length,
      dealer: {
        cards: dealerCards,
        total: dealerScore ? dealerScore.total : null,
        soft: dealerScore ? dealerScore.soft : null
      },
      players: state.players.map(player => ({
        seat: player.seat,
        hands: player.hands.map(hand => {
          const score = scoreHand(hand.cards);
          return {
            cards: hand.cards.map(cloneCard),
            total: score.total,
            soft: score.soft,
            bet: hand.bet,
            status: hand.status,
            result: hand.result,
            net: hand.net,
            doubled: hand.doubled,
            split: hand.fromSplit
          };
        }),
        net: player.net,
        active: player.seat === state.turn
      })),
      actions: ownSeat === state.turn && state.phase === 'players'
        ? allowedActions(currentHand(state), state.players[ownSeat])
        : [],
      w: state.w
    };
  }

  function allowedActions(hand, player) {
    if (!hand || hand.status !== 'playing') return [];
    const actions = ['hit', 'stand'];
    if (hand.cards.length === 2) actions.push('double');
    if (hand.cards.length === 2 && player.hands.length < MAX_SPLIT_HANDS &&
        cardValue(hand.cards[0].r) === cardValue(hand.cards[1].r)) actions.push('split');
    return actions;
  }

  function move(state, seat, move) {
    if (!move || typeof move !== 'object' || Array.isArray(move)) return 'حرکت نامعتبر';
    if (state.phase !== 'players' || state.w !== null) return 'این دور در حال بازی نیست';
    if (!Number.isInteger(seat) || seat !== state.turn) return 'نوبت تو نیست';
    const hand = currentHand(state);
    const player = state.players[seat];
    const action = move.a;
    if (!allowedActions(hand, player).includes(action)) return 'این حرکت در حال حاضر مجاز نیست';

    if (action === 'hit') {
      hand.cards.push(draw(state));
      const score = scoreHand(hand.cards);
      if (score.total > 21) hand.status = 'bust';
      else if (score.total === 21) hand.status = 'stood';
    } else if (action === 'stand') {
      hand.status = 'stood';
    } else if (action === 'double') {
      hand.bet *= 2;
      hand.doubled = true;
      hand.cards.push(draw(state));
      hand.status = scoreHand(hand.cards).total > 21 ? 'bust' : 'stood';
    } else if (action === 'split') {
      const first = hand.cards[0];
      const second = hand.cards[1];
      const splitAces = first.r === 'A' && second.r === 'A';
      const firstHand = handRecord([first, draw(state)], hand.bet, false);
      const secondHand = handRecord([second, draw(state)], hand.bet, false);
      firstHand.fromSplit = true;
      secondHand.fromSplit = true;
      firstHand.splitAces = splitAces;
      secondHand.splitAces = splitAces;
      if (splitAces || scoreHand(firstHand.cards).total === 21) firstHand.status = 'stood';
      if (splitAces || scoreHand(secondHand.cards).total === 21) secondHand.status = 'stood';
      player.hands.splice(state.handIndex, 1, firstHand, secondHand);
    }

    advance(state, seat, state.handIndex);
    return undefined;
  }

  return Object.freeze({
    max: MAX_SEATS,
    minPlayers: 1,
    init,
    view,
    move,
    allowedActions,
    createShoe: () => shoeFactory()
  });
}

export const blackjackGame = createBlackjackEngine();
