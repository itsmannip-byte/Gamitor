export const guessGame = Object.freeze({
  max: 2,
  init() {
    return {
      n: Math.floor(Math.random() * 100) + 1,
      turn: Math.random() < 0.5 ? 0 : 1,
      g: [],
      w: null
    };
  },
  view(state) {
    return {
      g: state.g,
      turn: state.turn,
      w: state.w,
      n: state.w === null ? null : state.n
    };
  },
  move(state, seat, move) {
    if (state.w !== null) return 'بازی تموم شده';
    if (state.turn !== seat) return 'نوبت تو نیست';
    const value = move.v;
    if (!Number.isInteger(value) || value < 1 || value > 100) {
      return 'یه عدد بین ۱ تا ۱۰۰ بنویس';
    }
    state.g.push({
      s: seat,
      v: value,
      h: value === state.n ? 0 : value < state.n ? 1 : -1
    });
    if (value === state.n) state.w = seat;
    else state.turn = 1 - seat;
  }
});
